<template>
	<view>
		<uni-popup ref="qs_popup" :mask-click="true">
			<view class="manual-bp-dialog">
				<view style="display: flex;justify-content: center; padding: 10px;">
					<picker fields="day" mode="date" :value="birthday1111" @change="bindDateChange" :end='endtimesss'>
						<view style="display: flex;flex-direction: row;">
							<view style="font-size: 16px;color: black;">{{birthday1111}}</view>
							<uni-icons type="bottom" size="18" style="margin-left: 5px;"></uni-icons>
						</view>
					</picker>
				</view>
				<view class="manual-bp-fields">
					<view
						style="margin:0 20px 0 20px; display: flex;flex-direction: row;background: #F7F7F7;padding: 15px;border-radius: 10px;">
						<input type="digit" maxlength="6" v-model="shousuoya" :placeholder="$t('请输入收缩压')"
							style="text-align: center;" />
						<text style="margin-left: 5px;">{{ bloodPressureUnit }}</text>
					</view>
					<view
						style="margin:20px 20px 0 20px; display: flex;flex-direction: row;background: #F7F7F7;padding: 15px;border-radius: 10px;">
						<input type="digit" maxlength="6" v-model="shuzhangya" :placeholder="$t('请输入舒张压')"
							style="text-align: center;" />
						<text style="margin-left: 5px;">{{ bloodPressureUnit }}</text>
					</view>
					<view
						style="margin:20px 20px 0 20px; display: flex;flex-direction: row;background: #F7F7F7;padding: 15px;border-radius: 10px;">
						<input type="number" maxlength="3" v-model="maibo" :placeholder="$t('请输入脉搏')"
							style="text-align: center;" />
						<text style="margin-left: 5px;">BPM</text>
					</view>
				</view>
				<view class="unit-hint upload-preview">{{ uploadPreview }}</view>
				<button class="buttonstylesds" @tap="truesss()">{{$t('确认')}}</button>
			</view>
		</uni-popup>
	</view>
</template>

<script>
	import {
		getLocalTimeAllJSON
	} from '@/pages/api/unitls/timezone.js'
	import {
		createBPReaderDevice
	} from '@/pages/api/bpReaderDevice.js'

	// 与拍照识别使用相同换算系数和精度。
	const KPA_PER_MMHG = 0.1333224

	export default {
		name: 'ManualBloodPressurePopup',
		data() {
			const now = new Date();
			return {
				endtimesss: `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`,
				shousuoya: '',
				shuzhangya: '',
				maibo: '',
				bloodPressureUnit: Number(uni.getStorageSync('Blood')) === 1 ? 'kPa' : 'mmHg',
				convertedPressure: null,
				submitting: false,
				birthday1111: this.$t('今天')
			};
		},
		computed: {
			uploadPreview() {
				const result = this.buildReportReadings();
				if (result.error) return '';
				return this.$t('将上报：{systolic} / {diastolic} mmHg，脉搏 {pulse} 次/分。{note}', {
					...result.upload,
					note: result.note
				});
			}
		},
		methods: {
			open() {
				this.syncBloodPressureUnit();
				this.$refs.qs_popup.open('center');
			},
			truesss() {
				// 检查所有输入字段
				if (!this.checkInput(this.shousuoya,
						this.$t('请输入收缩压')) ||
					!this.checkInput(this.shuzhangya,
						this.$t('请输入舒张压')) ||
					!this.checkInput(this.maibo, this
						.$t('请输入脉搏'))) {
					return;
				}
				return this.pressure_data()
			},
			async pressure_data() {
				if (this.submitting) return;
				const result = this.buildReportReadings();
				if (result.error) {
					uni.showToast({
						title: result.error,
						icon: 'none'
					});
					return;
				}
				let now = new Date();
				// 本地日期 yyyy-mm-dd
				const localDate =
					`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
				// 本地时间 hh:mm
				const localTime =
					`${now.getHours()}:${String(now.getMinutes()).padStart(2,'0')}`;
				let formattedTime = this
					.birthday1111 === this.$t('今天') ?
					`${localDate} ${localTime}` :
					`${this.birthday1111} ${localTime}`;
				let timestamp = Math.floor(new Date(
						formattedTime).getTime() /
					1000);
				let data = {
					slaveSn: "0",
					deviceModel: "ZK-B872",
					deviceTypeId: '1',
					slaveData: {
						lowPressure: String(result.upload.diastolic),
						highPressure: String(result.upload.systolic),
						heartrate: String(result.upload.pulse)
					},
					time: timestamp,
					measurementTs: this
						.UTCdatatime()
						.timestampSec,
					measurementTimezone: this
						.getTimeAllJSON().YMDHMS,
				}
				this.submitting = true;
				try {
					const readerDevice = createBPReaderDevice({
						baseUrl: this.$url_APP_IP,
						registerUrl: this.$url_jakoblife_fat_scale,
						bindUrl: this.$url_bind_device,
						queryDevicesUrl: this.$url_queryDevices,
						post: (...args) => this.$post(...args),
						storage: uni
					});
					const device = await readerDevice.ensureBound();
					readerDevice.assertAccount();
					data.deviceSn = device.deviceSn;
					console.log('上传血压数据', data);
					const res = await this.$post(this.$url_APP_IP + this.$url_pressure_data, data, {
						'Authorization': 'Bearer ' + uni.getStorageSync("token"),
						'content-type': 'application/json'
					});
					console.log('上传血压数据结果', res);
					if (res.code === 200) {
						this.$refs.qs_popup.close()
						this.birthday1111 = this.$t('今天')
						this.shousuoya = ''
						this.shuzhangya = ''
						this.maibo = ''
						this.convertedPressure = null
						uni.showToast({
							title: this.$t("成功"),
							icon: 'none'
						})
						this.$emit('submitted', data)
					} else {
						uni.showToast({
							title: this.$t("失败"),
							icon: 'none'
						})
					}
				} catch (error) {
					console.warn('[BPReader] manual report failed', error);
					uni.showToast({
						title: this.$t('上报失败，请检查网络后重试。'),
						icon: 'none'
					});
				} finally {
					this.submitting = false;
				}
			},
			getInputReadings() {
				return {
					systolic: this.shousuoya,
					diastolic: this.shuzhangya,
					pulse: this.maibo,
					unit: this.bloodPressureUnit
				};
			},
			syncBloodPressureUnit() {
				const unit = Number(uni.getStorageSync('Blood')) === 1 ? 'kPa' : 'mmHg';
				if (this.bloodPressureUnit === unit) return;
				const pressurePattern = this.bloodPressureUnit === 'kPa' ? /^\d{1,3}(\.\d{1,2})?$/ : /^\d{1,3}$/;
				for (const field of ['shousuoya', 'shuzhangya']) {
					const text = String(this[field]).trim();
					// 设置变更时换算有效草稿，未完成的无效输入清空后按新单位填写。
					if (text !== '' && (!pressurePattern.test(text) || Number(text) <= 0)) this[field] = '';
				}
				if (unit === 'kPa' && this.bloodPressureUnit === 'mmHg') {
					const source = {
						systolic: String(this.shousuoya),
						diastolic: String(this.shuzhangya)
					}
					this.shousuoya = String(this.shousuoya).trim() === '' ? '' : (Number(this.shousuoya) * KPA_PER_MMHG)
						.toFixed(2)
					this.shuzhangya = String(this.shuzhangya).trim() === '' ? '' : (Number(this.shuzhangya) * KPA_PER_MMHG)
						.toFixed(2)
					this.convertedPressure = {
						source,
						systolic: String(this.shousuoya),
						diastolic: String(this.shuzhangya)
					}
				} else if (unit === 'mmHg' && this.bloodPressureUnit === 'kPa' && this.hasConvertedPressure(this
						.getInputReadings())) {
					this.shousuoya = String(this.convertedPressure.source.systolic)
					this.shuzhangya = String(this.convertedPressure.source.diastolic)
					this.convertedPressure = null
				} else if (unit === 'mmHg' && this.bloodPressureUnit === 'kPa') {
					this.shousuoya = String(this.shousuoya).trim() === '' ? '' : String(Math.round(Number(this.shousuoya) /
						KPA_PER_MMHG))
					this.shuzhangya = String(this.shuzhangya).trim() === '' ? '' : String(Math.round(Number(this
						.shuzhangya) / KPA_PER_MMHG))
					this.convertedPressure = null
				}
				this.bloodPressureUnit = unit
			},
			hasConvertedPressure(values) {
				return this.convertedPressure && Number(values.systolic) === Number(this.convertedPressure.systolic) &&
					Number(values.diastolic) === Number(this.convertedPressure.diastolic)
			},
			buildReportReadings() {
				const form = this.getInputReadings()
				const pressurePattern = this.bloodPressureUnit === 'kPa' ? /^\d{1,3}(\.\d{1,2})?$/ : /^\d{1,3}$/
				const fields = [
					['systolic', this.$t("收缩压"), pressurePattern],
					['diastolic', this.$t("舒张压"), pressurePattern],
					['pulse', this.$t("脉搏"), /^\d{1,3}$/]
				]
				const values = {
					unit: this.bloodPressureUnit
				}
				for (const [key, label, pattern] of fields) {
					const text = String(form[key]).trim()
					if (!pattern.test(text) || Number(text) <= 0) {
						return {
							error: key === 'pulse' || this.bloodPressureUnit === 'mmHg' ?
								this.$t('请填写有效的{label}整数。', {
									label
								}) : this.$t('请填写有效的{label}数值。', {
									label
								})
						}
					}
					values[key] = Number(text)
				}
				const upload = {
					...values,
					unit: 'mmHg'
				}
				let note = ''
				if (values.unit === 'kPa' && this.hasConvertedPressure(values)) {
					// 本页面换算过且未修改的数值使用原始 mmHg，避免舍入损失。
					upload.systolic = Number(this.convertedPressure.source.systolic)
					upload.diastolic = Number(this.convertedPressure.source.diastolic)
					note = this.$t("kPa 已换算为 mmHg。")
				} else if (values.unit === 'kPa') {
					// 根据设置中的 kPa 换算上报，不因数值大小改判单位。
					upload.systolic = Math.round(values.systolic / KPA_PER_MMHG)
					upload.diastolic = Math.round(values.diastolic / KPA_PER_MMHG)
					note = this.$t("kPa 已换算为 mmHg。")
				}
				if (upload.systolic <= 0 || upload.diastolic <= 0) {
					return {
						error: this.$t("换算后的血压数值无效，请核对输入。")
					}
				}
				return {
					values,
					upload,
					note
				}
			},
			checkInput(value, message) {
				if (value === "" || value ===
					undefined) {
					uni.showToast({
						title: message,
						icon: "none"
					});
					return false;
				}
				return true;
			},
			bindDateChange(e) {
				this.birthday1111 = e.detail.value
			},
			UTCdatatime() {
				return {
					timestampMs: Date.now(),
					timestampSec: Math.floor(Date.now() / 1000)
				};
			},
			getTimeAllJSON() {
				return getLocalTimeAllJSON()
			},
		}
	}
</script>

<style scoped>
	.manual-bp-dialog {
		width: calc(80vw + 20px);
		max-width: calc(100vw - 32px);
		box-sizing: border-box;
		border-radius: 20px;
		background: #FFFFFF;
		padding-bottom: 10px;
	}

	.manual-bp-fields {
		padding: 10px;
	}

	.manual-bp-fields input {
		flex: 1;
		min-width: 0;
	}

	.manual-bp-fields text {
		flex-shrink: 0;
	}

	.unit-hint {
		margin: 10px 20px;
		font-size: 12px;
		line-height: 18px;
		color: #7C8CA0;
	}

	.upload-preview {
		margin: 0 30px;
		/* 输入完成前后保留相同空间，避免预览文字撑大居中的弹窗。 */
		height: 54px;
		overflow-y: auto;
		overflow-wrap: break-word;
	}

	.buttonstylesds {
		margin: 20px 50px 20px 50px;
		border-radius: 30px;
		background: #3298F7;
		color: white;
	}
</style>