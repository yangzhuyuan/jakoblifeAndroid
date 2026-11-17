<template>
	<view class="page">
		<view class="row" v-show="showListView">
			<button class="button" size="mini" :disabled="scanning || connecting"
				@click="startScan()">{{ scanning ? '扫描中…' : '开始扫描' }}</button>
			<button class="button" size="mini"
				@click="broadcastListening ? stopUniBleBroadcast() : startUniBleBroadcast()">{{ broadcastListening ? '停止监听' : '监听广播' }}</button>
		</view>
		<view class="row">
			<text>日志</text>
		</view>
		<view class="row" v-show="!showListView && message">
			<text class="log-text">{{ message }}</text>
		</view>
		<view class="broadcast-data" v-if="showListView && (broadcastListening || broadcastPacket)">
			<text>广播设备：{{ broadcastDeviceId }}</text>
			<text>{{ broadcastListening ? '监听中' : '已停止监听' }}，已接收 {{ broadcastPacketCount }} 包</text>
			<template v-if="broadcastPacket">
				<text>最近接收：{{ broadcastPacket.receivedAt }}，RSSI：{{ broadcastPacket.RSSI }}</text>
				<view v-if="broadcastPacket.parsed" class="broadcast-values">
					<text>血压－收缩压（高压）：{{ broadcastPacket.parsed.systolic }} mmHg</text>
					<text>血压－舒张压（低压）：{{ broadcastPacket.parsed.diastolic }} mmHg</text>
					<text>心率：{{ broadcastPacket.parsed.heartRate }} 次/分</text>
					<text>血氧：{{ broadcastPacket.parsed.bloodOxygen }}%；体温：{{ broadcastPacket.parsed.temperatureCelsius.toFixed(2) }}
						℃</text>
					<text>步数：{{ broadcastPacket.parsed.steps }} 步；里程：{{ broadcastPacket.parsed.distanceMeters }}
						米</text>
					<text>睡眠：{{ broadcastPacket.parsed.sleepHours }} 小时；卡路里：{{ broadcastPacket.parsed.calories }}
						kcal</text>
					<text>电量：{{ broadcastPacket.parsed.batteryPercent }}%</text>
					<text>公司
						ID：{{ broadcastPacket.parsed.companyId }}；协议字段：{{ broadcastPacket.parsed.protocolVersionHex }}；固件：{{ broadcastPacket.parsed.firmwareVersion }}</text>
					<text>圈号：{{ broadcastPacket.parsed.ringNumber }}；颜色索引：{{ broadcastPacket.parsed.colorIndex }}；预留：{{ broadcastPacket.parsed.reservedHex }}</text>
					<text selectable>MAC1（微信运动）：{{ broadcastPacket.parsed.mac1 }}</text>
				</view>
				<text v-else class="broadcast-parse-error">{{ broadcastPacket.parseError }}</text>
				<text v-if="broadcastPacket.parseWarning"
					class="broadcast-parse-error">{{ broadcastPacket.parseWarning }}</text>
				<text selectable>厂商数据（HEX）：{{ broadcastPacket.advertisDataHex || '本包无厂商数据' }}</text>
				<text v-for="(value, uuid) in broadcastPacket.serviceDataHex" :key="uuid" selectable>服务
					{{ uuid }}（HEX）：{{ value || '空' }}</text>
			</template>
			<text v-else>等待设备发送广播数据…</text>
		</view>
		<view class="row" v-show="showListView">
			<text>设备列表</text>
			<text>({{deviceList.length}})</text>
		</view>
		<scroll-view class="border list" scroll-y v-show="showListView">
			<view v-for="(item, index) in deviceList" :key="item.identifier || item.macAddress || index"
				class="list-item" @click="toConnect(item.identifier)">
				<view class="row list-item-row">
					<view class="column">
						<text class="text">{{item.name}}</text>
						<text class="text">{{item.macAddress}}</text>
					</view>
					<text class="text">{{item.rssiValue}}</text>
				</view>
			</view>
		</scroll-view>
		<api-v2-health-panel v-if="!showListView" ref="apiV2Health" :device-id="apiV2DeviceId" :ready="apiV2Ready"
			:active="apiV2Active" :to-plain-object="javaMapToObject" />
		<view v-if="!showListView" class="health-monitor-settings">
			<text>血压定时测量</text>
			<view class="row">
				<input class="monitor-interval" type="number" v-model="bpMonitorInterval" :disabled="bpMonitorBusy" />
				<text>分钟（1–60）</text>
				<button size="mini" :disabled="!apiV2Ready || !apiV2Active || bpMonitorBusy"
					@click="setBloodPressureInterval">{{ bpMonitorBusy ? '设置中…' : '设置间隔' }}</button>
			</view>
			<text class="monitor-message">{{ bpMonitorMessage }}</text>
		</view>
		<scroll-view class="border list" scroll-y v-show="!showListView">
			<view v-for="(item, index) in deviceInfoList" :key="index" class="list-item"
				@click="deviceInfoItemClick(index)">
				<text class="text">{{item.text}}</text>
			</view>
		</scroll-view>
	</view>
</template>

<script>
	import {
		requireYcBle
	} from './util/ycBleAliases.js'
	import ApiV2HealthPanel from './components/ApiV2HealthPanel.vue'
	import {
		normalizeApiV2Result,
		subscribeApiV2Event,
		prepareApiV2Events,
		logApiV2Data
	} from './util/ycApiV2Health.js'

	// API V2 第十五节：健康广播为原始事件 payload，不作为指令应答解析。
	const API_V2_HEALTH_EVENT_LABELS = {
		deviceRealStep: '步数',
		deviceRealSport: '运动数据',
		deviceInfo: '设备状态',
		deviceHealthDataMeasureStateChange: '测量状态与结果',
		deviceRealHeartRate: '心率',
		deviceRealBloodOxygen: '血氧',
		deviceRealBloodPressure: '血压',
		deviceRealTemperature: '体温',
		deviceRealBloodGlucose: '血糖',
		bloodData: '充气血压',
		deviceSportStateChange: '运动状态',
		deviceRealECG: 'ECG',
		deviceMultiChannelPPGData: 'PPG'
	}
	// 当前 Android 插件由本页接管原生回调，复用已解析数据检测，不另行注册或覆盖回调。
	const API_V2_NATIVE_REAL_EVENTS = {
		1536: 'deviceRealStep',
		1537: 'deviceRealHeartRate',
		1538: 'deviceRealBloodOxygen',
		1539: 'deviceRealBloodPressure',
		1541: 'deviceRealECG',
		1542: 'deviceRealSport',
		1551: 'deviceMultiChannelPPGData'
	}
	const API_V2_NATIVE_DEVICE_EVENTS = {
		1036: 'deviceSportStateChange',
		1038: 'deviceHealthDataMeasureStateChange',
		1040: 'bloodData',
		1043: 'deviceHealthDataMeasureStateChange'
	}

	const DEVICE_MENU = [{
			text: '1.DisConnect Device'
		},
		{
			text: '2.Health data'
		},
		{
			text: '3.Query'
		},
		{
			text: '4.Setting'
		},
		{
			text: '5.App Controller'
		},
		{
			text: '6.Device Controller'
		},
		{
			text: '7.ECG'
		},
		{
			text: '8.OtaDeviceWidget'
		},
		{
			text: '9.Collection data'
		},
		{
			text: '10.Watch face'
		},
		{
			text: '11.Log'
		}
	]

	const HEALTH_QUERIES = [{
			type: 0,
			label: '步数,距离，卡路里'
		},
		{
			type: 1,
			label: '睡眠'
		},
		{
			type: 2,
			label: '心率'
		},
		{
			type: 3,
			label: '血压'
		},
		{
			type: 4,
			label: '组合数据(血氧/体温等)'
		},
		{
			type: 5,
			label: '有创综合(血脂尿酸)'
		},
		{
			type: 6,
			label: '运动数据'
		},
		{
			type: 7,
			label: '压力/最大摄氧量'
		}
	]

	/** 连接后开启的实时上传类型 DeviceRealTimeDataType */
	const REALTIME_UPLOAD_TYPES = [{
			type: 0,
			name: 'step'
		},
		{
			type: 1,
			name: 'heartRate'
		},
		{
			type: 2,
			name: 'bloodOxygen'
		},
		{
			type: 3,
			name: 'bloodPressure'
		},
		{
			type: 4,
			name: 'hrv'
		},
		{
			type: 5,
			name: 'respirationRate'
		},
		{
			type: 6,
			name: 'sportMode'
		},
		{
			type: 7,
			name: 'combinedData'
		}
	]

	/**
	 * Real_Upload* -> 展示名 + 对应历史 query 类型
	 * 睡眠一般无实时流，靠测量结束/连接后历史拉取
	 */
	const REAL_UPLOAD_META = {
		1536: {
			label: '步数/运动',
			query: [0],
			toastKey: 'step'
		},
		1537: {
			label: '心率',
			query: [2],
			toastKey: 'heartValue'
		},
		1538: {
			label: '血氧',
			query: [4],
			toastKey: 'bloodOxygenValue'
		},
		1539: {
			label: '血压',
			query: [3],
			toastKey: 'bloodSBP'
		},
		1541: {
			label: 'ECG波形',
			query: null,
			toastKey: null
		},
		1542: {
			label: '运动跑步',
			query: [6],
			toastKey: null
		},
		1543: {
			label: '呼吸率',
			query: [4],
			toastKey: null
		},
		1546: {
			label: '综合数据',
			query: [4],
			toastKey: null
		},
		1550: {
			label: '充气血压过程',
			query: [3],
			toastKey: 'pressureValue'
		},
		1552: {
			label: '身体指数',
			query: [7],
			toastKey: null
		}
	}

	const MENU_ROUTES = {
		1: '/pages/tabBar/newatch/health_data/health_data',
		2: '/pages/tabBar/newatch/query/query',
		3: '/pages/tabBar/newatch/setting/setting',
		4: '/pages/tabBar/newatch/appController/appController',
		5: '/pages/tabBar/newatch/deviceController/deviceController',
		6: '/pages/tabBar/newatch/ecg/ecg',
		7: '/pages/tabBar/newatch/ota/ota',
		8: '/pages/tabBar/newatch/collection_data/collection_data',
		9: '/pages/tabBar/newatch/watch_face/watch_face',
		10: '/pages/tabBar/newatch/log/log'
	}

	const ANDROID_LOCATION_PERMISSIONS = [
		'android.permission.ACCESS_FINE_LOCATION',
		'android.permission.ACCESS_FINE_LOCATION'
	]
	const ANDROID_BLE_PERMISSIONS = [
		'android.permission.BLUETOOTH',
		'android.permission.BLUETOOTH_SCAN',
		'android.permission.BLUETOOTH_CONNECT'
	]

	/** 手表一键测量 healthDataType -> query；兼容「测量枚举」与 HealthDataType 两套编号 */
	const MEASURE_TYPE_TO_QUERY = {
		0: [2, 0], // 测量枚举心率 / HealthDataType.step
		1: [3, 1], // 测量枚举血压 / HealthDataType.sleep
		2: [2, 4], // HealthDataType.heartRate / 测量枚举血氧 —— 两种都拉
		3: [3], // HealthDataType.bloodPressure
		4: [4], // combined / 血氧体温
		5: [5, 7],
		6: [1, 6], // sleep / sport
		7: [7, 0],
		8: [6],
		9: [5]
	}

	/** Constants.DATATYPE */
	const DATA_TYPE_DEVICE_SPORT_STATE = 1036
	const DATA_TYPE_DEVICE_SWITCH_DIAL = 1037
	const DATA_TYPE_DEVICE_MEASUREMENT_RESULT = 1038
	const DATA_TYPE_INFLATED_BLOOD_RESULT = 1040
	const DATA_TYPE_MEASURE_STATUS_AND_RESULTS = 1043

	let systemInfo
	let ble
	let identifier = ''
	let androidPushRegistered = false
	let androidBleStateRegistered = false
	let androidPushReady = false
	let currentWatchPage = null
	let globalEvent = null
	let connectReadyTimer = null
	let rwOkRetryTimer = null
	let healthQueryTimer = null
	let pendingQueryTypes = []
	let lastStepToastAt = 0
	const UNI_BLE_BROADCAST_DEVICE_ID = '07:43:00:00:78:72'
	// 部分 App 基座没有 offBluetoothDeviceFound，保留一个不持有页面的转发回调。
	let uniBleBroadcastListener = null
	let uniBleBroadcastReceiver = null

	function forwardUniBleBroadcast(result) {
		if (uniBleBroadcastReceiver) uniBleBroadcastReceiver(result)
	}
	/** 是否已在 ReadWriteOK(10) 下重试过心率/血氧实时上传 */
	let realUploadRetriedOnRwOk = false
	/** type -> 最近一条记录指纹，推送触发拉取后用于去重提示 */
	let historyFingerprint = {}
	/** Constants.BLEState（YCBTClient.connectState） */
	const BLE_STATE = {
		Disconnect: 3,
		Disconnecting: 4,
		Connecting: 5,
		Connected: 6,
		CharacteristicNotification: 9,
		ReadWriteOK: 10
	}
	/** 插件 BluetoothState：仅 connectState==10 时才映射为 connected=2 */
	const PLUGIN_BLE_STATE = {
		off: 0,
		on: 1,
		connected: 2,
		connectFailed: 3,
		disconnected: 4
	}

	export default {
		components: {
			ApiV2HealthPanel
		},
		data() {
			return {
				apiV2DeviceId: '',
				apiV2Ready: false,
				apiV2Active: false,
				bpMonitorInterval: '20',
				bpMonitorBusy: false,
				bpMonitorMessage: '',
				scanning: false,
				connecting: false,
				deviceList: [],
				deviceInfoList: DEVICE_MENU,
				showListView: true,
				message: '',
				broadcastListening: false,
				broadcastDeviceId: UNI_BLE_BROADCAST_DEVICE_ID,
				broadcastPacket: null,
				broadcastPacketCount: 0,
				blutoothStatus: 0
			}
		},
		watch: {
			apiV2DeviceId() {
				this._bpMonitorRequest = null
				this.bpMonitorBusy = false
				const interval = this.readHealthMonitorInterval(this.apiV2DeviceId)
				this.bpMonitorInterval = String(interval || 20)
				this.bpMonitorMessage = interval ? '已保存间隔：' + interval + ' 分钟' : ''
			}
		},
		onShow() {
			this._watchDisposed = false
			currentWatchPage = this
			this.apiV2Active = true
			this.apiV2DeviceId = String(identifier || '')
			this._uniBleBroadcastActive = true
			this._uniBleNotifyDisposed = false
			this.initMethods()
			if (!androidPushReady) {
				this.showListView = true
			} else {
				this.apiV2Ready = !this.isAndroid() || this.isAndroidBleReady(this.getNativeConnectState())
				this.startUniBleNotify()
				this.startApiV2HealthEvents()
			}
		},
		onHide() {
			this.apiV2Active = false
			this.stopApiV2HealthEvents()
			this._uniBleBroadcastActive = false
			this.stopUniBleBroadcast()
		},
		onUnload() {
			this._watchDisposed = true
			this.stopApiV2HealthEvents()
			this._connectGeneration = (this._connectGeneration || 0) + 1
			if (currentWatchPage === this) currentWatchPage = null;
			(this._bleStateUnsubscribers || []).forEach(unsubscribe => unsubscribe())
			this._bleStateUnsubscribers = null
			this.clearWatchTimers()
			this.apiV2Active = false
			this._uniBleBroadcastActive = false
			this.stopUniBleBroadcast()
			this._uniBleNotifyDisposed = true
			this.stopUniBleNotify()
		},
		methods: {
			readHealthMonitorInterval(deviceId = identifier) {
				if (!deviceId) return null
				const cached = this._healthMonitorIntervals && this._healthMonitorIntervals[deviceId]
				if (cached) return cached
				try {
					const value = Number(uni.getStorageSync('ycHealthMonitorInterval:' + deviceId))
					return Number.isInteger(value) && value >= 1 && value <= 60 ? value : null
				} catch (_) {
					return null
				}
			},
			async setBloodPressureInterval() {
				if (!this.apiV2Ready || !this.apiV2Active || this.bpMonitorBusy || this._uniBleDisconnecting)
				return false
				const text = String(this.bpMonitorInterval).trim()
				const interval = /^\d+$/.test(text) ? Number(text) : NaN
				if (!Number.isInteger(interval) || interval < 1 || interval > 60) {
					this.bpMonitorMessage = '请输入 1–60 分钟的整数间隔';
					return false
				}
				const request = {
					deviceId: identifier,
					generation: this._connectGeneration || 0
				}
				this._bpMonitorRequest = request
				this.bpMonitorBusy = true
				this.bpMonitorMessage = '正在设置血压定时间隔…'
				try {
					const result = await this.callWatchPlugin('setDeviceHealthMonitoringMode', [
						[1, interval]
					])
					// 所附 Android 插件把实际状态放在 data（0/1/2），外层 code 固定为 0。
					if (this.isAndroid() && result.code === 0 && [1, 2, '1', '2'].includes(result.data)) result.code =
						Number(result.data)
					logApiV2Data('血压定时间隔 ' + interval + ' 分钟 device=' + request.deviceId, result)
					if (this._bpMonitorRequest !== request || !this.isCurrentWatchRequest(request.generation, request
							.deviceId)) return false
					if (result.code !== 0) {
						this.bpMonitorMessage = result.message || '设置失败，返回码：' + result.code;
						return false
					}
					if (!this._healthMonitorIntervals) this._healthMonitorIntervals = {}
					this._healthMonitorIntervals[request.deviceId] = interval
					this.bpMonitorMessage = '已设置：每 ' + interval + ' 分钟测量一次'
					try {
						uni.setStorageSync('ycHealthMonitorInterval:' + request.deviceId, interval)
					} catch (error) {
						console.warn('[monitor] 保存间隔失败', error)
					}
					return true
				} finally {
					if (this._bpMonitorRequest === request) {
						this._bpMonitorRequest = null;
						this.bpMonitorBusy = false
					}
				}
			},
			startApiV2HealthEvents() {
				if (!this.apiV2Active || !this.apiV2DeviceId || this._watchDisposed || this._uniBleDisconnecting) return
				// 仅日志监听允许已建立 GATT 连接的状态，测量按钮仍等待 ReadWriteOK(10)。
				if (!this.apiV2Ready && !(this.isAndroid() && this.isAndroidGattConnected(this.getNativeConnectState())))
					return
				const deviceId = this.apiV2DeviceId
				const generation = this._connectGeneration || 0
				const current = this._healthEventSession
				if (current && current.deviceId === deviceId && current.generation === generation) return
				this.stopApiV2HealthEvents()
				const session = {
					deviceId,
					generation,
					unsubscribers: []
				}
				this._healthEventSession = session
				try {
					prepareApiV2Events(ble, systemInfo)
					if (!globalEvent) globalEvent = uni.requireNativePlugin('globalEvent')
					Object.keys(API_V2_HEALTH_EVENT_LABELS).forEach(eventName => {
						session.unsubscribers.push(subscribeApiV2Event(globalEvent, eventName, payload => {
							if (this._healthEventSession === session) this.recordApiV2HealthEvent(
								eventName, payload)
						}))
						console.log('[API V2 健康广播] 已订阅 ' + API_V2_HEALTH_EVENT_LABELS[eventName] + ' event=' +
							eventName)
					})
					console.log('[API V2 健康广播] 已开始监听，设备=' + deviceId + '，等待设备上报数据')
				} catch (error) {
					this.stopApiV2HealthEvents()
					console.warn('[API V2 健康广播] 监听失败', error)
				}
			},
			stopApiV2HealthEvents() {
				const session = this._healthEventSession
				this._healthEventSession = null
				if (session) {
					session.unsubscribers.forEach(unsubscribe => unsubscribe())
					console.log('[API V2 健康广播] 已停止监听，设备=' + session.deviceId)
				}
			},
			recordApiV2HealthEvent(eventName, payload, source = 'globalEvent') {
				const session = this._healthEventSession
				if (!session || !eventName || !this.apiV2Active ||
					this._uniBleDisconnecting || !this.isCurrentWatchRequest(session.generation, session.deviceId)) return
				try {
					// 单独打印整个回调数据；即使 JSON 序列化失败，也能查看原始 payload。
					console.log('[API V2 广播原始数据] event=' + eventName + ' source=' + source + ' device=' + session.deviceId,
						payload)
					const data = typeof payload === 'string' ? payload : JSON.stringify(payload)
					console.log('[API V2 健康广播] 收到数据 ' + (API_V2_HEALTH_EVENT_LABELS[eventName] || eventName) + ' event=' +
						eventName +
						' source=' + source + ' device=' + session.deviceId + ' data=' + data)
				} catch (error) {
					console.warn('[API V2 健康广播] 数据打印失败', eventName, error)
				}
			},
			callWatchPlugin(method, args = [], timeoutMs = 10000) {
				return new Promise(resolve => {
					let settled = false
					const timer = setTimeout(() => finish({
						code: -1,
						message: '蓝牙指令响应超时：' + method
					}), timeoutMs)
					const finish = raw => {
						if (settled) return
						settled = true
						clearTimeout(timer)
						resolve(normalizeApiV2Result(raw))
					}
					try {
						if (!ble || typeof ble[method] !== 'function') finish({
							code: -2,
							message: '当前插件不支持：' + method
						})
						else ble[method](...args, finish)
					} catch (error) {
						finish({
							code: -1,
							message: error.message
						})
					}
				})
			},
			isCurrentWatchRequest(generation, deviceId) {
				return !this._watchDisposed && generation === (this._connectGeneration || 0) && deviceId === identifier
			},
			clearWatchTimers() {
				this.clearConnectReadyTimer()
				this.clearRwOkRetryTimer()
				if (healthQueryTimer) clearTimeout(healthQueryTimer)
				healthQueryTimer = null
				pendingQueryTypes = [];
				(this._watchTimers || []).forEach(timer => clearTimeout(timer))
				this._watchTimers = []
			},
			deferWatchTask(callback, delay) {
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				if (!this._watchTimers) this._watchTimers = []
				const timer = setTimeout(() => {
					this._watchTimers = this._watchTimers.filter(value => value !== timer)
					if (this.isCurrentWatchRequest(generation, deviceId) && !this._uniBleDisconnecting) callback()
				}, delay)
				this._watchTimers.push(timer)
			},
			invalidateWatchConnection() {
				this.stopApiV2HealthEvents()
				this._connectGeneration = (this._connectGeneration || 0) + 1
				this.apiV2Ready = false
				this.connecting = false
				androidPushReady = false
				realUploadRetriedOnRwOk = false
				this.clearWatchTimers()
				this.stopUniBleNotify()
				this.showListView = true
				uni.hideLoading()
			},
			syncConnectedDeviceSettings() {
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				const key = deviceId + ':' + generation
				if (!this.apiV2Ready || this._settingsSyncedFor === key) return
				this._settingsSyncedFor = key
				this.callWatchPlugin('setDeviceSyncPhoneTime').then(res => {
					if (this.isCurrentWatchRequest(generation, deviceId)) this.appendLog('[同步手机时间] ' + JSON
						.stringify(res))
				})
				this.callWatchPlugin('setDeviceLanguage', [0x01]).then(res => {
					if (this.isCurrentWatchRequest(generation, deviceId)) this.appendLog('[设置语言] ' + JSON
						.stringify(res))
				})
			},
			parseUniBleBroadcastV2(bytes) {
				const invalid = error => ({
					values: null,
					error
				})
				if (!Array.isArray(bytes) || bytes.some(value => !Number.isInteger(value) || value < 0 || value > 255)) {
					return invalid('厂商数据格式无效，保留原始数据。')
				}
				if (bytes.length < 29) return invalid('厂商数据不足 29 字节，暂不解析（当前 ' + bytes.length + ' 字节）。')
				// 按提供的 V2 示例：10 78 E8 03 75 01 02 01 ...，偏移从公司 ID 开始。
				// 公司 ID 不匹配时只提示，后续字段仍按原偏移解析。
				// 文档标题为 V2，但包内“协议版本”字段明确为 01。
				if (bytes[5] !== 0x01) return invalid('暂不支持此协议版本：0x' + bytes[5].toString(16).toUpperCase())
				if ((bytes[4] & 0x0f) > 9 || bytes[22] > 99) return invalid('睡眠或体温的小数字段不符合 V2 规则，保留原始数据。')
				const uint16LE = offset => bytes[offset] | (bytes[offset + 1] << 8)
				const hexByte = value => ('0' + value.toString(16)).slice(-2).toUpperCase()
				const companyId = '0x' + hexByte(bytes[0]) + hexByte(bytes[1])
				return {
					values: {
						companyId,
						distanceMeters: uint16LE(2),
						sleepHours: (bytes[4] >> 4) + (bytes[4] & 0x0f) / 10,
						protocolVersionHex: hexByte(bytes[5]),
						firmwareVersionCode: uint16LE(6),
						firmwareVersion: 'V' + bytes[7] + '.' + String(bytes[6]).padStart(2, '0'),
						ringNumber: bytes[8],
						colorIndex: bytes[9],
						reservedHex: '0x' + hexByte(bytes[10]) + hexByte(bytes[11]),
						systolic: bytes[12],
						diastolic: bytes[13],
						steps: uint16LE(14),
						heartRate: bytes[16],
						bloodOxygen: bytes[17],
						calories: uint16LE(18),
						batteryPercent: bytes[20],
						temperatureCelsius: Number((bytes[21] + bytes[22] / 100).toFixed(2)),
						mac1: bytes.slice(23, 29).map(hexByte).join(':')
					},
					error: '',
					warning: companyId === '0x1078' ? '' : '公司 ID 与示例不同，已按 V2 格式继续解析。'
				}
			},
			// 广播包通过设备发现接收，不建立 GATT 连接、不订阅特征值。
			startUniBleBroadcast() {
				if (!this._uniBleBroadcastActive || !this.showListView || this._uniBleBroadcastSession) return
				const session = {
					cancelled: false,
					ownsDiscovery: false,
					listener: null
				}
				this._uniBleBroadcastSession = session
				this.broadcastListening = true
				this.broadcastPacket = null
				this.broadcastPacketCount = 0
				const active = () => this._uniBleBroadcastActive && this._uniBleBroadcastSession === session && !session
					.cancelled
				const request = (method, options = {}) => new Promise((resolve, reject) => {
					if (!active()) return reject(new Error('广播监听已停止'))
					method.call(uni, {
						...options,
						success: resolve,
						fail: reject
					})
				})
				const toBytes = value => {
					if (!value) return []
					const bytes = ArrayBuffer.isView(value) ?
						new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value)
					return Array.from(bytes)
				}
				const hex = bytes => bytes.map(byte => ('0' + byte.toString(16)).slice(-2).toUpperCase()).join(' ')
				// 上一次扫描彻底停止后才开始，避免迟到的回调停止新扫描。
				session.promise = (this._uniBleBroadcastStopped || Promise.resolve()).then(async () => {
					if (!active()) return
					try {
						if (this.isAndroid() && typeof plus !== 'undefined' && plus.android) {
							const permissions = parseInt(plus.os.version, 10) >= 12 ? [
								'android.permission.BLUETOOTH_SCAN', 'android.permission.BLUETOOTH_CONNECT'
							] : Array.from(new Set(ANDROID_LOCATION_PERMISSIONS))
							await new Promise((resolve, reject) => {
								plus.android.requestPermissions(permissions, result => {
									const denied = [...(result.deniedPresent || []), ...(result
										.deniedAlways || [])]
									if (denied.length) reject(new Error('蓝牙扫描权限未授权：' + denied
										.join(', ')))
									else resolve()
								}, reject)
							})
						}
						await request(uni.openBluetoothAdapter)
						const state = await request(uni.getBluetoothAdapterState)
						if (!active()) return
						session.listener = result => {
							if (!active()) return
							const devices = Array.isArray(result) ? result : (result && result.devices) ||
								[]
							devices.forEach(device => {
								const deviceId = String(device && device.deviceId || '').trim()
									.replace(/-/g, ':').toUpperCase()
								if (deviceId !== UNI_BLE_BROADCAST_DEVICE_ID) return
								const advertisDataBytes = toBytes(device.advertisData)
								const decoded = this.parseUniBleBroadcastV2(advertisDataBytes)
								const serviceDataBytes = {}
								const serviceDataHex = {}
								Object.keys(device.serviceData || {}).forEach(uuid => {
									serviceDataBytes[uuid] = toBytes(device.serviceData[
										uuid])
									serviceDataHex[uuid] = hex(serviceDataBytes[uuid])
								})
								const packet = {
									receivedAt: new Date().toLocaleTimeString(),
									deviceId: device.deviceId,
									name: device.name || device.localName || '',
									localName: device.localName || '',
									RSSI: device.RSSI,
									advertisDataBytes,
									advertisDataHex: hex(advertisDataBytes),
									parsed: decoded.values,
									parseError: decoded.error,
									parseWarning: decoded.warning || '',
									advertisServiceUUIDs: device.advertisServiceUUIDs || [],
									serviceDataBytes,
									serviceDataHex
								}
								// 原始字节与本包解析结果一起保存，避免显示上一包的旧数值。
								this.broadcastPacket = packet
								this.broadcastPacketCount++
								console.log('[uni BLE 广播] RX', packet)
								if (packet.parsed) {
									const values = packet.parsed
									console.log('[uni BLE 广播] 数据名称与数值', {
										'设备 ID': packet.deviceId,
										'血压－收缩压（高压，mmHg）': values.systolic,
										'血压－舒张压（低压，mmHg）': values.diastolic,
										'心率（次/分）': values.heartRate,
										'血氧（%）': values.bloodOxygen,
										'体温（℃）': values.temperatureCelsius,
										'步数（步）': values.steps,
										'里程（米）': values.distanceMeters,
										'睡眠（小时）': values.sleepHours,
										'卡路里（kcal）': values.calories,
										'电量（%）': values.batteryPercent
									})
								}
							})
						}
						uniBleBroadcastReceiver = session.listener
						if (!uniBleBroadcastListener) {
							uni.onBluetoothDeviceFound(forwardUniBleBroadcast)
							uniBleBroadcastListener = forwardUniBleBroadcast
						}
						if (!state.discovering) {
							await request(uni.startBluetoothDevicesDiscovery, {
								allowDuplicatesKey: true,
								interval: 0
							})
							session.ownsDiscovery = true
						}
						if (active()) this.appendLog('[uni BLE 广播] ' + (state.discovering ?
							'正在监听已有扫描任务的广播' : '已开始监听，无需连接设备'), {
							deviceId: UNI_BLE_BROADCAST_DEVICE_ID
						})
					} catch (error) {
						if (!active()) return
						this.appendLog('[uni BLE 广播] 启动失败', error.errMsg || error.message || error)
						this.stopUniBleBroadcast()
					}
				})
				return session.promise
			},
			stopUniBleBroadcast() {
				const session = this._uniBleBroadcastSession
				if (!session) return this._uniBleBroadcastStopped || Promise.resolve()
				this._uniBleBroadcastSession = null
				this.broadcastListening = false
				session.cancelled = true
				if (session.listener && uniBleBroadcastReceiver === session.listener) {
					uniBleBroadcastReceiver = null
					if (uniBleBroadcastListener && typeof uni.offBluetoothDeviceFound === 'function') {
						uni.offBluetoothDeviceFound(uniBleBroadcastListener)
						uniBleBroadcastListener = null
					}
				}
				this._uniBleBroadcastStopped = Promise.resolve(session.promise).then(() => {
					// 只停止本页启动的扫描，不关闭蓝牙适配器或其他连接。
					if (!session.ownsDiscovery) return
					session.ownsDiscovery = false
					return new Promise(resolve => {
						try {
							uni.stopBluetoothDevicesDiscovery({
								fail: error => console.warn('[uni BLE 广播] 停止扫描失败', error),
								complete: resolve
							})
						} catch (error) {
							console.warn('[uni BLE 广播] 停止扫描失败', error)
							resolve()
						}
					})
				})
				return this._uniBleBroadcastStopped
			},
			// 仅本页使用 uni 接收原始通知，YC 插件仍负责原有业务数据。
			startUniBleNotify() {
				const deviceId = String(identifier || '').trim()
				if (!deviceId || this._uniBleNotifyDisposed || this._uniBleDisconnecting) return
				if (this._uniBleNotifySession && this._uniBleNotifySession.deviceId === deviceId) {
					return this._uniBleNotifySession.promise
				}
				this.stopUniBleNotify()
				const session = {
					deviceId,
					cancelled: false,
					ownsConnection: false,
					listener: null
				}
				this._uniBleNotifySession = session
				const active = () => this._uniBleNotifySession === session && !session.cancelled
				const log = (message, data) => this.appendLog('[uni BLE] ' + message, data || {})
				const request = (method, options = {}) => new Promise((resolve, reject) => {
					if (!active()) return reject(new Error('通知监听已停止'))
					try {
						method.call(uni, {
							...options,
							success: result => {
								if (method === uni.createBLEConnection) session.ownsConnection = true
								if (!active()) {
									this.closeUniBleNotifyConnection(session)
									return reject(new Error('通知监听已停止'))
								}
								resolve(result || {})
							},
							fail: reject
						})
					} catch (error) {
						reject(error)
					}
				})
				session.listener = res => {
					if (!active() || String(res.deviceId || '').toUpperCase() !== deviceId.toUpperCase()) return
					const value = res.value
					const bytes = Array.from(ArrayBuffer.isView(value) ?
						new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value))
					log('RX 收到通知', {
						deviceId: res.deviceId,
						serviceId: res.serviceId,
						characteristicId: res.characteristicId,
						length: bytes.length,
						hex: bytes.map(byte => ('0' + byte.toString(16)).slice(-2).toUpperCase()).join(' '),
						bytes
					})
				}
				// 等待上一次连接关闭，防止迟到的回调关闭新连接。
				session.promise = (this._uniBleNotifyStopped || Promise.resolve()).then(async () => {
					if (!active()) return
					try {
						await request(uni.openBluetoothAdapter)
						uni.onBLECharacteristicValueChange(session.listener)
						let discovery
						try {
							discovery = await request(uni.getBLEDeviceServices, {
								deviceId
							})
						} catch (error) {
							if (!active()) return
							if (![10002, 10006].includes(Number(error.errCode))) throw error
							// SDK 的连接不一定被 uni 管理，只有 uni 未连接时才补建连接。
							log('建立 uni 通知连接', {
								deviceId
							})
							try {
								await request(uni.createBLEConnection, {
									deviceId,
									timeout: 10000
								})
							} catch (connectError) {
								if (Number(connectError.errCode) !== 10010) throw connectError
							}
							discovery = await request(uni.getBLEDeviceServices, {
								deviceId
							})
						}
						log('服务列表', {
							deviceId,
							services: discovery.services || []
						})
						const subscribed = new Set()
						for (const service of discovery.services || []) {
							if (!active()) return
							const serviceId = service.uuid
							if (!serviceId) continue
							try {
								const result = await request(uni.getBLEDeviceCharacteristics, {
									deviceId,
									serviceId
								})
								log('特征值列表', {
									deviceId,
									serviceId,
									characteristics: result.characteristics || []
								})
								for (const characteristic of result.characteristics || []) {
									if (!active()) return
									const properties = characteristic.properties || {}
									const characteristicId = characteristic.uuid
									if (!characteristicId || (!properties.notify && !properties.indicate))
										continue
									const key = (serviceId + '/' + characteristicId).toUpperCase()
									if (subscribed.has(key)) continue
									try {
										await request(uni.notifyBLECharacteristicValueChange, {
											deviceId,
											serviceId,
											characteristicId,
											state: true
										})
										subscribed.add(key)
										log('notify 开启成功', {
											deviceId,
											serviceId,
											characteristicId
										})
									} catch (error) {
										if (!active()) return
										log('notify 开启失败', {
											deviceId,
											serviceId,
											characteristicId,
											...error
										})
									}
								}
							} catch (error) {
								if (!active()) return
								log('获取特征值失败', {
									deviceId,
									serviceId,
									...error
								})
							}
						}
						if (!active()) return
						log(subscribed.size ? '等待设备通知数据' : '没有成功订阅的通知特征值', {
							deviceId,
							count: subscribed.size
						})
						if (!subscribed.size) this.stopUniBleNotify()
					} catch (error) {
						if (!active()) return
						// log('通知初始化失败', {
						// 	deviceId,
						// 	errCode: error.errCode,
						// 	errMsg: error.errMsg || error.message
						// })
						this.stopUniBleNotify()
					}
				})
				return session.promise
			},
			stopUniBleNotify() {
				const session = this._uniBleNotifySession
				if (!session) return
				this._uniBleNotifySession = null
				session.cancelled = true
				if (typeof uni.offBLECharacteristicValueChange === 'function') {
					uni.offBLECharacteristicValueChange(session.listener)
				}
				this.closeUniBleNotifyConnection(session)
				this._uniBleNotifyStopped = Promise.resolve(session.promise).then(() => session.closePromise)
			},
			closeUniBleNotifyConnection(session) {
				// 仅释放本页创建的 uni 连接，不关闭全局适配器或已有连接。
				if (!session.ownsConnection) return
				session.ownsConnection = false
				session.closePromise = new Promise(resolve => {
					const fail = error => {
						console.warn('[uni BLE] 关闭通知连接失败', session.deviceId, error)
						resolve()
					}
					try {
						uni.closeBLEConnection({
							deviceId: session.deviceId,
							success: resolve,
							fail
						})
					} catch (error) {
						fail(error)
					}
				})
			},
			isValidScanDevice(item) {
				const address = item && (this.isAndroid() ? item.macAddress : item.identifier || item.deviceIdentifier ||
					item.macAddress)
				return !!String(address || '').trim()
			},
			isAndroid() {
				return systemInfo == 'android'
			},
			isAndroidOrIOS() {
				const type = uni.getSystemInfoSync().platform
				if (type === 'android') {
					systemInfo = 'android'
				} else if (type === 'ios') {
					systemInfo = 'ios'
				} else {
					systemInfo = 'other'
				}
			},
			initMethods() {
				if (this._pluginInitPromise) return this._pluginInitPromise
				this.isAndroidOrIOS()
				this._pluginInitPromise = new Promise(resolve => {
					let settled = false
					const timer = setTimeout(() => finish({
						code: -1,
						message: '蓝牙插件初始化超时'
					}), 10000)
					const finish = raw => {
						if (settled) return
						settled = true
						clearTimeout(timer)
						const result = normalizeApiV2Result(raw)
						if (!this._watchDisposed) {
							if (result.code === 0) this.bindGlobalBleEvent()
							else this.appendLog(result.message || '蓝牙插件初始化失败')
						}
						resolve(result.code === 0)
					}
					try {
						ble = requireYcBle();
						ble.initPlugin(finish)
					} catch (error) {
						finish({
							code: -1,
							message: error.message
						})
					}
				}).then(ready => {
					if (!ready) this._pluginInitPromise = null
					return ready
				})
				return this._pluginInitPromise
			},
			/** 把原生类方法打印成和 uni 插件对象类似的 JSON */
			dumpJavaClassMethods(className) {
				if (!this.isAndroid() || typeof plus === 'undefined' || !plus.android) {
					return null
				}
				try {
					const ReflectArray = plus.android.importClass('java.lang.reflect.Array')
					const Modifier = plus.android.importClass('java.lang.reflect.Modifier')
					let klass = null
					try {
						const loader = plus.android.runtimeMainActivity().getClassLoader()
						klass = plus.android.invoke(loader, 'loadClass', className)
					} catch (e1) {
						console.warn('[dump] loadClass 失败', className, e1)
					}
					if (!klass) {
						const JavaClass = plus.android.importClass('java.lang.Class')
						klass = plus.android.invoke(JavaClass, 'forName', className)
					}
					if (!klass) {
						// importClass 后再取 .class
						const Imported = plus.android.importClass(className)
						if (Imported) {
							klass = plus.android.invoke(Imported, 'getClass')
							if (!klass && Imported.class) {
								klass = Imported.class
							}
						}
					}
					if (!klass) {
						throw new Error('Class 为 null: ' + className)
					}
					const methods = plus.android.invoke(klass, 'getDeclaredMethods')
					const len = ReflectArray.getLength(methods)
					const map = {}
					for (let i = 0; i < len; i++) {
						const m = ReflectArray.get(methods, i)
						const name = String(plus.android.invoke(m, 'getName'))
						const mods = Number(plus.android.invoke(m, 'getModifiers'))
						const isStatic = !!Modifier.isStatic(mods)
						const params = plus.android.invoke(m, 'getParameterTypes')
						const pLen = ReflectArray.getLength(params)
						const paramNames = []
						for (let j = 0; j < pLen; j++) {
							const p = ReflectArray.get(params, j)
							paramNames.push(String(plus.android.invoke(p, 'getSimpleName')))
						}
						const key = name + '(' + paramNames.join(',') + ')' + (isStatic ? ' [static]' : '')
						map[key] = 'function() { [native code] }'
					}
					const ctors = plus.android.invoke(klass, 'getDeclaredConstructors')
					const cLen = ReflectArray.getLength(ctors)
					for (let i = 0; i < cLen; i++) {
						const c = ReflectArray.get(ctors, i)
						const params = plus.android.invoke(c, 'getParameterTypes')
						const pLen = ReflectArray.getLength(params)
						const paramNames = []
						for (let j = 0; j < pLen; j++) {
							const p = ReflectArray.get(params, j)
							paramNames.push(String(plus.android.invoke(p, 'getSimpleName')))
						}
						map['<init>(' + paramNames.join(',') + ')'] = 'function() { [native code] }'
					}
					return map
				} catch (e) {
					console.warn('[dump] 读取失败 ' + className, e)
					return null
				}
			},
			/** 把 uni.requireNativePlugin 对象打印成方法名 map */
			dumpJsPluginMethods(pluginObj) {
				if (!pluginObj || typeof pluginObj !== 'object') return null
				const map = {}
				Object.keys(pluginObj).forEach((key) => {
					const v = pluginObj[key]
					map[key] = typeof v === 'function' ? 'function() { [native code] }' : v
				})
				return map
			},
			printNativeConstructors() {
				if (ble) {
					console.log('[ctor/methods] bluetooth-ycSdkPlugin(JS)=', this.dumpJsPluginMethods(ble))
				}
				const names = [
					'com.android.bluetooth.ycSdkPlugin.BluetoothPlugin',
					'com.yucheng.ycbtsdk.YCBTClient'
				]
				names.forEach((name) => {
					const map = this.dumpJavaClassMethods(name)
					console.log('[ctor/methods] ' + name + '=', map)
					// if (map) {
					// 	console.log('[ctor/methods] ' + name + ' JSON=' + JSON.stringify(map, null, 2))
					// }
				})
			},
			parsePluginBleState(res) {
				if (res == null) return NaN
				if (typeof res === 'string') {
					try {
						res = JSON.parse(res)
					} catch (_) {
						return NaN
					}
				}
				if (typeof res === 'number') return res
				if (!res || (res.code !== undefined && Number(res.code) !== 0)) return NaN
				if (res.bluetoothStateChange != null) return Number(res.bluetoothStateChange)
				if (res.data != null) return this.parsePluginBleState(res.data)
				return NaN
			},
			bindGlobalBleEvent() {
				if (this._bleStateUnsubscribers) return
				try {
					prepareApiV2Events(ble, systemInfo)
					globalEvent = uni.requireNativePlugin('globalEvent')
					console.log('globalEvent', globalEvent)
				} catch (e) {
					console.warn('[globalEvent] 加载失败', e)
					return
				}
				if (!globalEvent || typeof globalEvent.addEventListener !== 'function') {
					console.warn('[globalEvent] addEventListener 不可用', globalEvent)
					return
				}
				const onState = (eventName, res) => {
					if (this._watchDisposed || currentWatchPage !== this) return
					console.log('蓝牙状态[' + eventName + ']' + JSON.stringify(res))
					const state = this.parsePluginBleState(res)
					this.blutoothStatus = state
					this.appendLog('[globalEvent] ' + eventName + ' ' + JSON.stringify(res))
					if (state === PLUGIN_BLE_STATE.connected) {
						this.onPluginBleConnected()
					} else if (['bluetoothStateChange', 'bleStateChangeEvent'].includes(eventName) && [PLUGIN_BLE_STATE
							.off, PLUGIN_BLE_STATE.disconnected, PLUGIN_BLE_STATE.connectFailed
						].includes(state)) {
						this.invalidateWatchConnection()
						this.showListView = true
					}
				}
				const eventNames = [
					'bluetoothStateChange',
					'bleStateChangeEvent'
				]
				this._bleStateUnsubscribers = []
				eventNames.forEach((eventName) => {
					try {
						this._bleStateUnsubscribers.push(subscribeApiV2Event(globalEvent, eventName, res =>
							onState(eventName, res)))
						console.log('[globalEvent] 已监听', eventName)
					} catch (e) {
						console.warn('[globalEvent] 监听失败', eventName, e)
					}
				})
				console.log('[globalEvent] 绑定完成, 共', eventNames.length, '个事件')
			},
			onPluginBleConnected() {
				if (this._watchDisposed || this._uniBleDisconnecting) return
				this.apiV2Ready = !this.isAndroid() || this.getNativeConnectState() === BLE_STATE.ReadWriteOK
				this.connecting = false
				if (!this.isAndroid()) androidPushReady = true
				this.syncConnectedDeviceSettings()
				this.startApiV2HealthEvents()
				this.stopUniBleBroadcast()
				this.startUniBleNotify()
				uni.hideLoading()
				this.showListView = false
				this.appendLog('[globalEvent] 设备已连接，拉取健康数据')
				this.scheduleHealthQuery([2, 3, 4, 6, 7], 800)
				if (this.isAndroid()) {
					this.waitForAndroidBleReady()
				}
			},
			isJavaProxy(obj) {
				return !!(obj && typeof obj === 'object' && (obj.__TYPE__ === 'JSBObject' ||
					obj.className === 'java.util.HashMap' ||
					(typeof obj.className === 'string' && obj.className.indexOf('java.') === 0)))
			},
			javaByteArrayToJs(value) {
				const ReflectArray = plus.android.importClass('java.lang.reflect.Array')
				const len = ReflectArray.getLength(value)
				const bytes = []
				for (let i = 0; i < len; i++) {
					bytes.push(ReflectArray.getByte(value, i) & 0xff)
				}
				return bytes
			},
			/** fastjson 会把 byte[] 编成 base64 字符串 */
			decodeDatasBytes(datas) {
				if (datas == null) return []
				if (Array.isArray(datas)) {
					return datas.map((n) => Number(n) & 0xff)
				}
				if (typeof datas === 'string') {
					try {
						const Base64 = plus.android.importClass('android.util.Base64')
						const arr = Base64.decode(datas, 0)
						return this.javaByteArrayToJs(arr)
					} catch (e) {
						console.warn('[push] base64 datas 解码失败', e)
						return []
					}
				}
				try {
					const clsName = String(
						plus.android.invoke(plus.android.invoke(datas, 'getClass'), 'getName') || ''
					)
					if (clsName === '[B') {
						return this.javaByteArrayToJs(datas)
					}
				} catch (e2) {}
				return []
			},
			javaValueToJs(value, depth) {
				if (value == null || depth > 4) return value
				const t = typeof value
				if (t === 'string' || t === 'number' || t === 'boolean') return value
				if (!this.isJavaProxy(value) && t === 'object' && !value.getClass) {
					if (Array.isArray(value)) {
						return value.map((v) => this.javaValueToJs(v, depth + 1))
					}
					return value
				}
				try {
					const clsName = String(
						plus.android.invoke(plus.android.invoke(value, 'getClass'), 'getName') || ''
					)
					if (clsName === '[B') {
						return this.javaByteArrayToJs(value)
					}
					if (clsName.indexOf('HashMap') >= 0 || clsName.indexOf('Map') >= 0) {
						return this.javaMapToObject(value, depth + 1)
					}
					if (clsName.indexOf('Integer') >= 0 || clsName.indexOf('Long') >= 0 ||
						clsName.indexOf('Short') >= 0 || clsName.indexOf('Byte') >= 0 ||
						clsName.indexOf('Double') >= 0 || clsName.indexOf('Float') >= 0) {
						return Number(plus.android.invoke(value, 'doubleValue'))
					}
					if (clsName.indexOf('Boolean') >= 0) {
						return !!plus.android.invoke(value, 'booleanValue')
					}
					if (clsName === 'java.lang.String') {
						return String(value)
					}
				} catch (e) {}
				try {
					return String(plus.android.invoke(value, 'toString'))
				} catch (e2) {
					return value
				}
			},
			/**
			 * uni-app plus.android 回调里的 HashMap 是 JSBObject 代理，不能 JSON.stringify。
			 * 优先 keySet（保留 byte[]），fastjson 作兜底。
			 */
			javaMapToObject(map, depth) {
				if (!map) return null
				if (depth == null) depth = 0
				if (!this.isJavaProxy(map) && typeof map === 'object' && map.dataType !== undefined) {
					return map
				}
				try {
					plus.android.importClass(map)
					const result = {}
					const keySet = plus.android.invoke(map, 'keySet')
					const iterator = plus.android.invoke(keySet, 'iterator')
					while (plus.android.invoke(iterator, 'hasNext')) {
						const key = String(plus.android.invoke(iterator, 'next'))
						const raw = plus.android.invoke(map, 'get', key)
						result[key] = this.javaValueToJs(raw, depth + 1)
					}
					if (Object.keys(result).length) return result
				} catch (e2) {
					console.warn('[push] keySet map 失败', e2)
				}
				try {
					const Fastjson = plus.android.importClass('com.alibaba.fastjson.JSON')
					const jsonStr = Fastjson.toJSONString(map)
					if (jsonStr && typeof jsonStr === 'string' && jsonStr.charAt(0) === '{') {
						const parsed = JSON.parse(jsonStr)
						if (typeof parsed.datas === 'string') {
							parsed.datas = this.decodeDatasBytes(parsed.datas)
						}
						return parsed
					}
				} catch (e) {
					console.warn('[push] fastjson map 失败', e)
				}
				const knownKeys = ['dataType', 'data', 'datas', 'sportState', 'sportType',
					'heartValue', 'heartRate', 'bloodSBP', 'bloodDBP', 'OOValue',
					'bloodOxygenValue', 'bloodOxygen', 'step', 'sportStep', 'calories',
					'sportCalorie', 'distance', 'sportDistance', 'systolicBloodPressure',
					'diastolicBloodPressure', 'pressureValue', 'signalValue',
					'deviceSportStateChange', 'deviceHealthDataMeasureStateChange'
				]
				const fallback = {}
				knownKeys.forEach((k) => {
					try {
						const v = plus.android.invoke(map, 'get', k)
						if (v != null) fallback[k] = this.javaValueToJs(v, depth + 1)
					} catch (e3) {}
				})
				return fallback
			},
			mapGetNumber(map, key) {
				if (!map) return undefined
				try {
					let v
					if (this.isJavaProxy(map) || (map.get && typeof map.get === 'function')) {
						v = plus.android.invoke(map, 'get', key)
					} else {
						v = map[key]
					}
					if (v == null) return undefined
					if (typeof v === 'number') return v
					try {
						return Number(plus.android.invoke(v, 'intValue'))
					} catch (e) {
						return Number(v)
					}
				} catch (e2) {
					return undefined
				}
			},
			appendLog() {
				const parts = []
				for (let i = 0; i < arguments.length; i++) {
					const t = arguments[i]
					parts.push(typeof t === 'string' ? t : JSON.stringify(t))
				}
				const line = parts.join(' ')
				console.log(line)
				setTimeout(() => {
					if (!this._watchDisposed) this.message = line
				}, 0)
			},
			getNativeConnectState() {
				try {
					const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					return Number(YCBTClient.connectState())
				} catch (e) {
					return -1
				}
			},
			isAndroidBleReady(state) {
				return Number(state) === BLE_STATE.ReadWriteOK
			},
			isAndroidGattConnected(state) {
				const s = Number(state)
				return s >= BLE_STATE.Connected && s <= BLE_STATE.ReadWriteOK
			},
			clearConnectReadyTimer() {
				if (connectReadyTimer) {
					clearTimeout(connectReadyTimer)
					connectReadyTimer = null
				}
			},
			clearRwOkRetryTimer() {
				if (rwOkRetryTimer) {
					clearTimeout(rwOkRetryTimer)
					rwOkRetryTimer = null
				}
			},
			registerAndroidBleStateChange() {
				if (!this.isAndroid() || androidBleStateRegistered) return
				if (typeof plus === 'undefined' || !plus.android) return
				try {
					const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					const cb = plus.android.implements(
						'com.yucheng.ycbtsdk.response.BleConnectResponse', {
							onConnectResponse: function(code) {
								const self = currentWatchPage
								if (!self || self._watchDisposed) return
								const st = Number(code)
								console.log('[ble] registerBleStateChange=', st)
								if (st === BLE_STATE.Disconnect || st === BLE_STATE.Disconnecting) {
									self.invalidateWatchConnection()
								}
								if (st === BLE_STATE.ReadWriteOK) {
									self.onAndroidBleReady(st)
									return
								}
								if (!androidPushReady && self.isAndroidGattConnected(st)) {
									// 先到 6/9 不立刻初始化推送，继续等 10
									console.log('[ble] 已连接但未 ReadWriteOK，继续等待 state=', st)
								}
							}
						}
					)
					YCBTClient.registerBleStateChange(cb)
					androidBleStateRegistered = true
					console.log('[ble] registerBleStateChange 已注册')
				} catch (e) {
					console.warn('[ble] registerBleStateChange failed', e)
				}
			},
			waitForAndroidBleReady() {
				this.clearConnectReadyTimer()
				this.clearRwOkRetryTimer()
				realUploadRetriedOnRwOk = false
				this.registerAndroidBleStateChange()
				let tries = 0
				const maxWaitTries = 60 // 最多约 30s 等 ReadWriteOK(10)
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				const tick = () => {
					if (!this.isCurrentWatchRequest(generation, deviceId) || this._uniBleDisconnecting) return
					const st = this.getNativeConnectState()
					console.log('[ble] poll connectState=', st)
					if (this.isAndroidBleReady(st)) {
						this.onAndroidBleReady(st)
						return
					}
					tries++
					if (tries > maxWaitTries) {
						if (this.isAndroidGattConnected(st)) {
							this.appendLog('[ble] 等待 ReadWriteOK(10) 超时，当前 state=' + st + '，先初始化并稍后重试')
							this.onAndroidBleReady(st)
							return
						}
						this.appendLog('[ble] 等待 GATT 就绪超时，state=' + st)
						this.connecting = false
						this.showListView = true
						uni.hideLoading()
						return
					}
					connectReadyTimer = setTimeout(tick, 500)
				}
				tick()
			},
			/** 未到 10 就初始化后，继续盯到 10 再重开心率/血氧实时上传 */
			watchForReadWriteOk() {
				this.clearRwOkRetryTimer()
				let tries = 0
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				const tick = () => {
					if (!this.isCurrentWatchRequest(generation, deviceId) || this._uniBleDisconnecting) return
					const st = this.getNativeConnectState()
					console.log('[ble] watch ReadWriteOK poll=', st)
					if (st === BLE_STATE.ReadWriteOK) {
						this.retryHeartOxygenRealUpload('poll-to-10')
						return
					}
					tries++
					if (tries > 60) {
						this.appendLog('[ble] 后续仍未到 ReadWriteOK(10)，心率/血氧实时可能不可用')
						// 再强制开一次，部分机型停在 9 也能通
						this.retryHeartOxygenRealUpload('timeout-retry-at-' + st)
						return
					}
					rwOkRetryTimer = setTimeout(tick, 500)
				}
				tick()
			},
			retryHeartOxygenRealUpload(reason) {
				const st = this.getNativeConnectState()
				this.apiV2Ready = st === BLE_STATE.ReadWriteOK
				if (this.apiV2Ready && this.syncConnectedDeviceSettings) this.syncConnectedDeviceSettings()
				if (this.apiV2Ready && this.startApiV2HealthEvents) this.startApiV2HealthEvents()
				// 已在 10 成功重试过则跳过重复调用（到 10 的那次除外）
				if (realUploadRetriedOnRwOk && reason !== 'state-change-to-10' && reason !== 'poll-to-10') {
					return
				}
				console.log('[push] retry HR/SpO2 real upload, reason=', reason, 'state=', st)
				this.appendLog('[push] 重试心率/血氧实时上传 state=' + st + ' reason=' + reason)
				try {
					this.registerAndroidRealDataCallback()
					this.enableHeartRealUpload()
					this.enableBloodOxygenRealUpload()
					if (st === BLE_STATE.ReadWriteOK) {
						realUploadRetriedOnRwOk = true
						this.clearRwOkRetryTimer()
					}
				} catch (e) {
					console.warn('[push] retryHeartOxygenRealUpload failed', e)
				}
			},
			onAndroidBleReady(state) {
				if (this._watchDisposed || this._uniBleDisconnecting) return
				const st = Number(state)
				this.apiV2Ready = st === BLE_STATE.ReadWriteOK
				this.connecting = false
				this.showListView = false
				this.syncConnectedDeviceSettings()
				this.startApiV2HealthEvents()
				this.stopUniBleBroadcast()
				this.startUniBleNotify()
				if (androidPushReady) {
					// 先前在 9 初始化过，现在到了 10：补开心率/血氧实时通道
					if (st === BLE_STATE.ReadWriteOK) {
						this.retryHeartOxygenRealUpload('state-change-to-10')
					}
					return
				}
				androidPushReady = true
				this.clearConnectReadyTimer()
				uni.hideLoading()
				this.appendLog('[ble] GATT 已就绪 state=' + st)
				// 先注册实时回调并打开心率/血氧上传，再延迟配对，避免 createBond 打断实时通道
				this.setupAndroidDevicePush()
				if (st !== BLE_STATE.ReadWriteOK) {
					this.watchForReadWriteOk()
				} else {
					realUploadRetriedOnRwOk = true
				}
				this.deferWatchTask(() => {
					this.tryCreateBondAfterConnect()
				}, 5000)
			},
			queryHealthByTypes(types, opt) {
				if (this._watchDisposed || this._uniBleDisconnecting || !ble || typeof ble.queryDeviceHealthData !==
					'function') return
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				const options = opt || {}
				const uniq = Array.from(new Set([].concat(...types.map((t) => Array.isArray(t) ? t : [t]))
					.filter((t) => t !== undefined && t !== null)))
				uniq.forEach((type) => {
					const label = (HEALTH_QUERIES.find((q) => q.type === type) || {}).label || ('type=' + type)
					ble.queryDeviceHealthData(type, (queryRes) => {
						if (!this.isCurrentWatchRequest(generation, deviceId)) return
						logApiV2Data('健康历史数据 ' + label + ' type=' + type + ' device=' + deviceId, queryRes)
						queryRes = normalizeApiV2Result(queryRes)
						if (queryRes.code !== 0) {
							this.appendLog('[自动拉取失败] ' + label + ' ' + (queryRes.message || queryRes.code))
							return
						}
						this.appendLog('[自动拉取]' + label + ' ：')
						this.appendLog('[自动拉取数据] ' + JSON.stringify(queryRes && queryRes.data))
						this.detectHistoryChange(type, queryRes && queryRes.data, {
							silent: !!options.silent,
							forceToast: !!options.forceToast
						})
					})
				})
			},
			latestHistoryItem(data) {
				if (data == null) return null
				const list = Array.isArray(data) ? data : (data.list || data.data || null)
				if (!Array.isArray(list) || !list.length) {
					if (typeof data === 'object' && !Array.isArray(data)) return data
					return null
				}
				return list.slice().sort((a, b) => {
					const ta = Number(a.startTimeStamp || a.heartStartTime || a.startTime || a.time || 0)
					const tb = Number(b.startTimeStamp || b.heartStartTime || b.startTime || b.time || 0)
					return tb - ta
				})[0]
			},
			historyItemFingerprint(type, item) {
				if (!item) return ''
				const time = item.startTimeStamp || item.heartStartTime || item.startTime || item.time || ''
				if (type === 2) {
					return time + '|' + (item.heartRate != null ? item.heartRate : item.heartValue)
				}
				if (type === 4) {
					return time + '|' + item.bloodOxygen + '|' + item.temperature + '|' + item.respirationRate
				}
				if (type === 0) {
					return time + '|' + item.step + '|' + item.distance + '|' + item.calories
				}
				if (type === 1) {
					return time + '|' + (item.deepSleepSeconds || item.sleepLen || '')
				}
				if (type === 6) {
					return time + '|' + item.sportType + '|' + item.step
				}
				return time + '|' + JSON.stringify(item).slice(0, 120)
			},
			formatHistoryToast(type, item) {
				if (!item) return ''
				if (type === 2) {
					const hr = item.heartRate != null ? item.heartRate : item.heartValue
					return '新心率 ' + hr
				}
				if (type === 4) {
					if (item.bloodOxygen) return '新血氧 ' + item.bloodOxygen
					if (item.temperature) return '新体温 ' + item.temperature
					return '新组合数据'
				}
				if (type === 0) return '新步数 ' + item.step
				if (type === 1) return '新睡眠数据'
				if (type === 6) return '新运动数据'
				if (type === 7) return '新身体指数'
				return '新健康数据'
			},
			detectHistoryChange(type, data, opt) {
				const options = opt || {}
				const item = this.latestHistoryItem(data)
				const fp = this.historyItemFingerprint(type, item)
				const prev = historyFingerprint[type]
				if (!fp) return
				if (!prev) {
					historyFingerprint[type] = fp
					if (!options.forceToast) return
				}
				if (fp === prev && !options.forceToast) return
				historyFingerprint[type] = fp
				const label = (HEALTH_QUERIES.find((q) => q.type === type) || {}).label || type
				this.appendLog('[发现新数据]' + label + ' ' + JSON.stringify(item))
				if (!options.silent) {
					uni.showToast({
						title: this.formatHistoryToast(type, item).slice(0, 24),
						duration: 2000
					})
				}
			},
			/**
			 * 手表测完心率/血氧通常不像血压有 1040 结果包，而是：
			 * 1) 可能推 Real_Upload 1537/1538（onRealDataResponse）
			 * 2) 或只发测量结束 1038/1043，数值写入历史
			 * 这里在设备事件触发后按次数补拉，体验接近血压主动上报（不是常驻定时器）
			 */
			fetchHeartOxygenAfterMeasure(measureType) {
				const t = Number(measureType)
				let types = [2, 4]
				if (t === 0 || t === 2) types = [2, 4]
				if (t === 1 || t === 3) types = [3, 2]
				// 测量枚举：血氧常为 2 或 4
				if (t === 4) types = [4, 2]
				this.appendLog('[测量结束] 主动补拉心率/血氧 type=' + t)
				this.retryHeartOxygenRealUpload('measure-end');
				[800, 2000, 4000].forEach((delay) => {
					this.deferWatchTask(() => {
						this.queryHealthByTypes(types, {
							forceToast: true
						})
					}, delay)
				})
			},
			enableDeviceHealthMonitor() {
				if (!ble) return
				if (!this.bpMonitorBusy && typeof ble.setDeviceHealthMonitoringMode === 'function') {
					ble.setDeviceHealthMonitoringMode([1, this.readHealthMonitorInterval() || 1], (res) => {
						console.log('[monitor] healthMonitoring=', res)
					})
				}
				try {
					const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					const cb = plus.android.implements(
						'com.yucheng.ycbtsdk.response.BleDataResponse', {
							onDataResponse: function(c) {
								console.log('[monitor] bloodOxygenMode=', c)
							}
						}
					)
					YCBTClient.settingBloodOxygenModeMonitor(true, 1, cb)
				} catch (e) {
					console.warn('[monitor] bloodOxygenMode failed', e)
				}
			},
			scheduleHealthQuery(types, delayMs) {
				if (this._watchDisposed || this._uniBleDisconnecting) return
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				pendingQueryTypes = pendingQueryTypes.concat([].concat(...(types || []).map((t) => Array.isArray(t) ?
					t : [t])))
				if (healthQueryTimer) clearTimeout(healthQueryTimer)
				healthQueryTimer = setTimeout(() => {
					const list = pendingQueryTypes.slice()
					pendingQueryTypes = []
					healthQueryTimer = null
					if (!this.isCurrentWatchRequest(generation, deviceId)) return
					this.queryHealthByTypes(list)
				}, delayMs == null ? 800 : delayMs)
			},
			syncAllHealthHistory() {
				this.appendLog('[同步] 拉取全部健康历史')
				this.queryHealthByTypes(HEALTH_QUERIES.map((q) => q.type))
			},
			summarizeRealData(dataType, obj) {
				const meta = REAL_UPLOAD_META[dataType] || {
					label: '实时' + dataType
				}
				if (!obj || typeof obj !== 'object') return meta.label
				if (dataType === 1536) {
					const step = obj.step != null ? obj.step : obj.sportStep
					const dist = obj.distance != null ? obj.distance : obj.sportDistance
					const cal = obj.calories != null ? obj.calories : obj.sportCalorie
					return '步数=' + step + ' 距离=' + dist + ' 卡路里=' + cal
				}
				if (dataType === 1537) {
					return '心率=' + (obj.heartValue != null ? obj.heartValue : obj.heartRate)
				}
				if (dataType === 1538) {
					return '血氧=' + (obj.bloodOxygenValue != null ? obj.bloodOxygenValue : obj.OOValue)
				}
				if (dataType === 1539) {
					return '血压=' + obj.bloodSBP + '/' + obj.bloodDBP + ' 心率=' + obj.heartValue
				}
				if (dataType === 1550) {
					return '充气压=' + obj.pressureValue + ' 信号=' + obj.signalValue
				}
				if (dataType === 1541) {
					let len = 0
					try {
						const d = typeof obj.data === 'string' ? JSON.parse(obj.data) : obj.data
						len = Array.isArray(d) ? d.length : 0
					} catch (e) {}
					return 'ECG波形 samples=' + len
				}
				if (meta.toastKey && obj[meta.toastKey] != null) {
					return meta.label + '=' + obj[meta.toastKey]
				}
				return meta.label + ' ' + JSON.stringify(obj)
			},
			onDeviceMeasureResult(healthDataType, state, bytes) {
				const t = Number(healthDataType)
				const s = Number(state)
				this.appendLog('[测量状态] type=' + t + ' state=' + s + ' bytes=' + JSON.stringify(bytes || []))
				const pickHr = () => {
					if (!bytes || !bytes.length) return null
					const candidates = bytes.length >= 3 ? [bytes[2], bytes[0], bytes[1]] : bytes
					for (let i = 0; i < candidates.length; i++) {
						const v = candidates[i] & 0xff
						if (v >= 30 && v <= 220) return v
					}
					return null
				}
				const pickSpo2 = () => {
					if (!bytes || bytes.length < 3) return null
					const v = bytes[2] & 0xff
					if (v >= 70 && v <= 100) return v
					return null
				}
				const maybeHr = pickHr()
				const maybeSpo2 = pickSpo2()
				if (maybeHr != null && s !== 1 && (t === 0 || t === 2 || bytes.length <= 2)) {
					this.appendLog('[测量心率值] ' + maybeHr)
					uni.showToast({
						title: '心率 ' + maybeHr,
						duration: 2000
					})
				}
				if (maybeSpo2 != null && s !== 1 && (t === 2 || t === 4)) {
					this.appendLog('[测量血氧值] ' + maybeSpo2)
					uni.showToast({
						title: '血氧 ' + maybeSpo2,
						duration: 2000
					})
				}
				// state=1 多为开始：打开心率/血氧实时通道，数据走 onRealDataResponse
				if (s === 1) {
					this.enableHeartRealUpload()
					this.enableBloodOxygenRealUpload()
					return
				}
				// 结束：像血压一样尽快把结果显示出来（实时包或历史补拉）
				this.fetchHeartOxygenAfterMeasure(t)
			},
			enableHeartRealUpload() {
				this.enableRealUploadType(1, 'heartRate')
				if (!this.isAndroid()) return
				try {
					const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					const logCb = (name) => plus.android.implements(
						'com.yucheng.ycbtsdk.response.BleDataResponse', {
							onDataResponse: function(code, ratio, map) {
								console.log('[push] ' + name + '=', code, ratio)
							}
						}
					)
					if (!this.bpMonitorBusy) YCBTClient.settingHeartMonitor(1, this.readHealthMonitorInterval() || 1,
						logCb('settingHeartMonitor'))
					YCBTClient.appRealAllDataFromDevice(1, 1, logCb('appRealAllDataFromDevice'))
				} catch (e) {
					console.warn('[push] enableHeartRealUpload failed', e)
				}
			},
			enableBloodOxygenRealUpload() {
				this.enableRealUploadType(2, 'bloodOxygen')
				if (!this.isAndroid()) return
				try {
					const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					const logCb = plus.android.implements(
						'com.yucheng.ycbtsdk.response.BleDataResponse', {
							onDataResponse: function(code, ratio, map) {
								console.log('[push] bloodOxygenModeMonitor=', code, ratio)
							}
						}
					)
					YCBTClient.settingBloodOxygenModeMonitor(true, 1, logCb)
				} catch (e) {
					console.warn('[push] enableBloodOxygenRealUpload failed', e)
				}
			},
			/** 打开指定实时上传类型；数据走 appRegisterRealDataCallBack.onRealDataResponse */
			enableRealUploadType(type, name) {
				if (!this.isAndroid()) return
				try {
					if (ble && typeof ble.realTimeDataUpload === 'function') {
						ble.realTimeDataUpload([true, type], (res) => {
							console.log('[push] realTimeDataUpload ' + name + '=', res)
						})
					}
					const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					const bleDataCb = plus.android.implements(
						'com.yucheng.ycbtsdk.response.BleDataResponse', {
							onDataResponse: function(code, ratio, map) {
								console.log('[push] appRealDataFromDevice ' + name + '=', code, ratio)
							}
						}
					)
					YCBTClient.appRealDataFromDevice(1, type, bleDataCb)
				} catch (e) {
					console.warn('[push] enableRealUploadType failed', name, e)
				}
			},
			parseInflatedBloodResult(bytes) {
				if (!bytes || bytes.length < 4) return null
				return {
					status: bytes[0] & 0xff,
					systolicBloodPressure: bytes[1] & 0xff,
					diastolicBloodPressure: bytes[2] & 0xff,
					heartRate: bytes[3] & 0xff,
					raw: bytes
				}
			},
			onInflatedBloodMeasureResult(obj, dataMap) {
				const bytes = this.decodeDatasBytes(obj.datas != null ? obj.datas :
					(this.isJavaProxy(dataMap) ? plus.android.invoke(dataMap, 'get', 'datas') : null))
				const parsed = this.parseInflatedBloodResult(bytes)
				try {
					if (parsed && this.$refs.apiV2Health) this.$refs.apiV2Health.acceptNativeBloodPressure(parsed)
				} catch (error) {
					console.warn('[API V2] 面板血压结果处理失败', error)
				}
				this.appendLog('[充气血压结果] ' + JSON.stringify(parsed || {
					bytes
				}))
				if (parsed && (parsed.systolicBloodPressure > 0 || parsed.diastolicBloodPressure > 0)) {
					uni.showToast({
						title: parsed.systolicBloodPressure + '/' + parsed.diastolicBloodPressure,
						duration: 2000
					})
				}
				this.scheduleHealthQuery([3, 2], 500)
			},
			onSportStateChange(obj) {
				const stateInfo = obj.deviceSportStateChange || obj
				const state = stateInfo.state != null ? stateInfo.state : stateInfo.sportState
				const sportType = stateInfo.sportType
				this.appendLog('[运动状态] state=' + state + ' sportType=' + sportType)
				if (Number(state) === 0) {
					this.scheduleHealthQuery([6, 0], 800)
				}
			},
			/**
			 * 1043 DeviceMeasurStatusAndResults：部分表把心率/血氧结果放这里
			 * 常见：[healthType, state, value...] 或 [state, value]
			 */
			onMeasureStatusAndResults(bytes) {
				this.appendLog('[测量状态结果1043] ' + JSON.stringify(bytes))
				if (!bytes || !bytes.length) {
					this.scheduleHealthQuery([0, 1, 2, 3, 4, 6, 7], 800)
					return
				}
				let healthType = bytes[0] & 0xff
				let state = bytes.length > 1 ? (bytes[1] & 0xff) : 0
				let value = bytes.length > 2 ? (bytes[2] & 0xff) : null
				// 若首字节像心率值（而不是类型），兼容 [hr] / [hr, ...]
				if (bytes.length <= 2 && healthType >= 30 && healthType <= 220) {
					value = healthType
					healthType = 2
					state = 0
				}
				if (value != null && value >= 30 && value <= 220 && (healthType === 0 || healthType === 2)) {
					this.appendLog('[1043心率] ' + value)
					uni.showToast({
						title: '心率 ' + value,
						duration: 2000
					})
				}
				if (value != null && value >= 70 && value <= 100 && (healthType === 2 || healthType === 4)) {
					this.appendLog('[1043血氧] ' + value)
					uni.showToast({
						title: '血氧 ' + value,
						duration: 2000
					})
				}
				if (Number(state) === 1) {
					this.enableHeartRealUpload()
					this.enableBloodOxygenRealUpload()
					return
				}
				this.fetchHeartOxygenAfterMeasure(healthType)
			},
			onAndroidRealData(dataType, dataMap) {
				const n = Number(dataType)
				const obj = this.javaMapToObject(dataMap) || {}
				try {
					if (this.recordApiV2HealthEvent) this.recordApiV2HealthEvent(API_V2_NATIVE_REAL_EVENTS[n] || (
						'nativeRealData:' + n), obj, 'androidRealData')
					if (this.$refs.apiV2Health) this.$refs.apiV2Health.acceptNativeRealData(n, obj)
				} catch (error) {
					console.warn('[API V2] 面板数据处理失败', error)
				}
				if (n === 1540 || n === 1551) {
					// 面板限频展示，控制台逐包打印完整 SDK 数据，不使用面板的 64 点预览。
					try {
						console.log('[PPG原始数据] dataType=' + n + ' data=' + JSON.stringify(obj))
					} catch (error) {
						console.warn('[PPG原始数据] JSON 序列化失败', error)
						console.log('[PPG原始数据] dataType=', n, 'raw=', obj)
					}
					return
				}
				console.log('[onRealDataResponse] dataType=', n, 'raw=', obj)
				const summary = this.summarizeRealData(n, obj)
				this.appendLog('[实时上报] ', summary)

				// 心率 Real_UploadHeart=1537 / 血氧 Real_UploadBloodOxygen=1538
				if (n === 1537) {
					const hr = obj.heartValue != null ? obj.heartValue : obj.heartRate
					this.appendLog('[实时心率] ' + hr)
					if (hr != null && Number(hr) > 0) {
						uni.showToast({
							title: '心率 ' + hr,
							duration: 1500
						})
					}
					this.scheduleHealthQuery([2], 600)
					return
				}
				if (n === 1538) {
					const spo2 = obj.bloodOxygenValue != null ? obj.bloodOxygenValue : (obj.OOValue != null ? obj.OOValue :
						obj.bloodOxygen)
					this.appendLog('[实时血氧] ' + spo2)
					if (spo2 != null && Number(spo2) > 0) {
						uni.showToast({
							title: '血氧 ' + spo2,
							duration: 1500
						})
					}
					this.scheduleHealthQuery([4], 600)
					return
				}

				// ECG 实时波形（测量中高频推送，不弹 toast）
				if (n === 1541) {
					try {
						uni.$emit('yc-ecg-realtime', obj)
					} catch (e) {}
					return
				}

				const meta = REAL_UPLOAD_META[n]
				if (!meta) return

				if (n === 1536) {
					const now = Date.now()
					if (now - lastStepToastAt > 5000) {
						lastStepToastAt = now
						uni.showToast({
							title: String(summary).slice(0, 20),
							duration: 1000
						})
						this.scheduleHealthQuery(meta.query, 3000)
					}
					return
				}
				if (n === 1550) return

				uni.showToast({
					title: String(summary).slice(0, 24),
					duration: 1500
				})
				this.scheduleHealthQuery(meta.query, 600)
			},
			registerAndroidRealDataCallback() {
				if (!this.isAndroid() || typeof plus === 'undefined' || !plus.android) return
				const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
				console.log("回调onRealDataResponse")
				const realDataCb = plus.android.implements(
					'com.yucheng.ycbtsdk.response.BleRealDataResponse', {
						onRealDataResponse: function(dataType, map) {
							const self = currentWatchPage
							if (!self || self._watchDisposed || self._uniBleDisconnecting) return
							console.log('[onRealDataResponse] 回调 dataType=', dataType)
							self.onAndroidRealData(dataType, map)
						}
					}
				)
				YCBTClient.appRegisterRealDataCallBack(realDataCb)
				console.log('[push] appRegisterRealDataCallBack 已注册 (心率1537/血氧1538)')
			},
			onAndroidDeviceToApp(code, dataMap) {
				if (Number(code) !== 0) {
					logApiV2Data('deviceToApp code=' + code, this.javaMapToObject(dataMap))
					return
				}
				const type = this.mapGetNumber(dataMap, 'dataType')
				const obj = this.javaMapToObject(dataMap) || {}
				const dataType = type != null ? type : Number(obj.dataType)
				try {
					if (this.recordApiV2HealthEvent) this.recordApiV2HealthEvent(API_V2_NATIVE_DEVICE_EVENTS[dataType] || (
						'nativeDeviceToApp:' + dataType), obj, 'androidDeviceToApp')
					if ([DATA_TYPE_DEVICE_MEASUREMENT_RESULT, DATA_TYPE_MEASURE_STATUS_AND_RESULTS].includes(dataType) &&
						this.$refs.apiV2Health) this.$refs.apiV2Health.acceptNativeMeasurement(obj)
				} catch (error) {
					console.warn('[API V2] 面板测量状态处理失败', error)
				}
				this.appendLog('[deviceToApp] dataType=' + dataType + ' ' + JSON.stringify(obj))

				if (dataType === DATA_TYPE_DEVICE_SWITCH_DIAL) {
					return
				}
				if (dataType === DATA_TYPE_DEVICE_SPORT_STATE) {
					this.onSportStateChange(obj)
					return
				}
				if (dataType === DATA_TYPE_INFLATED_BLOOD_RESULT) {
					this.onInflatedBloodMeasureResult(obj, dataMap)
					return
				}
				if (dataType === DATA_TYPE_MEASURE_STATUS_AND_RESULTS) {
					this.onMeasureStatusAndResults(this.decodeDatasBytes(obj.datas))
					return
				}
				if (dataType !== DATA_TYPE_DEVICE_MEASUREMENT_RESULT) {
					return
				}
				const bytes = this.decodeDatasBytes(obj.datas)
				let healthDataType = bytes[0]
				let state = bytes[1]
				if (healthDataType === undefined && obj.data != null) {
					healthDataType = Number(obj.data)
				}
				this.onDeviceMeasureResult(healthDataType, state, bytes)
			},
			setupAndroidDevicePush() {
				if (!this.isAndroid()) return
				if (typeof plus === 'undefined' || !plus.android) {
					console.warn('[push] plus.android 不可用')
					return
				}
				try {
					const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					console.log('[push] setupAndroidDevicePush connectState=', this.getNativeConnectState())
					if (!androidPushRegistered) {
						const deviceToAppCb = plus.android.implements(
							'com.yucheng.ycbtsdk.response.BleDeviceToAppDataResponse', {
								onDataResponse: function(code, map) {
									const self = currentWatchPage
									if (!self || self._watchDisposed || self._uniBleDisconnecting) return
									console.log('[deviceToApp] code=', code)
									self.onAndroidDeviceToApp(code, map)
								}
							}
						)
						YCBTClient.deviceToApp(deviceToAppCb)
						// 心率/血氧：必须接 appRegisterRealDataCallBack -> onRealDataResponse
						this.registerAndroidRealDataCallback()
						androidPushRegistered = true
						console.log('[push] deviceToApp + RealData 已注册')
					} else {
						// 部分机型回调会被覆盖，连接就绪后重新挂一次
						this.registerAndroidRealDataCallback()
					}
					this.enableHeartRealUpload()
					this.enableBloodOxygenRealUpload()
					REALTIME_UPLOAD_TYPES.forEach(({
						type,
						name
					}) => {
						if (type === 1 || type === 2) return
						this.enableRealUploadType(type, name)
					})

					this.enableDeviceHealthMonitor()
					this.deferWatchTask(() => {
						historyFingerprint = {}
						this.syncAllHealthHistory()
					}, 1500)
				} catch (e) {
					console.error('[push] 注册失败', e)
				}
			},
			fillDeviceList(list, {
				sortByRssi = false
			} = {}) {
				const devices = Array.from(list || [])
				if (sortByRssi) {
					devices.sort((a, b) => parseInt(b.rssiValue) - parseInt(a.rssiValue))
				}
				const nextList = []
				devices.forEach((item) => {
					const mac = String(item.macAddress || item.deviceIdentifier || '').trim()
					item.macAddress = mac
					item.name = String(item.name || '').trim()
					if (this.isAndroid()) {
						item.identifier = mac
					} else {
						item.identifier = String(item.identifier || item.deviceIdentifier || mac).trim()
					}
					console.log(
						'设备信息name:' + item.name +
						'--macAddress:' + item.macAddress +
						(item.identifier ? '--identifier:' + item.identifier : '') +
						'--rssi:' + item.rssiValue
					)
					if (this.isValidScanDevice(item)) {
						nextList.push(item)
					} else {
						console.log('设备被过滤', item)
					}
				})
				this.deviceList = nextList
			},
			async startScan() {
				if (this.scanning || this.connecting) return
				this.scanning = true
				try {
					await this.stopUniBleBroadcast()
					if (!this._uniBleBroadcastActive || !await this.initMethods()) return
					if (this.isAndroid() && !await this.requestWatchPermissions()) return
					if (!this._uniBleBroadcastActive || this._watchDisposed) return
					const generation = this._connectGeneration || 0
					const deviceId = identifier
					uni.showLoading({
						title: '正在扫描...',
						mask: false
					})
					const scanTime = 6
					// 当前 Android AAR 在 scanTime * 2000ms 后回传列表，额外预留 5 秒回调时间。
					const timeoutMs = this.isAndroid() ? scanTime * 2000 + 5000 : 10000
					const res = await this.callWatchPlugin('scanDevice', [scanTime], timeoutMs)
					if (!this._uniBleBroadcastActive || !this.isCurrentWatchRequest(generation, deviceId)) return
					if (res.code === 0 && Array.isArray(res.data)) this.fillDeviceList(res.data, {
						sortByRssi: !this.isAndroid()
					})
					else this.appendLog(res.message || '扫描失败或设备列表格式无效')
				} finally {
					this.scanning = false
					if (!this._watchDisposed) uni.hideLoading()
				}
			},
			requestWatchPermissions() {
				return new Promise(resolve => {
					try {
						const apiLevel = Number(plus.android.importClass('android.os.Build$VERSION').SDK_INT)
						const permissions = ['android.permission.ACCESS_FINE_LOCATION']
						if (apiLevel >= 31) permissions.push(...ANDROID_BLE_PERMISSIONS)
						plus.android.requestPermissions(permissions, result => {
							const denied = (result.deniedPresent || []).concat(result.deniedAlways || [])
							if (denied.length) this.appendLog('请允许蓝牙和定位权限后重新扫描')
							resolve(denied.length === 0)
						}, error => {
							this.appendLog('权限请求失败：' + JSON.stringify(error));
							resolve(false)
						})
					} catch (error) {
						this.appendLog(error.message);
						resolve(false)
					}
				})
			},
			/**
			 * Android：连接成功后先拉设备能力，再按 isHasCreateBond 走 YCBTClient.createBond
			 * 注意：plus.android.invoke 对 boolean 常返回 null，需直接调静态方法
			 */
			tryCreateBondAfterConnect() {
				if (!this.isAndroid()) return
				if (typeof plus === 'undefined' || !plus.android) {
					console.warn('[createBond] plus.android 不可用')
					return
				}
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				const runBond = () => {
					if (!this.isCurrentWatchRequest(generation, deviceId) || this._uniBleDisconnecting) return
					try {
						const YCBTClient = plus.android.importClass('com.yucheng.ycbtsdk.YCBTClient')
						const FunctionConstant = plus.android.importClass(
							'com.yucheng.ycbtsdk.Constants$FunctionConstant'
						)
						const key = FunctionConstant.ISHASCREATEBOND || 'isHasCreateBond'
						const supported = !!YCBTClient.isSupportFunction(key)
						const bonded = !!YCBTClient.isBond()
						console.log('[createBond] key=', key, 'supported=', supported, 'isBond=', bonded)
						if (!supported) {
							console.warn('[createBond] 设备不支持 isHasCreateBond，跳过')
							return
						}
						if (bonded) {
							console.log('[createBond] 已配对，跳过 createBond')
							return
						}
						YCBTClient.createBond()
						console.log('[createBond] createBond 已调用')
					} catch (e) {
						console.error('[createBond] 调用失败', e)
					}
				}
				if (ble && typeof ble.getDeviceFeature === 'function') {
					ble.getDeviceFeature((featureRes) => {
						console.log('[createBond] getDeviceFeature=', featureRes)
						if (normalizeApiV2Result(featureRes).code === 0) runBond()
					})
					return
				}
				runBond()
			},
			async toConnect(address) {
				if (this.scanning || this.connecting || !String(address || '').trim()) return
				this.connecting = true
				await this.stopUniBleBroadcast()
				if (!this._uniBleBroadcastActive || !await this.initMethods() || this._watchDisposed) {
					this.connecting = false
					return
				}
				this.clearWatchTimers()
				const generation = this._connectGeneration = (this._connectGeneration || 0) + 1
				androidPushReady = false
				this.apiV2Ready = false
				this.stopApiV2HealthEvents()
				this.apiV2DeviceId = String(address || '')
				this.stopUniBleNotify()
				this._uniBleDisconnecting = false
				identifier = address
				uni.showLoading({
					title: '加载中'
				})
				console.log('开始连接设备' + address)
				const res = await this.callWatchPlugin('connectDevice', [address])
				if (!this.isCurrentWatchRequest(generation, address)) return
				if (res.code === 0) {
					this.showListView = false
					// code=0 只表示连接请求已发出；设备就绪后才同步时间和语言。
					if (this.apiV2Ready) return
					if (this.isAndroid()) this.waitForAndroidBleReady()
					else this.deferWatchTask(() => {
						if (!this.apiV2Ready) {
							this.connecting = false
							this.showListView = true
							uni.hideLoading()
							this.appendLog('等待设备连接就绪超时，请重试')
						}
					}, 30000)
				} else {
					this.connecting = false
					this.showListView = true
					this.appendLog(res.message || '连接设备失败')
					uni.hideLoading()
				}
			},


			//获取蓝牙外围设备的服务
			getBLEDeviceServices(deviceId) {
				let that = this
				uni.getBLEDeviceServices({
					deviceId: deviceId,
					success: (res) => {
						console.log('获取蓝牙外围设备的服务: ', res)
					},
					fail(res) {}
				})
			},

			onDisconnectSuccess() {
				this.invalidateWatchConnection()
				this._uniBleDisconnecting = true
				this.stopUniBleNotify()
				this.clearConnectReadyTimer()
				this.clearRwOkRetryTimer()
				androidPushReady = false
				realUploadRetriedOnRwOk = false
				historyFingerprint = {}
				uni.hideLoading()
				uni.showToast({
					title: '断连成功',
					duration: 2000
				})
				this.showListView = true
			},
			async disconnectDevice() {
				if (this._uniBleDisconnecting) return
				const wasReady = this.apiV2Ready
				this.apiV2Ready = false
				this.stopApiV2HealthEvents()
				this._uniBleDisconnecting = true
				this.stopUniBleNotify()
				const generation = this._connectGeneration || 0
				const deviceId = identifier
				// V2 Android 插件要求 identifier；保留旧自定义基座的无参签名兼容。
				const disconnectArgs = ble && typeof ble.appConfigureSampleRate === 'function' ? [identifier] : []
				const res = this.isAndroid() ? await this.callWatchPlugin('disconnectDevice', disconnectArgs) :
					await this.callWatchPlugin('disConnectDevice', [
						[identifier]
					])
				if (this._watchDisposed || deviceId !== identifier) return
				if (res.code === 0) this.onDisconnectSuccess()
				else if (this.isCurrentWatchRequest(generation, deviceId)) {
					this._uniBleDisconnecting = false
					this.apiV2Ready = wasReady && (!this.isAndroid() || this.isAndroidBleReady(this
						.getNativeConnectState()))
					if (this.apiV2Ready) this.startUniBleNotify()
					if (this.apiV2Ready) this.startApiV2HealthEvents()
					this.appendLog(res.message || '断开连接失败，请重试')
					uni.hideLoading()
				}
			},
			deviceInfoItemClick(index) {
				console.log('deviceInfoItemClick.index:' + index)
				if (index === 0) {
					this.disconnectDevice()
					return
				}
				const url = MENU_ROUTES[index]
				if (url) {
					uni.navigateTo({
						url
					})
				}
			}
		}
	}
</script>

<style lang="scss">
	.page {
		width: 100vw;
	}

	.health-monitor-settings {
		margin: 20rpx;
		padding: 24rpx;
		border: 1px solid #dce4ed;
		border-radius: 16rpx;
		background: #fff;
		font-size: 28rpx;
	}

	.health-monitor-settings .row {
		margin: 16rpx 0;
		padding: 0;
		align-items: center;
		gap: 12rpx;
	}

	.health-monitor-settings button {
		margin: 0 0 0 auto;
	}

	.monitor-interval {
		width: 90rpx;
		padding: 8rpx 12rpx;
		border: 1px solid #dce4ed;
		border-radius: 8rpx;
	}

	.monitor-message {
		display: block;
		font-size: 24rpx;
		color: #65758a;
	}

	.broadcast-data {
		display: flex;
		flex-direction: column;
		margin: 15px 10px;
		padding: 12px;
		background: #f0f6ff;
		color: #003366;
		font-size: 12px;
		line-height: 1.8;
		word-break: break-all;
	}

	.broadcast-values {
		display: flex;
		flex-direction: column;
		margin: 6px 0;
	}

	.broadcast-parse-error {
		color: #9a5900;
	}

	.row {
		display: flex;
		flex-direction: row;
		align-content: flex-start;
		align-items: flex-start;
		margin: 15px 10px;
		padding: 5px;

		.button {
			width: 100px;
			font-size: 11px;
			background-color: #003366;
			color: white;
		}

		.log-text {
			font-size: 12px;
			color: #003366;
			word-break: break-all;
		}
	}

	.border {
		border: solid 1px gray;
	}

	.list {
		width: 93vw;
		height: 50vh;
		padding-left: 3vw;
		padding-right: 3vw;
		padding-top: 3vw;

		.list-item {
			background-color: #f8f8f8;
			border: solid 1px darkgray;
			box-shadow: 1px 1px 3px;
			margin-bottom: 3vw;

			.text {
				height: 30px;
				line-height: 30px;
				margin-left: 5px;
				color: #003366;
			}

			.row {
				margin: 3px 10px !important;
				padding: 0 !important;
			}
		}
	}
</style>