// 会话放在普通 JS 中，取消、卸载和重扫后忽略旧原生回调。
export function createLiveController(reader, onState) {
	let epoch = 0
	let disposed = false
	let requestId = null
	let busy = false
	return {
		start(defaultPressureUnit = null, locale = '') {
			if (disposed || busy) return false
			const token = ++epoch
			const id = 'live-' + Date.now() + '-' + token
			requestId = id
			busy = true
			onState({ type: 'opening' })
			if (disposed || token !== epoch || !busy) return false
			try {
				reader.startLiveScan({ requestId: id, defaultPressureUnit, locale }, result => {
					if (disposed || token !== epoch || !busy) return
					if (result.requestId && result.requestId !== id) return
					if (result.phase && result.phase !== 'complete') return
					busy = false
					requestId = null
					onState({
						type: result.errorCode === 'E_CANCELLED' ? 'cancelled' :
							result.recognitionStatus === 'recognized' ? 'recognized' : 'error',
						result
					})
				})
			} catch (error) {
				if (disposed || token !== epoch || !busy) return false
				busy = false
				requestId = null
				onState({ type: 'error', message: error.message })
				return false
			}
			return true
		},
		cancel() {
			const id = requestId
			++epoch
			requestId = null
			busy = false
			if (id) {
				try { reader.cancelLiveScan(id) } catch (error) {}
			}
		},
		dispose() {
			disposed = true
			this.cancel()
		},
		get busy() { return busy }
	}
}
