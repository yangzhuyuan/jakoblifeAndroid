// #ifdef APP-PLUS
// uni.getLocale() 可能返回框架回退的 en；仅为 Android 新增的 ar/es 读取系统语言。
let cachedSystemLanguage = ''

function readAndroidSystemLanguage() {
	const hasNativeOS = typeof plus !== 'undefined' && plus.os
	if (hasNativeOS) {
		if (String(plus.os.name).toLowerCase() !== 'android') return ''
		if (cachedSystemLanguage) return cachedSystemLanguage
		try {
			// 系统 Resources 不受 APP 自身英文配置影响。
			const resources = plus.android.invoke('android.content.res.Resources', 'getSystem')
			const configuration = plus.android.invoke(resources, 'getConfiguration')
			let locale
			try {
				const locales = plus.android.invoke(configuration, 'getLocales')
				locale = plus.android.invoke(locales, 'get', 0)
			} catch (e) {
				// Android 7 以下通过 configuration.locale 读取。
			}
			if (!locale) locale = plus.android.getAttribute(configuration, 'locale')
			const language = plus.android.invoke(locale, 'getLanguage')
			if (language) {
				cachedSystemLanguage = String(language)
				return cachedSystemLanguage
			}
		} catch (e) {
			// 旧基座或原生桥未就绪时，继续使用系统信息兜底。
		}
	}
	let info = {}
	try {
		info = uni.getSystemInfoSync() || {}
	} catch (e) {}
	if (!hasNativeOS && String(info.osName || info.platform).toLowerCase() !== 'android') return ''
	// 不缓存兜底值，允许原生桥就绪后重新读取。
	return String(info.osLanguage || (hasNativeOS && plus.os.language) || '')
}

if (typeof uni !== 'undefined' && typeof uni.getLocale === 'function') {
	const rawGetLocale = uni.getLocale.bind(uni)
	uni.getLocale = function() {
		const appLocale = rawGetLocale()
		if (!/^en(?:-|$)/i.test(String(appLocale || '').replace(/_/g, '-'))) return appLocale
		const systemLocale = readAndroidSystemLanguage().replace(/_/g, '-').toLowerCase()
		if (/^ar(?:-|$)/.test(systemLocale)) return 'ar'
		if (/^es(?:-|$)/.test(systemLocale)) return 'es'
		return appLocale
	}
}
// #endif
