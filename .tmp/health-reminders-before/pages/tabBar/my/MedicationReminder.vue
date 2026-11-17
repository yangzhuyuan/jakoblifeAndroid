<template>
	<view class="medication-page">
		<view class="intro-card">
			<view class="intro-icon"><uni-icons type="notification-filled" size="28" color="#3298F7" /></view>
			<view class="intro-copy">
				<text class="intro-title">{{ $t('吃药提醒') }}</text>
				<text class="intro-description">{{ $t('吃药提醒设置说明') }}</text>
			</view>
		</view>
		<view v-if="loading" class="state-card">{{ $t('加载中') }}</view>
		<view v-else-if="loadError" class="state-card">
			<text>{{ $t('吃药提醒读取失败') }}</text>
			<button class="retry-button" @click="loadReminders">{{ $t('吃药提醒重试') }}</button>
		</view>
		<view v-else-if="loaded">
			<view v-if="notificationHint" class="notification-status">
				<text>{{ $t(notificationHint) }}</text>
				<button v-if="notificationState.available && !notificationState.notifications"
					@click="openNotificationSettings('notifications')">{{ $t('吃药提醒开启通知') }}</button>
				<button v-else-if="notificationState.available && !notificationState.exact"
					@click="openNotificationSettings('exact')">{{ $t('吃药提醒开启准时提醒') }}</button>
				<button v-else-if="notificationState.blockedSound"
					@click="openNotificationSettings('sound', notificationState.blockedSound)">{{ $t('吃药提醒开启通知') }}</button>
				<button v-else-if="notificationState.soundDisabled"
					@click="openNotificationSettings('sound')">{{ $t('吃药提醒系统声音设置') }}</button>
			</view>
			<view v-if="!reminders.length" class="state-card">
				<uni-icons type="calendar" size="40" color="#9AB8D2" />
				<text class="empty-title">{{ $t('暂无吃药提醒') }}</text>
				<text class="empty-description">{{ $t('吃药提醒空状态说明') }}</text>
			</view>
			<view v-for="(item, index) in reminders" :key="item.id" class="reminder-card">
				<view class="card-heading">
					<text class="card-title">{{ $t('吃药提醒') }} {{ index + 1 }}</text>
					<view class="enable-control">
						<text>{{ $t(item.enabled ? '吃药提醒已开启' : '吃药提醒已关闭') }}</text>
						<switch :checked="item.enabled" :disabled="saving" color="#3298F7"
							@change="setEnabled(index, $event)" />
					</view>
				</view>
				<view class="field">
					<text class="field-label">{{ $t('吃药提醒药品名称') }}</text>
					<input v-model="item.name" :disabled="saving" maxlength="60" :placeholder="$t('吃药提醒药名占位')" />
				</view>
				<view class="field">
					<text class="field-label">{{ $t('吃药提醒用量') }}</text>
					<input v-model="item.dose" :disabled="saving" maxlength="80" :placeholder="$t('吃药提醒用量占位')" />
				</view>
				<view class="field">
					<text class="field-label">{{ $t('吃药提醒时间') }}</text>
					<view class="time-list">
						<view v-for="(time, timeIndex) in item.times" :key="timeIndex" class="time-chip">
							<picker mode="multiSelector" :range="timeRanges" :value="timePickerValue(time)" :disabled="saving"
								@change="setTime(index, timeIndex, $event)">
								<view class="time-value">{{ time }}</view>
							</picker>
							<button v-if="item.times.length > 1" class="remove-time" :disabled="saving"
								@click="removeTime(index, timeIndex)">×</button>
						</view>
						<button v-if="item.times.length < maxTimes" class="add-time" :disabled="saving"
							@click="addTime(index)">+ {{ $t('吃药提醒添加时间') }}</button>
					</view>
				</view>
				<view class="field">
					<view class="repeat-heading">
						<text class="field-label">{{ $t('重复') }}</text>
						<button class="everyday-button" :disabled="saving"
							@click="setEveryday(index)">{{ $t('吃药提醒每天') }}</button>
					</view>
					<view class="weekday-list">
						<button v-for="day in weekdays" :key="day.value" class="weekday-button"
							:class="{ selected: item.weekdays.includes(day.value) }" :disabled="saving"
							@click="toggleDay(index, day.value)">{{ $t(day.label) }}</button>
					</view>
				</view>
				<view class="field">
					<text class="field-label">{{ $t('吃药提醒提示音') }}</text>
					<view class="sound-row">
						<picker class="sound-picker" :range="soundLabels" :value="soundIndex(item.sound)"
							:disabled="saving" @change="setSound(index, $event)">
							<view>{{ soundLabels[soundIndex(item.sound)] }} ›</view>
						</picker>
						<button v-if="item.sound !== 'silent'" class="sound-action"
							@click="previewSound(item.sound)">{{ $t('吃药提醒试听') }}</button>
					</view>
					<button class="sound-settings"
						@click="openNotificationSettings('sound', item.sound)">{{ $t('吃药提醒系统声音设置') }}</button>
				</view>
				<view class="field">
					<text class="field-label">{{ $t('吃药提醒备注') }}</text>
					<textarea v-model="item.note" :disabled="saving" maxlength="200" auto-height
						:placeholder="$t('吃药提醒备注占位')" />
				</view>
				<button class="delete-button" :disabled="saving"
					@click="removeReminder(index)">{{ $t('吃药提醒删除') }}</button>
			</view>
			<button class="add-button" :disabled="saving || reminders.length >= maxReminders" @click="addReminder">+
				{{ $t('添加吃药提醒') }}</button>
			<text v-if="reminders.length >= maxReminders" class="save-hint">{{ $t('吃药提醒数量上限') }}</text>
			<text class="save-hint">{{ $t('吃药提醒保存说明') }}</text>
			<button class="save-button" :disabled="saving" :loading="saving"
				@click="saveReminders">{{ $t(saving ? '吃药提醒保存中' : '保存') }}</button>
		</view>
	</view>
</template>

<script>
	import {
		createMedicationReminderStore,
		MAX_MEDICATION_REMINDERS,
		MAX_MEDICATION_TIMES
	} from '@/pages/api/medicationReminder.js'
	import {
		applyMedicationNotifications,
		medicationNotificationAccount,
		medicationNotificationStatus,
		openMedicationNotificationSettings,
		previewMedicationSound
	} from '@/pages/api/medicationNotifications.js'

	export default {
		data() {
			return {
				reminders: [],
				loading: false,
				saving: false,
				loaded: false,
				loadError: false,
				notificationState: {
					available: false
				},
				notificationSyncFailed: false,
				soundValues: ['system', 'alarm', 'silent'],
					timeRanges: [
						Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0')),
						Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'))
					],
				maxReminders: MAX_MEDICATION_REMINDERS,
				maxTimes: MAX_MEDICATION_TIMES,
				weekdays: [{
						value: 1,
						label: '周一'
					}, {
						value: 2,
						label: '周二'
					}, {
						value: 3,
						label: '周三'
					},
					{
						value: 4,
						label: '周四'
					}, {
						value: 5,
						label: '周五'
					}, {
						value: 6,
						label: '周六'
					}, {
						value: 7,
						label: '周日'
					}
				]
			}
		},
		computed: {
			soundLabels() {
				return ['吃药提醒系统提示音', '吃药提醒闹钟提示音', '吃药提醒静音'].map(key => this.$t(key))
			},
			notificationHint() {
				if (!this.reminders.some(item => item.enabled)) return ''
				if (!this.notificationState.available) return '吃药提醒通知不可用'
				if (!this.notificationState.notifications) return '吃药提醒通知权限提示'
				if (!this.notificationState.exact) return '吃药提醒闹钟权限提示'
				if (this.notificationState.blockedSound) return '吃药提醒通道关闭提示'
				if (this.notificationState.limitExceeded) return '吃药提醒iOS数量提示'
				if (this.notificationState.soundDisabled) return '吃药提醒iOS声音提示'
				if (this.notificationSyncFailed || this.notificationState.schedulingFailed) return '吃药提醒通知安排失败'
				return ''
			}
		},
		onLoad() {
			uni.setNavigationBarTitle({
				title: this.$t('吃药提醒')
			})
			this._disposed = false
			this.loadReminders()
		},
		onUnload() {
			this._disposed = true
		},
		onShow() {
			this.updateNotificationStatus()
			// 从系统权限设置返回后，重新安排已经保存的记录，不使用未保存草稿。
			if (this._savedReminders && this.isCurrent()) this.scheduleNotifications(this._savedReminders, this
				._savedNotificationAccount)
		},
		methods: {
			soundIndex(sound) {
				return Math.max(0, this.soundValues.indexOf(sound || 'system'))
			},
			setSound(index, event) {
				if (!this.saving) this.$set(this.reminders[index], 'sound', this.soundValues[Number(event.detail.value)])
			},
			async updateNotificationStatus() {
				try {
					const state = await medicationNotificationStatus(this)
					if (!this._disposed) this.notificationState = state
				} catch (error) {
					if (!this._disposed) this.notificationState = {
						available: false
					}
				}
			},
			async scheduleNotifications(reminders, account) {
				try {
					await applyMedicationNotifications(this, reminders, account)
					if (!this._disposed) this.notificationSyncFailed = false
				} catch (error) {
					if (!this._disposed && error.code !== 'SUPERSEDED') this.notificationSyncFailed = true
				}
				await this.updateNotificationStatus()
			},
			async openNotificationSettings(kind, sound) {
				try {
					await openMedicationNotificationSettings(this, kind, sound || 'system')
				} catch (error) {
					uni.showToast({
						title: this.$t('吃药提醒通知不可用'),
						icon: 'none'
					})
				}
			},
			async previewSound(sound) {
				try {
					await previewMedicationSound(this, sound || 'system')
				} catch (error) {
					await this.updateNotificationStatus()
					uni.showToast({
						title: this.$t(error.code === 'PERMISSION' ? '吃药提醒通知权限提示' : '吃药提醒通知不可用'),
						icon: 'none'
					})
				}
			},
			isCurrent() {
				return !this._disposed && this._reminderStore && this._reminderStore.isCurrent() &&
					this._reminderBaseUrl === this.$url_APP_IP
			},
			async loadReminders() {
				if (this.loading || this.saving) return
				if (!uni.getStorageSync('token') || !uni.getStorageSync('userid')) {
					uni.redirectTo({
						url: '/pages/login/login_land'
					})
					return
				}
				this.loading = true
				this.loaded = false
				this.loadError = false
				this._reminderBaseUrl = this.$url_APP_IP
				const notificationAccount = medicationNotificationAccount(this)
				this._reminderStore = createMedicationReminderStore({
					baseUrl: this._reminderBaseUrl,
					get: this.$get,
					post: this.$post,
					storage: uni
				})
				try {
					const reminders = await this._reminderStore.load()
					if (!this.isCurrent()) return
					this.reminders = reminders
					this._savedReminders = JSON.parse(JSON.stringify(reminders))
					this._savedNotificationAccount = notificationAccount
					this.loaded = true
					await this.scheduleNotifications(reminders, notificationAccount)
				} catch (error) {
					if (!this._disposed) this.loadError = true
				} finally {
					if (!this._disposed) this.loading = false
				}
			},
			addReminder() {
				if (!this.loaded || this.saving || this.reminders.length >= this.maxReminders) return
				this._nextReminderId = (this._nextReminderId || 0) + 1
				this.reminders.push({
					id: 'med-' + Date.now() + '-' + this._nextReminderId,
					name: '',
					dose: '',
					note: '',
					enabled: true,
					sound: 'system',
					times: ['08:00'],
					weekdays: [1, 2, 3, 4, 5, 6, 7]
				})
			},
			setEnabled(index, event) {
				if (!this.saving) this.reminders[index].enabled = event.detail.value
			},
			timePickerValue(time) {
				return time.split(':').map(Number)
			},
			setTime(index, timeIndex, event) {
				console.log(index, timeIndex, event)
				if (this.saving) return
				const value = event && event.detail && event.detail.value
				if (!Array.isArray(value) || value.length !== 2 || value.some((part, column) =>
					!Number.isInteger(part) || part < 0 || part >= this.timeRanges[column].length)) {
					uni.showToast({
						title: this.$t('吃药提醒检查时间'),
						icon: 'none'
					})
					return
				}
				this.$set(this.reminders[index].times, timeIndex, value.map((part, column) => this.timeRanges[column][part]).join(':'))
			},
			addTime(index) {
				const times = this.reminders[index].times
				if (this.saving || times.length >= this.maxTimes) return
				const hour = Array.from({
						length: 24
					}, (_, i) => String((i + 8) % 24).padStart(2, '0') + ':00')
					.find(time => !times.includes(time))
				times.push(hour)
			},
			removeTime(index, timeIndex) {
				if (!this.saving && this.reminders[index].times.length > 1) this.reminders[index].times.splice(timeIndex,
					1)
			},
			toggleDay(index, day) {
				if (this.saving) return
				const days = this.reminders[index].weekdays
				const position = days.indexOf(day)
				if (position === -1) days.push(day)
				else days.splice(position, 1)
			},
			setEveryday(index) {
				if (!this.saving) this.reminders[index].weekdays = [1, 2, 3, 4, 5, 6, 7]
			},
			removeReminder(index) {
				if (this.saving) return
				const id = this.reminders[index].id
				uni.showModal({
					title: this.$t('吃药提醒删除'),
					content: this.$t('吃药提醒删除确认'),
					success: result => {
						if (result.confirm && !this.saving && !this._disposed) this.reminders = this.reminders
							.filter(item => item.id !== id)
					}
				})
			},
			async saveReminders() {
				if (!this.loaded || this.loading || this.saving) return
				if (!this.isCurrent()) {
					uni.showToast({
						title: this.$t('吃药提醒账号变化'),
						icon: 'none'
					})
					return
				}
				this.saving = true
				const notificationAccount = medicationNotificationAccount(this)
				try {
					const reminders = await this._reminderStore.save(this.reminders)
					// 保存请求成功后即安排通知，离开设置页也不丢失此次安排。
					await this.scheduleNotifications(reminders, notificationAccount)
					if (!this.isCurrent()) return
					this.reminders = reminders
					this._savedReminders = JSON.parse(JSON.stringify(reminders))
					this._savedNotificationAccount = notificationAccount
					uni.showToast({
						title: this.$t(this.notificationHint ? '吃药提醒已保存待开启' : '保存成功'),
						icon: 'none'
					})
				} catch (error) {
					if (!this.isCurrent()) return
					const messages = {
						name: '吃药提醒填写药名',
						times: '吃药提醒检查时间',
						weekdays: '吃药提醒选择星期'
					}
					uni.showToast({
						title: this.$t(messages[error.field] || '吃药提醒保存失败'),
						icon: 'none'
					})
				} finally {
					if (!this._disposed) this.saving = false
				}
			}
		}
	}
</script>

<style scoped>
	.medication-page {
		min-height: 100vh;
		box-sizing: border-box;
		padding: 20px 16px 32px;
		padding-bottom: calc(32px + env(safe-area-inset-bottom));
		background: #F4F7FB;
		color: #22364B;
	}

	.intro-card {
		display: flex;
		align-items: center;
		margin-bottom: 22px;
	}

	.intro-icon {
		width: 54px;
		height: 54px;
		flex-shrink: 0;
		border-radius: 18px;
		background: #E1F0FF;
		display: flex;
		align-items: center;
		justify-content: center;
		margin-right: 14px;
	}

	.intro-copy {
		flex: 1;
		min-width: 0;
	}

	.intro-title {
		display: block;
		font-size: 22px;
		font-weight: 600;
	}

	.intro-description,
	.empty-description {
		display: block;
		margin-top: 6px;
		font-size: 13px;
		line-height: 1.6;
		color: #718297;
	}

	.state-card {
		padding: 32px 20px;
		text-align: center;
		border-radius: 18px;
		background: #FFFFFF;
		font-size: 14px;
		line-height: 1.6;
	}

	.empty-title {
		display: block;
		font-size: 17px;
		font-weight: 600;
		margin-top: 14px;
	}

	.reminder-card {
		margin-bottom: 16px;
		padding: 18px 16px 8px;
		border-radius: 18px;
		background: #FFFFFF;
		box-shadow: 0 3px 14px rgba(33, 79, 119, .04);
	}

	.card-heading {
		display: flex;
		justify-content: space-between;
		align-items: center;
		flex-wrap: wrap;
		gap: 8px;
		padding-bottom: 16px;
		border-bottom: 1px solid #EDF1F6;
	}

	.card-title {
		font-size: 16px;
		font-weight: 600;
	}

	.enable-control {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 12px;
		color: #7A899A;
	}

	.enable-control switch {
		transform: scale(.8);
		transform-origin: right center;
	}

	.field {
		margin-top: 18px;
	}

	.field-label {
		display: block;
		font-size: 14px;
		font-weight: 500;
		margin-bottom: 10px;
	}

	.field input,
	.field textarea {
		box-sizing: border-box;
		width: 100%;
		background: #F5F8FC;
		border-radius: 10px;
		padding: 12px;
		font-size: 15px;
	}

	.field input {
		height: 46px;
	}

	.field textarea {
		min-height: 72px;
		line-height: 1.6;
	}

	.time-list {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}

	.time-chip {
		display: flex;
		align-items: center;
		background: #EAF4FF;
		border-radius: 10px;
		color: #2585D5;
	}

	.time-value {
		min-width: 5ch;
		white-space: nowrap;
		text-align: center;
		padding: 10px 12px;
		font-size: 18px;
		font-weight: 600;
	}

	.medication-page button {
		margin: 0;
		border-radius: 10px;
	}

	.medication-page button::after {
		border: 0;
	}

	.remove-time {
		padding: 5px 12px 5px 0;
		font-size: 24px;
		line-height: 1;
		color: #7295B5;
		background: transparent;
	}

	.add-time {
		padding: 10px 12px;
		font-size: 13px;
		line-height: 24px;
		background: #F3F7FC;
		color: #2585D5;
	}

	.repeat-heading {
		display: flex;
		justify-content: space-between;
		align-items: flex-start;
	}

	.everyday-button {
		padding: 0 4px;
		font-size: 13px;
		line-height: 20px;
		color: #2585D5;
		background: transparent;
	}

	.weekday-list {
		display: flex;
		gap: 4px;
	}

	.weekday-button {
		flex: 1;
		padding: 0;
		min-width: 0;
		font-size: 12px;
		line-height: 38px;
		color: #718297;
		background: #F3F6FA;
	}

	.weekday-button.selected {
		color: #FFFFFF;
		background: #3298F7;
	}

	.delete-button {
		margin-top: 8px !important;
		width: 100%;
		line-height: 42px;
		font-size: 13px;
		background: transparent;
		color: #CC6470;
	}

	.add-button {
		margin-top: 16px !important;
		width: 100%;
		color: #268CE5;
		background: #E5F1FF;
		font-size: 15px;
		line-height: 48px;
	}

	.save-hint {
		display: block;
		text-align: center;
		font-size: 12px;
		line-height: 1.6;
		color: #8796A7;
		margin: 18px 4px 10px;
	}

	.save-button {
		width: 100%;
		line-height: 48px;
		font-size: 16px;
		color: #FFFFFF;
		background: #3298F7;
	}

	.retry-button {
		margin: 16px auto 0 !important;
		background: #EAF4FF;
		color: #2585D5;
		font-size: 14px;
	}

	.notification-status {
		padding: 14px;
		margin-bottom: 16px;
		border-radius: 12px;
		font-size: 13px;
		line-height: 1.6;
		background: #FFF5DF;
		color: #86652B;
	}

	.notification-status button {
		margin-top: 8px;
		font-size: 13px;
		color: #2585D5;
		background: white;
	}

	.sound-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}

	.sound-picker {
		flex: 1;
		padding: 12px;
		border-radius: 10px;
		background: #F5F8FC;
		font-size: 14px;
	}

	.sound-action,
	.sound-settings {
		background: transparent;
		color: #2585D5;
		font-size: 13px;
	}

	.sound-settings {
		text-align: left;
		padding: 6px 0 0;
		line-height: 24px;
	}
</style>
