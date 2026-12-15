<template>
	<view class="page">
		<view v-if="showManualSection" class="group-title">
			<view style="margin-bottom: 20px;">{{$t("说明书")}}</view>
			<!-- <view style="margin-top: 20px;" @click="openUrl(shuomingurl)" hover-class="hover">
				<text class="link-text-1">{{shuomingurl}}</text>
			</view> -->
			<view v-for="item in manualLinks" :key="item.url" @click="openUrl(item.url)" hover-class="hover">
				<text class="link-text-1 manual-link">{{item.title}}</text>
			</view>
		</view>
		<view v-for="(group, idx) in videoGroups" :key="idx" class="group">
			<view class="group-title">{{ group.title }}</view>
			<view v-for="item in group.list" :key="item.url" class="link-row" hover-class="hover"
				@click="openUrl(item.url)">
				<image class="icon" :src="`/static/image/${item.platform}.png`" mode="aspectFit" />
				<text class="link-text">{{ item.url }}</text>
			</view>
		</view>
	</view>
</template>

<script>
	import { isInChinaByIP } from '@/pages/api/isInChinaByIP.js'
	export default {
		data() {
			return {
				showManualSection: false,
				shuomingurl: "https://jakob-techs.com/download/1369/?tmstv=1763798608",
				manualLinks: [{
						title: this.$t('血压计手册'),
						url: 'https://cdn.shopify.com/s/files/1/0983/0511/4404/files/B872_manual_small.pdf?v=1792367687'
					},
					{
						title: this.$t('血压计快速指南'),
						url: 'https://cdn.shopify.com/s/files/1/0983/0511/4404/files/WiFi_BP_Quick_Start_Guide.pdf?v=1792467681'
					}
				],
				// shuomingurl: "https://jakob-techs.com/documentations/",
				/* 维护这一份数组即可 */
				videoGroups: [{
						title: this.$t('臂式血压计的安装'),
						list: [{
								platform: 'youtube',
								url: 'https://youtube.com/shorts/54XE0ObAjFo?si=j0zdnKQlXLeUlS7P'
							},
							{
								platform: 'douyin',
								url: 'https://v.douyin.com/x_YXqhmY224/'
							}
						]
					},
					{
						title: this.$t('臂式血压计的测试方法'),
						list: [{
								platform: 'youtube',
								url: 'https://youtube.com/shorts/PfvazIqB-dY?si=WfqWz1dK_16d7rI_'
							},
							{
								platform: 'douyin',
								url: 'https://v.douyin.com/3RqPiUbBAfk/ o@D.Uy 06/24 aAG:/'
							}
						]
					},
					{
						title: this.$t('设置臂式血压计的方法'),
						list: [{
								platform: 'youtube',
								url: 'https://youtube.com/shorts/-1y8wscKL3w?si=yNCrVHSdMDqVRWhw'
							},
							{
								platform: 'douyin',
								url: 'https://v.douyin.com/94Qh_vr1IEc/ Fho:/ j@P.XZ 05/26'
							}
						]
					},
					{
						title: this.$t('臂式血压计如何和手机APP配对'),
						list: [{
								platform: 'youtube',
								url: 'https://youtube.com/shorts/4tsayKqQT7E?si=7yvya8OZ7CCgxXh7'
							},
							{
								platform: 'douyin',
								url: 'https://v.douyin.com/Vcgmd6wxrDc/'
							}
						]
					},
					{
						title: this.$t('如何在血压计上切换用户'),
						list: [{
								platform: 'youtube',
								url: 'https://youtube.com/shorts/tm2MA8GuQLc?si=5mawjCpKbRLEIVTk'
							},
							{
								platform: 'douyin',
								url: 'https://v.douyin.com/sqZdB2meL8s/ HIi:/ L@w.Fh 01/01'
							}
						]
					},
					{
						title: this.$t('如何查看血压计的历史数据'),
						list: [{
								platform: 'youtube',
								url: 'https://youtube.com/shorts/2OxaXqYZrOg?si=J1zY_rCPi-GihTSO'
							},
							{
								platform: 'douyin',
								url: 'https://v.douyin.com/v9ndbdDIQcA/ gBT:/ 02/05 P@K.JV'
							}
						]
					}
				].filter(g => g.list.length), // 过滤空分组
			}
		},

		onLoad(opte) {
			uni.setNavigationBarTitle({
				title: this.$t('臂式电子血压计使用指南')
			})
			isInChinaByIP().then(isInChina => {
				this.showManualSection = isInChina === false
			}).catch(() => {
				this.showManualSection = false
			})
		},

		methods: {
			openUrl(url) {
				// #ifdef APP-PLUS
				if (/\.pdf(?:[?#]|$)/i.test(url)) {
					plus.runtime.openURL(url);
					return;
				}
				// #endif
				uni.navigateTo({
					url: "../../my/vidohelp/Webview2?id=" + url + "&name=" + this.$t('臂式电子血压计使用指南')
				})
			}
		}
	}
</script>

<style scoped>
	.page {
		padding: 20rpx 32rpx 120rpx;
	}

	.group-title {
		margin: 40rpx 0 16rpx;
		font-size: 32rpx;
		font-weight: 600;
		color: #000;
	}

	.link-row {
		display: flex;
		align-items: center;
		background: #fff;
		border-radius: 12px;
		padding: 12px;
		margin-bottom: 20rpx;
		box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
	}

	.hover {
		opacity: 0.7;
		/* 点击时颜色 */
		transform: scale(0.96);
		/* 可选：微缩放增强反馈 */
	}

	.icon {
		width: 28px;
		height: 28px;
		margin-right: 12px;
		flex-shrink: 0;
	}

	.link-text {
		flex: 1;
		font-size: 14px;
		color: #3298F7;
		word-break: break-all;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.link-text-1 {
		display: flex;
		align-items: center;
		background: #fff;
		border-radius: 12px;
		padding: 12px;
		color: #3298F7;
		margin-bottom: 20rpx;
		box-shadow: 0 1px 4px rgba(0, 0, 0, 0.2);
		word-break: break-all;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.manual-link {
		white-space: normal;
	}
</style>
