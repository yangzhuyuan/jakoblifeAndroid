import { localReminderDate, reminderOccurrences } from './healthReminders.js'

const MINUTE = 60000
const mean = readings => readings.length ? {
	sbp: readings.reduce((sum, r) => sum + r.sbp, 0) / readings.length,
	dbp: readings.reduce((sum, r) => sum + r.dbp, 0) / readings.length
} : null
const roundedMean = readings => {
	const value = mean(readings)
	return value ? { sbp: Math.round(value.sbp * 10) / 10, dbp: Math.round(value.dbp * 10) / 10 } : null
}

// 仅作当前提醒时间的观察匹配，不改晨晚质控、实际服药确认或任何已保存设置。
export function buildReminderObservation({ readings = [], settings = {}, medication = [], days = 1, now = Date.now() } = {}) {
	days = [1, 3, 7, 30].includes(days) ? days : 1
	const first = new Date(now); first.setDate(first.getDate() - days + 1); first.setHours(0, 0, 0, 0)
	const start = localReminderDate(first), end = localReminderDate(new Date(now))
	const reminders = settings.enabled ? settings.reminders || [] : []
	// 前后各扩展一天，只用于识别跨午夜的用药提醒前/后时段。
	const medicationStart = new Date(first); medicationStart.setDate(medicationStart.getDate() - 1)
	const doses = reminderOccurrences(medication, 'medication', medicationStart.getTime(), days + 2)
	const slots = reminderOccurrences(reminders, 'bp', first.getTime(), days).map(slot => {
		const before = doses.filter(dose => dose.at > slot.at && dose.at - slot.at <= 30 * MINUTE)
		const after = doses.filter(dose => slot.at > dose.at && slot.at - dose.at <= 120 * MINUTE)
		// 同一时段同时位于多次用药提醒之间时，不猜测归属，保留为普通血压提醒。
		return { id: slot.id, date: slot.date, time: slot.time, at: slot.at,
			phase: before.length && !after.length ? 'before' : after.length && !before.length ? 'after' : 'other',
			before, after, readings: [] }
	})
	const seen = new Set()
	for (const reading of readings) {
		if (!reading.observationEligible || reading.reason === 'CONFLICTING_DUPLICATE' || !Number.isFinite(reading.at) || reading.at > now ||
			reading.date < start || reading.date > end || !Number.isFinite(reading.sbp) || !Number.isFinite(reading.dbp) ||
			reading.sbp <= 0 || reading.dbp <= 0 || seen.has(reading.id)) continue
		seen.add(reading.id)
		let nearest = null, distance = Infinity
		for (const slot of slots) {
			const gap = Math.abs(slot.at - reading.at)
			if (gap > 30 * MINUTE || gap >= distance) continue
			// 迟到的前测或提前的后测不能跨过用药提醒时间后仍算前/后测。
			if (slot.phase === 'before' && !slot.before.some(dose => reading.at < dose.at) ||
				slot.phase === 'after' && !slot.after.some(dose => reading.at > dose.at)) continue
			nearest = slot; distance = gap
		}
		if (nearest) nearest.readings.push(reading)
	}
	const counted = slots.filter(slot => slot.at <= now || slot.readings.length)
	const matched = counted.filter(slot => slot.readings.length)
	const points = matched.map(slot => ({
		id: slot.id, date: slot.date, time: slot.time, phase: slot.phase, at: slot.at,
		...roundedMean(slot.readings), count: slot.readings.length, readingIds: slot.readings.map(r => r.id)
	}))
	const phases = Object.fromEntries(['before', 'after', 'other'].map(phase => {
		const values = matched.filter(slot => slot.phase === phase)
		return [phase, { slots: values.length, readings: values.reduce((sum, slot) => sum + slot.readings.length, 0), mean: roundedMean(values.map(slot => mean(slot.readings))) }]
	}))
	return { basis: 'current_schedule', windowMinutes: 30, enabled: reminders.some(item => item.enabled),
		window: { start, end, days }, scheduledSlots: counted.length, matchedSlots: points.length,
		readingCount: points.reduce((sum, point) => sum + point.count, 0), phases, points }
}
