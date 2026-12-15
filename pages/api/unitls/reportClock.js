import { measurementTimestamp, formatMeasurementTime } from './measurementTime.js'

// Unzoned report fields are already in the user's/report's timezone (API contract).
// Only explicit absolute times are converted; waveform offsets use calendar arithmetic.
export function reportClockTime(value, elapsedSeconds = 0) {
	const absolute = measurementTimestamp(value)
	if (Number.isFinite(absolute)) return formatMeasurementTime(absolute + elapsedSeconds)
	const text = String(value || '').trim()
	const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:\.\d+)?$/.exec(text)
	if (!match) return text
	const ms = Date.parse(match[1] + 'T' + match[2] + 'Z')
	return Number.isFinite(ms) ? new Date(ms + elapsedSeconds * 1000).toISOString().slice(0,19).replace('T',' ') : text
}
