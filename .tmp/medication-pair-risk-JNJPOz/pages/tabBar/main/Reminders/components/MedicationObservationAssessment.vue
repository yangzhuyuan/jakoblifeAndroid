<template>
	<view class="matrix-report">
		<view v-if="assessment.groups.length>1" class="matrix-source">
			<text>{{ $t('矩阵数据来源') }}</text>
			<picker :range="sourceLabels" :value="groupIndex" @change="selectSource">
				<view>{{ sourceLabels[groupIndex] }} ▾</view>
			</picker>
		</view>
		<view class="matrix-card matrix-overview">
			<view class="matrix-heading">
				<view class="matrix-clipboard">
					<view class="clipboard-clip"></view>
					<view class="clipboard-line"></view>
					<view class="clipboard-line short"></view>
					<view class="clipboard-pill"></view>
				</view>
				<view class="matrix-heading-copy"><text
						class="matrix-title">{{ $t(assessment.days===1?'矩阵当日报告':'矩阵多日报告',{days:assessment.days}) }}</text><text
						class="matrix-subtitle">{{ $t('矩阵报告副标题') }}</text></view>
			</view>
			<view v-for="risk in assessment.risks" :key="risk.id" class="matrix-risk">
				<text class="matrix-risk-reading">{{ risk.date }} {{ risk.time }} · {{ risk.sbp }}/{{ risk.dbp }} mmHg ·
					{{ $t('用药评估来源'+risk.kind) }}</text>
				<text v-for="code in risk.codes" :key="code">{{ $t('用药评估风险'+code) }}</text>
			</view>
			<view class="matrix-verdict" :class="'tone-'+tone">
				<view class="matrix-verdict-icon" :class="{'matrix-verdict-pending':tone==='neutral'}">
					<view v-if="tone==='neutral'" class="matrix-verdict-dots" aria-hidden="true">
						<view v-for="dot in 3" :key="dot" class="matrix-verdict-dot"></view>
					</view>
					<text v-else>{{ tone==='good'?'✓':'!' }}</text>
				</view>
				<view class="matrix-verdict-copy"><text class="effect-heading">{{ $t('矩阵评估结果') }}</text><text
						class="matrix-verdict-title">{{ verdictTitle }}</text><text v-if="assessment.confirmedCount"
						class="matrix-verdict-detail">{{ $t('矩阵已确认服药',{count:assessment.confirmedCount}) }}</text><text
						v-if="assessment.bpConfirmedCount"
						class="matrix-verdict-detail">{{ $t('矩阵已确认测量',{count:assessment.bpConfirmedCount}) }}</text><text
						class="matrix-verdict-detail matrix-summary-detail">{{ summaryDetail }}</text></view>
			</view>
			<text v-if="assessment.bpHistoryStatus==='loading'" class="matrix-note">{{ $t('矩阵测量确认加载中') }}</text>
			<text v-else-if="assessment.bpHistoryStatus==='failed'" class="matrix-note"
				@click="$emit('retry-confirmations')">{{ $t('矩阵测量确认加载失败') }}</text>
			<text v-if="scheduledObservation" class="matrix-note">{{ $t('矩阵按设置时间观察') }}</text>
			<text v-else-if="group.confirmationBased||assessment.confirmationTimeCount&&!group.pairedDays"
				class="matrix-note">{{ $t('矩阵按确认时间观察') }}</text>
			<text v-if="assessment.scheduleChanges && assessment.scheduleChanges.length"
				class="matrix-note">{{ $t('用药报告提醒合并说明') }}</text>
			<text v-if="scheduledObservation&&group.measurementCount&&!group.pairs.length"
				class="matrix-note">{{ $t('矩阵无符合设置配对') }}</text>
			<text v-if="group.missingBefore" class="matrix-note">{{ $t('矩阵缺药前测量',{count:group.missingBefore}) }}</text>
			<text v-if="group.missingAfter" class="matrix-note">{{ $t('矩阵缺药后测量',{count:group.missingAfter}) }}</text>
			<view v-if="group.change" class="matrix-effect" :class="{'effect-risk':tone==='danger'}">
				<text class="effect-heading">{{ $t('矩阵用药变化标题') }}</text>
				<text class="effect-result">{{ pairedResult(group) }}</text>
				<text v-if="group.conclusion==='UNCLASSIFIED'" class="matrix-note">{{ $t('矩阵结论UNCLASSIFIED') }}</text>
				<text class="matrix-note">{{ $t('矩阵变化'+group.change.state) }} ·
					{{ changeDescription(group.change) }}</text>
				<text v-if="assessment.days>1&&group.pairedDays===1" class="matrix-note">{{ $t('矩阵单日不足说明') }}</text>
				<text class="matrix-note">{{ $t('矩阵用药观察限制') }}</text>
			</view>
			<view v-if="measurementOverview" class="matrix-metrics matrix-measurement-summary">
				<view class="matrix-metric"><text class="metric-label">{{ $t('矩阵平均测量血压') }}</text><text
						class="metric-value"
						:class="{'metric-long':bp(group.measurementMean).length>7}">{{ bp(group.measurementMean) }}</text><text
						class="metric-unit">mmHg</text></view>
				<view class="matrix-metric"><text class="metric-label">{{ $t('矩阵测量次数') }}</text><text
						class="metric-value">{{ group.measurementCount }}</text></view>
				<view class="matrix-metric"><text class="metric-label">{{ $t('矩阵有测量天数') }}</text><text
						class="metric-value">{{ group.measuredDays }} / {{ assessment.days }}</text></view>
			</view>
			<view v-else class="matrix-metrics">
				<view class="matrix-metric"><text class="metric-label">{{ $t('矩阵平均药前') }}</text><text
						class="metric-value"
						:class="{'metric-long':bp(group.before).length>7}">{{ bp(group.before) }}</text><text
						class="metric-unit">mmHg</text></view>
				<view class="matrix-metric"><text class="metric-label">{{ $t('矩阵平均药后') }}</text><text
						class="metric-value"
						:class="{'metric-long':bp(group.after).length>7}">{{ bp(group.after) }}</text><text
						class="metric-unit">mmHg</text></view>
				<view class="matrix-metric"><text
						class="metric-label">{{ $t(changeDirection==='down'?'矩阵平均下降':changeDirection==='up'?'矩阵平均上升':'矩阵平均变化') }}</text><text
						class="metric-value metric-change"
						:class="['change-'+changeDirection,{'metric-long':changeText.length>8}]">{{ changeText }}</text><text
						class="metric-unit">mmHg</text></view>
			</view>
			<view class="matrix-rate-summary">
				<view class="metric-rate-label matrix-rate-heading"><text>{{ $t('矩阵血压达标率') }}</text><text
						class="matrix-info" :aria-label="$t('矩阵达标率说明标题')"
						@click="rateInfoVisible=!rateInfoVisible">i</text></view>
				<text class="metric-value">{{ percent(group.postTargetRate) }}</text>
				<text v-if="group.postTargetRate!==null"
					class="metric-unit">{{ $t('矩阵达标天数',{count:group.targetDays,total:group.pairedDays}) }}</text>
				<text class="matrix-note">{{ postTargetSummary }}</text>
			</view>
			<text v-if="rateInfoVisible" class="matrix-note matrix-rate-info">{{ $t('矩阵达标率说明') }}</text>
			<text v-if="measurementOverview" class="matrix-note">{{ $t('矩阵测量汇总说明') }}</text>
			<view class="matrix-completeness">
				<text>{{ $t('用药评估有效配对天数',{count:group.pairedDays,days:assessment.days}) }}</text><text
					class="matrix-period">{{ assessment.dates[0] }} —
					{{ assessment.dates[assessment.dates.length-1] }}</text>
			</view>
			<text v-if="assessment.target"
				class="matrix-note">{{ $t(assessment.target.source==='reference'?'矩阵方案参考范围':assessment.target.source==='doctor_advice'?'个人目标报告来源':'用药评估个人目标',assessment.target) }}</text>
			<text v-for="reason in group.reasons" :key="reason"
				class="matrix-note">{{ $t(reason==='SOURCE_UNKNOWN'&&deviceSource?'矩阵原因DEVICE_TYPE_UNKNOWN':'矩阵原因'+reason) }}</text>
		</view>
		<view class="matrix-card">
			<view class="matrix-daily-heading"><text
					class="matrix-title">{{ $t(assessment.days===1?'矩阵当日评估':'矩阵每日评估',{days:assessment.days}) }}</text>
				<view class="matrix-legend">
					<view><text class="legend-dot target"></text><text>{{ $t('矩阵状态TARGET') }}</text></view>
					<view><text class="legend-dot high"></text><text>{{ $t('矩阵状态HIGH') }}</text></view>
					<view><text class="legend-dot measured"></text><text>{{ $t('矩阵状态MEASURED') }}</text></view>
					<view><text class="legend-dot missing"></text><text>{{ $t('矩阵状态MISSING') }}</text></view>
				</view>
			</view>
			<text v-if="group.measurementCount" class="matrix-note matrix-daily-note">{{ $t('矩阵每日汇总说明') }}</text>
			<view class="matrix-days" :class="{'matrix-days-compact':assessment.days===7}">
				<view v-for="day in group.daily" :key="day.date" class="matrix-day"
					:class="['day-'+dayTone(day),{'day-selected':selectedDate===day.date}]"
					:aria-label="day.date+' '+$t('矩阵状态'+day.status)"
					@click="selectedDate=selectedDate===day.date?'':day.date">
					<text class="day-label">{{ dayLabel(day) }}</text><text
						class="day-date">{{ day.date.slice(5) }}</text>
					<view class="day-status" :class="{'day-status-pending':dayPending(day)}">
						<view v-if="dayPending(day)" class="day-status-dots" aria-hidden="true">
							<view v-for="dot in 3" :key="dot" class="day-status-dot"></view>
						</view><text
							v-else>{{ day.status==='TARGET'?'✓':day.status==='NEAR_TARGET'?'≈':['HIGH','LOW','NEAR_LOW','SEVERE_HIGH'].includes(day.status)?'!':'—' }}</text>
					</view>
					<text v-if="day.valid" class="day-count">{{ $t('矩阵平均药后') }}</text>
					<text v-if="day.measurementMean||day.valid"
						class="day-mean">{{ dailyBP(day.valid?day.after:day.measurementMean) }}</text><text
						v-if="day.measurementMean||day.valid" class="day-unit">mmHg</text>
					<text v-if="!day.measurementCount&&day.status==='UPCOMING'"
						class="day-count">{{ $t('矩阵状态UPCOMING') }}</text>
				</view>
			</view>
			<view v-if="selectedDay" class="matrix-day-detail">
				<text class="matrix-title">{{ selectedDay.date }} · {{ $t('矩阵状态'+selectedDay.status) }}</text>
				<text v-if="selectedDay.confirmedCount"
					class="matrix-note">{{ $t('矩阵已确认服药',{count:selectedDay.confirmedCount}) }}</text>
				<text v-if="selectedDay.bpConfirmedCount"
					class="matrix-note">{{ $t('矩阵已确认测量',{count:selectedDay.bpConfirmedCount}) }}</text>
				<text v-if="scheduledObservation" class="matrix-note">{{ $t('矩阵按设置时间观察') }}</text>
				<text v-else-if="selectedDay.confirmationBased||selectedDay.confirmationTimeCount&&!selectedDay.valid"
					class="matrix-note">{{ $t('矩阵按确认时间观察') }}</text>
				<text v-if="selectedDay.measurementMean" class="matrix-note">{{ $t('矩阵平均测量血压') }}
					{{ bp(selectedDay.measurementMean) }} mmHg ·
					{{ $t('矩阵测量次数简写',{count:selectedDay.measurementCount}) }}</text>
				<text v-if="selectedDay.valid" class="matrix-note">{{ $t('矩阵平均药前') }} {{ bp(selectedDay.before) }} →
					{{ $t('矩阵平均药后') }} {{ bp(selectedDay.after) }} mmHg</text>
				<template v-if="selectedDay.valid&&selectedDay.change">
					<text class="effect-result">{{ $t('矩阵评估结果') }}：{{ pairedResult(selectedDay) }}</text>
					<text class="matrix-note">{{ $t(selectedDay.post.controlled?'矩阵药后已达标':'矩阵药后未达标') }}</text>
					<text class="matrix-note">{{ $t('矩阵变化'+selectedDay.change.state) }} ·
						{{ changeDescription(selectedDay.change) }}</text>
					<text v-for="pair in selectedPairs" :key="pair.id"
						class="matrix-note">{{ $t('矩阵配对测量时间',{before:pair.beforeTime,after:pair.afterTime}) }}</text>
				</template>
				<text v-if="!selectedDay.valid||selectedDay.conclusion==='UNCLASSIFIED'"
					class="matrix-note">{{ selectedDay.valid?$t('矩阵结论'+selectedDay.conclusion):$t(selectedDay.status==='UPCOMING'?'矩阵未来日说明':scheduledObservation&&selectedDay.measurementCount&&!group.pairs.some(pair=>pair.date===selectedDay.date)?'矩阵无符合设置配对':selectedDay.measurementCount?'矩阵已有测量日说明':selectedDay.bpConfirmedCount?'矩阵测量已确认无读数':'矩阵无测量日说明') }}</text>
			</view>
		</view>
		<view class="matrix-card matrix-advice">
			<view class="matrix-bot">
				<view class="bot-antenna"></view>
				<view class="bot-head">
					<view class="bot-face">
						<view></view>
						<view></view>
					</view>
				</view>
				<view class="bot-body"></view>
			</view>
			<view class="matrix-advice-copy"><text class="matrix-title">{{ $t('矩阵分析建议') }}</text><text
					v-for="(line,index) in advice" :key="index" class="matrix-advice-line">• {{ line }}</text></view>
		</view>
	</view>
</template>
<script>
	export default {
		props: {
			assessment: {
				type: Object,
				required: true
			}
		},
		data() {
			return {
				selectedGroupId: '',
				selectedDate: '',
				rateInfoVisible: false
			}
		},
		watch: {
			assessment() {
				this.selectedGroupId = '';
				this.selectedDate = '';
				this.rateInfoVisible = false
			}
		},
		computed: {
			scheduledObservation() {
				return ['current_schedule', 'effective_schedule'].includes(this.assessment.timeBasis)
			},
			groupIndex() {
				return Math.max(0, this.assessment.groups.findIndex(group => group.id === this.selectedGroupId))
			},
			sourceLabels() {
				return this.assessment.groups.map(group => this.$t(group.kind === 'UNKNOWN' && group.device ?
					'矩阵来源DEVICE' : '用药评估来源' + group.kind) + ' · ' + (group.device || this.$t('报告设备未知')))
			},
			group() {
				return this.assessment.groups[this.groupIndex] || {
					conclusion: this.assessment.medicationStatus === 'taking' ? 'INSUFFICIENT_DATA' :
						'MEDICATION_UNKNOWN',
					before: null,
					after: null,
					change: null,
					postTargetRate: null,
					overallTargetRate: null,
					responseRate: null,
					lowRate: null,
					riseRate: null,
					pairedDays: 0,
					targetDays: 0,
					measurementCount: 0,
					measuredDays: 0,
					measurementMean: null,
					pairs: [],
					reasons: this.assessment.target ? [] : ['TARGET_UNKNOWN'],
					daily: this.assessment.dates.map((date, index) => {
						const confirmations = (this.assessment.confirmationDays || []).find(day => day.date ===
							date) || {}
						return {
							...confirmations,
							date,
							index: index + 1,
							status: date > this.assessment.today && !confirmations.bpConfirmedCount && !
								confirmations.confirmedCount ? 'UPCOMING' : confirmations.bpConfirmedCount ?
								'CONFIRMED' : 'MISSING',
							valid: false,
							measurementCount: 0,
							measurementMean: null
						}
					})
				}
			},
			deviceSource() {
				return this.group.kind === 'UNKNOWN' && !!this.group.device
			},
			verdictTitle() {
				if (this.group.change && ['TARGET_UNKNOWN', 'UNCLASSIFIED'].includes(this.group.conclusion)) return this
					.pairedResult(this.group)
				if (this.assessment.days === 1 && this.group.change && this.group.conclusion === 'INSUFFICIENT_DATA')
					return this.$t('矩阵单日结果', {
						result: this.pairedResult(this.group)
					})
				if (!this.group.pairedDays && ['INSUFFICIENT_DATA', 'ACTUAL_DOSE_UNKNOWN'].includes(this.group
						.conclusion)) {
					if (this.assessment.bpConfirmedCount) return this.$t(this.assessment.confirmedCount ? '矩阵服药测量均已确认' :
						'矩阵测量已确认')
					if (this.assessment.confirmedCount) return this.$t('矩阵已服药待配对')
				}
				return this.group.conclusion === 'SOURCE_UNKNOWN' && this.deviceSource ? this.$t('矩阵设备来源说明') : this
					.conclusionText(this.group)
			},
			measurementOverview() {
				return !this.group.pairedDays && this.group.measurementCount > 0
			},
			selectedDay() {
				return this.group.daily.find(day => day.date === this.selectedDate)
			},
			selectedPairs() {
				return this.group.pairs.filter(pair => pair.date === this.selectedDate)
			},
			tone() {
				if (['SEVERE_HIGH', 'LOW_RISK', 'PERSISTENT_LOW', 'RECURRENT_LOW', 'RECORDED_LOW', 'EXCESSIVE_DROP']
					.includes(this.group.conclusion)) return 'danger'
				if (['GOOD_RESPONSE', 'GOOD_RESPONSE_CONTROL', 'CONTROLLED', 'MAINTAINED', 'SUSTAINED_CONTROL',
						'PARTIAL_CONTROL'
					].includes(this.group.conclusion)) return 'good'
				return ['POOR_CONTROL', 'ABNORMAL_RISE', 'SUSTAINED_POOR', 'INSUFFICIENT_CONTROL', 'PARTIAL_RESPONSE',
					'NO_CLEAR_RESPONSE', 'UNSTABLE', 'INCONSISTENT'
				].includes(this.group.conclusion) ? 'warning' : 'neutral'
			},
			changeDirection() {
				const change = this.group.change
				if (!change) return 'none'
				if (change.sbp >= 0 && change.dbp >= 0 && (change.sbp > 0 || change.dbp > 0)) return 'down'
				if (change.sbp <= 0 && change.dbp <= 0 && (change.sbp < 0 || change.dbp < 0)) return 'up'
				return change.sbp === 0 && change.dbp === 0 ? 'stable' : 'mixed'
			},
			changeText() {
				const change = this.group.change
				if (!change) return '—'
				const arrow = this.changeDirection === 'down' ? '↓' : this.changeDirection === 'up' ? '↑' : this
					.changeDirection === 'mixed' ? '↕' : ''
				return arrow + this.number(this.changeDirection === 'up' ? -change.sbp : change.sbp) + '/' + this.number(
					this.changeDirection === 'up' ? -change.dbp : change.dbp)
			},
			postTargetSummary() {
				if (this.group.postTargetRate === null) return this.$t('矩阵药后达标待评估')
				if (this.assessment.days === 1) return this.$t(this.group.targetDays ? '矩阵药后已达标' : '矩阵药后未达标')
				return this.$t('矩阵药后有效天数', {
					count: this.group.targetDays,
					total: this.group.pairedDays
				})
			},
			summaryDetail() {
				if (this.measurementOverview) return this.$t('矩阵已有测量说明', {
					count: this.group.measurementCount,
					measuredDays: this.group.measuredDays,
					days: this.assessment.days
				})
				if (!this.group.measurementCount && this.assessment.bpConfirmedCount) return this.$t('矩阵测量已确认无读数')
				if (!this.group.pairedDays) return this.$t('矩阵等待配对')
				return this.$t('矩阵有效数据说明', {
						valid: this.group.pairedDays,
						days: this.assessment.days
					}) +
					(this.group.postTargetRate === null ? '' : this.$t('矩阵达到目标说明', {
						count: this.group.targetDays
					}))
			},
			advice() {
				const lines = []
				if (this.group.change && this.group.change.state === 'STABLE') lines.push(this.$t('矩阵建议稳定'))
				else if (this.group.change) {
					lines.push(this.$t(this.changeDirection === 'down' ? '矩阵建议下降' : this.changeDirection === 'up' ?
						'矩阵建议上升' : '矩阵建议变化', {
							sbp: this.number(Math.abs(this.group.change.sbp)),
							dbp: this.number(Math.abs(this.group.change.dbp))
						}))
				} else lines.push(this.$t(this.scheduledObservation ? '矩阵按设置补测' : '矩阵建议补测'))
				if (this.group.postTargetRate !== null) lines.push(this.$t('矩阵建议目标', {
					count: this.group.targetDays,
					total: this.group.pairedDays
				}))
				else if (!this.assessment.target) lines.push(this.$t('矩阵原因TARGET_UNKNOWN'))
				lines.push(this.$t(this.tone === 'danger' ? '矩阵建议风险' : '矩阵建议随访'))
				return lines
			}
		},
		methods: {
			conclusionText(value) {
				if (value.matrix === 'single-day-v1' && ['INSUFFICIENT_CONTROL', 'NO_CLEAR_RESPONSE', 'EXCESSIVE_DROP']
					.includes(value.conclusion)) return this.$t('矩阵当日结论' + value.conclusion)
				return this.$t('矩阵结论' + value.conclusion)
			},
			pairedResult(value) {
				if (!['UNCLASSIFIED', 'INSUFFICIENT_DATA', 'TARGET_UNKNOWN'].includes(value.conclusion)) return this
					.conclusionText(value)
				return this.$t('矩阵变化' + value.change.state)
			},
			changeDescription(change) {
				const part = value => this.$t(value > 0 ? '矩阵数值下降' : value < 0 ? '矩阵数值上升' : '矩阵数值不变', {
					value: this.number(Math.abs(value))
				})
				return this.$t('矩阵变化描述', {
					sbp: part(change.sbp),
					dbp: part(change.dbp)
				})
			},
			selectSource(event) {
				const group = this.assessment.groups[Number(event.detail.value)];
				this.selectedGroupId = group ? group.id : '';
				this.selectedDate = ''
			},
			number(value) {
				return String(Math.round(value * 10) / 10)
			},
			bp(value) {
				return value ? this.number(value.sbp) + '/' + this.number(value.dbp) : '—'
			},
			dayLabel(day) {
				return this.assessment.days === 7 ? this.$t(['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(day.date +
					'T12:00:00').getDay()]) : this.$t('矩阵第几天', {
					day: day.index
				})
			},
			dailyBP(value) {
				return this.assessment.days === 7 ? Math.round(value.sbp) + '/' + Math.round(value.dbp) : this.bp(value)
			},
			percent(value) {
				return value === null || value === undefined ? '—' : (value * 100).toFixed(1) + '%'
			},
			dayPending(day) {
				return !['TARGET', 'NEAR_TARGET', 'HIGH', 'LOW', 'NEAR_LOW', 'SEVERE_HIGH', 'UPCOMING'].includes(day
					.status) && !!(day.measurementCount || day.bpConfirmedCount)
			},
			dayTone(day) {
				return day.status === 'UPCOMING' ? 'upcoming' : day.status === 'TARGET' ? 'target' : day.status ===
					'HIGH' ? 'high' : ['LOW', 'NEAR_LOW', 'SEVERE_HIGH'].includes(day.status) ? 'risk' : day
					.measurementCount || day.bpConfirmedCount ? 'measured' : 'missing'
			}
		}
	}
</script>
<style scoped>
	.matrix-rate-summary {
		margin-top: 12px;
		padding: 12px;
		background: #f4f8fd;
		border-radius: 10px;
		text-align: center
	}

	.matrix-rate-heading {
		display: flex;
		justify-content: center;
		align-items: center;
		font-size: 13px;
		color: #536071;
		line-height: 1.6;
		overflow-wrap: anywhere
	}

	.day-status-pending {
		display: flex;
		align-items: center;
		justify-content: center
	}

	.day-status-dots {
		display: flex;
		align-items: center;
		justify-content: center
	}

	.day-status-dot {
		display: block;
		width: 3px;
		height: 3px;
		margin: 0 1px;
		border-radius: 50%;
		background: currentColor;
		flex-shrink: 0
	}

	.matrix-effect {
		border-inline-start: 3px solid #569bdd;
		background: #f4f8fd;
		border-radius: 8px;
		padding: 10px 12px;
		margin: 14px 0
	}

	.effect-heading {
		display: block;
		font-size: 11px;
		color: #687d93
	}

	.effect-result {
		display: block;
		font-size: 14px;
		font-weight: 600;
		line-height: 1.6;
		margin-top: 4px;
		overflow-wrap: anywhere
	}

	.effect-risk {
		border-color: #e26456;
		background: #fff3f1
	}

	.day-effect {
		display: block;
		font-size: 10px;
		line-height: 1.5;
		margin-top: 5px;
		overflow-wrap: anywhere
	}

	.matrix-days-compact .day-effect {
		font-size: 9px
	}

	.matrix-day.day-upcoming {
		background: #fafbfd;
		color: #9aa6b4;
		border: 1px dashed #dce3eb
	}

	.day-upcoming .day-status {
		background: #e3e8ee
	}

	.day-upcoming .day-count {
		margin-top: 6px
	}

	.matrix-verdict-pending {
		display: flex;
		align-items: center;
		justify-content: center
	}

	.matrix-verdict-dots {
		display: flex;
		align-items: center;
		gap: 4px
	}

	.matrix-verdict-dot {
		width: 4px;
		height: 4px;
		border-radius: 50%;
		background: currentColor;
		flex-shrink: 0
	}

	.matrix-report {
		color: #122846
	}

	.matrix-card {
		background: #fff;
		border: 1px solid #edf1f6;
		border-radius: 18px;
		padding: 16px;
		margin-top: 14px;
		box-shadow: 0 3px 10px rgba(25, 62, 103, .05)
	}

	.matrix-heading {
		display: flex;
		align-items: center;
		gap: 12px;
		margin-bottom: 16px
	}

	.matrix-heading-copy {
		flex: 1;
		min-width: 0
	}

	.matrix-title {
		display: block;
		font-size: 17px;
		font-weight: 700;
		line-height: 1.5;
		overflow-wrap: anywhere
	}

	.matrix-subtitle {
		display: block;
		color: #738092;
		font-size: 12px;
		line-height: 1.6;
		margin-top: 3px
	}

	.matrix-clipboard {
		position: relative;
		width: 32px;
		height: 38px;
		flex-shrink: 0;
		border-radius: 5px;
		background: linear-gradient(145deg, #12b3f6, #0879ec)
	}

	.clipboard-clip {
		position: absolute;
		width: 14px;
		height: 6px;
		border: 2px solid #fff;
		border-radius: 3px;
		top: -3px;
		left: 7px
	}

	.clipboard-line {
		position: absolute;
		top: 13px;
		left: 5px;
		width: 15px;
		height: 2px;
		background: #fff;
		border-radius: 2px
	}

	.clipboard-line.short {
		top: 20px;
		width: 10px
	}

	.clipboard-pill {
		position: absolute;
		bottom: 6px;
		right: 5px;
		width: 6px;
		height: 15px;
		border: 2px solid #fff;
		border-radius: 5px;
		transform: rotate(40deg)
	}

	.matrix-verdict {
		display: flex;
		align-items: center;
		gap: 12px;
		border-radius: 13px;
		padding: 15px 12px;
		margin: 12px 0 16px
	}

	.tone-good {
		background: #eaf7ee;
		color: #23822e
	}

	.tone-warning {
		background: #fff6df;
		color: #9b6900
	}

	.tone-danger {
		background: #fff0ed;
		color: #ac382b
	}

	.tone-neutral {
		background: #edf4fb;
		color: #53718c
	}

	.matrix-verdict-icon {
		width: 36px;
		height: 36px;
		border: 3px solid currentColor;
		border-radius: 50%;
		flex-shrink: 0;
		text-align: center;
		line-height: 34px;
		font-size: 26px;
		font-weight: bold
	}

	.matrix-verdict-copy {
		flex: 1;
		min-width: 0
	}

	.matrix-verdict-title {
		display: block;
		font-size: 17px;
		line-height: 1.5;
		font-weight: bold;
		overflow-wrap: anywhere
	}

	.matrix-verdict-detail {
		display: block;
		color: #52616d;
		font-size: 12px;
		line-height: 1.6;
		margin-top: 4px
	}

	.matrix-metrics {
		display: flex;
		border: 1px solid #e7eaf0;
		border-radius: 12px;
		padding: 12px 0
	}

	.matrix-metric {
		flex: 1;
		min-width: 0;
		text-align: center;
		padding: 0 3px;
		box-sizing: border-box
	}

	.matrix-metric+.matrix-metric {
		border-inline-start: 1px solid #e5e9ee
	}

	.metric-label {
		display: flex;
		justify-content: center;
		align-items: center;
		min-height: 34px;
		font-size: 11px;
		line-height: 1.5;
		color: #536071;
		overflow-wrap: anywhere
	}

	.metric-rate-label {
		gap: 3px
	}

	.metric-value {
		display: block;
		font-size: 21px;
		line-height: 1.4;
		font-weight: 750;
		white-space: nowrap;
		margin: 4px 0
	}

	.metric-unit {
		display: block;
		color: #7b8794;
		font-size: 11px;
		line-height: 1.5
	}

	.change-down {
		color: #28a243
	}

	.change-up {
		color: #b94c34
	}

	.change-mixed {
		color: #96712b
	}

	.matrix-info {
		flex-shrink: 0;
		border: 1px solid currentColor;
		width: 12px;
		height: 12px;
		line-height: 12px;
		font-size: 10px;
		border-radius: 50%;
		font-weight: bold
	}

	.matrix-completeness {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 5px;
		margin-top: 12px;
		font-size: 10px;
		color: #8090a0;
		line-height: 1.6
	}

	.matrix-note {
		display: block;
		font-size: 11px;
		color: #7a8795;
		line-height: 1.7;
		margin-top: 7px;
		overflow-wrap: anywhere
	}

	.matrix-rate-info {
		background: #eef6ff;
		padding: 8px;
		border-radius: 8px
	}

	.matrix-source {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		align-items: center;
		margin-top: 12px;
		font-size: 12px;
		color: #527596
	}

	.matrix-source picker {
		max-width: 70%;
		padding: 7px;
		background: #eaf4ff;
		border-radius: 8px;
		overflow-wrap: anywhere
	}

	.matrix-daily-heading {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 13px
	}

	.matrix-legend {
		display: flex;
		flex-wrap: wrap;
		gap: 9px;
		font-size: 10px;
		color: #758191
	}

	.matrix-legend>view {
		display: flex;
		align-items: center;
		gap: 4px
	}

	.legend-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		display: inline-block
	}

	.legend-dot.target {
		background: #42bc36
	}

	.legend-dot.high {
		background: #f5c239
	}

	.legend-dot.missing {
		background: #bcc7d3
	}

	.matrix-days {
		display: flex;
		gap: 5px
	}

	.matrix-day {
		flex: 1;
		min-width: 0;
		box-sizing: border-box;
		text-align: center;
		border-radius: 10px;
		padding: 10px 1px;
		border: 1px solid transparent
	}

	.day-target {
		background: #e9f7ec;
		color: #227b31
	}

	.day-high {
		background: #fff7df;
		color: #946b12
	}

	.day-risk {
		background: #ffedeb;
		color: #ae3a2c
	}

	.day-missing {
		background: #f1f4f8;
		color: #8797a8
	}

	.day-selected {
		border-color: currentColor
	}

	.day-label {
		display: block;
		font-size: 11px;
		line-height: 1.5;
		min-height: 17px;
		overflow-wrap: anywhere;
		color: #344353
	}

	.day-date {
		display: block;
		font-size: 8px;
		line-height: 1.6;
		margin-top: 2px;
		opacity: .8
	}

	.day-status {
		width: 22px;
		height: 22px;
		line-height: 22px;
		border-radius: 50%;
		background: #43bb39;
		color: #fff;
		font-size: 17px;
		font-weight: bold;
		margin: 7px auto 0
	}

	.day-high .day-status {
		background: #f3bd22
	}

	.day-risk .day-status {
		background: #e26456
	}

	.day-missing .day-status {
		background: #c3ccd7
	}

	.matrix-day-detail {
		border-top: 1px solid #e7edf3;
		margin-top: 12px;
		padding-top: 10px
	}

	.matrix-day-detail .matrix-title {
		font-size: 13px
	}

	.matrix-advice {
		display: flex;
		align-items: flex-start;
		gap: 14px;
		background: linear-gradient(115deg, #eff8ff, #eaf2ff);
		border-color: #fff
	}

	.matrix-advice-copy {
		flex: 1;
		min-width: 0
	}

	.matrix-advice-line {
		display: block;
		font-size: 12px;
		line-height: 1.8;
		color: #435970;
		margin-top: 5px;
		overflow-wrap: anywhere
	}

	.matrix-bot {
		position: relative;
		flex-shrink: 0;
		width: 46px;
		height: 66px;
		margin-top: 8px;
		background: radial-gradient(ellipse at center, #cae9ff, transparent 70%)
	}

	.bot-antenna {
		position: absolute;
		top: 1px;
		left: 22px;
		width: 3px;
		height: 12px;
		background: #73b8e8
	}

	.bot-antenna:before {
		content: '';
		position: absolute;
		top: -2px;
		left: -3px;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: #57b9f4
	}

	.bot-head {
		position: absolute;
		top: 12px;
		left: 2px;
		width: 42px;
		height: 32px;
		border-radius: 16px;
		background: linear-gradient(140deg, #fff, #b9d9ee);
		box-shadow: 0 2px 5px #accce2
	}

	.bot-face {
		position: absolute;
		left: 7px;
		top: 8px;
		width: 28px;
		height: 16px;
		border-radius: 7px;
		background: #12416b;
		display: flex;
		align-items: center;
		justify-content: space-around
	}

	.bot-face>view {
		width: 5px;
		height: 7px;
		background: #26bcff;
		border-radius: 4px
	}

	.bot-body {
		position: absolute;
		top: 46px;
		left: 12px;
		width: 24px;
		height: 16px;
		border-radius: 8px 8px 12px 12px;
		background: linear-gradient(#fff, #9ecbea)
	}

	.matrix-risk {
		background: #fff0ed;
		color: #a32e22;
		border-radius: 9px;
		padding: 10px;
		margin: 10px 0;
		font-size: 12px;
		line-height: 1.7
	}

	.matrix-risk text {
		display: block
	}

	.matrix-risk-reading {
		font-weight: bold
	}

	.matrix-metric {
		display: flex;
		flex-direction: column
	}

	.metric-label {
		flex: 1
	}

	.matrix-period,
	.metric-value {
		direction: ltr;
		unicode-bidi: isolate
	}

	.metric-change {
		font-size: 18px
	}

	.metric-value.metric-long {
		font-size: 14px
	}

	.matrix-measurement-summary .metric-label {
		flex: initial
	}

	.matrix-daily-note {
		margin-bottom: 10px
	}

	.day-measured {
		background: #eaf4ff;
		color: #3679b5
	}

	.day-measured .day-status,
	.legend-dot.measured {
		background: #569bdd
	}

	.day-mean {
		display: block;
		font-size: 14px;
		font-weight: 600;
		line-height: 1.6;
		margin-top: 6px;
		direction: ltr;
		unicode-bidi: isolate
	}

	.day-unit,
	.day-count {
		display: block;
		font-size: 10px;
		line-height: 1.6;
		overflow-wrap: anywhere
	}

	.matrix-days-compact .day-mean {
		font-size: 9px
	}

	.matrix-days-compact .day-unit,
	.matrix-days-compact .day-count {
		font-size: 8px
	}

	@media(max-width:360px) {
		.matrix-card {
			padding: 12px
		}

		.metric-value {
			font-size: 18px
		}

		.metric-change {
			font-size: 16px
		}

		.metric-value.metric-long {
			font-size: 13px
		}

		.metric-label {
			font-size: 10px
		}

		.matrix-title,
		.matrix-verdict-title {
			font-size: 16px
		}

		.matrix-days {
			gap: 3px
		}
	}

	@media(max-width:340px) {
		.matrix-metric {
			padding: 0 1px
		}

		.metric-value.metric-long {
			font-size: 11px
		}
	}
</style>