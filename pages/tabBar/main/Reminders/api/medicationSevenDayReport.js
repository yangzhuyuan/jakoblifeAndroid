import { localReminderDate } from './healthReminders.js'
import { buildMedicationReportV5 } from './medicationReportV5.js'

// Reuse the existing daily reports, including their historical fallback. Do not
// use the older multi-day BP averaging/matrix rules to classify this summary.
export function buildMedicationSevenDayAssessments(input, end, dailyAssessments = []) {
	return Array.from({length: 7}, (_, index) => {
		const day = new Date(end + 'T12:00:00')
		day.setDate(day.getDate() - 6 + index)
		const date = localReminderDate(day)
		const cached = dailyAssessments.find(entry => entry.date === date)
		if (cached) return cached
		const report = buildMedicationReportV5({...input, days: 1, reportDate: date})
		const assessments = [report.observation_assessment,
			...(report.historical_observation_assessments || []).map(entry => entry.assessment)].filter(Boolean)
		const assessment = assessments.find(value => value.groups.some(group => group.pairedDays > 0)) ||
			assessments.find(value => value.groups.some(group => group.measurementCount > 0)) || assessments[0]
		return {date, assessment}
	})
}

// Mirror the existing single-day card's green verdict, without changing that
// card's conclusions, colours, or BP thresholds. Covered by a parity test.
export function medicationDailyReportGreen(group, day) {
	const conclusion = group.conclusion
	const pairedConclusion = group.pairedConclusion || conclusion
	if (group.pairedDays && conclusion === pairedConclusion) {
		if (['GOOD_RESPONSE', 'MAINTAINED'].includes(conclusion)) return true
		if (['INSUFFICIENT_CONTROL', 'PARTIAL_RESPONSE', 'EXCESSIVE_DROP', 'PERSISTENT_LOW',
			'NO_CLEAR_RESPONSE', 'POOR_CONTROL', 'LOW_RISK', 'ABNORMAL_RISE', 'SEVERE_HIGH'].includes(conclusion)) return false
		return !!(day.post && day.post.controlled)
	}
	return ['GOOD_RESPONSE', 'GOOD_RESPONSE_CONTROL', 'CONTROLLED', 'MAINTAINED',
		'SUSTAINED_CONTROL', 'PARTIAL_CONTROL'].includes(conclusion)
}

export function buildMedicationSevenDayReport(assessments, sourceId) {
	const days = assessments.map(({date, assessment}) => {
		const group = assessment && assessment.groups.find(value => value.id === sourceId)
		const day = group && group.daily.find(value => value.date === date)
		const valid = !!(day && day.valid && day.status !== 'UPCOMING')
		return {date, valid, green: valid && medicationDailyReportGreen(group, day),
			low: valid && !!(day.low || day.post && day.post.low)}
	})
	const validDays = days.filter(day => day.valid).length
	const greenDays = days.filter(day => day.green).length
	const lowDays = days.filter(day => day.low).length
	const ready = days.length === 7 && validDays >= 5
	const rate = ready ? greenDays / validDays : null
	const conclusion = !ready ? 'INSUFFICIENT' : lowDays ? 'LOW' :
		greenDays * 5 >= validDays * 4 ? 'GOOD' : greenDays * 5 >= validDays * 3 ? 'FAIR' : 'POOR'
	return {validDays, greenDays, lowDays, ready, rate, conclusion}
}
