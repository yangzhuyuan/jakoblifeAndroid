const words = {
	today: ['今日提醒', "Today’s Reminders"],
	all: ['查看全部', 'View all'],
	unset: ['暂未设置', 'Not set'],
	health: ['健康提醒', 'Health Reminders'],
	intro: ['按时测量血压，按时服药，养成良好的健康习惯。', 'Stay on schedule with your measurements and medications.'],
	bp: ['血压测量提醒', 'BP Measurement Reminder'],
	bpIntro: ['设置血压测量的时间和重复周期', 'Set measurement times and repeat days'],
	medication: ['用药提醒', 'Medication Reminder'],
	medIntro: ['按时服药，帮助更好地管理血压。', 'Keep track of your medication schedule.'],
	medEntry: ['设置药品、剂量和服药时间', 'Set medications, dosage and times'],
	plan: ['提醒计划', 'Upcoming Reminders'],
	measure: ['测量血压', 'Measure BP'],
	take: ['服用药物', 'Take medication'],
	coming: ['血压提醒设置暂未开放', 'BP reminder settings are coming soon'],
	time: ['服药时间', 'Medication Time'],
	repeat: ['重复周期', 'Repeat'],
	dose: ['剂量', 'Dosage'],
	every: ['每天', 'Every day'],
	analysis: ['用药效果分析', 'Medication Effect Analysis'],
	analysisIntro: ['查看每日平均血压及变化趋势。', 'Review daily average blood pressure and changes over time.'],
	report: ['用药效果分析报告', 'Medication Effect Analysis Report'],
	days7: ['近7天', 'Last 7 days'],
	days30: ['近30天', 'Last 30 days'],
	noData: ['暂无足够数据', 'Not enough data yet'],
	noDataIntro: ['所选期间至少有两天的血压记录时显示趋势。',
		'Trends appear when the selected period has BP records from at least two days.'
	],
	trend: ['血压变化趋势', 'Blood pressure trend'],
	trendNote: ['显示所选期间的每日平均血压；变化不代表药物疗效判断。',
		'Daily average BP for the selected period. Changes do not establish medication effectiveness.'
	],
	systolic: ['收缩压', 'Systolic BP'],
	diastolic: ['舒张压', 'Diastolic BP'],
	changed: ['首末有数据日变化', 'First-to-last recorded day'],
	done: ['已记录', 'Recorded'],
	unchecked: ['未勾选', 'Not checked'],
	save: ['保存', 'Save'],
	saving: ['保存中', 'Saving'],
	failed: ['保存失败，请重试', 'Could not save. Please retry.'],
	loadFailed: ['加载失败，点击重试', 'Could not load. Tap to retry.'],
	analysisFailed: ['提醒已保存，分析设置保存失败，请重试', 'Reminders saved. Analysis settings could not be saved. Please retry.'],
	loading: ['加载中', 'Loading'],
	name: ['药品名称', 'Medication name'],
	more: ['更多设置', 'More options'],
	add: ['添加药品', 'Add medication'],
	remove: ['删除此药品', 'Remove medication'],
	addTime: ['添加时间', 'Add time'],
	morning: ['上午', 'AM'],
	afternoon: ['下午', 'PM'],
	noPlan: ['暂未设置提醒', 'No reminders set'],
	tomorrow: ['明天', 'Tomorrow'],
	analysisOff: ['开启分析后查看血压变化', 'Enable analysis to view BP trends'],
	analysisHelp: ['报告使用真实血压记录展示趋势，不自动推断药物疗效，也不建议调整用量。',
		'This report shows trends from your actual BP records. It does not infer drug effectiveness or recommend dose changes.'
	],
	noDose: ['未填写', 'Not entered'],
	notice: ['提醒与通知', 'Notifications'],
	checkFailed: ['记录失败，请重试', 'Could not record. Please retry.']
}

Object.assign(words, {
	bpTitle: ['血压测量提醒', 'Blood Pressure Reminder'],
	bpEnable: ['启用测血压提醒', 'Enable BP Reminder'],
	bpHelp: ['设置定时提醒，养成规律测血压的习惯，更好地管理您的血压。',
		'Set measurement reminders to build a regular BP checking routine and manage your blood pressure better.'
	],
	bpTimes: ['提醒时间', 'Reminder Times'],
	multiple: ['可设置多次', 'Multiple Allowed'],
	addReminder: ['添加提醒', 'Add Reminder'],
	recommended: ['推荐测量时间', 'Recommended Times'],
	recMorning: ['早晨起床后（用药前）', 'After waking up (before taking medication)'],
	recLunch: ['午餐后约 1–2 小时', 'About 1–2 hours after lunch'],
	recEvening: ['晚餐后或睡前', 'After dinner or before bedtime'],
	bpInvalid: ['请检查时间和重复日期，避免时间重复，并至少开启一项提醒',
		'Check times and repeat days, avoid duplicate times, and enable at least one reminder'
	],
	nativeUpdate: ['当前安装包需要更新提醒模块才能使用此功能', 'Update this app to use the new reminder functions'],
	reminderPermission: ['请开启通知和准时提醒权限', 'Enable notifications and exact alarm permission'],
	settings: ['去设置', 'Open settings'],
	history: ['提醒记录', 'Reminder history'],
	emptyHistory: ['暂无提醒记录', 'No reminder history yet'],
	measured: ['已测量', 'Measured'],
	taken: ['已服药', 'Taken'],
	reminded: ['已提醒', 'Reminder sent'],
	completed: ['已完成', 'Completed'],
	snoozed: ['稍后提醒（10分钟）', 'Remind in 10 minutes'],
	undone: ['取消完成标记', 'Completion cleared'],
	cancelledToday: ['今日已测量，剩余提醒已取消', 'Measured today; remaining BP reminders cancelled'],
	todayMeasured: ['今日已测量', 'Measured today'],
	actionFailed: ['操作未同步，请联网后重试；已执行的通知操作会保留',
		'Could not sync. Retry when online; notification actions are retained.'
	],
	reminderActions: ['提醒操作', 'Reminder actions'],
	close: ['完成', 'Done'],
	bpDayComplete: ['当天已有血压测量记录', 'Blood pressure has already been recorded today'],
	removeTime: ['删除此时间', 'Remove time'],
	iosUntil: ['iOS 系统已安排至', 'Scheduled on iOS through'],
	iosRefill: ['打开 App 或操作提醒通知时自动续排。', 'Open the app or act on a notification to extend the schedule.'],
	bpDecreased: ['平均血压下降', 'Average BP decreased'],
	bpIncreased: ['平均血压上升', 'Average BP increased'],
	down: ['下降', 'decreased by'],
	up: ['上升', 'increased by'],
	unchanged: ['无变化', 'unchanged']
})

export function healthReminderText(vm, key) {
	const locale = String(vm.$i18n && vm.$i18n.locale || uni.getLocale() || 'zh')
	return words[key] ? words[key][locale.toLowerCase().startsWith('en') ? 1 : 0] : key
}

export function reminderDisplayTime(vm, time) {
	const [hours, minutes] = time.split(':').map(Number)
	const period = healthReminderText(vm, hours < 12 ? 'morning' : 'afternoon')
	return `${String(hours % 12 || 12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}`
}