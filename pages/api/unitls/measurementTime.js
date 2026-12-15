import { getDeviceTimeZone, getDeviceTimezoneOffsetMinutes, getChinaTimeAllJSON } from './timezone.js'

// Unix timestamps identify an instant; never apply a second timezone shift to them.
export function measurementTimestamp(value) {
	if (value instanceof Date) return Math.floor(value.getTime() / 1000)
	if (value === null || value === undefined || value === '') return NaN
	const text = String(value).trim()
	if (/^\d{9,13}(?:\.\d+)?$/.test(text)) {
		const n = Number(text)
		return n > 0 ? Math.floor(n > 9999999999 ? n / 1000 : n) : NaN
	}
	if (/^\d{4}-\d{2}-\d{2}[ T].*(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
		return Math.floor(Date.parse(text.replace(' ', 'T')) / 1000)
	}
	return NaN
}

// Upload metadata must describe the same measurement as time, never the send time.
// Callers with recorded provenance can retain its zone when replaying a reading.
export function measurementUploadFields(time, measurementTimezone = getDeviceTimeZone(), deviceKey = '') {
	const measurementTs = measurementTimestamp(time)
	// Retain provenance when the same device reading is rebuilt after travel/restart.
	if (deviceKey && Number.isFinite(measurementTs) && typeof uni !== 'undefined') {
		const key = `measurementOrigin:${encodeURIComponent(deviceKey)}:${Math.floor(measurementTs / 86400)}`
		try {
			const saved = uni.getStorageSync(key)
			const origins = saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {}
			if (origins[measurementTs]) measurementTimezone = origins[measurementTs]
			else if (measurementTimezone) {
				origins[measurementTs] = measurementTimezone
				uni.setStorageSync(key, origins)
			}
		} catch (e) { console.warn('Measurement timezone persistence failed', e) }
	}
	return { time: measurementTs, measurementTs, measurementTimezone }
}

function wallMilliseconds(value) {
	const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(String(value || '').trim())
	if (!match || Number(match[4]) > 23) return NaN
	const [, y, mo, d, h, mi, s = '0'] = match
	const ms = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s), date = new Date(ms)
	return date.getUTCFullYear() === +y && date.getUTCMonth() === +mo - 1 && date.getUTCDate() === +d ? ms : NaN
}

let measurementFormatterZone = ''
let measurementFormatter = null

export function measurementClock(zone = getDeviceTimeZone()) {
	if (measurementFormatterZone !== zone || !measurementFormatter) {
		measurementFormatterZone = zone
		measurementFormatter = null
		try { measurementFormatter = new Intl.DateTimeFormat('en-GB', { timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' }) } catch (e) {}
	}
	const format = measurementFormatter
	const offset = ms => {
		if (format) {
			const parts = format.formatToParts(new Date(ms)), part = key => parts.find(p => p.type === key).value
			const wall = Date.UTC(+part('year'), +part('month') - 1, +part('day'), +part('hour') % 24, +part('minute'), +part('second'))
			return Math.round((wall - Math.floor(ms / 1000) * 1000) / 60000)
		}
		return getDeviceTimeZone() === zone ? getDeviceTimezoneOffsetMinutes(new Date(ms)) : NaN
	}
	return { zone, offset }
}

// Date strings from devices contain local calendar fields, not a UTC+8 timestamp.
// Use the offset at the measurement date (including DST), not today's offset.
export function resolvePhoneMeasurementTime(value, clock) {
	const absolute = measurementTimestamp(value)
	if (Number.isFinite(absolute)) return { status:'exact', candidates:[absolute], compatibleTime:absolute }
	const wall = wallMilliseconds(value)
	if (!Number.isFinite(wall)) return { status:'invalid', candidates:[], compatibleTime:NaN }
	clock = clock || measurementClock()
	const offsets = [...new Set([-36, 0, 36].map(h => clock.offset(wall + h * 3600000)))].filter(Number.isFinite)
	if (!offsets.length) return { status:'unavailable', candidates:[], compatibleTime:NaN }
	const candidates = offsets.map(offset => wall - offset * 60000)
	const exact = candidates.filter(ms => ms + clock.offset(ms) * 60000 === wall)
	return {
		status:exact.length === 1 ? 'exact' : (exact.length ? 'ambiguous' : 'nonexistent'),
		candidates:exact.map(ms => Math.floor(ms / 1000)).sort((a, b) => a - b),
		timezone:clock.zone,
		compatibleTime:Math.floor((exact.length ? Math.min(...exact) : Math.max(...candidates)) / 1000)
	}
}

export function parsePhoneMeasurementTime(value, clock) {
	// Preserve calendar/report parsing. Uploads must check the exact candidates first:
	// a repeated clock needs an offset; a skipped clock never identifies an instant.
	return resolvePhoneMeasurementTime(value, clock).compatibleTime
}

export function formatMeasurementTime(value, clock = measurementClock()) {
	const seconds = measurementTimestamp(value)
	if (!Number.isFinite(seconds)) return ''
	return new Date(seconds * 1000 + clock.offset(seconds * 1000) * 60000).toISOString().slice(0, 19).replace('T', ' ')
}

// Scope caches to one history calculation, not to the app session. The next
// batch reads the native zone again, while sorting/deduping this batch avoids
// thousands of repeated native bridge calls for the same timestamps.
export function createMeasurementTimeBatch() {
	const clock = measurementClock(), parsed = new Map(), formatted = new Map()
	return {
		parse(value) {
			if (!parsed.has(value)) parsed.set(value, parsePhoneMeasurementTime(value, clock))
			return parsed.get(value)
		},
		format(value) {
			if (!formatted.has(value)) formatted.set(value, formatMeasurementTime(value, clock))
			return formatted.get(value)
		}
	}
}

// Manual entry uses the submission clock, including seconds, on the selected day.
// Today's instant is already known, even during a repeated DST hour. Historical
// days use the native phone zone; never guess an ambiguous/nonexistent local time.
export function manualMeasurementTimestamp(selectedYmd = '', now = Date.now(), clock = measurementClock()) {
	const seconds = measurementTimestamp(now)
	if (!Number.isFinite(seconds) || !selectedYmd) return seconds
	if (!/^\d{4}-\d{2}-\d{2}$/.test(selectedYmd)) return NaN
	if (!Number.isFinite(clock.offset(seconds * 1000))) return NaN
	const localTime = formatMeasurementTime(seconds, clock)
	if (selectedYmd === localTime.slice(0, 10)) return seconds
	const resolved = resolvePhoneMeasurementTime(selectedYmd + localTime.slice(10), clock)
	return resolved.status === 'exact' ? resolved.candidates[0] : NaN
}

// Only server wall-clock strings are UTC+8. Numeric/offset-bearing values are absolute.
export function parseServerMeasurementTime(value) {
	const absolute = measurementTimestamp(value)
	return Number.isFinite(absolute) ? absolute : (wallMilliseconds(value) - 8 * 3600000) / 1000
}

export function measurementCardDate(value, empty = '-/-') {
	const text = String(value == null ? '' : value).trim()
	const md = /^(\d{1,2})[\/.-](\d{1,2})$/.exec(text)
	if (md) return md[1].padStart(2, '0') + '/' + md[2].padStart(2, '0')
	const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
	if (day) return day[2] + '/' + day[3]
	const local = formatMeasurementTime(parseServerMeasurementTime(value))
	return local ? local.slice(5, 10).replace('-', '/') : empty
}

// Keep complete card times locally, separately from server card-layout settings.
export function rememberHomeCardTime(card, value, storage = uni) {
	const user = storage.getStorageSync('userid'), at = parseServerMeasurementTime(value)
	if (!user || !card || !card.title || !Number.isFinite(at)) return
	const key = 'homeMeasurementCardTimes:' + user, saved = storage.getStorageSync(key)
	const times = saved && typeof saved === 'object' && !Array.isArray(saved) ? {...saved} : {}
	times[card.title] = {at,value:String(card.Step_number)}
	storage.setStorageSync(key, times)
}

export function homeCardTimestamp(card, storage = uni) {
	const user = storage.getStorageSync('userid')
	const times = user && storage.getStorageSync('homeMeasurementCardTimes:' + user)
	const record = times && card && times[card.title]
	return record && record.value === String(card.Step_number) ? measurementTimestamp(record.at) || 0 : 0
}

export function homeCardDate(card, storage = uni) {
	return measurementCardDate(homeCardTimestamp(card, storage), '')
}

function detailTimestamp(row, detail) {
	for (const value of [detail.displayMeasuredAt, detail.measured_at_utc, detail.measuredAt, detail.timestamp, detail.time]) {
		const at = measurementTimestamp(value)
		if (Number.isFinite(at)) return at
	}
	const time = String(detail.time || detail.dateTime || '')
	return parseServerMeasurementTime(/^\d{1,2}:/.test(time) ? String(row.dateTime || '').slice(0, 10) + ' ' + time : time)
}

function dailySummary(template, details) {
	const result = { ...template }
	const fields = new Set([...Object.keys(result).filter(k => k.endsWith('Avg')).map(k => k.slice(0, -3)),
		'highPressure', 'lowPressure', 'heartrate', 'oxygen', 'weight', 'bmi'])
	for (const field of fields) {
		const values = details.map(d => d[field]).filter(n => n !== '' && n != null && Number.isFinite(Number(n)) && Number(n) > 0).map(Number)
		if (values.length) result[field + 'Avg'] = Math.round(values.reduce((a, b) => a + b, 0) / values.length * 100) / 100
		else if (field + 'Avg' in result) result[field + 'Avg'] = null
	}
	return result
}

// Regroup the server's Beijing calendar buckets after formatting each actual instant.
// Keep timestamp/IDs unchanged: history deletion and upload deduplication use them.
export function localizeMeasurementHistory(rows, clock = measurementClock(), range = {}) {
	if (!Array.isArray(rows)) return rows
	const groups = new Map(), untouched = []
	for (const row of rows) {
		let object = row && row.object
		try { if (typeof object === 'string') object = JSON.parse(object) } catch (e) {}
		if (!object || !Array.isArray(object.details) || !object.details.length) { untouched.push(row); continue }
		for (const detail of object.details) {
			if (!detail) continue
			const at = detailTimestamp(row, detail), local = formatMeasurementTime(at, clock)
			if (Number.isFinite(at) && (at < range.startTime || at > range.endTime)) continue
			const day = local ? local.slice(0, 10) : row.dateTime
			const key = JSON.stringify([row.deviceSn, row.deviceId, row.modelName, row.slaveSn, row.dataType, day])
			if (!groups.has(key)) groups.set(key, { ...row, dateTime: day, object: { ...object, details: [] } })
			const value = local ? { ...detail, time: local.slice(11), dateTime: day,
				// The report must distinguish a converted API display clock from recorded metadata.
				displayMeasuredAt: at * 1000, displayTimezone: clock.zone } : { ...detail }
			groups.get(key).object.details.push(value)
		}
	}
	const result = [...groups.values()]
	for (const row of result) {
		row.object.details.sort((a, b) => detailTimestamp(row, b) - detailTimestamp(row, a))
		row.object.summary = dailySummary(row.object.summary, row.object.details)
	}
	const first = rows[0] && rows[0].dateTime, last = rows[rows.length - 1] && rows[rows.length - 1].dateTime
	const direction = first < last ? 1 : -1
	return result.concat(untouched).sort((a, b) => direction * String(a && a.dateTime || '').localeCompare(String(b && b.dateTime || '')))
}

// Scope adaptation to the measurement history endpoint. Other API contracts stay intact.
export function measurementRequestOptions(options, { preserveServerTime = false } = {}) {
	// Reports use the API calendar clocks for both their query and returned rows.
	if (preserveServerTime) return options
	if (!/\/device_app\/query_log_v2(?:\?|$)/.test(options.url || '') || !options.data) return options
	const clock = measurementClock()
	// Domestic requests/responses (including server summaries) remain byte-for-byte unchanged.
	if (clock.offset(Date.now()) === 480) return options
	const data = { ...options.data }, range = {}
	for (const key of ['startTime', 'endTime']) {
		// The export date picker sends calendar dates, while the history page sends clocks.
		const value = /^\d{4}-\d{2}-\d{2}$/.test(String(data[key] || ''))
			? data[key] + (key === 'startTime' ? ' 00:00:00' : ' 23:59:59') : data[key]
		const at = parsePhoneMeasurementTime(value, clock)
		if (Number.isFinite(at)) {
			range[key] = at
			data[key] = getChinaTimeAllJSON(new Date(at * 1000)).YMDHMS
		}
	}
	return { ...options, data, success(response) {
		const body = response && response.data
		const result = body && body.code === 200 && Array.isArray(body.data)
			? { ...response, data: { ...body, data: localizeMeasurementHistory(body.data, clock, range) } } : response
		if (options.success) options.success(result)
	} }
}

export function requestMeasurementHistory(options) {
	return uni.request(measurementRequestOptions(options))
}
