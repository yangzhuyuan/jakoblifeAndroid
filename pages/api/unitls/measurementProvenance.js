import { getDeviceTimeZone } from './timezone.js'
import { measurementClock, measurementTimestamp, resolvePhoneMeasurementTime, measurementUploadFields, formatMeasurementTime } from './measurementTime.js'

function read(storage, key, fallback) {
	try { return storage.getStorageSync(key) || fallback } catch (e) { return fallback }
}

// Clock intervals contain no readings or account data. They belong to the physical device.
export function recordDeviceClock(deviceKey, at = Date.now(), timezone = getDeviceTimeZone(), storage = uni) {
	if (!deviceKey || !timezone) return
	const key = 'deviceMeasurementClocks:' + encodeURIComponent(deviceKey)
	const seconds = measurementTimestamp(at)
	if (!Number.isFinite(seconds)) return
	const saved = read(storage, key, [])
	const clocks = Array.isArray(saved) ? saved.slice() : []
	if (clocks.length && clocks[clocks.length - 1].timezone === timezone) return
	clocks.push({ at: seconds, timezone })
	clocks.sort((a, b) => a.at - b.at)
	try { storage.setStorageSync(key, clocks) } catch (e) { console.warn('Device clock provenance persistence failed', e) }
}

// A timezone-less offline reading must match a known device-clock interval.
// Do not reinterpret it in the timezone of the phone doing the later sync.
export function resolveHistoricalMeasurement(value, deviceKeys, storage = uni) {
	const keys = (Array.isArray(deviceKeys) ? deviceKeys : [deviceKeys]).filter(Boolean)
	const absolute = measurementTimestamp(value)
	const matches = new Map()
	for (const deviceKey of keys) {
		if (Number.isFinite(absolute)) {
			const fields = measurementUploadFields(absolute, '', deviceKey)
			if (fields.measurementTimezone) return fields
		}
		const clocks = read(storage, 'deviceMeasurementClocks:' + encodeURIComponent(deviceKey), [])
		if (!Array.isArray(clocks)) continue
		clocks.forEach((clock, index) => {
			const candidates = Number.isFinite(absolute) ? [absolute] : resolvePhoneMeasurementTime(value, measurementClock(clock.timezone)).candidates
			for (const time of candidates) {
				if (time >= clock.at && time < (clocks[index + 1] ? clocks[index + 1].at : Infinity)) {
					matches.set(time + '|' + clock.timezone, {time, timezone:clock.timezone})
				}
			}
		})
	}
	if (matches.size === 1) {
		const match = [...matches.values()][0]
		return measurementUploadFields(match.time, match.timezone, keys[0])
	}
	// The instant remains valid for absolute values, but its original region is unknown.
	// Keep an empty region rather than falsely recording the sync location as the origin.
	return Number.isFinite(absolute) ? measurementUploadFields(absolute, '', keys[0]) : null
}

// Preserve unresolved records under the current account. They are never sent with a guessed time.
export function retainPendingMeasurement(record, storage = uni) {
	const user = read(storage, 'userid', '')
	if (!user) return false
	const key = 'pendingMeasurementTimezone:' + user
	const saved = read(storage, key, [])
	const records = Array.isArray(saved) ? saved.slice() : []
	const parts = [record.deviceSn, record.mac, record.rawTime, record.slaveData]
	if (record.baseUrl) parts.push(record.baseUrl)
	const identity = JSON.stringify(parts)
	if (!records.some(row => row.identity === identity)) {
		records.push({ ...record, identity })
		try { storage.setStorageSync(key, records) } catch (e) { console.warn('Unresolved measurement could not be retained', e); return false }
	}
	return true
}

// Guard raw device clocks before conversion/fallback, caching or posting a payload.
// Absolute timestamps and explicit offsets already disambiguate a repeated hour.
export function deferUncertainMeasurementTime(rawTime, record, storage = uni) {
	const result = resolvePhoneMeasurementTime(rawTime)
	if (result.status !== 'ambiguous' && result.status !== 'nonexistent') return null
	const retained = retainPendingMeasurement({ ...record, rawTime, timeStatus:result.status,
		candidateTimestamps:result.candidates, timezone:result.timezone }, storage)
	console.warn('Measurement clock falls in a DST transition; upload deferred', result.status)
	return { code:-2, measurementTimezonePending:true, timeStatus:result.status, retained }
}

// A live start event captures its instant and zone together, before transfer/upload can be delayed.
export function captureMeasurementStart(at = Date.now()) {
	const time = measurementTimestamp(at)
	return { ...measurementUploadFields(time, getDeviceTimeZone()), startTime:formatMeasurementTime(time) }
}

// PPG/ECG keep their original upload-time semantics. Snapshot the phone zone and
// instant together; network retries reuse the resulting payload unchanged.
export function captureWaveformUploadTime() {
	const time = measurementTimestamp(Date.now())
	const timezone = getDeviceTimeZone()
	return { ...measurementUploadFields(time, timezone), startTime:formatMeasurementTime(time, measurementClock(timezone)) }
}
