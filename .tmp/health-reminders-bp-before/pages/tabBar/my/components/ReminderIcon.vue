<template>
	<view class="reminder-symbol" :class="kind">
		<view v-if="kind === 'medication'" class="pill"><view class="pill-half" /></view>
		<view v-else-if="kind === 'clock'" class="clock-face"><view /></view>
		<view v-else-if="kind === 'analysis'" class="chart-bars"><view /><view /><view /></view>
		<uni-icons v-else-if="kind === 'calendar'" type="calendar" :size="size" color="#008DFF" />
		<view v-else class="heart"><text>♥</text><text class="pulse">⌁</text></view>
	</view>
</template>
<script>
export default { props: { kind: { type: String, default: 'calendar' }, size: { type: Number, default: 34 } } }
</script>
<style scoped>
.clock-face{width:21px;height:21px;border:2px solid #0097ff;border-radius:50%;position:relative;box-sizing:border-box}.clock-face>view{position:absolute;width:6px;height:7px;left:8px;top:3px;border-left:2px solid #0097ff;border-bottom:2px solid #0097ff}.chart-bars{display:flex;align-items:flex-end;gap:3px;height:23px}.chart-bars>view{width:5px;background:#0097ff;height:10px}.chart-bars>view:nth-child(2){height:16px}.chart-bars>view:nth-child(3){height:23px}
.reminder-symbol{width:48px;height:48px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex-shrink:0}.calendar{background:transparent}.medication{background:linear-gradient(135deg,#ffe4a3,#fff7e6)}.bp{background:linear-gradient(135deg,#06c8ef,#008bff)}.pill{height:30px;width:14px;border:2px solid #e7a01b;border-radius:15px;transform:rotate(43deg);overflow:hidden;background:#fff;box-shadow:1px 2px 1px #ffe8b3}.pill-half{height:50%;background:linear-gradient(90deg,#ffd578,#ffa517);border-bottom:1px solid #d59823}.heart{position:relative;color:white;font-size:34px;line-height:1}.pulse{position:absolute;left:6px;top:10px;font-size:26px;color:#04b9ef;line-height:1;font-weight:700}
</style>
