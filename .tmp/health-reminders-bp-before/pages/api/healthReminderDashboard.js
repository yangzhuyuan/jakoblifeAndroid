import { createHealthReminderStore, reminderOccurrences, currentReminderOccurrence, HEALTH_REMINDERS_CHANGED } from './healthReminders.js'
import { healthReminderText, reminderDisplayTime } from './healthReminderText.js'
import { setMedicationReminderKeepAlive } from './reminderKeepAliveState.js'

export default {
	data() {
		return { healthDashboard: { medication: [], bp: [], checks: { medication: {}, bp: {} } },
			healthNow: Date.now(), healthLoading: false, healthLoadError: false, healthChecking: '' }
	},
	computed: {
		healthSlots() {
			return ['bp', 'medication'].flatMap(kind => reminderOccurrences(this.healthDashboard[kind], kind, this.healthNow))
		},
		healthHomeSlots() {
			return ['bp', 'medication'].map(kind => currentReminderOccurrence(this.healthSlots.filter(slot => slot.kind === kind), this.healthNow)).filter(Boolean)
		},
		healthUpcoming() { return this.healthSlots.slice().sort((a, b) => a.at - b.at).slice(0, 24) }
	},
	methods: {
		hrt(key) { return healthReminderText(this, key) },
		healthTime(time) { return reminderDisplayTime(this, time) },
		healthIsChecked(slot) {
			const record = this.healthDashboard.checks[slot.kind][slot.id]
			return !!(record && record.completed)
		},
		createHealthStore() {
			return createHealthReminderStore({ baseUrl: this.$url_APP_IP, get: (...args) => this.$get(...args), post: (...args) => this.$post(...args), storage: uni })
		},
		startHealthDashboard() {
			this._healthDisposed = false
			if (!this._healthChanged) {
				this._healthChanged = () => this.loadHealthDashboard()
				this._healthAwake = awake => {
					if (awake) { this.tickHealthClock(); this.loadHealthDashboard() }
					else clearTimeout(this._healthClock)
				}
				uni.$on(HEALTH_REMINDERS_CHANGED, this._healthChanged)
				uni.$on('APP_SCREEN_AWAKE', this._healthAwake)
			}
			this.tickHealthClock()
			return this.loadHealthDashboard()
		},
		stopHealthDashboard() {
			this._healthDisposed = true
			clearTimeout(this._healthClock)
			if (this._healthChanged) uni.$off(HEALTH_REMINDERS_CHANGED, this._healthChanged)
			if (this._healthAwake) uni.$off('APP_SCREEN_AWAKE', this._healthAwake)
			this._healthChanged = this._healthAwake = null
		},
		tickHealthClock() {
			clearTimeout(this._healthClock)
			this.healthNow = Date.now()
			if (!this._healthDisposed) this._healthClock = setTimeout(() => this.tickHealthClock(), 60000 - this.healthNow % 60000 + 20)
		},
		async loadHealthDashboard() {
			if (this._healthDisposed) return
			const store = this.createHealthStore(), baseUrl = this.$url_APP_IP
			const account = [uni.getStorageSync('token'), uni.getStorageSync('userid'), baseUrl].join('|')
			if (this._healthAccount !== account) {
				this._healthAccount = account
				this.healthDashboard = { medication: [], bp: [], checks: { medication: {}, bp: {} } }
				this.healthLoadError = false
			}
			if (!store.isCurrent()) { this.healthDashboard = { medication: [], bp: [], checks: { medication: {}, bp: {} } }; return }
			const generation = this._healthLoadGeneration = (this._healthLoadGeneration || 0) + 1
			this.healthLoading = true
			try {
				const data = await store.dashboard()
				if (this._healthDisposed || !store.isCurrent() || baseUrl !== this.$url_APP_IP || generation !== this._healthLoadGeneration) return
				this.healthDashboard = data
				this.healthLoadError = false
				setMedicationReminderKeepAlive(data.medication, { token: uni.getStorageSync('token'), userId: uni.getStorageSync('userid'), baseUrl })
				this.tickHealthClock()
			} catch (e) {
				if (!this._healthDisposed && store.isCurrent() && generation === this._healthLoadGeneration) this.healthLoadError = true
			} finally {
				if (generation === this._healthLoadGeneration) this.healthLoading = false
			}
		},
		async toggleHealthCheck(slot) {
			if (this.healthChecking || this.healthLoadError) return
			const store = this.createHealthStore(), baseUrl = this.$url_APP_IP
			this.healthChecking = slot.id
			try {
				const records = await store.check(slot, !this.healthIsChecked(slot))
				if (this._healthDisposed || !store.isCurrent() || baseUrl !== this.$url_APP_IP) return
				this.$set(this.healthDashboard.checks, slot.kind, records)
				uni.$emit(HEALTH_REMINDERS_CHANGED)
			} catch (e) {
				if (!this._healthDisposed) uni.showToast({ title: this.hrt('checkFailed'), icon: 'none' })
			} finally { this.healthChecking = '' }
		},
		openHealthReminders() { uni.navigateTo({ url: '/pages/tabBar/my/MedicationReminder?view=overview' }) }
	}
}
