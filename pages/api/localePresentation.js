// Apply text direction to Arabic pages only. Device images and chart data are
// not mirrored; the root class also scopes all Arabic-specific CSS.
export default {
	computed: {
		$isAddedLocale() {
			return !!this.$i18n && (this.$i18n.locale === 'ar' || this.$i18n.locale === 'es')
		}
	},
	methods: {
		$localeText(key, existingText) {
			return this.$isAddedLocale ? this.$t(key) : existingText
		}
	},
	beforeCreate() {
		if (this.mpType !== 'page' && this.$options.mpType !== 'page') return
		const render = this.$options.render
		if (typeof render !== 'function') return
		const originalData = new WeakMap()
		this.$options.render = function(...args) {
			const vnode = render.apply(this, args)
			if (vnode && originalData.has(vnode)) vnode.data = originalData.get(vnode)
			if (vnode && this.$i18n && this.$i18n.locale === 'ar') {
				originalData.set(vnode, vnode.data)
				vnode.data = { ...vnode.data }
				vnode.data.staticClass = `${vnode.data.staticClass || ''} app-locale-ar`
			}
			return vnode
		}
	}
}
