<template>
	<view class="health-invitation" :class="{rtl: isRtl}">
		<view class="health-card">
			<text class="health-title">{{ text('invitationRequestTitle') }}</text>
			<text v-if="loading" class="health-note health-status">{{ text('loading') }}</text>
			<view v-if="invitation" class="health-details">
				<text class="health-name">{{ invitation.inviterName }}</text>
				<text class="health-note health-account">{{ invitation.inviterAccount }}</text>
				<text class="health-description">{{ text('invitationOwnerConsent') }}</text>
				<text v-if="invitation.status === 1" class="health-note health-status">{{ text('invitationGranted') }}</text>
				<text v-else-if="invitation.status === 2" class="health-note health-status">{{ text('invitationDeclined') }}</text>
				<text v-else-if="invitation.expired" class="health-note health-status">{{ text('invitationExpired') }}</text>
			</view>
		</view>
		<view v-if="error" class="health-error"><text>{{ text(error) }}</text><button v-if="!invitation" size="mini"
				:disabled="loading" @click="load">{{ text('retry') }}</button></view>
		<view v-if="canRespond" class="health-actions">
			<!-- 只有点击接收才会按邀请中的全部指标授权；加载页面不会提交。 -->
			<button :disabled="busy" class="health-accept"
				@click="respond(true)">{{ text(busy ? 'submitting' : 'invitationAccept') }}</button>
			<button :disabled="busy" class="health-reject" @click="respond(false)">{{ text('reject') }}</button>
		</view>
	</view>
</template>
<script>
	import {
		getHealthInvitation,
		respondHealthInvitation,
		invitationText
	} from '../../pages/api/healthInvitations.js'
	export default {
		props: {
			invitationId: {
				type: String,
				required: true
			}
		},
		data() {
			return {
				invitation: null,
				loading: false,
				busy: false,
				error: '',
				requestSequence: 0
			}
		},
		computed: {
			isRtl() {
				return String(this.$i18n.locale).toLowerCase().startsWith('ar')
			},
			canRespond() {
				return this.invitation && this.invitation.status === 0 && !this.invitation.expired && !this.loading
			}
		},
		mounted() {
			this.load()
		},
		beforeDestroy() {
			this.disposed = true;
			this.requestSequence++
		},
		methods: {
			text(key, params) {
				return invitationText(this.$i18n.locale, key, params)
			},
			async load() {
				const sequence = ++this.requestSequence
				this.loading = true;
				this.error = '';
				this.invitation = null
				try {
					const value = await getHealthInvitation(this.$url_APP_IP, this.invitationId)
					if (this.disposed || sequence !== this.requestSequence) return
					if (!value || !Array.isArray(value.metrics) || !value.metrics.length ||
						String(value.inviteeId) !== String(uni.getStorageSync('userid'))) throw new Error('invitationInvalid')
					this.invitation = value
				} catch (error) {
					if (!this.disposed && sequence === this.requestSequence) this.error = error.message
				} finally {
					if (sequence === this.requestSequence) this.loading = false
				}
			},
			async respond(accepted) {
				if (!this.canRespond || this.busy || accepted && !this.invitation.metrics.length) return
				this.busy = true;
				this.error = ''
				try {
					const value = await respondHealthInvitation(this.$url_APP_IP, this.invitationId, accepted,
						accepted ? [...this.invitation.metrics] : [])
					if (this.disposed) return
					this.invitation = value
					uni.$emit('health-invitations-changed')
					uni.showToast({
						title: this.text(accepted ? 'invitationGranted' : 'invitationDeclined'),
						icon: 'none'
					})
					this.back()
				} catch (error) {
					if (!this.disposed) this.error = error.message
				} finally {
					this.busy = false
				}
			},
			back() {
				uni.navigateBack()
			}
		}
	}
</script>
<style scoped>
	.health-invitation {
		padding: 28px 20px 36px;
		color: #1a2b4a;
		background: #fff;
		min-height: 100vh;
		box-sizing: border-box;
	}

	.health-invitation.rtl {
		direction: rtl;
	}

	.health-card {
		padding: 24px 16px 16px;
		border: 1.5px solid #299edb;
		border-radius: 21px;
		background: linear-gradient(115deg, #effaff, #dcefff);
		box-shadow: 0 3px 7px #c8dfef;
		text-align: center;
	}

	.health-details {
		margin-top: 18px;
	}

	.health-title,
	.health-name,
	.health-note,
	.health-description {
		display: block;
		text-align: center;
		overflow-wrap: anywhere;
	}

	.health-title {
		font-size: 18px;
		font-weight: 700;
		line-height: 1.5;
	}

	.health-name {
		font-size: 19px;
		font-weight: 600;
		line-height: 1.5;
		margin-bottom: 10px;
	}

	.health-note {
		color: #7a899b;
		font-size: 13px;
		line-height: 1.6;
	}

	.health-account {
		direction: ltr;
		unicode-bidi: isolate;
	}

	.health-description {
		padding: 16px 12px;
		border-radius: 13px;
		background: rgba(255, 255, 255, 0.65);
		color: #27433e;
		font-size: 15px;
		line-height: 1.7;
		margin-top: 8px;
	}

	.health-status {
		margin-top: 16px;
	}

	.health-error {
		color: #a85b43;
		margin: 18px 0;
		line-height: 1.7;
		text-align: center;
	}

	.health-actions {
		display: flex;
		flex-direction: column;
		gap: 12px;
		margin-top: 28px;
	}

	.health-actions button {
		width: 100%;
		margin: 0;
		padding: 11px 16px;
		border-radius: 12px;
		font-size: 16px;
		line-height: 1.5;
		text-align: center;
	}

	.health-actions button::after {
		border: none;
	}

	.health-actions button.health-accept {
		background: #3298F7;
		color: #fff;
	}

	.health-actions button.health-reject {
		background: #E9434B;
		color: #fff;
	}

	.health-actions button[disabled] {
		opacity: 0.6;
	}
</style>
