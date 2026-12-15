<template>
	<view class="health_page">
		<view class="health_avatr">
			<view class="context_btn" @click="btn_avatar()">
				<view class="context_title">{{$t('头像')}}</view>
				<view class="avatar_wrap">
					<image class="avatar_img" :src="avatar"></image>
				</view>
				<uni-icons class="chevron" type="right" size="14" color="#C5CDD8"></uni-icons>
			</view>
			<!-- <view style="width: 80vw; height: 1px; background: gainsboro; margin-left:25px;"></view> -->
			<!-- <view class="context_btn" @click="member()">
				<view class="context_title">{{$t('会员名')}}</view>
				<view style="width: 35vw; display: flex;justify-content: flex-end;">{{username}}</view>
				<uni-icons style="margin-left: 5px;" type="forward" size="20"></uni-icons>
			</view> -->
		</view>

		<view class="section_title">{{$t('身体基础信息')}}</view>

		<view class="health_avatr">
			<view class="bt_BG">
				<view class="text">{{$t('性别')}}</view>
				<view class="row_right" @click="select_click()">
					<view class="color_bg" :style="getcolor(select)">
						{{select}}
					</view>
					<uni-icons class="chevron" type="right" size="14" color="#C5CDD8"
						@click="select_click()"></uni-icons>
				</view>
			</view>
			<view class="row_line"></view>
			<view class="bt_BG">
				<view class="text">{{$t('出生日期')}}</view>
				<view class="row_right">
					<picker fields="day" mode="date" :value="date" @change="bindDateChange">
						<view class="picker_inner">
							<view class="color_bg_1" :style="getcolor(date)">{{date}}</view>
							<uni-icons class="chevron" type="right" size="14" color="#C5CDD8"></uni-icons>
						</view>
					</picker>
				</view>
			</view>
			<view class="row_line"></view>
			<view class="bt_BG">
				<view class="text">{{$t('身高')}}</view>
				<view class="row_right value_edit">
					<input class="value_input" type="number" :placeholder="$t('请输入')" v-model="height" maxlength="5" />
					<view class="unit_picker">
						<picker @change="bindPickerChange_Height" :value="Height_index" :range="Height_array">
							<view class="uni-input unit_text">{{Height_array[Height_index]}}</view>
						</picker>
					</view>
				</view>
			</view>
			<view class="row_line"></view>
			<view class="bt_BG">
				<view class="text">{{$t('体重')}}</view>
				<view class="row_right value_edit">
					<input class="value_input" type="digit" :placeholder="$t('请输入')" v-model="width" maxlength="5" />
					<view class="unit_picker">
						<picker @change="bindPickerChange_Width" :value="Width_index" :range="Width_array">
							<view class="uni-input unit_text">
								{{Width_array[Width_index]}}
							</view>
						</picker>
					</view>
				</view>
			</view>
		</view>
		<view>
			<uni-popup ref="popup" type="bottom" border-radius="10px 10px 0 0" :mask-click="true">
				<view class="popup_bg">
					<view class="select_text" @click="sex_nan()">{{$t('男')}}</view>
					<view class="popup_line"></view>
					<view class="select_text" @click="sex_nv()">{{$t('女')}}</view>
				</view>
			</uni-popup>
		</view>
	</view>
</template>

<script>
	import WeightConverter from '../../api/unitls/weightConverter.js';
	let latestSave = 0
	let latestUnitSave = 0
	export default {
		data() {
			return {
				avatar: "../../../static/icons/40x40.png",
				username: this.$t('未登录'),
				select: this.$t('请选择'),
				height: '',
				width: '',
				date: this.$t('请选择'),
				phone: '',
				Height_array: [this.$t("英寸"), this.$t("厘米")],
				Height_index: Number(uni.getStorageSync("danwei1")) === 1 ? 1 : 0,
				Width_array: [this.$t("千克"), this.$t("英镑")],
				Width_index: Number(uni.getStorageSync("danwei2")) === 1 ? 1 : 0,
			}
		},

		onBackPress(options) {
			if (options.from === 'backbutton') {
				this.update_info()
			}
		},

		onShow() {
			let that = this;
			uni.setNavigationBarTitle({
				title: that.$t('健康档案')
			})
			//头像返回的数据
			uni.$once('uploadFileRes', function(data) {
				that.avatar = data
			})
			const token = uni.getStorageSync('token')
			const base = this.$url_APP_IP
			const isCurrent = () => token === uni.getStorageSync('token') && base === this.$url_APP_IP
			return that.$get(base + that.$url_getInfo, {}, {
				'Authorization': 'Bearer ' + token,
				'content-type': 'application/json;charset=UTF-8' //自定义请求头信息
			}).then(getInfo => {
				console.log('getInfo', getInfo)
				if (!isCurrent()) return
				if (getInfo.code === 200) {
					that._weightKg = getInfo.data.weight
					that._heightCm = getInfo.data.height
					if (getInfo.data.avatar === "" || getInfo.data.avatar === undefined) {
						that.avatar = "../../../static/icons/40x40.png"
					} else {
						that.avatar = getInfo.data.avatar
					}
					that.username = getInfo.data.nickName === null ? getInfo.data.userName : getInfo.data.nickName
					that.select = getInfo.data.sex === '0' ? that.$t('男') : that.$t('女')
					that.date = getInfo.data.birthTime
					that.height = that.Height_index === 0 ? WeightConverter.cmToInch(getInfo.data
						.height) : getInfo.data.height
					that.width = that.Width_index === 0 ? that._weightKg : WeightConverter.formatLbFromKg(that
						._weightKg)
					that.phone = getInfo.data.phonenumber
					that._profile = {
						isCurrent,
						data: that.profileData(),
						heightIndex: that.Height_index,
						weightIndex: that.Width_index
					}
				} else {
					uni.showToast({
						title: getInfo.msg,
						icon: 'none'
					})
				}
			})
		},

		methods: {

			// 保留换算前的原始值，切换单位时不重新请求整份档案。
			weightKg() {
				if (this.Width_index === 0 || this.width === '' || this.width == null) return this.width
				const displayedLb = WeightConverter.formatLbFromKg(this._weightKg)
				return displayedLb && Number(this.width) === Number(displayedLb) ?
					this._weightKg : WeightConverter.lbToKg(this.width)
			},
			heightCm() {
				if (this.Height_index === 1 || this.height === '' || this.height == null) return this.height
				return Number(this.height) === WeightConverter.cmToInch(this._heightCm) ?
					this._heightCm : WeightConverter.inchToCm(this.height)
			},
			bindPickerChange_Height(e) {
				this._heightCm = this.heightCm()
				this.Height_index = Number(e.detail.value)
				if (this.height !== '' && this.height != null) {
					this.height = this.Height_index === 0 ? WeightConverter.cmToInch(this._heightCm) : this._heightCm
				}
			},
			bindPickerChange_Width(e) {
				this._weightKg = this.weightKg()
				this.Width_index = Number(e.detail.value)
				if (this.width !== '' && this.width != null) {
					this.width = this.Width_index === 1 ? WeightConverter.formatLbFromKg(this._weightKg) : this._weightKg
				}
			},

			profileData() {
				return {
					nickName: this.username,
					sex: this.select === this.$t('男') ? "0" : "1",
					birthTime: this.date,
					height: this.heightCm(),
					weight: this.weightKg()
				}
			},
			async update_info() {
				const profile = this._profile
				if (!profile || !profile.isCurrent()) return
				const data = this.profileData()
				const {
					Height_index,
					Width_index
				} = this
				const unitsChanged = Height_index !== profile.heightIndex || Width_index !== profile.weightIndex
				const unitId = unitsChanged ? ++latestUnitSave : 0
				// 未编辑时不提交旧档案。只切换单位时直接保存单位。
				if (Object.keys(data).some(key => String(data[key]) !== String(profile.data[key]))) {
					if (!await this.saveProfile(data, profile)) return
				}
				const isCurrent = () => unitId === latestUnitSave && profile.isCurrent()
				if (unitsChanged && isCurrent()) return this.saveUnit(Height_index, Width_index, isCurrent)
			},

			// 返回键不等待网络。先通知首页预览，失败时恢复读取到的原值。
			async saveProfile(data, profile) {
				const saveId = ++latestSave
				const isCurrent = () => saveId === latestSave && profile.isCurrent()
				const notify = (weightKg, pending) => uni.$emit('PROFILE_WEIGHT_CHANGED', {
					weightKg,
					pending
				})
				notify(data.weight, true)
				try {
					const res = await this.$post(this.$url_APP_IP + this.$url_update_info, data, {
						'Authorization': 'Bearer ' + uni.getStorageSync('token'),
						'content-type': 'application/json;charset=UTF-8'
					}, {
						timeout: 60000
					})
					if (!isCurrent()) return
					if (!res || res.code != 200) throw new Error(res && res.msg)
				} catch (err) {
					if (!isCurrent()) return
					notify(profile.data.weight, false)
					uni.showToast({
						title: this.$t('健康档案保存失败'),
						icon: 'none'
					})
					return
				}
				notify(data.weight, false)
				return true
			},

			// 保存单位
			saveUnit(Height_index, Width_index, isCurrent) {
				const postData = {
					bloodUnit: uni.getStorageSync("Blood") === 0 || uni.getStorageSync("Blood") === "" ? "mmHg" :
						"kPa",
					heightUnit: Height_index === 0 || Height_index === "" ? this.$t("英寸") : this.$t("厘米"),
					weightUnit: Width_index === 0 || Width_index === "" ? this.$t("千克") : this.$t("英镑"),
					switchHER: uni.getStorageSync("yaliswitchHER") !== false,
				}
				const editData = {
					dataType: 'Unitdata',
					data: this.formatDatacard([postData])
				}
				return this.$post(this.$url_APP_IP + '/prod-api/device/data/editData', editData, {
					'Authorization': 'Bearer ' + uni.getStorageSync('token'),
					'content-type': 'application/json'
				}).then(res => {
					if (!isCurrent()) return
					if (!res || res.code != 200) throw new Error(res && res.msg)
					uni.setStorageSync("danwei1", Height_index)
					uni.setStorageSync("danwei2", Width_index)
					uni.$emit('UNIT_SETTINGS_CHANGED')
				}).catch(() => {
					if (isCurrent()) uni.showToast({
						title: this.$t('保存失败'),
						icon: 'none'
					})
				})
			},
			// 格式化数据为接口格式
			formatDatacard(dataArray) {
				return dataArray.map(obj => JSON.stringify(obj).replace(/"/g, '')).join(',')
			},
			select_click() {
				this.$refs.popup.open("bottom")
			},
			sex_nan() {
				this.select = this.$t('男')
				this.$refs.popup.close()
			},
			sex_nv() {
				this.select = this.$t('女')
				this.$refs.popup.close()
			},
			bindDateChange(e) {
				this.date = e.detail.value
			},

			//更换头像
			btn_avatar() {
				uni.navigateTo({
					url: '/pages/tabBar/my/avatar_set'
				})
			},
			member() {
				uni.navigateTo({
					url: '../../tabBar/my/Member_name_modification?PHONE=' + this.phone
				})
			},
			getcolor(id) {
				return {
					color: id == this.$t('请输入') || id == this.$t('请选择') ? "#9ba3af" : "#1a2b4a"
				}
			},

		}
	}
</script>

<style>
	.health_page {
		min-height: 100vh;
		padding: 20px 16px 40px;
		box-sizing: border-box;
		background: linear-gradient(180deg, #dceefc 0%, #f4f7fb 42%, #f4f7fb 100%);
		color: #1a2b4a;
	}

	.health_avatr {
		background: #ffffff;
		border-radius: 16px;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
		padding: 4px 16px;
		overflow: hidden;
	}

	.section_title {
		display: block;
		font-size: 16px;
		font-weight: 700;
		color: #1a2b4a;
		margin: 24px 4px 12px;
	}

	.context_btn {
		min-height: 64px;
		display: flex;
		flex-direction: row;
		align-items: center;
		padding: 12px 0;
		box-sizing: border-box;
	}

	.context_title {
		flex: 1;
		font-size: 15px;
		font-weight: 600;
		color: #1a2b4a;
	}

	.avatar_wrap {
		display: flex;
		justify-content: flex-end;
		align-items: center;
		margin-right: 4px;
	}

	.avatar_img {
		width: 44px;
		height: 44px;
		border-radius: 22px;
		border: 2px solid #e8f0fe;
		background: #f4f7fb;
	}

	.chevron {
		margin-left: 4px;
		flex-shrink: 0;
	}

	.bt_BG {
		display: flex;
		flex-direction: row;
		align-items: center;
		min-height: 56px;
		padding: 12px 0;
		box-sizing: border-box;
	}

	.text {
		flex: 1;
		font-size: 15px;
		font-weight: 600;
		color: #1a2b4a;
		min-width: 0;
	}

	.row_right {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: flex-end;
		flex-shrink: 0;
		max-width: 55%;
	}

	.value_edit {
		max-width: 58%;
	}

	.picker_inner {
		display: flex;
		flex-direction: row;
		align-items: center;
	}

	.color_bg,
	.color_bg_1 {
		font-size: 14px;
		color: #1a2b4a;
		text-align: right;
	}

	.value_input {
		flex: 1;
		min-width: 0;
		color: #1a2b4a;
		text-align: right;
		font-size: 14px;
		padding: 0 8px 0 0;
	}

	.unit_picker {
		margin-left: 4px;
		padding: 4px 10px;
		border-radius: 16px;
		background: #e8f0fe;
		flex-shrink: 0;
	}

	.unit_text {
		text-align: center;
		font-size: 13px;
		font-weight: 600;
		color: #3298F7;
		background: none;
		line-height: 1.4;
	}

	.row_line {
		height: 1px;
		background: #eef1f5;
	}

	.popup_bg {
		background: #ffffff;
		border-radius: 16px;
		margin: 0 16px 24px;
		overflow: hidden;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
	}

	.popup_line {
		height: 1px;
		background: #eef1f5;
	}

	.select_text {
		height: 52px;
		display: flex;
		justify-content: center;
		align-items: center;
		text-align: center;
		padding: 10px;
		font-size: 16px;
		font-weight: 600;
		color: #3298F7;
	}
</style>