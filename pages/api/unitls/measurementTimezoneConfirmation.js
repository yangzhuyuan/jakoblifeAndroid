import { getDeviceTimeZone, getDeviceTimezoneChange } from './timezone.js'
import { measurementClock, measurementTimestamp, measurementUploadFields, resolvePhoneMeasurementTime, formatMeasurementTime } from './measurementTime.js'
import { resolveHistoricalMeasurement, retainPendingMeasurement } from './measurementProvenance.js'

function read(storage, key, fallback) {
	try { return storage.getStorageSync(key) || fallback } catch (e) { return fallback }
}
function pendingKey(user) { return 'pendingMeasurementTimezone:' + user }
function confirmedKey(user, baseUrl) { return 'confirmedMeasurementTimezone:' + JSON.stringify([user, baseUrl]) }
function handledChangeKey(user, baseUrl, record) {
	return 'handledMeasurementTimezoneChange:' + JSON.stringify([user, baseUrl, record.deviceSn || record.mac])
}
function sameTimezoneChange(first, second) {
	return !!first && !!second && first.revision === second.revision &&
		first.current === second.current && first.previous === second.previous
}
function measurementValue(value) { return value !== '' && value != null && Number.isFinite(Number(value)) ? String(Number(value)) : String(value) }
function summaryIdentity(record) {
	return record.summaryDay ? 'daily|' + JSON.stringify([record.deviceSn || record.mac, record.deviceTypeId,
		record.summaryDay, Object.keys(record.slaveData || {}).sort()]) : ''
}
function recordReceipt(record, confirmed) {
	const summary = summaryIdentity(record)
	if (summary) {
		const latest = confirmed[summary]
		return latest && latest.identity === uploadIdentity(record) ? latest.measurement : null
	}
	return confirmed[uploadIdentity(record)] || confirmed[historicalMeasurementIdentity(record)] || null
}
export function historicalMeasurementIdentity(record) {
	return JSON.stringify([record.deviceSn, record.mac, record.rawTime, record.slaveData])
}
function uploadIdentity(record, time = record.rawTime) {
	const absolute = measurementTimestamp(time)
	let clock = Number.isFinite(absolute) ? absolute : String(time || '').trim().replace(/\//g, '-').replace('T', ' ')
	// Daily totals are identified by device date/value, independent of sync time.
	// Keep the old date key so successful midnight-version totals are not sent twice.
	if (record.bpw6 && record.summaryDay) clock = record.summaryDay + ' 00:00:00'
	const wall = /^(\d{4})-(\d{1,2})-(\d{1,2}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(clock))
	if (wall) clock = wall[1] + '-' + wall[2].padStart(2, '0') + '-' + wall[3].padStart(2, '0') + ' ' + wall[4].padStart(2, '0') + ':' + wall[5] + ':' + (wall[6] || '00')
	const values = Object.keys(record.slaveData || {}).sort().map(key => [key, measurementValue(record.slaveData[key])])
	return JSON.stringify([record.deviceSn || record.mac, String(record.deviceTypeId), clock, values])
}
// Only explicitly prepared, immutable query snapshots are indexed. Ordinary
// mutable callers keep the original scan so changed server values remain visible.
const serverHistoryIndexes = new WeakMap()
function detailMeasurementTime(detail) {
	return [detail.displayMeasuredAt, detail.measured_at_utc, detail.measuredAt, detail.timestamp, detail.time]
		.map(measurementTimestamp).find(Number.isFinite)
}
export function prepareMeasurementHistory(response) {
	if (!response || !Array.isArray(response.data)) return response
	const data = response.data.map(row => {
		if (!row || typeof row !== 'object') return row
		let object = row.object
		if (object && typeof object === 'object') object = Object.freeze({ ...object,
			...(Array.isArray(object.details) ? {details:Object.freeze(object.details.map(detail =>
				detail && typeof detail === 'object' ? Object.freeze({...detail}) : detail))} : {}) })
		const snapshot = Object.freeze({...row, object}), byTime = new Map()
		try { if (typeof object === 'string') object = JSON.parse(object) } catch (e) { object = null }
		for (const detail of object && Array.isArray(object.details) ? object.details : []) {
			if (!detail || typeof detail !== 'object') continue
			const time = detailMeasurementTime(detail)
			if (!Number.isFinite(time)) continue
			if (!byTime.has(time)) byTime.set(time, [])
			byTime.get(time).push(detail)
		}
		serverHistoryIndexes.set(snapshot, byTime)
		return snapshot
	})
	// Deduplication data is not UI state. Avoid Vue walking thousands of records.
	return Object.freeze({...response, data:Object.freeze(data)})
}
export function historyMeasurementExists(record, fields, rows) {
	return Array.isArray(rows) && rows.some(row => {
		// Never let another device's reading suppress this device's backfill.
		if (!row || !row.deviceSn || String(row.deviceSn) !== String(record.deviceSn)) return false
		const index = serverHistoryIndexes.get(row)
		if (index) return (index.get(Number(fields.time)) || []).some(detail => Object.keys(record.slaveData).every(key =>
			detail[key] != null && measurementValue(detail[key]) === measurementValue(record.slaveData[key])))
		let object = row.object
		try { if (typeof object === 'string') object = JSON.parse(object) } catch (e) { return false }
		return object && Array.isArray(object.details) && object.details.some(detail => {
			if (!detail || typeof detail !== 'object') return false
			const absolute = detailMeasurementTime(detail)
			return absolute === Number(fields.time) && Object.keys(record.slaveData).every(key =>
				detail[key] != null && measurementValue(detail[key]) === measurementValue(record.slaveData[key]))
		})
	})
}
export function confirmedHistoricalMeasurement(record, baseUrl, storage = uni) {
	const user = read(storage, 'userid', '')
	const confirmed = read(storage, confirmedKey(user, baseUrl), {})
	return user && recordReceipt(record, confirmed) || null
}
export function pendingHistoricalMeasurements(baseUrl, storage = uni) {
	const user = read(storage, 'userid', ''), records = read(storage, pendingKey(user), [])
	if (!user || !Array.isArray(records)) return []
	const confirmed = read(storage, confirmedKey(user, baseUrl), {})
	return records.filter(row => row && (!row.baseUrl || row.baseUrl === baseUrl) &&
		(row.uploadKind === 'watch-history' || row.uploadKind === 'peripheral-history' || (!row.uploadKind && row.deviceTypeId === '2' &&
			row.slaveData && row.slaveData.highPressure != null && row.slaveData.lowPressure != null)) &&
		!recordReceipt(row, confirmed))
}
export function historicalTimezoneChoices(record, storage = uni, current = getDeviceTimeZone()) {
	const change = getDeviceTimezoneChange(storage, current)
	const choices = current ? [{ kind: 'current', zone: current }] : []
	if (change) choices.push({ kind: 'previous', zone: change.previous })
	return choices
}

const uploads = new Map()
const coveredHeartRates = new Map()
function pairedHeartRate(record) {
	const data = record.slaveData || {}
	if (data.highPressure == null || data.lowPressure == null || data.heartrate == null) return null
	return { ...record, rawTime: record.companionRawTime || record.rawTime, slaveData: { heartrate: data.heartrate } }
}
function confirmationClock(zone) {
	const clock = measurementClock(zone)
	let nativeZone
	return { zone, offset(ms) {
		const offset = clock.offset(ms)
		if (Number.isFinite(offset)) return offset
		// Older Android WebViews may lack Intl data for the previously saved region.
		// #ifdef APP-PLUS
		try {
			if (plus.os.name === 'Android') {
				if (!nativeZone) nativeZone = plus.android.importClass('java.util.TimeZone').getTimeZone(zone)
				if (nativeZone.getID() === zone) return Math.round(nativeZone.getOffset(ms) / 60000)
			}
		} catch (e) {}
		// #endif
		return NaN
	} }
}
function selectedFields(record, zone, clock = confirmationClock(zone)) {
	const result = resolvePhoneMeasurementTime(record.rawTime, clock)
	return result.status === 'exact' ? { time:result.candidates[0], measurementTs:result.candidates[0], measurementTimezone:zone } : null
}

// A batch choice is persisted per raw record, never as a device-wide default.
// This also lets sequential history uploaders review their whole received batch first.
async function requestHistoricalTimezoneFields(record, choices, options, current, change) {
	const { baseUrl, storage = uni, chooseTimezone, serverRows = () => [] } = options
	const user = read(storage, 'userid', ''), id = uploadIdentity(record)
	const receipts = read(storage, confirmedKey(user, baseUrl), {})
	const pending = read(storage, pendingKey(user), [])
	const savedRows = Array.isArray(pending) ? pending : []
	const savedById = new Map(savedRows.filter(row => !row.baseUrl || row.baseUrl === baseUrl).map(row => [uploadIdentity(row), row]))
	const clocks = new Map(choices.map(choice => [choice.zone, confirmationClock(choice.zone)]))
	const server = serverRows()
	const batch = typeof options.historyRecords === 'function' ? options.historyRecords() : options.historyRecords
	const candidates = [], seen = new Set()
	for (const row of [record, ...(Array.isArray(batch) ? batch : [])]) {
		if (!row || row.liveMeasurement || (row.baseUrl && row.baseUrl !== baseUrl) ||
			(row.deviceSn || row.mac) !== (record.deviceSn || record.mac)) continue
		const key = uploadIdentity(row)
		if (seen.has(key)) continue
		seen.add(key)
		const receipt = key === id && options.revalidateReceipt ? null : recordReceipt(row, receipts)
		if (receipt) { if (key === id) return receipt; continue }
		const saved = savedById.get(key)
		if (saved && saved.confirmedMeasurement && saved.confirmedMeasurement.measurementTimezone) {
			if (key === id) return saved.confirmedMeasurement
			continue
		}
		const timezoneTimes = {}
		for (const choice of choices) timezoneTimes[choice.zone] = selectedFields(row, choice.zone, clocks.get(choice.zone))
		// A server match under either candidate zone is already uploaded, not a new choice.
		const existing = Object.values(timezoneTimes).find(fields => fields && historyMeasurementExists(row, fields, server))
		if (existing) { if (key === id) return existing; continue }
		candidates.push({ ...row, selectionId:key, timezoneTimes,
			displayTime:Number.isFinite(measurementTimestamp(row.rawTime)) ? formatMeasurementTime(row.rawTime, clocks.get(choices[0].zone)) : String(row.rawTime) })
	}
	if (!candidates.length || !current()) return null
	// Save all received rows before waiting for the user, including later rows in a serial loop.
	const additions = candidates.filter(row => !savedById.has(row.selectionId))
	const plainRecord = row => {
		const { selectionId, timezoneTimes, displayTime, ...value } = row
		return { ...value, identity:selectionId, baseUrl, uploadKind:row.uploadKind || record.uploadKind || 'watch-history' }
	}
	if (additions.length) storage.setStorageSync(pendingKey(user), savedRows.concat(additions.map(plainRecord)))
	if (typeof chooseTimezone !== 'function') return null
	const answer = await chooseTimezone(record, choices, candidates)
	if (!answer || !current()) return null
	if (!sameTimezoneChange(change, getDeviceTimezoneChange(storage))) return null
	if (!candidates.every(row => choices.some(choice => choice.zone ===
		(typeof answer === 'string' ? answer : answer[row.selectionId])))) return null
	const latest = read(storage, pendingKey(user), []), confirmed = read(storage, confirmedKey(user, baseUrl), {})
	// Another sync can finish while the dialog is open. Recheck both candidate
	// instants before applying a different zone (including Cancel -> phone zone).
	const refreshedServer = serverRows()
	const assignments = new Map(), companions = []
	const scope = JSON.stringify([user, read(storage, 'token', ''), baseUrl, options.endpoint])
	for (const row of candidates) {
		const existing = Object.values(row.timezoneTimes).find(fields => fields && historyMeasurementExists(row, fields, refreshedServer))
		const zone = existing ? existing.measurementTimezone : typeof answer === 'string' ? answer : answer[row.selectionId]
		if (!choices.some(choice => choice.zone === zone) || !row.timezoneTimes[zone]) continue
		if ((row.selectionId === id && options.revalidateReceipt) || !recordReceipt(row, confirmed)) assignments.set(row.selectionId, row.timezoneTimes[zone])
		// An HR callback already waiting on this BP belongs to the same measurement.
		// If BP fails, keep that companion's own clock in the chosen zone for its retry.
		const companion = pairedHeartRate(row), companionId = companion && uploadIdentity(companion)
		if (companion && uploads.has(scope + '|raw|' + companionId) && !recordReceipt(companion, confirmed)) {
			const fields = selectedFields(companion, zone, clocks.get(zone))
			if (fields) { assignments.set(companionId, fields); companions.push(plainRecord({...companion,selectionId:companionId})) }
		}
	}
	const all = Array.isArray(latest) ? latest.slice() : []
	for (const row of companions) if (!all.some(item => (!item.baseUrl || item.baseUrl === baseUrl) && uploadIdentity(item) === uploadIdentity(row))) all.push(row)
	const next = all.map(row => {
		const fields = (!row.baseUrl || row.baseUrl === baseUrl) && assignments.get(uploadIdentity(row))
		return fields && !(row.confirmedMeasurement && row.confirmedMeasurement.measurementTimezone) ? { ...row, confirmedMeasurement:fields } : row
	})
	if (assignments.size) storage.setStorageSync(pendingKey(user), next)
	// Confirm/cancel acknowledges this occurrence for this account/device only.
	// A later trip has another revision even if the pair of regions is the same.
	storage.setStorageSync(handledChangeKey(user, baseUrl, record), change)
	const saved = next.find(row => (!row.baseUrl || row.baseUrl === baseUrl) && uploadIdentity(row) === id)
	return (!options.revalidateReceipt && recordReceipt(record, confirmed)) || saved && saved.confirmedMeasurement || null
}
// Called only by the existing history upload path, after its server/session deduplication.
// The prompt only assigns zones; it never starts a second uploader.
export async function uploadHistoricalMeasurement(record, options) {
	const startedAt = Date.now()
	let stage = 'deduplication'
	const { baseUrl, endpoint, post, liveMeasurement, serverRows = () => [], isCurrent = () => true, storage = uni } = options
	const user = read(storage, 'userid', ''), token = read(storage, 'token', '')
	const current = () => user && token && user === read(storage, 'userid', '') &&
		token === read(storage, 'token', '') && isCurrent()
	if (!current()) return { code: -2, measurementTimezonePending: true }
	const scope = JSON.stringify([user, token, baseUrl, endpoint])
	const identity = uploadIdentity(record), lock = scope + '|raw|' + identity
	if (uploads.has(lock)) return uploads.get(lock)
	const oxygenHistoryIdentity = record.bpw6 && record.historyRawTime &&
		Object.keys(record.slaveData).length === 1 && record.slaveData.oxygen != null ? uploadIdentity(record, record.historyRawTime) : ''
	const oxygenHistoryLock = oxygenHistoryIdentity && scope + '|raw|' + oxygenHistoryIdentity
	const companion = pairedHeartRate(record)
	const companionKey = companion && scope + '|raw|' + uploadIdentity(companion)
	const hrOnly = Object.keys(record.slaveData).length === 1 && record.slaveData.heartrate != null
	// BPW6 may replace a value in the same device slot. Only its successful server
	// recheck can invalidate an old receipt; keep the existing concurrent locks.
	const revalidateReceipt = hrOnly && options.revalidateReceipt === true
	const deferred = () => {
		if (!current()) return { code: -2, measurementTimezonePending: true, retained: false }
		const rows = read(storage, pendingKey(user), [])
		const exists = Array.isArray(rows) && rows.some(row => uploadIdentity(row) === identity && (!row.baseUrl || row.baseUrl === baseUrl))
		return { code: -2, measurementTimezonePending: true, retained: exists ||
			retainPendingMeasurement({ ...record, baseUrl, uploadKind: record.uploadKind || 'watch-history' }, storage) }
	}
	const completed = fields => ({ code: 200, duplicateSkipped: true, measurement: fields })
	const saveReceipt = fields => {
		const confirmed = read(storage, confirmedKey(user, baseUrl), {})
		const next = { ...confirmed }
		if (record.summaryDay) next[summaryIdentity(record)] = {identity, measurement:fields}
		else { next[identity] = fields; next[uploadIdentity(record, fields.time)] = fields }
		// The same live oxygen value can later reappear in the device's hourly history.
		if (oxygenHistoryIdentity) next[oxygenHistoryIdentity] = fields
		if (companion) {
			next[uploadIdentity(companion)] = fields
			next[uploadIdentity(companion, fields.time)] = fields
		}
		storage.setStorageSync(confirmedKey(user, baseUrl), next)
		const rows = read(storage, pendingKey(user), [])
		if (Array.isArray(rows)) storage.setStorageSync(pendingKey(user), rows.filter(row =>
			(row.baseUrl && row.baseUrl !== baseUrl) || (record.summaryDay && summaryIdentity(row) === summaryIdentity(record) ? false : !recordReceipt(row, next))))
	}
	const job = async () => {
		if (!current()) return deferred()
		const receipt = confirmedHistoricalMeasurement(record, baseUrl, storage)
		if (receipt && !revalidateReceipt) return completed(receipt)
		if (hrOnly && coveredHeartRates.has(lock)) {
			const paired = await coveredHeartRates.get(lock)
			if (!current()) return deferred()
			if (paired && paired.code === 200) { saveReceipt(paired.measurement); return completed(paired.measurement) }
		}
		const absolute = measurementTimestamp(record.rawTime)
		if (Number.isFinite(absolute)) {
			const known = { time: absolute, measurementTs: absolute, measurementTimezone: '' }
			if (historyMeasurementExists(record, known, serverRows())) { saveReceipt(known); return completed(known) }
		}
		const rows = read(storage, pendingKey(user), [])
		const saved = Array.isArray(rows) && rows.find(row => (!row.baseUrl || row.baseUrl === baseUrl) &&
			(uploadIdentity(row) === identity || (row.bpw6 && row.historyRawTime && uploadIdentity(row, row.historyRawTime) === identity)))
		const resetSummaryTime = record.bpw6 && record.summaryDay && record.summaryTimeMode === 'current' &&
			saved && saved.summaryTimeMode !== 'current'
		let fields = !resetSummaryTime && saved && saved.confirmedMeasurement || (revalidateReceipt && !liveMeasurement ? receipt : null)
		// Legacy pending payloads may have an instant but no original region.
		// They need confirmation too; only successful receipts may skip without a zone.
		if (fields && !String(fields.measurementTimezone || '').trim()) fields = null
		// A confirmed live result captures its own zone before asynchronous queries.
		// Reuse the same receipts/locks as backfill without applying a historical choice.
		if (!fields && liveMeasurement) {
			const time = measurementTimestamp(liveMeasurement.time)
			if (!Number.isFinite(time) || time !== measurementTimestamp(liveMeasurement.measurementTs) ||
				!String(liveMeasurement.measurementTimezone || '').trim()) return deferred()
			fields = { time, measurementTs:time, measurementTimezone:liveMeasurement.measurementTimezone }
		}
		// An absolute instant inside a recorded device-clock interval already has
		// a reliable original region. Preserve it just like a confirmed retry.
		if (!fields && Number.isFinite(absolute)) {
			const known = resolveHistoricalMeasurement(record.rawTime, [record.deviceSn, record.mac], storage)
			if (known && known.measurementTimezone) fields = known
		}
		if (!fields) {
			stage = 'timezone'
			const phoneZone = getDeviceTimeZone()
			if (!phoneZone) return deferred()
			const change = getDeviceTimezoneChange(storage, phoneZone)
			const handled = read(storage, handledChangeKey(user, baseUrl, record), null)
			if (change && !sameTimezoneChange(change, handled)) {
				const choices = historicalTimezoneChoices(record, storage, phoneZone)
				fields = await requestHistoricalTimezoneFields(record, choices, options, current, change)
			} else {
				// Acknowledging a change must not re-upload a server record that was
				// already stored using the previous zone in this same history batch.
				if (change) {
					const server = serverRows()
					const existing = [phoneZone, change.previous].map(zone => selectedFields(record, zone))
						.find(value => value && historyMeasurementExists(record, value, server))
					if (existing) { saveReceipt(existing); return completed(existing) }
				}
				fields = selectedFields(record, phoneZone)
			}
		}
		if (!fields || !String(fields.measurementTimezone || '').trim()) return deferred()
		if (!current()) return deferred()
		stage = 'deduplication'
		if (historyMeasurementExists(record, fields, serverRows())) { saveReceipt(fields); return completed(fields) }
		const instantIdentity = uploadIdentity(record, fields.time)
		const instantCoverageKey = scope + '|instant|' + instantIdentity
		if (hrOnly && coveredHeartRates.has(instantCoverageKey)) {
			const paired = await coveredHeartRates.get(instantCoverageKey)
			if (!current()) return deferred()
			if (paired && paired.code === 200) { saveReceipt(paired.measurement); return completed(paired.measurement) }
		}
		const receipts = read(storage, confirmedKey(user, baseUrl), {})
		if (!record.summaryDay && !revalidateReceipt && receipts[instantIdentity]) { saveReceipt(receipts[instantIdentity]); return completed(receipts[instantIdentity]) }
		const instantLock = scope + '|instant|' + instantIdentity
		if (uploads.has(instantLock)) {
			const response = await uploads.get(instantLock)
			if (current() && response && response.code === 200) { saveReceipt(fields); return completed(fields) }
			return response
		}
		// Persist the exact fields before sending: network retries must not reinterpret the clock.
		stage = 'storage'
		const pendingRecord = { ...record, baseUrl, uploadKind: record.uploadKind || 'watch-history', confirmedMeasurement: fields }
		const pending = read(storage, pendingKey(user), [])
		const others = Array.isArray(pending) ? pending.filter(row =>
			(row.baseUrl && row.baseUrl !== baseUrl) || (record.summaryDay ? summaryIdentity(row) !== summaryIdentity(record) : uploadIdentity(row) !== identity)) : []
		pendingRecord.identity = identity
		storage.setStorageSync(pendingKey(user), others.concat(pendingRecord))
		if (record.summaryDay) {
			// A changed daily total supersedes the old receipt even if this attempt fails.
			// Otherwise A -> failed B -> A would skip A and later retry the stale B.
			const next = { ...read(storage, confirmedKey(user, baseUrl), {}) }
			delete next[summaryIdentity(record)]
			storage.setStorageSync(confirmedKey(user, baseUrl), next)
		}
		if (revalidateReceipt) {
			// Once the server contradicts this receipt, a failed repair must stay
			// pending instead of being hidden by that same stale success next time.
			const next = { ...read(storage, confirmedKey(user, baseUrl), {}) }
			delete next[identity]
			delete next[instantIdentity]
			delete next[historicalMeasurementIdentity(record)]
			storage.setStorageSync(confirmedKey(user, baseUrl), next)
		}
		const payload = { deviceSn: record.deviceSn, mac: record.mac, deviceTypeId: record.deviceTypeId,
			slaveData: record.slaveData, ...fields }
		// Match the existing iOS/BPW1 device-ingestion contract for this endpoint.
		// Account/token checks above still scope local receipts, queues and in-flight work.
		const headers = { 'content-type': 'application/json;charset=UTF-8' }
		if (endpoint !== '/prod-api/jakoblife/fat_scale') headers.Authorization = 'Bearer ' + token
		stage = 'request'
		const send = Promise.resolve().then(() => current() ? post(baseUrl + endpoint, payload, headers) : deferred()).then(response => {
			if (!current()) return deferred()
			stage = 'receipt'
			if (response && response.code === 200) saveReceipt(fields)
			return response ? { ...response, measurement: fields } : { code: -3 }
		})
		uploads.set(instantLock, send)
		const instantCompanionKey = companion && scope + '|instant|' + uploadIdentity(companion, fields.time)
		if (instantCompanionKey) coveredHeartRates.set(instantCompanionKey, send)
		try {
			return await send
		} finally {
			if (uploads.get(instantLock) === send) uploads.delete(instantLock)
			if (instantCompanionKey && coveredHeartRates.get(instantCompanionKey) === send) coveredHeartRates.delete(instantCompanionKey)
		}
	}
	const promise = Promise.resolve().then(job).catch(error => {
		let retained = false
		try { retained = !!deferred().retained } catch (e) {}
		const failure = { code: -3, measurementUploadFailed: true, retained,
			stage, elapsedMs: Date.now() - startedAt,
			message: String(error && (error.errMsg || error.message || error.msg) || error || 'Unknown upload error').slice(0, 300) }
		if (error && error.statusCode != null) failure.statusCode = error.statusCode
		if (error && error.code != null) failure.serverCode = error.code
		// HBuilder truncates object previews; print the cause as separate short text lines.
		console.warn('[measurement-upload] failed stage=' + stage + ' HTTP=' + (failure.statusCode || '-') + ' serverCode=' + (failure.serverCode == null ? '-' : failure.serverCode) + ' elapsedMs=' + failure.elapsedMs)
		console.warn('[measurement-upload] message: ' + failure.message)
		return failure
	})
	uploads.set(lock, promise)
	if (oxygenHistoryLock && !uploads.has(oxygenHistoryLock)) uploads.set(oxygenHistoryLock, promise)
	if (companionKey) coveredHeartRates.set(companionKey, promise)
	try { return await promise } finally {
		if (uploads.get(lock) === promise) uploads.delete(lock)
		if (oxygenHistoryLock && uploads.get(oxygenHistoryLock) === promise) uploads.delete(oxygenHistoryLock)
		if (companionKey && coveredHeartRates.get(companionKey) === promise) coveredHeartRates.delete(companionKey)
	}
}

// Cuffs/scales share the same confirmation, receipts and retry fields as watches.
// A supplied device clock is never replaced by the sync phone's timezone.
export function uploadPeripheralMeasurement(page, data, rawTime) {
	const baseUrl = page.$url_APP_IP;
	const captured = data.confirmedMeasurement || data;
	const capturedTime = measurementTimestamp(captured.time);
	const capturedZone = String(captured.measurementTimezone || '').trim();
	const hasCaptured = Number.isFinite(capturedTime) && capturedTime === measurementTimestamp(captured.measurementTs) &&
		capturedZone && Number.isFinite(confirmationClock(capturedZone).offset(capturedTime * 1000));
	const known = hasCaptured ? captured : rawTime == null || rawTime === '' ? measurementUploadFields(Date.now()) :
		resolveHistoricalMeasurement(rawTime, [data.deviceSn, data.mac]);
	const record = { ...data, rawTime: rawTime == null || rawTime === '' ? known.time : rawTime,
		baseUrl, uploadKind: 'peripheral-history' };
	const options = {
		baseUrl, endpoint: page.$url_jakoblife_fat_scale,
		post: (...args) => page.$post(...args, {timeout:15000, errorDetails:true}),
		isCurrent: () => page.$url_APP_IP === baseUrl && !page._isDestroyed,
		chooseTimezone: (row, choices, records) => {
			const dialog = page.$refs && page.$refs.measurementTimezoneConfirm;
			return dialog ? dialog.request(records || row, choices) : Promise.resolve(null);
		}
	};
	return uploadHistoricalMeasurement(record, {
		...options, liveMeasurement: known && known.measurementTimezone ? known : null
	});
}

// Only already-confirmed failed requests retry on foreground/network recovery.
// Unresolved device clocks wait for the actual history-sync confirmation flow.
export async function retryPendingPeripheralMeasurements(page) {
	const baseUrl = page.$url_APP_IP, user = uni.getStorageSync('userid'), token = uni.getStorageSync('token');
	const rows = pendingHistoricalMeasurements(baseUrl).filter(row => row.uploadKind === 'peripheral-history' && row.confirmedMeasurement);
	for (const row of rows) {
		if (page._isDestroyed || page.$url_APP_IP !== baseUrl || uni.getStorageSync('userid') !== user || uni.getStorageSync('token') !== token) break;
		const result = await uploadPeripheralMeasurement(page, row, row.rawTime);
		if (result && result.code === 200 && !result.duplicateSkipped) page.scheduleHomeRefreshAfterHistoryUpload(row.deviceSn);
		if (result && result.measurementUploadFailed) break;
	}
}
