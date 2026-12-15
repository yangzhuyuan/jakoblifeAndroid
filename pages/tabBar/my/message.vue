<template>
	<view class="message-page" :class="{ rtl: isRtl }">
		<view class="message-header">
			<view class="title-container">
				<uni-icons @click="back()" type="left" size="28" color="black"></uni-icons>
				<text class="message-title">{{ $t('消息') }}</text>
				<view class="message-header-action">
					<button class="clear-messages" :disabled="!visibleMessages.length" @click="clearMessages()">
						{{ inviteText(activeMessageType === 'requested' ? 'invitationClearRequested' : 'invitationClearLegacy') }}
					</button>
				</view>
			</view>
		</view>
		<view v-if="healthInvitationMessagesEnabled" class="message-tabs">
			<button class="message-tab" :class="{ active: activeMessageType === 'shared' }"
				:aria-pressed="activeMessageType === 'shared'" @click="selectMessageType('shared')">
				<text class="message-tab-label">{{ inviteText('invitationSharedTab') }}</text>
				<text class="message-tab-count">{{ sharedMessages.length }}</text>
			</button>
			<button class="message-tab" :class="{ active: activeMessageType === 'requested' }"
				:aria-pressed="activeMessageType === 'requested'" @click="selectMessageType('requested')">
				<text class="message-tab-label">{{ inviteText('invitationRequestedTab') }}</text>
				<text class="message-tab-count">{{ requestedMessages.length }}</text>
			</button>
		</view>
		<view v-if="loadError" class="invitation-load-error" @click="pending">
			{{ inviteText('invitationLoadPartial') }} {{ inviteText('retry') }}
		</view>
		<view v-if="visibleMessages.length" class="message-list">
			<view v-for="item in visibleMessages" :key="(item.invitationKind || 'share') + item.id" class="message-card"
				@click="listclick(item)">
				<view class="message-card-header">
					<text class="message-card-title">{{ inviteText('invitationSentAt') }}</text>
					<text class="message-time">{{ formatMessageTime(item) }}</text>
				</view>
				<view class="message-divider"></view>
				<view class="message-card-body">
					<image :src="item.shareAvatar || '/static/icons/40x40.png'" class="message-avatar"></image>
					<view class="message-member">
						<text class="message-member-name">{{ item.shareName || item.sharePhone }}</text>
						<text class="message-summary">
							{{ inviteText('invitationRequestSummary') }}
						</text>
					</view>
					<uni-icons :type="isRtl ? 'back' : 'forward'" size="20"></uni-icons>
				</view>
			</view>
		</view>
		<view v-else class="empty-message">
			<text>{{ inviteText(activeMessageType === 'shared' ? 'invitationSharedEmpty' : 'invitationRequestedEmpty') }}</text>
		</view>
	</view>
</template>

<script>
	import {
		HEALTH_INVITATION_MESSAGES_ENABLED,
		listHealthInvitations,
		clearHealthInvitationMessages,
		formatInvitationTime,
		invitationText
	} from '../../api/healthInvitations.js';
	import {
		mapMutations
	} from 'vuex';
	export default {
		data() {
			return {
				lisdata_show: false,
				list: [],
				loadError: false,
				requestSequence: 0,
				healthInvitationMessagesEnabled: HEALTH_INVITATION_MESSAGES_ENABLED,
				activeMessageType: 'shared',
			}
		},
		computed: {
			isRtl() {
				return String(this.$i18n.locale).toLowerCase().startsWith('ar')
			},
			sharedMessages() {
				return this.list.filter(item => item.invitationKind !== 'health-access')
			},
			requestedMessages() {
				return this.list.filter(item => item.invitationKind === 'health-access')
			},
			visibleMessages() {
				return this.activeMessageType === 'requested' ? this.requestedMessages : this.sharedMessages
			}
		},
		onShow() {
			const context = [uni.getStorageSync('token'), uni.getStorageSync('userid'), this.$url_APP_IP].join('|')
			if (this.pendingContext !== context) {
				this.list = [];
				this.lisdata_show = false;
				this.loadError = false
				this.activeMessageType = 'shared'
				this.setpendinglenth(0)
				this.pendingContext = context
			}
			clearInterval(this.inviteTimer)
			this.pageVisible = true
			this.pending()
			this.inviteTimer = setInterval(() => this.pending(), 8000)
		},
		onHide() {
			this.stopPending()
		},
		onUnload() {
			this.stopPending()
		},
		methods: {
			...mapMutations(['setpendinglenth']),

			back() {
				uni.navigateBack()
			},
			inviteText(key) {
				return invitationText(this.$i18n.locale, key)
			},
			selectMessageType(type) {
				if (type === 'shared' || (this.healthInvitationMessagesEnabled && type === 'requested')) this.activeMessageType = type
			},
			formatMessageTime(item) {
				return formatInvitationTime(item.invitationKind === 'health-access' && item.createdAt != null ? item
					.createdAt : item.shareTime)
			},
			stopPending() {
				this.pageVisible = false
				this.requestSequence++
				clearInterval(this.inviteTimer)
				this.inviteTimer = null
				this.pendingInFlight = false
			},
			listclick(item) {
				if (item.invitationKind === 'health-access') {
					if (!this.healthInvitationMessagesEnabled) return
					uni.navigateTo({
						url: '../my/Invite?HEALTH_INVITATION_ID=' + encodeURIComponent(item.id)
					})
					return
				}
				const query = {
					NAME: item.shareName,
					AVATAR: item.shareAvatar,
					sharePhone: item.sharePhone,
					ID: item.id
				}
				uni.navigateTo({
					url: '../my/Invite?' + Object.keys(query).map(key => key + '=' + encodeURIComponent(query[
						key] == null ? '' : query[key])).join('&')
				})
			},
			// 合并原共享消息与新授权邀请，读取消息不会授予共享权限。
			async pending() {
				if (!this.pageVisible || this.pendingInFlight) return
				const sequence = ++this.requestSequence
				const token = uni.getStorageSync('token'),
					user = uni.getStorageSync('userid'),
					origin = this.$url_APP_IP
				this.pendingInFlight = true
				try {
					const results = await Promise.all([
						this.$post(origin + this.$url_pending, {
							receiverId: user
						}, {
							Authorization: 'Bearer ' + token,
							'content-type': 'application/x-www-form-urlencoded;'
						}).then(value => {
							// console.log('pending', value)
							if (value.code !== 200 || !Array.isArray(value.data)) throw new Error('load')
							return value.data
						}).catch(() => null),
						this.healthInvitationMessagesEnabled ? listHealthInvitations(origin).catch(() => null) : []
					])
					if (!this.pageVisible || sequence !== this.requestSequence || token !== uni.getStorageSync(
							'token') || user !== uni.getStorageSync('userid') || origin !== this.$url_APP_IP) return
					this.loadError = results.some(value => value === null)
					const legacy = results[0] || this.list.filter(item => item.invitationKind !== 'health-access')
					const invites = results[1] || this.list.filter(item => item.invitationKind === 'health-access')
					this.list = [...invites, ...legacy]
					this.lisdata_show = this.list.length > 0
					this.setpendinglenth(this.list.length)
				} finally {
					if (sequence === this.requestSequence) this.pendingInFlight = false
				}
			},
			// 两类消息分别清除；新邀请仅在当前手机当天隐藏，次日刷新恢复，授权状态保持不变。
			clearMessages() {
				if (!this.visibleMessages.length) return
				if (this.activeMessageType === 'shared') return this.batch_del()
				try {
					const context = [uni.getStorageSync('token'), uni.getStorageSync('userid'), this.$url_APP_IP].join('|')
					if (this.pendingContext && this.pendingContext !== context) throw new Error('staleRequest')
					const removed = new Set(clearHealthInvitationMessages(this.$url_APP_IP, this.requestedMessages))
					// 丢弃清除前已开始的轮询结果，防止旧消息重新出现在列表。
					this.requestSequence++
					this.pendingInFlight = false
					this.list = this.list.filter(item => item.invitationKind !== 'health-access' || !removed.has(String(
						item.id)))
					this.lisdata_show = this.list.length > 0
					this.setpendinglenth(this.list.length)
					uni.showToast({
						title: this.inviteText('invitationClearedLocal'),
						icon: 'none'
					})
				} catch (error) {
					const key = ['sessionExpired', 'staleRequest', 'invitationEnvironmentMismatch'].includes(error
						.message) ? error.message : 'invitationClearFailed'
					uni.showToast({
						title: this.inviteText(key),
						icon: 'none'
					})
				}
			},
			//批量删除待处理请求
			batch_del() {
				if (this.activeMessageType !== 'shared') return
				this.$post(this.$url_APP_IP + "/prod-api/share/data/batch_del", {
					receiverId: uni.getStorageSync("userid")
				}, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/x-www-form-urlencoded;' //自定义请求头信息
				}).then((pending) => {
					if (pending.code === 200) {
						this.pending()
						if (this.list.some(item => item.invitationKind === 'health-access')) uni.showToast({
							title: this.inviteText('invitationClearLegacyNote'),
							icon: 'none'
						})
					}
				})
			}
		}
	}
</script>

<style scoped>
	.message-page {
		min-height: 100vh;
		box-sizing: border-box;
		padding: calc(var(--status-bar-height, 20px) + 76px) 16px 40px;
		background: #EFEFF4;
		color: #202725;
	}

	.message-page.rtl {
		direction: rtl;
		text-align: right;
	}

	.message-header {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 10;
		padding-top: var(--status-bar-height, 20px);
		background: #EFEFF4;
	}

	.title-container {
		height: 64px;
		padding: 0 16px;
		display: flex;
		align-items: center;
		gap: 10px;
	}

	.message-title {
		flex: 1;
		min-width: 0;
		font-size: 19px;
		font-weight: 600;
		text-align: center;
	}

	.message-header-action {
		max-width: 43%;
	}

	.clear-messages {
		padding: 6px 0;
		margin: 0;
		font-size: 13px;
		line-height: 1.5;
		color: #cf3434;
		background: transparent;
	}

	.clear-messages[disabled] {
		opacity: 0.45;
	}

	.message-tabs {
		display: flex;
		gap: 8px;
		margin-bottom: 18px;
	}

	.message-tab {
		flex: 1;
		min-width: 0;
		min-height: 58px;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		margin: 0;
		padding: 10px 8px;
		border: 1px solid #dbe3e0;
		border-radius: 10px;
		background: #fff;
		color: #64736e;
		font-size: 13px;
		line-height: 1.5;
	}

	.message-tab.active {
		border-color: #3298F7;
		background: #eaf4ff;
		color: #3298F7;
		font-weight: 600;
	}

	.message-tab::after,
	.clear-messages::after {
		border: none;
	}

	.message-tab-label {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.message-tab-count {
		flex-shrink: 0;
		min-width: 18px;
		padding: 0 4px;
		border-radius: 10px;
		background: #f0f3f2;
		font-size: 11px;
		line-height: 20px;
	}

	.message-tab.active .message-tab-count {
		background: #d2eaff;
	}

	.invitation-load-error {
		margin-bottom: 16px;
		padding: 12px;
		background: #fff4eb;
		border-radius: 8px;
		color: #a85b43;
		font-size: 13px;
		line-height: 1.6;
	}

	.message-card {
		padding: 16px;
		margin-bottom: 14px;
		border-radius: 14px;
		background: #fff;
	}

	.message-card-header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
	}

	.message-card-title {
		flex-shrink: 0;
		white-space: nowrap;
		font-size: 15px;
		font-weight: 600;
	}

	.message-time {
		white-space: nowrap;
		direction: ltr;
		unicode-bidi: isolate;
		font-size: 12px;
		line-height: 20px;
		color: #75827d;
	}

	.message-divider {
		height: 1px;
		margin: 12px 0;
		background: #edf0ee;
	}

	.message-card-body {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.message-avatar {
		flex-shrink: 0;
		width: 44px;
		height: 44px;
		border-radius: 50%;
	}

	.message-member {
		flex: 1;
		min-width: 0;
	}

	.message-member-name {
		display: block;
		font-size: 16px;
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.message-summary {
		display: block;
		margin-top: 5px;
		font-size: 13px;
		line-height: 1.6;
		color: #7d8883;
		overflow-wrap: anywhere;
	}

	.empty-message {
		padding: 64px 16px;
		text-align: center;
		font-size: 14px;
		line-height: 1.7;
		color: #7d8883;
	}
</style>
