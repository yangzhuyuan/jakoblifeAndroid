<template>
	<view class="api-v2-panel">
		<text class="panel-title">健康测量与 PPG</text>
		<text class="panel-hint">{{ ready ? '设备已就绪' : '等待设备连接就绪…' }}</text>
		<view class="measurement-row" v-for="item in measurements" :key="item.type">
			<text class="measurement-name">{{ item.label }}</text>
			<button size="mini" :disabled="!available || state.busy" @click="measure(item.type, true)">开始测量</button>
			<button size="mini" :disabled="!available || state.busy" @click="measure(item.type, false)">停止</button>
		</view>
		<view class="measurement-row">
			<text class="measurement-name">ECG 结果</text>
			<button size="mini" :disabled="!available || state.busy" @click="queryEcgResult">获取结果</button>
		</view>
		<view class="measurement-row">
			<text class="measurement-name">PPG</text>
			<button size="mini" :disabled="!available || state.busy || !ppgSupported" @click="controlPpg(true)">开始采集</button>
			<button size="mini" :disabled="!available || state.busy || !ppgSupported" @click="controlPpg(false)">停止</button>
		</view>
		<view class="history-controls">
			<text class="measurement-name">设备历史同步原始数据（ECG）</text>
			<view class="measurement-row">
				<text>序号</text>
				<input class="number-input" type="number" v-model="historyIndex" :disabled="state.busy" />
				<button size="mini" :disabled="!available || state.busy" @click="syncEcgHistory">同步原始数据</button>
			</view>
			<text class="panel-hint">已接收 {{ state.ecgHistoryPackets }} 包{{ state.ecgHistoryProgress == null ? '' : '，进度 ' + state.ecgHistoryProgress + '%' }}</text>
			<text v-if="state.ecgHistory" selectable class="raw-data">{{ state.ecgHistory }}</text>
		</view>
		<text v-if="!ppgSupported" class="panel-hint">当前 iOS 插件不支持 PPG</text>
		<text class="command-message">{{ state.message }}</text>
		<view class="readings">
			<text>心率：{{ state.heartRate == null ? '—' : state.heartRate }} 次/分</text>
			<text>血氧：{{ state.bloodOxygen == null ? '—' : state.bloodOxygen }}%</text>
			<text>血压：{{ state.bloodPressure ? state.bloodPressure.systolic + ' / ' + state.bloodPressure.diastolic : '— / —' }} mmHg（高压 / 低压）</text>
			<text>PPG：已接收 {{ state.ppgPackets }} 包</text>
			<text>ECG：已接收 {{ state.ecgPackets }} 包</text>
		</view>
		<view v-if="state.ecg" class="ppg-data">
			<text>ECG 本包 {{ state.ecg.count }} 个采样值（最多显示末尾 64 个）</text>
			<text selectable class="raw-data">{{ state.ecg.count ? state.ecg.samples.join(', ') : state.ecg.raw }}</text>
		</view>
		<text v-if="state.ecgResult" selectable class="raw-data">ECG 结果：{{ state.ecgResult }}</text>
		<text v-if="state.temperature" selectable class="raw-data">体温数据：{{ state.temperature }}</text>
		<text v-if="state.bloodGlucose" selectable class="raw-data">血糖数据：{{ state.bloodGlucose }}</text>
		<text v-if="state.bodyIndex" selectable class="raw-data">HRV / 压力数据：{{ state.bodyIndex }}</text>
		<text v-if="state.combined" selectable class="raw-data">综合健康数据：{{ state.combined }}</text>
		<view v-if="state.ppg" class="ppg-data">
			<text v-if="state.ppg.sampleType != null">采样类型：{{ state.ppg.sampleType }}</text>
			<view v-for="channel in state.ppg.channels" :key="channel.key" class="channel-data">
				<text>{{ channel.label }}：本包 {{ channel.count }} 个采样值（最多显示末尾 64 个）</text>
				<text selectable class="raw-data">{{ channel.samples.join(', ') }}</text>
			</view>
			<text v-if="!state.ppg.channels.length" selectable class="raw-data">PPG 原始数据：{{ state.ppg.raw }}</text>
		</view>
		<text v-if="state.measurement" selectable class="raw-data">测量状态：{{ state.measurement }}</text>
	</view>
</template>

<script>
	import { API_V2_MEASUREMENTS, createApiV2Bridge, createApiV2HealthSession } from '../util/ycApiV2Health.js'

	// 同一个原生事件对象只建立一套转发监听，不使用会清空其他页面监听的 off*。
	let nativeEvents
	const emptyState = () => ({ busy: false, message: '', heartRate: null, bloodOxygen: null, bloodPressure: null,
		temperature: '', bloodGlucose: '', bodyIndex: '', combined: '', ecg: null, ecgPackets: 0, ecgResult: '',
		measurement: '', ppgPackets: 0, ppg: null, ppgActive: false, activeMeasurements: [],
		ecgHistoryPackets: 0, ecgHistory: '', ecgHistoryProgress: null })

	export default {
		props: {
			deviceId: { type: String, default: '' },
			ready: { type: Boolean, default: false },
			active: { type: Boolean, default: true },
			toPlainObject: { type: Function, default: value => value }
		},
		data() {
			return { measurements: API_V2_MEASUREMENTS, state: emptyState(), ppgSupported: true, sessionReady: false, historyIndex: '0' }
		},
		computed: {
			available() { return this.ready && this.active && this.sessionReady }
		},
		watch: {
			deviceId() { this.syncSession() },
			ready() { this.syncSession() },
			active() { this.syncSession() }
		},
		mounted() {
			this._panelMounted = true
			this._generation = 0
			this._closed = Promise.resolve()
			this.syncSession()
		},
		beforeDestroy() {
			this._panelMounted = false
			this.closeSession()
		},
		methods: {
			closeSession() {
				this._generation++
				this.sessionReady = false
				const session = this._session
				this._session = null
				if (session) this._closed = session.close()
			},
			async syncSession() {
				if (!this._panelMounted) return
				this.closeSession()
				const generation = this._generation
				if (!this.active || !this.ready || !this.deviceId) return
				await this._closed
				if (!this._panelMounted || generation !== this._generation) return
				const deviceId = this.deviceId
				this.state = emptyState()
				try {
					const platform = uni.getSystemInfoSync().platform
					this.ppgSupported = platform === 'android'
					const plugin = uni.requireNativePlugin(platform === 'ios' ? 'DCTestUniPlugin' : 'bluetooth-ycSdkPlugin')
					if (!nativeEvents) nativeEvents = uni.requireNativePlugin('globalEvent')
					const bridge = createApiV2Bridge({ plugin, globalEvent: nativeEvents, platform,
						android: typeof plus !== 'undefined' && plus.android, toObject: this.toPlainObject })
					this._session = createApiV2HealthSession({ bridge,
						isConnected: () => this.ready && this.deviceId === deviceId,
						onChange: state => {
							if (this._panelMounted && generation === this._generation) this.state = state
						}
					})
					this.sessionReady = true
				} catch (error) {
					this.state.message = error.message || '测量功能初始化失败'
				}
			},
			measure(type, start) { if (this.available) return this._session.measure(type, start) },
			queryEcgResult() { if (this.available) return this._session.queryEcgResult() },
			syncEcgHistory() {
				if (this.available) return this._session.syncEcgHistory(/^\d+$/.test(String(this.historyIndex)) ? Number(this.historyIndex) : NaN)
			},
			controlPpg(enable) { if (this.available) return this._session.ppg(enable) },
			acceptNativeRealData(type, payload) {
				if (!this.available) return
				const kind = { 1537: 'heartRate', 1538: 'bloodOxygen', 1539: 'bloodPressure', 1540: 'ppg',
					1541: 'ecg', 1546: 'combined', 1551: 'ppg', 1552: 'bodyIndex' }[type]
				if (kind) this._session.receive(kind, payload)
			},
			acceptNativeBloodPressure(payload) {
				if (this.available) this._session.receive('inflatableBloodPressure', payload)
			},
			acceptNativeMeasurement(payload) {
				if (this.available) this._session.receive('measurement', payload)
			}
		}
	}
</script>

<style scoped>
	.api-v2-panel { margin: 20rpx; padding: 24rpx; border: 1px solid #dce4ed; border-radius: 16rpx; background: #fff; }
	.panel-title { display: block; font-size: 32rpx; font-weight: 600; }
	.panel-hint, .command-message { display: block; margin: 12rpx 0; font-size: 24rpx; color: #65758a; }
	.measurement-row { display: flex; align-items: center; margin: 16rpx 0; }
	.measurement-name { flex: 1; font-size: 28rpx; }
	.measurement-row button { margin: 0 0 0 12rpx; }
	.history-controls { margin-top: 24rpx; padding-top: 20rpx; border-top: 1px solid #e5ebf2; }
	.number-input { width: 100rpx; margin: 0 16rpx; padding: 8rpx 12rpx; border: 1px solid #dce4ed; border-radius: 8rpx; }
	.readings { display: flex; flex-direction: column; line-height: 1.8; font-size: 26rpx; }
	.ppg-data, .channel-data { margin-top: 12rpx; font-size: 24rpx; }
	.raw-data { display: block; margin-top: 8rpx; font-size: 22rpx; color: #65758a; overflow-wrap: anywhere; word-break: break-all; }
</style>
