<template>
	<view class="pagsin" :class="{ 'pagsin-empty': !list.length, 'pagsin-bound': !!list.length }">
		<view v-if="!list.length" class="empty-page">
			<view class="hs-header">
				<view class="empty-header">
					<text class="empty-title">{{ $t('我的设备') }}</text>
					<text class="empty-subtitle">{{ $t('连接并管理您的Jakoblife设备') }}</text>
				</view>
				<image class="hero-img" src="/static/page_icon/app_icon_all.jpg" mode="aspectFit"></image>
			</view>
			<view class="empty-card">
				<image class="empty-illustration" src="/static/page_icon/shebei_1.png" mode="aspectFit" />
				<text class="empty-card-title">{{ $t('尚未连接设备') }}</text>
				<text class="empty-card-desc">{{ $t('添加设备后即可开始同步测量数据') }}</text>
				<view class="empty-add-btn" @click="btn_add">
					<view class="empty-add-icon">
						<text class="empty-add-plus">+</text>
					</view>
					<text class="empty-add-text">{{ $t('添加设备') }}</text>
				</view>
				<view class="empty-tip-card">
					<view class="empty-tip-icon-wrap">
						<image class="empty-tip-icon" src="/static/page_icon/shebei_2.png" mode="aspectFit" />
					</view>
					<view class="empty-tip-body">
						<text class="empty-tip-title">{{ $t('连接提示') }}</text>
						<text class="empty-tip-desc">{{ $t('请开启蓝牙并将设备靠近手机') }}</text>
					</view>
				</view>
			</view>
			<view class="empty-bottom">
				<button plain="true" class="button_bg_color empty-remove-btn">{{ $t('删除该设备') }}
				</button>
				<text class="empty-footer-note">{{ $t('连接设备后即可使用') }}</text>
			</view>
		</view>
		<template v-else>
			<view class="empty-page bound-page">
				<view class="hs-header">
					<view class="empty-header">
						<text class="empty-title">{{ $t('我的设备') }}</text>
						<text class="empty-subtitle">{{ $t('连接并管理您的Jakoblife设备') }}</text>
					</view>
					<image class="hero-img" src="/static/page_icon/app_icon_all.jpg" mode="aspectFit"></image>
				</view>
				<view class="empty-card bound-card">
					<view class="empty-add-btn" @click="btn_add">
						<view class="empty-add-icon">
							<text class="empty-add-plus">+</text>
						</view>
						<text class="empty-add-text">{{ $t('添加设备') }}</text>
					</view>
					<view class="empty-tip-card">
						<view class="empty-tip-icon-wrap">
							<image class="empty-tip-icon" src="/static/page_icon/shebei_2.png" mode="aspectFit" />
						</view>
						<view class="empty-tip-body">
							<text class="empty-tip-title">{{ $t('连接提示') }}</text>
							<text class="empty-tip-desc">{{ $t('请开启蓝牙并将设备靠近手机') }}</text>
						</view>
					</view>
					<view class="list-container">
						<view class="list-item" v-for="(item, index) in list" :key="index"
							:class="{ active: act === index }" @click="checkClick(index, item)">
							<view class="item-content">
								<image lazy-load class="imagesd" mode="aspectFit"
									:class="{ 'virtual-device-image': isBPReaderDevice(item) }"
									:src="getDeviceImage(item.deviceModelId, item.deviceSn)">
								</image>
								<view class="xinghao">
									{{isBPReaderDevice(item) ? $t('虚拟设备') : $t('型号') + (item.name==="BPW6"?"U19M/U16H":item.name)}}
								</view>
								<view class="device-sn">SN:{{item.deviceSn}}</view>
								<view v-if="isBPReaderDevice(item)||item.name==='JL-S260'||item.name==='JL-S100'||item.name==='ZK-B872B'">
								</view>
								<view v-else class="device-ble-status-badge"
									:class="isDeviceBleConnected(item.mac) ? 'is-on' : 'is-off'">
									{{ isDeviceBleConnected(item.mac) ? $t('设备已连接') : $t('设备未连接') }}
								</view>
								<view v-if="!isBPReaderDevice(item) && isWifiSettableDevice(item)" class="device-set-wifi-btn"
									@click.stop="onSetWifiClick(item)">
									{{ $t('设置wifi') }}
								</view>
							</view>
						</view>
					</view>
				</view>
				<view class="empty-bottom bound-bottom">
					<button plain="true" class="button_bg_color"
						:style="{ background: act === -1 ? '#DBDBDB' : '#3298F7' }"
						@tap="deleteDevice()">{{$t('删除该设备')}}
					</button>
				</view>
			</view>
		</template>
	</view>
</template>

<script>
	import { scheduleTabRefresh, cancelTabRefresh } from '@/pages/api/unitls/tabRefresh.js';
	import { isBPReaderDeviceSn } from '@/pages/api/bpReaderDevice.js';
	import { getDeviceBindingContext, recordBoundDevices, recordDeviceUnbound } from '@/pages/api/deviceBindingState.js';
	import {
		mapState,
		mapMutations
	} from 'vuex';
	import BluetoothManager from '../../api/BluetoothManager.js';
	import {
		isQxBleAppInForeground
	} from '@/pages/api/qxBleAlignedSchedule.js';
	export default {
		data() {
			return {
				imageurl: '../../../static/icons/add.png',
				list: [],
				act: -1,
				deviceSn: '',
				mac: '',
				deviceModelConnectType: '',
				deviceModelId: '',
				bluetoothManager: new BluetoothManager(),
				/** 当前系统 BLE 已连接设备的 deviceId（与列表项 mac 一致） */
				connectedBleMacSet: {},
				/** 蓝牙连接状态监听（与 register 使用同一引用以便 off） */
				bleConnectionStateHandler: null,
				/** App 端部分运行时无 offBLEConnectionStateChange，用开关避免离页后仍刷新 */
				bleListenPageActive: false,
				/** 页面可见时轮询 BLE 连接态（App 端 onBLEConnectionStateChange 不可靠） */
				bleStatusPollTimer: null
			};
		},
		onShow() {
			this.act = -1
			this.registerBleConnectionListener();
			scheduleTabRefresh(this, () => {
				this.queryDevices();
				this.refreshBleConnectionState();
			});
			uni.setNavigationBarTitle({
				title: this.$t('设备管理')
			});
			Vue.prototype.$globalTimers.isUnbinding = null

		},
		onHide() {
			cancelTabRefresh(this);
			this.unregisterBleConnectionListener();
		},
		onUnload() {
			cancelTabRefresh(this);
			this.unregisterBleConnectionListener();
		},
		methods: {
			isBPReaderDevice(item) {
				return !!item && isBPReaderDeviceSn(item.deviceSn);
			},
			showBPReaderDeviceNotice() {
				uni.showModal({
					title: this.$t('提示'),
					content: this.$t('此设备为虚拟设备，无需解绑'),
					showCancel: false,
					confirmText: this.$t('确定')
				});
			},
			...mapMutations(['setacktypes', 'setacktypes6']),

			normalizeBleDeviceId(id) {
				if (!id) return '';
				return String(id).trim().toUpperCase();
			},
			/** listdadsa 解绑比对：兼容大小写 / 冒号，避免 ZK-872 等解绑后「已连接过的设备」残留 */
			isSameListdadsaDeviceId(a, b) {
				if (a == null || b == null || a === '' || b === '') return false;
				if (a === b) return true;
				const na = this.normalizeBleDeviceId(a);
				const nb = this.normalizeBleDeviceId(b);
				if (!na || !nb) return false;
				if (na === nb) return true;
				const ha = na.replace(/[^0-9A-F]/g, '');
				const hb = nb.replace(/[^0-9A-F]/g, '');
				// 仅双方都是 12 位 MAC 时去分隔符比较，避免 UUID 误伤
				return ha.length === 12 && hb.length === 12 && ha === hb;
			},
			buildConnectedBleMacSet(devices) {
				const set = {};
				(devices || []).forEach((d) => {
					const key = this.normalizeBleDeviceId(d && d.deviceId);
					if (key) set[key] = true;
				});
				return set;
			},
			setConnectedBleMacSet(set) {
				if (JSON.stringify(Object.keys(this.connectedBleMacSet || {}).sort()) === JSON.stringify(Object.keys(set).sort())) return;
				this.connectedBleMacSet = set;
			},
			applyBleConnectionChange(change) {
				if (!change || !change.deviceId) return;
				const key = this.normalizeBleDeviceId(change.deviceId);
				if (!key) return;
				const next = {
					...this.connectedBleMacSet
				};
				if (change.connected) {
					next[key] = true;
				} else {
					delete next[key];
				}
				this.setConnectedBleMacSet(next);
			},
			startBleStatusPoll() {
				this.stopBleStatusPoll();
				this.bleStatusPollTimer = setInterval(() => {
					if (!this.bleListenPageActive) return;
					this.refreshBleConnectionState();
				}, 2000);
			},
			stopBleStatusPoll() {
				if (this.bleStatusPollTimer) {
					clearInterval(this.bleStatusPollTimer);
					this.bleStatusPollTimer = null;
				}
			},
			registerBleConnectionListener() {
				const canOff = typeof uni.offBLEConnectionStateChange === 'function';
				if (canOff) {
					this.unregisterBleConnectionListener();
				}
				this.bleListenPageActive = true;
				this.startBleStatusPoll();
				if (this.bleConnectionStateHandler) {
					return;
				}
				const self = this;
				this.bleConnectionStateHandler = function equipmentBleConnectionStateChange(change) {
					if (!self.bleListenPageActive) return;
					self.applyBleConnectionChange(change);
					self.refreshBleConnectionState();
				};
				if (typeof uni.onBLEConnectionStateChange === 'function') {
					uni.onBLEConnectionStateChange(this.bleConnectionStateHandler);
				}
			},
			unregisterBleConnectionListener() {
				this.bleListenPageActive = false;
				this._bleStateRequest = null;
				this.stopBleStatusPoll();
				if (!this.bleConnectionStateHandler) return;
				if (typeof uni.offBLEConnectionStateChange === 'function') {
					try {
						uni.offBLEConnectionStateChange(this.bleConnectionStateHandler);
					} catch (e) {
						console.log('[Equipment] offBLEConnectionStateChange', e);
					}
					this.bleConnectionStateHandler = null;
				}
			},
			refreshBleConnectionState() {
				if (!this.bleListenPageActive) return;
				const now = Date.now(), age = this._bleStateRequest ? now - this._bleStateRequest.startedAt : 0;
				// 原生回调丢失时允许后续轮询重试，不让查询锁永久卡住。
				if (this._bleStateRequest && age >= 0 && age < 5000) return;
				const request = { startedAt: now };
				this._bleStateRequest = request;
				const isCurrent = () => this.bleListenPageActive && this._bleStateRequest === request;
				const queryConnected = () => {
					if (!isCurrent()) return;
					uni.getConnectedBluetoothDevices({
						success: (res) => {
							if (!isCurrent()) return;
							this.setConnectedBleMacSet(this.buildConnectedBleMacSet(res.devices));
						},
						fail: () => {
							if (!isCurrent()) return;
							this.setConnectedBleMacSet({});
						},
						complete: () => {
							if (this._bleStateRequest === request) this._bleStateRequest = null;
						}
					});
				};
				uni.openBluetoothAdapter({
					success: queryConnected,
					fail: (err) => {
						if (err && (err.errCode === 10001 || err.errCode === -1)) {
							queryConnected();
							return;
						}
						queryConnected();
					}
				});
			},
			isDeviceBleConnected(mac) {
				const key = this.normalizeBleDeviceId(mac);
				return !!(key && this.connectedBleMacSet[key]);
			},
			isWifiSettableDevice(item) {
				if (this.isBPReaderDevice(item)) return false;
				if (!item || !item.name) return false;
				const name = item.name;
				return name === 'JL-BP68W' || name === 'JL-BP67W' || name === 'ZK-B872' || name === 'ZK-B872B';
			},
			onSetWifiClick(item) {
				if (!this.isWifiSettableDevice(item)) return;
				this.navigateToWifiSetting(item);
			},
			navigateToWifiSetting(item) {
				// 已绑定设备直接复用扫码后的配网流程，蓝牙连接由准备页处理。
				const params = {
					SELECT_TYPE: '0',
					sn: item.deviceSn || '',
					modelname: item.name || '',
					modelId: item.deviceModelId || '',
					fromManage: '1'
				};
				const deviceId = String(item.mac || '').trim();
				if (deviceId) params.deviceId = deviceId;
				const query = Object.keys(params).map(key => key + '=' + encodeURIComponent(params[key])).join('&');
				uni.navigateTo({
					url: '../../Bind/Bing_xueya/Bing_xueya?' + query
				});
			},
			async disconnectAll(mac) {
				this.bluetoothManager = new BluetoothManager();
				this.bluetoothManager.disconnectDevice(mac);
			},
			btn_add() {
				this.act = -1;
				uni.navigateTo({
					url: '../../Bind/cs_manage?SHEBEI=1'
				});
				this.clearHeartbeatInterval();
			},
			checkClick(index, item) {
				if (this.isBPReaderDevice(item)) {
					this.act = -1;
					this.deviceSn = '';
					this.mac = '';
					this.deviceModelId = '';
					Vue.prototype.$globalTimers.isUnbinding = null;
					this.showBPReaderDeviceNotice();
					return;
				}
				this.act = index;
				this.deviceModelConnectType = item.deviceModelConnectType;
				this.deviceSn = item.deviceSn;
				this.mac = item.mac;
				this.deviceModelId = item.deviceModelId;
				this.clearHeartbeatInterval();
				Vue.prototype.$globalTimers.isUnbinding = this.mac
				this.refreshBleConnectionState();
			},
			getDeviceImage(deviceModelId, deviceSn) {
				if (isBPReaderDeviceSn(deviceSn)) return '/static/image/virtual-device.jpg';
				const devicePictures = {
					'30000': this.getLocaleImage('BPW1', '/static/image/BPW1.png', '/static/image/shoubiao1.png'),
					'30001': this.getLocaleImage('BPW6', '/static/image/BPW6.jpg', '/static/image/BPW6.jpg'),
					'20000': this.getLocaleImage('JL-S260', '/static/image/jls260.png', '/static/image/tizhi1.jpg'),
					'20001': this.getLocaleImage('JL-S100', '/static/image/jls260.png', '/static/image/tizhi1.jpg'),
					'10000': this.getLocaleImage('TSB-617B-T', '/static/image/617.png', '/static/image/xueya1.png'),
					'10001': this.getLocaleImage('JL-BP68W', '/static/image/BP68.png', '/static/image/xueya1.png'),
					'10002': this.getLocaleImage('JL-BP67W', '/static/image/BP67.png', '/static/image/xueya1.png'),
					'10003': this.getLocaleImage('JL-BP68G', '/static/image/68G.png', '/static/image/xueya1.png'),
					'10004': this.getLocaleImage('JL-BP67G', '/static/image/BP67.png', '/static/image/xueya1.png'),
					'10005': this.getLocaleImage('ZK-B872B', '/static/image/68G.png', '/static/image/xueya1.png'),
				};
				return devicePictures[deviceModelId] || '/static/image/xueya1.png';
			},
			getLocaleImage(defaultName, zhImage, enImage) {
				const lan = uni.getLocale();
				return lan === 'zh-Hans' || lan == 'zh-Hant' ? zhImage : enImage;
			},
			deleteDevice() {
				if (isBPReaderDeviceSn(this.deviceSn)) return this.showBPReaderDeviceNotice();
				if (this.act === -1) {
					uni.showToast({
						title: this.$t('请选择一个设备'),
						icon: 'none'
					});
					return;
				}
				this.showDeleteConfirm();
			},
			showDeleteConfirm() {
				uni.showModal({
					title: this.$t('提示'),
					content: (this.deviceModelId === '10005' || this.deviceModelId === '10001' || this
							.deviceModelId === '10006' || this.deviceModelId === '20001' || this.deviceModelId ===
							'20000') ?
						`${this.$t('确认移除此设备')};\n${this.$t('确认移除此设备2')}` : this.$t('确认移除此设备'),
					success: this.handleDeleteConfirm
				});
			},
			handleDeleteConfirm(showModalRes) {
				if (isBPReaderDeviceSn(this.deviceSn)) return this.showBPReaderDeviceNotice();
				if (showModalRes.confirm) {
					this.clearHeartbeatInterval();
					if (this.deviceModelId === '10005' || this.deviceModelId === '10001' || this.deviceModelId ===
						'10006' || this.deviceModelId === '20001' || this.deviceModelId === '20000') {
						uni.showModal({
							title: this.$t('确认移除此设备'),
							content: (this.deviceModelId === '10005' || this.deviceModelId === '10001' || this
									.deviceModelId === '10006' || this.deviceModelId === '20001' || this
									.deviceModelId === '20000') ?
								`${this.$t('确认移除此设备1')};\n${this.$t('确认移除此设备2')}` : this.$t('确认移除此设备1'),
							confirmText: this.$t('删除'),
							cancelText: this.$t('取消'),
							success: this.handleSecondDeleteConfirm1
						});
					} else {
						this.showSecondDeleteConfirm();
					}
				}
			},
			handleSecondDeleteConfirm1(showModalRes) {
				if (showModalRes.confirm) {
					this.unbindDevice();
				}
			},
			showSecondDeleteConfirm() {
				uni.showModal({
					title: this.$t('确认移除此设备'),
					content: (this.deviceModelId === '10005' || this.deviceModelId === '10001' || this
							.deviceModelId === '10006' || this.deviceModelId === '20001' || this
							.deviceModelId === '20000') ?
						`${this.$t('确认移除此设备1')};\n${this.$t('确认移除此设备2')}` : this.$t('确认移除此设备1'),
					confirmText: this.$t('去设置'),
					cancelText: this.$t('删除'),
					success: this.handleSecondDeleteConfirm
				});
			},

			handleSecondDeleteConfirm(showModalRes) {
				if (showModalRes.confirm) {
					this.openBluetoothSettings();
				}
				this.unbindDevice();
			},
			openBluetoothSettings() {
				if (plus.os.name === 'Android') {
					const main = plus.android.runtimeMainActivity();
					const Intent = plus.android.importClass('android.content.Intent');
					const Settings = plus.android.importClass('android.provider.Settings');
					const intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
					main.startActivity(intent);
				} else {
					plus.runtime.launchApplication({
						action: 'APP-Prefs:root=BLE'
					}, (e) => {
						console.log(e);
					});
				}
			},
			unbindDevice() {
				if (this.deviceModelId === '30000') {
					this.setacktypes(0)
					this.calculateChecksumsss(this.mac);
					uni.removeStorageSync('deviceIdwatch');
					uni.removeStorageSync('serviceIdwatch');
					uni.removeStorageSync('writeuuid');
					uni.$emit('DEVICE_BLE_UNBIND', {
						mac: this.mac,
						deviceModelId: '30000',
						reason: 'unbind'
					});
				}
				if (this.deviceModelId === '30001') {
					console.log('正在解绑设备，型号：30001');
					this.calculateChecksumsss1(this.mac);
					setTimeout(() => {
						this.setacktypes6(0);
						uni.removeStorageSync('BPW6devicemac');
						uni.removeStorageSync('BPW6deviceId');
						uni.removeStorageSync('BPW6deviceSn');
						uni.$emit('BPW6_DEVICE_UNBIND', this.mac);
						this.applyBleConnectionChange({
							deviceId: this.mac,
							connected: false
						});
						this.refreshBleConnectionState();
					}, 400);
				}
				setTimeout(() => {
					this.getunbind(this.deviceSn, this.mac, this.deviceModelId);
				}, 1000)

			},
			toArrayBuffer(data) {
				const buffer = new ArrayBuffer(data.length / 2);
				const dataView = new DataView(buffer);
				for (let i = 0; i < data.length; i += 2) {
					dataView.setUint8(i / 2, parseInt(data.substr(i, 2), 16));
				}
				return buffer;
			},
			queryDevices() {
				const bindingContext = getDeviceBindingContext();
				uni.request({
					url: this.$url_APP_IP + this.$url_queryDevices,
					method: 'POST',
					header: {
						'Authorization': 'Bearer ' + uni.getStorageSync('token'),
						'content-type': 'application/json;charset=UTF-8'
					},
					success: (res) => this.handleQueryDevicesSuccess(res, bindingContext),
					fail: this.handleQueryDevicesFail
				});
			},
			handleQueryDevicesSuccess(res, bindingContext) {
				if (res.data.code === 200) {
					recordBoundDevices(res.data.rows, bindingContext);
					if (this.bleListenPageActive === false) return;
					this.list = this.formatDeviceList(res.data.rows);
					this.removeDuplicateDeviceNames();
					this.refreshBleConnectionState();
				} else if (res.data.code === 401) {
					uni.redirectTo({
						url: "/pages/login/login_land"
					});
					return
				} else {
					uni.showToast({
						title: res.data.msg,
						icon: 'none'
					});
				}
			},
			handleQueryDevicesFail() {
				if (!isQxBleAppInForeground()) return
				uni.showToast({
					title: this.$t('网络连接异常'),
					icon: 'none'
				});
			},
			formatDeviceList(rows) {
				return rows.map(item => {
					if (this.isBPReaderDevice(item)) return { ...item, name: this.$t('虚拟设备') };
					switch (item.deviceModelId) {
						case '30000':
							return {
								...item, name: 'BPW1'
							};
						case '30001':
							return {
								...item, name: 'BPW6'
							};
						case '20000':
							return {
								...item, name: 'JL-S260'
							};
						case '20001':
							return {
								...item, name: 'JL-S100'
							};
						case '10000':
							return {
								...item, name: 'TSB-617B-T'
							};
						case '10001':
							return {
								...item, name: 'JL-BP68W'
							};
						case '10002':
							return {
								...item, name: 'JL-BP67W'
							};
						case '10003':
							return {
								...item, name: 'JL-BP68G'
							};
						case '10004':
							return {
								...item, name: 'JL-BP67G'
							};
						case '10005':
							return {
								...item, name: 'ZK-B872B'
							};
						default:
							return item;
					}
				});
			},
			removeDuplicateDeviceNames() {
				// 按 deviceSn / mac 去重，避免同型号多台设备被 name 合并成一台
				this.list = [...new Map(this.list.map(item => {
					const key = item.deviceSn || item.mac || item.name;
					return [key, item];
				})).values()];
			},
			clearHeartbeatInterval() {
				if (Vue.prototype.$globalTimers.heartbeatInterval) {
					clearInterval(Vue.prototype.$globalTimers.heartbeatInterval);
					Vue.prototype.$globalTimers.heartbeatInterval = null;
				}
				if (Vue.prototype.$globalTimers && Vue.prototype.$globalTimers.BPW6intervalTimer) {
					clearInterval(Vue.prototype.$globalTimers.BPW6intervalTimer);
					Vue.prototype.$globalTimers.BPW6intervalTimer = null;
				}


			},
			getunbind(deviceSn, mac, deviceModelId) {
				if (isBPReaderDeviceSn(deviceSn)) return this.showBPReaderDeviceNotice();
				uni.request({
					url: this.$url_APP_IP + this.$url_getunbind,
					method: 'POST',
					data: {
						deviceSn
					},
					header: {
						'Authorization': 'Bearer ' + uni.getStorageSync('token'),
						'content-type': 'application/x-www-form-urlencoded'
					},
					success: this.handleUnbindSuccess(deviceModelId, mac, deviceSn),
					fail: this.handleUnbindFail
				});
			},
			handleUnbindSuccess(deviceModelId, mac, deviceSn) {
				const bindingContext = getDeviceBindingContext();
				return (res) => {
					if (res.data.code === 200) {
						recordDeviceUnbound(deviceSn, this.list, bindingContext);
						this.queryDevices();
						if (deviceModelId !== '30001') {
							this.clearHeartbeatInterval();
						}
						this.showUnbindSuccessToast();
						this.removeDeviceFromStorageSync(deviceModelId, mac);
						if (deviceModelId !== '30001') {
							setTimeout(() => {
								this.closeBLEConnection(mac);
							}, 2000);
						} else if (Vue.prototype.$globalTimers) {
							Vue.prototype.$globalTimers.isUnbinding = null;
						}
					} else {
						this.showUnbindFailToast();
					}
				};
			},
			showUnbindSuccessToast() {
				uni.showToast({
					title: this.$t('设备已解绑'),
					icon: 'none'
				});
			},
			showUnbindFailToast() {
				uni.showToast({
					title: this.$t('解绑失败'),
					icon: 'none'
				});
			},
			removeDeviceFromStorageSync(deviceModelId, mac) {
				uni.getStorageInfo({
					success: ({
						keys
					}) => {
						if (!keys.includes('listdadsa')) return;
						let uniqueArr = uni.getStorageSync('listdadsa');
						if (!Array.isArray(uniqueArr) || !uniqueArr.length) return;
						const isWeightScale = deviceModelId === '20000' || deviceModelId === '20001';
						if (isWeightScale) {
							// 体脂秤：保持原「EL2 名或 deviceId」语义，仅增强 MAC 比对
							const deviceIndex = uniqueArr.findIndex(item => item && (item.name === 'EL2' ||
								this.isSameListdadsaDeviceId(item.deviceId, mac)));
							if (deviceIndex !== -1) uniqueArr.splice(deviceIndex, 1);
						} else {
							// 血压计等：规范化比对，清掉同设备残留（大小写/冒号不一致时旧逻辑会漏删）
							const before = uniqueArr.length;
							uniqueArr = uniqueArr.filter(item => !this.isSameListdadsaDeviceId(item && item
								.deviceId, mac));
							if (uniqueArr.length === before && mac) {
								const deviceIndex = uniqueArr.findIndex(item => item && item.deviceId === mac);
								if (deviceIndex !== -1) uniqueArr.splice(deviceIndex, 1);
							}
						}
						if (uniqueArr.length === 0) {
							uni.removeStorageSync('listdadsa');
						} else {
							uni.setStorageSync('listdadsa', uniqueArr);
						}
					}
				});
			},
			isBleAlreadyDisconnectedError(err) {
				if (!err) return false;
				const code = err.errCode != null ? err.errCode : err.code;
				if (code === 10004 || code === 10006) return true;
				const msg = err.errMsg ? String(err.errMsg) : '';
				return msg.indexOf('no connection') !== -1 || msg.indexOf('未连接') !== -1;
			},
			onBleConnectionClosedUi(mac) {
				this.applyBleConnectionChange({
					deviceId: mac,
					connected: false
				});
				this.refreshBleConnectionState();
				if (Vue.prototype.$globalTimers) {
					Vue.prototype.$globalTimers.isUnbinding = null;
				}
			},
			closeBLEConnection(mac) {
				const self = this;
				uni.closeBLEConnection({
					deviceId: mac,
					success(res) {
						self.onBleConnectionClosedUi(mac);
					},
					fail(erro) {
						if (self.isBleAlreadyDisconnectedError(erro)) {
							self.onBleConnectionClosedUi(mac);
							return;
						}
						self.onBleConnectionClosedUi(mac);
						// uni.closeBluetoothAdapter();
					}
				});
			},
			handleUnbindFail() {
				uni.showToast({
					title: this.$t('解绑失败'),
					icon: 'none'
				});
			},
			calculateChecksumsss(mac) {
				const bindcommand = new Uint8Array(9);
				bindcommand[0] = 0xE0;
				bindcommand[1] = 0x00;
				bindcommand[2] = 0x06;
				bindcommand[3] = 0x08;
				bindcommand[4] = 0x01;
				bindcommand[5] = 0x01;
				bindcommand[6] = 0x00;
				bindcommand[7] = 0x01;
				bindcommand[8] = 0x01;
				const bindhexCommand = Array.from(bindcommand).map(byte => byte.toString(16).padStart(2, '0')).join('');
				const bindbytesnew = new Uint8Array(bindhexCommand.match(/../g).map(byte => parseInt(byte, 16)));
				const bindformattedBytes = Array.from(bindbytesnew).map(byte => `0x${byte.toString(16).padStart(2, '0')}`);
				const bindbytes333 = bindformattedBytes.map(byte => parseInt(byte, 16));
				let bindsum = 0;
				for (let i = 0; i < bindbytes333.length; i++) {
					bindsum += bindbytes333[i];
				}
				bindsum = bindsum % 256;
				const bindmodifiedCommand = new Uint8Array(bindcommand.length + 1); // 第四个字节的插入，数组长度加1
				bindmodifiedCommand.set(bindcommand.subarray(0, 3), 0);
				bindmodifiedCommand[3] = bindsum;
				bindmodifiedCommand.set(bindcommand.subarray(3), 4);
				const bindhexCommand2 = Array.from(bindmodifiedCommand).map(byte => byte.toString(16).padStart(2, '0'))
					.join('');
				const bindbuffer = this.toArrayBuffer(bindhexCommand2); // 转换为 ArrayBuffer获取设备信息
				uni.writeBLECharacteristicValue({
					deviceId: mac,
					serviceId: "81EEA001-E735-49EC-8A11-7E32CAE1E14E",
					characteristicId: "81EEA003-E735-49EC-8A11-7E32CAE1E14E",
					value: bindbuffer,
					success(res) {
						console.log("0解绑设备：", res)
						uni.removeStorageSync("otadatares")
					},
					fail(err) {
						uni.removeStorageSync("otadatares")
						console.log("1解绑设备：", err)
					}
				})
			},
			calculateChecksumsss1(mac) {
				let that = this
				//优瑞恩手表重启命令：08 00 00 00 00 00 00 00 00 00 00 00 00 00 00 08
				//优瑞恩手表重恢复出厂设置命令：FF 66 66 00 00 00 00 00 00 00 00 00 00 00 00 CC
				const bindbuffer = this.toArrayBuffer("08000000000000000000000000000008"); // 转换为 ArrayBuffer获取设备信息
				uni.writeBLECharacteristicValue({
					deviceId: mac,
					serviceId: "6E40FFF0-B5A3-F393-E0A9-E50E24DCCA9E",
					characteristicId: "6E400002-B5A3-F393-E0A9-E50E24DCCA9E",
					value: bindbuffer,
					success(res) {
						console.log("BPW6解绑设备：", res)
					},
					fail(err) {
						console.log("BPW6解绑设备：", err)
					}
				})
			},
		},
	};
</script>

<style>
	.pagsin {
		padding-top: 10px;
		background: #EFEFF4;
		color: black;
		height: 100vh;
	}

	.pagsin-bound {
		background: #F8F9FB;
		padding-top: 0;
		height: auto;
		min-height: 100vh;
	}

	.bound-page {
		display: flex;
		flex-direction: column;
		box-sizing: border-box;
		padding-bottom: calc(220rpx + env(safe-area-inset-bottom));
	}

	.bound-card {
		align-items: stretch;
		padding: 40rpx 32rpx 32rpx;
	}

	.bound-card .empty-tip-card {
		background: #FFFFFF;
		border: 1rpx solid #EEF2F6;
		box-shadow: 0 6rpx 20rpx rgba(16, 24, 40, 0.06);
		margin-bottom: 28rpx;
	}

	.bound-card .list-container {
		width: 100%;
		padding: 0 0 40rpx;
		margin: 0;
		box-sizing: border-box;
	}

	.bound-card .list-item {
		background-color: #FFFFFF;
		border-radius: 24rpx;
		margin: 0 8rpx 16rpx;
		padding: 16rpx 12rpx 20rpx;
		box-shadow: 0 6rpx 20rpx rgba(16, 24, 40, 0.08);
		border: 1rpx solid #F0F2F5;
	}

	.bound-card .item-content {
		height: auto;
		min-height: 320rpx;
	}

	.bound-card .imagesd {
		width: 70%;
		height: 160rpx;
		margin-top: 8rpx;
	}

	.bound-card .imagesd.virtual-device-image {
		/* 补偿图片四周留白，使图标主体与手表图片接近等高。 */
		transform: scale(1.15);
	}

	.bound-card .xinghao {
		font-size: 24rpx;
		color: #1A2B4A;
		margin-top: 12rpx;
	}

	.device-sn {
		font-size: 20rpx;
		color: #8A97AB;
		padding-bottom: 10rpx;
		text-align: center;
		word-break: break-all;
	}

	.bound-card .device-ble-status-badge {
		margin-top: 8rpx;
		padding: 8rpx 20rpx;
		font-size: 22rpx;
		border-radius: 999rpx;
		min-width: 120rpx;
	}

	.bound-card .device-ble-status-badge.is-off {
		color: #FFFFFF;
		background: #C8CDD4;
	}

	.bound-card .device-ble-status-badge.is-on {
		color: #FFFFFF;
		background: #3298F7;
	}

	.bound-card .device-set-wifi-btn {
		margin-top: 12rpx;
		padding: 8rpx 28rpx;
		font-size: 22rpx;
		color: #3298F7;
		border: 1rpx solid #3298F7;
		border-radius: 999rpx;
		background: #FFFFFF;
	}

	.bound-bottom {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 20;
		margin-top: 0;
		padding: 24rpx 0 calc(24rpx + env(safe-area-inset-bottom));
		background: #F8F9FB;
	}

	.bound-bottom .button_bg_color {
		box-shadow: none;
	}

	.list-container {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		padding: 0 10px 160px 10px;
		justify-content: space-between;
		gap: 10px;
	}

	.list-item {
		background-color: white;
		border-radius: 20px;
		margin: 5px;
		padding: 5px;
		box-sizing: border-box;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
	}

	.list-item.active {
		border: 2px solid #3298F7;
	}

	.item-content {
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		height: 200px;
	}

	.imagesd {
		width: 100%;
		object-fit: contain;
		margin-top: 10px;
	}

	.xinghao {
		text-align: center;
		display: flex;
		flex-direction: row;
		margin-top: 10px;
	}

	.device-ble-status-badge {
		margin-top: 6px;
		padding: 4px 10px;
		font-size: 11px;
		border-radius: 999px;
		text-align: center;
	}

	.device-ble-status-badge.is-on {
		color: #0a7;
		background: #e6f7f0;
	}

	.device-ble-status-badge.is-off {
		color: #888;
		background: #f0f0f0;
	}

	.device-set-wifi-btn {
		margin-top: 8px;
		padding: 4px 12px;
		font-size: 12px;
		color: #3298F7;
		border: 1px solid #3298F7;
		border-radius: 999px;
		text-align: center;
	}

	.bottom-bar {
		width: 100vw;
		height: 100px;
		position: fixed;
		bottom: 0;
		display: flex;
		flex-direction: column;
		padding: 40rpx 0 20px;
	}

	.button_bg_color {
		display: flex;
		justify-content: center;
		align-items: center;
		width: auto;
		margin: 0 20px;
		height: 48px;
		font-size: 16px;
		font-weight: 600;
		color: white !important;
		border-radius: 100px;
		border: none !important;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
	}

	.pagsin-empty {
		background: #F8F9FB;
		padding-top: 0;
	}

	.empty-page {
		min-height: 100vh;
		padding: 24rpx 32rpx 48rpx;
		box-sizing: border-box;
		display: flex;
		flex-direction: column;
	}

	.empty-page.bound-page {
		padding-bottom: calc(220rpx + env(safe-area-inset-bottom));
	}

	.hs-header {
		display: flex;
		flex-direction: row;
		justify-content: space-between;
		align-items: flex-start;
		margin-bottom: 28rpx;
	}

	.hero-img {
		width: 68px;
		height: 68px;
		border-radius: 50%;
		flex-shrink: 0;
		object-fit: contain;
	}

	.empty-header {
		margin-top: 15px;
		margin-bottom: 32rpx;
	}

	.empty-title {
		display: block;
		font-size: 44rpx;
		font-weight: 700;
		color: #1A2B4A;
		line-height: 1.3;
		margin-bottom: 12rpx;
	}

	.empty-subtitle {
		display: block;
		font-size: 26rpx;
		color: #8A97AB;
		line-height: 1.5;
	}

	.empty-card {
		background: #FFFFFF;
		border-radius: 40rpx;
		padding: 48rpx 40rpx 40rpx;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.empty-illustration {
		width: 520rpx;
		height: 320rpx;
		margin-bottom: 32rpx;
	}

	.empty-card-title {
		font-size: 34rpx;
		font-weight: 700;
		color: #1A2B4A;
		text-align: center;
		margin-bottom: 16rpx;
	}

	.empty-card-desc {
		font-size: 26rpx;
		color: #8A97AB;
		text-align: center;
		line-height: 1.5;
		margin-bottom: 40rpx;
		padding: 0 16rpx;
	}

	.empty-add-btn {
		width: 100%;
		height: 96rpx;
		background: #007AFF;
		border-radius: 999rpx;
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
		margin-bottom: 24rpx;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
	}

	.empty-add-icon {
		width: 40rpx;
		height: 40rpx;
		border-radius: 50%;
		border: 2rpx solid rgba(255, 255, 255, 0.9);
		display: flex;
		align-items: center;
		justify-content: center;
		margin-right: 16rpx;
	}

	.empty-add-plus {
		color: #FFFFFF;
		font-size: 28rpx;
		font-weight: 500;
		line-height: 1;
		margin-top: -2rpx;
	}

	.empty-add-text {
		color: #FFFFFF;
		font-size: 32rpx;
		font-weight: 600;
	}

	.empty-tip-card {
		width: 100%;
		background: #EBF5FF;
		border-radius: 24rpx;
		padding: 24rpx 28rpx;
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
	}

	.empty-tip-icon-wrap {
		width: 72rpx;
		height: 72rpx;
		border-radius: 50%;
		display: flex;
		align-items: center;
		justify-content: center;
		flex-shrink: 0;
		margin-right: 20rpx;
	}

	.empty-tip-icon {
		width: 72rpx;
		height: 72rpx;
		border-radius: 50%;
	}

	.empty-tip-body {
		flex: 1;
		min-width: 0;
		padding-top: 4rpx;
	}

	.empty-tip-title {
		display: block;
		font-size: 28rpx;
		font-weight: 700;
		color: #1A2B4A;
		margin-bottom: 8rpx;
	}

	.empty-tip-desc {
		display: block;
		font-size: 24rpx;
		color: #8A97AB;
		line-height: 1.5;
	}

	.empty-bottom {
		margin-top: auto;
		padding-top: 48rpx;
	}

	.empty-remove-btn {
		background: #DBDBDB !important;
		box-shadow: none !important;
	}

	.empty-footer-note {
		display: block;
		margin-top: 24rpx;
		text-align: center;
		font-size: 24rpx;
		color: #AEAEB2;
		line-height: 1.4;
	}
</style>
