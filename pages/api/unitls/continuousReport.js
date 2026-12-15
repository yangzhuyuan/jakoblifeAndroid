import { isChinaTimezone, shiftCalendarDay, getLocalTimeAllJSON, resolveContinuousReportProfYmd } from './timezone.js'
import { measurementClock } from './measurementTime.js'
import { reportRequestGuard } from './reportTimezone.js'
import { fetchMonitorReportBatches, parseMonitorReportRows } from './monitorReport.js'

// Nominal report bounds validate the requested period; calendar-day mode also
// serves weight lookups. These bounds do not trim server-selected BP details.
export function continuousReportRange(reportDate, period, calendarDays = false) {
	const day = String(reportDate || '').slice(0, 10)
	const match = /^(\d+)(D|W|M)$/.exec(period || '')
	if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !match) return null
	const count = Number(match[1]), unit = match[2]
	if (!count || count > (unit === 'D' ? 6 : 3)) return null
	let startDay
	if (unit === 'M') {
		const date = new Date(day + 'T00:00:00Z')
		date.setUTCMonth(date.getUTCMonth() - count)
		startDay = date.toISOString().slice(0, 10)
	} else startDay = shiftCalendarDay(day, -count * (unit === 'W' ? 7 : 1) + (calendarDays ? 1 : 0))
	return { startTime: startDay + (calendarDays ? ' 00:00:00' : ' 06:00:00'),
		endTime: day + (calendarDays ? ' 23:59:59' : ' 06:00:00') }
}

export function syncContinuousReportDate(page, params) {
	const today = getLocalTimeAllJSON().YMD
	const ymd = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '').slice(0, 10)) ? String(value).slice(0, 10) : ''
	if (params) {
		page.selectedYmd = ymd(params.selectedYmd)
		const batch = ymd(params.profDate)
		page.pacitime = batch ? batch + ' 00:00:00' : ''
		// Older links contain only an already-resolved batch date. Do not advance it twice.
		if (!page.selectedYmd && !batch) page.selectedYmd = today
	}
	if (page.selectedYmd) {
		page.selectedYmd = ymd(page.selectedYmd) && page.selectedYmd <= today ? page.selectedYmd : today
		page.pacitime = resolveContinuousReportProfYmd(page.selectedYmd) + ' 00:00:00'
	}
	page.pacidata = page.selectedYmd || ymd(page.pacitime)
}

export function resetContinuousReport(page) {
	page._continuousSummaryReady = false
	page._continuousSummaryRequest = null
	page.listall = []
	page.chartData.categories = []
	for (const series of page.chartData.series) series.data = []
	for (const key of Object.keys(page.$data || page)) {
		if (/^(youxiao|junzhi|biaozhun|zuida|zhongweishu|zuixiaozhi|xeuyafuhe|yejian|xycf|byxs|dmyhzs)(_|$)/.test(key)) {
			page[key] = /_(SZY|SSY|pulse)_[bYQH]$/.test(key) ? 'NA' : ''
		} else if (/^(jianyi|fenxi)\d*$/.test(key)) page[key] = ''
	}
	page.yanminggan = 'NA'
	page.gaoya = 1
	page.showWeightBpAnalysis = false
	page.tizhongBMI = page.tizhongBMIa = page.tizhongBMIjianyi = ''
}

export function applyContinuousSummary(page, rows) {
	const groups = {
		b: rows.filter(row => row.period === 'day'),
		Y: rows.filter(row => row.period === 'night'),
		Q: rows.filter(row => row.time >= '06:00:00' && row.time < '08:00:00'),
		H: rows
	}
	for (const [suffix, group] of Object.entries(groups)) {
		page['youxiao_SZY_' + suffix] = group.length
		for (const [name, field] of [['SZY', 'systolic'], ['SSY', 'diastolic'], ['pulse', 'heartRate']]) {
			const values = group.map(row => row[field]).filter(Number.isFinite).sort((a, b) => a - b)
			if (!values.length) continue
			const n = values.length, middle = Math.floor(n / 2), key = '_' + name + '_' + suffix
			page['junzhi' + key] = Number((values.reduce((sum, value) => sum + value, 0) / n).toFixed(2))
			page['zuida' + key] = values[n - 1]
			page['zuixiaozhi' + key] = values[0]
			page['zhongweishu' + key] = n % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2
		}
	}
	// STD/CV conventions and clinical LOAD/NBR/MBS/AASI/rule outputs are only
	// defined on the server. Leave them NA rather than reuse another window.
}

export function loadContinuousReport(page) {
	syncContinuousReportDate(page)
	const id = page._detailRequestId = (page._detailRequestId || 0) + 1
	const currentContext = reportRequestGuard(page)
	const selectedDate = page.pacitime, calendarDate = page.selectedYmd, period = page.period, filter = page.filterVarList
	const isCurrent = () => id === page._detailRequestId && currentContext() &&
		page.pacitime === selectedDate && page.selectedYmd === calendarDate && page.period === period && page.filterVarList === filter
	page._reportClock = measurementClock()
	page._reportOverseas = !isChinaTimezone()
	// profDate identifies the server's batch, not each reading's local date.
	// Validate the period without applying these nominal bounds to returned rows.
	page._monitorRange = continuousReportRange(selectedDate, period, page._reportOverseas)
	resetContinuousReport(page)
	if (!page._monitorRange) return Promise.resolve()
	// The selected date has already passed the phone-local 07:00 batch rule.
	// Request that batch once; the period filter selects 1D/1W/1M, not extra batch dates.
	const dates = [String(selectedDate).slice(0, 10)]
	return fetchMonitorReportBatches(page, dates, { isCurrent }).then(raw => {
		if (!isCurrent()) return
		const rows = parseMonitorReportRows(raw)
		// Local values are a fallback; a completed server summary must survive a later detail response.
		if (page._reportOverseas && !page._continuousSummaryReady) applyContinuousSummary(page, rows)
		page.chartData.categories = rows.map((row, index) => index === 0 ?
			(page.idsss === '1' ? row.time.slice(0, 5) : row.date) : index === rows.length - 1 ? row.date : '')
		for (const [index, field] of ['systolic', 'diastolic', 'heartRate'].entries()) page.chartData.series[index].data = rows.map(row => row[field])
		// Details and charts use the same API reading times in every phone zone.
		// Absolute timestamps preserve identity and chronological sorting across DST.
		page.buildListallFromRetVarList(raw, rows)
	}).catch(error => {
		if (!isCurrent()) return
		console.warn('[continuous report] get_retVarList', error)
		uni.showToast({ title: page.$t('请求失败'), icon: 'none' })
	})
}
