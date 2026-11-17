// API V2 文档第 12、15、16、17、20、21 页。本模块只供 newwatchindex 及其测量面板使用。
export const API_V2_MEASUREMENTS = [
	{ type: 0, label: '心率' },
	{ type: 2, label: '血氧' },
	{ type: 'bloodPressure', label: '血压' },
	{ type: 'ecg', label: 'ECG' },
	{ type: 4, label: '体温' },
	{ type: 5, label: '血糖' },
	{ type: 10, label: 'HRV' },
	{ type: 12, label: '压力' }
]

const EVENTS = {
	heartRate: 'deviceRealHeartRate',
	bloodOxygen: 'deviceRealBloodOxygen',
	bloodPressure: 'deviceRealBloodPressure',
	inflatableBloodPressure: 'bloodData',
	temperature: 'deviceRealTemperature',
	bloodGlucose: 'deviceRealBloodGlucose',
	ecg: 'deviceRealECG',
	measurement: 'deviceHealthDataMeasureStateChange',
	ppg: 'deviceMultiChannelPPGData'
}
const PPG_CHANNELS = [0x04, 0x08]
// 所附 SDK origin/feature_v2_sdk 的 pages/index/ppg/ppg.vue 使用此参数。
const PPG_SAMPLE_RATE = [0x00, 25 * 100]
const eventHubs = new WeakMap()
const preparedIosPlugins = new WeakSet()

function parseJson(value) {
	if (typeof value !== 'string') return value
	try { return JSON.parse(value) } catch (_) { return value }
}

export function normalizeApiV2Result(raw) {
	const result = parseJson(raw)
	const code = result && typeof result === 'object' ? result.code : undefined
	const valid = typeof code === 'number' || (typeof code === 'string' && /^-?\d+$/.test(code.trim()))
	return {
		code: valid && Number.isInteger(Number(code)) ? Number(code) : -1,
		data: result && result.data !== undefined ? result.data : null,
		message: result && typeof result.message === 'string' ? result.message : (valid ? '' : '插件未返回有效结果')
	}
}

export function logApiV2Data(source, payload) {
	console.log('[API V2 接收原始数据] ' + source, payload)
	try { console.log('[API V2 接收数据] ' + source + ' data=' + (typeof payload === 'string' ? payload : JSON.stringify(payload))) }
	catch (error) { console.warn('[API V2] 数据序列化失败', source, error) }
}

// 文档 off* 会移除同名事件的所有回调。这里只退订自己的接收者，保留原生转发器。
export function subscribeApiV2Event(globalEvent, eventName, receive) {
	if (!globalEvent || typeof globalEvent.addEventListener !== 'function') throw new Error('插件事件不可用')
	let hub = eventHubs.get(globalEvent)
	if (!hub) { hub = new Map(); eventHubs.set(globalEvent, hub) }
	let receivers = hub.get(eventName)
	if (!receivers) {
		receivers = new Set()
		globalEvent.addEventListener(eventName, payload => {
			for (const callback of receivers) {
				try { callback(payload) } catch (error) { console.warn('[API V2] event receiver failed', error) }
			}
		})
		hub.set(eventName, receivers)
	}
	receivers.add(receive)
	return () => receivers.delete(receive)
}

export function prepareApiV2Events(plugin, platform) {
	if (platform === 'ios' && plugin && typeof plugin.addEventListener === 'function' && !preparedIosPlugins.has(plugin)) {
		plugin.addEventListener(() => {})
		preparedIosPlugins.add(plugin)
	}
}

export function createApiV2Bridge({ plugin, globalEvent, platform, android, toObject = value => value,
	setTimer = setTimeout, clearTimer = clearTimeout, timeoutMs = 10000 }) {
	const localReceivers = new Map()
	const emit = (kind, payload) => {
		for (const receive of localReceivers.get(kind) || []) receive(payload)
	}
	const sdkCode = code => Number(code) === 0 ? 0 : [252, 253].includes(Number(code) & 255) ? 2 : 1
	return {
		syncEcgHistory(index, receive) {
			let active = true
			const callback = raw => {
				if (!active) return
				logApiV2Data('ECG 历史原始数据 index=' + index, raw)
				receive(normalizeApiV2Result(raw))
			}
			try {
				if (platform === 'android' && android) {
					// demo collectEcgDataWithIndex([0,index]) 底层调用此接口。
					// 所附原生插件使用一次性 UniJSCallback，直接接 SDK 回调以保留所有分段和失败码。
					const client = android.importClass('com.yucheng.ycbtsdk.YCBTClient')
					client.collectHistoryDataWithIndex(0, index, android.implements('com.yucheng.ycbtsdk.response.BleDataResponse', {
						onDataResponse(code, ratio, map) {
							try { callback({ code: sdkCode(code), data: map ? toObject(map) : null }) }
							catch (error) { callback({ code: -1, message: error.message }) }
						}
					}))
				} else if (plugin && typeof plugin.collectEcgDataWithIndex === 'function') {
					plugin.collectEcgDataWithIndex([0, index], callback)
				} else callback({ code: -2, message: '当前插件不支持 ECG 历史原始数据同步' })
			} catch (error) { callback({ code: -1, message: error.message || String(error) }) }
			return () => { active = false }
		},
		subscribe(kind, receive) {
			prepareApiV2Events(plugin, platform)
			const unsubscribe = subscribeApiV2Event(globalEvent, EVENTS[kind], receive)
			if (!localReceivers.has(kind)) localReceivers.set(kind, new Set())
			localReceivers.get(kind).add(receive)
			return () => { unsubscribe(); localReceivers.get(kind).delete(receive) }
		},
		invoke(method, params) {
			return new Promise(resolve => {
				let settled = false
				const timer = setTimer(() => finish({ code: -1, message: '指令响应超时，请检查设备连接' }), timeoutMs)
				const finish = raw => {
					if (settled) return
					logApiV2Data('指令回调 ' + method, raw)
					settled = true
					clearTimer(timer)
					resolve(normalizeApiV2Result(raw))
				}
				try {
					if (method === 'appControlWave' && platform !== 'android') {
						finish({ code: 2, message: '当前 iOS 插件不支持 PPG' })
					} else if (platform === 'android' && android &&
						(method === 'startECGMeasurement' || method === 'stopECGMeasurement')) {
						// 所附旧插件把 ECG 连续数据放入一次性 UniJSCallback。使用其同一 SDK 的
						// 专用 ECG 回调，指令应答与波形分离，不覆盖普通实时数据回调。
						const client = android.importClass('com.yucheng.ycbtsdk.YCBTClient')
						const ack = android.implements('com.yucheng.ycbtsdk.response.BleDataResponse', {
							onDataResponse(code, ratio, map) {
								try { finish({ code: sdkCode(code), data: map ? toObject(map) : null }) }
								catch (error) { finish({ code: -1, message: error.message }) }
							}
						})
						if (method === 'stopECGMeasurement') client.appEcgTestEnd(ack)
						else client.appEcgTestStart(ack, android.implements('com.yucheng.ycbtsdk.response.BleRealDataResponse', {
							onRealDataResponse(type, map) {
								const kind = { 1541: 'ecg', 1537: 'heartRate', 1539: 'bloodPressure' }[Number(type)]
								try {
									const payload = toObject(map)
									logApiV2Data('ECG 实时回调 type=' + type, payload)
									if (kind) emit(kind, payload)
								}
								catch (error) { console.warn('[API V2] ECG data failed', error) }
							}
						}))
					} else if (plugin && typeof plugin[method] === 'function') {
						// ECG 启停签名为 (callback)，不能传入普通测量的参数数组。
						if (method === 'startECGMeasurement' || method === 'stopECGMeasurement') plugin[method](finish)
						else plugin[method](params, finish)
					} else if (method === 'appStartBloodMeasurement' && plugin && typeof plugin.appControlMeasureHealthData === 'function') {
						// 旧插件的血压兼容入口与本项目 ycBleAliases 一致，原生启停项要求 boolean。
						plugin.appControlMeasureHealthData([params[0] === 1, 1], finish)
					} else if ((method === 'appControlWave' || method === 'appConfigureSampleRate') && platform === 'android' && android) {
						// 兼容尚未导出 JS 接口的自定义基座，底层 SDK 方法存在时使用同一接口。
						const client = android.importClass('com.yucheng.ycbtsdk.YCBTClient')
						const callback = android.implements('com.yucheng.ycbtsdk.response.BleDataResponse', {
							onDataResponse(code, ratio, map) {
								try { finish({ code: sdkCode(code), data: map ? toObject(map) : null }) }
								catch (error) { finish({ code: -1, message: error.message }) }
							}
						})
						if (method === 'appControlWave') client.appControlWave(params[0], params[1], callback)
						else if (typeof client.appConfigureSampleRate === 'function') client.appConfigureSampleRate(params[0], params[1], callback)
						else {
							// 旧 SDK 的应答解析不支持此指令，不能只补原始发送包。
							finish({ code: -2, message: '当前基座不支持 PPG 采样率设置，请使用更新后的原生插件重新打包' })
						}
					} else finish({ code: -2, message: '当前插件不支持此操作：' + method })
				} catch (error) { finish({ code: -1, message: error.message || String(error) }) }
			})
		}
	}
}

function eventData(payload) {
	let value = parseJson(payload)
	for (let depth = 0; depth < 6; depth++) {
		if (!value || typeof value !== 'object' || Array.isArray(value)) break
		const eventKey = Object.values(EVENTS).find(key => value[key] !== undefined)
		if (eventKey) { value = parseJson(value[eventKey]); continue }
		if (['green', 'red', 'ir', 'heartValue', 'heartRate', 'bloodOxygenValue', 'OOValue', 'bloodOxygen',
			'bloodSBP', 'bloodDBP', 'systolicBloodPressure', 'diastolicBloodPressure',
			'healthDataType', 'measureType', 'state', 'sampleType', 'originalData', 'deviceRealECGData',
			'deviceRealECGFilteredData', 'temperature', 'bloodGlucose', 'hrv', 'pressure', 'tempInteger',
			'hrvInteger', 'pressureInteger'].some(key => value[key] !== undefined)) break
		if (value.data === undefined) break
		value = parseJson(value.data)
	}
	return value
}

function numericValue(value) {
	if (value == null || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null
	return (typeof value === 'number' || typeof value === 'string') && Number.isFinite(Number(value)) ? Number(value) : null
}

function metricValue(payload, keys) {
	const data = eventData(payload)
	if (typeof data !== 'object' || data === null) return numericValue(data)
	for (const key of keys) if (data[key] !== undefined) return numericValue(data[key])
	return null
}

function bloodPressureValues(payload) {
	const data = eventData(payload)
	if (!data || typeof data !== 'object' || Array.isArray(data)) return null
	for (const [highKey, lowKey] of [['bloodSBP', 'bloodDBP'], ['systolicBloodPressure', 'diastolicBloodPressure']]) {
		const systolic = numericValue(data[highKey])
		const diastolic = numericValue(data[lowKey])
		if (systolic > diastolic && diastolic > 0) return { systolic, diastolic }
	}
	return null
}

function measurementCommand(type, start) {
	if (type === 'ecg') return [start ? 'startECGMeasurement' : 'stopECGMeasurement', []]
	// V2 的充气血压使用独立接口和整数 flag，不能套用普通测量的 boolean/type 数组。
	return type === 'bloodPressure' ? ['appStartBloodMeasurement', [start ? 1 : 0]] :
		['appControlMeasureHealthData', [start, type]]
}

function preview(value) {
	try { return JSON.stringify(value).slice(0, 1200) } catch (_) { return String(value).slice(0, 1200) }
}

export function parseApiV2Ecg(payload) {
	const data = eventData(payload)
	const filtered = parseJson(data && (data.deviceRealECGFilteredData !== undefined ? data.deviceRealECGFilteredData : data.data))
	const original = parseJson(data && (data.deviceRealECGData !== undefined ? data.deviceRealECGData : data.originalData))
	const values = Array.isArray(filtered) ? filtered : Array.isArray(original) ? original : Array.isArray(data) ? data : []
	return { count: values.length, samples: values.slice(-64).map(numericValue), raw: preview(payload) }
}

export function parseApiV2Ppg(payload) {
	const data = eventData(payload)
	const channels = []
	// 当前 SDK unpackMulPhotoelectricWaveform 返回 green / ir / red 数组；原始字节不猜测位宽。
	for (const [key, label] of [['green', '绿光'], ['ir', '红外'], ['red', '红光']]) {
		const values = data && parseJson(data[key])
		if (!Array.isArray(values)) continue
		channels.push({ key, label, count: values.length, samples: values.slice(-64).map(numericValue) })
	}
	return { channels, sampleType: data && data.sampleType != null ? data.sampleType : null, raw: preview(payload) }
}

export function createApiV2HealthSession({ bridge, isConnected, onChange, setTimer = setTimeout, clearTimer = clearTimeout }) {
	let closed = false
	let queue = Promise.resolve()
	let publishTimer = null
	let closePromise = null
	let cancelHistory = null
	const subscriptions = []
	const ownedMeasurements = new Set()
	const ownedPpg = new Set()
	const state = {
		busy: false, message: '', heartRate: null, bloodOxygen: null, bloodPressure: null, measurement: '',
		temperature: '', bloodGlucose: '', bodyIndex: '', combined: '', ecg: null, ecgPackets: 0, ecgResult: '',
		activeMeasurements: [], ppgActive: false, ppgPackets: 0, ppg: null,
		ecgHistoryPackets: 0, ecgHistory: '', ecgHistoryProgress: null
	}
	const publish = () => {
		if (!closed) onChange({ ...state, activeMeasurements: [...ownedMeasurements] })
	}
	const accepted = () => !closed && isConnected()
	const failureText = result => result.message || (result.code === 2 ? '设备不支持此功能' : '指令下发失败（' + result.code + '）')
	const command = (method, args) => isConnected() ? bridge.invoke(method, args) :
		Promise.resolve({ code: -1, data: null, message: '设备未连接或已切换设备' })

	async function stopOwned() {
		if (!isConnected()) return
		for (const type of [...ownedMeasurements]) {
			const result = await command(...measurementCommand(type, false))
			if (result.code === 0) ownedMeasurements.delete(type)
		}
		if (ownedPpg.size) {
			for (const channel of PPG_CHANNELS) {
				const result = await command('appControlWave', [0, channel])
				if (result.code === 0) ownedPpg.delete(channel)
			}
		}
	}

	function run(action) {
		if (!accepted() || state.busy) return Promise.resolve(false)
		state.busy = true
		state.message = '正在发送指令…'
		publish()
		queue = queue.then(action).catch(error => {
			state.message = error.message || '指令执行失败'
			return false
		}).finally(() => {
			state.busy = false
			publish()
		})
		return queue
	}

	function receive(kind, payload) {
		if (!accepted()) return
		const envelope = parseJson(payload)
		if (envelope && envelope.code !== undefined && normalizeApiV2Result(envelope).code !== 0) return
		if (kind === 'heartRate') state.heartRate = metricValue(payload, ['heartValue', 'heartRate', 'deviceRealHeartRate'])
		else if (kind === 'bloodOxygen') state.bloodOxygen = metricValue(payload, ['bloodOxygenValue', 'OOValue', 'bloodOxygen', 'deviceRealBloodOxygen'])
		else if (kind === 'bloodPressure' || kind === 'inflatableBloodPressure') {
			const values = bloodPressureValues(payload)
			if (values) state.bloodPressure = values
			else state.measurement = preview(payload)
		}
		else if (kind === 'measurement') state.measurement = preview(payload)
		else if (['temperature', 'bloodGlucose', 'bodyIndex', 'combined'].includes(kind)) {
			// 文档未规定所有机型的单位/小数位，保留 SDK 结构，不猜测字节或缩放系数。
			state[kind] = preview(eventData(payload))
		}
		else if (kind === 'ppg' || kind === 'ecg') {
			state[kind + 'Packets']++
			state[kind] = kind === 'ppg' ? parseApiV2Ppg(payload) : parseApiV2Ecg(payload)
			if (!publishTimer) publishTimer = setTimer(() => { publishTimer = null; publish() }, 200)
			return
		}
		publish()
	}

	for (const kind of Object.keys(EVENTS)) {
		try { subscriptions.push(bridge.subscribe(kind, payload => receive(kind, payload))) }
		catch (error) { state.message = error.message || '实时事件订阅失败' }
	}
	publish()
	return {
		receive,
		measure(type, start) {
			if (!API_V2_MEASUREMENTS.some(item => item.type === type) || typeof start !== 'boolean') return Promise.resolve(false)
			return run(async () => {
				if (!accepted()) return false
				const previouslyOwned = ownedMeasurements.has(type)
				if (start) ownedMeasurements.add(type)
				if (start && type === 'bloodPressure') state.bloodPressure = null
				if (start && type === 'ecg') { state.ecg = null; state.ecgPackets = 0; state.ecgResult = '' }
				const result = await command(...measurementCommand(type, start))
				if (start && !previouslyOwned && [1, 2, -2].includes(result.code)) ownedMeasurements.delete(type)
				if (result.code === 0 && !start) ownedMeasurements.delete(type)
				state.message = result.code === 0 ? (start ? '开始测量指令已下发，等待设备数据' : '停止测量指令已下发') : failureText(result)
				return result.code === 0
			})
		},
		queryEcgResult() {
			return run(async () => {
				if (!accepted()) return false
				const result = await command('getECGResult', 0)
				if (result.code === 0) state.ecgResult = preview(result.data)
				state.message = result.code === 0 ? 'ECG 结果已返回' : failureText(result)
				return result.code === 0
			})
		},
		syncEcgHistory(index) {
			if (!Number.isInteger(index) || index < 0 || index > 65535) {
				state.message = '请输入有效的 ECG 历史序号（0–65535）'; publish()
				return Promise.resolve(false)
			}
			return run(() => new Promise(resolve => {
				if (!accepted()) { resolve(false); return }
				let finished = false, timer = null, unsubscribe = null
				const finish = success => {
					if (finished) return
					finished = true
					if (timer) clearTimer(timer)
					if (unsubscribe) unsubscribe()
					cancelHistory = null
					resolve(success)
				}
				const armTimeout = () => {
					if (timer) clearTimer(timer)
					timer = setTimer(() => { state.message = 'ECG 历史同步超时，未收到完成结果'; finish(false) }, 120000)
				}
				cancelHistory = () => finish(false)
				state.ecgHistoryPackets = 0; state.ecgHistory = ''; state.ecgHistoryProgress = null
				state.message = '正在同步 ECG 历史原始数据…'; publish()
				armTimeout()
				unsubscribe = bridge.syncEcgHistory(index, result => {
					if (finished) return
					if (!accepted()) { finish(false); return }
					if (result.code !== 0) { state.message = failureText(result); finish(false); return }
					state.ecgHistoryPackets++
					state.ecgHistory = preview(result.data)
					const data = parseJson(result.data) || {}
					const progress = numericValue(data.progress)
					if (progress != null) state.ecgHistoryProgress = Math.round(progress * 100)
					const done = [true, 1, 'true'].includes(data.isFinished) || (progress != null && progress >= 0.999)
					state.message = done ? 'ECG 历史原始数据同步完成' : '正在接收 ECG 历史原始数据…'
					publish()
					if (done) finish(true)
					else armTimeout()
				})
				if (finished && unsubscribe) unsubscribe()
			}))
		},
		ppg(enable) {
			if (typeof enable !== 'boolean') return Promise.resolve(false)
			return run(async () => {
				if (enable) {
					if (!accepted()) return false
					const rateResult = await command('appConfigureSampleRate', PPG_SAMPLE_RATE.slice())
					if (rateResult.code !== 0) { state.message = 'PPG 采样率设置失败：' + failureText(rateResult); return false }
				}
				const results = []
				for (const channel of PPG_CHANNELS) {
					if (!accepted()) return false
					if (enable) ownedPpg.add(channel)
					const result = await command('appControlWave', [enable ? 1 : 0, channel])
					if (!enable && result.code === 0) ownedPpg.delete(channel)
					results.push(result)
				}
				const failed = results.find(result => result.code !== 0)
				state.ppgActive = enable ? !failed : ownedPpg.size > 0
				state.message = failed ? failureText(failed) : (enable ? 'PPG 两路开启指令已下发，等待波形数据' : 'PPG 两路关闭指令已下发')
				if (enable && failed && accepted()) {
					// 部分通道开启失败也关闭已尝试的两路，避免只开一路后无法停止。
					for (const channel of PPG_CHANNELS) {
						const result = await command('appControlWave', [0, channel])
						if (result.code === 0) ownedPpg.delete(channel)
					}
				}
				return !failed
			})
		},
		close() {
			if (closePromise) return closePromise
			closed = true
			if (cancelHistory) cancelHistory()
			if (publishTimer) clearTimer(publishTimer)
			subscriptions.forEach(unsubscribe => unsubscribe())
			// 等在途指令返回再关闭本面板开启的测量，迟到回调不能再次开启第二路。
			closePromise = queue.then(stopOwned).catch(() => {})
			return closePromise
		}
	}
}
