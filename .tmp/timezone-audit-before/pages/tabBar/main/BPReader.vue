<template>
	<view class="reader-page">
		<view class="intro">
			<image class="intro-art" src="/static/image/bp-reader-hero.png" mode="aspectFit" aria-hidden="true"></image>
			<view class="intro-copy">
				<view class="intro-title">{{ $t("血压扫描引导标题") }}</view>
				<view class="intro-description">{{ $t("血压扫描引导说明") }}</view>
			</view>
		</view>

		<view class="reader-content">
			<view class="steps">
				<view class="step" :class="{ active: !imagePath && !hasReadings }"><text
						class="step-number">1</text>{{ $t("血压扫描步骤采集") }}</view>
				<view class="step-line"></view>
				<view class="step" :class="{ active: imagePath && !hasReadings }"><text
						class="step-number">2</text>{{ $t("血压扫描步骤识别") }}
				</view>
				<view class="step-line"></view>
				<view class="step" :class="{ active: hasReadings }"><text
						class="step-number">3</text>{{ $t("血压扫描步骤确认") }}
				</view>
			</view>

			<view class="photo-card">
				<view v-if="imagePath" class="card-heading">
					<text class="section-title">{{ imagePath ? $t("本次照片") : $t("添加血压计照片") }}</text>
					<text class="subtle-label">{{ imagePath ? $t("点击照片可放大") : $t("清晰 · 完整 · 无反光") }}</text>
				</view>
				<view v-if="imagePath" class="photo-preview" @click="previewPhoto">
					<image :src="imagePath" class="selected-photo" mode="aspectFit"></image>
					<view v-if="recognizing" class="recognizing-overlay">
						<view class="spinner"></view>
						<text>{{ $t("正在识别照片…") }}</text>
					</view>
				</view>
				<view v-else class="photo-placeholder">
					<view class="scan-frame" aria-hidden="true">
						<image class="monitor-art" src="/static/image/saomiao.jpg" mode="aspectFit"></image>
						<view class="corner top-left"></view>
						<view class="corner top-right"></view>
						<view class="corner bottom-left"></view>
						<view class="corner bottom-right"></view>
					</view>
					<view class="scan-guide">
						<view class="placeholder-title">{{ $t("血压扫描卡片标题") }}</view>
						<view class="placeholder-caption">{{ $t("血压扫描卡片说明") }}</view>
						<view class="quality-guides">
							<view class="quality-guide">
								<view class="quality-icon lighting-icon" aria-hidden="true">
									<view class="sun-core"></view>
									<view class="sun-rays"></view>
								</view>
								<text>{{ $t("血压扫描光线充足") }}</text>
							</view>
							<view class="quality-guide">
								<view class="quality-icon glare-icon" aria-hidden="true">
									<view class="glare-screen"></view>
								</view>
								<text>{{ $t("血压扫描避免反光") }}</text>
							</view>
							<view class="quality-guide">
								<view class="quality-icon display-icon" aria-hidden="true">
									<view class="display-screen"></view>
								</view>
								<text>{{ $t("血压扫描完整屏幕") }}</text>
							</view>
						</view>
					</view>
				</view>
				<button class="action-button primary live-entry" :disabled="captureEntryDisabled"
					@click="openLiveScan"><uni-icons type="scan" size="42rpx" color="#FFFFFF"></uni-icons><text
						class="action-label">{{ $t('血压扫描立即扫描') }}</text></button>
				<view class="source-actions">
					<button class="action-button secondary" :disabled="captureEntryDisabled"
						@click="choosePhoto('camera')">
						<uni-icons type="camera-filled" size="34rpx" color="#0866BD"></uni-icons>
						<text class="action-label">{{ imagePath ? $t("重新拍照") : $t("血压扫描拍照") }}</text>
					</button>
					<button class="action-button secondary" :disabled="captureEntryDisabled"
						@click="choosePhoto('album')">
						<uni-icons type="images" size="34rpx" color="#0866BD"></uni-icons>
						<text class="action-label">{{ $t("血压扫描选择照片") }}</text>
					</button>
				</view>
				<view class="photo-requirements">{{ $t("血压扫描照片要求") }}</view>
			</view>

			<view v-if="availabilityMessage || errorMessage" class="message-panel">
				<uni-icons type="info" size="20" color="#BD7628"></uni-icons>
				<view class="message-text">{{ availabilityMessage || errorMessage }}</view>
				<button v-if="imagePath && !availabilityMessage" class="text-button" :disabled="busy"
					@click="recognizePhoto">{{ $t("重试") }}</button>
			</view>

			<view v-if="hasReadings" class="result-card">
				<view class="card-heading">
					<view class="result-heading">
						<text class="section-title">{{ $t("本次结果") }}</text>
						<text class="result-badge" :class="{ confirmed }">{{ reported ? $t("已上报") : $t("待核对") }}</text>
					</view>
					<button v-if="!reported" class="text-button"
						:disabled="submitting || choosing || recognizing || checkingUsage"
						@click="openEditor">{{ $t("修改") }}</button>
				</view>
				<view class="reading-grid">
					<view class="reading-item">
						<text class="reading-label">{{ $t("收缩压") }}</text>
						<text class="reading-value">{{ displayedReadings.systolic || '—' }}</text>
						<text class="reading-unit">{{ displayedReadings.unit || $t('待确认单位') }}</text>
					</view>
					<view class="reading-item">
						<text class="reading-label">{{ $t("舒张压") }}</text>
						<text class="reading-value">{{ displayedReadings.diastolic || '—' }}</text>
						<text class="reading-unit">{{ displayedReadings.unit || $t('待确认单位') }}</text>
					</view>
					<view class="reading-item">
						<text class="reading-label">{{ $t("脉搏") }}</text>
						<text class="reading-value">{{ displayedReadings.pulse || '—' }}</text>
						<text class="reading-unit">{{ $t("次/分") }}</text>
					</view>
				</view>
				<view v-if="!sourceUnitConfirmed" class="unit-warning">{{ unitRecognitionHint }}</view>
				<view class="result-note">
					{{ reported ? $t("本次结果已按 mmHg 上报。") : autoReportSeconds > 0 ? $t("倒计时结束后按当前结果自动上报，点击修改可暂停自动上报。") : scanSource === 'live' ? $t('请对照血压计核对数值和单位，确认后统一按 mmHg 上报。') : $t("请对照原图核对数值和单位，确认后统一按 mmHg 上报。") }}
				</view>
				<view v-if="photoStatusMessage" class="photo-status">{{ photoStatusMessage }}</view>
				<view v-if="formError && !editorVisible" class="form-error">{{ formError }}</view>
				<button v-if="!reported" class="confirm-button primary"
					:disabled="submitting || choosing || recognizing || checkingUsage" :loading="submitting"
					@click="openEditor">{{ $t("核对并上报结果") }}{{ autoReportSeconds > 0 ? ' (' + autoReportSeconds + 's)' : '' }}</button>
			</view>

			<view class="tips-card">
				<view class="tips-heading">
					<view class="bulb-icon" aria-hidden="true"></view><text
						class="section-title">{{ $t("血压扫描提示标题") }}</text>
				</view>
				<view class="tips-list">
					<view class="tip-row"><uni-icons type="checkbox-filled" size="28rpx"
							color="#23B57B"></uni-icons><text class="tip-content">{{ $t("血压扫描提示正对屏幕") }}</text></view>
					<view class="tip-row"><uni-icons type="checkbox-filled" size="28rpx"
							color="#23B57B"></uni-icons><text class="tip-content">{{ $t("血压扫描提示保持平稳") }}</text></view>
					<view class="tip-row"><uni-icons type="checkbox-filled" size="28rpx"
							color="#23B57B"></uni-icons><text class="tip-content">{{ $t("血压扫描提示完整读数") }}</text></view>
					<view class="tip-row"><uni-icons type="checkbox-filled" size="28rpx"
							color="#23B57B"></uni-icons><text class="tip-content">{{ $t("血压扫描提示核对结果") }}</text></view>
				</view>
			</view>
			<view class="page-footer"><uni-icons type="locked" size="14"
					color="#8D9AAD"></uni-icons><text>{{ $t("照片在手机本地识别") }}</text>
			</view>
		</view>

		<uni-popup ref="editor" type="center" :is-mask-click="false" @change="onEditorChange">
			<view class="editor">
				<view class="editor-heading">
					<view>
						<view class="section-title">{{ $t("核对识别结果") }}</view>
						<view class="editor-subtitle">
							{{ scanSource === 'live' ? $t('对照血压计，可直接修改下方数值') : $t("对照照片，可直接修改下方数值") }}
						</view>
					</view>
					<button class="close-button" :disabled="submitting" :aria-label="$t('关闭识别弹窗')"
						@click="closeEditor"><uni-icons type="closeempty" size="24"
							color="#78889C"></uni-icons></button>
				</view>
				<scroll-view scroll-y class="editor-scroll">
					<view v-if="imagePath" class="editor-photo" @click="previewPhoto">
						<image :src="imagePath" mode="aspectFit"></image>
						<text>{{ $t("点击查看大图") }}</text>
					</view>
					<view v-if="photoStatusMessage" class="photo-status editor-photo-status">{{ photoStatusMessage }}
					</view>
					<!-- 暂时隐藏照片原始单位选择
					<view v-if="!sourceUnitConfirmed">
						<view class="unit-heading">{{ $t("请先确认照片中的原始单位") }}</view>
						<view class="unit-options">
							<button v-for="unit in units" :key="unit" class="unit-option" :disabled="submitting"
								:class="{ selected: form.unit === unit }"
								@click="confirmSourceUnit(unit)">{{ $t("照片为 {unit}", { unit }) }}</button>
						</view>
					</view>
					-->
					<view class="unit-heading">{{ $t("血压显示与编辑单位") }}</view>
					<view class="unit-options">
						<button v-for="unit in units" :key="unit" class="unit-option"
							:class="{ selected: form.unit === unit }" :disabled="submitting || !form.unit"
							@click="setUnit(unit)">{{ unit }}</button>
					</view>
					<view class="unit-hint" :class="{ 'unit-warning': !sourceUnitConfirmed }">{{ unitRecognitionHint }}
					</view>
					<view class="unit-hint">{{ $t("确认照片原始单位后，切换显示单位会换算数值，上传统一使用 mmHg。") }}</view>
					<view class="field-row">
						<text class="field-label">{{ $t("收缩压") }} <text class="field-code">SYS</text></text>
						<input v-model="form.systolic" :disabled="submitting" type="digit" maxlength="6"
							:placeholder="$t('填写数值')" class="reading-input" :adjust-position="true" />
						<text class="field-unit">{{ form.unit || $t("血压识别单位") }}</text>
					</view>
					<view class="field-row">
						<text class="field-label">{{ $t("舒张压") }} <text class="field-code">DIA</text></text>
						<input v-model="form.diastolic" :disabled="submitting" type="digit" maxlength="6"
							:placeholder="$t('填写数值')" class="reading-input" :adjust-position="true" />
						<text class="field-unit">{{ form.unit || $t("血压识别单位") }}</text>
					</view>
					<view class="field-row">
						<text class="field-label">{{ $t("脉搏") }} <text class="field-code">PUL</text></text>
						<input v-model="form.pulse" :disabled="submitting" type="number" maxlength="3"
							:placeholder="$t('填写数值')" class="reading-input" :adjust-position="true" />
						<text class="field-unit">{{ $t("次/分") }}</text>
					</view>
					<view class="unit-hint" v-if="uploadPreview">{{ uploadPreview }}</view>
					<view v-if="formError" class="form-error">{{ formError }}</view>
					<view class="editor-actions">
						<button class="cancel-button" :disabled="submitting"
							@click="closeEditor">{{ $t("暂不确认") }}</button>
						<button class="save-button primary" :disabled="submitting || reported" :loading="submitting"
							@click="confirmReadings">{{ submitting ? $t("正在上报") : $t("确认并上报") }}</button>
					</view>
				</scroll-view>
			</view>
		</uni-popup>
	</view>
</template>

<script>
	import {
		getLocalTimeAllJSON,
	} from '../../api/unitls/timezone.js';
	import {
		createBPReaderUsage
	} from '../../api/bpReaderUsage.js';

	import {
		createBPReaderExpiry
	} from '../../api/bpReaderExpiry.js';
	import {
		createBPReaderDevice
	} from '../../api/bpReaderDevice.js';
	import {
		normalizeResult,
		normalizeLiveResult,
		inferPressureUnit,
		currentPressureUnit,
		currentScanLocale,
		createBPReader
	} from './bp-reader.js'
	import {
		createLiveController
	} from './bp-live-controller.js'

	const MAX_IMAGE_BYTES = 30 * 1024 * 1024
	const MAX_IMAGE_PIXELS = 24000000
	// NIST: 1 mmHg = 0.1333224 kPa。
	const KPA_PER_MMHG = 0.1333224
	const HEIC_MESSAGE = '请先将 HEIC/HEIF 照片转换为 JPEG/PNG，或使用拍照识别重新拍摄。'

	const emptyReadings = () => ({
		systolic: '',
		diastolic: '',
		pulse: '',
		unit: ''
	})

	export default {
		data() {
			return {
				imagePath: '',
				liveScanOpen: false,
				livePluginBusy: false,
				captureReportPending: false,
				scanSource: 'photo',
				sourceUnitConfirmed: false,
				recognitionCandidate: null,
				choosing: false,
				checkingUsage: false,
				recognizing: false,
				pluginVersionInfo: null,
				photoStatus: '',
				photoPath: '',
				recordPath: '',
				hasReadings: false,
				confirmed: false,
				submitting: false,
				reported: false,
				editorVisible: false,
				autoReportSeconds: 0,
				availabilityMessage: '',
				errorMessage: '',
				formError: '',
				units: ['mmHg', 'kPa'],
				unitStatus: 'unknown',
				unitSource: null,
				readings: emptyReadings(),
				form: emptyReadings(),
				convertedPressure: null,
				confirmedReadings: null
			}
		},
		computed: {
			captureEntryDisabled() {
				return this.busy || this.captureReportPending
			},
			busy() {
				return this.liveScanOpen || this.livePluginBusy || this.checkingUsage || this.choosing || this
					.recognizing || this.photoStatus === 'pending' || this
					.submitting
			},
			displayedReadings() {
				return this.confirmedReadings || this.form
			},
			canUseReadingUnit() {
				return this.sourceUnitConfirmed || (this.unitSource === 'readings_threshold' &&
					this.units.includes(this.form.unit))
			},
			unitRecognitionHint() {
				if (this.unitSource === 'readings_threshold' && !this.sourceUnitConfirmed) return this.$t(
					'未识别到单位，已按读数判断为 {unit}，倒计时结束后按 mmHg 上报。', {
						unit: this.form.unit
					})
				if (this.unitStatus === 'recognized' && this.readings.unit === 'kPa') return this.$t(
					'已识别到单位 kPa，将换算为 mmHg 上报。')
				if (this.unitSource === 'configured_default' && !this.sourceUnitConfirmed) return this.$t(
					'单位未识别清晰，已按 App 设置预填 {unit}，请重点核对并选择照片原始单位。', {
						unit: this.form.unit
					})
				if (this.unitStatus === 'recognized' && this.readings.unit === 'mmHg') return this.$t(
					"已识别到照片单位 mmHg，请对照照片核对。")
				return this.sourceUnitConfirmed ? this.$t("照片原始单位已确认，可切换显示单位。") : this.$t("未识别到单位，请先对照照片确认原始单位。")
			},
			uploadPreview() {
				const result = this.buildReportReadings()
				if (result.error) return ''
				return this.$t('将上报：{systolic} / {diastolic} mmHg，脉搏 {pulse} 次/分。{note}', {
					...result.upload,
					note: result.note
				})
			},
			photoStatusMessage() {
				if (this.scanSource === 'live') return ''
				const messages = {
					pending: this.$t("数值已识别，原图正在保存，可先核对结果。"),
					saved: this.$t("原图和识别记录已保存在手机本地。"),
					failed: this.$t("数值已识别，但原图保存失败，本次结果仍可核对。"),
					unknown: this.$t("数值已识别，照片保存状态未确认，本次结果仍可核对。"),
					not_requested: this.$t("本次照片未保存。"),
					not_attempted: this.$t("本次照片未保存。")
				}
				return messages[this.photoStatus] || ''
			}
		},
		onLoad(options = {}) {
			uni.setNavigationBarTitle({
				title: this.$t("血压拍照识别")
			})
			this._disposed = false
			this._pageVisible = true
			this._readerPageReady = false
			this._initialLiveScanPending = options.scan === 'live'
			this._autoReportTimer = null
			this._autoReportSequence = 0
			this._autoReportPending = false
			this._editorAutoReportSeconds = 0
			this._requestSequence = 0
			this._activeRequestId = ''
			this._recognitionTimer = null
			this._bpPlugin = null
			this._liveController = null
			this._readerUsage = createBPReaderUsage({
				baseUrl: this.$url_APP_IP,
				get: (...args) => this.$get(...args),
				post: (...args) => this.$post(...args),
				storage: uni
			})
			this._readerExpiry = createBPReaderExpiry({
				baseUrl: this.$url_APP_IP,
				get: (...args) => this.$get(...args),
				post: (...args) => this.$post(...args),
				storage: uni
			})
			this._readerDevice = createBPReaderDevice({
				baseUrl: this.$url_APP_IP,
				registerUrl: this.$url_jakoblife_fat_scale,
				bindUrl: this.$url_bind_device,
				queryDevicesUrl: this.$url_queryDevices,
				post: (...args) => this.$post(...args),
				storage: uni
			})
			this.initializePlugin()
		},
		onReady() {
			this._readerPageReady = true
			this.openInitialLiveScan()
		},
		onShow() {
			this._pageVisible = true
			if (this.liveScanOpen && !this.isLiveAccountCurrent()) this.disposeLiveScan()
			this.$nextTick(() => this.applyLiveCandidate())
			if (this._autoReportPending) this.startAutoReportCountdown()
			this.resumeAutoReportAfterEditor()
			this.openInitialLiveScan()
		},
		onHide() {
			// 原生扫描 Activity 会隐藏本页；保留扫描会话，取消后直接显示本页。
			this._pageVisible = false
			const pending = this.autoReportSeconds > 0 || this._autoReportPending
			this.stopAutoReportCountdown(true)
			this._autoReportPending = pending
		},
		onUnload() {
			this._disposed = true
			this.disposeLiveScan()
			if (this._pendingLiveCandidate) this.releaseLivePhoto(this._pendingLiveCandidate.imagePath)
			this._pendingLiveCandidate = null
			this.releaseLivePhoto()
			this.stopAutoReportCountdown()
			this._activeRequestId = ''
			this.clearRecognitionTimer()
			this._bpPlugin = null
		},
		onBackPress() {
			if (this.submitting) return true
			if (this.editorVisible) {
				this.closeEditor()
				return true
			}
		},
		methods: {
			openInitialLiveScan() {
				if (!this._initialLiveScanPending || !this._readerPageReady || !this.pluginVersionInfo ||
					this._disposed || !this._pageVisible) return
				// 等页面和插件都就绪后仅打开一次，取消或识别返回时不再自动重开。
				this._initialLiveScanPending = false
				this.openLiveScan()
			},
			async openLiveScan() {
				if (this.captureEntryDisabled || this._disposed) return
				this.stopAutoReportCountdown()
				if (!await this.checkReaderAccess() || this._disposed || this._pageVisible === false) return
				const version = this.pluginVersionInfo
				if (!this._bpPlugin || !version || version.nativeLiveScan !== true ||
					typeof this._bpPlugin.startLiveScan !== 'function' || typeof this._bpPlugin.cancelLiveScan !==
					'function') {
					this.errorMessage = this.$t('实时扫描需要包含 1.1.2 或更新版识别插件的新安装包。')
					return
				}
				const account = this._liveScanAccount = {
					userId: uni.getStorageSync('userid'),
					token: uni.getStorageSync('token'),
					baseUrl: this.$url_APP_IP
				}
				this._liveFirstScanRecorded = false
				this.errorMessage = ''
				this.liveScanOpen = true
				const startedAt = Date.now()
				if (this._liveController) this._liveController.dispose()
				// 从本页直接打开原生扫描，不再把中间扫描页加入页面栈。
				this._liveController = createLiveController(
					createBPReader({
						loadPlugin: () => this._bpPlugin
					}),
					state => this.handleNativeLiveState(state, account, startedAt)
				)
				this._liveController.start(null, currentScanLocale(this.$i18n))
			},
			handleNativeLiveState(state, account, startedAt) {
				if (this._disposed || account !== this._liveScanAccount) return
				this.livePluginBusy = state.type === 'opening'
				if (!this.isLiveAccountCurrent()) {
					this.disposeLiveScan();
					return
				}
				if (state.type === 'opening') return
				if (state.type === 'recognized') {
					if (!this._liveFirstScanRecorded) {
						this._liveFirstScanRecorded = true
						this._firstScanSyncPromise = this._readerExpiry.recordFirstScan(new Date(startedAt))
							.catch(error => console.warn('[BPReader] first scan sync pending', error))
					}
					this.acceptLiveCandidate({
						result: state.result,
						imagePath: ''
					})
				} else if (state.type === 'error') {
					console.warn('[BPReader live] native scan failed', state.result || state.message)
					this.errorMessage = this.$t(state.result && state.result.errorCode === 'E_BUSY' ?
						'正在处理另一张照片，请稍后重试。' : '无法开启实时取景，请检查相机权限或使用拍照识别。')
				}
				// 取消只结束扫描状态；原生 Activity 关闭后露出的就是原来的 BPReader。
				this.liveScanOpen = false
				this.$nextTick(() => this.applyLiveCandidate())
			},
			disposeLiveScan() {
				if (this._liveController) this._liveController.dispose()
				this._liveController = null
				this.liveScanOpen = false
				this.livePluginBusy = false
			},
			isLiveAccountCurrent() {
				const account = this._liveScanAccount
				return !this._disposed && account && account.token === uni.getStorageSync('token') &&
					account.userId === uni.getStorageSync('userid') && account.baseUrl === this.$url_APP_IP
			},
			acceptLiveCandidate(candidate) {
				if (!this.isLiveAccountCurrent() || !this.liveScanOpen) {
					this.releaseLivePhoto(candidate.imagePath)
					return
				}
				this._pendingLiveCandidate = candidate
			},
			applyLiveCandidate() {
				if (!this._pageVisible || this.liveScanOpen || !this._pendingLiveCandidate) return
				const {
					result,
					imagePath
				} = this._pendingLiveCandidate
				this._pendingLiveCandidate = null
				if (!this.isLiveAccountCurrent()) {
					this.releaseLivePhoto(imagePath)
					return
				}
				this.releaseLivePhoto()
				this._livePhotoPath = imagePath
				this.imagePath = imagePath
				this.scanSource = 'live'
				this.hasReadings = false
				this.reported = false
				this.confirmed = false
				this.confirmedReadings = null
				this.convertedPressure = null
				this.formError = ''
				this._activeRequestId = result.requestId
				this._recognitionDefaultUnit = result.unitStatus === 'inferred' ? result.unit : null
				// 实时扫描与拍照共用结果展示及倒计时，用户点击“修改”时才打开核对窗口。
				this.handleRecognition(result, result.requestId)
			},
			releaseLivePhoto(path = this._livePhotoPath) {
				if (path === this._livePhotoPath) this._livePhotoPath = ''
				if (!path || typeof plus === 'undefined') return
				try {
					plus.io.resolveLocalFileSystemURL(path, entry => entry.remove(() => {}, () => {}), () => {})
				} catch (error) {}
			},
			stopAutoReportCountdown(preserveEditorPause = false) {
				if (this._autoReportTimer) clearTimeout(this._autoReportTimer)
				this._autoReportTimer = null
				this._autoReportSequence = (this._autoReportSequence || 0) + 1
				this._autoReportPending = false
				this.autoReportSeconds = 0
				if (!preserveEditorPause) this._editorAutoReportSeconds = 0
			},
			pauseAutoReportForEditor() {
				if (this.autoReportSeconds > 0) this._editorAutoReportSeconds = this.autoReportSeconds
				else if (this._autoReportPending && !this._editorAutoReportSeconds) this._editorAutoReportSeconds = 10
				this.stopAutoReportCountdown(true)
			},
			resumeAutoReportAfterEditor() {
				if (this.editorVisible || this._pageVisible === false) return
				const seconds = this._editorAutoReportSeconds
				this._editorAutoReportSeconds = 0
				if (seconds > 0) this.startAutoReportCountdown(seconds)
			},
			startAutoReportCountdown(seconds = 10) {
				this.stopAutoReportCountdown()
				if (!this.canUseReadingUnit) return
				if (this._disposed || !this.hasReadings || this.editorVisible || this.submitting || this.reported) return
				const result = this.buildReportReadings()
				if (result.error) {
					this.formError = result.error
					return
				}
				// 识别结果进入倒计时后，仅锁定重新采集入口，直到本次结果上报成功。
				this.captureReportPending = true
				if (this._pageVisible === false) {
					this._autoReportPending = true
					return
				}
				const sequence = this._autoReportSequence
				const originalForm = JSON.stringify(this.form)
				const deadline = Date.now() + seconds * 1000
				this.autoReportSeconds = seconds
				const tick = () => {
					if (sequence !== this._autoReportSequence) return
					if (this._disposed || this._pageVisible === false || this.editorVisible || this.submitting ||
						this.reported || this.choosing || this.recognizing || this.checkingUsage ||
						JSON.stringify(this.form) !== originalForm) {
						this.stopAutoReportCountdown()
						return
					}
					this.autoReportSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
					if (!this.autoReportSeconds) {
						this.stopAutoReportCountdown()
						this.confirmReadings().catch(error => console.warn('[BPReader] auto report failed', error))
						return
					}
					this._autoReportTimer = setTimeout(tick, 1000)
				}
				this._autoReportTimer = setTimeout(tick, 1000)
			},
			showPurchasePrompt() {
				if (this._disposed || this._purchasePromptVisible) return
				this._purchasePromptVisible = true
				uni.hideToast()
				uni.showModal({
					title: this.$t('温馨提示'),
					content: this.$t('请购买设备，可以精确使用AI功能，进行数据分析'),
					showCancel: false,
					confirmText: this.$t('确定'),
					complete: () => {
						this._purchasePromptVisible = false
					}
				})
			},
			async checkReaderAccess() {
				this.checkingUsage = true
				try {
					const access = await this._readerUsage.check()
					if (this._disposed) return null
					if (!access.allowed) {
						this.showPurchasePrompt()
						return null
					}
					return access
				} catch (error) {
					console.warn('[BPReader] usage check failed', error)
					if (!this._disposed) uni.showToast({
						title: this.$t('无法检查设备绑定或识别次数，请检查网络后重试。'),
						icon: 'none'
					})
					return null
				} finally {
					this.checkingUsage = false
				}
			},
			initializePlugin() {
				// this.availabilityMessage = this.$t("照片识别请在 Android App 中使用。")
				// #ifdef APP-PLUS
				// if (uni.getSystemInfoSync().platform !== 'android') return
				try {
					const bp = uni.requireNativePlugin('Jakob-BPReader')
					if (!bp || typeof bp.recognize !== 'function' || typeof bp.getVersion !== 'function') {
						this.availabilityMessage = this.$t("当前安装包未包含照片识别功能，请使用包含识别插件的安装包。")
						return
					}
					this._bpPlugin = bp
					this.availabilityMessage = ''
					bp.getVersion({}, version => {
						if (this._disposed) return
						try {
							this.pluginVersionInfo = typeof version === 'string' ? JSON.parse(version) : version
						} catch (error) {}
						console.log(this.$t("血压计版本号:"), version)
						this.openInitialLiveScan()
					})
				} catch (error) {
					this._bpPlugin = null
					this.availabilityMessage = this.$t("照片识别功能暂时不可用，请重新打开页面。")
				}
				// #endif
			},
			async choosePhoto(sourceType) {
				if (this.captureEntryDisabled) return
				this.stopAutoReportCountdown()
				if (!await this.checkReaderAccess()) return
				if (!this._bpPlugin) {
					uni.showToast({
						title: this.availabilityMessage,
						icon: 'none'
					})
					return
				}
				this.choosing = true
				try {
					const options = {
						count: 1,
						sizeType: ['original'],
						sourceType: [sourceType],
						success: res => {
							if (this._disposed) return
							const path = res.tempFilePaths && res.tempFilePaths[0]
							if (!path) {
								this.errorMessage = this.$t("未获取到照片，请重新选择。")
								return
							}
							const file = res.tempFiles && res.tempFiles[0]
							if (file && file.size > MAX_IMAGE_BYTES) {
								this.errorMessage = this.$t("照片超过 30MB，请选择较小的照片。")
								return
							}
							this.choosing = false
							this.releaseLivePhoto()
							this.imagePath = path
							this.recognizePhoto()
						},
						fail: (error = {}) => {
							if (this._disposed || /cancel|取消/i.test(error.errMsg || error.message || ''))
								return
							console.warn('[BPReader] choosePhoto failed', {
								sourceType,
								code: error.code,
								errCode: error.errCode,
								errMsg: error.errMsg,
								message: error.message
							})
							this.errorMessage = sourceType === 'camera' ?
								this.$t("无法打开相机，请检查相机权限后重试。") :
								this.$t("无法读取照片，请检查相册权限后重试。")
						},
						complete: () => {
							if (!this._disposed) this.choosing = false
						}
					}
					if (sourceType === 'camera') {
						// uni.chooseImage 不提供格式选项，原生拍照明确指定 JPEG。
						plus.camera.getCamera().captureImage(
							path => {
								options.success({
									tempFilePaths: [path]
								})
								options.complete()
							},
							error => {
								options.fail(error)
								options.complete()
							}, {
								format: 'jpg',
								filename: '_doc/bp-capture-' + Date.now() + '-' +
									Math.random().toString(36).slice(2) + '.jpg'
							}
						)
					} else {
						uni.chooseImage(options)
					}
				} catch (error) {
					console.warn('[BPReader] choosePhoto exception', sourceType, error)
					this.choosing = false
					this.errorMessage = this.$t("无法选择照片，请重试。")
				}
			},
			validatePhoto(path, onSuccess, onError) {
				// 先限制本地路径，避免 getImageInfo 对网络地址发起下载。
				if (typeof path !== 'string' || !path.trim() ||
					!/^(?:_[a-z]+\/|\/(?!\/)|file:\/\/\/|content:\/\/)/i.test(path)) {
					onError(this.$t("请选择本地 JPEG/PNG 照片。"))
					return
				}
				const looksLikeHeic = /\.(heic|heif)(?:[?#]|$)/i.test(path)
				try {
					// 不只依赖相册返回的 size；拍照及重试也必须检查实际文件。
					uni.getFileInfo({
						filePath: path,
						success: file => {
							if (this._disposed) return
							if (!Number.isFinite(file.size) || file.size <= 0) {
								onError(this.$t("无法读取照片大小，请重新选择照片。"))
								return
							}
							if (file.size > MAX_IMAGE_BYTES) {
								onError(this.$t("照片超过 30MB，请选择较小的照片。"))
								return
							}
							uni.getImageInfo({
								src: path,
								success: info => {
									if (this._disposed) return
									// 检查解码后的实际格式，不能只根据扩展名判断。
									const type = String(info.type || '').toLowerCase().replace(
										/^image\//, '')
									if (['jpg', 'jpeg', 'png'].indexOf(type) < 0) {
										onError(type === 'heic' || type === 'heif' ||
											looksLikeHeic ?
											this.$t(HEIC_MESSAGE) : this.$t(
												"仅支持 JPEG/PNG，请转换照片格式后再选择。"))
										return
									}
									if (!Number.isInteger(info.width) || !Number.isInteger(info
											.height) ||
										info.width <= 0 || info.height <= 0) {
										onError(this.$t("无法读取照片尺寸，请重新选择照片。"))
										return
									}
									if (info.width * info.height > MAX_IMAGE_PIXELS) {
										onError(this.$t("照片超过 2400 万像素，请降低分辨率后重试。"))
										return
									}
									onSuccess(type)
								},
								fail: () => onError(looksLikeHeic ? this.$t(HEIC_MESSAGE) :
									this.$t("无法读取照片，请选择有效的 JPEG/PNG；HEIC/HEIF 请先转换格式。"))
							})
						},
						fail: () => onError(this.$t("无法读取本地照片，请重新拍照或从相册选择。"))
					})
				} catch (error) {
					onError(this.$t("无法检查照片，请重新选择本地 JPEG/PNG。"))
				}
			},
			preparePhoto(path, requestId, onSuccess, onError) {
				const isActive = () => !this._disposed && this._activeRequestId === requestId
				this.validatePhoto(path, type => {
					if (!isActive()) return
					if (type === 'png' || !/\.jpg(?:[?#]|$)/i.test(path)) {
						onSuccess(path)
						return
					}
					const targetPath = '_doc/bp-recognition-' + requestId + '-' +
						Math.random().toString(36).slice(2) + '.jpeg'
					try {
						// 5+ 的 JPEG 编码参数名为 jpg，生成的实际文件使用 .jpeg 扩展名。
						plus.zip.compressImage({
							src: path,
							dst: targetPath,
							format: 'jpg',
							quality: 100,
							overwrite: false
						}, () => {
							if (!isActive()) return
							// 转换可能改变文件大小，必须重新检查生成的文件。
							this.validatePhoto(targetPath, () => {
								if (isActive()) onSuccess(targetPath)
							}, onError)
						}, () => {
							if (isActive()) onError(this.$t("照片转换为 JPEG 失败，请重新拍照或选择其他照片。"))
						})
					} catch (error) {
						if (isActive()) onError(this.$t("照片转换为 JPEG 失败，请重新拍照或选择其他照片。"))
					}
				}, onError)
			},
			async recognizePhoto() {
				if (this.busy || !this.imagePath || !this._bpPlugin) return
				this.stopAutoReportCountdown()
				if (!await this.checkReaderAccess()) return
				this.errorMessage = ''
				this.formError = ''
				this.hasReadings = false
				this.confirmed = false
				this.reported = false
				this.confirmedReadings = null
				this.scanSource = 'photo'
				this.sourceUnitConfirmed = false
				this.recognitionCandidate = null
				this._recognitionDefaultUnit = currentPressureUnit()
				this.readings = emptyReadings()
				this.form = emptyReadings()
				this.unitStatus = 'unknown'
				this.unitSource = null
				this.convertedPressure = null
				this.photoStatus = ''
				this.photoPath = ''
				this.recordPath = ''
				this.recognizing = true
				const requestId = 'bp-' + Date.now() + '-' + (++this._requestSequence)
				this._activeRequestId = requestId
				this.startRecognitionTimer(requestId)
				this.preparePhoto(this.imagePath, requestId, tempFilePath => {
					if (this._disposed || this._activeRequestId !== requestId) return
					this.imagePath = tempFilePath
					try {
						// content URI 已获相册授权时直接传入；uni 临时路径转换为绝对路径。
						const imagePath = /^content:\/\//i.test(tempFilePath) ?
							tempFilePath : plus.io.convertLocalFileSystemURL(tempFilePath)
						const bp = this._bpPlugin
						console.log('[BPReader] recognize start requestId=' + requestId, imagePath)
						const scanStartedAt = new Date()
						bp.recognize({
							imagePath,
							requestId,
							savePhoto: true
						}, result => this.handleRecognition(result, requestId))
						this._firstScanSyncPromise = this._readerExpiry.recordFirstScan(scanStartedAt).catch(
							error => {
								console.warn('[BPReader] first scan sync pending', error)
							})
					} catch (error) {
						if (this.hasReadings) this.photoStatus = 'unknown'
						this.finishRecognition()
						this.errorMessage = this.$t("无法识别这张照片，请重新拍摄或选择照片。")
					}
				}, message => {
					if (this._disposed || this._activeRequestId !== requestId) return
					this.finishRecognition()
					this.errorMessage = message
				})
			},
			handleRecognition(response, requestId) {
				if (this._disposed || this._activeRequestId !== requestId) return
				let result
				try {
					result = this.scanSource === 'live' ? normalizeLiveResult(response) :
						normalizeResult(response, this._recognitionDefaultUnit)
					// 拍照也按读数判断未识别的单位，避免重新拍照后被单位确认条件挡住倒计时。
					if (this.scanSource !== 'live' && result.recognitionStatus === 'recognized' &&
						result.unitStatus !== 'recognized') {
						const unit = inferPressureUnit(result.readings)
						if (unit) result = {
							...result,
							unit,
							unitStatus: 'inferred',
							unitSource: 'readings_threshold'
						}
					}
				} catch (error) {
					this.stopAutoReportCountdown()
					this.captureReportPending = false
					this.finishRecognition()
					this.errorMessage = this.$t("识别结果读取失败，请重试。")
					return
				}
				if (result.requestId && result.requestId !== requestId) return
				// 先过滤已结束或过期请求，再记录本次回调的阶段和数据快照。
				console.log('[BPReader] recognize callback phase=' + (result.phase || 'unknown') +
					' requestId=' + requestId + ' photoStatus=' + (result.photoStatus || 'unknown') +
					' unitStatus=' + (result.unitStatus || 'unknown'), result)
				if (result.recognitionStatus === 'recognized') {
					this.recognizing = false
					if (result.phase === 'recognized') {
						this.photoStatus = 'pending'
						// 保存原图单独计时，用户此时已可编辑或放大照片。
						this.startRecognitionTimer(requestId)
					} else if (result.phase === 'complete') {
						this.photoStatus = ['saved', 'failed', 'not_requested', 'not_attempted'].indexOf(result
								.photoStatus) >= 0 ?
							result.photoStatus : 'unknown'
						this.photoPath = result.photoPath || ''
						this.recordPath = result.recordPath || ''
					}
					// 首次回调填入表单，后续 complete 回调不得覆盖用户已编辑的内容。
					if (!this.hasReadings) {
						const values = result.readings
						this.unitStatus = result.unitStatus
						this.unitSource = result.unitSource
						this.sourceUnitConfirmed = result.unitStatus === 'recognized'
						this.recognitionCandidate = {
							captureId: result.captureId || requestId,
							readings: {
								...values
							},
							unit: result.unit,
							unitStatus: result.unitStatus,
							unitSource: result.unitSource,
							version: this.pluginVersionInfo
						}
						const asText = value => typeof value === 'number' || typeof value === 'string' ? String(value) : ''
						this.readings = {
							systolic: asText(values.systolic),
							diastolic: asText(values.diastolic),
							pulse: asText(values.pulse),
							unit: result.unit || ''
						}
						this.hasReadings = true
						this.form = {
							...this.readings
						}
						this.startAutoReportCountdown()
					}
				} else {
					this.stopAutoReportCountdown()
					this.captureReportPending = false
					if (this.hasReadings) this.photoStatus = 'unknown'
					this.errorMessage = result.errorCode === 'E_BUSY' ?
						this.$t("正在处理另一张照片，请稍后重试。") :
						this.$t("未能识别清晰的血压数值，请正对屏幕重新拍摄。")
				}
				if (result.phase !== 'recognized' || result.recognitionStatus !== 'recognized') this.finishRecognition()
			},
			startRecognitionTimer(requestId) {
				this.clearRecognitionTimer()
				this._recognitionTimer = setTimeout(() => {
					if (this._disposed || this._activeRequestId !== requestId) return
					if (this.hasReadings) {
						this.photoStatus = 'unknown'
					} else {
						this.errorMessage = this.$t("识别超时，请重新尝试。")
					}
					this.finishRecognition()
				}, 45000)
			},
			finishRecognition() {
				this.clearRecognitionTimer()
				this._activeRequestId = ''
				this.recognizing = false
				if (this.photoStatus === 'pending') this.photoStatus = 'unknown'
			},
			clearRecognitionTimer() {
				if (this._recognitionTimer) clearTimeout(this._recognitionTimer)
				this._recognitionTimer = null
			},
			previewPhoto() {
				if (this.imagePath && !this.recognizing) {
					uni.previewImage({
						urls: [this.imagePath],
						current: this.imagePath
					})
				}
			},
			openEditor() {
				if (this.liveScanOpen || this.livePluginBusy || this.submitting || this.reported || this.choosing || this
					.recognizing || this.checkingUsage) return
				this.pauseAutoReportForEditor()
				if (!this.sourceUnitConfirmed && this.unitStatus !== 'recognized' && this.unitSource !==
					'readings_threshold') {
					// 默认单位依据原始识别读数，填入单位时不换算数字，也不覆盖用户已确认的选择。
					const values = this.recognitionCandidate && this.recognitionCandidate.readings || this.readings
					const unit = inferPressureUnit(values)
					if (unit) {
						this.readings.unit = unit
						this.form.unit = unit
						this.unitStatus = 'inferred'
						this.unitSource = 'readings_threshold'
						this.convertedPressure = null
					}
				}
				this.editorVisible = true
				this.formError = ''
				this.$nextTick(() => {
					if (!this._disposed) this.$refs.editor.open('center')
				})
			},
			closeEditor() {
				if (this.submitting) return
				this.editorVisible = false
				uni.hideKeyboard()
				this.$refs.editor.close()
				this.resumeAutoReportAfterEditor()
			},
			onEditorChange(event) {
				this.editorVisible = event.show
				if (event.show) this.pauseAutoReportForEditor()
				else this.resumeAutoReportAfterEditor()
			},
			confirmSourceUnit(unit) {
				if (this.submitting || this.reported || this.units.indexOf(unit) < 0) return
				// 用户确认照片原始单位时保留原数值，之后才能切换显示单位。
				this.readings.unit = unit
				this.form.unit = unit
				this.sourceUnitConfirmed = true
				this.convertedPressure = null
				this.formError = ''
			},
			setUnit(unit) {
				if (this.submitting || this.reported || this.units.indexOf(unit) < 0) return
				if (!this.sourceUnitConfirmed) {
					if (this.units.indexOf(this.form.unit) < 0) return this.confirmSourceUnit(unit)
					// 已有默认单位时以当前单位解释原数值，再换算到用户点击的显示单位。
					this.confirmSourceUnit(this.form.unit)
				}
				if (this.form.unit === unit) return
				if (this.units.indexOf(this.form.unit) < 0) {
					this.formError = this.$t("请先确认照片中的原始单位，再切换显示单位。")
					return
				}
				const sys = Number(this.form.systolic)
				const dia = Number(this.form.diastolic)
				const validPressure = Number.isFinite(sys) && Number.isFinite(dia) && sys > dia && dia > 0
				// 仅在原始单位已识别或由用户确认后进行显示换算。
				if (unit === 'kPa' && this.form.unit === 'mmHg' && validPressure) {
					const source = {
						systolic: Number(this.form.systolic),
						diastolic: Number(this.form.diastolic)
					}
					this.form.systolic = (Number(this.form.systolic) * KPA_PER_MMHG).toFixed(2)
					this.form.diastolic = (Number(this.form.diastolic) * KPA_PER_MMHG).toFixed(2)
					this.convertedPressure = {
						source,
						systolic: Number(this.form.systolic),
						diastolic: Number(this.form.diastolic)
					}
				} else if (unit === 'mmHg' && this.form.unit === 'kPa' && this.hasConvertedPressure(this.form)) {
					this.form.systolic = String(this.convertedPressure.source.systolic)
					this.form.diastolic = String(this.convertedPressure.source.diastolic)
					this.convertedPressure = null
				} else if (unit === 'mmHg' && this.form.unit === 'kPa' && validPressure) {
					this.form.systolic = String(Math.round(Number(this.form.systolic) / KPA_PER_MMHG))
					this.form.diastolic = String(Math.round(Number(this.form.diastolic) / KPA_PER_MMHG))
					this.convertedPressure = null
				}
				this.form.unit = unit
				this.formError = ''
			},
			hasConvertedPressure(values) {
				return this.convertedPressure && Number(values.systolic) === this.convertedPressure.systolic &&
					Number(values.diastolic) === this.convertedPressure.diastolic
			},
			buildReportReadings() {
				if (this.units.indexOf(this.form.unit) < 0) {
					return {
						error: this.$t("请先选择血压单位。")
					}
				}
				const pressurePattern = this.form.unit === 'kPa' ? /^\d{1,3}(\.\d{1,2})?$/ : /^\d{1,3}$/
				const fields = [
					['systolic', this.$t("收缩压"), pressurePattern],
					['diastolic', this.$t("舒张压"), pressurePattern],
					['pulse', this.$t("脉搏"), /^\d{1,3}$/]
				]
				const values = {
					unit: this.form.unit
				}
				for (const [key, label, pattern] of fields) {
					const text = String(this.form[key]).trim()
					if (!pattern.test(text) || Number(text) <= 0) {
						return {
							error: key === 'pulse' || this.form.unit === 'mmHg' ?
								this.$t('请填写有效的{label}整数。', {
									label
								}) : this.$t('请填写有效的{label}数值。', {
									label
								})
						}
					}
					values[key] = Number(text)
				}
				if (values.systolic <= values.diastolic) {
					return {
						error: this.$t("收缩压应大于舒张压，请对照照片核对。")
					}
				}
				const upload = {
					...values,
					unit: 'mmHg'
				}
				let note = ''
				if (values.unit === 'kPa' && this.hasConvertedPressure(values)) {
					// 本页面换算过且未修改的数值使用原始 mmHg，避免舍入损失。
					upload.systolic = this.convertedPressure.source.systolic
					upload.diastolic = this.convertedPressure.source.diastolic
					note = this.$t("kPa 已换算为 mmHg。")
				} else if (values.unit === 'kPa') {
					// 尊重用户明确选择的 kPa，不因数值大小改判为 mmHg。
					upload.systolic = Math.round(values.systolic / KPA_PER_MMHG)
					upload.diastolic = Math.round(values.diastolic / KPA_PER_MMHG)
					note = this.$t("kPa 已换算为 mmHg。")
				}
				if (upload.diastolic <= 0 || upload.systolic <= upload.diastolic) {
					return {
						error: this.$t("换算后的血压数值无效，请对照照片核对。")
					}
				}
				return {
					values,
					upload,
					note
				}
			},
			async confirmReadings() {
				if (this._disposed || this.liveScanOpen || this.livePluginBusy || this.checkingUsage || this
					.choosing || this.recognizing) return
				this.stopAutoReportCountdown(true)
				console.log('[BPReader] confirmReadings click', {
					form: this.form,
					submitting: this.submitting,
					reported: this.reported
				})
				if (this.submitting || this.reported) {
					console.log('[BPReader] confirmReadings blocked', this.submitting ? this.$t("正在上报，请勿重复提交") : this
						.$t("本次结果已经上报"))
					return
				}
				this.formError = ''
				// 点击弹窗的“确认并上报”同时确认当前默认选中的原始单位。
				if (this.editorVisible && !this.sourceUnitConfirmed && this.unitSource === 'readings_threshold' &&
					this.units.includes(this.form.unit)) this.confirmSourceUnit(this.form.unit)
				if (!this.canUseReadingUnit) {
					this.openEditor()
					this.formError = this.$t('请先核对并选择照片中的原始单位。')
					return
				}
				const result = this.buildReportReadings()
				if (result.error) {
					this.formError = result.error
					console.log('[BPReader] confirmReadings blocked', result.error)
					uni.showToast({
						title: result.error,
						icon: 'none',
						duration: 3000
					})
					return
				}
				const parsedData = {
					sys: String(result.upload.systolic),
					dia: String(result.upload.diastolic),
					pul: String(result.upload.pulse)
				}
				// 打印换算后的值，和 click 日志中的表单原值区分。
				console.log('[BPReader] upload mmHg', JSON.stringify({
					selectedUnit: this.form.unit,
					unit: 'mmHg',
					slaveData: {
						lowPressure: parsedData.dia,
						highPressure: parsedData.sys,
						heartrate: parsedData.pul
					},
					unitCheck: result.note || this.$t("当前数值按 mmHg 原值上报。")
				}))
				this.submitting = true
				const access = await this.checkReaderAccess()
				if (!access) {
					this.submitting = false
					return
				}
				let data
				try {
					data = await this.pressure_data(parsedData)
					console.log('pressure_data result', data)
				} catch (error) {
					console.error('pressure_data error', error && (error.message || error.errMsg) || error,
						error)
					if (!this._disposed) {
						this.formError = this.$t("上报失败，请检查网络后重试。")
						uni.showToast({
							title: this.formError,
							icon: 'none',
							duration: 3000
						})
					}
					this.submitting = false
					return
				}
				// 网络提交成功后，刷新界面的异常不能将本次结果变成可重复上报。
				this.reported = true
				this.captureReportPending = false
				this.confirmed = true
				this.confirmedReadings = result.values
				this.saveRecognitionReview(result.values)
				let usageResult
				try {
					usageResult = await this._readerUsage.recordSuccess()
				} finally {
					this.submitting = false
				}
				try {
					uni.setStorageSync('lowPressure', data.slaveData.lowPressure)
					uni.setStorageSync('highPressure', data.slaveData.highPressure)
					uni.setStorageSync('pulse', data.slaveData.heartrate)
					this.$store.commit('setbanhua', 1)
					const channel = this.getOpenerEventChannel()
					channel.emit('bpReaderReported', data)
				} catch (error) {
					console.warn(this.$t("血压已上报，首页刷新失败:"), error)
				}
				if (this._disposed) return
				this.closeEditor()
				// 成功上报并更新首页数据后，直接切回首页，关闭识别页面栈。
				uni.switchTab({
					url: '/pages/tabBar/main/Main',
					success: () => uni.showToast({
						title: usageResult.syncFailed ? this.$t('上报成功，识别次数待同步，请联网后重试。') : this.$t(
							"上报成功"),
						icon: 'none'
					}),
					fail: error => console.warn('[BPReader] return home failed', error)
				})
			},
			saveRecognitionReview(values) {
				if (!this.recognitionCandidate) return
				try {
					const key = 'bp_reader_reviews:' + this.$url_APP_IP + ':' + uni.getStorageSync('userid')
					const saved = uni.getStorageSync(key)
					const records = Array.isArray(saved) ? saved : []
					const candidate = this.recognitionCandidate
					const corrected = ['systolic', 'diastolic', 'pulse'].some(field =>
						Number(candidate.readings[field]) !== Number(values[field])) || candidate.unit !== values.unit
					records.push({
						candidate,
						final: {
							...values
						},
						corrected,
						source: this.scanSource,
						confirmedAt: new Date().toISOString()
					})
					uni.setStorageSync(key, records.slice(-20))
				} catch (error) {
					console.warn('[BPReader] review record save failed', error)
				}
			},
			// UTC 时间戳，秒和毫秒取自同一时刻。
			UTCdatatime() {
				const timestampMs = Date.now()
				return {
					timestampMs,
					timestampSec: Math.floor(timestampMs / 1000)
				}
			},
			getTimeAllJSON(date = new Date()) {
				return getLocalTimeAllJSON(date)
			},
			async pressure_data(parsedData) {
				// 与手动输入共用进入测量页面时生成的 SN，登记和绑定成功后才上报。
				const device = await this._readerDevice.ensureBound()
				if (this._disposed) throw new Error('BP reader page closed')
				this._readerDevice.assertAccount()
				const measurement = this.UTCdatatime()
				const data = {
					deviceSn: device.deviceSn,
					slaveSn: '0',
					deviceModel: "ZK-B872",
					deviceTypeId: '1',
					slaveData: {
						lowPressure: parsedData.dia.trim(),
						highPressure: parsedData.sys.trim(),
						heartrate: parsedData.pul.trim()
					},
					time: measurement.timestampSec,
					measurementTs: measurement.timestampSec,
					measurementTimezone: this.getTimeAllJSON(new Date(measurement.timestampMs)).YMDHMS
				}
				console.log('pressure_data data', data)
				const response = await this.$post(this.$url_APP_IP + this.$url_pressure_data, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync('token'),
					'content-type': 'application/json'
				})
				console.log('pressure_data response', response)
				if (!response || response.code !== 200) throw new Error(this.$t("血压上报失败"))
				return data
			}
		}
	}
</script>

<style scoped>
	.live-entry {
		margin-top: 28rpx;
		width: 100%;
	}

	.unit-warning {
		margin-top: 24rpx;
		padding: 20rpx;
		border-radius: 12rpx;
		background: #fff5e6;
		color: #9a5a16;
		font-size: 26rpx;
		line-height: 1.6;
	}

	.reader-page {
		min-height: 100vh;
		box-sizing: border-box;
		background: #EAF4FE;
		color: #081C3A;
		line-height: 1.35;
	}

	.intro {
		position: relative;
		box-sizing: border-box;
		min-height: 420rpx;
		padding: 48rpx 48rpx 56rpx;
		overflow: hidden;
		background: #DAEBFC;
	}

	.intro-art {
		position: absolute;
		top: 16rpx;
		left: 0;
		width: 100%;
		height: 375rpx;
		pointer-events: none;
	}

	.intro-copy {
		position: relative;
		z-index: 1;
		width: 48%;
	}

	.intro-title {
		font-size: 38rpx;
		font-weight: 700;
		line-height: 1.06;
		letter-spacing: -0.7rpx;
		white-space: pre-line;
	}

	.intro-description {
		margin-top: 18rpx;
		color: #263544;
		font-size: 21rpx;
		line-height: 1.4;
	}

	.reader-content {
		position: relative;
		margin-top: -22rpx;
		padding: 10rpx 36rpx 30rpx;
		border-radius: 52rpx 52rpx 0 0;
		background: linear-gradient(180deg, #F5FAFF 0, #E9F4FE 180rpx, #EAF4FE 100%);
	}

	.steps {
		display: flex;
		align-items: center;
		min-height: 52rpx;
		margin: 0 40rpx 20rpx;
	}

	.step {
		display: flex;
		align-items: center;
		color: #62707E;
		font-size: 20rpx;
		font-weight: 600;
		white-space: nowrap;
	}

	.step-number {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 36rpx;
		height: 36rpx;
		margin-right: 8rpx;
		border-radius: 50%;
		background: linear-gradient(135deg, #DDE9F1, #BFCEDB);
		color: #FFFFFF;
		font-size: 22rpx;
	}

	.step.active {
		color: #0565BB;
		font-weight: 600;
	}

	.active .step-number {
		background: linear-gradient(135deg, #08A8EF, #0061CC);
		color: white;
	}

	.step-line {
		flex: 1;
		height: 2rpx;
		min-width: 14rpx;
		margin: 0 12rpx;
		background: #C6D3E0;
	}

	.photo-card,
	.result-card,
	.tips-card {
		padding: 26rpx 22rpx;
		border: 1rpx solid #FFFFFF;
		border-radius: 28rpx;
		background: rgba(255, 255, 255, .94);
		box-shadow: 0 10rpx 28rpx rgba(57, 102, 150, .09);
	}

	.card-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.section-title {
		font-size: 29rpx;
		font-weight: 700;
	}

	.subtle-label {
		font-size: 20rpx;
		color: #93A0B1;
	}

	.photo-preview {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		height: 460rpx;
		margin-top: 24rpx;
		overflow: hidden;
		border-radius: 20rpx;
		background: #F5F9FE;
	}

	.photo-placeholder {
		display: flex;
		align-items: center;
	}

	.scan-frame {
		position: relative;
		flex-shrink: 0;
		width: 45%;
		height: 240rpx;
		overflow: hidden;
		padding: 10px 5px;
		border-radius: 20rpx;
		background: #E5F3FF;
	}

	.monitor-art {
		width: 100%;
		height: 100%;
	}

	.corner {
		position: absolute;
		width: 30rpx;
		height: 30rpx;
		border-color: #188DD8;
		border-style: solid;
		pointer-events: none;
	}

	.top-left {
		top: 10rpx;
		left: 26rpx;
		border-width: 3rpx 0 0 3rpx;
		border-radius: 10rpx 0 0 0;
	}

	.top-right {
		top: 10rpx;
		right: 26rpx;
		border-width: 3rpx 3rpx 0 0;
		border-radius: 0 10rpx 0 0;
	}

	.bottom-left {
		bottom: 10rpx;
		left: 26rpx;
		border-width: 0 0 3rpx 3rpx;
		border-radius: 0 0 0 10rpx;
	}

	.bottom-right {
		bottom: 10rpx;
		right: 26rpx;
		border-width: 0 3rpx 3rpx 0;
		border-radius: 0 0 10rpx 0;
	}

	.scan-guide {
		flex: 1;
		min-width: 0;
		margin-left: 32rpx;
	}

	.placeholder-title {
		font-size: 30rpx;
		font-weight: 700;
		line-height: 1.18;
	}

	.placeholder-caption {
		margin-top: 10rpx;
		font-size: 21rpx;
		line-height: 1.3;
		color: #4D5965;
	}

	.quality-guides {
		display: flex;
		margin-top: 24rpx;
	}

	.quality-guide {
		display: flex;
		flex: 1;
		min-width: 0;
		flex-direction: column;
		align-items: center;
		border-left: 1rpx solid #D5DFE8;
		color: #253544;
		font-size: 18rpx;
		line-height: 1.12;
		text-align: center;
	}

	.quality-guide:first-child {
		border-left: 0;
	}

	.quality-guide>text {
		margin-top: 7rpx;
		white-space: pre-line;
	}

	.quality-icon {
		position: relative;
		box-sizing: border-box;
		width: 36rpx;
		height: 36rpx;
		color: #1689D5;
	}

	.sun-core {
		position: absolute;
		top: 8rpx;
		left: 8rpx;
		width: 16rpx;
		height: 16rpx;
		border: 2rpx solid currentColor;
		border-radius: 50%;
		background: #E3F5FF;
	}

	.sun-rays,
	.sun-rays::before,
	.sun-rays::after,
	.lighting-icon::after {
		position: absolute;
		top: 0;
		left: 17rpx;
		width: 2rpx;
		height: 5rpx;
		background: currentColor;
		box-shadow: 0 31rpx 0 currentColor;
		content: '';
	}

	.sun-rays::before,
	.sun-rays::after {
		left: 0;
		transform-origin: 1rpx 18rpx;
	}

	.sun-rays::before {
		transform: rotate(45deg);
	}

	.sun-rays::after {
		transform: rotate(-45deg);
	}

	.lighting-icon::after {
		transform: rotate(90deg);
		transform-origin: 1rpx 18rpx;
	}

	.glare-icon {
		border: 2rpx solid currentColor;
		border-radius: 50%;
	}

	.glare-icon::after {
		position: absolute;
		top: 15rpx;
		left: -1rpx;
		width: 34rpx;
		height: 2rpx;
		background: currentColor;
		transform: rotate(-45deg);
		content: '';
	}

	.glare-screen {
		width: 16rpx;
		height: 22rpx;
		margin: 4rpx auto;
		border: 2rpx solid #71B3E2;
		border-radius: 3rpx;
		background: #D7EDFC;
	}

	.display-screen {
		height: 24rpx;
		margin-top: 3rpx;
		border: 2rpx solid currentColor;
		border-radius: 3rpx;
	}

	.display-icon::after {
		position: absolute;
		bottom: 0;
		left: 13rpx;
		width: 12rpx;
		height: 2rpx;
		background: currentColor;
		content: '';
	}

	.selected-photo {
		width: 100%;
		height: 100%;
	}

	.source-actions {
		display: flex;
		margin-top: 20rpx;
	}

	.photo-requirements {
		margin-top: 18rpx;
		color: #59636D;
		font-size: 18rpx;
		line-height: 1.4;
		text-align: center;
	}

	button {
		margin: 0;
		padding: 0;
		font-size: 27rpx;
		font-weight: 600;
	}

	button::after {
		border: 0;
	}

	.action-button {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		min-width: 0;
		min-height: 64rpx;
		padding: 10rpx 8rpx;
		box-sizing: border-box;
		border-radius: 20rpx;
		line-height: normal;
	}

	.action-button .action-label {
		margin-left: 14rpx;
	}

	.primary {
		background: linear-gradient(115deg, #2AA8F6, #0061D9);
		color: #FFF;
	}

	.secondary {
		background: #E0F0FD;
		color: #0866BD;
		font-size: 26rpx;
	}

	.secondary+.secondary {
		margin-left: 18rpx;
	}

	.live-entry {
		min-height: 88rpx;
		font-size: 34rpx;
		font-weight: 700;
	}

	.source-actions .action-button {
		min-height: 80rpx;
	}

	.action-button[disabled] {
		opacity: .5;
	}

	.recognizing-overlay {
		position: absolute;
		top: 0;
		right: 0;
		bottom: 0;
		left: 0;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-direction: column;
		background: rgba(245, 249, 254, .88);
		color: #287CD5;
		font-size: 27rpx;
	}

	.spinner {
		width: 44rpx;
		height: 44rpx;
		margin-bottom: 24rpx;
		border: 5rpx solid #D3E6FB;
		border-top-color: #3298F7;
		border-radius: 50%;
		animation: spin .8s linear infinite;
	}

	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.message-panel {
		display: flex;
		align-items: center;
		margin-top: 24rpx;
		padding: 24rpx;
		border-radius: 16rpx;
		background: #FFF5E8;
	}

	.message-text {
		flex: 1;
		margin: 0 14rpx;
		font-size: 24rpx;
		line-height: 1.7;
		color: #9A6C32;
	}

	.text-button {
		background: transparent;
		color: #287CD5;
		font-size: 25rpx;
		line-height: 1.8;
	}

	.result-card,
	.tips-card {
		margin-top: 26rpx;
	}

	.result-heading {
		display: flex;
		align-items: center;
	}

	.result-badge {
		margin-left: 16rpx;
		padding: 5rpx 12rpx;
		border-radius: 8rpx;
		background: #FFF4E4;
		color: #B5833A;
		font-size: 20rpx;
	}

	.result-badge.confirmed {
		background: #EAF7F2;
		color: #369474;
	}

	.reading-grid {
		display: flex;
		margin: 34rpx 0 26rpx;
	}

	.reading-item {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		border-right: 1rpx solid #EBF0F6;
	}

	.reading-item:last-child {
		border-right: 0;
	}

	.reading-label {
		color: #7C8B9D;
		font-size: 24rpx;
	}

	.reading-value {
		margin: 14rpx 0 8rpx;
		font-size: 48rpx;
		font-weight: 700;
	}

	.reading-unit {
		font-size: 20rpx;
		color: #9AA6B5;
	}

	.result-note {
		padding-top: 22rpx;
		border-top: 1rpx solid #EDF1F6;
		font-size: 22rpx;
		line-height: 1.8;
		color: #8997A9;
	}

	.photo-status {
		margin-top: 16rpx;
		color: #7C8B9D;
		font-size: 22rpx;
		line-height: 1.7;
	}

	.editor-photo-status {
		margin: 0 30rpx 24rpx;
	}

	.confirm-button {
		margin-top: 24rpx;
		border-radius: 16rpx;
		line-height: 84rpx;
	}

	.tip-row {
		display: flex;
		align-items: flex-start;
		margin-top: 7rpx;
		color: #192B3C;
		font-size: 20rpx;
		line-height: 1.3;
	}

	.tip-row:first-child {
		margin-top: 0;
	}

	.tip-content {
		flex: 1;
		min-width: 0;
		margin-left: 8rpx;
	}

	.tips-heading {
		display: flex;
		align-items: center;
		margin: 0 8rpx 12rpx;
	}

	.tips-heading .section-title {
		font-size: 27rpx;
	}

	.tips-list {
		padding: 12rpx 16rpx;
		border-radius: 18rpx;
		background: linear-gradient(110deg, #EDF7FF, #E1F0FC);
	}

	.bulb-icon {
		position: relative;
		flex-shrink: 0;
		box-sizing: border-box;
		width: 23rpx;
		height: 27rpx;
		margin: 0 20rpx 5rpx 3rpx;
		border: 3rpx solid #1697DE;
		border-radius: 50% 50% 40% 40%;
	}

	.bulb-icon::before {
		position: absolute;
		left: 4rpx;
		bottom: -7rpx;
		width: 9rpx;
		height: 7rpx;
		border: 2rpx solid #1697DE;
		border-top: 0;
		border-radius: 0 0 3rpx 3rpx;
		background: #FFFFFF;
		content: '';
	}

	.bulb-icon::after {
		position: absolute;
		top: 6rpx;
		left: 5rpx;
		width: 5rpx;
		height: 6rpx;
		border-right: 2rpx solid #1697DE;
		border-bottom: 2rpx solid #1697DE;
		transform: rotate(45deg);
		content: '';
	}

	.page-footer {
		display: flex;
		align-items: center;
		justify-content: center;
		margin-top: 30rpx;
		color: #8D9AAD;
		font-size: 22rpx;
	}

	.page-footer text {
		margin-left: 8rpx;
	}

	.editor {
		box-sizing: border-box;
		width: 660rpx;
		max-width: 92vw;
		overflow: hidden;
		border-radius: 28rpx;
		background: #FFF;
	}

	.editor-heading {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
		padding: 30rpx 30rpx 20rpx;
	}

	.editor-subtitle {
		margin-top: 10rpx;
		font-size: 23rpx;
		color: #91A0B2;
	}

	.close-button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 44rpx;
		height: 44rpx;
		background: transparent;
		line-height: normal;
	}

	.editor-scroll {
		height: 850rpx;
		max-height: 65vh;
	}

	.editor-photo {
		position: relative;
		height: 200rpx;
		margin: 0 30rpx 24rpx;
		overflow: hidden;
		border-radius: 14rpx;
		background: #F4F7FB;
	}

	.editor-photo image {
		width: 100%;
		height: 100%;
	}

	.editor-photo text {
		position: absolute;
		right: 12rpx;
		bottom: 12rpx;
		padding: 5rpx 12rpx;
		border-radius: 8rpx;
		background: rgba(38, 55, 75, .6);
		color: #FFF;
		font-size: 20rpx;
	}

	.unit-heading {
		margin: 0 30rpx 18rpx;
		font-size: 25rpx;
		font-weight: 500;
	}

	.unit-options {
		display: flex;
		margin: 0 30rpx;
	}

	.unit-option {
		flex: 1;
		border: 2rpx solid #E7EDF5;
		border-radius: 12rpx;
		background: #FAFBFD;
		color: #7F8EA0;
		line-height: 64rpx;
	}

	.unit-option+.unit-option {
		margin-left: 18rpx;
	}

	.unit-option.selected {
		border-color: #3298F7;
		background: #EDF5FF;
		color: #287CD5;
	}

	.unit-hint {
		margin: 14rpx 30rpx 10rpx;
		font-size: 21rpx;
		color: #9AA6B5;
		line-height: 1.6;
	}

	.field-row {
		display: flex;
		align-items: center;
		margin: 0 30rpx;
		padding: 24rpx 0;
		border-bottom: 1rpx solid #EDF1F6;
	}

	.field-label {
		width: 230rpx;
		font-size: 26rpx;
	}

	.field-code {
		margin-left: 8rpx;
		color: #9AA6B5;
		font-size: 19rpx;
	}

	.reading-input {
		flex: 1;
		width: 0;
		height: 60rpx;
		text-align: right;
		font-size: 32rpx;
		font-weight: 600;
		color: #25364A;
	}

	.field-unit {
		width: 90rpx;
		margin-left: 16rpx;
		color: #91A0B2;
		font-size: 23rpx;
		text-align: right;
	}

	.form-error {
		margin: 18rpx 30rpx 0;
		color: #C36748;
		font-size: 23rpx;
		line-height: 1.6;
	}

	.editor-actions {
		display: flex;
		padding: 26rpx 30rpx 30rpx;
	}

	.cancel-button,
	.save-button {
		flex: 1;
		border-radius: 14rpx;
		line-height: 82rpx;
	}

	.cancel-button {
		margin-right: 18rpx;
		background: #F1F4F8;
		color: #7F8EA0;
	}
</style>