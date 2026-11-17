<template>
	<view class="bp-measurement-page">
		<view class="measurement-option" @click="openBPReader">
			<view class="measurement-option-icon">
				<uni-icons type="camera-filled" size="34" color="#FFFFFF"></uni-icons>
			</view>
			<view class="measurement-option-text">
				<text class="measurement-option-title">{{ $t('拍照扫描') }}</text>
				<text class="measurement-option-caption">{{ $t('使用手机摄像头扫描传统血压计屏幕，自动识别血压和心率。') }}</text>
			</view>
			<uni-icons class="measurement-option-arrow" type="right" size="22" color="#999999"></uni-icons>
		</view>
		<text v-if="bpReaderExpiryMessage" class="bp-reader-expiry">{{ bpReaderExpiryMessage }}</text>
		<view class="measurement-option" @click="openManualInput">
			<view class="measurement-option-icon">
				<uni-icons type="compose" size="34" color="#FFFFFF"></uni-icons>
			</view>
			<view class="measurement-option-text">
				<text class="measurement-option-title">{{ $t('手动输入') }}</text>
				<text class="measurement-option-caption">{{ $t('手动输入您的血压和心率数据。') }}</text>
			</view>
			<uni-icons class="measurement-option-arrow" type="right" size="22" color="#999999"></uni-icons>
		</view>
		<image class="bp-monitor-compatibility" :src="bpMonitorCompatibilityImage" mode="widthFix" />
		<ManualBloodPressurePopup ref="manualInput" @submitted="onManualReported" />
	</view>
</template>

<script>
	import {
		getBPReaderExpiryState,
		createBPReaderExpiry
	} from '@/pages/api/bpReaderExpiry.js'
	import ManualBloodPressurePopup from './ManualBloodPressurePopup.vue'
	import { createBPReaderDevice } from '@/pages/api/bpReaderDevice.js'

	export default {
		components: {
			ManualBloodPressurePopup
		},
		data() {
			return {
				bpReaderExpiryStatus: ''
			};
		},
		computed: {
			bpMonitorCompatibilityImage() {
				const locale = (this.$i18n && this.$i18n.locale) || uni.getLocale() || '';
				return locale.toLowerCase().indexOf('zh') === 0 ?
					'/static/image/bp-monitor-compatibility-zh-hd.png' :
					'/static/image/bp-monitor-compatibility-en-hd.png';
			},
			bpReaderExpiryMessage() {
				if (this.bpReaderExpiryStatus === 'expired') return this.$t('已到期，该功能无法使用，请及时续费');
				if (this.bpReaderExpiryStatus === 'expiring') return this.$t('即将到期，请及时续费');
				return '';
			}
		},
		onLoad() {
			this._bpMeasurementDestroyed = false;
			this.initializeBPReaderDevice();
			uni.setNavigationBarTitle({
				title: this.$t('测量血压')
			});
		},
		onShow() {
			this.refreshBPReaderExpiry();
		},
		onUnload() {
			this._bpMeasurementDestroyed = true;
		},
		methods: {
			initializeBPReaderDevice() {
				try {
					this._readerDevice = createBPReaderDevice({
						baseUrl: this.$url_APP_IP,
						registerUrl: this.$url_jakoblife_fat_scale,
						bindUrl: this.$url_bind_device,
						queryDevicesUrl: this.$url_queryDevices,
						post: (...args) => this.$post(...args),
						storage: uni
					});
					// 进入页面先恢复账号已有的第三方设备，确认没有时才生成并绑定。
					this._bpDeviceReady = this._readerDevice.ensureBound().catch(error => {
						this.showDeviceInitializationError(error);
					});
				} catch (error) {
					this.showDeviceInitializationError(error);
				}
			},
			showDeviceInitializationError(error) {
				console.warn('[BPReader] device initialization failed', error);
				if (this._bpMeasurementDestroyed) return;
				uni.showToast({ title: this.$t('第三方设备初始化失败，请检查网络后重试。'), icon: 'none' });
			},
			openManualInput() {
				this.$refs.manualInput.open();
			},
			onManualReported(data) {
				this.getOpenerEventChannel().emit('manualBPReported', data);
			},
			async openBPReader() {
				if (this._bpReaderOpening) return;
				this._bpReaderOpening = true;
				this._bpReaderExpiryRequestId = (this._bpReaderExpiryRequestId || 0) + 1;
				this.bpReaderExpiryStatus = '';
				const userid = uni.getStorageSync('userid');
				const token = uni.getStorageSync('token');
				const baseUrl = this.$url_APP_IP;
				const isCurrent = () => !this._bpMeasurementDestroyed && userid === uni.getStorageSync('userid') &&
					token === uni.getStorageSync('token') && baseUrl === this.$url_APP_IP;
				let failureMessage = '无法检查首次扫描时间，请检查网络后重试。';
				try {
					if (!userid || !token) throw new Error('Missing BP reader account');
					const firstDate = await this.loadBPReaderFirstDate(userid, token, baseUrl);
					if (!isCurrent()) return;
					if (firstDate) {
						const state = getBPReaderExpiryState(firstDate);
						this.bpReaderExpiryStatus = state.status;
						if (state.status !== 'active') {
							const confirmed = await this.showBPReaderExpiryPrompt(state.status);
							if (!confirmed || !isCurrent() || state.status === 'expired') return;
							// 提醒弹窗停留到到期当天再点确定，也不再进入识别页面。
							if (getBPReaderExpiryState(firstDate).status === 'expired') {
								await this.showBPReaderExpiryPrompt('expired');
								return;
							}
						}
					}
					failureMessage = '打开失败';
					await new Promise((resolve, reject) => {
						// 由识别页拉起相机；相机关闭时直接显示结果页，不再经过本页。
						uni.navigateTo({
							url: '/pages/tabBar/main/BPReader?capture=camera' +
								(firstDate ? '&firstScanDate=' + encodeURIComponent(firstDate) : ''),
							animationType: 'none',
							animationDuration: 0,
							events: {
								bpReaderReported: data => {
									if (isCurrent()) this.onManualReported(data);
								}
							},
							success: resolve,
							fail: reject
						});
					});
				} catch (error) {
					console.warn('[BPReader] camera entry failed', error);
					if (isCurrent()) uni.showToast({
						title: this.$t(failureMessage),
						icon: 'none'
					});
				} finally {
					this._bpReaderOpening = false;
				}
			},
			async refreshBPReaderExpiry() {
				const requestId = (this._bpReaderExpiryRequestId || 0) + 1;
				this._bpReaderExpiryRequestId = requestId;
				this.bpReaderExpiryStatus = '';
				const userid = uni.getStorageSync('userid');
				const token = uni.getStorageSync('token');
				const baseUrl = this.$url_APP_IP;
				if (!userid || !token) return;
				try {
					const firstDate = await this.loadBPReaderFirstDate(userid, token, baseUrl);
					if (this._bpMeasurementDestroyed || requestId !== this._bpReaderExpiryRequestId ||
						userid !== uni.getStorageSync('userid') || token !== uni.getStorageSync('token') ||
						baseUrl !== this.$url_APP_IP) return;
					this.bpReaderExpiryStatus = firstDate ? getBPReaderExpiryState(firstDate).status : '';
				} catch (error) {
					// 页面提示仅展示已确认的状态，点击时仍按原流程校验并提示。
					console.warn('[BPReader] expiry display check failed', error);
				}
			},
			async loadBPReaderFirstDate(userid, token, baseUrl) {
				if (userid !== uni.getStorageSync('userid') || token !== uni.getStorageSync('token')) {
					throw new Error('BP reader account changed');
				}
				return createBPReaderExpiry({
					baseUrl,
					get: (...args) => this.$get(...args),
					post: (...args) => this.$post(...args),
					storage: uni
				}).loadFirstScanDate();
			},
			showBPReaderExpiryPrompt(status) {
				this.bpReaderExpiryStatus = status;
				return new Promise(resolve => {
					uni.showModal({
						title: this.$t('温馨提示'),
						content: status === 'expired' ? this.$t('已到期，该功能无法使用，请及时续费') : this.$t(
							'即将到期，请及时续费'),
						showCancel: false,
						confirmText: this.$t('确定'),
						success: result => resolve(result.confirm === true),
						fail: () => resolve(false)
					});
				});
			},

		}
	}
</script>

<style>
	page {
		background: #F5FAFD;
	}
</style>

<style scoped>
	.bp-measurement-page {
		min-height: 100vh;
		padding: 20px;
		box-sizing: border-box;
		background: #F5FAFD;
	}

	.measurement-option {
		display: flex;
		align-items: center;
		min-height: 216rpx;
		margin-bottom: 28rpx;
		padding: 32rpx;
		box-sizing: border-box;
		background: #FFFFFF;
		border: 1rpx solid #EDF0F3;
		border-radius: 28rpx;
		box-shadow: 0 4rpx 10rpx rgba(0, 0, 0, 0.12);
	}

	.bp-monitor-compatibility {
		display: block;
		width: 100%;
		margin-top: 8rpx;
		border-radius: 28rpx;
	}

	.measurement-option-icon {
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		width: 128rpx;
		height: 128rpx;
		border-radius: 50%;
		background: #2298F7;
	}

	.bp-reader-expiry {
		display: block;
		margin: -8rpx 8rpx 28rpx;
		text-align: center;
		font-size: 28rpx;
		line-height: 42rpx;
		color: #E53935;
	}

	.measurement-option-text {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
		margin: 0 28rpx 0 32rpx;
	}

	.measurement-option-title {
		font-size: 38rpx;
		font-weight: 600;
		line-height: 52rpx;
		color: #161616;
	}

	.measurement-option-caption {
		margin-top: 4rpx;
		font-size: 28rpx;
		line-height: 42rpx;
		color: #888888;
	}

	.measurement-option-arrow {
		flex-shrink: 0;
	}
</style>
