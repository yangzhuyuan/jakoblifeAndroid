const reminderTag = 'jakob_medication'

// 使用系统通知服务停止本次声音，兼容尚未包含 dismissHealthReminder 的 Android 基座。
// 不修改闹钟、音量、完成状态，也不清除其他通知。
export function dismissAndroidHealthReminder(android, { scope, event }) {
	const value = typeof event === 'string' ? JSON.parse(event) : event
	if (!android || !value || !['bp', 'medication'].includes(value.kind)) throw new Error('Invalid reminder dismissal')
	const activity = android.runtimeMainActivity()
	const invoke = (target, method, ...args) => android.invoke(target, method, ...args)
	const prefs = invoke(activity, 'getSharedPreferences', 'jakob_medication_v1', 0)
	if (!scope || invoke(prefs, 'getString', 'scope', '') !== scope) throw new Error('Reminder session changed')
	const manager = invoke(activity, 'getSystemService', 'notification')
	const notifications = invoke(manager, 'getActiveNotifications')
	if (!notifications || typeof notifications.length !== 'number') throw new Error('Active reminders unavailable')
	const token = value.notificationToken || ''
	let legacyIds = []
	if (!token && value.action === 'reminded' && Array.isArray(value.itemIds)) {
		const rows = JSON.parse(invoke(prefs, 'getString', value.kind === 'bp' ? 'health.bp.rows' : 'rows', '[]'))
		legacyIds = rows.reduce((ids, row, index) => {
			if (value.itemIds.includes(row.id)) ids.push((value.kind === 'bp' ? 1000 : 0) + index)
			return ids
		}, [])
	}
	let dismissed = 0
	for (let i = 0; i < notifications.length; i++) {
		const delivery = notifications[i]
		if (invoke(delivery, 'getTag') !== reminderTag) continue
		const notification = invoke(delivery, 'getNotification')
		const extras = android.getAttribute(notification, 'extras')
		const deliveredToken = extras ? invoke(extras, 'getString', 'jakob.reminder.token') || '' : ''
		const id = Number(invoke(delivery, 'getId'))
		let matches = false
		if (token || deliveredToken) {
			matches = !!token && token === deliveredToken && invoke(extras, 'getString', 'jakob.reminder.scope') === scope
		} else if (legacyIds.includes(id)) {
			// 旧插件先构建 Notification，再生成 event.at，最后发布通知。
			// 用这个时间区间锁定旧版的一次投递，不能仅凭复用的通知 ID 取消下一次提醒。
			const createdAt = Number(android.getAttribute(notification, 'when'))
			const postedAt = Number(invoke(delivery, 'getPostTime'))
			const eventAt = Number(value.at)
			matches = createdAt > 0 && createdAt <= eventAt && eventAt <= postedAt
		}
		if (matches) {
			invoke(manager, 'cancel', reminderTag, id)
			dismissed++
		}
	}
	// 已经在通知栏关闭/点击通知自动移除时也是成功，不重复播放或改动后续计划。
	return { ok: true, dismissed }
}
