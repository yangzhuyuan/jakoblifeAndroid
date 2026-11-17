// 与扫描共用通用数据接口，仅使用独立的数据类型，不读写扫描记录或旧闹钟缓存。
export const MEDICATION_REMINDER_DATA_TYPE = 'MedicationReminder'
export const MAX_MEDICATION_REMINDERS = 1
export const MAX_MEDICATION_TIMES = 1

function invalid(field) {
	const error = new Error('Invalid medication reminder: ' + field)
	error.field = field
	throw error
}

export function normalizeMedicationReminders(reminders) {
	// 保留旧版数据的解析能力；当前设置只读取第一条及其最早时间，保存时严格限制为一条。
	if (!Array.isArray(reminders) || reminders.length > 20) invalid('reminders')
	const ids = new Set()
	return reminders.map(item => {
		if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 80 || ids.has(item.id)) invalid('id')
		ids.add(item.id)
		if (typeof item.name !== 'string' || !item.name.trim() || item.name.trim().length > 60) invalid('name')
		if (typeof item.dose !== 'string' || item.dose.length > 80) invalid('dose')
		if (typeof item.note !== 'string' || item.note.length > 200) invalid('note')
		if (typeof item.enabled !== 'boolean') invalid('enabled')
		const sound = item.sound === undefined ? 'system' : item.sound
		if (!['system', 'alarm', 'silent'].includes(sound)) invalid('sound')
		if (!Array.isArray(item.times) || !item.times.length || item.times.length > 8 ||
			item.times.some(time => typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) ||
			new Set(item.times).size !== item.times.length) invalid('times')
		if (!Array.isArray(item.weekdays) || !item.weekdays.length || item.weekdays.length > 7 ||
			item.weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7) ||
			new Set(item.weekdays).size !== item.weekdays.length) invalid('weekdays')
		return {
			id: item.id, name: item.name.trim(), dose: item.dose.trim(), note: item.note.trim(),
			enabled: item.enabled, sound, times: item.times.slice().sort(), weekdays: item.weekdays.slice().sort((a, b) => a - b)
		}
	})
}

export function singleMedicationReminder(reminders) {
	return normalizeMedicationReminders(reminders).slice(0, MAX_MEDICATION_REMINDERS)
		.map(item => ({ ...item, times: item.times.slice(0, MAX_MEDICATION_TIMES) }))
}

export function createMedicationReminderStore({ baseUrl, get, post, storage }) {
	const token = storage.getStorageSync('token')
	const userId = storage.getStorageSync('userid')
	const headers = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
	const isCurrent = () => !!token && !!userId && token === storage.getStorageSync('token') &&
		userId === storage.getStorageSync('userid')
	function assertAccount() {
		if (!isCurrent()) throw new Error('Medication reminder account changed')
	}
	return {
		isCurrent,
		async load() {
			assertAccount()
			const response = await get(baseUrl + '/prod-api/device/data/list', {
				dataType: MEDICATION_REMINDER_DATA_TYPE
			}, headers)
			assertAccount()
			if (!response || response.code !== 200 || !Array.isArray(response.rows)) {
				throw new Error('Unable to load medication reminders')
			}
			if (!response.rows.length) return []
			const row = response.rows[0]
			if (!row || (row.dataType && row.dataType !== MEDICATION_REMINDER_DATA_TYPE)) invalid('dataType')
			const data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data
			if (!data || data.version !== 1) invalid('version')
			return singleMedicationReminder(data.reminders)
		},
		async save(reminders) {
			assertAccount()
			const normalized = normalizeMedicationReminders(reminders)
			if (normalized.length > MAX_MEDICATION_REMINDERS) invalid('reminders')
			if (normalized.some(item => item.times.length > MAX_MEDICATION_TIMES)) invalid('times')
			const response = await post(baseUrl + '/prod-api/device/data/editData', {
				dataType: MEDICATION_REMINDER_DATA_TYPE,
				// data 仍为字符串；保留 JSON 引号，避免药名、备注中的逗号等字符丢失。
				data: JSON.stringify({ version: 1, reminders: normalized })
			}, headers)
			assertAccount()
			if (!response || response.code !== 200) throw new Error('Unable to save medication reminders')
			return normalized
		}
	}
}
