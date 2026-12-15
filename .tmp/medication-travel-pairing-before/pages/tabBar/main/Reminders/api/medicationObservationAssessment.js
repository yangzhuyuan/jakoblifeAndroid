// V2 无评分矩阵；未设置个人目标时，按 V1 原型分档使用参考范围，不冒充医生目标。
import { reminderPhoneDate, reminderPhoneInstant } from './healthReminders.js'
const assessmentMean = rows => rows.length ? {
	sbp: rows.reduce((sum, row) => sum + row.sbp, 0) / rows.length,
	dbp: rows.reduce((sum, row) => sum + row.dbp, 0) / rows.length
} : null
const assessmentDate = value => [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-')
const observationTarget = target => target && (target.source === 'doctor' || target.source === 'doctor_advice' && target.confirmedBy === 'user') && target.confirmed === true &&
	Number.isFinite(Number(target.sbp)) && Number.isFinite(Number(target.dbp)) && Number(target.sbp) > Number(target.dbp) && Number(target.dbp) > 0 ?
	{ source: target.source, ...(target.source === 'doctor_advice' ? {confirmedBy:'user'} : {}), confirmed: true, sbp: Number(target.sbp), dbp: Number(target.dbp) } :
	{ source: 'reference', sbp: 130, dbp: 80 }

export function observationBPState(reading, target) {
	const { sbp, dbp } = reading, personal = observationTarget(target)
	const low = sbp < 90 || dbp < 60, severe = sbp >= 180 || dbp >= 120
	const nearLow = !low && (sbp < 100 || dbp < 65)
	const controlled = personal ? !low && !nearLow && !severe && sbp < personal.sbp && dbp < personal.dbp : null
	const high = personal ? !low && !nearLow && !controlled : null
	return { low, severe, nearLow, controlled, high, highAbnormal: sbp >= 135 || dbp >= 85,
		state: low ? 'LOW' : severe ? 'SEVERE_HIGH' : nearLow ? 'NEAR_LOW' : !personal ? 'PENDING' : controlled ? 'TARGET' : 'HIGH' }
}

// V2 的正值表示下降：药前 − 药后。方向相反且均已超出稳定档时不强行归类。
export function observationBPChange(before, after) {
	const sbp = before.sbp - after.sbp, dbp = before.dbp - after.dbp
	const down = sbp >= 5 || dbp >= 3, up = sbp <= -5 || dbp <= -3
	const state = down && up ? 'INCONSISTENT' : down ? (sbp >= 10 || dbp >= 5 ? 'CLEAR_DROP' : 'MILD_DROP') :
		up ? (sbp <= -10 || dbp <= -5 ? 'CLEAR_RISE' : 'MILD_RISE') : 'STABLE'
	return { sbp, dbp, state }
}

// Descriptive record changes are separate from the medication matrix. They never
// establish intake, source eligibility, medication response or target attainment.
function observationRecordedTrend(rows, byDay = false) {
	if (rows.length < 2) return null
	const sorted = rows.slice().sort((a, b) => a.at - b.at), first = sorted[0], last = sorted[sorted.length - 1]
	if (first.at === last.at) return null
	const daily = byDay && first.date !== last.date
	const before = assessmentMean(sorted.filter(row => daily ? row.date === first.date : row.at === first.at))
	const after = assessmentMean(sorted.filter(row => daily ? row.date === last.date : row.at === last.at))
	const sbp = Math.round((before.sbp - after.sbp) * 10) / 10, dbp = Math.round((before.dbp - after.dbp) * 10) / 10
	const direction = sbp === 0 && dbp === 0 ? 'STABLE' : sbp >= 0 && dbp >= 0 ? 'DOWN' : sbp <= 0 && dbp <= 0 ? 'UP' : 'MIXED'
	return { basis: daily ? 'DAILY_MEANS' : 'MEASUREMENTS', before, after, change: { sbp, dbp }, direction,
		from: { date: first.date, time: first.time }, to: { date: last.date, time: last.time } }
}

export function observationPair(before, after, target) {
	const pre = observationBPState(before, target), post = observationBPState(after, target), change = observationBPChange(before, after)
	let conclusion = 'UNCLASSIFIED'
	if (pre.severe || post.severe) conclusion = 'SEVERE_HIGH'
	else if (post.low) conclusion = pre.low ? 'PERSISTENT_LOW' : 'LOW_RISK'
	else if (pre.low) conclusion = 'LOW_RISK'
	else if (post.nearLow && change.state === 'CLEAR_DROP') conclusion = 'EXCESSIVE_DROP'
	else if (change.state === 'INCONSISTENT') conclusion = 'INCONSISTENT'
	else if (!observationTarget(target)) conclusion = 'TARGET_UNKNOWN'
	else if (pre.high && post.controlled && change.state === 'CLEAR_DROP') conclusion = 'GOOD_RESPONSE'
	else if (pre.high && post.high && change.state === 'CLEAR_DROP') conclusion = 'INSUFFICIENT_CONTROL'
	else if (pre.high && post.high && change.state === 'MILD_DROP') conclusion = 'PARTIAL_RESPONSE'
	else if (pre.high && post.high && change.state === 'STABLE') conclusion = 'NO_CLEAR_RESPONSE'
	else if (pre.high && post.high && change.state === 'CLEAR_RISE') conclusion = 'POOR_CONTROL'
	else if (pre.controlled && post.controlled && change.state === 'STABLE') conclusion = 'MAINTAINED'
	else if (pre.controlled && post.controlled && ['CLEAR_DROP', 'MILD_DROP'].includes(change.state)) conclusion = 'CONTROLLED'
	else if (pre.controlled && post.high && change.state === 'CLEAR_RISE') conclusion = 'ABNORMAL_RISE'
	return { before, after, pre, post, change, conclusion }
}

export function observationMultiDay(daily) {
	const count = daily.length, countWhere = predicate => daily.filter(predicate).length
	const targetDays = countWhere(day => day.post.controlled === true)
	const dropDays = countWhere(day => day.change.state === 'CLEAR_DROP')
	const riseDays = countWhere(day => day.change.state === 'CLEAR_RISE')
	const lowDays = countWhere(day => day.low), excessDays = countWhere(day => day.excessive)
	const majority = value => count > 0 && value * 5 >= count * 3
	let conclusion = 'UNCLASSIFIED'
	if (daily.some(day => day.severe)) conclusion = 'SEVERE_HIGH'
	else if (lowDays >= 2) conclusion = 'RECURRENT_LOW'
	else if (lowDays) conclusion = 'LOW_RISK'
	else if (excessDays) conclusion = 'EXCESSIVE_DROP'
	else if (count < 2) conclusion = 'INSUFFICIENT_DATA'
	else if (daily.some(day => day.post.controlled === null)) conclusion = 'TARGET_UNKNOWN'
	// 仅明确下降/上升交替或同日方向相反才判断不一致，不补造波动阈值。
	else if (dropDays && riseDays || daily.some(day => day.change.state === 'INCONSISTENT')) conclusion = 'UNSTABLE'
	else if (targetDays * 5 >= count * 4 && dropDays === count) conclusion = 'GOOD_RESPONSE_CONTROL'
	else if (targetDays * 5 >= count * 4 && daily.every(day => day.pre.controlled && day.post.controlled)) conclusion = 'SUSTAINED_CONTROL'
	else if (targetDays * 2 >= count && targetDays * 5 < count * 4 && majority(dropDays)) conclusion = 'PARTIAL_CONTROL'
	else if (targetDays * 2 < count && majority(dropDays)) conclusion = 'INSUFFICIENT_CONTROL'
	else if (targetDays * 2 < count && majority(riseDays)) conclusion = 'SUSTAINED_POOR'
	else if (targetDays * 2 < count && majority(countWhere(day => day.post.high && ['STABLE', 'MILD_DROP', 'MILD_RISE'].includes(day.change.state)))) conclusion = 'NO_CLEAR_RESPONSE'
	return { conclusion, targetDays, dropDays, riseDays, lowDays,
		postTargetRate: count && daily.every(day => day.post.controlled !== null) ? targetDays / count : null,
		responseRate: count ? dropDays / count : null, lowRate: count ? lowDays / count : null, riseRate: count ? riseDays / count : null }
}

function observationSource(row) {
	const text = [row.source, row.mode].join(' ').toLowerCase()
	if (/\bai\b|ppg|estimat/.test(text)) return 'AI'
	if (/cuff|upper.?arm|oscillometric|airbag/.test(text)) return 'CUFF'
	return 'UNKNOWN'
}

function observationConfirmationDate(event, at) {
	if(Number.isFinite(event.recordedOffsetMinutes)&&Math.abs(event.recordedOffsetMinutes)<=14*60)
		return new Date(at+event.recordedOffsetMinutes*60000).toISOString().slice(0,10)
	if(event.recordedTimeZone)try {
		const parts=new Intl.DateTimeFormat('en-GB',{timeZone:event.recordedTimeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(at))
		return ['year','month','day'].map(key=>parts.find(part=>part.type===key).value).join('-')
	} catch(error) { /* Older records may only have the occurrence's saved date. */ }
	if(Number.isFinite(event.scheduledAt)) {
		const offset=(Date.parse(event.date+'T'+event.time+':00Z')-event.scheduledAt)/60000
		if(Number.isInteger(offset)&&Math.abs(offset)<=14*60)return new Date(at+offset*60000).toISOString().slice(0,10)
	}
	return /^\d{4}-\d{2}-\d{2}$/.test(event.date||'')?event.date:assessmentDate(new Date(at))
}

function observationConfirmations(history, dates, now, kind = 'medication') {
	const latest = new Map(), confirmations = new Map()
	for (const event of history) {
		if (!event || event.kind !== kind || !['completed', 'undone', 'snoozed', 'explicitly_missed', ...(kind === 'bp' ? ['measured'] : [])].includes(event.action) ||
			!Number.isFinite(event.at) || event.at <= 0 || event.at > now) continue
		if (kind === 'bp' && event.action === 'measured') {
			latest.set('measurement|' + (event.id || event.at), event)
			continue
		}
		for (const id of event.itemIds || []) {
			const key = [event.date, event.time, id].join('|'), previous = latest.get(key)
			if (!previous || previous.at < event.at) latest.set(key, event)
		}
	}
	for (const event of latest.values()) {
		const at = kind === 'bp' ? (Number.isFinite(event.recordedAt) ? event.recordedAt : event.at) : event.confirmedAt === undefined ? event.at : event.confirmedAt
		if (!(event.action === 'completed' || kind === 'bp' && event.action === 'measured') || !Number.isFinite(at) || at <= 0 || at > now) continue
		const date = observationConfirmationDate(event, at)
		const actual = typeof event.actualAt === 'number' ? event.actualAt : Date.parse(event.actualAt)
		const key = event.action === 'measured' ? 'measurement|' + at : [event.date, event.time, at].join('|')
		if (dates.includes(date)) confirmations.set(key, { at, date,
			confirmationBased: !(Number.isFinite(actual) && actual > 0 && actual <= now) })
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
		const format = new Intl.DateTimeFormat('en-GB', {timeZone:row.timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
		const local = value => {
			const parts = format.formatToParts(new Date(value)), part = key => parts.find(item => item.type === key).value
			return Date.parse(['year','month','day'].map(part).join('-') + 'T' + ['hour','minute','second'].map(part).join(':') + 'Z')
		}
		// Check both sides of a DST transition. A repeated scheduled clock uses
		// its first occurrence; the confirmation click never moves that anchor.
		const candidates = [-36, 0, 36].map(hours => wall + hours * 3600000)
			.map(sample => wall - (local(sample) - sample))
		const exact = candidates.filter(candidate => local(candidate) === wall)
		at = exact.length ? Math.min(...exact) : Math.max(...candidates)
	} catch (error) { /* Older records retain their original offset fallback. */ }
	cache.set(key, at)
	return at
}

export function buildMedicationObservationAssessment({ readings = [], doses = [], schedule, history = [], bpHistory = [], bpHistoryStatus = 'ready', target, days = 1, startedAt = null,
	now = Date.now(), window, medicationStatus = 'taking' } = {}) {
	if (![1, 3, 7].includes(days)) return null
	const today = reminderPhoneDate(now)
	const last = window && window.end || today, first = new Date(last + 'T12:00:00')
	first.setDate(first.getDate() - days + 1)
	const dates = Array.from({ length: days }, (_, index) => { const date = new Date(first); date.setDate(date.getDate() + index); return assessmentDate(date) })
	const scheduled = Array.isArray(schedule)
	const usable = readings.filter(row => row.observationEligible && row.reason !== 'CONFLICTING_DUPLICATE' &&
		Number.isFinite(row.at) && row.at <= now && Number.isFinite(row.sbp) && Number.isFinite(row.dbp) && row.sbp > row.dbp && row.dbp > 0)
	const valid = usable.filter(row => dates.includes(row.date))
	const confirmations = observationConfirmations(history, dates, now)
	// Reminder completion is an acknowledgement, not a blood-pressure reading or
	// evidence of a pre/post-dose pair. Never feed these counts into the matrix.
	const bpConfirmations = observationConfirmations(bpHistory, dates, now, 'bp')
	const confirmationDays = dates.map(date => ({ date,
		confirmedCount: confirmations.filter(item => item.date === date).length,
		confirmationTimeCount: confirmations.filter(item => item.date === date && item.confirmationBased).length,
		bpConfirmedCount: bpConfirmations.filter(item => item.date === date).length }))
	const result = { version: 'V2.0-matrix-2026-11-26', days, dates, today, target: observationTarget(target), medicationStatus,
		confirmedCount: confirmations.length,
		confirmationTimeCount: confirmations.filter(item => item.confirmationBased).length,
		bpConfirmedCount: bpConfirmations.length, bpHistoryStatus, confirmationDays,
		groups: [], risks: [], matchingWindowMinutes: 30, timeBasis: scheduled ? 'current_schedule' : 'confirmation' }
	// 未配对、旧方案的原始异常也不能因均值或配对缺失而消失。
	const addRisk = row => {
		if (result.risks.some(risk => risk.id === row.id)) return
		const state = observationBPState(row, target), codes = []
		if (state.severe) codes.push('SEVERE_HIGH')
		if (state.low) codes.push('LOW')
		if (state.low && state.highAbnormal) codes.push('MIXED')
		if (codes.length) result.risks.push({ id: row.id, date: row.date, time: row.time, sbp: row.sbp, dbp: row.dbp, kind: observationSource(row), codes })
	}
	valid.forEach(addRisk)
	const episodes = new Map()
	if (scheduled) for (const date of dates) for (const item of schedule) {
		if (!item.enabled || !(item.weekdays || []).includes(new Date(date + 'T12:00:00').getDay() || 7)) continue
		const clinical = item.clinical || {}
		if (clinical.startAt && date < clinical.startAt || clinical.endAt && date > clinical.endAt) continue
		for (const time of item.times || []) {
			const at = observationWallTime(date, time), key = date + '|' + time
			if (!Number.isFinite(at)) continue
			if (!episodes.has(key)) episodes.set(key, { id: key, date, at, actual: false, confirmed: false, itemIds: [] })
			episodes.get(key).itemIds.push(item.id)
		}
	}
	for (const dose of scheduled ? [] : doses) {
		if (dose.state === 'explicitly_missed' || !dates.includes(dose.date)) continue
		const actual = typeof dose.actualAt === 'number' ? dose.actualAt : Date.parse(dose.actualAt)
		const actualKnown = dose.state === 'confirmed' && Number.isFinite(actual) && actual > 0 && actual <= now
		const confirmationKnown = dose.state === 'confirmed' && Number.isFinite(dose.confirmedAt) && dose.confirmedAt > 0 && dose.confirmedAt <= now
		const confirmed = actualKnown || confirmationKnown
		const at = actualKnown ? actual : confirmationKnown ? dose.confirmedAt : reminderPhoneInstant(dose.date, dose.time)
		if (!Number.isFinite(at) || at > now || startedAt && at < startedAt) continue
		const key = dose.date + '|' + at
		if (!episodes.has(key)) episodes.set(key, { id: key, date: dose.date, at, actual: true, confirmed: true, itemIds: [] })
		const episode = episodes.get(key)
		episode.actual = episode.actual && actualKnown
		episode.confirmed = episode.confirmed && confirmed
		episode.itemIds.push(dose.id)
	}
	const sources = new Map()
	// Measurement summaries cover the selected dates, including readings from an older regimen.
	// The medication-pair calculation below still respects the regimen start.
	for (const row of valid) {
		const kind = observationSource(row), key = [row.device, row.source, kind].join('|')
		if (!sources.has(key)) sources.set(key, { id: key, device: row.device, kind, rows: [] })
		sources.get(key).rows.push(row)
	}
	for (const group of sources.values()) {
		const regimenRows = group.rows.filter(row => !startedAt || row.at >= startedAt)
		const pairingRows = scheduled ? usable.filter(row => row.device === group.device && row.source === group.rows[0].source &&
			observationSource(row) === group.kind && (!startedAt || row.at >= startedAt)) : regimenRows
		const slots = scheduled ? [] : [...episodes.values()].map(episode => ({ ...episode, before: [], after: [] }))
		const scheduledSlots = new Map(), instantCache = new Map()
		for (const row of pairingRows) {
			const candidates = []
			for (const episode of scheduled ? episodes.values() : slots) {
				const at = scheduled ? observationScheduledInstant(episode.at, row, instantCache) : episode.at
				if (!Number.isFinite(at) || at > now || startedAt && at < startedAt) continue
				for (const phase of ['before', 'after']) {
					if (phase === 'before' ? row.at >= at : row.at <= at) continue
					const distance = Math.abs(row.at - (at + (phase === 'before' ? -30 : 120) * 60000))
					if (distance <= 30 * 60000) candidates.push({ episode, at, phase, distance })
				}
			}
			candidates.sort((a, b) => a.distance - b.distance)
			if (candidates.length && (candidates.length === 1 || candidates[0].distance < candidates[1].distance)) {
				const { episode, at, phase, distance } = candidates[0]
				let slot = episode
				if (scheduled) {
					const key = episode.id + '|' + at
					if (!scheduledSlots.has(key)) {
						const value = { ...episode, id:key, scheduleId:episode.id, at, before:[], after:[] }
						scheduledSlots.set(key, value); slots.push(value)
					}
					slot = scheduledSlots.get(key)
				}
				const previous = slot[phase][0]
				// One nearest measurement per phase; ties use the earlier reading,
				// never the more favourable pressure. A reading belongs to one slot.
				if (!previous || distance < slot[phase + 'Distance'] || distance === slot[phase + 'Distance'] &&
					(row.at < previous.at || row.at === previous.at && String(row.id) < String(previous.id))) {
					slot[phase] = [row]; slot[phase + 'Distance'] = distance
				}
			}
		}
		const pairs = slots.filter(slot => slot.before.length && slot.after.length).map(slot => ({
			id: slot.id, date: slot.date, actual: slot.actual, confirmed: slot.confirmed,
			timeBasis: scheduled ? 'current_schedule' : slot.actual ? 'actual' : slot.confirmed ? 'confirmation' : 'scheduled', itemIds: slot.itemIds,
			readingIds: [...slot.before, ...slot.after].map(row => row.id),
			low: slot.after.some(row => observationBPState(row, target).low),
			severe: [...slot.before, ...slot.after].some(row => observationBPState(row, target).severe),
			...observationPair(assessmentMean(slot.before), assessmentMean(slot.after), target)
		}))
		const eligible = !!startedAt && medicationStatus === 'taking' && !!group.device && group.kind === 'CUFF'
		const verified = eligible ? pairs.filter(pair => scheduled || pair.confirmed) : []
		const pairedIds = new Set(verified.flatMap(pair => pair.readingIds))
		pairingRows.filter(row => pairedIds.has(row.id)).forEach(addRisk)
		const daily = dates.map((date, index) => {
			const measurements = group.rows.filter(row => row.date === date)
			const recorded = { ...confirmationDays[index],
				measurementCount: measurements.length, measurementMean: assessmentMean(measurements),
				recordedTrend: observationRecordedTrend(measurements) }
			const rows = verified.filter(pair => pair.date === date)
			if (!rows.length) return { date, index: index + 1, ...recorded, valid: false,
				status: date > today && !measurements.length && !recorded.bpConfirmedCount && !recorded.confirmedCount ? 'UPCOMING' : pairs.some(pair => pair.date === date) ? 'UNCONFIRMED' : measurements.length ? 'MEASURED' : recorded.bpConfirmedCount ? 'CONFIRMED' : 'MISSING' }
			const day = observationPair(assessmentMean(rows.map(row => row.before)), assessmentMean(rows.map(row => row.after)), target)
			const low = rows.some(row => row.low), severe = rows.some(row => row.severe), excessive = rows.some(row => row.conclusion === 'EXCESSIVE_DROP')
			if (low || severe || excessive) day.post.controlled = result.target ? false : null
			if (severe) day.conclusion = 'SEVERE_HIGH'
			else if (low) day.conclusion = rows.some(row => row.conclusion === 'PERSISTENT_LOW') ? 'PERSISTENT_LOW' : 'LOW_RISK'
			else if (excessive) day.conclusion = 'EXCESSIVE_DROP'
			return { ...day, date, index: index + 1, ...recorded, valid: true, low, severe, excessive,
				confirmationBased: rows.some(row => row.timeBasis === 'confirmation'),
				status: severe ? 'SEVERE_HIGH' : low ? 'LOW' : excessive ? 'NEAR_LOW' : day.post.state }
		})
		const included = daily.filter(day => day.valid), summary = observationMultiDay(included), reasons = []
		if (!result.target) reasons.push('TARGET_UNKNOWN')
		if (medicationStatus !== 'taking') reasons.push('MEDICATION_UNKNOWN')
		if (!startedAt) reasons.push('REGIMEN_UNKNOWN')
		if (!group.device || group.kind !== 'CUFF') reasons.push('SOURCE_UNKNOWN')
		if (!scheduled && pairs.some(pair => !pair.confirmed)) reasons.push('ACTUAL_DOSE_UNKNOWN')
		if (included.length < dates.filter(date => date <= today).length) reasons.push('MISSING_PAIRS')
		const before = assessmentMean(included.map(day => day.before)), after = assessmentMean(included.map(day => day.after))
		let conclusion = days === 1 ? (included[0] && included[0].conclusion || 'INSUFFICIENT_DATA') : summary.conclusion
		const sourceRisks = result.risks.filter(risk => group.rows.some(row => row.id === risk.id) || pairedIds.has(risk.id))
		if (sourceRisks.some(risk => risk.codes.includes('SEVERE_HIGH'))) conclusion = 'SEVERE_HIGH'
		else if (summary.lowDays >= 2) conclusion = 'RECURRENT_LOW'
		else if (days === 1 && included.some(day => day.conclusion === 'PERSISTENT_LOW')) conclusion = 'PERSISTENT_LOW'
		else if (sourceRisks.some(risk => risk.codes.includes('LOW'))) conclusion = summary.lowDays ? 'LOW_RISK' : 'RECORDED_LOW'
		else if (!eligible) conclusion = medicationStatus !== 'taking' ? 'MEDICATION_UNKNOWN' : group.kind !== 'CUFF' || !group.device ? 'SOURCE_UNKNOWN' : 'REGIMEN_UNKNOWN'
		else if (!scheduled && !included.length && pairs.some(pair => !pair.confirmed)) conclusion = 'ACTUAL_DOSE_UNKNOWN'
		result.groups.push({ id: group.id, device: group.device, kind: group.kind, pairs, daily, before, after,
			confirmationBased: verified.some(pair => pair.timeBasis === 'confirmation'),
			missingBefore: scheduled ? [...episodes.values()].filter(episode => episode.date <= today && !slots.some(slot => slot.scheduleId === episode.id && slot.before.length)).length : slots.filter(slot => slot.confirmed && !slot.before.length).length,
			missingAfter: scheduled ? [...episodes.values()].filter(episode => episode.date <= today && !slots.some(slot => slot.scheduleId === episode.id && slot.after.length)).length : slots.filter(slot => slot.confirmed && !slot.after.length).length,
			measurementCount: group.rows.length, measuredDays: daily.filter(day => day.measurementCount > 0).length,
			measurementMean: assessmentMean(group.rows),
			recordedTrend: observationRecordedTrend(group.rows, true),
			change: before && after ? observationBPChange(before, after) : null,
			...summary, conclusion, pairedDays: included.length, validReadings: regimenRows.length,
			overallTargetRate: result.target && group.kind === 'CUFF' && regimenRows.length ? regimenRows.filter(row => observationBPState(row, target).controlled).length / regimenRows.length : null,
			reasons })
	}
	result.groups.sort((a, b) => (a.kind === 'CUFF' ? 0 : 1) - (b.kind === 'CUFF' ? 0 : 1) || b.pairedDays - a.pairedDays || a.id.localeCompare(b.id))
	return result
}
