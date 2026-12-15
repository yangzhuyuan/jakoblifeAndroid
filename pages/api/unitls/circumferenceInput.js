import WeightConverter from './weightConverter.js'

export const CIRCUMFERENCE_INPUTS = {
	xiongwei: '请输入胸围',
	yaowei: '请输入腰围',
	tunwei: '请输入臀围',
	shangtunwei: '请输入上臂围',
	datuiwei: '请输入大腿围',
	xiaotuiwei: '请输入小腿围'
}
const rulerFields = ['xw_value', 'yw_value', 'tw_value', 'stw_value', 'dtw_value', 'xtw_value']
const manualFields = Object.keys(CIRCUMFERENCE_INPUTS)
const defaultCm = 100

// 100 和 100.1 cm 都显示为 39.4 inch，每个输入框和滑尺要单独保留来源。
export function readCircumferenceCm(page, field) {
	const value = page[field]
	if (page.circumferenceUnit !== 'inch' || value == null || value === '') return value
	const original = page.circumferenceSourceCm[field]
	if (original != null && WeightConverter.cmToInch(original) === Number(value)) return original
	delete page.circumferenceSourceCm[field]
	return WeightConverter.inchToCm(value)
}

export function switchCircumferenceInputs(page, nextUnit) {
	const sources = {}
	for (const field of [...manualFields, ...rulerFields]) {
		const value = page[field]
		if (value == null || value === '' || !Number.isFinite(Number(value))) continue
		if (nextUnit === 'inch') {
			sources[field] = Number(value)
			page[field] = WeightConverter.cmToInch(value)
		} else {
			page[field] = readCircumferenceCm(page, field)
		}
	}
	page.circumferenceSourceCm = sources
}

export function initCircumferenceRulers(page) {
	for (const field of rulerFields) {
		let value = page[field]
		if (value == null || value === '') {
			page.circumferenceSourceCm[field] = defaultCm
			value = page.circumferenceUnit === 'inch' ? WeightConverter.cmToInch(defaultCm) : defaultCm
		}
		page[field] = (page.circumferenceRulerValue(value) / 10).toFixed(1)
	}
}

export function clearManualCircumferences(page) {
	for (const field of manualFields) {
		page[field] = ''
		delete page.circumferenceSourceCm[field]
	}
}
