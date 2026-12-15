<template>
	<view v-if="active && opened && record" class="measurement-zone">
		<view class="zone-mask" @tap.stop @touchmove.stop.prevent>
			<view class="zone-dialog">
				<scroll-view scroll-y class="zone-content" @touchmove.stop>
					<view class="zone-title">{{ $t('确认历史测量时区') }}</view>
					<view class="zone-note">{{ $t('测量时区确认说明') }}</view>
					<view class="zone-options">
						<view v-for="choice in displayChoices" :key="choice.zone" class="zone-option"
							:class="{selected: selected === choice.zone}" @tap="select(choice.zone)">
							<view>{{ $t(choice.kind === 'current' ? '测量时区当前' : '测量时区上次') }}</view>
							<view class="zone-id">{{ choice.label }}</view>
						</view>
					</view>
					<view v-if="choices.length > 1" class="zone-tools">
						<button size="mini" @tap="checkAll(checkedIds.length !== records.length)">{{ $t(checkedIds.length === records.length ? '历史时区清空勾选' : '历史时区全选') }}</button>
						<button v-if="records.length > 1" size="mini" @tap="startRange">{{ $t('历史时区选一段') }}</button>
					</view>
					<view v-if="rangeOpen && choices.length > 1 && records.length > 1" class="zone-range">
						{{ $t(rangeAnchor ? '历史时区点击最后一条' : '历史时区点击第一条') }}
					</view>
					<view v-for="(row,index) in visibleRecords" :key="recordKey(row)" class="zone-record" :class="{'range-anchor': rangeOpen && rangeAnchor === recordKey(row)}" @tap="toggleRecord(row)">
						<checkbox v-if="choices.length > 1" :checked="checkedIds.includes(recordKey(row))" color="#1377f4" />
						<view class="zone-record-copy">
							<view class="zone-record-time">{{ row.displayTime || row.rawTime }}</view>
							<view class="zone-reading">{{ readingText(row) }}</view>
							<view v-if="selected && row.timezoneTimes && !row.timezoneTimes[assignedZone(row)]" class="zone-error">{{ $t('测量时区仍无法确定') }}</view>
						</view>
					</view>
					<button v-if="visibleRecords.length < records.length" size="mini" @tap="displayLimit+=50">{{ $t('历史时区显示更多') }}</button>
					<view v-if="selected" class="zone-assignment">{{ $t('历史时区分配摘要', {selected:checkedIds.length, selectedZone:selected, remaining:records.length-checkedIds.length, currentZone:currentZone}) }}</view>
				</scroll-view>
				<view class="zone-cancel-note">{{ $t('历史时区取消说明') }}</view>
				<view class="zone-actions">
					<button class="zone-cancel" @tap="cancelToCurrent">{{ $t('取消') }}</button>
					<button class="zone-submit" :disabled="!canSubmit" @tap="submit">
						{{ $t('测量时区确认上报') }}
					</button>
				</view>
			</view>
		</view>
	</view>
</template>

<script>
import { measurementClock } from '../../api/unitls/measurementTime.js'
import { getDeviceTimeZone } from '../../api/unitls/timezone.js'

export default {
	props: { active: Boolean, baseUrl: String },
	data() { return { opened: false, record: null, records: [], choices: [], selected: '', checkedIds: [], rangeAnchor:'', rangeOpen:false, displayLimit:50 } },
	computed: {
		displayChoices() {
			return this.choices.map(choice=>{
				const offset=measurementClock(choice.zone).offset(Date.now()), minutes=Math.abs(offset)
				const gmt=Number.isFinite(offset)?' GMT'+(offset>=0?'+':'-')+Math.floor(minutes/60)+(minutes%60?':'+String(minutes%60).padStart(2,'0'):''):''
				return {...choice,label:choice.zone+gmt}
			})
		},
		currentZone() { const current=this.choices.find(choice=>choice.kind==='current'); return current ? current.zone : '' },
		visibleRecords() { return this.records.slice(0,this.displayLimit) },
		canSubmit() { return !!this.selected && this.records.length>0 && this.records.every(row=>!row.timezoneTimes||row.timezoneTimes[this.assignedZone(row)]) }
	},
	watch: {
		active(value) { if (value) this.showNext() },
		baseUrl() { this.cancelAll() }
	},
	mounted() {
		uni.$on('HEALTH_REMINDER_TIMEZONE_CHANGED', this.zoneChanged)
	},
	beforeDestroy() {
		this._disposed = true
		this.cancelAll()
		uni.$off('HEALTH_REMINDER_TIMEZONE_CHANGED', this.zoneChanged)
	},
	methods: {
		recordKey(row) { return row.selectionId || JSON.stringify([row.deviceSn,row.mac,row.rawTime,row.slaveData]) },
		assignedZone(row) { return this.checkedIds.includes(this.recordKey(row)) ? this.selected : this.currentZone },
		toggleRecord(row) {
			if(this.choices.length<2)return
			const id=this.recordKey(row)
			if (this.rangeOpen) {
				if (!this.rangeAnchor) { this.rangeAnchor=id; return }
				const start=this.records.findIndex(item=>this.recordKey(item)===this.rangeAnchor)
				const end=this.records.findIndex(item=>this.recordKey(item)===id)
				if (start>=0 && end>=0) this.checkedIds=[...new Set(this.checkedIds.concat(this.records.slice(Math.min(start,end),Math.max(start,end)+1).map(this.recordKey)))]
				this.rangeOpen=false
				this.rangeAnchor=''
				return
			}
			this.checkedIds=this.checkedIds.includes(id)?this.checkedIds.filter(key=>key!==id):this.checkedIds.concat(id)
		},
		checkAll(value) { this.checkedIds=value?this.records.map(this.recordKey):[];this.rangeOpen=false;this.rangeAnchor='' },
		startRange() { this.rangeOpen=!this.rangeOpen;this.rangeAnchor='' },
		readingText(row) {
			const data=row.slaveData||{}, values=[]
			if(data.highPressure!=null)values.push(this.$t('血压')+' '+data.highPressure+'/'+data.lowPressure+' mmHg')
			if(data.heartrate!=null)values.push(this.$t('心率')+': '+data.heartrate)
			if(data.oxygen!=null)values.push(this.$t('血氧')+': '+data.oxygen+'%')
			for(const key of Object.keys(data))if(!['highPressure','lowPressure','heartrate','oxygen'].includes(key))values.push(this.$t(key)+': '+data[key])
			return values.join(' · ')
		},
		// Only an actual, deduplicated history upload can request this dialog.
		request(record, choices) {
			if (this._disposed || !record || !Array.isArray(choices) || !choices.length) return Promise.resolve(null)
			const records=Array.isArray(record)?record:[record]
			if(!records.length)return Promise.resolve(null)
			const user = uni.getStorageSync('userid'), token = uni.getStorageSync('token')
			const key = JSON.stringify([user, token, this.baseUrl, records[0].deviceSn || records[0].mac, choices.map(choice => choice.zone)])
			return new Promise(resolve => {
				if (!this._waiting) this._waiting = []
				let group=this._current&&this._current.key===key?this._current:this._waiting.find(item=>item.key===key)
				if(!group){group={choices,user,token,key,base:this.baseUrl,items:[],records:new Map()};this._waiting.push(group)}
				group.items.push({records,single:!Array.isArray(record),resolve})
				records.forEach(row=>group.records.set(this.recordKey(row),row))
				this.showNext()
			})
		},
		showNext() {
			if (!this.active || this._disposed) return
			if (this._current && !this.contextCurrent()) this.cancelAll()
			const fresh=!this._current
			if (fresh) this._current = (this._waiting || []).shift()
			if (!this._current) return
			if (!this.contextCurrent()) { this.cancelAll(); return }
			this.records = [...this._current.records.values()].sort((a,b)=>String(a.displayTime||a.rawTime).localeCompare(String(b.displayTime||b.rawTime)))
			this.record = this.records[0]
			this.choices = this._current.choices
			if(fresh){this.selected=this.currentZone;this.checkedIds=[];this.rangeAnchor='';this.rangeOpen=false;this.displayLimit=50}
			this.opened = true
		},
		contextCurrent() {
			const context = this._current
			return context && context.user === uni.getStorageSync('userid') && context.token === uni.getStorageSync('token') && context.base === this.baseUrl
		},
		zoneChanged() { this.cancelAll() },
		select(zone) { if (this.choices.some(choice => choice.zone === zone)) this.selected = zone },
		cancelAll() {
			const waiting = [this._current, ...(this._waiting || [])].filter(Boolean)
			this._current = null
			this._waiting = []
			this.opened = false
			this.record = null
			this.records = []
			this.checkedIds = []
			this.selected = ''
			waiting.forEach(group => group.items.forEach(item=>item.resolve(null)))
		},
		submit() {
			if (!this.active || !this._current || !this.canSubmit) return
			if (!this.contextCurrent()) { this.cancelAll(); return }
			const assignments={}
			this.records.forEach(row=>{assignments[this.recordKey(row)]=this.assignedZone(row)})
			this.finish(assignments)
		},
		cancelToCurrent() {
			if (!this.active || !this._current) return
			if (!this.contextCurrent()) { this.cancelAll(); return }
			const currentZone=getDeviceTimeZone(), current=this.choices.find(choice=>choice.kind==='current')
			// A system change while the dialog is open invalidates the captured batch.
			if (!current || current.zone!==currentZone) { this.zoneChanged(); return }
			const assignments={}
			this.records.forEach(row=>{assignments[this.recordKey(row)]=currentZone})
			// Resolve the existing uploader only; do not start a second request loop.
			this.finish(assignments)
		},
		finish(assignments) {
			const current = this._current
			this._current = null
			this.opened = false
			this.record = null
			this.records = []
			this.checkedIds = []
			this.selected = ''
			current.items.forEach(item=>{
				const selected={}
				item.records.forEach(row=>{selected[this.recordKey(row)]=assignments[this.recordKey(row)]})
				item.resolve(item.single?selected[this.recordKey(item.records[0])]:selected)
			})
			this.showNext()
		}
	}
}
</script>

<style scoped>
.zone-mask{position:fixed;inset:0;z-index:10020;background:rgba(0,0,0,.16);display:flex;align-items:center;justify-content:center;padding:32rpx;box-sizing:border-box}
.zone-dialog{width:100%;max-width:680rpx;padding:36rpx 28rpx 16rpx;border-radius:40rpx;background:#fff;box-shadow:0 16rpx 48rpx rgba(0,0,0,.08);box-sizing:border-box}
.zone-content{height:62vh}
.zone-title{text-align:center;font-size:22px;line-height:1.5;font-weight:600;color:#101010;margin:6rpx 0 22rpx}
.zone-note{color:#6a6a6a;font-size:14px;line-height:1.7;text-align:center;padding:0 16rpx;overflow-wrap:anywhere}
.zone-options{margin:30rpx 10rpx 8rpx}
.zone-option{border:2rpx solid #e2e2e2;border-radius:16rpx;padding:18rpx 14rpx;margin-top:18rpx;font-size:18px;line-height:1.5;text-align:center;color:#171717;background:#f2f2f2;box-sizing:border-box}
.zone-option.selected{border-color:#1377f4;background:#1377f4;color:#fff}
.zone-id{direction:ltr;unicode-bidi:isolate;overflow-wrap:anywhere;margin-top:2rpx;font-size:14px;color:#5d5d5d;line-height:1.4}.selected .zone-id{color:#fff}
.zone-tools{display:flex;align-items:center;justify-content:space-between;margin-top:18rpx;padding:0 6rpx}
.zone-tools button{background:transparent;color:#287ebd;font-size:15px;margin:0;padding:12rpx 8rpx;line-height:1.5}
.zone-tools button::after,.zone-actions button::after{border:0}
.zone-range{padding:12rpx 8rpx 20rpx;font-size:13px;line-height:1.6;color:#287ebd}
.zone-record.range-anchor{background:#edf6ff;box-shadow:inset 4rpx 0 #1377f4}
.zone-record{display:flex;align-items:center;gap:20rpx;border-top:1rpx solid #dedede;padding:24rpx 10rpx;box-sizing:border-box}
.zone-record checkbox{flex-shrink:0;transform:scale(.9);transform-origin:center}
.zone-record-copy{flex:1;min-width:0}
.zone-record-time{direction:ltr;unicode-bidi:isolate;color:#151515;font-size:16px;line-height:1.5;overflow-wrap:anywhere}
.zone-reading{color:#808080;font-size:14px;line-height:1.5;margin-top:2rpx;overflow-wrap:anywhere}
.zone-error{color:#b04432;margin-top:8rpx;font-size:13px;line-height:1.5;overflow-wrap:anywhere}
.zone-assignment{font-size:12px;color:#658097;line-height:1.5;padding:12rpx 10rpx;overflow-wrap:anywhere}
.zone-cancel-note{font-size:12px;line-height:1.5;color:#777;margin:18rpx 10rpx 12rpx;overflow-wrap:anywhere}
.zone-actions{display:flex;gap:16rpx;margin:0 10rpx}
.zone-actions button{min-width:0;margin:0;padding:20rpx 12rpx;font-size:16px;line-height:1.5;white-space:normal;border-radius:14rpx}
.zone-submit{flex:2;background:#1377f4;color:#fff}.zone-submit[disabled]{background:#d3ddea;color:#fff}
.zone-cancel{flex:1;background:#f1f1f1;color:#444}
</style>
