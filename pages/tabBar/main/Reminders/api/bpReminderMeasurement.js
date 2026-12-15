import { excludeBPReaderDevices } from '../../../../api/bpReaderDevice.js'
import { getDeviceBindingContext } from '../../../../api/deviceBindingState.js'
import { localReminderDate } from './healthReminders.js'
import { HEALTH_REMINDER_CHECKS_UPDATED, readReminderCheckOverlay } from './healthReminderPending.js'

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
	if (!host || !watch || Number(String(watch.deviceModelId) === '30001' ? host.acktypes6 : host.acktypes) !== 1) return ''
	return boundWatchId(watch, host)
}

function boundWatchId(watch, host) {
	if (!host || !watch || !watch.deviceSn) return ''
	const six = String(watch.deviceModelId) === '30001'
	if (!watchModels.includes(String(watch.deviceModelId))) return ''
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
		const id = boundWatchId(watch, host)
		if (!host || measurementHost !== host || !id) throw new Error('健康提醒请连接手表')
		if (host.isEmotionMeasureBusySession() || host.shouldDeferBleReconnectForPpg() || host._bpReminderSending ||
			(host._bpReminderWatchSn === String(watch.deviceSn) && Date.now() - host._bpReminderStartedAt < 60000)) throw new Error('健康提醒手表正在测量')
		return id
	}
	const deviceId = requireReady(), six = String(watch.deviceModelId) === '30001'
	const serviceId = six ? '6E40FFF0-B5A3-F393-E0A9-E50E24DCCA9E' : '81EEA001-E735-49EC-8A11-7E32CAE1E14E'
	let connected
	try { connected = await limited(new Promise((resolve, reject) => uni.getConnectedBluetoothDevices({ services: [serviceId], success: resolve, fail: reject }))) }
	catch (error) { /* 系统连接列表可能漏报或暂时不可用，仍核对首页的同一手表连接状态。 */ }
	if (normalizedId(requireReady()) !== normalizedId(deviceId)) throw new Error('健康提醒请连接手表')
	const systemConnected = connected && Array.isArray(connected.devices) && connected.devices.some(row => normalizedId(row.deviceId) === normalizedId(deviceId))
	// 与首页一致，已就绪的绑定链路可直接尝试写入；列表漏报不等于断连，最终以 BLE 写入结果为准。
	if (!systemConnected && !connectedWatchId(watch, host)) throw new Error('健康提醒请连接手表')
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

// 血压和用药共用弹窗队列，避免同一时刻的提醒互相覆盖。
export function createBPReminderPrompts(vm, { account, store, isActive, dismiss, complete, followup }) {
	let jobs = Promise.resolve(), generation = 0, cached = null
	const pending = new Set()
	const deferred = new Map(), waitingForCheck = Symbol('waitingForCheck')
	let watchingChecks = false
	const text = key => vm.$t(key)
	const deliveryKey = event => event.kind + '|' + (event.notificationToken || event.id)
	function watchChecks() {
		if (deferred.size && !watchingChecks) { uni.$on(HEALTH_REMINDER_CHECKS_UPDATED, resumeDeferred); watchingChecks = true }
		else if (!deferred.size && watchingChecks) { uni.$off(HEALTH_REMINDER_CHECKS_UPDATED, resumeDeferred); watchingChecks = false }
	}
	function enqueue(event) {
		if (pending.has(event.id)) return
		pending.add(event.id)
		const version = generation
		jobs = jobs.catch(() => {}).then(() => version === generation && show(event)).catch(() => {}).finally(() => {
			pending.delete(event.id)
			resumeDeferred()
		})
	}
	function resumeDeferred() {
		for (const [key, value] of deferred) {
			if (value.version !== generation || value.captured !== accountStamp(account())) { deferred.delete(key); continue }
			const state = medicationCheckState(value.event)
			if (state === 'completed') { deferred.delete(key); continue }
			if (state === 'pending' || !isActive() || pending.has(value.event.id)) continue
			deferred.delete(key)
			// 只重试已经按时收到的弹窗，不重发系统通知、不写第二条提醒记录。
			enqueue(value.event)
		}
		watchChecks()
	}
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
		return vm.$t(kind === 'watch' ? '健康提醒手表通知' : kind === 'cuff' ? '健康提醒血压计通知' : '健康提醒血压到点提示')
	}
	function medicationCheckState(event) {
		if (event.kind !== 'medication' || !event.itemIds.length) return ''
		const checks = Object.values(readReminderCheckOverlay(vm)).filter(check => check.kind === 'medication' && check.completed &&
			check.date === event.date && check.time === event.time && check.itemIds.some(id => event.itemIds.includes(id)))
		if (!event.itemIds.every(id => checks.some(check => check.itemIds.includes(id)))) return ''
		// 正在保存不能当作已完成丢弃提醒；等待回退或成功后再处理。
		return checks.some(check => check.pending) ? 'pending' : 'completed'
	}
	async function eligible(event, saved) {
		const initial = medicationCheckState(event)
		if (initial) return initial === 'pending' ? waitingForCheck : false
		const extra = event.kind === 'medication' && Number(event.followupIndex) > 0
		if (extra) {
			if (Number(event.followupIndex) > 3 || !(await followup(event, 'status')).active) return false
		} else if (event.date !== localReminderDate(new Date())) return false
		let dashboard
		try { dashboard = await limited(saved.dashboard()) }
		catch (error) {
			const state = medicationCheckState(event)
			if (state) return state === 'pending' ? waitingForCheck : false
			if (extra) return true
			throw error
		}
		const state = medicationCheckState(event)
		if (state) return state === 'pending' ? waitingForCheck : false
		const checks = dashboard.checks[event.kind] || {}, flat = Object.keys(checks)
		const weekday = (new Date(extra ? event.scheduledAt : Date.now()).getDay() + 6) % 7 + 1
		return event.itemIds.some(id => dashboard[event.kind].some(row => row.enabled && row.id === id && row.times.includes(event.time) && row.weekdays.includes(weekday)) &&
			!flat.some(key => key.startsWith(event.date + '|' + event.time + '|') && key.split('|').slice(2).includes(id) && checks[key].completed))
	}
	async function show(event) {
		const owner = account(), captured = accountStamp(owner), version = generation, saved = store()
		const current = () => isActive() && version === generation && captured === accountStamp(account()) && saved.isCurrent()
		if (!owner.token || !current()) return
		// A notification tap may arrive after its schedule was disabled or this occurrence was completed.
		let canPrompt = true
		try { canPrompt = await eligible(event, saved) } catch (error) {
			if (Number(event.followupIndex) > 0) return
			/* Native reminder still alerts offline; commands require fresh verification below. */
		}
		if (!current()) return
		if (canPrompt === waitingForCheck) {
			deferred.set(deliveryKey(event), { event, captured, version })
			watchChecks()
			return
		}
		if (!canPrompt) return
		const medication = event.kind === 'medication'
		const extra = medication && Number(event.followupIndex) > 0
		let rows = []
		if (!medication) {
			try { rows = await devices() } catch (error) { rows = cachedRows() }
		}
		if (!current()) return
		const selected = selectBPReminderDevice(rows), binding = bindingStamp(), watch = selected.watch
		const seenKey = medication ? 'medication_reminder_prompt_seen' : 'bp_reminder_prompt_seen', seen = uni.getStorageSync(seenKey) || {}
		const scope = getDeviceBindingContext().scope
		const key = ['openBP', 'openMedication'].includes(event.action) ? event.id : event.date + '|' + event.time + '|' + Math.floor(Number(event.at) / 60000) + (medication ? '|' + [...event.itemIds].sort().join('|') : '')
		if (seen.scope === scope && (seen.ids || []).includes(key)) return
		uni.setStorageSync(seenKey, { scope, ids: [...(seen.scope === scope ? seen.ids || [] : []), key].slice(-100) })
		// vm 是页面实例：每次弹窗都通过 $t 读取当前语言，不缓存翻译或沿用通知里的旧文案。
		const content = extra ? vm.$t('健康提醒用药再次确认') : medication
			? vm.$t('健康提醒服用药物') + '\n' + vm.$t('健康提醒用药确认')
			: watch ? vm.$t('健康提醒手表测量确认') + '\n' + vm.$t('测量时请保持安静手表与心脏同高五指张开不要压迫胸口') : notificationBody(rows)
		const answer = await new Promise(resolve => uni.showModal({
			title: medication ? vm.$t('健康提醒用药标题') : vm.$t('健康提醒血压页面标题'), content,
			showCancel: true,
			confirmText: medication ? vm.$t('确定') : watch ? vm.$t('健康提醒立即测量') : vm.$t('确定'),
			cancelText: extra ? vm.$t('健康提醒暂不提示') : watch ? vm.$t('取消') : vm.$t('健康提醒忽略'), success: resolve, fail: () => resolve({}) }))
		// 用户已处理弹窗：立即移除本次系统通知以停止声音，不等待云端同步。
		if ((answer.confirm || answer.cancel) && current()) {
			try { await dismiss(event) }
			catch (error) { console.warn('[health-reminder] Failed to dismiss delivered alert', error) }
		}
		let confirmed = answer.confirm === true
		if (answer.cancel && medication && current()) {
			if (!extra) {
				const choice = await new Promise(resolve => uni.showModal({
					title: vm.$t('健康提醒用药标题'), content: vm.$t('健康提醒未确认用药不评估'),
					showCancel: true, confirmText: vm.$t('健康提醒确认忽略'), cancelText: vm.$t('健康提醒取消忽略'),
					success: resolve, fail: () => resolve({}) }))
				if (!current()) return
				// Cancelling ignore is an explicit dose confirmation; reuse the normal
				// eligibility check and save path below, including native follow-up cleanup.
				confirmed = choice.cancel === true
				if (!confirmed) {
					if (choice.confirm) try { await followup(event, 'start') }
					catch (error) { if (current()) uni.showToast({ title: vm.$t('健康提醒追加提醒失败'), icon: 'none' }) }
					return
				}
			} else {
				try {
					const choice = await new Promise(resolve => uni.showModal({
						title: vm.$t('健康提醒用药标题'), content: vm.$t('健康提醒未确认用药不评估') + '\n' + vm.$t('健康提醒停止用药提示确认'),
						showCancel: true, confirmText: vm.$t('健康提醒仅本次'), cancelText: vm.$t('健康提醒永不提示'),
						success: resolve, fail: () => resolve({}) }))
					// 三次追加通知已交由系统安排；仅本次不改变后续时间，也不重新计数。
					if (choice.cancel && current()) await followup(event, 'stop')
				} catch (error) {
					if (current()) uni.showToast({ title: vm.$t('健康提醒追加提醒失败'), icon: 'none' })
				}
				return
			}
		}
		if (!confirmed || !current()) return
		// 弹窗期间计划可能已取消或已勾选；确认后先核对，再独立保存勾选和执行手表测量。
		try { canPrompt = await eligible(event, saved) } catch (error) {
			if (extra) return
			/* 离线确认仍交给现有原生事件队列重试保存。 */
		}
		if (!canPrompt || canPrompt === waitingForCheck || !current()) return
		const completion = complete(event).catch(() => {
			if (current()) uni.showToast({ title: text('健康提醒记录失败'), icon: 'none' })
		})
		if (!watch) { await completion; return }
		try {
			if (binding !== bindingStamp()) throw new Error('健康提醒绑定已变化')
			const latest = await devices()
			if (!current()) return
			const target = latest.find(row => sameWatch(row, watch))
			if (!target || binding !== bindingStamp()) throw new Error('健康提醒绑定已变化')
			await startBPReminderWatch(target, () => current() && binding === bindingStamp())
			if (current()) uni.showToast({ title: text('开始测量'), icon: 'none' })
		} catch (error) {
			if (current()) uni.showToast({ title: text(['健康提醒绑定已变化', '健康提醒请连接手表', '健康提醒手表正在测量', '测量发送失败请检查设备'].includes(error.message) ? error.message : '健康提醒设备核对失败'), icon: 'none', duration: 2500 })
		} finally { await completion }
	}
	return {
		async decorate(rows) {
			let bound
			try { bound = rows.some(row => row.enabled) ? await devices() : [] } catch (error) { bound = cachedRows() }
			return rows.map(row => ({ ...row, notificationBody: notificationBody(bound) }))
		},
		receive(events) {
			if (!isActive()) return
			const completed = events.filter(e => e.action === 'completed')
			const isCompleted = event => completed.some(e => e.kind === event.kind && e.date === event.date && e.time === event.time && event.itemIds.every(id => (e.itemIds || []).includes(id)))
			for (const [key, value] of deferred) if (isCompleted(value.event)) deferred.delete(key)
			resumeDeferred()
			const opened = new Set(events.filter(e => ['openBP', 'openMedication'].includes(e.action)).map(e => e.kind + '|' + e.date + '|' + e.time))
			for (const event of events) {
				if (!['bp', 'medication'].includes(event.kind) || !(event.action === 'reminded' || event.kind === 'bp' && event.action === 'openBP' || event.kind === 'medication' && event.action === 'openMedication') || !Array.isArray(event.itemIds) || pending.has(event.id) || deferred.has(deliveryKey(event))) continue
				if (isCompleted(event)) continue
				if (event.action === 'reminded' && (opened.has(event.kind + '|' + event.date + '|' + event.time) || Date.now() - Number(event.at) > 120000 || Number(event.at) > Date.now())) continue
				enqueue(event)
			}
			return jobs
		},
		reset() { generation++; cached = null; pending.clear(); deferred.clear(); watchChecks() }
	}
}
