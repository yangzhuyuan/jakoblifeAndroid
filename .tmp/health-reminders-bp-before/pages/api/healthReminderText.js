const words = {
	today: ['今日提醒', "Today’s Reminders"], all: ['查看全部', 'View all'], unset: ['暂未设置', 'Not set'],
	health: ['健康提醒', 'Health Reminders'], intro: ['按时测量血压，按时服药，养成良好的健康习惯。', 'Stay on schedule with your measurements and medications.'],
	bp: ['血压测量提醒', 'BP Measurement Reminder'], bpIntro: ['设置血压测量的时间和重复周期', 'Set measurement times and repeat days'],
	medication: ['用药提醒', 'Medication Reminder'], medIntro: ['按时服药，帮助更好地管理血压。', 'Keep track of your medication schedule.'],
	medEntry: ['设置药品、剂量和服药时间', 'Set medications, dosage and times'], plan: ['提醒计划', 'Upcoming Reminders'],
	measure: ['测量血压', 'Measure BP'], take: ['服用药物', 'Take medication'], coming: ['血压提醒设置暂未开放', 'BP reminder settings are coming soon'],
	time: ['服药时间', 'Medication Time'], repeat: ['重复周期', 'Repeat'], dose: ['剂量', 'Dosage'], every: ['每天', 'Every day'],
	analysis: ['用药效果分析', 'Medication Effect Analysis'], analysisIntro: ['查看每日平均血压及变化趋势。', 'Review daily average blood pressure and changes over time.'],
	report: ['用药效果分析报告', 'Medication Effect Analysis Report'], days7: ['近7天', 'Last 7 days'], days30: ['近30天', 'Last 30 days'],
	noData: ['暂无足够数据', 'Not enough data yet'], noDataIntro: ['所选期间至少有两天的血压记录时显示趋势。', 'Trends appear when the selected period has BP records from at least two days.'],
	trend: ['血压变化趋势', 'Blood pressure trend'], trendNote: ['显示所选期间的每日平均血压；变化不代表药物疗效判断。', 'Daily average BP for the selected period. Changes do not establish medication effectiveness.'],
	systolic: ['收缩压', 'Systolic BP'], diastolic: ['舒张压', 'Diastolic BP'], changed: ['首末有数据日变化', 'First-to-last recorded day'],
	done: ['已记录', 'Recorded'], unchecked: ['未勾选', 'Not checked'], save: ['保存', 'Save'], saving: ['保存中', 'Saving'],
	failed: ['保存失败，请重试', 'Could not save. Please retry.'], loadFailed: ['加载失败，点击重试', 'Could not load. Tap to retry.'],
	analysisFailed: ['提醒已保存，分析设置保存失败，请重试', 'Reminders saved. Analysis settings could not be saved. Please retry.'],
	loading: ['加载中', 'Loading'], name: ['药品名称', 'Medication name'], more: ['更多设置', 'More options'],
	add: ['添加药品', 'Add medication'], remove: ['删除此药品', 'Remove medication'],
	addTime: ['添加时间', 'Add time'], morning: ['上午', 'AM'], afternoon: ['下午', 'PM'],
	noPlan: ['暂未设置提醒', 'No reminders set'], tomorrow: ['明天', 'Tomorrow'],
	analysisOff: ['开启分析后查看血压变化', 'Enable analysis to view BP trends'],
	analysisHelp: ['报告使用真实血压记录展示趋势，不自动推断药物疗效，也不建议调整用量。', 'This report shows trends from your actual BP records. It does not infer drug effectiveness or recommend dose changes.'],
	noDose: ['未填写', 'Not entered'], notice: ['提醒与通知', 'Notifications'], checkFailed: ['记录失败，请重试', 'Could not record. Please retry.']
}

export function healthReminderText(vm, key) {
	const locale = String(vm.$i18n && vm.$i18n.locale || uni.getLocale() || 'zh')
	return words[key] ? words[key][locale.toLowerCase().startsWith('en') ? 1 : 0] : key
}

export function reminderDisplayTime(vm, time) {
	const [hours, minutes] = time.split(':').map(Number)
	const period = healthReminderText(vm, hours < 12 ? 'morning' : 'afternoon')
	return `${String(hours % 12 || 12).padStart(2, '0')}:${String(minutes).padStart(2, '0')} ${period}`
}
