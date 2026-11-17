// 与 1.1.0 示例一致：逐帧串行识别，连续三次一致才接受候选。
export function createReadingStabilizer({ requiredMatches = 3, maxGapMs = 8000 } = {}) {
	let key = null, count = 0, lastAt = 0
	const reset = () => { key = null; count = 0; lastAt = 0 }
	return {
		reset,
		push(result, at = Date.now()) {
			const r = result && result.readings
			if (!r || result.recognitionStatus !== 'recognized' ||
				![r.systolic, r.diastolic, r.pulse].every(value => Number.isInteger(value) && value > 0) ||
				r.systolic <= r.diastolic) {
				reset()
				return { stable: false, count: 0 }
			}
			// 单位或来源改变也重新计数，避免把不同含义的读数当成同一结果。
			const next = [r.systolic, r.diastolic, r.pulse, result.unit, result.unitStatus, result.unitSource].join('/')
			count = next === key && at >= lastAt && at - lastAt <= maxGapMs ? count + 1 : 1
			key = next
			lastAt = at
			return { stable: count >= requiredMatches, count, result }
		}
	}
}
