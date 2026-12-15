<template>
	<view class="target-card">
		<view class="target-heading"><text class="target-title">{{ $t('个人目标标题') }}</text><switch :checked="!!value" :disabled="disabled" color="#26b80b" @change="toggle($event.detail.value)" /></view>
		<text class="target-note">{{ $t(value?'个人目标填写说明':'个人目标未设置说明') }}</text>
		<template v-if="value">
			<view class="target-fields">
				<view class="target-field"><text>{{ $t('个人目标收缩压') }}</text><view class="target-input"><text>＜</text><input type="number" maxlength="3" :value="value.sbp" :disabled="disabled" :aria-label="$t('个人目标收缩压')" :placeholder="$t('个人目标输入占位')" @input="set('sbp',$event.detail.value)" /><text>mmHg</text></view></view>
				<view class="target-field"><text>{{ $t('个人目标舒张压') }}</text><view class="target-input"><text>＜</text><input type="number" maxlength="3" :value="value.dbp" :disabled="disabled" :aria-label="$t('个人目标舒张压')" :placeholder="$t('个人目标输入占位')" @input="set('dbp',$event.detail.value)" /><text>mmHg</text></view></view>
			</view>
			<checkbox-group @change="set('confirmed',$event.detail.value.includes('confirmed'))"><label class="target-confirm"><checkbox value="confirmed" :checked="value.confirmed===true" :disabled="disabled" /><text>{{ $t('个人目标本人确认') }}</text></label></checkbox-group>
			<text class="target-note">{{ $t('个人目标来源说明') }}</text>
		</template>
		<text v-if="dirty" class="target-pending">{{ $t('个人目标保存提示') }}</text>
	</view>
</template>
<script>
export default {
	props:{value:{type:Object,default:null},disabled:Boolean,dirty:Boolean},
	methods:{
		toggle(enabled){if(!this.disabled)this.$emit('input',enabled?{sbp:'',dbp:'',confirmed:false}:null)},
		set(key,value){if(!this.disabled&&this.value)this.$emit('input',{...this.value,confirmed:false,[key]:value})}
	}
}
</script>
<style scoped>
.target-card{background:#fff;border-radius:18px;padding:18px;margin:16px 0;box-shadow:0 3px 10px rgba(25,62,103,.05);color:#19324e}.target-heading{display:flex;align-items:center;justify-content:space-between;gap:12px}.target-title{font-size:17px;font-weight:bold;flex:1;min-width:0;line-height:1.5}.target-note{display:block;color:#6a7b8c;font-size:12px;line-height:1.7;margin-top:10px;overflow-wrap:anywhere}.target-fields{display:flex;flex-wrap:wrap;gap:12px;margin:14px 0}.target-field{flex:1;min-width:130px;font-size:13px;line-height:1.6}.target-input{display:flex;align-items:center;gap:5px;background:#f3f7fb;border-radius:8px;padding:10px 7px;margin-top:6px;direction:ltr}.target-input input{flex:1;min-width:0;width:0;height:26px;font-size:17px;text-align:center}.target-input text:last-child{font-size:11px;color:#6a7b8c}.target-confirm{display:flex;align-items:flex-start;gap:6px;font-size:13px;line-height:1.7}.target-confirm checkbox{flex-shrink:0}.target-pending{display:block;font-size:12px;line-height:1.6;color:#177bb9;margin-top:10px}
</style>
