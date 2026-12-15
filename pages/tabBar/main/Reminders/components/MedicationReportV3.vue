<template>
	<view class="v3-report">
		<!-- 范围切换暂不开放，当前入口通过本周趋势查看各自的单日报告。
		<view class="matrix-tabs">
			<view v-for="range in ranges" :key="range" class="matrix-tab" :class="{active:selectedDays===range}"
				@click="$emit('days-change',range)">{{ $t('矩阵周期'+range) }}</view>
		</view>
		-->
		<view v-if="!enabled" class="v3-empty">
			<text>{{ $t('用药报告关闭保留说明') }}</text>
			<button v-if="!historyVisible" class="history-button" @click="showHistory">{{ $t('查看历史用药报告') }}</button>
		</view>
		<template v-if="enabled || historyVisible">
			<view v-if="loading||failed" class="v3-empty" @click="failed && loadReport()">
				{{ $t(loading?'健康提醒加载中':'健康提醒加载失败') }}
			</view>
			<template v-else-if="report">
				<!-- 方案时段选择和分方案说明暂不显示。
				<view v-if="assessmentOptions.length > 1" class="history-selector">
					<picker :range="assessmentOptions" range-key="label" :value="assessmentIndex" @change="selectAssessment">
						<view>{{ assessmentOptions[assessmentIndex].label }} ▾</view>
					</picker>
					<text>{{ $t('用药报告分方案说明') }}</text>
				</view>
				-->
				<MedicationObservationAssessment v-if="displayAssessment" :assessment="displayAssessment"
					:trend-assessments="dailyAssessments" :active-report-date="displayDate"
					@select-date="selectReportDate" @retry-confirmations="loadReport" />
				<MedicationSevenDayReport v-if="dailyNavigation" :assessments="sevenDayAssessments" />
			</template>
		</template>
	</view>
</template>
<script>
	import {
		normalizeAnalysisReadings
	} from '../api/medicationAnalysisV3.js'
	import MedicationObservationAssessment from './MedicationObservationAssessment.vue'
	import MedicationSevenDayReport from './MedicationSevenDayReport.vue'
	import { buildMedicationSevenDayAssessments } from '../api/medicationSevenDayReport.js'
	import { buildMedicationObservationAssessment } from '../api/medicationObservationAssessment.js'
	import { getDeviceTimeZone } from '@/pages/api/unitls/timezone.js'
	import {
		buildMedicationReportV5
	} from '../api/medicationReportV5.js'
	import {
		buildReminderObservation
	} from '../api/medicationReminderObservation.js'
	import {
		createMedicationReminderStore
	} from '../api/medicationReminder.js'
	import {
		createHealthReminderStore,
		HEALTH_REMINDERS_CHANGED,
		HEALTH_REMINDER_TIMEZONE_CHANGED,
		reminderPhoneDate,
		localReminderDate
	} from '../api/healthReminders.js'
	export default {
		components: {
			MedicationObservationAssessment,
			MedicationSevenDayReport
		},
		props: {
			enabled: Boolean,
			takeSavedPlan: Function,
			dailyNavigation: Boolean,
			days: {
				type: Number,
				default: 1
			},
			refreshKey: {
				type: Number,
				default: 0
			}
		},
		data() {
			return {
				ranges: [1, 3, 7],
				loading: false,
				failed: false,
				historyVisible: false,
				selectedAssessmentId: '',
				selectedReportDate: '',
				dailyReportInput: null,
				report: null,
				latestReading: null,
				visibleCount: 20,
				observationLoading: false,
				observationFailed: false
			}
		},
		computed: {
			dailyAssessments() {
				if (!this.dailyNavigation || !this.dailyReportInput || !this.report) return []
				const monday = new Date(this.report.window.end + 'T12:00:00')
				monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7)
				return Array.from({length: 7}, (_, index) => {
					const day = new Date(monday)
					day.setDate(day.getDate() + index)
					const date = localReminderDate(day)
					// Future weekdays are empty placeholders, never a fallback to today's report.
					if (date > this.report.window.end) {
						const current = this.report.observation_assessment
						return {date, assessment: buildMedicationObservationAssessment({days: 1,
							now: this.dailyReportInput.now, window: {end: date}, schedule: [],
							target: current.target, medicationStatus: current.medicationStatus,
							bpHistoryStatus: this.dailyReportInput.bpHistoryStatus})}
					}
					const report = buildMedicationReportV5({...this.dailyReportInput, days: 1, reportDate: date})
					const assessments = [report.observation_assessment,
						...(report.historical_observation_assessments || []).map(entry => entry.assessment)].filter(Boolean)
					// Retain the saved historical result after a reminder was disabled or removed.
					const assessment = assessments.find(value => value.groups.some(group => group.pairedDays > 0)) ||
						assessments.find(value => value.groups.some(group => group.measurementCount > 0)) || assessments[0]
					return {date, assessment}
				})
			},
			sevenDayAssessments() {
				if (!this.dailyNavigation || !this.dailyReportInput || !this.report) return []
				return buildMedicationSevenDayAssessments(this.dailyReportInput, this.report.window.end, this.dailyAssessments)
			},
			displayDate() {
				return this.dailyAssessments.some(entry => entry.date === this.selectedReportDate) ? this.selectedReportDate :
					this.report && this.report.window.end || ''
			},
			displayAssessment() {
				if (!this.dailyNavigation) return this.selectedAssessment
				const entry = this.dailyAssessments.find(value => value.date === this.displayDate)
				return entry && entry.assessment
			},
			assessmentOptions() {
				if (!this.report) return []
				const assessment = this.report.observation_assessment
				return [{id: 'current', label: this.$t(assessment && assessment.scheduleChanges && assessment.scheduleChanges.length ?
					'用药报告合并汇总' : '用药报告当前方案'), assessment},
					...(this.report.historical_observation_assessments || []).map(entry => ({
						id: entry.id, label: entry.startLabel + ' ~ ' + entry.endLabel, assessment: entry.assessment
					}))]
			},
			assessmentIndex() {
				const chosen = this.assessmentOptions.findIndex(entry => entry.id === this.selectedAssessmentId)
				if (chosen >= 0) return chosen
				// After a removal, show the latest available result rather than a blank
				// current regimen. The selector still permits inspecting the new plan.
				const available = this.assessmentOptions.findIndex(entry => entry.assessment &&
					entry.assessment.groups.some(group => group.pairedDays > 0))
				return Math.max(0, available)
			},
			selectedAssessment() {
				const entry = this.assessmentOptions[this.assessmentIndex]
				return entry && entry.assessment
			},
			selectedDays() {
				if (this.dailyNavigation) return 7
				return this.ranges.includes(this.days) ? this.days : 1
			},
			recordedSymptoms() {
				return this.report && this.report.regimen ? this.report.readings.filter(reading => reading.symptoms) : []
			},
			reminderObservation() {
				return this.report && this.report.reminder_observation
			},
			observationChartData() {
				const points = this.reminderObservation ? this.reminderObservation.points : [];
				return {
					categories: points.map(r => (this.days === 1 ? '' : r.date.slice(5) + ' ') + r.time),
					series: [{
						name: this.$t('健康提醒收缩压') + ' (mmHg)',
						data: points.map(r => r.sbp)
					}, {
						name: this.$t('健康提醒舒张压') + ' (mmHg)',
						data: points.map(r => r.dbp)
					}]
				}
			},
			historyRange() {
				if (!this.report || this.report.readings.length || !this.latestReading) return 0
				return this.ranges.find(days => {
					const start = new Date(this.report.window.end + 'T12:00:00');
					start.setDate(start.getDate() - days + 1);
					return this.latestReading.date >= localReminderDate(start) && this.latestReading.date <= this
						.report.window.end
				}) || 0
			},
			reportReasons() {
				if (!this.report) return []
				const messages = this.report.reason_codes.filter(reason => reason !== 'NO_BP' && !(reason ===
					'CLINICAL_REPORT_PENDING' && this.report.observation_assessment)).map(reason => this.$t('报告原因' +
					reason))
				if (this.report.readings.length && !this.report.metrics.morning && !this.report.metrics.evening) messages
					.unshift(this.$t('报告暂无分析数据'))
				return messages
			},
			chartData() {
				const rows = this.report ? this.report.readings : [];
				return {
					categories: rows.map(r => (this.days === 1 ? '' : r.date.slice(5) + ' ') + r.time.slice(0, 5)),
					series: [{
						name: this.$t('健康提醒收缩压') + ' (mmHg)',
						data: rows.map(r => r.sbp)
					}, {
						name: this.$t('健康提醒舒张压') + ' (mmHg)',
						data: rows.map(r => r.dbp)
					}]
				}
			},
			chartOptions() {
				return {
					color: ['#008cff', '#24b436'],
					padding: [15, 8, 0, 0],
					dataLabel: false,
					legend: {
						fontSize: 10
					},
					xAxis: {
						disableGrid: true,
						labelCount: 4
					},
					yAxis: {
						data: [{
							title: 'mmHg'
						}]
					},
					extra: {
						line: {
							type: 'straight',
							width: 2
						}
					}
				}
			},
			sources() {
				const values = new Map();
				for (const r of this.report ? this.report.readings : []) {
					const id = r.device + '|' + r.source;
					if (!values.has(id)) values.set(id, {
						id,
						label: (r.device || this.$t('报告设备未知')) + ' / ' + (r.source === 'unknown' ? this.$t(
							'报告来源未知') : r.source),
						count: 0
					});
					values.get(id).count++
				}
				return [...values.values()]
			}
		},
		mounted() {
			this._confirmationsChanged = () => this.loadReport()
			uni.$on(HEALTH_REMINDERS_CHANGED, this._confirmationsChanged)
			uni.$on(HEALTH_REMINDER_TIMEZONE_CHANGED, this._confirmationsChanged)
			this.loadReport()
		},
		beforeDestroy() {
			this._disposed = true
			if (this._confirmationsChanged) uni.$off(HEALTH_REMINDERS_CHANGED, this._confirmationsChanged)
			if (this._confirmationsChanged) uni.$off(HEALTH_REMINDER_TIMEZONE_CHANGED, this._confirmationsChanged)
		},
		watch: {
			enabled() {
				this.historyVisible = false
				this.loadReport()
			},
			days() {
				this.loadReport()
			},
			refreshKey() {
				this.loadReport()
			}
		},
		methods: {
			selectReportDate(date) {
				if (this.dailyAssessments.some(entry => entry.date === date)) this.selectedReportDate = date
			},
			setConfirmationStatus(status) {
				if (this.dailyReportInput) this.dailyReportInput = {...this.dailyReportInput, bpHistoryStatus: status}
				this.report.observation_assessment = { ...this.report.observation_assessment, bpHistoryStatus: status }
				this.report.historical_observation_assessments = (this.report.historical_observation_assessments || []).map(entry => ({
					...entry, assessment: {...entry.assessment, bpHistoryStatus: status}
				}))
			},
			showHistory() {
				this.historyVisible = true
				return this.loadReport()
			},
			selectAssessment(event) {
				const entry = this.assessmentOptions[Number(event.detail.value)]
				if (entry) this.selectedAssessmentId = entry.id
			},
			formatMean(value) {
				return value ? Number(value.sbp).toFixed(1) + '/' + Number(value.dbp).toFixed(1) + ' mmHg' : '—'
			},
			formatFraction(value) {
				return value === null || value === undefined ? '—' : (value * 100).toFixed(1) + '%'
			},
			doseTiming(reading) {
				return reading.timing_relation === 'unknown' ? this.$t('报告实际服药关系未知') : this.$t(reading.timing_relation ===
					'before_dose' ? '报告实际服药前分钟' : '报告实际服药后分钟', {
						minutes: Math.abs(reading.minutes_from_confirmed_dose)
					})
			},
			versionLabel(version) {
				return (version.items || []).map(item => {
					const c = item.clinical || {};
					return [c.drugName || this.$t('药单暂不提供药名'), c.formulation, c.doseValue ? c.doseValue + ' ' + c
						.doseUnit : item.dose, (item.times || []).join(' / ')
					].filter(Boolean).join(' · ')
				}).join('; ')
			},
			async loadReport() {
				// Consume the parent's fresh snapshot even when tracking is disabled;
				// later refreshes must read the latest saved plan again.
				const savedPlan = this.takeSavedPlan && this.takeSavedPlan()
				const generation = this._generation = (this._generation || 0) + 1
				this.report = null;
				this.dailyReportInput = null;
				this.latestReading = null;
				this.failed = false;
				this.loading = false;
				this.visibleCount = 20
				this.observationLoading = false;
				this.observationFailed = false
				if (!this.enabled && !this.historyVisible) return
				const base = this.$url_APP_IP,
					token = uni.getStorageSync('token'),
					user = uni.getStorageSync('userid')
				if (!token || !user) return
				const current = () => !this._disposed && generation === this._generation && base === this
					.$url_APP_IP && token === uni.getStorageSync('token') && user === uni.getStorageSync('userid')
				const options = {
					baseUrl: base,
					get: (...args) => this.$get(...args),
					post: (...args) => this.$post(...args),
					storage: uni
				}
				this.loading = true
				try {
					const healthStore = createHealthReminderStore(options)
					let bpState = {status: 'loading', history: []}
					// Start independent reads together and handle optional failures immediately.
					const bpHistoryTask = healthStore.loadBloodPressureReportHistory().then(
						history => (bpState = {status: 'ready', history}),
						() => (bpState = {status: 'failed', history: []}))
					const bpSettingsTask = healthStore.loadBloodPressure().then(
						settings => ({settings}), () => ({failed: true}))
					const historyTask = healthStore.loadMedicationReportHistory()
					const planTask = savedPlan ? Promise.resolve(savedPlan) : createMedicationReminderStore(options).loadPlan()
					const pressureTask = planTask.then(async plan => {
						if (!current()) return
						const now = Date.now(), displayTimezone = getDeviceTimeZone(),
							start = new Date(reminderPhoneDate(now) + 'T12:00:00');
						start.setDate(start.getDate() - Math.max(14, this.days) + 1)
						// Recorded local dates can be ahead after travel across the date line.
						// Read those dates as well; the report still rejects future instants.
						const queryEnd = new Date(reminderPhoneDate(now) + 'T12:00:00')
						queryEnd.setDate(queryEnd.getDate() + 2)
						const latest = (plan.versions || []).slice(-1)[0]
						if (latest && latest.startedAt) {
							const baseline = new Date(latest.startedAt);
							baseline.setDate(baseline.getDate() - 7);
							if (baseline < start && now - baseline.getTime() <= 90 * 86400000) start.setTime(baseline
								.getTime())
						}
						const result = await this.$post(base + this.$url_query_log_v2, {
							deviceSn: [user],
							dataType: 'pressure',
							slaveList: [{
								slaveSn: '0',
								register: 'highPressure'
							}, {
								slaveSn: '0',
								register: 'lowPressure'
							}],
							startTime: localReminderDate(start) + ' 00:00:00',
							endTime: localReminderDate(queryEnd) + ' 23:59:59'
						}, {
							Authorization: 'Bearer ' + token,
							'content-type': 'application/json;charset=UTF-8'
						})
						if (!current()) return
						if (!result || result.code !== 200) throw new Error('BP read failed')
						const rows = Array.isArray(result.data) ? result.data : Array.isArray(result.rows) ? result.rows :
							[]
						return {plan, rows, now, displayTimezone}
					})
					const [pressure, history] = await Promise.all([pressureTask, historyTask])
					if (!current() || !pressure) return
					const {plan, rows, now, displayTimezone} = pressure
					const initialBPState = bpState
					const reportInput = { rows, days: this.selectedDays, now, plan, history, calendarWeek: false, displayTimezone, queryAccountId: user, reminderBased: true,
						bpHistory: initialBPState.history, bpHistoryStatus: initialBPState.status }
					this.dailyReportInput = reportInput
					this.report = {
						...buildMedicationReportV5(reportInput),
						reminder_observation: null
					}
					let readings = this.report.regimen ? this.report.readings :
						normalizeAnalysisReadings(rows, now, displayTimezone).readings
					this.latestReading = readings[readings.length - 1] || null
					this._exportData = {
						report: this.report,
						input: {
							reminderBased: true,
							rows,
							queryAccountId: user,
							plan,
							history,
							displayTimezone,
							...(initialBPState.status === 'ready' ? {bpHistory: initialBPState.history} : {})
						}
					}
					// 提醒关联独立加载，慢请求或失败不阻塞原有血压报告。
					this.loading = false;
					this.observationLoading = true
					const confirmationsTask = (async () => {
						try {
							const state = await bpHistoryTask
							if (!current() || initialBPState.status !== 'loading') return
							if (state.status === 'ready') {
								const bpHistory = state.history
								this.dailyReportInput = {...reportInput, bpHistory, bpHistoryStatus: 'ready'}
								if (bpHistory.length) {
									this.report = { ...this.report, ...buildMedicationReportV5({ ...reportInput, bpHistory, bpHistoryStatus: 'ready' }) }
									this._exportData.report = this.report
									if (this.report.regimen) readings = this.report.readings
									this.latestReading = readings[readings.length - 1] || null
								} else this.setConfirmationStatus('ready')
								this._exportData.input.bpHistory = bpHistory
							} else this.setConfirmationStatus('failed')
						} catch (error) {
							if (current()) this.setConfirmationStatus('failed')
						}
					})()
					try {
						const settingsResult = await bpSettingsTask
						if (settingsResult.failed) throw new Error('BP settings read failed')
						const bpSettings = settingsResult.settings
						await confirmationsTask
						if (!current()) return
						this.report.reminder_observation = buildReminderObservation({
							readings,
							settings: bpSettings,
							medication: plan.reminders || [],
							days: this.selectedDays,
							now
						})
						this._exportData.input.bpSettings = bpSettings
					} catch (error) {
						if (current()) this.observationFailed = true
					} finally {
						if (current()) this.observationLoading = false
					}
					await confirmationsTask
				} catch (error) {
					if (current()) this.failed = true
				} finally {
					if (current()) this.loading = false
				}
			},
			exportReport() {
				if (this.report) uni.setClipboardData({
					data: JSON.stringify(this._exportData, null, 2),
					success: () => uni.showToast({
						title: this.$t('报告已复制'),
						icon: 'none'
					})
				})
			}
		}
	}
</script>
<style scoped>
	.history-selector { margin: 12px 3px; padding: 12px; border-radius: 12px; background: #fff; color: #527596; font-size: 13px; }
	.history-selector picker { padding: 8px; border-radius: 8px; background: #eaf4ff; overflow-wrap: anywhere; }
	.history-selector text { display: block; margin-top: 8px; font-size: 11px; line-height: 1.7; }
	.history-button { margin-top: 12px; background: #eaf4ff; color: #167cbe; font-size: 14px; }
	.matrix-tabs {
		display: flex;
		padding: 4px;
		border-radius: 12px;
		background: #e5edf7;
		margin: 0 3px 4px
	}

	.matrix-tab {
		flex: 1;
		text-align: center;
		font-size: 16px;
		line-height: 1.5;
		padding: 8px 4px;
		border-radius: 9px;
		color: #34485e
	}

	.matrix-tab.active {
		background: linear-gradient(120deg, #168cf3, #086ee6);
		color: #fff;
		box-shadow: 0 2px 6px rgba(0, 110, 230, .18)
	}

	.v5-status {
		margin-top: 16px;
		padding: 12px;
		background: #fff8e9;
		border-radius: 9px;
		color: #78602e
	}

	.v3-report {
		background: #fff;
		border-radius: 16px;
		padding: 16px;
		margin-top: 18px;
		color: #19324e
	}

	.v3-heading {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		font-weight: bold;
		font-size: 17px
	}

	.v3-range {
		font-size: 13px;
		font-weight: normal;
		color: #1783ce;
		padding: 8px;
		background: #edf7ff;
		border-radius: 8px
	}

	.v3-tier {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 8px;
		color: #167cbe;
		margin: 20px 0 10px;
		font-size: 13px
	}

	.v3-description {
		display: block;
		line-height: 1.7;
		font-size: 14px
	}

	.v3-quality,
	.v3-means {
		display: flex;
		gap: 8px;
		margin-top: 15px
	}

	.v3-quality>view,
	.v3-means>view {
		flex: 1;
		background: #f1f7fc;
		border-radius: 9px;
		padding: 10px;
		text-align: center;
		font-size: 12px
	}

	.v3-quality text,
	.v3-means text {
		display: block;
		font-size: 17px;
		font-weight: bold;
		margin-top: 7px
	}

	.v3-note {
		display: block;
		color: #687b90;
		font-size: 12px;
		line-height: 1.6;
		margin: 6px 0;
		word-break: break-all
	}

	.v3-chart {
		height: 230px;
		margin-top: 15px
	}

	.v3-section {
		border-top: 1px solid #e5edf5;
		padding-top: 15px;
		margin-top: 18px
	}

	.v3-section-title {
		display: block;
		font-weight: bold;
		font-size: 15px;
		margin-bottom: 8px
	}

	.v3-reason {
		display: block;
		font-size: 13px;
		line-height: 1.7;
		color: #78602e;
		margin: 6px 0
	}

	.v3-counts {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		font-size: 13px
	}

	.v3-drug,
	.v3-version {
		padding: 8px 0;
		font-size: 14px
	}

	.v3-reading {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 5px;
		font-size: 12px;
		padding: 10px 0;
		border-bottom: 1px solid #edf2f7
	}

	.v3-reading .v3-note {
		width: 100%;
		margin: 0
	}

	.v3-empty {
		text-align: center;
		color: #647e96;
		padding: 30px 10px;
		font-size: 14px
	}

	.v3-export,
	.v3-more {
		background: #eef8ff;
		font-size: 13px;
		color: #167cbe;
		margin-top: 14px
	}

	.v3-report {
		background: transparent;
		border-radius: 0;
		padding: 0;
		margin-top: 20px
	}
</style>
