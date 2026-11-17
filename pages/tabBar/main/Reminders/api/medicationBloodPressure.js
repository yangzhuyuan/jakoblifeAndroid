import { normalizeBloodPressureSettings, isMedicationBloodPressureReminder } from './bloodPressureReminder.js'

const DAY_MINUTES = 1440
const WEEK_MINUTES = 7 * DAY_MINUTES
const wrapWeek = value => (value + WEEK_MINUTES) % WEEK_MINUTES
const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

function medicationSlots(reminders) {
	const slots = new Set()
	for (const item of reminders.filter(row => row.enabled)) {
		for (const day of item.weekdays) for (const time of item.times) slots.add((day - 1) * DAY_MINUTES + minutes(time))
	}
	return [...slots]
}

// Use weekly slots so midnight offsets also move the repeat weekday, including Sunday/Monday.
export function medicationBPNeedsAdjustment(reminders, settings, offsetMinutes = -30) {
	const bp = new Set()
	for (const item of settings.reminders.filter(row => settings.enabled && row.enabled)) {
		for (const day of item.weekdays) for (const time of item.times) bp.add((day - 1) * DAY_MINUTES + minutes(time))
	}
	return medicationSlots(reminders).some(slot => !bp.has(wrapWeek(slot + offsetMinutes)))
}

export function createMedicationBPSettings(reminders, settings) {
	const groups = new Map()
	for (const item of reminders.filter(row => row.enabled)) for (const slot of medicationSlots([item])) for (const offset of [-30, 120]) {
		const shifted = wrapWeek(slot + offset), day = Math.floor(shifted / DAY_MINUTES) + 1
		const minute = shifted % DAY_MINUTES
		const time = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
		if (!groups.has(time)) groups.set(time, new Map())
		const owners = groups.get(time)
		if (!owners.has(item.id)) owners.set(item.id, new Set())
		owners.get(item.id).add(day)
	}
	// Keep manually configured rows and their ownership. A disabled master must not re-arm them.
	const automatic = settings.reminders.filter(isMedicationBloodPressureReminder)
	const rows = settings.reminders.filter(item => !isMedicationBloodPressureReminder(item)).map(item => ({
		...item, enabled: settings.enabled && item.enabled, times: item.times.slice(), weekdays: item.weekdays.slice()
	}))
	for (const [time, owners] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
		// An active manual reminder already covers these weekdays; never convert it into an automatic one.
		const covered = new Set(rows.filter(item => item.enabled && item.times[0] === time).flatMap(item => item.weekdays))
		const medicationLinks = [...owners].map(([id, days]) => ({ id, weekdays: [...days].filter(day => !covered.has(day)).sort((a, b) => a - b) }))
			.filter(link => link.weekdays.length)
		const weekdays = [...new Set(medicationLinks.flatMap(link => link.weekdays))].sort((a, b) => a - b)
		if (!weekdays.length) continue
		const existing = automatic.find(item => item.times[0] === time)
		let id = existing ? existing.id : 'bp-med-' + time.replace(':', '')
		while (rows.some(item => item.id === id)) id += '-1'
		rows.push({ id, enabled: true, times: [time], weekdays, sound: existing ? existing.sound : 'system', source: 'medication', medicationLinks })
	}
	// Keep the existing capacity and validation rules; never silently truncate a generated plan.
	return normalizeBloodPressureSettings({ enabled: rows.some(item => item.enabled), reminders: rows, medicationConfigured: true })
}

// Remove obsolete automatic rows, including rows already disabled by a previous save.
export function removeInactiveMedicationBP(reminders, settings) {
	const activeIds = new Set(reminders.filter(item => item.enabled).map(item => item.id))
	let changed = false
	const rows = settings.reminders.map(item => {
		if (!isMedicationBloodPressureReminder(item)) return item
		// Older generated IDs had no owner metadata: only remove them when all medication is off.
		if (!item.medicationLinks) {
			if (activeIds.size) return item
			changed = true
			return null
		}
		const medicationLinks = item.medicationLinks.filter(link => activeIds.has(link.id))
		const days = new Set(medicationLinks.flatMap(link => link.weekdays))
		const weekdays = item.weekdays.filter(day => days.has(day))
		if (weekdays.length === item.weekdays.length && medicationLinks.length === item.medicationLinks.length) return item
		changed = true
		return weekdays.length ? { ...item, weekdays, medicationLinks } : null
	}).filter(Boolean)
	return changed ? normalizeBloodPressureSettings({ ...settings, enabled: settings.enabled && rows.some(item => item.enabled), reminders: rows, medicationConfigured: true }) : null
}
