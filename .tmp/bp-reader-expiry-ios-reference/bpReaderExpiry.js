// 按首次实际扫描时的本地日历日期计算六个月有效期，不按固定 180 天计算。
export function getBPReaderExpiryState(startYmd, now = new Date()) {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(startYmd || ''))
	if (!match) throw new Error('Invalid BP reader start date')
	const year = Number(match[1])
	const month = Number(match[2]) - 1
	const day = Number(match[3])
	const start = new Date(Date.UTC(year, month, day))
	if (start.getUTCFullYear() !== year || start.getUTCMonth() !== month || start.getUTCDate() !== day) {
		throw new Error('Invalid BP reader start date')
	}
	// 月末在目标月份不存在时取该月最后一天，例如 8 月 31 日 → 次年 2 月 28 日。
	const lastDay = new Date(Date.UTC(year, month + 7, 0)).getUTCDate()
	const expires = Date.UTC(year, month + 6, Math.min(day, lastDay))
	// 取设备本地日期；使用 UTC 日历运算，避免夏令时造成天数误差。
	const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
	const warningStart = expires - 3 * 24 * 60 * 60 * 1000
	return {
		status: today >= expires ? 'expired' : today >= warningStart ? 'expiring' : 'active',
		expiresOn: new Date(expires).toISOString().slice(0, 10)
	}
}

// 单独保存扫描起点；手动录入、设备测量及成功上报次数均不影响此记录。
export const BP_READER_FIRST_SCAN_DATA_TYPE = 'BPReaderFirstScan'

function firstScanYmd(record) {
	const day = String(record.firstScanDay)
	if (!/^\d{8}$/.test(day)) throw new Error('Invalid BP reader first scan date')
	const ymd = day.slice(0, 4) + '-' + day.slice(4, 6) + '-' + day.slice(6, 8)
	getBPReaderExpiryState(ymd)
	return ymd
}

function parseFirstScan(data) {
	let value = data
	if (typeof value === 'string') {
		value = JSON.parse(value.replace(/([{,]\s*)([a-zA-Z_][a-zA-Z0-9_]*)\s*:/g, '$1"$2":'))
	}
	if (Array.isArray(value)) value = value[0]
	const legacyTime = value && value.firstScanAt === undefined && value.firstScanDay === undefined &&
		value.time !== undefined
	const record = {
		firstScanAt: Number(value && (legacyTime ? value.time : value.firstScanAt)),
		firstScanDay: Number(value && value.firstScanDay)
	}
	if (!Number.isSafeInteger(record.firstScanAt) || record.firstScanAt <= 0 ||
		!Number.isFinite(new Date(record.firstScanAt).getTime())) {
		throw new Error('Invalid BP reader first scan time')
	}
	const parsedAt = new Date(record.firstScanAt)
	const parsedDay = parsedAt.getFullYear() * 10000 + (parsedAt.getMonth() + 1) * 100 + parsedAt.getDate()
	// 秒/毫秒历史记录统一为整数秒，再比较首次扫描先后，避免混用单位。
	const isSeconds = record.firstScanAt < 1e11
	// 兼容此前把秒级 time 误按毫秒解析后保存的 1970 年日期。
	const legacySeconds = isSeconds &&
		(legacyTime || record.firstScanDay === parsedDay)
	if (!isSeconds) record.firstScanAt = Math.floor(record.firstScanAt / 1000)
	if (legacyTime || legacySeconds) {
		// 仅为旧记录补全日期；已有正确的手机本地扫描日期保持不变。
		const startedAt = new Date(record.firstScanAt * 1000)
		record.firstScanDay = startedAt.getFullYear() * 10000 + (startedAt.getMonth() + 1) * 100 +
			startedAt.getDate()
	}
	firstScanYmd(record)
	return record
}

function earlierScan(left, right) {
	if (!left) return right
	if (!right) return left
	return left.firstScanAt < right.firstScanAt ||
		(left.firstScanAt === right.firstScanAt && left.firstScanDay <= right.firstScanDay) ? left : right
}

export function createBPReaderExpiry({
	baseUrl,
	get,
	post,
	storage
}) {
	const token = storage.getStorageSync('token')
	const userId = storage.getStorageSync('userid')
	const cacheKey = 'bp_reader_first_scan:' + baseUrl + ':' + userId
	const headers = {
		Authorization: 'Bearer ' + token,
		'content-type': 'application/json'
	}
	let firstScan = null
	let pendingSync = null

	function assertAccount() {
		if (!token || !userId || token !== storage.getStorageSync('token') ||
			userId !== storage.getStorageSync('userid')) throw new Error('BP reader account changed')
	}

	function readCache() {
		const value = storage.getStorageSync(cacheKey)
		return value ? parseFirstScan(value) : null
	}

	function remember(record) {
		assertAccount()
		firstScan = earlierScan(earlierScan(firstScan, readCache()), record)
		if (firstScan) {
			try {
				storage.setStorageSync(cacheKey, firstScan)
			} catch (error) {
				console.warn('[BPReader] first scan cache failed', error)
			}
		}
	}

	async function syncFirstScan() {
		assertAccount()
		if (pendingSync) return pendingSync
		pendingSync = (async () => {
			const response = await get(baseUrl + '/prod-api/device/data/list', {
				dataType: BP_READER_FIRST_SCAN_DATA_TYPE
			}, headers)
			assertAccount()
			if (!response || response.code !== 200 || !Array.isArray(response.rows)) {
				throw new Error('Unable to load BP reader first scan')
			}
			const remoteFirst = response.rows.reduce((first, row) => earlierScan(first, parseFirstScan(
				row.data)), null)
			// 请求期间可能开始了首次扫描，响应返回后再合并缓存，始终保留最早时间。
			remember(remoteFirst)
			if (firstScan && (!remoteFirst || firstScan.firstScanAt !== remoteFirst.firstScanAt ||
					firstScan.firstScanDay !== remoteFirst.firstScanDay)) {
				const result = await post(baseUrl + '/prod-api/device/data/editData', {
					dataType: BP_READER_FIRST_SCAN_DATA_TYPE,
					// 使用秒级时间戳和手机本地 YYYYMMDD，兼容现有 editData 格式。
					data: JSON.stringify(firstScan).replace(/"/g, '')
				}, headers)
				assertAccount()
				if (!result || result.code !== 200) throw new Error(
					'Unable to save BP reader first scan')
			}
			return firstScan ? firstScanYmd(firstScan) : ''
		})()
		try {
			return await pendingSync
		} finally {
			pendingSync = null
		}
	}

	return {
		loadFirstScanDate: syncFirstScan,
		async recordFirstScan(startedAt = new Date()) {
			assertAccount()
			// 识别真正发起后调用；先落本地，断网或服务端失败时下次读取补同步。
			remember(parseFirstScan({
				firstScanAt: Math.floor(startedAt.getTime() / 1000),
				firstScanDay: startedAt.getFullYear() * 10000 + (startedAt.getMonth() + 1) * 100 +
					startedAt.getDate()
			}))
			return syncFirstScan()
		}
	}
}