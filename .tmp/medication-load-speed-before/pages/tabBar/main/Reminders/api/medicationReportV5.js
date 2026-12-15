import { buildMedicationReport, normalizeAnalysisReadings, analysisClockAt } from './medicationAnalysisV3.js'
import { buildMedicationObservationAssessment } from './medicationObservationAssessment.js'

const v5Mean = rows => rows.length ? {
	sbp: rows.reduce((sum, row) => sum + row.sbp, 0) / rows.length,
	dbp: rows.reduce((sum, row) => sum + row.dbp, 0) / rows.length,
	count: rows.length,
	unit: 'mmHg'
} : null
const v5DisplayMean = value => value ? {
	...value,
	sbp: Math.round(value.sbp * 10) / 10,
	dbp: Math.round(value.dbp * 10) / 10
} : null

// The reminder screen currently uses enabled schedules instead of a manually
// declared regimen. Project both current and historical snapshots for reporting;
// never overwrite the saved drug details or the original effective times.
function v5ReminderPlan(plan = {}) {
	const project = (value, key) => {
		const items = (value[key] || []).map(item => ({...item, name: '', dose: '', clinical: null}))
		return {...value, [key]: items, confirmedAllDrugs: false,
			medicationStatus: items.some(item => item.enabled) ? 'taking' : 'not_taking'}
	}
	return {...project(plan, 'reminders'), versions: (plan.versions || []).map(version => project(version, 'items'))}
}

function v5LocalDate(at, timezone) {
	if (!timezone) return null
	try {
		const parts = new Intl.DateTimeFormat('en-GB', {
			timeZone: timezone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).formatToParts(new Date(at))
		return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key).value).join('-')
	} catch (error) {
		return null
	}
}

// Reminder additions and time/count edits share an observation window, while each
// dose still uses its own effective snapshot. An existing medicine/dose change,
// stopped treatment, an unknown gap or a complete replacement remains separate.
function v5ObservationStart(versions, current) {
	if (!current) return null
	const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
		? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value
	const contextSignature = version => JSON.stringify(stable({
		medicationStatus: version.medicationStatus, confirmedAllDrugs: !!version.confirmedAllDrugs,
		timezone: version.timezone || ''
	}))
	const medicineSignature = item => JSON.stringify(stable({name: item.name, dose: item.dose,
		weekdays: [...(item.weekdays || [])].sort(), clinical: item.clinical || null}))
	const expected = contextSignature(current)
	const knownMedicines = new Map((current.items || []).map(item => [item.id, medicineSignature(item)]))
	let nextIds = new Set(knownMedicines.keys())
	let start = Date.parse(current.startedAt)
	for (let index = versions.indexOf(current) - 1; index >= 0; index--) {
		const previous = versions[index], previousStart = Date.parse(previous.startedAt)
		const medicines = (previous.items || []).map(item => [item.id, medicineSignature(item)])
		if (previous.medicationStatus !== 'taking' || !Number.isFinite(previousStart) || previousStart >= start ||
			Date.parse(previous.endedAt) !== start || contextSignature(previous) !== expected ||
			!medicines.some(([id]) => nextIds.has(id)) ||
			medicines.some(([id, value]) => knownMedicines.has(id) && knownMedicines.get(id) !== value)) break
		medicines.forEach(([id, value]) => knownMedicines.set(id, value))
		nextIds = new Set(medicines.map(([id]) => id))
		start = previousStart
	}
	return start
}

function v5ScheduleChanges(versions, window, displayTimezone) {
	const counts = version => (version.items || []).map(item => [item.id, (item.times || []).length])
		.sort((a, b) => String(a[0]).localeCompare(String(b[0])))
	return versions.slice(1).filter((version, index) => {
		const date = v5LocalDate(Date.parse(version.startedAt), displayTimezone || version.timezone)
		return date && date >= window.start && date <= window.end &&
			JSON.stringify(counts(version)) !== JSON.stringify(counts(versions[index]))
	}).map(version => ({at: version.startedAt, reminderCount: (version.items || []).length,
		dailyTimes: (version.items || []).reduce((total, item) => total + (item.times || []).length, 0)}))
}

// Actual regimen boundaries retain separate history, using the same engine and
// only report-overlapping segments. No extra BP requests are needed.
function v5HistoricalAssessments(input, report, versions, current, readings) {
	const oldest = Date.parse(report.window.start + 'T00:00:00Z') - 2 * 86400000
	const currentStart = current && v5ObservationStart(versions, current)
	const history = []
	for (let index = versions.length - 1; index >= 0;) {
		const last = versions[index], end = Date.parse(last.endedAt)
		if (Number.isFinite(end) && end < oldest) break
		const start = v5ObservationStart(versions, last)
		const lastIndex = index
		while (index >= 0 && Number.isFinite(start) && Date.parse(versions[index].startedAt) >= start)
			index--
		const segment = versions.slice(index + 1, lastIndex + 1)
		// Old installations may have a saved pre-edit schedule without its creation
		// time. Exact dose confirmations can still establish its historical pairs.
		if (!segment.length && input.reminderBased && last.legacy && !last.startedAt) {
			segment.push(last)
			index--
		}
		if (!segment.length) { index--; continue }
		if (last.medicationStatus !== 'taking' || !Number.isFinite(end) || end > input.now || start === currentStart) continue
		const assessment = buildMedicationObservationAssessment({
			reminderBased: input.reminderBased,
			queryAccountId: input.queryAccountId, displayTimezone: input.displayTimezone,
			bpHistory: input.bpHistory, bpHistoryStatus: input.bpHistoryStatus,
			history: input.history, readings, schedule: last.items || [], scheduleVersions: segment,
			target: input.plan.target, days: report.window.days, window: report.window,
			startedAt: start, now: input.now, medicationStatus: 'taking'
		})
		if (!assessment || !assessment.readingIds.length) continue
		assessment.scheduleChanges = v5ScheduleChanges(segment, report.window, input.displayTimezone)
		const label = at => {
			const clock = analysisClockAt(at, last.timezone)
			return clock ? clock.date + ' ' + clock.time.slice(0, 5) : new Date(at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC'
		}
		history.push({id: segment[0].id, startLabel: Number.isFinite(start) ? label(start) : report.window.start,
			endLabel: label(end), assessment})
	}
	return history
}

function v5ObservationClocks(readings, versions, history, now) {
	// Event clocks do not depend on the reading. Prepare them once, and convert
	// each reading once per distinct zone/offset instead of once per history row.
	const evidence = (readings.some(row => row.displayTimezone && !row.recordedClock) ? history : []).filter(event => event && ['medication','bp'].includes(event.kind) &&
		Number.isFinite(event.at) && event.at > 0 && event.at <= now).map(event => {
		const offset = Number.isFinite(event.recordedOffsetMinutes) ? event.recordedOffsetMinutes :
			Number.isFinite(event.scheduledAt) ? (Date.parse(event.date + 'T' + event.time + ':00Z') - event.scheduledAt) / 60000 : NaN
		const at = Number.isFinite(event.recordedAt) ? event.recordedAt : event.at
		return { at, offset, timezone: event.recordedTimeZone, key: JSON.stringify([event.recordedTimeZone, Number.isFinite(offset) ? offset : null]),
			recorded: analysisClockAt(at, event.recordedTimeZone, offset) }
	})
	return readings.map(row => {
		if (!row.displayTimezone) return row
		let clock = row.recordedClock
		if (!clock) {
			// A recorded reminder supplies timezone evidence, not a replacement dose time.
			const clocks = new Map()
			const candidates = evidence.map(event => {
				const { at, recorded } = event
				if (!clocks.has(event.key)) clocks.set(event.key, analysisClockAt(row.at, event.timezone, event.offset))
				const value = clocks.get(event.key)
				return value && recorded && (value.date === recorded.date || Math.abs(row.at - at) <= 150 * 60000) ?
					{clock:value,distance:Math.abs(row.at - at)} : null
			}).filter(Boolean).sort((a,b) => a.distance - b.distance)
			if (candidates.length && (candidates.length === 1 || candidates[0].distance < candidates[1].distance ||
				JSON.stringify(candidates[0].clock) === JSON.stringify(candidates[1].clock))) clock = candidates[0].clock
		}
		if (!clock) {
			const version = versions.filter(value => Date.parse(value.startedAt) <= row.at &&
				(!value.endedAt || Date.parse(value.endedAt) > row.at)).slice(-1)[0]
			clock = version && analysisClockAt(row.at, version.timezone)
		}
		// Unknown historical zones cannot safely be inferred from the viewing phone.
		return {...row,scheduleClock:clock || null}
	})
}

// Existing endpoints have no signed V5 task/quality/target rules. These are descriptive
// records only; never use local draft thresholds to produce clinical eligibility or conclusions.
export function buildMedicationReportV5(input = {}) {
	const reminderBased = input.reminderBased === true || !!(input.plan && input.plan.reportBasis === 'reminders')
	if (reminderBased) input = {...input, reminderBased, plan: v5ReminderPlan(input.plan)}
	const report = buildMedicationReport({
		...input,
		rules: {}
	})
	if (reminderBased) report.reason_codes = report.reason_codes.filter(code => ![
		'ALL_DRUGS_NOT_CONFIRMED', 'DRUG_NAME_UNKNOWN', 'DRUG_UNVERIFIED',
		'REGIMEN_INCOMPLETE', 'REGIMEN_CHANGED', 'REGIMEN_START_UNKNOWN'
	].includes(code))
	const plan = input.plan || {},
		now = input.now === undefined ? Date.now() : input.now
	const versions = plan.versions || []
	const current = versions.filter(version => Date.parse(version.startedAt) <= now &&
		(!version.endedAt || Date.parse(version.endedAt) > now)).slice(-1)[0]
	const observationReadings = v5ObservationClocks(normalizeAnalysisReadings(input.rows || [], now, input.displayTimezone).readings,
		versions, [...(input.history || []), ...(input.bpHistory || [])], now)
	report.historical_observation_assessments = v5HistoricalAssessments({...input, plan, now}, report, versions, current, observationReadings)
	const taking = plan.medicationStatus === 'taking'
	report.medication_status = ['taking', 'not_taking'].includes(plan.medicationStatus) ? plan.medicationStatus :
		'unknown'
	report.effect_status = taking ? 'unassessable' : null
	report.effect_assessment = taking ? {
		effect_status: 'unassessable',
		reason_codes: ['CLINICAL_REPORT_PENDING']
	} : null
	report.comparison = null
	report.comparison_reason_codes = taking ? ['CLINICAL_REPORT_PENDING'] : []
	report.metrics.target = null
	report.target = null
	report.single_drug_contribution = null
	report.class_observations = []
	report.reason_codes = report.reason_codes.filter(code => !['TARGET_NOT_PROVIDED', 'NO_BASELINE'].includes(code))
	report.rules_version = 'V5-descriptive-2026-11-24'
	report.template_id = 'V5-local-descriptive'
	report.clinical_assessment_available = false
	report.observation_assessment = buildMedicationObservationAssessment({ readings: report.readings,
		reminderBased,
		queryAccountId: input.queryAccountId,
		displayTimezone: input.displayTimezone,
		schedule: plan.reminders,
		bpHistory: input.bpHistory, bpHistoryStatus: input.bpHistoryStatus,
		history: input.history, target: plan.target, days: report.window.days, window: report.window, now, medicationStatus: report.medication_status })
	// L0 remains the existing BP trend, without medication-effect or intake conclusions.
	if (!taking) return report

	report.tier = 'L1'
	report.report_type = 'ON_MEDICATION'
	report.reason_codes = [...new Set([...report.reason_codes.filter(code => code !== 'INSUFFICIENT_VALID_DAYS'),
		'CLINICAL_REPORT_PENDING'
	])]
	const startedAt = current && Date.parse(current.startedAt)
	const startDate = current && v5LocalDate(startedAt, current.timezone),
		endDate = current && v5LocalDate(now, current.timezone)
	report.current_regimen = current ? {
		id: current.id,
		started_at: current.startedAt,
		// Calendar-day display only, never a claim of steady state or effect onset.
		day: startDate && endDate ? Math.round((Date.parse(endDate + 'T00:00:00Z') - Date.parse(startDate +
			'T00:00:00Z')) / 86400000) + 1 : null
	} : null
	const doses = report.regimen.doses
	report.dose_record_coverage = {
		planned: doses.planned,
		confirmed: doses.confirmed,
		explicitly_missed: doses.explicitlyMissed,
		unknown: doses.unknown,
		confirmed_fraction: doses.planned ? doses.confirmed / doses.planned : null,
		verified_fraction: doses.planned ? (doses.confirmed + doses.explicitlyMissed) / doses.planned : null
	}

	const observationStart = v5ObservationStart(versions, current)
	// Reuse contiguous reminder-edit history. Existing medicine/dose changes retain
	// their regimen boundary. Each snapshot owns its times, items and switches;
	// today's disabled state must never be applied to an earlier confirmed dose.
	const observationVersions = current && Number.isFinite(observationStart) ? versions
		.slice(0, versions.indexOf(current) + 1)
		.filter(version => Date.parse(version.startedAt) >= observationStart) : []
	report.observation_assessment = buildMedicationObservationAssessment({
		reminderBased,
		queryAccountId: input.queryAccountId,
		displayTimezone: input.displayTimezone,
		bpHistory: input.bpHistory, bpHistoryStatus: input.bpHistoryStatus,
		history: input.history, readings: observationReadings,
		schedule: plan.reminders, doses: report.regimen.doses.events, target: plan.target,
		scheduleVersions: observationVersions.length ? observationVersions : undefined,
		days: report.window.days, startedAt: observationStart,
		window: report.window, now, medicationStatus: report.medication_status
	})
	if (report.observation_assessment)
		report.observation_assessment.scheduleChanges = v5ScheduleChanges(observationVersions, report.window, input.displayTimezone)
	const includedIds = new Set(report.observation_assessment ? report.observation_assessment.readingIds : [])
	report.readings = observationReadings.filter(row => includedIds.has(row.id))
	report.quality.excluded = report.readings.filter(row => !row.qualified).length
	report.reason_codes = report.reason_codes.filter(code => !['NO_BP', 'QUALITY_EXCLUDED'].includes(code))
	if (!report.readings.length) report.reason_codes.push('NO_BP')
	if (report.quality.excluded) report.reason_codes.push('QUALITY_EXCLUDED')
	// Dose statistics use confirmed windows. The observation assessment also retains
	// independent all-period BP rates and record alerts for multi-day reports.
	const invalid = report.readings.filter(row => row.sbp <= row.dbp)
	if (invalid.length) {
		report.quality.excluded += invalid.filter(row => row.qualified).length
		report.reason_codes.push('QUALITY_EXCLUDED')
		report.readings = report.readings.map(row => row.sbp <= row.dbp ? {
			...row,
			qualified: false,
			reason: 'INVALID_BP_VALUES'
		} : row)
	}
	const readings = report.readings.filter(row => row.qualified && row.sbp > row.dbp && row.dbp > 0 &&
		row.period && row.session && row.device && startedAt && row.at >= startedAt)
	const groups = new Map()
	for (const row of readings) {
		const key = [row.date, row.period, row.device, row.source, row.session].join('|')
		if (!groups.has(key)) groups.set(key, [])
		groups.get(key).push(row)
	}
	const sessions = [...groups].filter(([, rows]) => rows.length >= 2).map(([id, rows]) => {
		// Deterministic chronological sampling; no selecting the most favourable value.
		const selected = rows.slice(0, 3)
		return {
			id,
			date: selected[0].date,
			period: selected[0].period,
			device: selected[0].device,
			source: selected[0].source,
			at: selected[0].at,
			...v5Mean(selected),
			readingIds: selected.map(row => row.id)
		}
	})
	const sources = [...new Set(sessions.map(row => row.device + '|' + row.source))]
	report.device_statistics = sources.map(source => {
		const selected = new Map()
		for (const session of sessions.filter(row => row.device + '|' + row.source === source).sort((a, b) => a
				.at - b.at)) {
			const key = session.date + '|' + session.period
			// Legacy endpoints lack scheduled task time: earliest session is descriptive only.
			if (!selected.has(key)) selected.set(key, session)
		}
		const daily = [...selected.values()]
		const pairedDays = [...new Set(daily.filter(row => row.period === 'morning' && selected.has(row.date +
			'|evening')).map(row => row.date))]
		const included = report.window.days >= 7 ? daily.filter(row => pairedDays.includes(row.date)) : daily
		return {
			source,
			paired_days: pairedDays.length,
			morning_days: daily.filter(row => row.period === 'morning').length,
			evening_days: daily.filter(row => row.period === 'evening').length,
			morning: v5DisplayMean(v5Mean(included.filter(row => row.period === 'morning'))),
			evening: v5DisplayMean(v5Mean(included.filter(row => row.period === 'evening'))),
			selected_session_ids: included.map(row => row.id)
		}
	})
	const stats = report.device_statistics.length === 1 ? report.device_statistics[0] : null
	report.metrics.morning = stats ? stats.morning : null
	report.metrics.evening = stats ? stats.evening : null
	report.quality = {
		...report.quality,
		devices: [...new Set(readings.map(row => row.device))],
		enough: false,
		descriptive: true,
		validDays: stats ? stats.paired_days : 0,
		morningDays: stats ? stats.morning_days : 0,
		eveningDays: stats ? stats.evening_days : 0,
		missingDays: report.window.days - (stats ? stats.paired_days : 0)
	}
	if (sources.length > 1) report.reason_codes.push('DEVICE_NOT_COMPARABLE')
	if (!current && !reminderBased) report.reason_codes.push('REGIMEN_START_UNKNOWN')
	report.sessions = sessions
	report.additional_measurements = report.readings.filter(row => !row.period).map(row => {
		const actual = typeof row.actualDoseAt === 'number' ? row.actualDoseAt : Date.parse(row.actualDoseAt)
		const known = Number.isFinite(actual) && actual > 0 && actual <= now
		return {
			...row,
			minutes_from_confirmed_dose: known ? Math.round((row.at - actual) / 60000) : null,
			timing_relation: !known || actual === row.at ? 'unknown' : row.at < actual ? 'before_dose' :
				'after_dose'
		}
	})
	report.reason_codes = [...new Set(report.reason_codes)]
	return report
}
