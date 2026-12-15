import { getTimezoneSignature } from './timezone.js'

export function invalidateReportRequests(page) {
	page._reportRefreshId = (page._reportRefreshId || 0) + 1
}

// Ignore responses from a previous refresh, timezone, account or server.
export function reportRequestGuard(page) {
	const revision = page._reportRefreshId
	const timezone = getTimezoneSignature()
	const user = uni.getStorageSync('userid'), token = uni.getStorageSync('token')
	const base = page.$url_APP_IP
	return () => revision === page._reportRefreshId && timezone === getTimezoneSignature() &&
		user === uni.getStorageSync('userid') && token === uni.getStorageSync('token') && base === page.$url_APP_IP
}
