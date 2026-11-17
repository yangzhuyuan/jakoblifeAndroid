<template>
	<view class="bp-reminder-settings">
		<image class="bp-hero-art" src="/pages/tabBar/main/Reminders/assets/bp-hero.svg" mode="aspectFit" />
		<text class="bp-intro">{{ hrt('bpHelp') }}</text>
		<view v-if="loading || failed" class="bp-state" @click="failed && load()">
			{{ hrt(failed ? 'loadFailed' : 'loading') }}
		</view>
		<template v-else>
			<view class="bp-enable"><text>{{ hrt('bpEnable') }}</text>
				<switch :checked="settings.enabled" :disabled="saving" color="#22c344"
					@change="settings.enabled = $event.detail.value" />
			</view>
			<view v-if="settings.enabled && warning" class="bp-warning"><text>{{ hrt(warning) }}</text><text
					v-if="notification.available && notification.healthActions" class="open-settings"
					@click="openPermissions">{{ hrt('settings') }} ›</text></view>
			<view class="bp-times-heading">
				<view><text class="times-title">{{ hrt('bpTimes') }}</text><text
						class="multiple">（{{ hrt('multiple') }}）</text></view>
				<view v-if="settings.reminders.length < maxRows" class="add-reminder" @click="add"><text
						class="plus-circle">+</text>{{ hrt('addReminder') }}</view>
			</view>
			<view class="bp-times">
				<view v-for="(item, index) in settings.reminders" :key="item.id" class="bp-time-group">
					<view class="bp-time-row">
						<view class="bp-checkbox-hit" @click="!saving && (item.enabled = !item.enabled)">
							<view class="bp-checkbox" :class="{checked:item.enabled}"><text v-if="item.enabled">✓</text>
							</view>
						</view>
						<picker mode="multiSelector" :range="timeRanges" :value="item.times[0].split(':').map(Number)"
							:disabled="saving" @change="setTime(index, $event)"><text
								class="bp-time">{{ displayTime(item.times[0]) }}</text></picker>
						<view class="bp-repeat" @click="!saving && (expanded = expanded === index ? -1 : index)">
							<text>{{ repeat(item) }}</text><text class="bp-chevron">›</text>
						</view>
					</view>
					<view v-if="expanded === index" class="bp-repeat-editor">
						<view class="bp-days"><button v-for="day in weekdays" :key="day.value"
								:class="{selected:item.weekdays.includes(day.value)}" :disabled="saving"
								@click="toggleDay(item, day.value)">{{ $t(day.label) }}</button></view>
						<view class="bp-edit-actions"><text
								@click="!saving && (item.weekdays = [1,2,3,4,5,6,7])">{{ hrt('every') }}</text><text
								@click="remove(index)">{{ hrt('removeTime') }}</text></view>
					</view>
				</view>
				<view v-if="!settings.reminders.length" class="bp-state">{{ hrt('unset') }}</view>
			</view>
			<view class="bp-recommend">
				<view class="recommend-heading">
					<ReminderIcon kind="bulb" /><text>{{ hrt('recommended') }}</text>
				</view><text>• {{ hrt('recMorning') }}</text><text>• {{ hrt('recLunch') }}</text><text>•
					{{ hrt('recEvening') }}</text>
			</view>
			<button class="bp-save" :disabled="saving" :loading="saving"
				@click="save">{{ hrt(saving ? 'saving' : 'save') }}</button>
			<text v-if="settings.enabled && notification.ios && notification.bpScheduledThrough"
				class="ios-schedule">{{ hrt('iosUntil') }} {{ scheduledThrough }}。{{ hrt('iosRefill') }}</text>
		</template>
	</view>
</template>
<script>
	import ReminderIcon from './ReminderIcon.vue'
	import {
		createHealthReminderStore,
		HEALTH_REMINDERS_CHANGED
	} from '@/pages/tabBar/main/Reminders/api/healthReminders.js'
	import {
		MAX_BP_REMINDERS,
		normalizeBloodPressureSettings
	} from '@/pages/tabBar/main/Reminders/api/bloodPressureReminder.js'
	import {
		healthReminderText,
		reminderDisplayTime
	} from '@/pages/tabBar/main/Reminders/api/healthReminderText.js'
	import {
		refreshHealthReminderRuntime
	} from '@/pages/tabBar/main/Reminders/api/healthReminderRuntime.js'
	import {
		medicationNotificationStatus,
		medicationNotificationAccount,
		openMedicationNotificationSettings
	} from '@/pages/tabBar/main/Reminders/api/medicationNotifications.js'
	import {
		setBloodPressureReminderKeepAlive
	} from '@/pages/tabBar/main/Reminders/api/reminderKeepAliveState.js'
	export default {
		components: {
			ReminderIcon
		},
		data() {
			return {
				loading: true,
				failed: false,
				saving: false,
				settings: {
					enabled: false,
					reminders: []
				},
				expanded: -1,
				notification: {},
				maxRows: MAX_BP_REMINDERS,
				timeRanges: [Array.from({
					length: 24
				}, (_, i) => String(i).padStart(2, '0')), Array.from({
					length: 60
				}, (_, i) => String(i).padStart(2, '0'))],
				weekdays: [1, 2, 3, 4, 5, 6, 7].map((value, i) => ({
					value,
					label: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'][i]
				}))
			}
		},
		computed: {
			warning() {
				return !this.notification.healthActions ? 'nativeUpdate' : !this.notification.notifications || !this
					.notification.exact || this.notification.bpBlocked ? 'reminderPermission' : ''
			},
			scheduledThrough() {
				const date = new Date(this.notification.bpScheduledThrough);
				return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date
					.getDate()).padStart(2, '0') + ' ' + String(date.getHours()).padStart(2, '0') + ':' + String(date
					.getMinutes()).padStart(2, '0')
			}
		},
		mounted() {
			this.load();
			this.refreshNotificationStatus()
		},
		beforeDestroy() {
			this._disposed = true
		},
		methods: {
			hrt(key) {
				return healthReminderText(this, key)
			},
			displayTime(time) {
				return String(this.$i18n.locale).startsWith('en') ? reminderDisplayTime(this, time) : time
			},
			repeat(item) {
				return item.weekdays.length === 7 ? this.hrt('every') : this.weekdays.filter(day => item.weekdays.includes(
					day.value)).map(day => this.$t(day.label)).join(' ')
			},
			store() {
				return createHealthReminderStore({
					baseUrl: this.$url_APP_IP,
					get: (...a) => this.$get(...a),
					post: (...a) => this.$post(...a),
					storage: uni
				})
			},
			async load() {
				if (this.saving) return;
				this.loading = true;
				this.failed = false;
				const store = this.store(),
					base = this.$url_APP_IP
				try {
					const settings = await store.loadBloodPressure();
					if (this._disposed || !store.isCurrent() || base !== this.$url_APP_IP) return
					this.settings = settings;
					this._store = store;
					this._base = base
					if (!settings.reminders.length) {
						this.add('08:00');
						this.add('20:00')
					}
				} catch (e) {
					if (!this._disposed) this.failed = true
				} finally {
					if (!this._disposed) this.loading = false
				}
			},
			async refreshNotificationStatus() {
				try {
					const status = await medicationNotificationStatus(this);
					if (!this._disposed) this.notification = status
				} catch (e) {
					if (!this._disposed) this.notification = {}
				}
			},
			openPermissions() {
				openMedicationNotificationSettings(this, this.notification.notifications ? 'exact' : 'notifications')
					.catch(() => {})
			},
			add(time) {
				if (this.saving || this.settings.reminders.length >= this.maxRows) return;
				const used = new Set(this.settings.reminders.flatMap(item => item.times))
				const nextTime = Array.from({
					length: 24
				}, (_, i) => String((i + 8) % 24).padStart(2, '0') + ':00').find(value => !used.has(value))
				this.settings.reminders.push({
					id: 'bp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
					enabled: true,
					times: [typeof time === 'string' ? time : nextTime],
					weekdays: [1, 2, 3, 4, 5, 6, 7]
				})
			},
			setTime(index, event) {
				const value = event.detail.value;
				if (this.saving || !Array.isArray(value) || value.length !== 2 || value.some((n, i) => !Number.isInteger(
						n) || n < 0 || n >= this.timeRanges[i].length)) return;
				this.$set(this.settings.reminders[index], 'times', [value.map((n, i) => this.timeRanges[i][n]).join(':')])
			},
			toggleDay(item, day) {
				if (this.saving) return;
				const at = item.weekdays.indexOf(day);
				if (at < 0) item.weekdays.push(day);
				else item.weekdays.splice(at, 1)
			},
			remove(index) {
				if (!this.saving) {
					this.settings.reminders.splice(index, 1);
					this.expanded = -1
				}
			},
			async save() {
				if (this.saving || !this._store || !this._store.isCurrent() || this._base !== this.$url_APP_IP) return
				let value;
				try {
					value = normalizeBloodPressureSettings(this.settings)
				} catch (e) {
					uni.showToast({
						title: this.hrt('bpInvalid'),
						icon: 'none'
					});
					return
				}
				this.saving = true;
				const account = medicationNotificationAccount(this)
				try {
					await this._store.saveBloodPressure(value);
					setBloodPressureReminderKeepAlive(value, account);
					uni.$emit(HEALTH_REMINDERS_CHANGED)
					try {
						await refreshHealthReminderRuntime(this);
						await this.refreshNotificationStatus()
					} catch (e) {
						if (!this._disposed) {
							uni.showToast({
								title: this.hrt('actionFailed'),
								icon: 'none'
							});
							return
						}
					}
					if (!this._disposed) uni.showToast({
						title: this.warning ? this.hrt(this.warning) : this.$t('保存成功'),
						icon: 'none'
					})
				} catch (e) {
					if (!this._disposed) uni.showToast({
						title: this.hrt('failed'),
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
	.ios-schedule {
		display: block;
		font-size: 11px;
		line-height: 1.6;
		color: #8396a8;
		margin: 14px 9px 0
	}

	.bp-reminder-settings {
		padding: 0 7px 20px;
		color: #111820
	}

	.bp-hero-art {
		display: block;
		width: 100%;
		height: 112px
	}

	.bp-intro {
		display: block;
		text-align: center;
		line-height: 1.5;
		font-size: 17px;
		margin: 2px 13px 19px
	}

	.bp-enable {
		display: flex;
		align-items: center;
		justify-content: space-between;
		background: white;
		padding: 12px 15px;
		border-radius: 14px;
		box-shadow: 0 4px 8px #d7e8ec;
		font-size: 20px;
		font-weight: 700
	}

	.bp-enable switch {
		transform: scale(.9);
		transform-origin: right center
	}

	.bp-times-heading {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 7px;
		margin: 27px 4px 12px
	}

	.times-title {
		font-weight: 700;
		font-size: 19px
	}

	.multiple {
		font-size: 12px
	}

	.add-reminder {
		font-size: 13px;
		font-weight: 700;
		color: #0064c8;
		white-space: nowrap;
		display: flex;
		align-items: center;
		gap: 5px
	}

	.plus-circle {
		background: linear-gradient(#299cf1, #0052b9);
		border-radius: 50%;
		width: 19px;
		height: 19px;
		line-height: 18px;
		text-align: center;
		color: white;
		font-size: 20px
	}

	.bp-times {
		border-radius: 15px;
		background: white;
		box-shadow: 0 4px 9px #dbe9ed;
		padding: 0 11px
	}

	.bp-time-group {
		border-bottom: 1px solid #d9e1e6
	}

	.bp-time-group:last-child {
		border: 0
	}

	.bp-time-row {
		display: flex;
		align-items: center;
		min-height: 52px;
		gap: 12px
	}

	.bp-checkbox-hit {
		padding: 13px 6px;
		flex-shrink: 0
	}

	.bp-checkbox {
		width: 23px;
		height: 23px;
		border: 1px solid #8b9298;
		border-radius: 5px;
		display: flex;
		align-items: center;
		justify-content: center;
		color: white;
		font-size: 21px;
		line-height: 1
	}

	.bp-checkbox.checked {
		background: linear-gradient(#2297f3, #0055b7);
		border-color: #0067c8;
		box-shadow: 0 1px 2px #96b7d6
	}

	.bp-time {
		font-size: 20px;
		font-weight: 700;
		white-space: nowrap
	}

	.bp-repeat {
		margin-left: auto;
		display: flex;
		align-items: center;
		gap: 18px;
		min-height: 46px;
		font-size: 16px;
		text-align: right
	}

	.bp-chevron {
		font-size: 30px
	}

	.bp-repeat-editor {
		padding: 0 4px 14px
	}

	.bp-days {
		display: flex;
		flex-wrap: wrap;
		gap: 6px
	}

	.bp-days button {
		font-size: 12px;
		padding: 0 8px;
		line-height: 30px;
		margin: 0;
		background: #f0f4f8;
		color: #7a8798
	}

	.bp-days .selected {
		background: #dceeff;
		color: #0076d4
	}

	.bp-edit-actions {
		display: flex;
		justify-content: space-between;
		margin-top: 12px;
		color: #087ac6;
		font-size: 13px
	}

	.bp-recommend {
		background: #e6f1fd;
		border-radius: 17px;
		padding: 13px 15px 15px;
		margin-top: 20px;
		box-shadow: 0 3px 9px #dcebf2;
		font-size: 15px;
		line-height: 1.65
	}

	.recommend-heading {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-bottom: 4px;
		font-size: 18px;
		color: #083d7e;
		font-weight: 700
	}

	.recommend-heading .reminder-symbol {
		width: 29px;
		height: 29px
	}

	.bp-recommend>text {
		display: block;
		margin-left: 30px
	}

	.bp-save {
		margin-top: 28px;
		background: linear-gradient(110deg, #1689e7, #004fc0);
		border-radius: 28px;
		color: white;
		font-size: 22px;
		font-weight: 700;
		line-height: 49px
	}

	.bp-save::after,
	.bp-days button::after {
		border: 0
	}

	.bp-state {
		text-align: center;
		padding: 35px 12px;
		color: #8495a5
	}

	.bp-warning {
		font-size: 12px;
		padding: 12px;
		color: #94763a;
		line-height: 1.5;
		background: #fff8e7;
		border-radius: 12px;
		margin-top: 10px
	}

	.open-settings {
		display: block;
		color: #0784dd;
		margin-top: 5px
	}

	@media(max-width:360px) {
		.times-title {
			font-size: 17px
		}

		.multiple {
			font-size: 10px
		}

		.add-reminder {
			font-size: 11px
		}

		.bp-time {
			font-size: 18px
		}

		.bp-enable {
			font-size: 18px
		}
	}
</style>