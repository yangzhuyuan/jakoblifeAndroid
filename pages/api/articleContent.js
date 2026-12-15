import { resolveAppLocale } from './appLocale.js'

// rich-text parses its own nodes; keep Arabic direction inside the HTML so it
// does not depend on the page root class or CMS editor classes being inherited.
export function formatLocalizedArticleContent(html, locale = uni.getLocale()) {
	if (!html || typeof html !== 'string' || resolveAppLocale(locale) !== 'ar') return html
	return '<div style="direction:rtl;text-align:right;max-width:100%;word-wrap:break-word;overflow-wrap:anywhere;">' + html + '</div>'
}
