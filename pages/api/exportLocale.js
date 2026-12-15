import { resolveAppLocale } from './appLocale.js'

// Keep legacy Chinese/English headers, columns, units and exported data unchanged.
export function localizeExportHeader(html, translate, locale = uni.getLocale()) {
	const language = resolveAppLocale(locale)
	if (language !== 'ar' && language !== 'es') return html
	const labels = {
		'Date': '日期', 'Equipment model': '设备型号', 'Model number': '设备型号',
		'Equipment sn': '设备sn', 'Average SBP': '平均收缩压', 'Average DBP': '平均舒张压',
		'Average Pulse': '平均脉搏', 'Time': '时间', 'SBP': '收缩压', 'DBP': '舒张压',
		'Pulse': '脉搏', 'Average SpO2': '平均血氧', 'SpO2': '血氧',
		'Average weight': '平均体重', 'Average BMI': '平均BMI', 'Weight': '体重'
	}
	return html.replace(/(<td\b[^>]*>)([^<]*)(<\/td>)/gi, (cell, open, text, close) => {
		const [label, unit] = text.split('/')
		if (!labels[label]) return cell
		const value = String(translate(labels[label])).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
		return open + value + (unit ? '/' + unit : '') + close
	})
}
