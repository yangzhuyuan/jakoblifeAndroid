const taskQueryBase = String(this.$url_APP_IP || '').replace(/\/+$/, '')
const taskQueryToken = uni.getStorageSync('token')
const taskQueryUser = uni.getStorageSync('userid')
const taskQueryRunKey = 'qa-task-query-1795680125384'
if (taskQueryBase === 'https://jakoblife-qa.jakob-techs.com' && taskQueryToken && !uni.getStorageSync(taskQueryRunKey)) {
	uni.setStorageSync(taskQueryRunKey, true)
	const taskQueryHeaders = { Authorization: 'Bearer ' + taskQueryToken, 'content-type': 'application/json;charset=UTF-8' }
	const taskQueryUrl = taskQueryBase + '/prod-api/app/v1/bp-medication/measurement-tasks?startDate=2026-11-27&endDate=2026-11-27'
	const beijingNow = () => new Date(Date.now() + 28800000).toISOString().slice(0, -1) + '+08:00'
	const redact = (value, key = '') => {
		if (/token|authorization|password|secret|cookie/i.test(key) || /^(userId|user_id|uid|accountId|account_id|patientId|memberId|ownerId|deviceSn|deviceId|phone|mobile|email|name|realName|nickName|avatar|address|idCard)$/i.test(key)) return '[REDACTED]'
		if (Array.isArray(value)) return value.map(item => redact(item))
		if (value && typeof value === 'object') return Object.keys(value).reduce((result, field) => { result[field] = redact(value[field], field); return result }, {})
		if (typeof value === 'string') return value.split(String(taskQueryToken)).join('[REDACTED]').replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
		return value
	}
	const emitResult = (attempt, value) => {
		const json = JSON.stringify(value)
		const count = Math.ceil(json.length / 700)
		for (let index = 0; index < count; index++) console.log('[qa-task-query-1795680125384] result ' + attempt + ' ' + (index + 1) + '/' + count + ' ' + json.slice(index * 700, (index + 1) * 700))
	}
	this._measurementTasksRetestPromise = (async () => {
		console.log('[qa-task-query-1795680125384] started ' + JSON.stringify({ url: taskQueryUrl, at: beijingNow() }))
		for (let attempt = 1; attempt <= 2; attempt++) {
			if (String(this.$url_APP_IP || '').replace(/\/+$/, '') !== taskQueryBase || uni.getStorageSync('token') !== taskQueryToken || uni.getStorageSync('userid') !== taskQueryUser) {
				console.log('[qa-task-query-1795680125384] stopped: account or gateway changed')
				return
			}
			const requestedAt = beijingNow()
			try {
				const response = await this.$get(taskQueryUrl, {}, taskQueryHeaders)
				emitResult(attempt, { requestedAt, receivedAt: beijingNow(), response: redact(response) })
			} catch (error) {
				emitResult(attempt, { requestedAt, receivedAt: beijingNow(), rejected: true, response: redact({ code: error && error.code, msg: error && (error.msg || error.errMsg || error.message) }) })
			}
		}
		console.log('[qa-task-query-1795680125384] completed')
	})()
}
