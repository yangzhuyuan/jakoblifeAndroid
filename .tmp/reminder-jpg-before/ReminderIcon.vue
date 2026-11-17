<template>
	<view class="reminder-symbol" :class="kind">
		<image class="reminder-vector" :src="icon" mode="aspectFit" />
	</view>
</template>
<script>
	const icons = {
		'analysis': require('../assets/analysis.svg'),
		'bp-hero': require('../assets/bp-hero.svg'),
		'bp-plan': require('../assets/bp-plan.svg'),
		'bp': require('../assets/bp.svg'),
		'bulb': require('../assets/bulb.svg'),
		'calendar': require('../assets/calendar.svg'),
		'clock': require('../assets/clock.svg'),
		'dose': require('../assets/dose.svg'),
		'health': require('../assets/health.svg'),
		'medication': require('../assets/medication.svg'),
		'pill': require('../assets/pill.svg'),
		'repeat': require('../assets/repeat.svg')
	}
	export default {
		computed: { icon() { const image = icons[this.kind] || icons.calendar; return image.default || image } },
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
