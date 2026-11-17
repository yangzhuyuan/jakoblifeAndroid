// 血压照片识别和手动输入共用的第三方设备，不覆盖真实设备的 deviceSn 缓存。
const pendingBPReaderDevices = new Map()

export function isBPReaderDeviceSn(deviceSn) {
	return /^10005[0-9]+CARM$/.test(String(deviceSn || ''))
}

// 第三方记录用于拍照/手动血压上报，不能作为实体设备参与蓝牙、手表或保活逻辑。
export function excludeBPReaderDevices(rows) {
	return Array.isArray(rows) ? rows.filter(row => row && !isBPReaderDeviceSn(row.deviceSn)) : rows
}

// 清理旧版本可能混入的实体设备缓存，保留按账号保存的第三方 SN 和绑定记录。
export function clearBPReaderHardwareCache(storage) {
	const rows = storage.getStorageSync('lixianlist')
	const readerRows = Array.isArray(rows) ? rows.filter(row => row && isBPReaderDeviceSn(row.deviceSn)) : []
	const readerMacs = new Set(readerRows.map(row => String(row.mac || '').trim().toUpperCase()).filter(Boolean))
	if (readerRows.length) storage.setStorageSync('lixianlist', excludeBPReaderDevices(rows))
	for (const key of ['deviceSn', 'BPW1deviceSn', 'BPW6deviceSn', 'ECGdeviceSn']) {
		if (isBPReaderDeviceSn(storage.getStorageSync(key))) storage.removeStorageSync(key)
	}
	for (const key of ['deviceList', 'devicdsdmac', 'devicdsdmac1']) {
		const list = storage.getStorageSync(key)
		if (!Array.isArray(list)) continue
		const filtered = list.filter(mac => !readerMacs.has(String(mac || '').trim().toUpperCase()))
		if (filtered.length !== list.length) storage.setStorageSync(key, filtered)
	}
	for (const [key, flag] of [
			['xueyadata', 'xueyadatatype'],
			['tizhidata', 'tizhidatatype']
		]) {
		const pending = storage.getStorageSync(key)
		if (pending && isBPReaderDeviceSn(pending.deviceSn)) {
			storage.removeStorageSync(key)
			storage.removeStorageSync(flag)
		}
	}
}

function deviceCacheKey(baseUrl, userId) {
	return 'bp_reader_device:' + baseUrl + ':' + userId
}

export function getBPReaderDeviceSn({
	baseUrl,
	storage
}) {
	const userId = storage.getStorageSync('userid')
	if (!userId) return ''
	const device = storage.getStorageSync(deviceCacheKey(baseUrl, userId))
	return device && device.deviceSn || ''
}

function generateDevice() {
	let deviceSn = '10005'
	for (let i = 0; i < 11; i++) deviceSn += Math.floor(Math.random() * 10)
	deviceSn += 'CARM'
	const bytes = Array.from({
		length: 6
	}, () => Math.floor(Math.random() * 256))
	// 使用本地管理的单播 MAC，作为照片识别设备的固定标识。
	bytes[0] = (bytes[0] & 0xFC) | 0x02
	const mac = bytes.map(value => value.toString(16).padStart(2, '0').toUpperCase()).join(':')
	return {
		deviceSn,
		mac,
		registered: false,
		bound: false
	}
}

function normalizeDeviceMac(mac) {
	const value = String(mac || '').trim().toUpperCase().replace(/-/g, ':')
	if (/^[0-9A-F]{12}$/.test(value)) return value.match(/.{2}/g).join(':')
	return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(value) ? value : ''
}

function validateDevice(device) {
	// 已绑定的服务端记录没有有效 MAC 时仍可复用 SN；不会凭空另造 MAC。
	const missingBoundMac = device.registered === true && device.bound === true && device.mac === ''
	if (!isBPReaderDeviceSn(device.deviceSn) ||
		(!missingBoundMac && !/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(device.mac)) ||
		typeof device.registered !== 'boolean') throw new Error('Invalid BP reader device cache')
}

function registrationResponsePreview(response) {
	try {
		// 保留返回结构用于排查业务错误，不记录响应中可能包含的凭据。
		const preview = JSON.stringify(response, (key, value) =>
			/token|authorization|password|secret|cookie/i.test(key) ? '[REDACTED]' : value)
		return preview === undefined ? String(response) : preview.slice(0, 2000)
	} catch (error) {
		return '[Unserializable response]'
	}
}

export function createBPReaderDevice({
	baseUrl,
	registerUrl,
	bindUrl,
	queryDevicesUrl,
	post,
	storage
}) {
	const token = storage.getStorageSync('token')
	const userId = storage.getStorageSync('userid')
	const cacheKey = deviceCacheKey(baseUrl, userId)
	const headers = {
		Authorization: 'Bearer ' + token,
		'content-type': 'application/json;charset=UTF-8'
	}

	function assertAccount() {
		if (!token || !userId || token !== storage.getStorageSync('token') || userId !== storage.getStorageSync(
				'userid')) {
			throw new Error('BP reader account changed')
		}
	}

	function getOrCreateDevice() {
		assertAccount()
		let device = storage.getStorageSync(cacheKey)
		if (!device) {
			device = generateDevice()
			// 先保存再请求，登记失败或页面重开也不能换号。
			storage.setStorageSync(cacheKey, device)
		}
		// 兼容上一版尚未绑定的纯数字标识，只替换末四位一次。
		if (/^10005\d{15}$/.test(device.deviceSn)) {
			device = {
				...device,
				deviceSn: device.deviceSn.slice(0, -4) + 'CARM',
				registered: false,
				bound: false
			}
			storage.setStorageSync(cacheKey, device)
		}
		validateDevice(device)
		return device
	}

	function assertDevice(device) {
		assertAccount()
		const cached = storage.getStorageSync(cacheKey)
		if (!cached || cached.deviceSn !== device.deviceSn || cached.mac !== device.mac) {
			throw new Error('BP reader device changed')
		}
	}

	async function register(device) {
		// 与原 jakoblife_fat_scale 调用保持一致：设备登记只带 JSON 请求头。
		// 登录 Token 用于账号设备查询/绑定，不复用到这个设备端接口。
		const requestData = {
			deviceSn: device.deviceSn,
			mac: device.mac,
			deviceTypeId: '1',
			deviceModel: "ZK-B872",
			slaveData: {},
			time: Math.floor(Date.now() / 1000)
		}
		const response = await post(baseUrl + registerUrl, requestData, {
			'content-type': 'application/json;charset=UTF-8'
		})
		// 退出或切换账号后，不让旧请求把缓存写回，也不继续上报。
		assertDevice(device)
		if (!response || response.code !== 200) {
			const code = response && (response.code != null ? response.code : response.status)
			const serverMessage = response && (response.msg || response.message || response.error) || ''
			const message = serverMessage ||
				(typeof response === 'string' && response ? response.slice(0, 500) :
					(code != null ? 'Server returned a failure code without an error message' :
						'Response is missing a result code and error message'))
			console.warn('[BPReader] device registration rejected', {
				url: baseUrl + registerUrl,
				deviceSn: device.deviceSn,
				code,
				codeType: typeof code,
				message,
				request: requestData,
				responsePreview: registrationResponsePreview(response)
			})
			const error = new Error('Unable to register BP reader device: code=' + String(code) + ', ' + message)
			error.code = code
			error.operation = 'registerBPReaderDevice'
			error.serverMessage = serverMessage
			throw error
		}
		const registered = {
			...device,
			registered: true
		}
		storage.setStorageSync(cacheKey, registered)
		return registered
	}

	async function queryDevices() {
		if (!queryDevicesUrl) throw new Error('Missing BP reader device query URL')
		const response = await post(baseUrl + queryDevicesUrl, {}, headers)
		assertAccount()
		if (!response || response.code !== 200 || !Array.isArray(response.rows)) {
			throw new Error('Unable to load BP reader devices')
		}
		return response.rows
	}

	async function prepareDevice() {
		// 必须先查询账号绑定列表。查询失败不能当作“没有设备”生成新号码。
		const rows = await queryDevices()
		assertAccount()
		const remote = rows.filter(row => row && isBPReaderDeviceSn(row.deviceSn))
			.sort((a, b) => a.deviceSn < b.deviceSn ? -1 : a.deviceSn > b.deviceSn ? 1 : 0)[0]
		if (remote) {
			// 旧版本若已产生多条记录，各手机按同一顺序选择，避免返回顺序造成换号。
			const cached = storage.getStorageSync(cacheKey)
			const device = {
				deviceSn: remote.deviceSn,
				mac: normalizeDeviceMac(remote.mac) || (cached && cached.deviceSn === remote.deviceSn ?
					normalizeDeviceMac(cached.mac) : ''),
				registered: true,
				bound: true
			}
			validateDevice(device)
			storage.setStorageSync(cacheKey, device)
			return device
		}

		let device = {
			...getOrCreateDevice(),
			bound: false
		}
		validateDevice(device)
		storage.setStorageSync(cacheKey, device)
		if (!device.registered) device = await register(device)
		try {
			const response = await post(baseUrl + bindUrl, {
				deviceSn: device.deviceSn,
				mac: device.mac
			}, {
				...headers,
				'content-type': 'application/x-www-form-urlencoded'
			})
			if (!response || response.code !== 200) throw new Error('Unable to bind BP reader device')
		} catch (error) {
			assertDevice(device)
			// 绑定已成功但回包丢失时，以服务端绑定列表确认。
			if (!(await queryDevices()).some(row => row && row.deviceSn === device.deviceSn)) throw error
		}
		assertDevice(device)
		const bound = {
			...device,
			bound: true
		}
		storage.setStorageSync(cacheKey, bound)
		return bound
	}

	return {
		assertAccount,
		async ensureBound() {
			assertAccount()
			// 页面初始化、手动提交和扫描提交共用整条查询/登记/绑定流程。
			let pending = pendingBPReaderDevices.get(cacheKey)
			if (!pending || pending.token !== token) {
				pending = {
					token,
					promise: prepareDevice()
				}
				pendingBPReaderDevices.set(cacheKey, pending)
			}
			try {
				const device = await pending.promise
				assertDevice(device)
				return device
			} finally {
				if (pendingBPReaderDevices.get(cacheKey) === pending) pendingBPReaderDevices.delete(cacheKey)
			}
		}
	}
}

// 只在确认注销账号时调用；普通设备列表禁止解绑第三方设备。
export async function unbindBPReaderDevicesForAccount({
	baseUrl,
	queryDevicesUrl,
	unbindUrl,
	post,
	storage
}) {
	const token = storage.getStorageSync('token')
	const userId = storage.getStorageSync('userid')
	const assertAccount = () => {
		if (!token || !userId || token !== storage.getStorageSync('token') || userId !== storage.getStorageSync(
				'userid')) {
			throw new Error('BP reader account changed')
		}
	}
	assertAccount()
	// 先收尾已发出的初始化请求，防止设备在注销查询之后才绑定成功。
	const cacheKey = deviceCacheKey(baseUrl, userId)
	const pending = pendingBPReaderDevices.get(cacheKey)
	if (pending && pending.token === token) await pending.promise.catch(() => {})
	assertAccount()
	const headers = {
		Authorization: 'Bearer ' + token,
		'content-type': 'application/x-www-form-urlencoded'
	}
	const response = await post(baseUrl + queryDevicesUrl, {}, headers)
	assertAccount()
	if (!response || response.code !== 200 || !Array.isArray(response.rows)) throw new Error(
		'Unable to load BP reader devices')
	const serials = [...new Set(response.rows.filter(row => row && isBPReaderDeviceSn(row.deviceSn)).map(row => row
		.deviceSn))]
	for (const deviceSn of serials) {
		assertAccount()
		const result = await post(baseUrl + unbindUrl, {
			deviceSn
		}, headers)
		assertAccount()
		if (!result || result.code !== 200) throw new Error('Unable to unbind BP reader device')
		const key = deviceCacheKey(baseUrl, userId)
		const cached = storage.getStorageSync(key)
		if (cached && cached.deviceSn === deviceSn) storage.setStorageSync(key, {
			...cached,
			bound: false
		})
	}
}