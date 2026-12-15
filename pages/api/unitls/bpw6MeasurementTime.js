import { measurementTimestamp, measurementUploadFields, resolvePhoneMeasurementTime } from './measurementTime.js'
import { resolveHistoricalMeasurement } from './measurementProvenance.js'

// BPW6 encodes the device wall clock as UTC+8 seconds. These wire values are
// NOT absolute Unix measurement times (unlike server timestamps/other devices).
export function bpw6DeviceWallTime(value) {
	const seconds = measurementTimestamp(value)
	return Number.isFinite(seconds) && seconds > 0 ?
		new Date((seconds + 8 * 3600) * 1000).toISOString().slice(0, 19).replace('T', ' ') : ''
}

export function bpw6WireDayTimestamp(day) {
	return /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(day + 'T00:00:00+08:00') / 1000 : NaN
}

// Daily packets have a calendar date, not a measurement instant. Keep the year
// from the wire packet for daily deduplication; upload time is captured separately.
export function bpw6DailyDate(data) {
	if (!data || data.isValidDate === false) return ''
	const day = String(data.dateYmd || data.date || '')
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return ''
	const ms = Date.parse(day + 'T00:00:00Z')
	return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === day ? day : ''
}

function normalizeVital(item, keys, live) {
	if (!item || item.bpw6TimeNormalized) return item
	const rawTime = bpw6DeviceWallTime(item.timestamp)
	const resolved = live ? resolvePhoneMeasurementTime(rawTime) : null
	const measurement = live ? (resolved.status === 'exact' ? measurementUploadFields(resolved.candidates[0]) : null) :
		resolveHistoricalMeasurement(rawTime, keys)
	return { ...item, wireTimestamp:item.timestamp, rawTime, timestamp:measurement ? measurement.time : null,
		liveMeasurement:live ? measurement : null, bpw6TimeNormalized:true }
}

// Normalize once at the app boundary. BLE history paging and slot arithmetic
// keep the original wire values; unresolved history keeps its original clock.
export function normalizeBpw6MeasurementPacket(data, keys, options = {}) {
	if (!data || data.bpw6TimeNormalized) return data
	if (data.type === 'BPdata') return normalizeVital(data, keys, !!options.bpLive)
	if (data.type === 'heartRate' && Array.isArray(data.allList)) {
		const live = data.realtime === true && !options.hrHistory && data.latestRealtime
		const allList = data.allList.map(item => normalizeVital(item, keys, !!(live &&
			Number(item.timestamp) === Number(live.timestamp) && String(item.value) === String(live.value))))
		return { ...data, bpw6TimeNormalized:true, allList, latestRealtime:live ? allList.find(item =>
			Number(item.wireTimestamp) === Number(live.timestamp) && String(item.value) === String(live.value)) : null }
	}
	if (data.type === 'oxygen' && Array.isArray(data.dataarray)) {
		const latest = data.dataarray.reduce((a, b) => !a || Number(b.timestamp) > Number(a.timestamp) ? b : a, null)
		const live = data.realtime === true || (data.realtime !== false && !options.oxygenHistory)
		// Oxygen history contains hourly slots, not the precise live measurement time.
		const fields = live ? (options.oxygenLiveMeasurement || measurementUploadFields(Date.now())) : null
		return { ...data, bpw6TimeNormalized:true, dataarray:data.dataarray.map(item => {
			if (live && item === latest) return { ...item, wireTimestamp:item.timestamp,
				rawTime:bpw6DeviceWallTime(item.timestamp), timestamp:fields.time, liveMeasurement:fields, bpw6TimeNormalized:true }
			return normalizeVital(item, keys, false)
		}) }
	}
	return data
}
