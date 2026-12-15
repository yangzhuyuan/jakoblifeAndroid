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

// Weekly directional windows also cover midnight and the Sunday/Monday boundary.
function matchingBPSlot(slots, medicationSlot, offsetMinutes) {
	const target = wrapWeek(medicationSlot + offsetMinutes)
	if (slots.includes(target)) return target
	return slots.find(slot => {
		const distance = wrapWeek(offsetMinutes < 0 ? medicationSlot - slot : slot - medicationSlot)
		return distance > 0 && distance <= Math.abs(offsetMinutes)
	})
}

function reusableInactiveBP(rows, target) {
	const day = Math.floor(target / DAY_MINUTES) + 1
	return rows.find(item => !item.enabled && minutes(item.times[0]) === target % DAY_MINUTES && item.weekdays.includes(day) &&
		!rows.some(other => other.enabled && other.times[0] === item.times[0] && other.weekdays.some(value => item.weekdays.includes(value))))
}

export function medicationBPNeedsAdjustment(reminders, settings, offsetMinutes = -30) {
	const automatic = settings.reminders.filter(isMedicationBloodPressureReminder)
	const bp = settings.enabled ? medicationSlots(automatic) : []
	const manual = settings.reminders.filter(item => !isMedicationBloodPressureReminder(item))
	const manualSlots = medicationSlots(manual)
	// A moved medication may already be covered by another one; still remove its old automatic slots/links.
	const stale = automatic.filter(item => item.enabled).some(item =>
		(item.medicationLinks || [{ weekdays: item.weekdays }]).some(link => {
			const slots = medicationSlots(reminders.filter(row => !link.id || row.id === link.id))
			const targets = new Set(slots.flatMap(slot => [-30, 120].map(offset => wrapWeek(slot + offset))))
			return link.weekdays.some(day => !targets.has((day - 1) * DAY_MINUTES + minutes(item.times[0])))
		}))
	return stale || medicationSlots(reminders).some(slot =>
		(!settings.enabled || matchingBPSlot(manualSlots, slot, offsetMinutes) === undefined) &&
		(!bp.includes(wrapWeek(slot + offsetMinutes)) ||
		// Existing automatic coverage must not bypass reuse of an original unchecked time.
		!!reusableInactiveBP(manual, wrapWeek(slot + offsetMinutes))))
}

export function createMedicationBPSettings(reminders, settings) {
	// Remember temporary switch changes separately; existing rows always retain manual ownership.
	const restore = settings.medicationRestore ? {
		enabled: settings.medicationRestore.enabled, reminders: settings.medicationRestore.reminders.map(item => ({ ...item }))
	} : { enabled: settings.enabled, reminders: [] }
	const remember = item => {
		if (!restore.reminders.some(row => row.id === item.id)) restore.reminders.push({ id: item.id, enabled: item.enabled })
	}
	const automatic = settings.reminders.filter(isMedicationBloodPressureReminder)
	const rows = settings.reminders.filter(item => !isMedicationBloodPressureReminder(item)).map(item => {
		// Turning on the master for medication must not activate unrelated checked rows.
		if (!settings.enabled && item.enabled) remember(item)
		return { ...item, enabled: settings.enabled && item.enabled, times: item.times.slice(), weekdays: item.weekdays.slice() }
	})
	// Activate exact existing times before generating anything, including their configured weekdays.
	for (const slot of medicationSlots(reminders)) for (const offset of [-30, 120]) {
		if (matchingBPSlot(medicationSlots(rows), slot, offset) !== undefined) continue
		const existing = reusableInactiveBP(rows, wrapWeek(slot + offset))
		if (existing) { remember(existing); existing.enabled = true }
	}
	const manualSlots = medicationSlots(rows)
	const groups = new Map()
	for (const item of reminders.filter(row => row.enabled)) for (const slot of medicationSlots([item])) for (const offset of [-30, 120]) {
		if (matchingBPSlot(manualSlots, slot, offset) !== undefined) continue
		// Only manual reminders use a window; generated reminders follow the medication's exact offsets.
		const shifted = wrapWeek(slot + offset)
		const day = Math.floor(shifted / DAY_MINUTES) + 1
		const minute = shifted % DAY_MINUTES
		const time = String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0')
		if (!groups.has(time)) groups.set(time, new Map())
		const owners = groups.get(time)
		if (!owners.has(item.id)) owners.set(item.id, new Set())
		owners.get(item.id).add(day)
	}
	for (const [time, owners] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
		const medicationLinks = [...owners].map(([id, days]) => ({ id, weekdays: [...days].sort((a, b) => a - b) }))
		const weekdays = [...new Set(medicationLinks.flatMap(link => link.weekdays))].sort((a, b) => a - b)
		if (!weekdays.length) continue
		const existing = automatic.find(item => item.times[0] === time)
		let id = existing ? existing.id : 'bp-med-' + time.replace(':', '')
		while (rows.some(item => item.id === id)) id += '-1'
		rows.push({ id, enabled: true, times: [time], weekdays, sound: existing ? existing.sound : 'system', source: 'medication', medicationLinks })
	}
	// Keep the existing capacity and validation rules; never silently truncate a generated plan.
	return normalizeBloodPressureSettings({ enabled: rows.some(item => item.enabled), reminders: rows, medicationConfigured: true,
		...(restore.reminders.length || settings.medicationRestore ? { medicationRestore: restore } : {}) })
}

// Remove obsolete automatic rows, including rows already disabled by a previous save.
export function removeInactiveMedicationBP(reminders, settings) {
	const activeIds = new Set(reminders.filter(item => item.enabled).map(item => item.id))
	const activeSlots = medicationSlots(reminders)
	const restore = settings.medicationRestore
	const pendingRestore = []
	let changed = false
	const rows = settings.reminders.map(item => {
		if (!isMedicationBloodPressureReminder(item)) {
			const original = restore && restore.reminders.find(row => row.id === item.id)
			if (!original) return item
			const needed = item.enabled && activeSlots.some(slot => [-30, 120].some(offset =>
				matchingBPSlot(medicationSlots([item]), slot, offset) !== undefined))
			if (needed) { pendingRestore.push(original); return item }
			// Keep unrelated rows suppressed until the originally disabled master can be restored.
			const enabled = activeIds.size && !restore.enabled ? false : original.enabled
			if (activeIds.size && !restore.enabled && original.enabled) pendingRestore.push(original)
			else changed = true
			if (enabled !== item.enabled) changed = true
			return { ...item, enabled }
		}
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
	const value = { ...settings, enabled: settings.enabled && rows.some(item => item.enabled), reminders: rows, medicationConfigured: true }
	if (restore) {
		if (!activeIds.size) {
			value.enabled = settings.enabled && restore.enabled && rows.some(item => item.enabled)
			delete value.medicationRestore
			changed = true
		} else if (pendingRestore.length || !restore.enabled) value.medicationRestore = { ...restore, reminders: pendingRestore }
		else { delete value.medicationRestore; changed = true }
	}
	return changed ? normalizeBloodPressureSettings(value) : null
}
