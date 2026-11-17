<template>
	<view class="live-scanner">
		<view class="live-title">{{ $t('实时扫描（无需拍照）') }}</view>
		<view class="live-hint">{{ $t('测量完成后对准血压计屏幕，识别后请核对读数和单位。') }}</view>
		<view class="live-status" :class="{ 'live-status-error': errorMessage }">
			{{ errorMessage || (opening ? $t('正在扫描，请保持血压计屏幕清晰稳定。') : returning ? $t('正在返回核对结果…') : $t('扫描已暂停')) }}
		</view>
		<view class="live-actions">
			<button :disabled="opening || returning || !active" @click="start">{{ $t('继续扫描') }}</button>
			<button @click="close">{{ $t('关闭') }}</button>
		</view>
	</view>
</template>

<script>
	import { createBPReader, currentScanLocale } from './bp-reader.js'
	import { createLiveController } from './bp-live-controller.js'

	export default {
		data() {
			return { active: false, opening: false, returning: false, errorMessage: '' }
		},
		onLoad() {
			this._disposed = false
			this._candidate = null
			this._cancelled = false
			this._opener = this.getOpenerEventChannel()
			this._account = {
				userId: uni.getStorageSync('userid'),
				token: uni.getStorageSync('token'),
				baseUrl: this.$url_APP_IP
			}
			this._live = createLiveController(createBPReader(), state => this.handleLiveState(state))
			uni.setNavigationBarTitle({ title: this.$t('实时扫描（无需拍照）') })
		},
		onReady() {
			this.start()
		},
		onShow() {
			this.active = true
			if (!this.isAccountCurrent()) {
				this._candidate = null
				this.close()
				return
			}
			if (this._candidate || this._cancelled) this.close()
		},
		onHide() {
			// 打开原生扫描 Activity 也会隐藏本页，此处不能取消原生扫描。
			this.active = false
		},
		onUnload() {
			this.dispose()
		},
		beforeDestroy() {
			this.dispose()
		},
		methods: {
			isAccountCurrent() {
				const account = this._account
				return !!account && account.token === uni.getStorageSync('token') &&
					account.userId === uni.getStorageSync('userid') && account.baseUrl === this.$url_APP_IP
			},
			start() {
				if (this._disposed || !this.active || this.opening || this.returning || this._cancelled || !this._live) return
				if (!this.isAccountCurrent()) { this.close(); return }
				this._candidate = null
				this.errorMessage = ''
				this._scanStartedAt = Date.now()
				// 与 1.1.2 示例一致：实时扫描不预填默认单位，未知单位交由用户确认。
				this._live.start(null, currentScanLocale(this.$i18n))
			},
			handleLiveState(state) {
				if (this._disposed) return
				this.opening = state.type === 'opening'
				this._opener.emit('bpLiveBusy', this.opening)
				if (!this.isAccountCurrent()) {
					this._candidate = null
					this.close()
					return
				}
				if (state.type === 'opening') return
				if (state.type === 'recognized') {
					// 原生实时识别不产生照片；沿用原页面的人工核对、绑定和上报流程。
					this._candidate = { result: state.result, imagePath: '' }
					if (!this._firstScanRecorded) {
						this._firstScanRecorded = true
						this._opener.emit('bpLiveStarted', this._scanStartedAt)
					}
					// 回调可能先于原生 Activity 返回触发，等本页可见后再返回上一页。
					if (this.active) this.close()
					return
				}
				if (state.type === 'cancelled') {
					this._candidate = null
					this._cancelled = true
					// 取消后直接返回 BPReader；若原生界面还未退出，交由 onShow 返回。
					if (this.active) this.close()
					return
				}
				console.warn('[BPReader live] native scan failed', state.result || state.message)
				this.errorMessage = this.$t(state.result && state.result.errorCode === 'E_BUSY' ?
					'正在处理另一张照片，请稍后重试。' : '无法开启实时取景，请检查相机权限或使用拍照识别。')
			},
			close() {
				if (this._disposed || this.returning) return
				this.returning = true
				if (this._live) this._live.cancel()
				this.opening = false
				this._opener.emit('bpLiveBusy', false)
				uni.navigateBack({
					delta: 1,
					fail: () => {
						if (this._disposed) return
						this.returning = false
						this.errorMessage = this.$t('返回失败，请重试。')
					}
				})
			},
			dispose() {
				if (this._disposed) return
				this._disposed = true
				this.active = false
				if (this._live) this._live.dispose()
				this.opening = false
				this._opener.emit('bpLiveBusy', false)
				// 仅在页面关闭时交回有效账号的结果，避免在扫描页后面弹出核对窗口。
				if (this._candidate && this.isAccountCurrent()) this._opener.emit('bpLiveCandidate', this._candidate)
				this._candidate = null
				this._opener.emit('bpLiveClosed')
			}
		}
	}
</script>

<style scoped>
	.live-scanner { min-height: 100vh; box-sizing: border-box; padding: 48rpx 32rpx; background: #f4f7fc; color: #25364a; }
	.live-title { font-size: 36rpx; font-weight: 700; }
	.live-hint { margin-top: 24rpx; font-size: 28rpx; line-height: 1.6; }
	.live-status { margin-top: 32rpx; padding: 28rpx; border-radius: 16rpx; background: #ffffff; font-size: 28rpx; line-height: 1.6; }
	.live-status-error { color: #ad452d; }
	.live-actions { display: flex; margin-top: 32rpx; }
	.live-actions button { flex: 1; margin: 0; font-size: 28rpx; }
	.live-actions button + button { margin-left: 20rpx; }
</style>
