// Give the native tab/view a frame to appear before starting presentation queries.
// Measurement, upload and reconnect work must not use this cancellable queue.
const visits = new WeakMap()

export function cancelTabRefresh(page) {
	const visit = visits.get(page)
	if (visit) clearTimeout(visit.timer)
	visits.delete(page)
}

export function scheduleTabRefresh(page, refresh) {
	cancelTabRefresh(page)
	const visit = {}
	const current = () => visits.get(page) === visit && !page._isDestroyed && !page._isBeingDestroyed
	visits.set(page, visit)
	visit.timer = setTimeout(() => {
		if (!current()) return
		try {
			Promise.resolve(refresh(current)).catch(error => console.warn('[tab-refresh]', error))
		} catch (error) { console.warn('[tab-refresh]', error) }
	}, 120)
}
