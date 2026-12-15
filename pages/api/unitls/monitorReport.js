import {
	getChinaTimeAllJSON,
	shiftCalendarDay,
	hasRetVarListPayload,
	getTimezoneSignature
} from './timezone.js'
import {
	measurementClock,
	parsePhoneMeasurementTime,
	parseServerMeasurementTime
} from './measurementTime.js'

// Share only requests still in flight. A later refresh must see newly uploaded
// readings; neither successful results nor missing batches are cached.
const pendingMonitorBatches = new Map()

function requestMonitorBatch(page, url, data, headers) {
	const key = JSON.stringify([url, headers.Authorization, data, getTimezoneSignature()])
	if (pendingMonitorBatches.has(key)) return pendingMonitorBatches.get(key)
	let request
	try {
		request = Promise.resolve(page.$post(url, data, headers))
	} catch (error) {
		request = Promise.reject(error)
	}
	const pending = request.then(response => {
		// Log once per network request, without dumping every BP reading.
		const rows = String(response && response.data && response.data.retVarList || '').split(';').filter(
			row => row.trim())
		let first = Infinity,
			last = -Infinity,
			firstRaw = '',
			lastRaw = ''
		for (const row of rows) {
			const rawTime = row.split(',')[0].trim()
			const time = parseServerMeasurementTime(rawTime)
			if (Number.isFinite(time)) {
				if (time < first) {
					first = time;
					firstRaw = rawTime
				}
				if (time > last) {
					last = time;
					lastRaw = rawTime
				}
			}
		}
		return response
	}).finally(() => {
		if (pendingMonitorBatches.get(key) === pending) pendingMonitorBatches.delete(key)
	})
	pendingMonitorBatches.set(key, pending)
	return pending
}

// Match the iOS monitoring reports: the API batches and unzoned TIME_MEASURE
// fields use Beijing time, while the displayed monitoring window is local.
export function localRangeToChinaQueryRange(startTime, endTime, clock = measurementClock()) {
	const start = parsePhoneMeasurementTime(startTime, clock)
	const end = parsePhoneMeasurementTime(endTime, clock)
	if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null
	return {
		start: getChinaTimeAllJSON(new Date(start * 1000)).YMDHMS,
		end: getChinaTimeAllJSON(new Date(end * 1000)).YMDHMS
	}
}

// Batch P spans Beijing (P-1) 06:00 through P 06:00. Include both batches
// at the shared endpoint, then remove overlapping readings after merging.
export function chinaProfDatesForLocalRange(startTime, endTime, clock = measurementClock()) {
	const range = localRangeToChinaQueryRange(startTime, endTime, clock)
	if (!range) return []
	const first = shiftCalendarDay(range.start.slice(0, 10), range.start.slice(11) > '06:00:00' ? 1 : 0)
	const last = shiftCalendarDay(range.end.slice(0, 10), range.end.slice(11) >= '06:00:00' ? 1 : 0)
	const dates = []
	for (let day = first; day <= last; day = shiftCalendarDay(day, 1)) dates.push(day)
	return dates
}

function monitorBatchError(profDate, response) {
	const code = response && response.code != null ? response.code : ''
	const message = String(response && (response.msg || response.message || response.errMsg) || 'Empty response').slice(
		0, 300)
	const error = new Error(
		`Monitoring report batch unavailable: ${profDate}; code=${code || 'unknown'}; message=${message}`)
	error.batch = {
		profDate,
		code,
		message
	}
	return error
}

function isEmptyMonitorBatch(response) {
	// Only an explicit no-data response is empty. Generic 500s, missing batches,
	// authentication errors and network failures must remain distinguishable.
	// get_retVarList also returns { code: 500, msg: '数据不存在' } for empty batches.
	if (!response || [401, 403].includes(Number(response.code))) return false
	const message = String(response.msg || response.message || '').trim()
	return /^(数据不存在|暂无(?:报告)?数据|无(?:报告)?数据|未查询到(?:相关|报告)?数据|没有(?:查询到)?(?:相关|报告)?数据|no data(?: found| available)?)[。.!！]?$/i
		.test(message)
}

export function fetchMonitorReportBatches(page, dates, options = {}) {
	const userId = uni.getStorageSync('userid'),
		token = uni.getStorageSync('token')
	const url = page.$url_APP_IP + '/prod-api/device_app/get_retVarList'
	const filterVarList = options.filterVarList || page.filterVarList
	// 所有报告统一提交零点格式；兼容入口传入日期或已带零点的批次。
	const batchDates = [...new Set(dates.map(date => String(date).trim().slice(0, 10)))]
	const fetchBatch = profYmd => requestMonitorBatch(page, url, {
		userId,
		profDate: profYmd + ' 00:00:00',
		filterVarList,
		retVarList: 'TIME_MEASURE,JLvOPRvJL01vSBP,JLvOPRvJL01vDBP,JLvOPRvJL01vHR'
	}, {
		'Authorization': 'Bearer ' + token,
		'content-type': 'application/x-www-form-urlencoded'
	}).then(res => {
		console.log("血压报告明细传参", {
			"userId": userId,
			"profDate": profYmd + ' 00:00:00',
			"filterVarList": filterVarList,
			"retVarList": 'TIME_MEASURE,JLvOPRvJL01vSBP,JLvOPRvJL01vDBP,JLvOPRvJL01vHR',
		})

		console.log("报告血压血压明细", res)
		if (options.onBatchResult) options.onBatchResult({
			profDate: profYmd,
			empty: isEmptyMonitorBatch(res),
			available: !!(res && Number(res.code) === 200 && res.data && res.data.retVarList != null)
		})
		if (res && Number(res.code) === 200) {
			return hasRetVarListPayload({
				...res,
				code: 200
			}) ? String(res.data.retVarList) : ''
		}
		if (isEmptyMonitorBatch(res)) return ''
		throw monitorBatchError(profYmd, res)
	}).catch(cause => {
		const error = cause && cause.batch ? cause : monitorBatchError(profYmd, cause)
		// Partial detail display is opt-in: the caller must visibly mark it and
		// withhold full-period statistics/export. Existing strict callers still fail.
		if (!options.onBatchFailure || [401, 403].includes(Number(error.batch.code))) throw error
		options.onBatchFailure(error.batch)
		return ''
	})
	if (!options.concurrency) return Promise.all(batchDates.map(fetchBatch)).then(parts => parts.filter(Boolean).join(
		';'))
	// Long continuous reports can span months. Bound in-flight requests and stop
	// queued work when the account, timezone, page or selected period changes.
	let cursor = 0,
		failed = false
	const parts = []
	const worker = async () => {
		while (!failed && cursor < batchDates.length && (!options.isCurrent || options.isCurrent())) {
			const index = cursor++
			try {
				parts[index] = await fetchBatch(batchDates[index])
			} catch (error) {
				failed = true;
				throw error
			}
		}
	}
	return Promise.all(Array.from({
			length: Math.min(options.concurrency, batchDates.length)
		}, worker))
		.then(() => parts.filter(Boolean).join(';'))
}

// The 1W API returns all seven days in a generated batch (confirmed contract).
// Plan by that coverage, never by the earliest/latest measurement in sparse data.
export async function fetchWeeklyMonitorReportBatches(page, dates, options = {}) {
	const days = [...new Set(dates)].sort()
	if (!days.length) return ''
	const covered = new Set(),
		requested = new Set(),
		emptyBatches = new Set(),
		parts = []
	let failed = false
	const covers = (batch, day) => day >= shiftCalendarDay(batch, -6) && day <= batch
	const current = () => !options.isCurrent || options.isCurrent()
	const fetchDates = async batchDates => {
		batchDates.forEach(day => requested.add(day))
		parts.push(await fetchMonitorReportBatches(page, batchDates, {
			...options,
			concurrency: 2,
			onBatchFailure: options.onBatchFailure ? failure => {
				failed = true
				options.onBatchFailure(failure)
			} : undefined,
			onBatchResult: result => {
				if (result.available) days.filter(day => covers(result.profDate, day))
					.forEach(day => covered.add(day))
				if (result.empty) emptyBatches.add(result.profDate)
				if (options.onBatchResult) options.onBatchResult(result)
			}
		}))
	}
	const last = days[days.length - 1]
	const initial = days.every(day => covers(last, day)) ? [last] : [shiftCalendarDay(last, -1), last]
	if (!current()) return ''
	await fetchDates(initial)
	while (current() && !failed) {
		// A missing batch is not proof of zero readings. Look for older generated
		// batches only when they can supply an as-yet-uncovered part of the window.
		const next = days.slice().reverse().find(batch => !requested.has(batch) &&
			days.some(day => !covered.has(day) && covers(batch, day)))
		if (!next) break
		await fetchDates([next])
	}
	// Match iOS: an explicit no-data response is an empty result, not a load
	// failure. Keep fallback above so older generated weeks can still supply rows.
	// A malformed success without report data still does not prove coverage.
	if (current() && !failed) {
		for (const day of days.filter(day => !covered.has(day) && !emptyBatches.has(day))) {
			const error = monitorBatchError(day, {
				code: 'INCOMPLETE_COVERAGE',
				msg: 'No generated weekly batch covers this date'
			})
			if (!options.onBatchFailure) throw error
			options.onBatchFailure(error.batch)
		}
	}
	return parts.filter(Boolean).join(';')
}

// Report details/exports retain the API's clock text, including seconds,
// in every phone timezone. Report-date selection still uses the phone clock.
export function reportDetailTime(value) {
	const detailTime = String(value == null ? '' : value).trim()
	const parts = /^(\d{4}[-/]\d{1,2}[-/]\d{1,2})(?:[ T](.*))?$/.exec(detailTime)
	return {
		detailTime,
		detailDate: parts ? parts[1] : '',
		detailClock: parts ? parts[2] || '' : detailTime
	}
}

export function reportMeasurementTime(value) {
	const detail = reportDetailTime(value)
	const timestamp = parseServerMeasurementTime(value) * 1000
	if (!Number.isFinite(timestamp)) return {
		...detail,
		timestamp,
		fullTime: ''
	}
	// Normalize calendar fields for filtering/classification without shifting
	// the returned clock. Absolute timestamps still identify and sort readings.
	const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(String(value).trim())
	let fullTime = ''
	if (match) {
		const [, y, m, d, h, min, sec = '00'] = match
		fullTime = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')} ${h.padStart(2, '0')}:${min}:${sec}`
	} else if (Number.isFinite(timestamp)) {
		// Legacy Unix values have no calendar fields: use the API's Beijing
		// clock, consistently in every phone zone, rather than the phone clock.
		fullTime = getChinaTimeAllJSON(new Date(timestamp)).YMDHMS
	}
	return {
		...detail,
		timestamp,
		fullTime
	}
}

// Query batches covering the returned calendar clocks. Changing the phone zone
// may select another report date, but must not shift this already-selected range.
export function reportProfDatesForRange(startTime, endTime) {
	const start = reportMeasurementTime(startTime).fullTime
	const end = reportMeasurementTime(endTime).fullTime
	if (!start || !end || end < start) return []
	let first = shiftCalendarDay(start.slice(0, 10), start.slice(11) >= '06:00:00' ? 1 : 0)
	const last = shiftCalendarDay(end.slice(0, 10), end.slice(11) > '06:00:00' ? 1 : 0)
	// A single 06:00 reading belongs to the batch ending at that boundary.
	if (first > last) first = last
	const dates = []
	for (let day = first; day <= last; day = shiftCalendarDay(day, 1)) dates.push(day)
	return dates
}

export function logMonitorReportSelection(label, range, parsedRows, retainedRows) {
	const excluded = parsedRows.filter(row => row.fullTime < range.startTime || row.fullTime > range.endTime)
}

export function parseMonitorReportRows(raw, range) {
	const start = range ? reportMeasurementTime(range.startTime).fullTime : ''
	const end = range ? reportMeasurementTime(range.endTime).fullTime : ''
	if (range && (!start || !end || end < start)) return []
	const valid = value => value !== '' && value != null && Number.isFinite(Number(value)) && Number(value) < 999999990
	const seen = new Set(),
		rows = []
	for (const line of String(raw || '').split(';').filter(Boolean)) {
		const parts = line.split(',').map(value => value.trim())
		if (parts.length < 4 || !valid(parts[1]) || !valid(parts[2])) continue
		const reportTime = reportMeasurementTime(parts[0])
		const {
			timestamp,
			fullTime
		} = reportTime
		if (!Number.isFinite(timestamp) || !fullTime || (range && (fullTime < start || fullTime > end))) continue
		const key = JSON.stringify([timestamp, Number(parts[1]), Number(parts[2]), valid(parts[3]) ? Number(parts[3]) :
			null
		])
		if (seen.has(key)) continue
		seen.add(key)
		const time = fullTime.slice(11)
		rows.push({
			...reportTime,
			timestamp,
			fullTime,
			date: fullTime.slice(0, 10),
			time,
			systolic: Number(parts[1]),
			diastolic: Number(parts[2]),
			heartRate: valid(parts[3]) ? Number(parts[3]) : null,
			period: time >= '06:00:00' && time < '21:30:00' ? 'day' : 'night'
		})
	}
	return rows.sort((a, b) => a.timestamp - b.timestamp)
}
