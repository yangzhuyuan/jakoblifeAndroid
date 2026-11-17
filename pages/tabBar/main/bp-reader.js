// Jakob-BPReader 的单位规则；识别单位优先于 App 显示设置。
export const PLUGIN_ID = 'Jakob-BPReader'

export function currentPressureUnit(storage = uni) {
	const value = storage.getStorageSync('Blood')
	if (value === 1 || value === '1') return 'kPa'
	if (value === 0 || value === '0' || value === '' || value == null) return 'mmHg'
	return null
}

export function normalizeResult(response, defaultPressureUnit = null) {
	const raw = typeof response === 'string' ? JSON.parse(response) : response
	if (!raw || typeof raw !== 'object') throw new Error('Invalid BP reader result')
	const recognized = raw.recognitionStatus === 'recognized'
	const detected = recognized && ['mmHg', 'kPa'].includes(raw.unit) && raw.unitStatus === 'recognized' &&
		raw.unitSource === 'image_text'
	const inferred = recognized && !detected && raw.unitStatus !== 'recognized' &&
		['mmHg', 'kPa'].includes(defaultPressureUnit)
	return {
		...raw,
		captureId: raw.captureId || null,
		requestId: raw.requestId || null,
		phase: raw.phase || 'complete',
		recognitionStatus: raw.recognitionStatus || 'error',
		readings: raw.readings || {},
		unit: detected ? raw.unit : inferred ? defaultPressureUnit : null,
		unitStatus: detected ? 'recognized' : inferred ? 'inferred' : 'unknown',
		unitSource: detected ? 'image_text' : inferred ? 'configured_default' : null,
		requiresConfirmation: true,
		photoStatus: raw.photoStatus || 'not_attempted',
		photoPath: raw.photoPath || null,
		recordPath: raw.recordPath || null
	}
}

export function inferPressureUnit(readings = {}) {
	const systolic = Number(readings.systolic)
	const diastolic = Number(readings.diastolic)
	if (!Number.isFinite(systolic) || !Number.isFinite(diastolic) || systolic <= 0 || diastolic <= 0) return null
	return systolic < 30 && diastolic < 30 ? 'kPa' : systolic > 30 && diastolic > 30 ? 'mmHg' : null
}

// 仅用于实时扫描：明确单位优先；未知单位按用户指定的双读数阈值判断。
export function normalizeLiveResult(response) {
	const result = normalizeResult(response)
	if (result.recognitionStatus !== 'recognized' || result.unit) return result
	const unit = inferPressureUnit(result.readings)
	return unit ? { ...result, unit, unitStatus: 'inferred', unitSource: 'readings_threshold' } : result
}

export function currentScanLocale(i18n, storage = uni) {
	return (i18n && i18n.locale) || (typeof storage.getLocale === 'function' && storage.getLocale()) || 'en-US'
}

export function createBPReader({ loadPlugin = () => uni.requireNativePlugin(PLUGIN_ID) } = {}) {
	let plugin
	function getPlugin() {
		if (!plugin) plugin = loadPlugin()
		if (!plugin || typeof plugin.recognize !== 'function') throw new Error('BP reader plugin unavailable')
		return plugin
	}
	return {
		startLiveScan(options = {}, onComplete) {
			if (typeof onComplete !== 'function') throw new Error('Missing live scan callback')
			if (options.requestId != null && (typeof options.requestId !== 'string' || options.requestId.length > 128)) {
				throw new Error('Invalid live scan request ID')
			}
			const defaultUnit = options.defaultPressureUnit == null ? null : options.defaultPressureUnit
			if (![null, 'mmHg', 'kPa'].includes(defaultUnit)) throw new Error('Invalid pressure unit')
			const native = getPlugin()
			if (typeof native.startLiveScan !== 'function' || typeof native.cancelLiveScan !== 'function') {
				throw new Error('Native live scan requires Jakob-BPReader 1.1.2 or newer')
			}
			// 原生端管理相机和识别；默认单位只在 JS 归一化时使用，不传给识别内核。
			const nativeOptions = { requestId: options.requestId }
			if (options.locale) nativeOptions.locale = options.locale
			native.startLiveScan(nativeOptions, raw => {
				let result
				try {
					result = normalizeResult(raw, defaultUnit)
				} catch (error) {
					result = normalizeResult({ requestId: options.requestId, errorCode: 'E_RESULT', errorMessage: error.message })
				}
				onComplete(result)
			})
		},
		cancelLiveScan(requestId, callback = () => {}) {
			const native = getPlugin()
			if (typeof native.cancelLiveScan === 'function') native.cancelLiveScan({ requestId }, callback)
			else callback({ cancelled: false })
		}
	}
}
