<template>
	<view class="reminder-symbol" :class="kind">
		<image class="reminder-vector" :src="'/static/reminders/' + kind + '.svg'" mode="aspectFit" />
	</view>
</template>
<script>
	export default {
		props: {
			kind: {
				type: String,
				default: 'calendar'
			},
			size: {
				type: Number,
				default: 34
			}
		}
	}
</script>
<style scoped>
	.reminder-symbol {
		width: 48px;
		height: 48px;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0
	}

	.reminder-vector {
		display: block;
		width: 100%;
		height: 100%
	}
</style>