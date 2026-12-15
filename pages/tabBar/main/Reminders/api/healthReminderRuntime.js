import { createHealthReminderStore, HEALTH_REMINDERS_CHANGED, flattenReminderChecks, reminderEventTime } from './healthReminders.js'
import { refreshTimezoneWatch } from '@/pages/api/unitls/timezone.js'
import { activeBloodPressureReminders } from './bloodPressureReminder.js'
import { healthNotificationCall, medicationNotificationAccount, medicationNotificationStatus } from './medicationNotifications.js'
import { healthReminderText } from './healthReminderText.js'
import { setBloodPressureReminderKeepAlive } from './reminderKeepAliveState.js'
import { createBPReminderPrompts } from './bpReminderMeasurement.js'

let runtime = null
export function createHealthReminderRuntime(vm) {
	let jobs = Promise.resolve(), signature = '', timer = null, active = true, supported = false
	function checkTimezone() {
		refreshTimezoneWatch()
	}
	const account = () => medicationNotificationAccount(vm)
	const identity = value => [value.baseUrl, value.userId, value.token].join('|')
	const store = () => createHealthReminderStore({ baseUrl: vm.$url_APP_IP, get: (...a) => vm.$get(...a), post: (...a) => vm.$post(...a), storage: uni })
	const serial = fn => { const task = jobs.catch(() => {}).then(fn); jobs = task; return task }
	const background = new Map()
	const coalesce = (kind, fn) => {
		const captured = identity(account()), key = kind + '|' + captured
		if (background.has(key)) return background.get(key)
		const task = serial(() => {
			// Merge waiting polls only. Once work starts, allow one queued follow-up
			// so a newly saved setting/confirmation is not hidden by an older refresh.
			if (background.get(key) === task) background.delete(key)
			return captured === identity(account()) ? fn() : undefined
		})
			.finally(() => { if (background.get(key) === task) background.delete(key) })
		background.set(key, task)
		return task
	}
	const native = (method, args) => healthNotificationCall(vm, method, args)
	const prompts = createBPReminderPrompts(vm, { account, store, isActive: () => active,
		dismiss: event => native('dismissHealthReminder', { event: JSON.stringify(event) }),
		followup: (event, operation) => native('medicationFollowup', { event: JSON.stringify(event), operation,
			title: vm.$t('健康提醒用药标题'), body: vm.$t('健康提醒用药再次确认'), taken: vm.$t('健康提醒已用药') }),
		complete: event => service.perform({ kind: event.kind, date: event.date, time: event.time,
			at: event.scheduledAt || event.at, items: event.itemIds.map(id => ({ id })), label: event.label }, 'completed') })
	async function flush() {
		if (!supported) return
		const captured = identity(account()), data = await native('healthEvents'), saved = store()
		const events = typeof data.events === 'string' ? JSON.parse(data.events) : data.events || []
		if (captured !== identity(account())) return
		prompts.receive(events)
		let changed = false
		try {
			for (const event of events) {
				if (identity(account()) !== captured || !saved.isCurrent()) return
				// 点击通知只打开确认弹窗，不是已完成，也不写进健康记录。
				if (!['openBP', 'openMedication'].includes(event.action)) await saved.recordEvent(event)
				if (identity(account()) !== captured) return
				await native('ackHealthEvents', { ids: JSON.stringify([event.id]) })
				if (!['openBP', 'openMedication'].includes(event.action)) changed = true
			}
		} finally { if (changed) uni.$emit(HEALTH_REMINDERS_CHANGED) }
	}
	async function refreshNow() {
		const owner = account(), captured = identity(owner)
		if (!owner.token || !owner.userId) { setBloodPressureReminderKeepAlive(null, null); return }
		const status = await medicationNotificationStatus(vm)
		supported = status.healthActions === true
		if (!supported) return
		await flush()
		const saved = store(), settings = await saved.loadBloodPressure()
		if (captured !== identity(account()) || !saved.isCurrent()) return
		const reminders = await prompts.decorate(activeBloodPressureReminders(settings, healthReminderText(vm, 'measure')))
		if (captured !== identity(account())) return
		const title = healthReminderText(vm, 'bp')
		const channelLabels = Object.fromEntries(['system', 'alarm', 'silent'].map((sound, index) =>
			[sound, title + ' · ' + vm.$t(['吃药提醒系统提示音', '吃药提醒闹钟提示音', '吃药提醒静音'][index])]))
		await native('replaceBP', { reminders: JSON.stringify(reminders), title, channelLabels: JSON.stringify(channelLabels) })
		setBloodPressureReminderKeepAlive(settings, owner)
		const dashboard = await saved.dashboard()
		if (captured !== identity(account())) return
		await native('syncHealthChecks', { checks: JSON.stringify(flattenReminderChecks(dashboard.checks)) })
	}
	const service = {
		refresh: () => coalesce('refresh', refreshNow),
		flush: () => coalesce('flush', flush),
		async perform(slot, action) {
			const captured = identity(account()), saved = store()
			const at = Date.now(), timing = reminderEventTime(at)
			const assertCurrent = () => {
				if (identity(account()) !== captured || !saved.isCurrent()) throw new Error('Reminder account changed')
			}
			const manual = action === 'completed' || action === 'undone'
			return serial(async () => {
				assertCurrent()
				const event = { ...timing, actionTimestampCaptured: true,
					...(slot.kind === 'medication' && action === 'completed' ? { confirmedAt: at } : {}),
					id: 'manual-' + at.toString(36) + '-' + Math.random().toString(36).slice(2),
					at, kind: slot.kind, action, date: slot.date, time: slot.time, scheduledAt: slot.at,
					itemIds: slot.items.map(item => item.id), label: slot.kind === 'bp' ? healthReminderText(vm, 'measure') : slot.label || healthReminderText(vm, 'take') }
				let status = {}, nativeAccepted = false
				try { status = await medicationNotificationStatus(vm) }
				catch (error) { if (!manual) throw error }
				assertCurrent()
				supported = status.healthActions === true
				if (supported) {
					try { await native('healthAction', { event: JSON.stringify(event) }); nativeAccepted = true }
					catch (error) { if (!manual) throw error }
				} else if (!manual) throw new Error('Health reminder native update required')
				assertCurrent()
				if (nativeAccepted) {
					// 原生已接收的事件仍走原有队列，云端失败时保留重试，不重复生成手动记录。
					await flush()
					return
				}
				// 勾选是独立的服务器记录；旧基座、模块缺失或本地计划未就绪都不能阻止保存。
				await saved.recordEvent(event)
				assertCurrent()
				uni.$emit(HEALTH_REMINDERS_CHANGED)
				if (supported) service.refresh().catch(() => {})
			})
		},
		start() {
			if (timer) return
			uni.$on('APP_SCREEN_AWAKE', awake => { active = awake; if (awake) { checkTimezone(); service.refresh().catch(() => {}) } })
			uni.$on('HEALTH_REMINDER_DEVICES_CHANGED', () => service.refresh().catch(() => {}))
			const logout = () => { prompts.reset(); signature = ''; supported = false; setBloodPressureReminderKeepAlive(null, null) }
			uni.$on('MEDICATION_REMINDER_LOGOUT', logout)
			uni.$on('APP_LOGOUT', logout)
			timer = setInterval(() => {
				if (!active) return
				checkTimezone()
				const owner = account(), next = identity(owner)
				if (next !== signature) { prompts.reset(); signature = next; service.refresh().catch(() => {}) }
				else if (owner.token) service.flush().catch(() => {})
			}, 10000)
			checkTimezone()
			signature = identity(account()); service.refresh().catch(() => {})
		}
	}
	return service
}
function getRuntime(vm) { if (!runtime) runtime = createHealthReminderRuntime(vm); return runtime }
export function startHealthReminderRuntime(vm) { getRuntime(vm).start() }
export function refreshHealthReminderRuntime(vm) { return getRuntime(vm).refresh() }
export function performHealthReminderAction(vm, slot, action) { return getRuntime(vm).perform(slot, action) }
