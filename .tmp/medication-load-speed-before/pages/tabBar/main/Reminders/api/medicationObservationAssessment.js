// 单日评估使用文档 1；多日汇总使用文档 2。两者共享数值分档，不共享结论条件。
import { reminderPhoneDate, reminderPhoneInstant } from './healthReminders.js'
import { analysisClockAt } from './medicationAnalysisV3.js'
const assessmentMean = rows => rows.length ? {
	sbp: rows.reduce((sum, row) => sum + row.sbp, 0) / rows.length,
	dbp: rows.reduce((sum, row) => sum + row.dbp, 0) / rows.length
} : null
const assessmentDate = value => [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value
	.getDate()).padStart(2, '0')].join('-')
const observationTarget = target => target && (target.source === 'doctor' || target.source === 'doctor_advice' && target
		.confirmedBy === 'user') && target.confirmed === true &&
	Number.isFinite(Number(target.sbp)) && Number.isFinite(Number(target.dbp)) && Number(target.sbp) > Number(target
		.dbp) && Number(target.dbp) > 0 ? {
		source: target.source,
		...(target.source === 'doctor_advice' ? {
			confirmedBy: 'user'
		} : {}),
		confirmed: true,
		sbp: Number(target.sbp),
		dbp: Number(target.dbp)
	} : {
		source: 'reference',
		sbp: 130,
		dbp: 80
	}

export function observationBPState(reading, target) {
	const {
		sbp,
		dbp
	} = reading, personal = observationTarget(target)
	const low = sbp < 90 || dbp < 60,
		severe = sbp >= 180 || dbp >= 120
	const nearLow = !low && (sbp < 100 || dbp < 65)
	const controlled = personal ? !low && !nearLow && !severe && sbp < personal.sbp && dbp < personal.dbp : null
	const high = !low && !nearLow && !controlled && (personal.source !== 'reference' || sbp >= 135 || dbp >= 85)
	const nearTarget = !low && !nearLow && !controlled && !high
	const band = low ? 'LOW' : severe ? 'SEVERE_HIGH' : nearLow ? 'NEAR_LOW' : sbp >= 160 || dbp >= 100 ?
		'MARKED_HIGH' :
		sbp >= 135 || dbp >= 85 ? 'HIGH' : sbp >= 130 || dbp >= 80 ? 'NEAR_TARGET' : 'TARGET'
	return {
		low,
		severe,
		nearLow,
		controlled,
		high,
		highAbnormal: sbp >= 135 || dbp >= 85,
		band,
		nearTarget,
		state: low ? 'LOW' : severe ? 'SEVERE_HIGH' : nearLow ? 'NEAR_LOW' : controlled ? 'TARGET' : nearTarget ?
			'NEAR_TARGET' : 'HIGH'
	}
}

// V2 的正值表示下降：药前 − 药后。方向相反且均已超出稳定档时不强行归类。
export function observationBPChange(before, after) {
	const sbp = before.sbp - after.sbp,
		dbp = before.dbp - after.dbp
	const down = sbp >= 5 || dbp >= 3,
		up = sbp <= -5 || dbp <= -3
	const state = down && up ? 'INCONSISTENT' : down ? (sbp >= 25 || dbp >= 15 ? 'LARGE_DROP' : sbp >= 10 || dbp >= 5 ?
			'CLEAR_DROP' : 'MILD_DROP') :
		up ? (sbp <= -10 || dbp <= -5 ? 'CLEAR_RISE' : 'MILD_RISE') : 'STABLE'
	// Displayed reduction stays pre minus post; document deltas are post minus pre.
	return {
		sbp,
		dbp,
		state,
		delta: {
			sbp: after.sbp - before.sbp,
			dbp: after.dbp - before.dbp
		}
	}
}
const observationClearDrop = change => ['CLEAR_DROP', 'LARGE_DROP'].includes(change.state)

export function observationPair(before, after, target) {
	const pre = observationBPState(before, target),
		post = observationBPState(after, target),
		change = observationBPChange(before, after)
	let conclusion = 'UNCLASSIFIED'
	if (pre.severe || post.severe) conclusion = 'SEVERE_HIGH'
	else if (post.low) conclusion = pre.low ? 'PERSISTENT_LOW' : 'LOW_RISK'
	else if (pre.low) conclusion = 'LOW_RISK'
	else if (post.nearLow && observationClearDrop(change)) conclusion = 'EXCESSIVE_DROP'
	else if (change.state === 'INCONSISTENT') conclusion = 'INCONSISTENT'
	else if (!observationTarget(target)) conclusion = 'TARGET_UNKNOWN'
	else if (pre.high && post.controlled && ['MILD_DROP', 'CLEAR_DROP', 'LARGE_DROP'].includes(change.state)) conclusion =
		'GOOD_RESPONSE'
	// 新版单日矩阵补充药后接近目标的下降结论，保留药后仍偏高的已有判定。
	else if (pre.high && (post.high || post.nearTarget) && observationClearDrop(change)) conclusion = 'INSUFFICIENT_CONTROL'
	else if (pre.high && (post.high || post.nearTarget) && change.state === 'MILD_DROP') conclusion = 'PARTIAL_RESPONSE'
	else if (pre.high && post.high && change.state === 'STABLE') conclusion = 'NO_CLEAR_RESPONSE'
	else if (pre.high && post.high && ['MILD_RISE', 'CLEAR_RISE'].includes(change.state)) conclusion = 'POOR_CONTROL'
	else if (pre.controlled && post.controlled && ['STABLE', 'MILD_DROP', 'CLEAR_DROP', 'LARGE_DROP'].includes(change.state)) conclusion = 'MAINTAINED'
	else if (pre.controlled && post.high && ['MILD_RISE', 'CLEAR_RISE'].includes(change.state)) conclusion =
		'ABNORMAL_RISE'
	return {
		matrix: 'single-day-v1',
		before,
		after,
		pre,
		post,
		change,
		conclusion
	}
}

export function observationMultiDay(daily) {
	const count = daily.length,
		countWhere = predicate => daily.filter(predicate).length
	const targetDays = countWhere(day => day.post.controlled === true)
	const bothTargetDays = countWhere(day => day.pre.controlled === true && day.post.controlled === true)
	const dropDays = countWhere(day => observationClearDrop(day.change))
	const riseDays = countWhere(day => day.change.state === 'CLEAR_RISE')
	const lowDays = countWhere(day => day.low),
		excessDays = countWhere(day => day.excessive)
	const majority = value => count > 0 && value * 5 >= count * 3
	let conclusion = 'UNCLASSIFIED'
	if (daily.some(day => day.severe)) conclusion = 'SEVERE_HIGH'
	else if (lowDays >= 2) conclusion = 'RECURRENT_LOW'
	else if (lowDays) conclusion = 'LOW_RISK'
	else if (excessDays) conclusion = 'EXCESSIVE_DROP'
	else if (!count) conclusion = 'INSUFFICIENT_DATA'
	// One paired day has usable statistics, but cannot establish a sustained trend.
	else if (count === 1) conclusion = 'SINGLE_DAY_OBSERVATION'
	else if (daily.some(day => day.post.controlled === null)) conclusion = 'TARGET_UNKNOWN'
	// 仅明确下降/上升交替或同日方向相反才判断不一致，不补造波动阈值。
	else if (dropDays && riseDays || daily.some(day => day.change.state === 'INCONSISTENT')) conclusion = 'UNSTABLE'
	else if (targetDays * 5 >= count * 4 && dropDays === count) conclusion = 'GOOD_RESPONSE_CONTROL'
	// V2 control-good threshold also applies to days with both readings in range.
	else if (targetDays * 5 >= count * 4 && bothTargetDays * 5 >= count * 4) conclusion =
		'SUSTAINED_CONTROL'
	else if (targetDays * 2 >= count && targetDays * 5 < count * 4 && majority(dropDays)) conclusion = 'PARTIAL_CONTROL'
	else if (targetDays * 2 < count && majority(dropDays)) conclusion = 'INSUFFICIENT_CONTROL'
	else if (targetDays * 2 < count && majority(riseDays)) conclusion = 'SUSTAINED_POOR'
	else if (targetDays * 2 < count && majority(countWhere(day => day.post.high && ['STABLE', 'MILD_DROP', 'MILD_RISE']
			.includes(day.change.state)))) conclusion = 'NO_CLEAR_RESPONSE'
	return {
		matrix: 'multi-day-v2',
		conclusion,
		targetDays,
		dropDays,
		riseDays,
		lowDays,
		postTargetRate: count && daily.every(day => day.post.controlled !== null) ? targetDays / count : null,
		responseRate: count ? dropDays / count : null,
		lowRate: count ? lowDays / count : null,
		riseRate: count ? riseDays / count : null
	}
}

function observationSource(row, queryAccountId = '') {
	const text = [row.source, row.mode].join(' ').toLowerCase()
	if (/\bai\b|ppg|estimat/.test(text)) return 'AI'
	// bpReaderDevice.js reserves this virtual SN for uploaded manual/photo entries.
	// Older query responses omit source metadata; do not label these as a physical cuff.
	if (/^10005[0-9]+CARM$/.test(row.device)) return 'ENTERED'
	if (/cuff|upper.?arm|oscillometric|airbag/.test(text)) return 'CUFF'
	// query_log_v2 may return account buckets without per-reading device metadata.
	// Only the exact account used by this query qualifies; never infer a device type.
	if (queryAccountId && row.device === String(queryAccountId) &&
		['', 'unknown'].includes(String(row.source || '').trim().toLowerCase())) return 'ACCOUNT'
	return 'UNKNOWN'
}

function observationEvaluableSource(kind) {
	return kind === 'CUFF' || kind === 'ENTERED' || kind === 'ACCOUNT'
}

function observationSymptoms(value) {
	// The endpoint supplies free text, not validated severity codes. Preserve actual
	// reported symptoms for review; do not turn missing data or explicit negatives into alerts.
	const values = Array.isArray(value) ? value : [value]
	return values.filter(item => typeof item === 'string').map(item => item.trim()).filter(item =>
		item && !/^(none|no|false|0|无|无症状|无不适|没有|لا|لا توجد أعراض|ninguno|ninguna|sin síntomas)$/i.test(item)).join('；')
}

function observationConfirmationDate(event, at) {
	if (Number.isFinite(event.recordedOffsetMinutes) && Math.abs(event.recordedOffsetMinutes) <= 14 * 60)
		return new Date(at + event.recordedOffsetMinutes * 60000).toISOString().slice(0, 10)
	if (event.recordedTimeZone) try {
		const parts = new Intl.DateTimeFormat('en-GB', {
			timeZone: event.recordedTimeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).formatToParts(new Date(at))
		return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key).value).join('-')
	} catch (error) {
		/* Older records may only have the occurrence's saved date. */
	}
	if (Number.isFinite(event.scheduledAt)) {
		const offset = (Date.parse(event.date + 'T' + event.time + ':00Z') - event.scheduledAt) / 60000
		if (Number.isInteger(offset) && Math.abs(offset) <= 14 * 60) return new Date(at + offset * 60000).toISOString()
			.slice(0, 10)
	}
	return /^\d{4}-\d{2}-\d{2}$/.test(event.date || '') ? event.date : assessmentDate(new Date(at))
}

function observationLatestEvents(history, now, kind) {
	const latest = new Map()
	for (const event of history) {
		if (!event || event.kind !== kind || !['completed', 'undone', 'snoozed', 'explicitly_missed', ...(kind ===
				'bp' ? ['measured'] : [])].includes(event.action) ||
			!Number.isFinite(event.at) || event.at <= 0 || event.at > now) continue
		if (kind === 'bp' && event.action === 'measured') {
			latest.set('measurement|' + (event.id || event.at), event)
			continue
		}
		for (const id of event.itemIds || []) {
			const key = [event.date, event.time, id].join('|'),
				previous = latest.get(key)
			if (!previous || previous.at < event.at) latest.set(key, event)
		}
	}
	return latest
}

function observationDoseConfirmed(event, now) {
	const at = event && (event.confirmedAt === undefined ? event.at : event.confirmedAt)
	return !!event && event.action === 'completed' && Number.isFinite(at) && at > 0 && at <= now
}

function observationConfirmationInVersion(event, context, now) {
	if (!observationDoseConfirmed(event, now)) return false
	const at = event.confirmedAt === undefined ? event.at : event.confirmedAt
	return at >= context.effectiveFrom && at < context.effectiveTo
}

function observationConfirmations(history, dates, now, kind = 'medication', displayTimezone = '') {
	const latest = observationLatestEvents(history, now, kind), confirmations = new Map()
	for (const event of latest.values()) {
		const at = kind === 'bp' ? (Number.isFinite(event.recordedAt) ? event.recordedAt : event.at) : event
			.confirmedAt === undefined ? event.at : event.confirmedAt
		if (!(event.action === 'completed' || kind === 'bp' && event.action === 'measured') || !Number.isFinite(at) ||
			at <= 0 || at > now) continue
		const displayClock = displayTimezone && analysisClockAt(at, displayTimezone)
		const date = displayClock ? displayClock.date : observationConfirmationDate(event, at)
		const actual = typeof event.actualAt === 'number' ? event.actualAt : Date.parse(event.actualAt)
		// Count a reminder time slot once, even when its medicines/items were
		// confirmed separately. Latest per-item actions above still handle undo.
		// Unscheduled BP measurements retain their exact recorded-time identity.
		const occurrence = observationWallTime(event.date, event.time)
		const key = event.action === 'measured' || !Number.isFinite(occurrence) ?
			'measurement|' + at : 'occurrence|' + occurrence
		if (!dates.includes(date)) continue
		const previous = confirmations.get(key)
		const confirmationBased = !(Number.isFinite(actual) && actual > 0 && actual <= now)
		confirmations.set(key, {
			// Use the earliest remaining confirmation for a stable daily count.
			at: previous && previous.at < at ? previous.at : at,
			date: previous && previous.at < at ? previous.date : date,
			confirmationBased: previous ? previous.confirmationBased && confirmationBased : confirmationBased
		})
	}
	return [...confirmations.values()]
}

// Calendar time is the clock saved with the measurement, not the viewing phone's
// timezone. This also allows the pre/post window to cross midnight after travel.
function observationWallTime(date, time) {
	const clock = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(time || '')
	if (!clock || Number(clock[1]) > 23 || Number(clock[2]) > 59 || Number(clock[3] || 0) > 59) return NaN
	return Date.parse(date + 'T' + clock.slice(1).map(value => String(value || 0).padStart(2, '0')).join(':') + 'Z')
}

function observationScheduledInstant(wall, row, cache) {
	const offset = Math.round((observationWallTime(row.date, row.time) - row.at) / 60000) * 60000
	const key = wall + '|' + (row.timezone || offset)
	if (cache.has(key)) return cache.get(key)
	let at = Number.isFinite(offset) && Math.abs(offset) <= 14 * 3600000 ? wall - offset : NaN
	if (row.timezone) try {
		const format = new Intl.DateTimeFormat('en-GB', {
			timeZone: row.timezone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
			hourCycle: 'h23'
		})
		const local = value => {
			const parts = format.formatToParts(new Date(value)),
				part = key => parts.find(item => item.type === key).value
			return Date.parse(['year', 'month', 'day'].map(part).join('-') + 'T' + ['hour', 'minute', 'second']
				.map(part).join(':') + 'Z')
		}
		// Check both sides of a DST transition. A repeated scheduled clock uses
		// its first occurrence; the confirmation click never moves that anchor.
		const candidates = [-36, 0, 36].map(hours => wall + hours * 3600000)
			.map(sample => wall - (local(sample) - sample))
		const exact = candidates.filter(candidate => local(candidate) === wall)
		at = exact.length ? Math.min(...exact) : Math.max(...candidates)
	} catch (error) {
		/* Older records retain their original offset fallback. */
	}
	cache.set(key, at)
	return at
}

export function buildMedicationObservationAssessment({
	readings = [],
	doses = [],
	schedule,
	scheduleVersions,
	history = [],
	bpHistory = [],
	bpHistoryStatus = 'ready',
	target,
	days = 1,
	startedAt = null,
	reminderBased = false,
	now = Date.now(),
	window,
	medicationStatus = 'taking',
	displayTimezone = '',
	queryAccountId = ''
} = {}) {
	if (![1, 3, 7].includes(days)) return null
	// Reminder reports select readings by dose time across all uploaded sources.
	// Keep source-specific analysis unchanged outside the reminder report.
	const sourceKind = row => reminderBased ? 'ALL' : observationSource(row, queryAccountId)
	const today = reminderPhoneDate(now)
	const last = window && window.end || today,
		first = new Date(last + 'T12:00:00')
	first.setDate(first.getDate() - days + 1)
	const dates = Array.from({
		length: days
	}, (_, index) => {
		const date = new Date(first);
		date.setDate(date.getDate() + index);
		return assessmentDate(date)
	})
	const scheduled = Array.isArray(schedule)
	const versionedSchedule = scheduled && Array.isArray(scheduleVersions) && scheduleVersions.length > 0
	const scheduleContexts = versionedSchedule ? scheduleVersions.map(version => ({
		items: version.items || [],
		effectiveFrom: reminderBased && version.legacy && !version.startedAt ? -Infinity : Date.parse(version.startedAt),
		effectiveTo: version.endedAt ? Date.parse(version.endedAt) : Infinity
	})).filter(context => (Number.isFinite(context.effectiveFrom) || reminderBased && context.effectiveFrom === -Infinity) &&
		context.effectiveTo > context.effectiveFrom) :
		[{items: schedule || []}]
	const scheduleTimeBasis = versionedSchedule ? 'effective_schedule' : 'current_schedule'
	const usable = readings.filter(row => row.observationEligible && row.reason !== 'CONFLICTING_DUPLICATE' &&
		Number.isFinite(row.at) && row.at <= now && Number.isFinite(row.sbp) && Number.isFinite(row.dbp) && row
		.sbp > row.dbp && row.dbp > 0)
	const valid = usable.filter(row => dates.includes(row.date))
	const confirmations = observationConfirmations(history, dates, now, 'medication', displayTimezone)
	const medicationEvents = observationLatestEvents(history, now, 'medication')
	// Reminder completion is an acknowledgement, not a blood-pressure reading or
	// evidence of a pre/post-dose pair. Never feed these counts into the matrix.
	const bpConfirmations = observationConfirmations(bpHistory, dates, now, 'bp', displayTimezone)
	const confirmationDays = dates.map(date => ({
		date,
		confirmedCount: confirmations.filter(item => item.date === date).length,
		confirmationTimeCount: confirmations.filter(item => item.date === date && item.confirmationBased)
			.length,
		bpConfirmedCount: bpConfirmations.filter(item => item.date === date).length
	}))
	const result = {
		version: 'V2.0-matrix-2026-11-26',
		days,
		dates,
		today,
		target: observationTarget(target),
		medicationStatus,
		confirmedCount: confirmations.length,
		confirmationTimeCount: confirmations.filter(item => item.confirmationBased).length,
		bpConfirmedCount: bpConfirmations.length,
		bpHistoryStatus,
		confirmationDays,
		groups: [],
		readingIds: [],
		risks: [],
		matchingWindowMinutes: 30,
		pairingWindow: {
			before: [-60, 0],
			after: [90, 150]
		},
		timeBasis: scheduled ? scheduleTimeBasis : 'confirmation'
	}
	// 单日报告保留原有窗口提示；多日报告还独立提示周期内的原始异常。
	const addRisk = row => {
		if (result.risks.some(risk => risk.id === row.id)) return
		const state = observationBPState(row, target),
			codes = []
		if (state.severe) codes.push('SEVERE_HIGH')
		if (state.low) codes.push('LOW')
		if (state.low && state.highAbnormal) codes.push('MIXED')
		if (codes.length) result.risks.push({
			id: row.id,
			date: row.date,
			time: row.time,
			sbp: row.sbp,
			dbp: row.dbp,
			kind: sourceKind(row),
			codes
		})
	}
	const episodes = new Map()
	// A local report date may contain a dose from an adjacent recorded date.
	const scheduleDates = displayTimezone ? Array.from({
		length: days + 4
	}, (_, index) => {
		const date = new Date(first);
		date.setDate(date.getDate() + index - 2);
		return assessmentDate(date)
	}) : dates
	// Bound work to this report even when years of time-edit snapshots are retained.
	// Any saved local zone lies within ±14 hours of these calendar dates.
	const earliestSchedule = observationWallTime(scheduleDates[0], '00:00') - 14 * 3600000
	const latestSchedule = observationWallTime(scheduleDates[scheduleDates.length - 1], '23:59:59') + 14 * 3600000
	const activeContexts = scheduleContexts.filter(context => !versionedSchedule ||
		context.effectiveTo > earliestSchedule && context.effectiveFrom <= latestSchedule ||
		reminderBased && [...medicationEvents.values()].some(event => scheduleDates.includes(event.date) &&
			observationConfirmationInVersion(event, context, now)))
	if (scheduled) for (const [contextIndex, context] of activeContexts.entries())
		for (const date of scheduleDates)
			for (const item of context.items) {
				if (!item.enabled || !(item.weekdays || []).includes(new Date(date + 'T12:00:00').getDay() || 7))
					continue
				const clinical = item.clinical || {}
				if (clinical.startAt && date < clinical.startAt || clinical.endAt && date > clinical.endAt) continue
				for (const time of item.times || []) {
					const at = observationWallTime(date, time),
						key = date + '|' + time + (versionedSchedule ? '|' + contextIndex : '')
					if (!Number.isFinite(at)) continue
					if (!episodes.has(key)) episodes.set(key, {
						id: key,
						date,
						time,
						at,
						...(versionedSchedule ? {effectiveFrom: context.effectiveFrom, effectiveTo: context.effectiveTo} : {}),
						actual: false,
						confirmed: false,
						itemIds: []
					})
					episodes.get(key).itemIds.push(item.id)
				}
			}
	if (scheduled) for (const episode of episodes.values()) {
		episode.confirmed = episode.itemIds.every(id =>
			observationDoseConfirmed(medicationEvents.get([episode.date, episode.time, id].join('|')), now))
		// Explicit backfills belong to the enabled snapshot in which they were
		// confirmed. Their scheduled dose time remains the blood-pressure anchor.
		episode.backfillConfirmed = reminderBased && versionedSchedule && episode.itemIds.every(id =>
			observationConfirmationInVersion(medicationEvents.get([episode.date, episode.time, id].join('|')), episode, now))
	}
	for (const dose of scheduled ? [] : doses) {
		if (dose.state === 'explicitly_missed' || !dates.includes(dose.date)) continue
		const actual = typeof dose.actualAt === 'number' ? dose.actualAt : Date.parse(dose.actualAt)
		const actualKnown = dose.state === 'confirmed' && Number.isFinite(actual) && actual > 0 && actual <= now
		const confirmationKnown = dose.state === 'confirmed' && Number.isFinite(dose.confirmedAt) && dose.confirmedAt >
			0 && dose.confirmedAt <= now
		const confirmed = actualKnown || confirmationKnown
		const at = actualKnown ? actual : confirmationKnown ? dose.confirmedAt : reminderPhoneInstant(dose.date, dose
			.time)
		if (!Number.isFinite(at) || at > now || startedAt && at < startedAt) continue
		const key = dose.date + '|' + at
		if (!episodes.has(key)) episodes.set(key, {
			id: key,
			date: dose.date,
			at,
			actual: true,
			confirmed: true,
			itemIds: []
		})
		const episode = episodes.get(key)
		episode.actual = episode.actual && actualKnown
		episode.confirmed = episode.confirmed && confirmed
		episode.itemIds.push(dose.id)
	}
	const sources = new Map()
	// Include adjacent-date candidates for windows crossing midnight; assignment below
	// decides report membership using the confirmed dose date, not a whole-day summary.
	for (const row of scheduled ? usable : valid) {
		const kind = sourceKind(row),
			key = reminderBased ? 'all-blood-pressure' : [row.device, row.source, kind].join('|')
		if (!sources.has(key)) sources.set(key, {
			id: key,
			device: reminderBased ? '' : row.device,
			kind,
			rows: []
		})
		sources.get(key).rows.push(row)
	}
	for (const group of sources.values()) {
		// Keep period measurements separate from selected dose windows. Missing or
		// ignored medication confirmations never create pairs, but do not erase BP readings.
		const periodRows = days > 1 && (reminderBased || observationEvaluableSource(group.kind)) ?
			group.rows.filter(row => dates.includes(row.date)) : []
		const regimenRows = group.rows.filter(row => reminderBased || !startedAt || row.at >= startedAt)
		const pairingRows = reminderBased ? regimenRows : scheduled ? usable.filter(row => row.device === group.device && row.source === group.rows[0]
			.source &&
			sourceKind(row) === group.kind && (reminderBased || !startedAt || row.at >= startedAt)) : regimenRows
		const slots = scheduled ? [] : [...episodes.values()].map(episode => ({
			...episode,
			before: [],
			after: []
		}))
		const scheduledSlots = new Map(),
			instantCache = new Map(),
			displayedEpisodes = new Map()
		const windowMatches = []
		for (const row of pairingRows) {
			const candidates = []
			for (const episode of scheduled ? episodes.values() : slots) {
				if (!episode.confirmed || medicationStatus !== 'taking') continue
				const clock = row.displayTimezone ? row.scheduleClock : row
				const at = scheduled ? clock ? observationScheduledInstant(episode.at, {
					...clock,
					at: row.at
				}, instantCache) : NaN : episode.at
				if (!Number.isFinite(at) || at > now) continue
				const backfilled = !!episode.backfillConfirmed && at < episode.effectiveFrom
				if (startedAt && at < startedAt && !backfilled) continue
				// Ordinary doses retain their effective snapshot even after an edit.
				// A confirmed backfill may precede the snapshot that recorded it.
				if (versionedSchedule && (at < episode.effectiveFrom || at >= episode.effectiveTo) && !backfilled) continue
				const displayClock = displayTimezone && analysisClockAt(at, displayTimezone)
				const date = displayClock ? displayClock.date : episode.date
				if (!dates.includes(date)) continue
				if (scheduled) displayedEpisodes.set(episode.id + '|' + at, {
					id: episode.id + '|' + at,
					date
				})
				for (const phase of ['before', 'after']) {
					const minutes = (row.at - at) / 60000
					// Each target has a ±30-minute window: dose−30 and dose+120.
					if (phase === 'before' ? minutes < -60 || minutes > 0 : minutes < 90 || minutes > 150) continue
					const distance = Math.abs(row.at - (at + (phase === 'before' ? -30 : 120) * 60000))
					if (distance <= 30 * 60000) candidates.push({
						episode,
						backfilled,
						at,
						date,
						phase,
						distance
					})
				}
			}
			// An originally effective snapshot wins over a later backfill of the
			// same dose, so edits cannot duplicate or invalidate an existing pair.
			const effectiveInstants = new Set(candidates.filter(value => !value.backfilled).map(value => value.at))
			const matches = candidates.filter(value => !value.backfilled || !effectiveInstants.has(value.at))
			matches.sort((a, b) => a.distance - b.distance)
			if (matches.length && (matches.length === 1 || matches[0].distance < matches[1].distance)) {
				const {
					episode,
					backfilled,
					at,
					date,
					phase,
					distance
				} = matches[0]
				windowMatches.push({row, date})
				let slot = episode
				if (scheduled) {
					const key = episode.id + '|' + at
					if (!scheduledSlots.has(key)) {
						const value = {
							...episode,
							backfilled,
							id: key,
							scheduleId: episode.id,
							date,
							at,
							before: [],
							after: []
						}
						scheduledSlots.set(key, value);
						slots.push(value)
					}
					slot = scheduledSlots.get(key)
				}
				const previous = slot[phase][0]
				// Prefer the target through +30 minutes; fall back to the preceding
				// half-hour. Within that side, use the nearest reading, never its BP value.
				const priority = row.at >= at + (phase === 'before' ? -30 : 120) * 60000 ? 0 : 1
				if (!previous || priority < slot[phase + 'Priority'] || priority === slot[phase + 'Priority'] &&
					(distance < slot[phase + 'Distance'] || distance === slot[phase + 'Distance'] &&
						(row.at < previous.at || row.at === previous.at && String(row.id) < String(previous.id)))) {
					slot[phase] = [row];
					slot[phase + 'Priority'] = priority;
					slot[phase + 'Distance'] = distance
				}
			}
		}
		// Dose counts, means and paired details use the nearest reading in each phase.
		// Period BP statistics and record-level safety warnings remain independent (V2 §5).
		const matched = slots.flatMap(slot => [...slot.before, ...slot.after].map(row => ({row, date: slot.date})))
		group.rows = matched.map(value => value.row)
		const includedRows = group.rows.filter(row => reminderBased || !startedAt || row.at >= startedAt)
		windowMatches.forEach(value => addRisk(value.row))
		periodRows.forEach(addRisk)
		for (const row of group.rows) if (!result.readingIds.includes(row.id)) result.readingIds.push(row.id)
		const pairs = slots.filter(slot => slot.before.length && slot.after.length).map(slot => ({
			id: slot.id,
			date: slot.date,
			actual: slot.actual,
			confirmed: slot.confirmed,
			...(slot.backfilled ? {backfilled: true} : {}),
			doseAt: slot.at,
			beforeAt: slot.before[0].at,
			afterAt: slot.after[0].at,
			beforeTime: slot.before[0].date + ' ' + slot.before[0].time,
			afterTime: slot.after[0].date + ' ' + slot.after[0].time,
				timeBasis: scheduled ? scheduleTimeBasis : slot.actual ? 'actual' : slot.confirmed ?
				'confirmation' : 'scheduled',
			itemIds: slot.itemIds,
			readingIds: [...slot.before, ...slot.after].map(row => row.id),
			low: slot.after.some(row => observationBPState(row, target).low),
			severe: [...slot.before, ...slot.after].some(row => observationBPState(row, target).severe),
			...observationPair(assessmentMean(slot.before), assessmentMean(slot.after), target)
		}))
		const knownSource = reminderBased || !!group.device && observationEvaluableSource(group.kind)
		const eligible = (reminderBased || !!startedAt) && medicationStatus === 'taking' && knownSource
		const verified = eligible ? pairs.filter(pair => pair.confirmed) : []
		const pairedIds = new Set(verified.flatMap(pair => pair.readingIds))
		pairingRows.filter(row => pairedIds.has(row.id)).forEach(addRisk)
		const daily = dates.map((date, index) => {
			const measurements = matched.filter(value => value.date === date).map(value => value.row)
			const recorded = {
				...confirmationDays[index],
				measurementCount: measurements.length,
				measurementMean: assessmentMean(measurements),
				recordedTrend: null
			}
			const rows = verified.filter(pair => pair.date === date)
			if (!rows.length) return {
				date,
				index: index + 1,
				...recorded,
				valid: false,
				status: date > today && !measurements.length && !recorded.bpConfirmedCount && !recorded
					.confirmedCount ? 'UPCOMING' : pairs.some(pair => pair.date === date) ? 'UNCONFIRMED' :
					measurements.length ? 'MEASURED' : recorded.bpConfirmedCount ? 'CONFIRMED' : 'MISSING'
			}
			const day = observationPair(assessmentMean(rows.map(row => row.before)), assessmentMean(rows.map(
				row => row.after)), target)
			const low = rows.some(row => row.low),
				severe = rows.some(row => row.severe),
				excessive = rows.some(row => row.conclusion === 'EXCESSIVE_DROP')
			// A pre-dose warning must not turn a normal post-dose reading into a failed target.
			if (low || rows.some(row => row.post.severe) || excessive) day.post.controlled = result.target ? false : null
			if (severe) day.conclusion = 'SEVERE_HIGH'
			else if (low) day.conclusion = rows.some(row => row.conclusion === 'PERSISTENT_LOW') ?
				'PERSISTENT_LOW' : 'LOW_RISK'
			else if (excessive) day.conclusion = 'EXCESSIVE_DROP'
			return {
				...day,
				date,
				index: index + 1,
				...recorded,
				valid: true,
				low,
				severe,
				excessive,
				confirmationBased: rows.some(row => row.timeBasis === 'confirmation'),
				status: severe ? 'SEVERE_HIGH' : low ? 'LOW' : excessive ? 'NEAR_LOW' : day.post.state
			}
		})
		const included = daily.filter(day => day.valid),
			summary = observationMultiDay(included),
			reasons = []
		if (!result.target) reasons.push('TARGET_UNKNOWN')
		if (medicationStatus !== 'taking') reasons.push('MEDICATION_UNKNOWN')
		if (!startedAt && !reminderBased) reasons.push('REGIMEN_UNKNOWN')
		if (!knownSource) reasons.push('SOURCE_UNKNOWN')
		if (!scheduled && pairs.some(pair => !pair.confirmed)) reasons.push('ACTUAL_DOSE_UNKNOWN')
		if (included.length < dates.filter(date => date <= today).length) reasons.push('MISSING_PAIRS')
		const before = assessmentMean(included.map(day => day.before)),
			after = assessmentMean(included.map(day => day.after))
		let conclusion = days === 1 ? (included[0] && included[0].conclusion || 'INSUFFICIENT_DATA') : summary
			.conclusion
		// Preserve the selected-pair matrix result separately from record-level alerts.
		// Unselected risks must not replace the pre/post-dose assessment.
		const pairedConclusion = conclusion
		const periodIds = new Set(periodRows.map(row => row.id))
		const sourceRisks = result.risks.filter(risk => windowMatches.some(value => value.row.id === risk.id) ||
			pairedIds.has(risk.id) || periodIds.has(risk.id))
		if (sourceRisks.some(risk => risk.codes.includes('SEVERE_HIGH'))) conclusion = 'SEVERE_HIGH'
		else if (summary.lowDays >= 2) conclusion = 'RECURRENT_LOW'
		else if (days === 1 && included.some(day => day.conclusion === 'PERSISTENT_LOW')) conclusion = 'PERSISTENT_LOW'
		else if (sourceRisks.some(risk => risk.codes.includes('LOW'))) conclusion = summary.lowDays ? 'LOW_RISK' :
			'RECORDED_LOW'
		else if (!eligible) conclusion = medicationStatus !== 'taking' ? 'MEDICATION_UNKNOWN' : !knownSource ?
			'SOURCE_UNKNOWN' : 'REGIMEN_UNKNOWN'
		else if (!scheduled && !included.length && pairs.some(pair => !pair.confirmed)) conclusion =
			'ACTUAL_DOSE_UNKNOWN'
		const resolvedEpisodes = displayTimezone || versionedSchedule
		const expectedEpisodes = resolvedEpisodes ? [...displayedEpisodes.values()] : [...episodes.values()]
		const missingPhase = phase => expectedEpisodes.filter(episode => episode.confirmed !== false && episode.date <= today &&
				!slots.some(slot => (resolvedEpisodes ? slot.id : slot.scheduleId) === episode.id && slot[phase].length))
			.length
		const overallRows = days > 1 ? periodRows : includedRows
		const overallTargetCount = result.target && knownSource ? overallRows.filter(row => observationBPState(row, target).controlled).length : 0
		result.groups.push({
			id: group.id,
			device: group.device,
			kind: group.kind,
			pairs,
			daily,
			before,
			after,
			confirmationBased: verified.some(pair => pair.timeBasis === 'confirmation'),
			missingBefore: scheduled ? missingPhase('before') : slots.filter(slot => slot.confirmed && !slot
				.before.length).length,
			missingAfter: scheduled ? missingPhase('after') : slots.filter(slot => slot.confirmed && !slot.after
				.length).length,
			measurementCount: group.rows.length,
			measuredDays: daily.filter(day => day.measurementCount > 0).length,
			measurementMean: assessmentMean(group.rows),
			recordedTrend: null,
			change: before && after ? observationBPChange(before, after) : null,
			...summary,
			matrix: days === 1 ? 'single-day-v1' : 'multi-day-v2',
			pairedConclusion,
			conclusion,
			pairedDays: included.length,
			validReadings: includedRows.length,
			overallTargetRate: result.target && knownSource && overallRows.length ? overallTargetCount / overallRows.length : null,
			...(days > 1 ? {
				overallTargetCount,
				overallMeasurementCount: overallRows.length,
				overallReadingIds: overallRows.map(row => row.id),
				symptomRecords: periodRows.map(row => ({id: row.id, date: row.date, time: row.time,
					sbp: row.sbp, dbp: row.dbp, symptoms: observationSymptoms(row.symptoms)})).filter(row => row.symptoms)
			} : {}),
			reasons
		})
	}
	result.groups.sort((a, b) => (observationEvaluableSource(a.kind) ? 0 : 1) - (observationEvaluableSource(b.kind) ? 0 : 1) || b.pairedDays - a
		.pairedDays || a.id.localeCompare(b.id))
	return result
}
