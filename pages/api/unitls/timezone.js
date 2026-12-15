let androidTimeZoneBridge = null
let androidTimeZoneClass = null

function getAndroidTimeZoneClass() {
	// Cache only the Java class proxy. Read getDefault()/getOffset() on every
	// call so system timezone changes and historical DST offsets stay live.
	if (!androidTimeZoneClass || androidTimeZoneBridge !== plus.android) {
		androidTimeZoneClass = plus.android.importClass('java.util.TimeZone')
		androidTimeZoneBridge = plus.android
	}
	return androidTimeZoneClass
}

export function formatGMTOffset(offsetMinutes) {
	const sign = offsetMinutes >= 0 ? '+' : '-';
	const absMinutes = Math.abs(offsetMinutes);
	const hoursStr = String(Math.floor(absMinutes / 60)).padStart(2, '0');
	const minutesStr = String(absMinutes % 60).padStart(2, '0');
	return `GMT${sign}${hoursStr}:${minutesStr}`;
}

/** 获取手机 GMT 偏移，如 GMT+08:00、GMT+05:30 */
export function getGMTTimezoneStrict() {
	// #ifdef APP-PLUS
	try {
		if (plus.os.name === 'Android') {
			const TimeZone = getAndroidTimeZoneClass();
			const tz = TimeZone.getDefault();
		const offsetMs = tz.getOffset(Date.now());
			return formatGMTOffset(Math.round(offsetMs / 60000));
		}
		if (plus.os.name === 'iOS') {
			const NSTimeZone = plus.ios.importClass('NSTimeZone');
			const localTz = NSTimeZone.localTimeZone();
			const secondsFromGMT = plus.ios.invoke(localTz, 'secondsFromGMT') || 0;
			plus.ios.deleteObject(localTz);
			return formatGMTOffset(Math.round(secondsFromGMT / 60));
		}
	} catch (e) {}
	// #endif
	return formatGMTOffset(-new Date().getTimezoneOffset());
}

/** 获取 IANA 时区 ID，如 Asia/Shanghai */
export function getDeviceTimeZone() {
	// #ifdef APP-PLUS
	try {
		if (plus.os.name === 'Android') {
			const TimeZone = getAndroidTimeZoneClass();
			return TimeZone.getDefault().getID() || '';
		}
		if (plus.os.name === 'iOS') {
			const NSTimeZone = plus.ios.importClass('NSTimeZone');
			const localTz = NSTimeZone.localTimeZone();
			const timeZoneId = plus.ios.invoke(localTz, 'name') || '';
			plus.ios.deleteObject(localTz);
			return timeZoneId;
		}
	} catch (e) {}
	// #endif
	try {
		if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
			return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
		}
	} catch (e) {}
	return '';
}

/** 中国时区 UTC+8（无夏令时） */
const CHINA_OFFSET_MINUTES = 8 * 60

let cachedTimezoneSignature = ''
let timezoneWatchTimer = null
let timezoneWatchCallbacks = []
let timezoneWatchSignature = ''
let timezoneWatchReceiver = null
let timezoneWatchActivity = null

function pad2(value) {
	return String(value).padStart(2, '0')
}

/** 获取设备当前时区偏移（分钟，东为正），优先读原生 API，时区变更后可即时生效 */
export function getDeviceTimezoneOffsetMinutes(date = new Date()) {
	// #ifdef APP-PLUS
	try {
		if (plus.os.name === 'Android') {
			const TimeZone = getAndroidTimeZoneClass()
			const tz = TimeZone.getDefault()
			return Math.round(tz.getOffset(date.getTime()) / 60000)
		}
		if (plus.os.name === 'iOS') {
			const NSTimeZone = plus.ios.importClass('NSTimeZone')
			const localTz = NSTimeZone.localTimeZone()
			let nativeDate
			try {
				nativeDate = plus.ios.invoke('NSDate', 'dateWithTimeIntervalSince1970:', date.getTime() / 1000)
				const secondsFromGMT = nativeDate && plus.ios.invoke(localTz, 'secondsFromGMTForDate:', nativeDate)
				if (typeof secondsFromGMT === 'number' && Number.isFinite(secondsFromGMT)) {
					return Math.round(secondsFromGMT / 60)
				}
			} finally {
				if (nativeDate) plus.ios.deleteObject(nativeDate)
				plus.ios.deleteObject(localTz)
			}
		}
	} catch (e) {}
	// #endif
	return -date.getTimezoneOffset()
}

/** 时区签名，用于检测系统时区是否变更 */
export function getTimezoneSignature() {
	// 同一次检查只读一个原生时区对象，不缓存跨检查的结果。
	// #ifdef APP-PLUS
	try {
		if (plus.os.name === 'Android') {
			const TimeZone = getAndroidTimeZoneClass()
			const tz = TimeZone.getDefault()
			const zone = tz.getID() || ''
			const offset = Math.round(tz.getOffset(Date.now()) / 60000)
			return [zone, offset, formatGMTOffset(offset)].join('|')
		}
	} catch (e) {}
	// #endif
	return [
		getDeviceTimeZone(),
		getDeviceTimezoneOffsetMinutes(),
		getGMTTimezoneStrict()
	].join('|')
}

/** 同步并返回当前时区签名（首次或手动刷新） */
export function syncTimezoneSignature() {
	cachedTimezoneSignature = getTimezoneSignature()
	return cachedTimezoneSignature
}

/** 检测时区是否相对上次签名发生变化 */
export function checkTimezoneChanged() {
	const current = getTimezoneSignature()
	if (!cachedTimezoneSignature) {
		cachedTimezoneSignature = current
		return false
	}
	if (cachedTimezoneSignature === current) {
		return false
	}
	cachedTimezoneSignature = current
	return true
}

function ensureTimezoneReceiver() {
	// #ifdef APP-PLUS
	if (timezoneWatchReceiver || !timezoneWatchTimer) return
	try {
		if (plus.os.name !== 'Android') return
		const activity = plus.android.runtimeMainActivity()
		const IntentFilter = plus.android.importClass('android.content.IntentFilter')
		const filter = new IntentFilter('android.intent.action.TIMEZONE_CHANGED')
		const receiver = plus.android.implements('io.dcloud.android.content.BroadcastReceiver', {
			onReceive: () => refreshTimezoneWatch()
		})
		try { activity.registerReceiver(receiver, filter, 2) }
		catch (e) { activity.registerReceiver(receiver, filter) }
		timezoneWatchActivity = activity
		timezoneWatchReceiver = receiver
	} catch (e) {}
	// #endif
}

/** 原生通知、返回前台和轮询共用同一个签名，避免重复刷新或被其它检查消耗掉变化。 */
export function refreshTimezoneWatch() {
	ensureTimezoneReceiver()
	const signature = getTimezoneSignature()
	rememberDeviceTimezone(signature.split('|')[0])
	const changed = timezoneWatchSignature && timezoneWatchSignature !== signature
	timezoneWatchSignature = signature
	if (!changed) return false
	cachedTimezoneSignature = signature
	// 沿用页面已有事件名称，报告、历史、趋势和提醒一起刷新。
	try { uni.$emit('HEALTH_REMINDER_TIMEZONE_CHANGED') }
	catch (e) { console.warn('[timezone] change event', e) }
	timezoneWatchCallbacks.slice().forEach(cb => {
		try { cb(signature) }
		catch (e) { console.warn('[timezone] watch callback', e) }
	})
	return true
}

// Retain a change observed in this runtime even after the watcher saves its new
// current zone. A fresh app runtime compares against the latest persisted zone.
const phoneTimezoneChanges = new WeakMap()

export function getLastSavedDeviceTimezone(storage = uni, current = getDeviceTimeZone()) {
	try {
		const change = phoneTimezoneChanges.get(storage)
		if (change && change.current === current) return change.previous
		return (storage.getStorageSync('measurementPhoneTimezoneHistory') || {}).current || ''
	} catch (e) { return '' }
}

/** The actual change observed on this launch, not an older saved alternative. */
export function getDeviceTimezoneChange(storage = uni, current = getDeviceTimeZone()) {
	rememberDeviceTimezone(current, storage)
	const change = phoneTimezoneChanges.get(storage)
	return change && change.current === current && change.previous ? { ...change } : null
}

// Keep the last different phone zone as a choice when a change needs confirmation.
export function rememberDeviceTimezone(zone, storage = uni) {
	try {
		const saved = storage.getStorageSync('measurementPhoneTimezoneHistory') || {}
		if (!zone || saved.current === zone) return saved
		const revision = Number.isSafeInteger(saved.revision) ? saved.revision + 1 : 1
		const next = { current: zone, previous: saved.current || '', revision }
		if (saved.current) phoneTimezoneChanges.set(storage, next)
		storage.setStorageSync('measurementPhoneTimezoneHistory', next)
		return next
	} catch (e) { return { current: zone, previous: '' } }
}

/**
 * 监听系统时区变更：Android 原生通知即时触发，轮询作为兼容兜底。
 * @param {Function} callback 时区变更时回调
 * @param {number} intervalMs 轮询间隔，默认 30 秒
 */
export function startTimezoneWatch(callback, intervalMs = 30000) {
	if (typeof callback === 'function' && !timezoneWatchCallbacks.includes(callback)) {
		timezoneWatchCallbacks.push(callback)
	}
	if (!timezoneWatchTimer) timezoneWatchTimer = setInterval(refreshTimezoneWatch, intervalMs)
	refreshTimezoneWatch()
}

export function stopTimezoneWatch(callback) {
	if (typeof callback === 'function') {
		timezoneWatchCallbacks = timezoneWatchCallbacks.filter((cb) => cb !== callback)
	} else {
		timezoneWatchCallbacks = []
	}
	if (timezoneWatchCallbacks.length > 0) {
		return
	}
	if (timezoneWatchTimer) {
		clearInterval(timezoneWatchTimer)
		timezoneWatchTimer = null
	}
	if (timezoneWatchReceiver) {
		try { timezoneWatchActivity.unregisterReceiver(timezoneWatchReceiver) } catch (e) {}
		timezoneWatchReceiver = null
		timezoneWatchActivity = null
	}
}

/**
 * 解析指定时刻在中国时区（Asia/Shanghai / UTC+8）下的年月日时分秒
 * 对绝对时间戳（如服务端 updateTime 毫秒）直接按 UTC+8 取日历日
 * 不依赖 Intl，兼容旧版 Android WebView
 */
export function getChinaDateParts(date = new Date()) {
	// 与 getLocalTimeAllJSON 相同算法：绝对时间 + 固定东八区偏移，再用 UTC getter 读分量
	const china = new Date(date.getTime() + CHINA_OFFSET_MINUTES * 60000)
	return {
		year: String(china.getUTCFullYear()),
		month: pad2(china.getUTCMonth() + 1),
		day: pad2(china.getUTCDate()),
		hours: pad2(china.getUTCHours()),
		minutes: pad2(china.getUTCMinutes()),
		seconds: pad2(china.getUTCSeconds())
	}
}

/** 中国时区日期，如 2026/07/07 */
export function getChinaDateString(date = new Date()) {
	const {
		year,
		month,
		day
	} = getChinaDateParts(date)
	return `${year}/${month}/${day}`
}

/**
 * 设备本地时区常用时间格式（与 Main.vue getTimeAllJSON 结构一致）
 * 通过原生时区 API 计算，系统改时区后无需重启 App 即可生效
 */
export function getLocalTimeAllJSON(date = new Date()) {
	const offsetMinutes = getDeviceTimezoneOffsetMinutes(date)
	const shifted = new Date(date.getTime() + offsetMinutes * 60000)
	const year = String(shifted.getUTCFullYear())
	const month = pad2(shifted.getUTCMonth() + 1)
	const day = pad2(shifted.getUTCDate())
	const hours = pad2(shifted.getUTCHours())
	const minutes = pad2(shifted.getUTCMinutes())
	const seconds = pad2(shifted.getUTCSeconds())

	return {
		YMDHMS: `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`,
		YMD: `${year}-${month}-${day}`,
		MD: `${month}/${day}`,
		YMD000000: `${year}-${month}-${day} 00:00:00`,
		YMDHMSWIFI: `${year}${month}${day}${hours}${minutes}${seconds}`
	}
}

/**
 * 将绝对时间戳转为「手机本地墙钟按 UTC+8 编码」的秒级时间戳。
 * 国内服务端按东八区展示 time 字段；非东八区手机若直接上传绝对时间戳，
 * 会显示成中国时区的另一天/另一时刻。东八区手机上该转换是恒等的。
 */
export function toChinaEncodedLocalTimestamp(absoluteTsSeconds) {
	const ts = Number(absoluteTsSeconds)
	if (!Number.isFinite(ts) || ts <= 0) {
		return 0
	}
	const local = getLocalTimeAllJSON(new Date(ts * 1000))
	const ms = new Date(local.YMDHMS.replace(' ', 'T') + '+08:00').getTime()
	if (Number.isNaN(ms)) {
		return 0
	}
	return Math.floor(ms / 1000)
}

/**
 * 中国时区常用时间格式（与 Main.vue getTimeAllJSON 结构一致）
 */
export function getChinaTimeAllJSON(date = new Date()) {
	const {
		year,
		month,
		day,
		hours,
		minutes,
		seconds
	} = getChinaDateParts(date)

	return {
		YMDHMS: `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`,
		YMD: `${year}-${month}-${day}`,
		MD: `${month}/${day}`,
		YMD000000: `${year}-${month}-${day} 00:00:00`,
		chinaDate: `${year}/${month}/${day}`
	}
}

/**
 * 日历日 +1（按 YYYY-MM-DD，不走本地时区）
 */
function addOneCalendarDay(ymd) {
	const parts = String(ymd).split('-').map((n) => parseInt(n, 10))
	if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) {
		return ymd
	}
	const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
	dt.setUTCDate(dt.getUTCDate() + 1)
	return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

/** 当前设备是否为中国时区（东八区 / Asia/Shanghai 等） */
export function isChinaTimezone(date = new Date()) {
	const id = String(getDeviceTimeZone() || '').toLowerCase()
	if (
		id === 'asia/shanghai' ||
		id === 'asia/chongqing' ||
		id === 'asia/harbin' ||
		id === 'asia/urumqi' ||
		id === 'prc'
	) {
		return true
	}
	return getDeviceTimezoneOffsetMinutes(date) === CHINA_OFFSET_MINUTES
}

/** 兼容旧函数名：报告就绪日统一按手机当地 07:00 切换。 */
export function resolveChinaReportReadyYmd(now = new Date()) {
	return resolveLocalReportReadyYmd(now)
}

/** 国内监测报告于 07:00 切换日期；24 小时为 06:00–06:00，7 天保留 08:00–21:05。 */
export function resolveChinaMonitorReportRange(days = 1, now = new Date(), endOnReadyDay = false) {
	// 同为 UTC+8 的其他国家保持原规则；固定 GMT/UTC 或无地区 ID 时沿用偏移判断。
	const zone = String(getDeviceTimeZone() || '').toLowerCase()
	const chinaZones = ['asia/shanghai', 'asia/chongqing', 'asia/chungking', 'asia/harbin', 'asia/urumqi', 'prc']
	if (zone && !chinaZones.includes(zone) && !/^(etc\/)?(gmt|utc)/.test(zone)) return null
	if (!isChinaTimezone(now)) return null
	const chinaNow = getChinaTimeAllJSON(now)
	const profYmd = Number(chinaNow.YMDHMS.slice(11, 13)) < 7 ?
		shiftCalendarDay(chinaNow.YMD, -1) : chinaNow.YMD
	// 24 小时/7 天报告截止到就绪日；其他调用保留截止到前一天的原规则，接口日期不变。
	const endYmd = endOnReadyDay ? profYmd : shiftCalendarDay(profYmd, -1)
	const isWeek = days === 7
	return {
		startTime: `${shiftCalendarDay(endYmd, isWeek ? -6 : -1)} ${isWeek ? '08:00:00' : '06:00:00'}`,
		endTime: `${endYmd} ${isWeek ? '21:05:00' : '06:00:00'}`,
		profYmd
	}
}

/**
 * 日历日加减（按 YYYY-MM-DD，不走本地时区）
 * @param {string} ymd
 * @param {number} deltaDays
 * @returns {string}
 */
export function shiftCalendarDay(ymd, deltaDays) {
	const parts = String(ymd).split('-').map((n) => parseInt(n, 10))
	if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) {
		return ymd
	}
	const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
	dt.setUTCDate(dt.getUTCDate() + Number(deltaDays || 0))
	return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`
}

export function isChinaEarlyMorningHour(now = new Date()) {
	return Number(getChinaTimeAllJSON(now).YMDHMS.slice(11, 13)) < 1
}

/** 手机当地报告就绪日：07:00 前取前一天，07:00 起取当天；与接口批次日分开。 */
export function resolveLocalReportReadyYmd(now = new Date()) {
	const local = getLocalTimeAllJSON(now)
	return Number(local.YMDHMS.slice(11, 13)) < 7 ? shiftCalendarDay(local.YMD, -1) : local.YMD
}

/** 国外 24 小时 / 7 天监测范围与当地已就绪批次使用同一天。 */
export function resolveAbroadHour24EndYmd(now = new Date()) {
	return resolveLocalReportReadyYmd(now)
}

/** 无感报告保留两个完整自然日，截止于当地批次日的前一天。 */
export function resolveAbroadMonitorEndYmd(now = new Date()) {
	return shiftCalendarDay(resolveLocalReportReadyYmd(now), -1)
}

/** 已按当地 07:00 选择批次；空报告不再按北京时间额外回退，以免混用日期。 */
export function canFallbackAbroadProfDate() {
	return false
}

export function hasRetVarListPayload(res) {
	if (!res || Number(res.code) !== 200 || !res.data) {
		return false
	}
	const raw = res.data.retVarList
	return raw != null && String(raw).trim() !== ''
}

/** 明细接口日期：手机当地 07:00 前传前一天，07:00 起传当天。 */
export function resolveReportProfYmd(now = new Date()) {
	return resolveLocalReportReadyYmd(now)
}

/** 汇总沿用本次已选明细日期，保留历史选择及加载时的当地 07:00 边界。 */
export function resolveFinalReportProfYmd(detailProfDate, now = new Date()) {
	const batch = String(detailProfDate || '').trim().slice(0, 10)
	if (!/^\d{4}-\d{2}-\d{2}$/.test(batch)) return resolveLocalReportReadyYmd(now)
	return batch
}

/** 连续报告国内沿用原规则；国外历史日不偏移，今天按当地 07:00 选择日期。 */
export function resolveContinuousReportProfYmd(selectedYmd, now = new Date()) {
	const local = getLocalTimeAllJSON(now)
	let selected = String(selectedYmd || '').slice(0, 10)
	if (!/^\d{4}-\d{2}-\d{2}$/.test(selected)) selected = local.YMD
	if (!isChinaTimezone(now)) {
		if (selected === local.YMD) return resolveReportProfYmd(now)
		return selected
	}
	const beforeReady = local.YMDHMS.slice(11) < '07:00:00'
	if (selected === local.YMD && beforeReady) selected = shiftCalendarDay(selected, -1)
	const next = shiftCalendarDay(selected, 1)
	return next < local.YMD || (next === local.YMD && !beforeReady) ? next : selected
}

/**
 * 信息补充页「报告日期」跳转参数：
 * 国内选 D → 已过「D+1 日 07:00」则传 D+1，否则仍传 D；选今天时使用最新就绪报告日。
 * 国外选择当地批次日期，不再加一天；尚未就绪的日期取最新已就绪批次。
 * @param {string} localDateYmd 界面所选本地日期 YYYY-MM-DD
 * @param {Date} [now]
 * @returns {string} YYYY-MM-DD
 */
export function resolveChinaReportDateFromLocal(localDateYmd, now = new Date()) {
	const localToday = getLocalTimeAllJSON(now).YMD
	const selected = String(localDateYmd || '').trim().slice(0, 10)
	const dateYmd = /^\d{4}-\d{2}-\d{2}$/.test(selected) ? selected : localToday
	const chinaRange = resolveChinaMonitorReportRange(1, now)
	if (!chinaRange) {
		const readyYmd = resolveLocalReportReadyYmd(now)
		return dateYmd > readyYmd ? readyYmd : dateYmd
	}
	if (chinaRange && dateYmd === localToday) return chinaRange.profYmd
	const nextDay = addOneCalendarDay(dateYmd)
	const thresholdMs = new Date(`${nextDay}T07:00:00+08:00`).getTime()
	if (!Number.isFinite(thresholdMs)) {
		return dateYmd
	}
	if (now.getTime() >= thresholdMs) {
		return nextDay
	}
	return dateYmd
}
