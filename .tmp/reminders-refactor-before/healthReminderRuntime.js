import { createHealthReminderStore, HEALTH_REMINDERS_CHANGED, localReminderDate, flattenReminderChecks } from './healthReminders.js'
import { activeBloodPressureReminders } from './bloodPressureReminder.js'
import { healthNotificationCall, medicationNotificationAccount, medicationNotificationStatus } from './medicationNotifications.js'
import { healthReminderText } from './healthReminderText.js'
import { setBloodPressureReminderKeepAlive } from './reminderKeepAliveState.js'
import { medicationEffectTrend } from './medicationEffectTrend.js'
import { createBPReminderPrompts } from './bpReminderMeasurement.js'

let runtime = null
export function createHealthReminderRuntime(vm) {
	let jobs = Promise.resolve(), signature = '', timer = null, active = true, lastQuery = 0, supported = false, bpEnabled = false
	const account = () => medicationNotificationAccount(vm)
	const identity = value => [value.baseUrl, value.userId, value.token].join('|')
	const store = () => createHealthReminderStore({ baseUrl: vm.$url_APP_IP, get: (...a) => vm.$get(...a), post: (...a) => vm.$post(...a), storage: uni })
	const serial = fn => { const task = jobs.catch(() => {}).then(fn); jobs = task; return task }
	const native = (method, args) => healthNotificationCall(vm, method, args)
	const prompts = createBPReminderPrompts(vm, { account, store, isActive: () => active })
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
				// 点击通知只是打开测量确认，不是已完成，也不写进健康记录。
				if (event.action !== 'openBP') await saved.recordEvent(event)
				if (identity(account()) !== captured) return
				await native('ackHealthEvents', { ids: JSON.stringify([event.id]) })
				if (event.action !== 'openBP') changed = true
			}
		} finally { if (changed) uni.$emit(HEALTH_REMINDERS_CHANGED) }
	}
	async function measured(at = Date.now()) {
		if (localReminderDate(new Date(at)) !== localReminderDate(new Date())) return
		prompts.cancelDay(at)
		if (!supported || !bpEnabled) return
		await native('healthAction', { event: JSON.stringify({ kind: 'bp', action: 'measured', date: localReminderDate(new Date(at)),
			time: '', scheduledAt: at, itemIds: [], label: healthReminderText(vm, 'measured') }) })
		await flush()
	}
	async function checkToday(settings) {
		if (!settings.enabled || Date.now() - lastQuery < 60000) return
		const captured = identity(account()), today = localReminderDate(new Date())
		const result = await vm.$post(vm.$url_APP_IP + vm.$url_query_log_v2, { deviceSn: [uni.getStorageSync('userid')], dataType: 'pressure',
			slaveList: [{ slaveSn: '0', register: 'highPressure' }, { slaveSn: '0', register: 'lowPressure' }], startTime: today + ' 00:00:00', endTime: today + ' 23:59:59'
		}, { Authorization: 'Bearer ' + uni.getStorageSync('token'), 'content-type': 'application/json' })
		if (identity(account()) !== captured || !result || result.code !== 200) return
		lastQuery = Date.now()
		const rows = Array.isArray(result.data) ? result.data : result.rows || []
		if (medicationEffectTrend(rows, 1).points.some(point => point.high !== null && point.low !== null)) await measured()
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
		bpEnabled = settings.enabled
		try { await checkToday(settings) } catch (e) { /* Offline retains the native plan and pending records. */ }
		if (captured !== identity(account())) return
		const reminders = await prompts.decorate(activeBloodPressureReminders(settings, healthReminderText(vm, 'measure')))
		if (captured !== identity(account())) return
		await native('replaceBP', { reminders: JSON.stringify(reminders), title: healthReminderText(vm, 'bp') })
		setBloodPressureReminderKeepAlive(settings, owner)
		const dashboard = await saved.dashboard()
		if (captured !== identity(account())) return
		await native('syncHealthChecks', { checks: JSON.stringify(flattenReminderChecks(dashboard.checks)) })
	}
	const service = {
		refresh: () => serial(refreshNow),
		flush: () => serial(flush),
		async perform(slot, action) {
			const captured = identity(account()), saved = store()
			const assertCurrent = () => {
				if (identity(account()) !== captured || !saved.isCurrent()) throw new Error('Reminder account changed')
			}
			const manual = action === 'completed' || action === 'undone'
			return serial(async () => {
				assertCurrent()
				const at = Date.now(), event = { id: 'manual-' + at.toString(36) + '-' + Math.random().toString(36).slice(2),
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
		measured: at => serial(() => measured(at)),
		start() {
			if (timer) return
			uni.$on('APP_SCREEN_AWAKE', awake => { active = awake; if (awake) service.refresh().catch(() => {}) })
			uni.$on('HEALTH_REMINDER_DEVICES_CHANGED', () => service.refresh().catch(() => {}))
			uni.$on('HEALTH_BP_REPORTED', data => {
				const owner = account()
				if (data.token === owner.token && data.userId === owner.userId && data.baseUrl === owner.baseUrl) service.measured(data.at).catch(() => {})
			})
			const logout = () => { prompts.reset(); signature = ''; lastQuery = 0; bpEnabled = false; supported = false; setBloodPressureReminderKeepAlive(null, null) }
			uni.$on('MEDICATION_REMINDER_LOGOUT', logout)
			uni.$on('APP_LOGOUT', logout)
			timer = setInterval(() => {
				if (!active) return
				const owner = account(), next = identity(owner)
				if (next !== signature) { prompts.reset(); signature = next; lastQuery = 0; service.refresh().catch(() => {}) }
				else if (owner.token) service.flush().catch(() => {})
			}, 10000)
			signature = identity(account()); service.refresh().catch(() => {})
		}
	}
	return service
}
function getRuntime(vm) { if (!runtime) runtime = createHealthReminderRuntime(vm); return runtime }
export function startHealthReminderRuntime(vm) { getRuntime(vm).start() }
export function refreshHealthReminderRuntime(vm) { return getRuntime(vm).refresh() }
export function performHealthReminderAction(vm, slot, action) { return getRuntime(vm).perform(slot, action) }
