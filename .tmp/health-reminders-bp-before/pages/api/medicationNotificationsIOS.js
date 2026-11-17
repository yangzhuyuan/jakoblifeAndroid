import { normalizeMedicationReminders } from './medicationReminder.js'

// 同一时刻、同一声音的药品合并为一条通知；每天重复只占一个系统名额。
// weekday 使用 Apple Calendar 的星期编号：周日 1，周一 2。
export function buildIOSMedicationPlan(reminders) {
	const groups = new Map()
	for (const item of normalizeMedicationReminders(reminders).sort((a, b) => a.id.localeCompare(b.id))) {
		if (!item.enabled) continue
		for (const time of item.times) {
			const key = time + '.' + item.sound
			if (!groups.has(key)) groups.set(key, { time, sound: item.sound, days: Array.from({ length: 7 }, () => []) })
			const group = groups.get(key)
			const line = [item.name, item.dose, item.note].filter(Boolean).join(' · ')
			for (const day of item.weekdays) group.days[day - 1].push(line)
		}
	}
	const plan = []
	for (const [key, group] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
		const bodies = group.days.map(lines => lines.join('\n'))
		const [hour, minute] = group.time.split(':').map(Number)
		const daily = bodies[0] && bodies.every(body => body === bodies[0])
		if (daily) plan.push({ id: 'daily.' + key, hour, minute, weekday: 0, sound: group.sound, body: bodies[0] })
		else bodies.forEach((body, index) => {
			if (body) plan.push({ id: 'day' + (index + 1) + '.' + key, hour, minute,
				weekday: (index + 1) % 7 + 1, sound: group.sound, body })
		})
	}
	return plan
}

// UTS 用字符串边界桥接 Swift，避免修改 Android 原生插件协议。
export function createIOSMedicationPlugin(invoke) {
	if (typeof invoke !== 'function') return null
	const plugin = { timeoutMs: 120000 } // 首次授权弹窗需要留出用户操作时间。
	for (const method of ['setSession', 'replace', 'status', 'openSettings', 'preview']) {
		plugin[method] = (args, callback) => {
			const payload = method === 'replace'
				? { scope: args.scope, title: args.title, plan: buildIOSMedicationPlan(JSON.parse(args.reminders)) }
				: args
			invoke(method, JSON.stringify(payload), result => {
				try { callback(JSON.parse(result)) }
				catch (error) { callback({ ok: false, code: 'INVALID_RESPONSE' }) }
			})
		}
	}
	return plugin
}
