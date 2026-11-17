<template>
	<view class="reader-page">
		<view class="intro">
			<view class="eyebrow">
				<view class="blue-dot"></view>{{ $t("血压计照片识别") }}
			</view>
			<view class="intro-title">{{ $t("拍下数值，轻松核对") }}</view>
			<view class="intro-description">{{ $t("拍摄或选择血压计照片，识别收缩压、舒张压和脉搏。") }}</view>
		</view>

		<view class="steps">
			<view class="step" :class="{ active: !imagePath }"><text class="step-number">1</text>{{ $t("选择照片") }}</view>
			<view class="step-line"></view>
			<view class="step" :class="{ active: imagePath && !hasReadings }"><text
					class="step-number">2</text>{{ $t("识别数值") }}
			</view>
			<view class="step-line"></view>
			<view class="step" :class="{ active: hasReadings }"><text class="step-number">3</text>{{ $t("核对结果") }}
			</view>
		</view>

		<view class="photo-card">
			<view class="card-heading">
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
				<view class="scan-frame">
					<view class="corner top-left"></view>
					<view class="corner top-right"></view>
					<view class="corner bottom-left"></view>
					<view class="corner bottom-right"></view>
					<view class="monitor">
						<view class="monitor-screen">
							<view class="monitor-row"><text>SYS</text><text class="monitor-digits">---</text></view>
							<view class="monitor-row"><text>DIA</text><text class="monitor-digits">---</text></view>
							<view class="monitor-row"><text>PUL</text><text class="monitor-digits small">--</text>
							</view>
						</view>
						<view class="monitor-button"></view>
					</view>
				</view>
				<view class="placeholder-title">{{ $t("让血压计屏幕完整入镜") }}</view>
				<view class="placeholder-caption">{{ $t("支持拍照，也可选择已有照片") }}</view>
			</view>
			<view class="source-actions">
				<button class="action-button primary" :disabled="busy" @click="choosePhoto('camera')">
					<uni-icons type="camera-filled" size="21" color="#FFFFFF"></uni-icons>
					<text>{{ $t("重新拍照") }}</text>
				</button>
				<button class="action-button secondary" :disabled="busy" @click="choosePhoto('album')">
					<uni-icons type="images" size="21" color="#287CD5"></uni-icons>
					<text>{{ $t("从相册选择") }}</text>
				</button>
			</view>
			<view class="photo-requirements">{{ $t("仅支持 JPEG / PNG，不超过 30MB、2400 万像素") }}</view>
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
				<button v-if="!reported" class="text-button" :disabled="submitting"
					@click="openEditor">{{ $t("核对") }}</button>
			</view>
			<view class="reading-grid">
				<view class="reading-item">
					<text class="reading-label">{{ $t("收缩压") }}</text>
					<text class="reading-value">{{ displayedReadings.systolic || '—' }}</text>
					<text class="reading-unit">{{ displayedReadings.unit || $t("待确认单位") }}</text>
				</view>
				<view class="reading-item">
					<text class="reading-label">{{ $t("舒张压") }}</text>
					<text class="reading-value">{{ displayedReadings.diastolic || '—' }}</text>
					<text class="reading-unit">{{ displayedReadings.unit || $t("待确认单位") }}</text>
				</view>
				<view class="reading-item">
					<text class="reading-label">{{ $t("脉搏") }}</text>
					<text class="reading-value">{{ displayedReadings.pulse || '—' }}</text>
					<text class="reading-unit">{{ $t("次/分") }}</text>
				</view>
			</view>
			<view class="result-note">
				{{ reported ? $t("本次结果已按 mmHg 上报。") : autoReportSeconds > 0 ? $t("倒计时结束后将自动按 mmHg 上报，点击核对可修改。") : $t("请对照原图核对数值和单位，确认后统一按 mmHg 上报。") }}
			</view>
			<view v-if="photoStatusMessage" class="photo-status">{{ photoStatusMessage }}</view>
			<view v-if="formError && !editorVisible" class="form-error">{{ formError }}</view>
			<button v-if="!reported" class="confirm-button primary" :disabled="submitting" :loading="submitting"
				@click="openEditor">
				{{ submitting ? $t("正在上报") : $t("核对并上报结果") }}
				<text v-if="autoReportSeconds > 0">{{ $t("（{seconds}秒）", { seconds: autoReportSeconds }) }}</text>
			</button>
		</view>

		<view class="tips-card">
			<view class="section-title">{{ $t("这样拍，更清楚") }}</view>
			<view class="tip-row"><text class="tip-number">01</text>
				<view><text class="tip-title">{{ $t("正对屏幕") }}</text><text
						class="tip-caption">{{ $t("保持镜头平稳，让三组数值完整入镜。") }}</text></view>
			</view>
			<view class="tip-row"><text class="tip-number">02</text>
				<view><text class="tip-title">{{ $t("避开反光") }}</text><text
						class="tip-caption">{{ $t("在光线均匀的地方拍摄，避免模糊或遮挡。") }}</text></view>
			</view>
			<view class="tip-row"><text class="tip-number">03</text>
				<view><text class="tip-title">{{ $t("对照原图核对") }}</text><text
						class="tip-caption">{{ $t("留意小数点和血压单位，确认后再使用。") }}</text></view>
			</view>
		</view>
		<view class="page-footer"><uni-icons type="locked" size="14"
				color="#8D9AAD"></uni-icons><text>{{ $t("照片在手机本地识别") }}</text>
		</view>

		<uni-popup ref="editor" type="center" :is-mask-click="false" @change="onEditorChange">
			<view class="editor">
				<view class="editor-heading">
					<view>
						<view class="section-title">{{ $t("核对识别结果") }}</view>
						<view class="editor-subtitle">{{ $t("对照照片，可直接修改下方数值") }}</view>
					</view>
					<button class="close-button" :disabled="submitting" :aria-label="$t('关闭识别弹窗')"
						@click="closeEditor"><uni-icons type="closeempty" size="24"
							color="#78889C"></uni-icons></button>
				</view>
				<scroll-view scroll-y class="editor-scroll">
					<view class="editor-photo" @click="previewPhoto">
						<image :src="imagePath" mode="aspectFit"></image>
						<text>{{ $t("点击查看大图") }}</text>
					</view>
					<view v-if="photoStatusMessage" class="photo-status editor-photo-status">{{ photoStatusMessage }}
					</view>
					<view v-if="!form.unit">
						<view class="unit-heading">{{ $t("请先确认照片中的原始单位") }}</view>
						<view class="unit-options">
							<button v-for="unit in units" :key="unit" class="unit-option" :disabled="submitting"
								@click="confirmSourceUnit(unit)">{{ $t("照片为 {unit}", { unit }) }}</button>
						</view>
					</view>
					<view class="unit-heading">{{ $t("血压显示与编辑单位") }}</view>
					<view class="unit-options">
						<button v-for="unit in units" :key="unit" class="unit-option"
							:class="{ selected: form.unit === unit }" :disabled="submitting || !form.unit"
							@click="setUnit(unit)">{{ unit }}</button>
					</view>
					<view class="unit-hint">{{ unitRecognitionHint }}</view>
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

	import { createBPReaderExpiry, getBPReaderExpiryState } from '../../api/bpReaderExpiry.js';
	import { createBPReaderDevice } from '../../api/bpReaderDevice.js';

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
				autoReportSeconds: 0,
				editorVisible: false,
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
			busy() {
				return this.checkingUsage || this.choosing || this.recognizing || this.photoStatus === 'pending' || this
					.submitting
			},
			displayedReadings() {
				return this.confirmedReadings || this.readings
			},
			unitRecognitionHint() {
				if (this.unitSource === 'value_threshold' && this.readings.unit === 'kPa') return this.$t(
					"收缩压或舒张压小于 35，已按 kPa 处理，请对照照片核对。")
				if (this.unitStatus === 'recognized' && this.readings.unit === 'mmHg') return this.$t(
					"已识别到照片单位 mmHg，请对照照片核对。")
				if (this.unitSource === 'default_mmhg') return this.$t("未识别到单位，默认按 mmHg 处理，请对照照片核对。")
				return this.form.unit ? this.$t("照片原始单位已确认，可切换显示单位。") : this.$t("未识别到单位，请先对照照片确认原始单位。")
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
			this._pageHidden = false
			this._autoReportTimer = null
			this._autoReportSequence = 0
			this._readerReady = false
			this._initialCameraPending = options.capture === 'camera'
			this._entryFirstScanDate = options.firstScanDate || ''
			this._editorOpenSequence = 0
			this._initialPhotoReceived = false
			this._initialPhotoPending = false
			this._requestSequence = 0
			this._activeRequestId = ''
			this._recognitionTimer = null
			this._bpPlugin = null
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
			this._photoEventChannel = typeof this.getOpenerEventChannel === 'function' ?
				this.getOpenerEventChannel() : null
			if (this._photoEventChannel && typeof this._photoEventChannel.on === 'function') {
				this._photoEventChannel.on('bpReaderPhoto', this.receiveInitialPhoto)
			}
		},
		onReady() {
			this._readerReady = true
			if (this._initialCameraPending) {
				this._initialCameraPending = false
				return this.choosePhoto('camera', true)
			}
			return this.recognizeInitialPhoto()
		},
		onShow() {
			this._pageHidden = false
			return this.recognizeInitialPhoto()
		},
		onHide() {
			this._pageHidden = true
			this.stopAutoReportCountdown()
		},
		onUnload() {
			this._disposed = true
			this._editorOpenSequence++
			this.stopAutoReportCountdown()
			this._initialPhotoPending = false
			if (this._photoEventChannel && typeof this._photoEventChannel.off === 'function') {
				this._photoEventChannel.off('bpReaderPhoto', this.receiveInitialPhoto)
			}
			this._photoEventChannel = null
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
			receiveInitialPhoto(payload) {
				if (this._disposed || this._initialPhotoReceived || !payload ||
					typeof payload.imagePath !== 'string' || !payload.imagePath) return
				this._initialPhotoReceived = true
				this.imagePath = payload.imagePath
				this._initialPhotoPending = true
				return this.recognizeInitialPhoto()
			},
			recognizeInitialPhoto() {
				if (this._disposed || this._pageHidden || !this._readerReady || !this._initialPhotoPending) return
				this._initialPhotoPending = false
				// 等待 onReady，确保页面准备好后再展示识别结果。
				return this.recognizePhoto()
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
						this.pluginVersionInfo = version
						console.log(this.$t("血压计版本号:"), version)
					})
				} catch (error) {
					this._bpPlugin = null
					this.availabilityMessage = this.$t("照片识别功能暂时不可用，请重新打开页面。")
				}
				// #endif
			},
			async choosePhoto(sourceType, returnOnCancel = false) {
				if (this.busy) return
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
							this.imagePath = path
							// 相机/相册可能先回调、再触发 onShow；等待页面可见后统一识别。
							this._initialPhotoPending = true
							this.recognizeInitialPhoto()
						},
						fail: error => {
							if (this._disposed) return
							if (/cancel|取消/i.test(error && (error.errMsg || error.message) || '')) {
								if (returnOnCancel) uni.navigateBack({ delta: 1, animationType: 'none', animationDuration: 0 })
								return
							}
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
				// 保留入口的到期校验，拍照期间跨过到期日也不能启动识别。
				if (this._entryFirstScanDate && getBPReaderExpiryState(this._entryFirstScanDate).status === 'expired') {
					this.errorMessage = this.$t('已到期，该功能无法使用，请及时续费')
					return
				}
				if (!await this.checkReaderAccess()) return
				// 每次识别前收起上次的核对窗口，并使尚未执行的打开回调失效。
				this._editorOpenSequence++
				if (this.editorVisible) this.closeEditor()
				this.errorMessage = ''
				this.formError = ''
				this.hasReadings = false
				this.confirmed = false
				this.reported = false
				this.confirmedReadings = null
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
						this._firstScanSyncPromise = this._readerExpiry.recordFirstScan(scanStartedAt).catch(error => {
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
					result = typeof response === 'string' ? JSON.parse(response) : response
					if (!result || typeof result !== 'object') throw new Error('Invalid result')
				} catch (error) {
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
					// 只检查识别得到的原始数值，避免使用已编辑或换算后的表单重复判定。
					const values = this.hasReadings ? this.readings : (result.readings || {})
					const isKpaByValue = [values.systolic, values.diastolic].some(value => {
						if (typeof value !== 'number' && typeof value !== 'string') return false
						const pressure = Number(value)
						return Number.isFinite(pressure) && pressure > 0 && pressure < 35
					})
					// 保留 kPa 判定和换算；未识别到单位时默认 mmHg，供倒计时自动上报。
					const recognizedUnit = isKpaByValue ? 'kPa' :
						(result.unitStatus === 'recognized' && result.unit === 'mmHg' ? 'mmHg' : '')
					if (recognizedUnit) {
						this.unitStatus = isKpaByValue ? 'inferred' : 'recognized'
						this.unitSource = isKpaByValue ? 'value_threshold' :
							(result.unitSource === 'image_text' ? 'image_text' : null)
					}
					// 首次回调填入表单，后续 complete 回调不得覆盖用户已编辑的内容。
					if (!this.hasReadings) {
						const asText = value => typeof value === 'number' || typeof value === 'string' ? String(value) : ''
						this.readings = {
							systolic: asText(values.systolic),
							diastolic: asText(values.diastolic),
							pulse: asText(values.pulse),
							unit: recognizedUnit || 'mmHg'
						}
						if (!recognizedUnit) this.unitSource = 'default_mmhg'
						this.form = { ...this.readings }
						this.hasReadings = true
						this.startAutoReportCountdown()
					} else if (recognizedUnit) {
						if (!this.readings.unit) this.readings.unit = recognizedUnit
						// 若 complete 才返回单位，只补充尚未选择的单位，不重开弹框或重填数值。
						if (!this.form.unit && !this.submitting && !this.reported) this.form.unit = recognizedUnit
					}
				} else {
					if (this.hasReadings) this.photoStatus = 'unknown'
					this.errorMessage = result.errorCode === 'E_BUSY' ?
						this.$t("正在处理另一张照片，请稍后重试。") :
						this.$t("未能识别清晰的血压数值，请正对屏幕重新拍摄。")
				}
				if (result.phase !== 'recognized' || result.recognitionStatus !== 'recognized') this.finishRecognition()
			},
			startAutoReportCountdown() {
				this.stopAutoReportCountdown()
				if (this._disposed || this._pageHidden || !this.hasReadings || this.reported ||
					this.submitting || this.editorVisible) return
				const result = this.buildReportReadings()
				if (result.error) {
					this.formError = result.error
					return
				}
				this.autoReportSeconds = 10
				const sequence = this._autoReportSequence
				const deadline = Date.now() + 10000
				const tick = () => {
					if (sequence !== this._autoReportSequence) return
					if (this._disposed || this._pageHidden || this.editorVisible || this.reported ||
						this.submitting || this.choosing || this.recognizing || this.checkingUsage) {
						this.stopAutoReportCountdown()
						return
					}
					this.autoReportSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
					if (this.autoReportSeconds > 0) {
						this._autoReportTimer = setTimeout(tick, 1000)
						return
					}
					this._autoReportTimer = null
					return this.confirmReadings()
				}
				this._autoReportTimer = setTimeout(tick, 1000)
			},
			stopAutoReportCountdown() {
				if (this._autoReportTimer) clearTimeout(this._autoReportTimer)
				this._autoReportTimer = null
				this._autoReportSequence = (this._autoReportSequence || 0) + 1
				this.autoReportSeconds = 0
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
					this.stopAutoReportCountdown()
					uni.previewImage({
						urls: [this.imagePath],
						current: this.imagePath
					})
				}
			},
			openEditor() {
				// 仅由页面上的两个核对按钮触发，识别回调不会打开弹窗。
				if (this._disposed || !this.hasReadings || this.choosing || this.recognizing ||
					this.checkingUsage || this.submitting || this.reported) return
				this.stopAutoReportCountdown()
				const sequence = ++this._editorOpenSequence
				this.form = {
					...(this.confirmedReadings || this.readings)
				}
				this.convertedPressure = null
				this.formError = ''
				this.$nextTick(() => {
					if (!this._disposed && sequence === this._editorOpenSequence) this.$refs.editor.open('center')
				})
			},
			closeEditor() {
				if (this.submitting) return
				this._editorOpenSequence++
				uni.hideKeyboard()
				this.$refs.editor.close()
				this.editorVisible = false
			},
			onEditorChange(event) {
				this.editorVisible = event.show
			},
			confirmSourceUnit(unit) {
				if (this.submitting || this.reported || this.form.unit || this.units.indexOf(unit) < 0) return
				// 用户确认照片原始单位时保留原数值，之后才能切换显示单位。
				this.readings.unit = unit
				this.form.unit = unit
				this.convertedPressure = null
				this.formError = ''
			},
			setUnit(unit) {
				if (this.submitting || this.form.unit === unit || this.units.indexOf(unit) < 0) return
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
				if (this._disposed || this.checkingUsage) return
				this.stopAutoReportCountdown()
				console.log('[BPReader] confirmReadings click', JSON.stringify({
					form: this.form,
					submitting: this.submitting,
					reported: this.reported
				}))
				if (this.submitting || this.reported) {
					console.log('[BPReader] confirmReadings blocked', this.submitting ? this.$t("正在上报，请勿重复提交") : this
						.$t("本次结果已经上报"))
					return
				}
				this.formError = ''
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
				this.confirmed = true
				this.confirmedReadings = result.values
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
				if (usageResult.limitReached) {
					this.showPurchasePrompt()
					return
				}
				uni.showToast({
					title: usageResult.syncFailed ? this.$t('上报成功，识别次数待同步，请联网后重试。') : this.$t("上报成功"),
					icon: usageResult.syncFailed ? 'none' : 'success'
				})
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
	.reader-page {
		min-height: 100vh;
		box-sizing: border-box;
		padding: 36rpx 32rpx 48rpx;
		background: #F5F8FC;
		color: #25364A;
	}

	.intro {
		padding: 4rpx 8rpx 32rpx;
	}

	.eyebrow {
		display: flex;
		align-items: center;
		color: #2B83DD;
		font-size: 24rpx;
		font-weight: 500;
	}

	.blue-dot {
		width: 10rpx;
		height: 10rpx;
		margin-right: 12rpx;
		border-radius: 50%;
		background: #3298F7;
	}

	.intro-title {
		margin-top: 18rpx;
		font-size: 44rpx;
		font-weight: 700;
		letter-spacing: 1rpx;
	}

	.intro-description {
		margin-top: 16rpx;
		color: #7C8B9D;
		font-size: 25rpx;
		line-height: 1.8;
	}

	.steps {
		display: flex;
		align-items: center;
		margin: 0 8rpx 30rpx;
	}

	.step {
		display: flex;
		align-items: center;
		color: #92A0B1;
		font-size: 22rpx;
		white-space: nowrap;
	}

	.step-number {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 34rpx;
		height: 34rpx;
		margin-right: 10rpx;
		border-radius: 50%;
		background: #E8EEF5;
		font-size: 20rpx;
	}

	.step.active {
		color: #287CD5;
		font-weight: 600;
	}

	.active .step-number {
		background: #3298F7;
		color: white;
	}

	.step-line {
		flex: 1;
		height: 2rpx;
		margin: 0 16rpx;
		background: #DCE5EF;
	}

	.photo-card,
	.result-card,
	.tips-card {
		padding: 28rpx;
		border: 1rpx solid #EDF1F6;
		border-radius: 28rpx;
		background: #FFF;
		box-shadow: 0 8rpx 32rpx rgba(39, 76, 116, .035);
	}

	.card-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}

	.section-title {
		font-size: 29rpx;
		font-weight: 600;
	}

	.subtle-label {
		font-size: 20rpx;
		color: #93A0B1;
	}

	.photo-placeholder,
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

	.scan-frame {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 280rpx;
		height: 270rpx;
	}

	.corner {
		position: absolute;
		width: 30rpx;
		height: 30rpx;
		border-color: #81B8F0;
		border-style: solid;
	}

	.top-left {
		top: 0;
		left: 0;
		border-width: 3rpx 0 0 3rpx;
		border-radius: 10rpx 0 0 0;
	}

	.top-right {
		top: 0;
		right: 0;
		border-width: 3rpx 3rpx 0 0;
		border-radius: 0 10rpx 0 0;
	}

	.bottom-left {
		bottom: 0;
		left: 0;
		border-width: 0 0 3rpx 3rpx;
		border-radius: 0 0 0 10rpx;
	}

	.bottom-right {
		bottom: 0;
		right: 0;
		border-width: 0 3rpx 3rpx 0;
		border-radius: 0 0 10rpx 0;
	}

	.monitor {
		box-sizing: content-box;
		flex-shrink: 0;
		width: 166rpx;
		padding: 20rpx;
		border: 3rpx solid #D6E3F2;
		border-radius: 26rpx;
		background: #FFF;
		box-shadow: 0 10rpx 20rpx #E5EDF8;
		transform: rotate(-5deg);
	}

	.monitor-screen {
		padding: 8rpx 16rpx;
		border-radius: 10rpx;
		background: #E8F0F3;
	}

	.monitor-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		color: #8195A0;
		font-size: 17rpx;
		white-space: nowrap;
	}

	.monitor-digits {
		color: #536E7D;
		font-family: monospace;
		font-size: 44rpx;
		line-height: 1.25;
		letter-spacing: 4rpx;
	}

	.monitor-digits.small {
		font-size: 32rpx;
	}

	.monitor-button {
		width: 28rpx;
		height: 28rpx;
		margin: 14rpx auto 0;
		border-radius: 50%;
		background: #78B5EF;
	}

	.placeholder-title {
		margin-top: 28rpx;
		font-size: 26rpx;
		font-weight: 500;
	}

	.placeholder-caption {
		margin-top: 10rpx;
		font-size: 22rpx;
		color: #93A0B1;
	}

	.selected-photo {
		width: 100%;
		height: 100%;
	}

	.source-actions {
		display: flex;
		margin-top: 28rpx;
	}

	.photo-requirements {
		margin-top: 18rpx;
		color: #8B98A9;
		font-size: 21rpx;
		line-height: 1.7;
		text-align: center;
	}

	button {
		margin: 0;
		padding: 0;
		font-size: 27rpx;
		font-weight: 500;
	}

	button::after {
		border: 0;
	}

	.action-button {
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: center;
		height: 90rpx;
		border-radius: 16rpx;
		line-height: normal;
	}

	.action-button text {
		margin-left: 12rpx;
	}

	.primary {
		background: #3298F7;
		color: #FFF;
	}

	.secondary {
		margin-left: 18rpx;
		background: #EDF5FF;
		color: #287CD5;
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
		margin-top: 28rpx;
	}

	.tip-number {
		margin: 2rpx 22rpx 0 0;
		color: #9DBCE0;
		font-size: 24rpx;
		font-weight: 600;
	}

	.tip-title,
	.tip-caption {
		display: block;
	}

	.tip-title {
		font-size: 25rpx;
	}

	.tip-caption {
		margin-top: 8rpx;
		color: #8B98A9;
		font-size: 23rpx;
		line-height: 1.7;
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
