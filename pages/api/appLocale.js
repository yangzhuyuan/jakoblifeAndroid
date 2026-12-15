// Keep the existing system-language behavior; only add Arabic and Spanish.
export function resolveAppLocale(value) {
	const locale = String(value || '').replace(/_/g, '-').toLowerCase()
	if (/^ar(?:-|$)/.test(locale)) return 'ar'
	if (/^es(?:-|$)/.test(locale)) return 'es'
	if (/^zh(?:-|$)/.test(locale)) return 'zh-CN'
	return 'en-US'
}

export function getAppLocale() {
	return resolveAppLocale(uni.getLocale())
}

export function localizedBanner(kind, locale) {
	const language = resolveAppLocale(locale)
	const suffix = language === 'zh-CN' ? 'zh' : language === 'en-US' ? 'en' : language
	if (kind === 'shop') {
		return `/static/image/jakoblife-shop-banner-${suffix}.${suffix === 'ar' || suffix === 'es' ? 'png' : 'jpg'}`
	}
	return `/static/image/bp-monitor-compatibility-${suffix}-hd.png`
}
