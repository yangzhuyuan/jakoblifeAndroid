import languageMessages from './language.js'
import {
	resolveAppLocale
} from './appLocale.js'
import {
	APP_IP_CN,
	APP_IP_US,
	URL_APP_IP_STORAGE_KEY
} from './appBaseHosts.js'

// 邀请接口跟随 appBaseHosts.js 的中国区 / 美区地址；各环境需部署对应的邀请服务。
const normalizeOrigin = value => String(value || '').replace(/\/+$/, '')
// 仅中国区配置为 QA 地址时，开启消息分类栏、邀请轮询和“我的”邀请红点。
export const HEALTH_INVITATION_MESSAGES_ENABLED = normalizeOrigin(APP_IP_CN) === 'https://jakoblife-qa.jakob-techs.com'

export const INVITATION_BASE_BY_ENV = {
	[normalizeOrigin(APP_IP_CN)]: normalizeOrigin(APP_IP_CN),
	[normalizeOrigin(APP_IP_US)]: normalizeOrigin(APP_IP_US)
}
export function invitationRequest(businessOrigin, path, method = 'GET', data = {}) {
	const origin = normalizeOrigin(businessOrigin)
	const base = origin && Object.prototype.hasOwnProperty.call(INVITATION_BASE_BY_ENV, origin) ?
		INVITATION_BASE_BY_ENV[origin] : ''
	const token = uni.getStorageSync('token'),
		id = String(uni.getStorageSync('userid') || '')
	if (!base) return Promise.reject(new Error('invitationEnvironmentMismatch'))
	if (!token || !id) return Promise.reject(new Error('sessionExpired'))
	return new Promise((resolve, reject) => {
		uni.request({
			url: base + '/management-api/invitations' + path,
			method,
			data,
			timeout: 15000,
			header: {
				Authorization: 'Bearer ' + token,
				'content-type': 'application/json',
				'X-Jakoblife-Api-Origin': origin
			},
			success(response) {
				// console.log('invitationRequest response', base + '/management-api/invitations' + path)
				// console.log('invitationRequest response', response)
				const activeOrigin = normalizeOrigin(uni.getStorageSync(URL_APP_IP_STORAGE_KEY))
				if (uni.getStorageSync('token') !== token || String(uni.getStorageSync('userid') ||
						'') !== id || activeOrigin && activeOrigin !== origin) return reject(new Error(
					'staleRequest'))
				const body = response.data
				if (response.statusCode === 401 || Number(body && body.code) === 401) return reject(
					new Error('sessionExpired'))
				if (response.statusCode >= 200 && response.statusCode < 300 && body && Number(body
						.code) === 200) return resolve(body.data)
				const key = body && body.msg
				reject(new Error(typeof key === 'string' &&
					/^(invitation[A-Z]|sessionExpired$|staleRequest$)/.test(key) &&
					Object.prototype.hasOwnProperty.call(languageMessages['en-US'], key) ? key :
					'invitationServiceUnavailable'))
			},
			fail() {
				reject(new Error('invitationServiceUnavailable'))
			}
		})
	})
}
// 按手机本地时间显示到秒，避免部分 App 引擎的 toLocaleString 返回英文星期和时区。
export function formatInvitationTime(value) {
	if (value == null || value === '') return '--'
	let date
	if (typeof value === 'number' || typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value)) {
		const timestamp = Number(value)
		date = new Date(Math.abs(timestamp) < 1e11 ? timestamp * 1000 : timestamp)
	} else if (typeof value === 'string') {
		const local = value.match(
			/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.\d+)?)?)?$/)
		if (local) {
			const parts = local.slice(1).map(part => Number(part || 0))
			date = new Date(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5])
			if (date.getFullYear() !== parts[0] || date.getMonth() + 1 !== parts[1] || date.getDate() !== parts[2] ||
				date.getHours() !== parts[3] || date.getMinutes() !== parts[4] || date.getSeconds() !== parts[5])
				return '--'
		} else date = new Date(value)
	} else if (value instanceof Date) date = value
	else return '--'
	if (!Number.isFinite(date.getTime())) return '--'
	const pad = number => String(number).padStart(2, '0')
	return String(date.getFullYear()).padStart(4, '0') + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
		' ' + pad(date.getHours()) + ':' + pad(date.getMinutes()) + ':' + pad(date.getSeconds())
}

// 本机清除仅隐藏当天的邀请；按账号、环境隔离，不调用接受/拒绝接口。
function invitationMessageStorageKey(origin, user) {
	// 旧版未记录清除日期，不能继续沿用其按邀请有效期隐藏的记录。
	return 'health-invitation-messages:hidden:v2:' + encodeURIComponent(normalizeOrigin(origin)) + ':' +
		encodeURIComponent(String(user || ''))
}

function invitationMessageDay() {
	const now = new Date()
	return [now.getFullYear(), now.getMonth() + 1, now.getDate()].join('-')
}

function hiddenInvitationMessages(origin, user, today = invitationMessageDay()) {
	const saved = uni.getStorageSync(invitationMessageStorageKey(origin, user))
	return Array.isArray(saved) ? saved.filter(item => item && typeof item.id === 'string' && item.hiddenOn === today) : []
}
export function clearHealthInvitationMessages(origin, messages) {
	const normalized = normalizeOrigin(origin)
	const user = String(uni.getStorageSync('userid') || '')
	if (!normalized || !Object.prototype.hasOwnProperty.call(INVITATION_BASE_BY_ENV, normalized)) throw new Error(
		'invitationEnvironmentMismatch')
	if (!uni.getStorageSync('token') || !user) throw new Error('sessionExpired')
	const activeOrigin = normalizeOrigin(uni.getStorageSync(URL_APP_IP_STORAGE_KEY))
	if (activeOrigin && activeOrigin !== normalized) throw new Error('staleRequest')
	const selected = messages.filter(item => item.invitationKind === 'health-access' && item.id != null)
	if (selected.some(item => item.inviteeId != null && String(item.inviteeId) !== user)) throw new Error(
		'staleRequest')
	const today = invitationMessageDay()
	const hidden = new Map(hiddenInvitationMessages(normalized, user, today).map(item => [item.id, item]))
	for (const item of selected) {
		const id = String(item.id)
		hidden.set(id, {
			id,
			hiddenOn: today
		})
	}
	uni.setStorageSync(invitationMessageStorageKey(normalized, user), Array.from(hidden.values()))
	return selected.map(item => String(item.id))
}

export const listHealthInvitations = origin => {
	const user = String(uni.getStorageSync('userid') || '')
	return invitationRequest(origin, '/pending').then(rows => {
		if (!Array.isArray(rows)) throw new Error('invitationServiceUnavailable')
		const hidden = new Set(hiddenInvitationMessages(origin, user).map(item => item.id))
		return rows.filter(item => !hidden.has(String(item.id))).map(item => ({
			...item,
			invitationKind: 'health-access',
			shareName: item.inviterName,
			shareAvatar: '',
			sharePhone: item.inviterAccount,
			shareTime: formatInvitationTime(item.createdAt)
		}))
	})
}
export const getHealthInvitation = (origin, id) => invitationRequest(origin, '/' + encodeURIComponent(id))
export const respondHealthInvitation = (origin, id, accepted, metrics = []) => invitationRequest(origin, '/' +
	encodeURIComponent(id) + '/respond', 'POST', {
		accepted,
		...(accepted ? {
			metrics
		} : {})
	})
export function invitationText(locale, key, params = {}) {
	const fallback = languageMessages['en-US']
	const dictionary = languageMessages[resolveAppLocale(locale)] || fallback
	const text = dictionary[key] || fallback[key] || fallback.invitationServiceUnavailable
	return text.replace(/\{(\w+)\}/g, (_, name) => params[name] == null ? '' : String(params[name]))
}
