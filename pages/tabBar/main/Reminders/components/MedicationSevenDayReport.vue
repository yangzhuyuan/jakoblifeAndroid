<template>
	<view class="seven-report">
		<text class="seven-title">{{ $t('七天综合标题') }}</text>
		<text class="seven-note">{{ $t('七天综合范围') }}</text>
		<text v-if="assessments.length" class="seven-note">{{ assessments[0].date }} — {{ assessments[assessments.length-1].date }}</text>
		<view v-if="sources.length" class="seven-source">
			<text>{{ $t('矩阵数据来源') }}</text>
			<picker v-if="sources.length>1" :range="sourceLabels" :value="sourceIndex" @change="selectSource">
				<view>{{ sourceLabels[sourceIndex] }} ▾</view>
			</picker>
			<text v-else>{{ sourceLabels[0] }}</text>
		</view>
		<view class="seven-verdict" :class="'result-'+summary.conclusion">
			<view class="seven-dot"></view><text>{{ $t('七天综合结论'+summary.conclusion) }}</text>
		</view>
		<view v-if="summary.ready" class="seven-rate">
			<text>{{ $t('七天综合达标率') }}</text>
			<text class="seven-rate-value">{{ (summary.rate*100).toFixed(1) }}%</text>
			<text class="seven-note">{{ $t('七天综合天数',{green:summary.greenDays,valid:summary.validDays}) }}</text>
		</view>
		<text v-else class="seven-note">{{ $t('七天综合不足',{count:summary.validDays}) }}</text>
		<text v-if="!summary.ready&&summary.lowDays" class="seven-risk">{{ $t('七天综合低压提示') }}</text>
		<text class="seven-note seven-formula">{{ $t('七天综合公式') }}</text>
		<text class="seven-rules-title">{{ $t('七天综合规则') }}</text>
		<text class="seven-note">{{ $t('七天综合门槛') }}</text>
		<view class="seven-table">
			<view class="seven-row seven-header"><text class="seven-result">{{ $t('七天综合结果') }}</text><text class="seven-condition">{{ $t('七天综合条件') }}</text></view>
			<view v-for="rule in rules" :key="rule" class="seven-row" :class="{'seven-active':summary.conclusion===rule}">
				<view class="seven-result" :class="'rule-'+rule"><view class="seven-dot"></view><text>{{ $t('七天综合结论'+rule) }}</text></view>
				<text class="seven-condition">{{ $t('七天综合条件'+rule) }}</text>
			</view>
		</view>
	</view>
</template>
<script>
	import { buildMedicationSevenDayReport } from '../api/medicationSevenDayReport.js'
	export default {
		props: { assessments: {type: Array, default: () => []} },
		data() {
			return {selectedSourceId: '', rules: ['GOOD', 'FAIR', 'POOR', 'LOW', 'INSUFFICIENT']}
		},
		computed: {
			sources() {
				const groups = new Map()
				for (const entry of this.assessments.slice().reverse())
					for (const group of entry.assessment && entry.assessment.groups || [])
						if (!groups.has(group.id)) groups.set(group.id, group)
				return [...groups.values()]
			},
			sourceIndex() { return Math.max(0, this.sources.findIndex(group => group.id === this.selectedSourceId)) },
			sourceLabels() {
				return this.sources.map(group => group.kind === 'ALL' ? this.$t('用药评估来源ALL') : this.$t(group.kind === 'UNKNOWN' && group.device ?
					'矩阵来源DEVICE' : '用药评估来源'+group.kind)+' · '+(group.device || this.$t('报告设备未知')))
			},
			summary() {
				const source = this.sources[this.sourceIndex]
				return buildMedicationSevenDayReport(this.assessments, source && source.id)
			}
		},
		methods: {
			selectSource(event) {
				const source = this.sources[Number(event.detail.value)]
				this.selectedSourceId = source ? source.id : ''
			}
		}
	}
</script>
<style scoped>
	.seven-report { margin-top: 16px; padding: 18px 14px; border-radius: 18px; background: #fff; color: #243c5e; box-shadow: 0 5px 20px rgba(33,107,177,.07); overflow-wrap: anywhere; }
	.seven-title { display: block; font-size: 20px; font-weight: 700; }
	.seven-note { display: block; margin-top: 7px; font-size: 12px; line-height: 1.7; color: #6a7c91; }
	.seven-source { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; margin-top: 12px; font-size: 12px; }
	.seven-source picker { max-width: 100%; }
	.seven-verdict { display: flex; align-items: center; gap: 10px; margin-top: 16px; padding: 14px; border-radius: 12px; font-size: 17px; font-weight: 700; }
	.seven-dot { flex-shrink: 0; width: 12px; height: 12px; border-radius: 50%; background: currentColor; }
	.result-GOOD { color: #229947; background: #edf9f0; }
	.result-FAIR { color: #997500; background: #fff9df; }
	.result-POOR { color: #bc650d; background: #fff2e5; }
	.result-LOW { color: #cf3b3b; background: #fff0ef; }
	.result-INSUFFICIENT { color: #87929f; background: #f2f4f7; }
	.seven-rate { margin-top: 16px; text-align: center; font-size: 14px; }
	.seven-rate-value { display: block; margin-top: 6px; font-size: 36px; font-weight: 700; }
	.seven-risk { display: block; margin-top: 8px; font-size: 13px; color: #cf3b3b; line-height: 1.7; }
	.seven-formula { margin-top: 14px; }
	.seven-rules-title { display: block; margin-top: 20px; font-size: 15px; font-weight: 700; }
	.seven-table { margin-top: 10px; }
	.seven-row { display: flex; align-items: center; gap: 10px; padding: 12px 0; border-bottom: 1px solid #edf0f4; font-size: 12px; line-height: 1.7; }
	.seven-header { font-weight: 700; }
	.seven-result { display: flex; align-items: center; gap: 6px; flex: 0 0 45%; min-width: 0; }
	.seven-result text { color: #243c5e; }
	.seven-condition { flex: 1; min-width: 0; }
	.seven-active { background: #f5f8fc; }
	.rule-GOOD { color: #24a94d; }
	.rule-FAIR { color: #e2b915; }
	.rule-POOR { color: #ed932b; }
	.rule-LOW { color: #df4545; }
	.rule-INSUFFICIENT { color: #b5bdc7; }
</style>
