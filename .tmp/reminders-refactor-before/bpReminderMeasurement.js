import { excludeBPReaderDevices } from './bpReaderDevice.js'
import { getDeviceBindingContext } from './deviceBindingState.js'
import { localReminderDate } from './healthReminders.js'

let measurementHost = null
export function setBPReminderMeasurementHost(host) { measurementHost = host }
export function clearBPReminderMeasurementHost(host) { if (measurementHost === host) measurementHost = null }

const watchModels = ['30000', '30001']
const cuffModels = ['10000', '10001', '100010', '10002', '10003', '10004', '10005', '10006']
const normalizedId = value => String(value || '').trim().toUpperCase()
const sameWatch = (a, b) => a && b && String(a.deviceSn) === String(b.deviceSn) && String(a.deviceModelId) === String(b.deviceModelId)
const bindingStamp = () => { const value = getDeviceBindingContext(); return value.scope + '|' + value.revision }
const accountStamp = value => [value.baseUrl, value.userId, value.token].join('|')
function limited(promise, ms = 8000) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error('Reminder operation timed out')), ms)
		Promise.resolve(promise).then(value => { clearTimeout(timer); resolve(value) }, error => { clearTimeout(timer); reject(error) })
	})
}

// Binding rows are authoritative. A photo/manual-entry virtual device is never a physical cuff.
export function selectBPReminderDevice(rows, host = measurementHost) {
	const devices = excludeBPReaderDevices(rows) || []
	const watches = devices.filter(row => watchModels.includes(String(row.deviceModelId)))
	const watch = watches.find(row => connectedWatchId(row, host)) || watches[0]
	if (watch) return { kind: 'watch', watch }
	return { kind: devices.some(row => cuffModels.includes(String(row.deviceModelId))) ? 'cuff' : 'none' }
}

function connectedWatchId(watch, host) {
	if (!host || !watch || !watch.deviceSn) return ''
	const six = String(watch.deviceModelId) === '30001'
	if (!watchModels.includes(String(watch.deviceModelId)) || Number(six ? host.acktypes6 : host.acktypes) !== 1) return ''
	const sn = uni.getStorageSync(six ? 'BPW6deviceSn' : 'BPW1deviceSn')
	if (String(sn) !== String(watch.deviceSn)) return ''
	const id = six ? host.deviceIdwatch6 || uni.getStorageSync('BPW6devicemac') : host.deviceIdwatch || uni.getStorageSync('deviceIdwatch')
	if (!id) return ''
	// The bound ID is a MAC on Android and a peripheral UUID on iOS (same rule as Main's reconnect).
	if (normalizedId(id) !== normalizedId(watch.mac)) return ''
	return id
}

// Separate reminder entry: never changes Main's selected device or the existing card commands.
export async function startBPReminderWatch(watch, isCurrent) {
	const host = measurementHost
	const requireReady = () => {
		if (!isCurrent()) throw new Error('健康提醒绑定已变化')
		if (!host || measurementHost !== host || !connectedWatchId(watch, host)) throw new Error('健康提醒请连接手表')
		if (host.isEmotionMeasureBusySession() || host.shouldDeferBleReconnectForPpg() || host._bpReminderSending ||
			(host._bpReminderWatchSn === String(watch.deviceSn) && Date.now() - host._bpReminderStartedAt < 60000)) throw new Error('健康提醒手表正在测量')
	}
	requireReady()
	const deviceId = connectedWatchId(watch, host), six = String(watch.deviceModelId) === '30001'
	const serviceId = six ? '6E40FFF0-B5A3-F393-E0A9-E50E24DCCA9E' : '81EEA001-E735-49EC-8A11-7E32CAE1E14E'
	let connected
	try { connected = await limited(new Promise((resolve, reject) => uni.getConnectedBluetoothDevices({ services: [serviceId], success: resolve, fail: reject }))) }
	catch (error) { throw new Error('健康提醒请连接手表') }
	requireReady()
	if (!connected.devices || !connected.devices.some(row => normalizedId(row.deviceId) === normalizedId(deviceId)) || normalizedId(connectedWatchId(watch, host)) !== normalizedId(deviceId)) throw new Error('健康提醒请连接手表')
	host._bpReminderSending = true
	const previous = { bpw1CardHrOnly: host.bpw1CardHrOnly, bpw1AwaitingBpHrPair: host.bpw1AwaitingBpHrPair, xueya_xinlv: host.xueya_xinlv }
	if (!six) { host.bpw1CardHrOnly = false; host.bpw1AwaitingBpHrPair = true; host.xueya_xinlv = true }
	try {
		await new Promise((resolve, reject) => uni.writeBLECharacteristicValue({ deviceId, serviceId,
			characteristicId: six ? '6E400002-B5A3-F393-E0A9-E50E24DCCA9E' : '81EEA003-E735-49EC-8A11-7E32CAE1E14E',
			writeType: 'writeNoResponse', value: host.toArrayBuffer(six ? '32000000000000000000000000000032' : 'e00006f4060105000101'), success: resolve, fail: reject }))
		if (!six && isCurrent()) host.markBpw1LiveBpMeasureStarted()
		if (isCurrent()) { host._bpReminderWatchSn = String(watch.deviceSn); host._bpReminderStartedAt = Date.now() }
	} catch (error) {
		if (!six && isCurrent()) Object.assign(host, previous)
		throw new Error('测量发送失败请检查设备')
	} finally { host._bpReminderSending = false }
}

export function createBPReminderPrompts(vm, { account, store, isActive }) {
	let jobs = Promise.resolve(), generation = 0, cancelledDay = '', cached = null
	const pending = new Set()
	const text = key => vm.$t(key)
	async function devices() {
		const owner = account(), captured = accountStamp(owner), binding = bindingStamp()
		const result = await limited(vm.$post(owner.baseUrl + vm.$url_queryDevices, {}, { Authorization: 'Bearer ' + owner.token, 'content-type': 'application/json' }))
		if (captured !== accountStamp(account()) || binding !== bindingStamp()) throw new Error('健康提醒绑定已变化')
		if (Number(result.code) !== 200 || !Array.isArray(result.rows)) throw new Error('Device list unavailable')
		cached = { rows: excludeBPReaderDevices(result.rows), captured, binding }
		return cached.rows
	}
	function cachedRows() { return cached && cached.captured === accountStamp(account()) && cached.binding === bindingStamp() ? cached.rows : [] }
	function notificationBody(rows) {
		const kind = selectBPReminderDevice(rows).kind
		return text(kind === 'watch' ? '健康提醒手表通知' : kind === 'cuff' ? '健康提醒血压计通知' : '健康提醒血压到点提示')
	}
	async function eligible(event, saved) {
		if (cancelledDay === event.date || event.date !== localReminderDate(new Date())) return false
		const dashboard = await limited(saved.dashboard())
		const checks = dashboard.checks.bp || {}, flat = Object.keys(checks)
		if (checks['day|' + event.date] && checks['day|' + event.date].completed) return false
		const weekday = (new Date().getDay() + 6) % 7 + 1
		return event.itemIds.some(id => dashboard.bp.some(row => row.enabled && row.id === id && row.times.includes(event.time) && row.weekdays.includes(weekday)) &&
			!flat.some(key => key.startsWith(event.date + '|' + event.time + '|') && key.split('|').slice(2).includes(id) && checks[key].completed))
	}
	async function show(event) {
		const owner = account(), captured = accountStamp(owner), version = generation, saved = store()
		const current = () => isActive() && version === generation && captured === accountStamp(account()) && saved.isCurrent() && cancelledDay !== event.date
		if (!owner.token || !current()) return
		// A notification tap may arrive after its schedule was disabled or the day was completed.
		let canPrompt = true
		try { canPrompt = await eligible(event, saved) } catch (error) { /* Native reminder still alerts offline; commands require fresh verification below. */ }
		if (!canPrompt || !current()) return
		let rows
		try { rows = await devices() } catch (error) { rows = cachedRows() }
		if (!current()) return
		const selected = selectBPReminderDevice(rows), binding = bindingStamp(), watch = selected.watch
		const seenKey = 'bp_reminder_prompt_seen', seen = uni.getStorageSync(seenKey) || {}
		const scope = getDeviceBindingContext().scope
		const key = event.action === 'openBP' ? event.id : event.date + '|' + event.time + '|' + Math.floor(Number(event.at) / 60000)
		if (seen.scope === scope && (seen.ids || []).includes(key)) return
		uni.setStorageSync(seenKey, { scope, ids: [...(seen.scope === scope ? seen.ids || [] : []), key].slice(-100) })
		const content = selected.kind === 'watch' ? text('健康提醒手表测量确认') + '\n' + text('测量时请保持安静手表与心脏同高五指张开不要压迫胸口') : notificationBody(rows)
		const answer = await new Promise(resolve => uni.showModal({ title: text('健康提醒血压页面标题'), content,
			showCancel: selected.kind === 'watch', confirmText: text(selected.kind === 'watch' ? '健康提醒立即测量' : '确定'), cancelText: text('取消'), success: resolve, fail: () => resolve({}) }))
		if (!answer.confirm || !watch || !current()) return
		try {
			if (binding !== bindingStamp()) throw new Error('健康提醒绑定已变化')
			const latest = await devices()
			if (!current()) return
			const target = latest.find(row => sameWatch(row, watch))
			if (!target || binding !== bindingStamp()) throw new Error('健康提醒绑定已变化')
			if (!await eligible(event, saved) || !current()) return
			await startBPReminderWatch(target, () => current() && binding === bindingStamp())
			if (current()) uni.showToast({ title: text('开始测量'), icon: 'none' })
		} catch (error) {
			if (current()) uni.showToast({ title: text(['健康提醒绑定已变化', '健康提醒请连接手表', '健康提醒手表正在测量', '测量发送失败请检查设备'].includes(error.message) ? error.message : '健康提醒设备核对失败'), icon: 'none', duration: 2500 })
		}
	}
	return {
		async decorate(rows) {
			let bound
			try { bound = rows.some(row => row.enabled) ? await devices() : [] } catch (error) { bound = cachedRows() }
			return rows.map(row => ({ ...row, notificationBody: notificationBody(bound) }))
		},
		receive(events) {
			if (!isActive()) return
			const completed = events.filter(e => e.kind === 'bp' && ['completed', 'measured'].includes(e.action))
			const opened = new Set(events.filter(e => e.action === 'openBP').map(e => e.date + '|' + e.time))
			for (const event of events) {
				if (event.kind !== 'bp' || !['reminded', 'openBP'].includes(event.action) || !Array.isArray(event.itemIds) || pending.has(event.id)) continue
				if (completed.some(e => e.date === event.date)) continue
				if (event.action === 'reminded' && (opened.has(event.date + '|' + event.time) || Date.now() - Number(event.at) > 120000 || Number(event.at) > Date.now())) continue
				pending.add(event.id)
				const version = generation
				jobs = jobs.catch(() => {}).then(() => version === generation && show(event)).catch(() => {}).finally(() => pending.delete(event.id))
			}
			return jobs
		},
		cancelDay(at) { cancelledDay = localReminderDate(new Date(at)) },
		reset() { generation++; cancelledDay = ''; cached = null; pending.clear() }
	}
}
