import { localReminderDate } from './healthReminders.js'

// 只展示真实测量的每日均值，不用示例值补点，也不把相关性标成药物疗效。
export function medicationEffectTrend(rows, days = 7, now = Date.now()) {
	const byDay = new Map()
	const numeric = value => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value)) && Number(value) > 0
	for (const row of rows || []) {
		if (!row || typeof row !== 'object') continue
		let object = row.object
		try { if (typeof object === 'string') object = JSON.parse(object) } catch (e) { continue }
		if (!object) continue
		const date = String(row.dateTime || row.date || row.dateStr || row.time || row.createTime || '').slice(0, 10).replace(/\//g, '-')
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
		const average = (field, summaryField) => {
			const values = (Array.isArray(object.details) ? object.details : []).filter(Boolean).map(item => item[field]).filter(numeric).map(Number)
			if (values.length) return values.reduce((a, b) => a + b, 0) / values.length
			const value = (object.summary || {})[summaryField]
			return numeric(value) ? Number(value) : null
		}
		const high = average('highPressure', 'highPressureAvg'), low = average('lowPressure', 'lowPressureAvg')
		if (high !== null && low !== null) byDay.set(date, { high, low })
	}
	const points = []
	for (let i = days - 1; i >= 0; i--) {
		const day = new Date(now); day.setDate(day.getDate() - i)
		const date = localReminderDate(day), point = byDay.get(date)
		points.push({ date, high: point ? Math.round(point.high * 10) / 10 : null, low: point ? Math.round(point.low * 10) / 10 : null })
	}
	const valid = points.filter(point => point.high !== null)
	return { points, enough: valid.length >= 2,
		highChange: valid.length >= 2 ? Math.round((valid[valid.length - 1].high - valid[0].high) * 10) / 10 : null,
		lowChange: valid.length >= 2 ? Math.round((valid[valid.length - 1].low - valid[0].low) * 10) / 10 : null }
}
