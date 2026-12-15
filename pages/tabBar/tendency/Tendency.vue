<template>
	<view class="pagedsismj">
		<MeasurementTimezoneConfirm ref="measurementTimezoneConfirm" :active="measurementZoneActive"
			:base-url="$url_APP_IP" />
		<view class="pagedsismj_2">
			<view class="title_time">
				<view v-if="WEEK" class="button_time_1" @tap="button_WEEK">{{$t('周')}}</view>
				<view v-else class="button_time_2" @tap="button_WEEK">{{$t('周')}}</view>
				<view class="view_bor"></view>
				<view v-if="MON" class="button_time_1" @tap="button_MON">{{$t('月')}}</view>
				<view v-else class="button_time_2" @tap="button_MON">{{$t('月')}}</view>
				<view class="view_bor"></view>
				<view v-if="YEAR" class="button_time_1" @tap="button_YEAR">{{$t('年')}}</view>
				<view v-else class="button_time_2" @tap="button_YEAR">{{$t('年')}}</view>
			</view>
			<view class="pagedsismj_3">
				<view class="pagedsismj_4">
					<picker @change="types_change" :value="types_index" :range="types_array">
						<view class="pagedsismj_5">
							<image v-if="Number(types_index) === 0" lazy-load src="/static/page_icon/shoubiao.png"
								class="device_picker_icon" mode="aspectFit" />
							<image v-else-if="Number(types_index) === 1" lazy-load src="/static/page_icon/lanya.png"
								class="device_picker_icon" mode="aspectFit" />
							<image v-else lazy-load src="../../../static/icons/6.png" class="device_picker_icon"
								mode="aspectFit" />
							<view class="device_picker_text">{{types_array[types_index]}}</view>
							<uni-icons type="bottom" size="14" color="#999999"></uni-icons>
						</view>
					</picker>
				</view>
				<view v-if="data_type === 0" class="data_type_0">
					<picker fields="day" mode="date" @change="bindDateChange1">
						<view class="date_picker_row">
							<view class="date_picker_text">{{date_0}}</view>
							<uni-icons type="bottom" size="14" color="#999999"></uni-icons>
						</view>
					</picker>
				</view>
				<view v-else-if="data_type === 1" class="data_type_0">
					<picker fields="month" mode="date" @change="bindDateChange2">
						<view class="date_picker_row">
							<view class="date_picker_text">{{date_1}}</view>
							<uni-icons type="bottom" size="14" color="#999999"></uni-icons>
						</view>
					</picker>
				</view>
				<view v-else-if="data_type === 2" class="data_type_0">
					<picker fields="year" mode="date" @change="bindDateChange3">
						<view class="date_picker_row">
							<view class="date_picker_text">{{date_2}}</view>
							<uni-icons type="bottom" size="14" color="#999999"></uni-icons>
						</view>
					</picker>
				</view>
				<view class="pagedsismj_6">
					<view class="ziti" :class="{ 'metric-active': act === $t('平均') }" @click="button_pingju()">
						{{$t('平均')}}
					</view>
					<view class="ziti_1" :class="{ 'metric-active': act1 === $t('最高') }" @click="button_zuigao()">
						{{$t('最高')}}
					</view>
				</view>
			</view>
		</view>
		<view v-if="tendentypes" class="pagedsismj_1">
			<view class="table_bg">
				<view class="chart_card_title">{{$t('血压趋势')}}</view>
				<view class="table_jjj_1">
					<view class="chart_summary_left">
						<view class="pingjun_3">{{$t('平均')}}</view>
						<view class="bp_summary_value">
							<text class="bp_sys">{{Systolic_blood_pressure}}</text>
							<text class="bp_slash"> / </text>
							<text class="bp_dia">{{Diastolic_blood_pressure}}</text>
						</view>
						<text class="bp_unit"> {{Blood}}</text>
					</view>
					<view class="chart_summary_divider"></view>
					<view class="chart_summary_legend">
						<view class="chart_legend_item">
							<view class="pingjun_1"></view>
							<text class="chart_legend_text">{{$t('收缩压')}}</text>
						</view>
						<view class="chart_legend_item">
							<view class="pingjun_2"></view>
							<text class="chart_legend_text">{{$t('舒张压')}}</text>
						</view>
					</view>
				</view>
				<view class="charts-box">
					<qiun-data-charts :canvas2d="true" type="line" canvas-id="10086" :opts="xeuyaopts"
						:chartData="chartData" :optsWatch="true" :reshow="bpChartReshow" />
				</view>
			</view>
			<view class="icon_item_bgsdsadsa">
				<view class="icon_item_bg_1 icon_circle_blue">
					<uni-icons type="heart-filled" size="22" color="#3298F7"></uni-icons>
				</view>
				<view class="typesstyle_title">
					<view class="card_item_title">{{$t('最近血压')}}</view>
					<view class="bp_summary_value bp_summary_value_sm">
						<text class="bp_sys">{{lately_Systolic_blood_pressure}}</text>
						<text class="bp_slash"> / </text>
						<text class="bp_dia">{{lately_Diastolic_blood_pressure}}</text>
						<text class="bp_unit"> {{Blood}}</text>
					</view>
					<view class="card_meta_row">
						<uni-icons type="heart" size="12" color="#999999"></uni-icons>
						<text class="card_meta_text">{{lately_pulse}} bpm</text>
					</view>
				</view>
				<view class="card_right_area">
					<view class="status_badge" @tap="BMI_tap">
						<view class="xueya_type" :style="bg(lately_Blood_pressure)" />
						<text class="status_badge_text">{{lately_Blood_pressure}}</text>
					</view>
					<!-- <uni-icons type="right" size="16" color="#C0C4CC"></uni-icons> -->
				</view>
			</view>
			<view class="icon_item_bg">
				<view class="icon_item_bg_1 icon_circle_green">
					<uni-icons type="bars" size="22" color="#34C759"></uni-icons>
				</view>
				<view class="typesstyle_title">
					<view class="card_item_title">{{$t('平均血压')}}</view>
					<view class="bp_summary_value bp_summary_value_sm">
						<text class="bp_sys">{{average_Systolic_blood_pressure}}</text>
						<text class="bp_slash"> / </text>
						<text class="bp_dia">{{average_Diastolic_blood_pressure}}</text>
						<text class="bp_unit"> {{Blood}}</text>
					</view>
					<view class="card_meta_row">
						<uni-icons type="heart" size="12" color="#999999"></uni-icons>
						<text class="card_meta_text">{{average_pulse}} bpm</text>
					</view>
				</view>
				<view class="card_right_area">
					<view class="status_badge" @tap="BMI_tap">
						<view class="xueya_type" :style="bg(average_Blood_pressure)" />
						<text class="status_badge_text">{{average_Blood_pressure}}</text>
					</view>
					<!-- <uni-icons type="right" size="16" color="#C0C4CC"></uni-icons> -->
				</view>
			</view>
			<view class="icon_item_bg">
				<view class="icon_item_bg_1 icon_circle_orange">
					<uni-icons type="arrow-up" size="22" color="#FC7F41"></uni-icons>
				</view>
				<view class="typesstyle_title">
					<view class="card_item_title">{{$t('最高血压')}}</view>
					<view class="bp_summary_value bp_summary_value_sm">
						<text class="bp_sys">{{Maximum_Systolic_blood_pressure}}</text>
						<text class="bp_slash"> / </text>
						<text class="bp_dia">{{Maximum_Diastolic_blood_pressure}}</text>
						<text class="bp_unit"> {{Blood}}</text>
					</view>
					<view class="card_meta_row">
						<uni-icons type="heart" size="12" color="#999999"></uni-icons>
						<text class="card_meta_text">{{Maximum_pulse}} bpm</text>
					</view>
				</view>
				<view class="card_right_area">
					<view class="status_badge" @tap="BMI_tap">
						<view class="xueya_type" :style="bg(Maximum_Blood_pressure)" />
						<text class="status_badge_text">{{Maximum_Blood_pressure}}</text>
					</view>
					<!-- <uni-icons type="right" size="16" color="#C0C4CC"></uni-icons> -->
				</view>
			</view>
			<view class="icon_item_bg">
				<view class="icon_item_bg_1 icon_circle_blue">
					<uni-icons type="arrow-down" size="22" color="#3298F7"></uni-icons>
				</view>
				<view class="typesstyle_title">
					<view class="card_item_title">{{$t('最低血压')}}</view>
					<view class="bp_summary_value bp_summary_value_sm">
						<text class="bp_sys">{{Minimum_Systolic_blood_pressure}}</text>
						<text class="bp_slash"> / </text>
						<text class="bp_dia">{{Minimum_Diastolic_blood_pressure}}</text>
						<text class="bp_unit"> {{Blood}}</text>
					</view>
					<view class="card_meta_row">
						<uni-icons type="heart" size="12" color="#999999"></uni-icons>
						<text class="card_meta_text">{{Minimum_pulse}} bpm</text>
					</view>
				</view>
				<view class="card_right_area">
					<view class="status_badge" @tap="BMI_tap">
						<view class="xueya_type" :style="bg(Minimum_Blood_pressure)" />
						<text class="status_badge_text">{{Minimum_Blood_pressure}}</text>
					</view>
					<!-- <uni-icons type="right" size="16" color="#C0C4CC"></uni-icons> -->
				</view>
			</view>
		</view>
		<view v-else class="pagedsismj_1">
			<view class="table_bg">
				<view class="chart_card_title">{{$t('体重趋势')}}</view>
				<view class="text_title_types_1">
					<view class="weight_summary_item">
						<text class="text_title_types_2">{{$t('最近7天平均体重')}}/{{ newweightKG }}</text>
						<view class="weight_summary_value">{{Mean_value}}</view>
					</view>
					<view class="weight_summary_item">
						<text class="text_title_types_2">BMI</text>
						<view class="weight_summary_value">{{bmi}}</view>
					</view>
					<view class="weight_summary_item">
						<text class="text_title_types_2">{{$t('变化速度')}}</text>
						<view class="weight_summary_value">{{weight_value}}</view>
					</view>
				</view>
				<view class="charts-box">
					<qiun-data-charts :canvas2d="true" type="line" canvas-id="10011" :opts="tizhonngopts"
						:chartData="chartData2" :optsWatch="true" :reshow="weightChartReshow" />
				</view>
			</view>
			<view class="icon_item_bg">
				<view class="icon_item_bg_1 icon_circle_blue">
					<image lazy-load src="../../../static/icons/6.png" class="img_iocn_bg" mode="aspectFit" />
				</view>
				<view class="typesstyle_title">
					<view class="card_item_title">{{$t('今日体重')}}</view>
					<view class="weight_card_values">
						<view class="weight_card_col">
							<view class="text_item_bg">{{$t('最高体重')}}/{{newweightKG}}</view>
							<view class="text_item_bg_1">{{max_weight}}</view>
						</view>
						<view class="weight_card_col">
							<view class="text_item_bg">{{$t('最低体重')}}/{{newweightKG}}</view>
							<view class="text_item_bg_1">{{min_weight}}</view>
						</view>
						<view class="weight_card_col">
							<view class="text_item_bg">{{$t('平均体重')}}/{{newweightKG}}</view>
							<view class="text_item_bg_1">{{avg_weight}}</view>
						</view>
					</view>
				</view>
				<view class="card_right_area">
					<view class="status_badge" @tap="BMI_tap2">
						<view class="xueya_type" :style="bg1(level_weight)" />
						<text class="status_badge_text">{{level_weight}}</text>
					</view>
					<uni-icons type="right" size="16" color="#C0C4CC"></uni-icons>
				</view>
			</view>
			<view class="icon_item_bg_toast">{{Detection_result}}</view>
			<uni-fab ref="fab" :pattern="pattern1" horizontal="right" vertical="bottom" direction="horizontal"
				@fabClick="fabClick" />
		</view>
		<view>
			<uni-popup ref="tizhong_popup" :mask-click="false">
				<view class="popupsdind">
					<view class="popupsdind-header">
						<view class="popupsdind-header-side" @click="tz_closess()">
							<text class="popupsdind-close">✖</text>
						</view>
						<view class="popupsdind-header-center">
							<picker fields="day" mode="date" :value="birthday2" @change="bindDateChange2s"
								:end='endtimesss'>
								<view class="popupsdind-date">
									<text class="popupsdind-date-text">{{birthday2}}</text>
									<uni-icons type="bottom" size="16"></uni-icons>
								</view>
							</picker>
						</view>
						<view class="popupsdind-header-side"></view>
					</view>
					<view class="popupsdind-body">
						<view class="popupsdind_1">
							<input type="digit" v-model="tizhong" :placeholder="$t('请输入体重')" class="popupsdind-input" />
							<text class="popupsdind-unit">{{newweightKG}}</text>
						</view>
					</view>
					<button @tap="jitizhong_tc()" class="butonsd">{{$t('确认')}}</button>
				</view>
			</uni-popup>
		</view>
		<view class="showTotal" v-show="fillOut">
			<view class="over">
				<view class="show">
					<view class="showTotal-header">
						<view class="showTotal-date">{{showTotal_date}}</view>
						<view class="showTotal-tip-row">
							<view class="showTotal-divider"></view>
							<view class="showTotal-tip">{{$t('确保每天摄入足够的水')}}</view>
						</view>
					</view>
					<view class="showTotal-actions">
						<view class="showTotal-action-item" @click="Keep()">
							<view class="showTotal-action-icon">
								<image lazy-load src="../../../static/icons/6.png" mode="aspectFit"
									class="showTotal-icon-img"></image>
							</view>
							<text class="showTotal-action-label">{{$t('记体重')}}</text>
						</view>
						<view class="showTotal-action-item" @click="Body_circumference()">
							<view class="showTotal-action-icon">
								<image lazy-load src="../../../static/icons/7.png" mode="aspectFit"
									class="showTotal-icon-img"></image>
							</view>
							<text class="showTotal-action-label">{{$t('记体围')}}</text>
						</view>
					</view>
					<view class="showTotal-close" @click="ddclosess()">
						<uni-icons size="24" type="closeempty" color="#3298F7"></uni-icons>
					</view>
				</view>
			</view>
		</view>
		<view>
			<uni-popup ref="tihzi_popup_hd" :mask-click="false" @change="onTihziPopupHdChange">
				<view class="uni_popup_bg">
					<view class="popupsdind-header">
						<view class="popupsdind-header-side" @click="hd_closess()">
							<text class="popupsdind-close">✖</text>
						</view>
						<view class="popupsdind-header-center">
							<view class="popupsdind-date" @click="dataclick1()">
								<text class="popupsdind-date-text">{{birthday1}}</text>
								<uni-icons type="bottom" size="16"></uni-icons>
							</view>
						</view>
						<view class="popupsdind-header-side" style="justify-content: flex-end;" @click="sdsr()">
							<text class="popupsdind-link">{{$t('手动输入')}}</text>
						</view>
					</view>
					<scroll-view scroll-y="true" class="scroll-Y">
						<view>
							<view style="display: flex;justify-content: space-between;margin-top: 10px;">
								<view class="title_select_ruler">{{$t('胸围')}}</view>
								<view style="display: flex;justify-content: center; flex-direction: row;">
									<view style="font-weight: bold;font-size: 18px;">{{xw_value}}</view>
									<text style="margin-left: 5px;">{{circumferenceUnit}}</text>
								</view>
								<text></text>
							</view>
							<view style="width: 90vw;margin-top: 10px;" v-if="tihziRulerReady >= 1">
								<select-ruler :key="circumferenceUnitIndex" :min="0" :max="circumferenceRulerMax"
									:disable="false" :multiple="10" :point="1"
									:defaultValue="circumferenceRulerValue(xw_value)"
									@change="xw_value = $event"></select-ruler>
							</view>
							<view style="display: flex;justify-content: space-between;margin-top: 20px;">
								<view class="title_select_ruler">{{$t('腰围')}}</view>
								<view style="display: flex;justify-content: center; flex-direction: row;">
									<view style="font-weight: bold;font-size: 18px;">{{yw_value}}</view>
									<text style="margin-left: 5px;">{{circumferenceUnit}}</text>
								</view>
								<text></text>
							</view>
							<view style="width: 90vw;padding: 10px;" v-if="tihziRulerReady >= 2">
								<select-ruler :key="circumferenceUnitIndex" :min="0" :max="circumferenceRulerMax"
									:disable="false" :multiple="10" :point="1"
									:defaultValue="circumferenceRulerValue(yw_value)"
									@change="yw_value = $event"></select-ruler>
							</view>
							<view style="display: flex;justify-content: space-between;margin-top: 20px;">
								<view class="title_select_ruler">{{$t('臀围')}}</view>
								<view style="display: flex;justify-content: center; flex-direction: row;">
									<view style="font-weight: bold;font-size: 18px;">{{tw_value}}</view>
									<text style="margin-left: 5px;">{{circumferenceUnit}}</text>
								</view>
								<text></text>
							</view>
							<view style="width: 90vw;padding: 10px;" v-if="tihziRulerReady >= 3">
								<select-ruler :key="circumferenceUnitIndex" :min="0" :max="circumferenceRulerMax"
									:disable="false" :multiple="10" :point="1"
									:defaultValue="circumferenceRulerValue(tw_value)"
									@change="tw_value = $event"></select-ruler>
							</view>
							<view style="display: flex;justify-content: space-between;margin-top: 20px;">
								<view class="title_select_ruler">{{$t('上臂围')}}</view>
								<view style="display: flex;justify-content: center; flex-direction: row;">
									<view style="font-weight: bold;font-size: 18px;">{{stw_value}}</view>
									<text style="margin-left: 5px;">{{circumferenceUnit}}</text>
								</view>
								<text></text>
							</view>
							<view style="width: 90vw;padding: 10px;" v-if="tihziRulerReady >= 4">
								<select-ruler :key="circumferenceUnitIndex" :min="0" :max="circumferenceRulerMax"
									:disable="false" :multiple="10" :point="1"
									:defaultValue="circumferenceRulerValue(stw_value)"
									@change="stw_value = $event"></select-ruler>
							</view>
							<view style="display: flex;justify-content: space-between;margin-top: 20px;">
								<view class="title_select_ruler">{{$t('大腿围')}}</view>
								<view style="display: flex;justify-content: center; flex-direction: row;">
									<view style="font-weight: bold;font-size: 18px;">{{dtw_value}}</view>
									<text style="margin-left: 5px;">{{circumferenceUnit}}</text>
								</view>
								<text></text>
							</view>
							<view style="width: 90vw;padding: 10px;" v-if="tihziRulerReady >= 5">
								<select-ruler :key="circumferenceUnitIndex" :min="0" :max="circumferenceRulerMax"
									:disable="false" :multiple="10" :point="1"
									:defaultValue="circumferenceRulerValue(dtw_value)"
									@change="dtw_value = $event"></select-ruler>
							</view>
							<view style="display: flex;justify-content: space-between;margin-top: 20px;">
								<view class="title_select_ruler">{{$t('小腿围')}}</view>
								<view style="display: flex;justify-content: center; flex-direction: row;">
									<view style="font-weight: bold;font-size: 18px;">{{xtw_value}}</view>
									<text style="margin-left: 5px;">{{circumferenceUnit}}</text>
								</view>
								<text></text>
							</view>
							<view style="width: 90vw;padding: 10px;" v-if="tihziRulerReady >= 6">
								<select-ruler :key="circumferenceUnitIndex" :min="0" :max="circumferenceRulerMax"
									:disable="false" :multiple="10" :point="1"
									:defaultValue="circumferenceRulerValue(xtw_value)"
									@change="xtw_value = $event"></select-ruler>
							</view>
						</view>
						<button @tap="select_ruler()"
							style="margin: 40px 50px 20px 50px; border-radius: 30px;background: #3298F7;color: white;">{{$t('确认')}}</button>
					</scroll-view>
				</view>
			</uni-popup>
		</view>
		<view>
			<uni-popup ref="tihzi_popup_sd" :mask-click="false">
				<view class="uni_popup_bg">
					<view class="popupsdind-header">
						<view class="popupsdind-header-side" @click="sd_closess()">
							<text class="popupsdind-close">✖</text>
						</view>
						<view class="popupsdind-header-center">
							<view class="popupsdind-date" @click="dataclick()">
								<text class="popupsdind-date-text">{{birthday111}}</text>
								<uni-icons type="bottom" size="16"></uni-icons>
							</view>
						</view>
						<view class="popupsdind-header-side" style="justify-content: flex-end;" @click="hdsr()">
							<text class="popupsdind-link">{{$t('滑动输入')}}</text>
						</view>
					</view>
					<scroll-view scroll-y="true" class="scroll-Y">
						<view style="padding-bottom: 10px;">
							<view style="padding: 10px;">
								<view class="popupsdind_1">
									<input type="digit" v-model="xiongwei" :placeholder="$t('请输入胸围')"
										class="popupsdind-input" />
									<text class="popupsdind-unit">{{circumferenceUnit}}</text>
								</view>
								<view class="popupsdind_1" style="margin-top: 20px;">
									<input type="digit" v-model="yaowei" :placeholder="$t('请输入腰围')"
										class="popupsdind-input" />
									<text class="popupsdind-unit">{{circumferenceUnit}}</text>
								</view>
								<view class="popupsdind_1" style="margin-top: 20px;">
									<input type="digit" v-model="tunwei" :placeholder="$t('请输入臀围')"
										class="popupsdind-input" />
									<text class="popupsdind-unit">{{circumferenceUnit}}</text>
								</view>
								<view class="popupsdind_1" style="margin-top: 20px;">
									<input type="digit" v-model="shangtunwei" :placeholder="$t('请输入上臂围')"
										class="popupsdind-input" />
									<text class="popupsdind-unit">{{circumferenceUnit}}</text>
								</view>
								<view class="popupsdind_1" style="margin-top: 20px;">
									<input type="digit" v-model="datuiwei" :placeholder="$t('请输入大腿围')"
										class="popupsdind-input" />
									<text class="popupsdind-unit">{{circumferenceUnit}}</text>
								</view>
								<view class="popupsdind_1" style="margin-top: 20px;">
									<input type="digit" v-model="xiaotuiwei" :placeholder="$t('请输入小腿围')"
										class="popupsdind-input" />
									<text class="popupsdind-unit">{{circumferenceUnit}}</text>
								</view>
							</view>
							<button @tap="popup_sd()" class="butonsd">{{$t('确认')}}</button>
						</view>
					</scroll-view>
				</view>
			</uni-popup>
		</view>
		<view>
			<uni-popup ref="popup" :mask-click="false">
				<view class="xueyastyle">
					<view style="font-size: 17px; font-weight: 600;">{{$t("血压分类")}}</view>
					<view style="font-size: 14px; font-weight: 400;margin-top: 10px;color: #999999;">
						{{$t("根据WHOISH的血压分类2020年修订版")}}
					</view>
					<view
						style="background:#222328; color: white;padding: 10px; margin:10px 10px 0 10px; display: flex;justify-content: center; align-items: center;width: 90%;">
						<view style="flex: 1;text-align: center;">{{$t("血压类别")}}</view>
						<view style="flex: 1;text-align: center;">{{$t("收缩压")}}</view>
						<view style="flex: 1;text-align: center;">{{$t("和或")}}</view>
						<view style="flex: 1;text-align: center;">{{$t("舒张压")}}</view>
					</view>
					<view
						style="background:#FFF176; color: black;padding: 10px; margin:0 10px; display: flex;justify-content: center; align-items: center;width: 90%;">
						<view style="flex: 1;text-align: center;">{{$t("血压偏低")}}</view>
						<view style="flex: 1;text-align: center;">&lt;90</view>
						<view style="flex: 1;text-align: center;">{{$t("或")}}</view>
						<view style="flex: 1;text-align: center;">&lt;60</view>
					</view>
					<view
						style="background:#A6CE39; color: black;padding: 10px; margin:0 10px; display: flex;justify-content: center; align-items: center;width: 90%;">
						<view style="flex: 1;text-align: center;">{{$t("正常血压")}}</view>
						<view style="flex: 1;text-align: center;">91-120</view>
						<view style="flex: 1;text-align: center;">{{$t("和")}}</view>
						<view style="flex: 1;text-align: center;">61-80</view>
					</view>
					<view
						style="background:#FFEC01; color: black;padding: 10px; margin:0 10px; display: flex;justify-content: center; align-items: center;width: 90%;">
						<view style="flex: 1;text-align: center;">{{$t("正常高血压值")}}</view>
						<view style="flex: 1;text-align: center;">121-140</view>
						<view style="flex: 1;text-align: center;">{{$t("或")}}</view>
						<view style="flex: 1;text-align: center;">81-90</view>
					</view>
					<view
						style="background:#FFB602; color: black;padding: 10px; margin:0 10px; display: flex;justify-content: center; align-items: center;width: 90%;">
						<view style="flex: 1;text-align: center;">{{$t("一级高血压")}}</view>
						<view style="flex: 1;text-align: center;">141-160</view>
						<view style="flex: 1;text-align: center;">{{$t("或")}}</view>
						<view style="flex: 1;text-align: center;">91-100</view>
					</view>
					<view
						style="background:#BB3A01; color: black;padding: 10px; margin:0 10px; display: flex;justify-content: center; align-items: center;width: 90%;">
						<view style="flex: 1;text-align: center;">{{$t("二级高血压")}}</view>
						<view style="flex: 1;text-align: center;">161-180</view>
						<view style="flex: 1;text-align: center;">{{$t("或")}}</view>
						<view style="flex: 1;text-align: center;">101-110</view>
					</view>
					<button @tap="knowe()"
						style="width: 120px; height: 48px;  border-radius: 20px;background: #3298F7;color: white;margin-top: 20px">{{$t('知道了')}}</button>
				</view>
			</uni-popup>
		</view>
		<view>
			<uni-popup ref="popup1" :mask-click="false">
				<view
					style="background: #FFFFFF; border-radius: 24px; width: 90vw; padding-bottom: 20px;  margin: 0 10vw 0 10vw;">
					<view style="padding: 20px; ">
						<view style="font-weight: 600;text-align: center; font-size: 16px;">{{$t("BMI分类")}}</view>
						<view style="color: #999999;font-size: 10px;margin-top: 20px;text-align: center;">
							{{$t("根据世界卫生组织的最新BMI分类")}}
						</view>
						<view
							style="display: flex; flex-direction: row; padding: 5px; align-items: center;margin-top: 20px; margin-left: 10px;">
							<view style="font-weight: 600;width: 20vw;font-size: 8px;">{{$t("BMI范围")}}</view>
							<view style="font-weight: 600;width: 20vw;font-size: 8px;">{{$t("分类")}}</view>
						</view>
						<view
							style="padding: 5px;background: #FCCD41; width: 88%;margin-top: 10px; display: flex; flex-direction: row; align-items: center;margin-left: 10px;">
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">&lt;18.5</view>
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">{{$t("体重过轻")}}
							</view>
						</view>
						<view
							style="padding: 5px;background: #58BF78; width: 88%;display: flex; flex-direction: row; align-items: center;margin-left: 10px;">
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">18.5-24.9</view>
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">{{$t("正常体重")}}
							</view>
						</view>
						<view
							style="padding: 5px;background: #FC7F41; width: 88%;display: flex; flex-direction: row; align-items: center;margin-left: 10px;">
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">25.0-29.9</view>
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">{{$t("超重")}}</view>
						</view>
						<view
							style="padding: 5px;background: #F55A5A; width: 88%;display: flex; flex-direction: row; align-items: center;margin-left: 10px;">
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">25.0-29.9</view>
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">{{$t("一级肥胖")}}
							</view>
						</view>
						<view
							style="padding: 5px;background: #7A0101; width: 88%;display: flex; flex-direction: row; align-items: center;margin-left: 10px;">
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">25.0-29.9</view>
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">{{$t("二级肥胖")}}
							</view>
						</view>
						<view
							style="padding: 5px;background: #333333; width: 88%;display: flex; flex-direction: row; align-items: center;margin-left: 10px;">
							<view style="font-weight: 600;width: 20vw;font-size: 8px;color: white;">25.0-29.9</view>
							<view style="font-weight: 600;width: 40vw;font-size: 8px;color: white;">{{$t("三级肥胖或病态肥胖")}}
							</view>
						</view>
					</view>
					<button @tap="knowe1()"
						style="width: 120px; height: 48px; border-radius: 100px;background: #3298F7;color: white;display: flex;justify-content: center;align-items: center;">{{$t('知道了')}}</button>
				</view>
			</uni-popup>
		</view>
		<view>
			<yt-dateTimePicker ref="myPicker" @submit="handleSubmit" :start-year="2000" :end-year="2099"
				:time-init="datass" :time-hide="[true, true, true, true, true, false]"
				:time-label="[$t('年'), $t('月'), $t('日'), $t('时'), $t('分'), $t('周')]" />
		</view>
		<view>
			<yt-dateTimePicker ref="myPicker1" @submit="handleSubmit1" :start-year="2000" :end-year="2099"
				:time-init="datass" :time-hide="[true, true, true, true, true, false]"
				:time-label="[$t('年'), $t('月'), $t('日'), $t('时'), $t('分'), $t('周')]" />
		</view>
	</view>
</template>
<script>
	import {
		scheduleTabRefresh,
		cancelTabRefresh
	} from '@/pages/api/unitls/tabRefresh.js';
	import MeasurementTimezoneConfirm from '../main/MeasurementTimezoneConfirm.vue';
	import {
		uploadPeripheralMeasurement
	} from '@/pages/api/unitls/measurementTimezoneConfirmation.js';
	import {
		manualMeasurementTimestamp,
		measurementUploadFields,
		parseServerMeasurementTime,
		formatMeasurementTime,
		measurementClock
	} from '@/pages/api/unitls/measurementTime.js';
	import {
		localRangeToChinaQueryRange
	} from '@/pages/api/unitls/monitorReport.js';
	import {
		reportRequestGuard,
		invalidateReportRequests
	} from '@/pages/api/unitls/reportTimezone.js';
	import {
		parsePhoneMeasurementTime
	} from '@/pages/api/unitls/measurementTime.js'
	import {
		deferUncertainMeasurementTime,
		resolveHistoricalMeasurement
	} from '@/pages/api/unitls/measurementProvenance.js'
	import {
		isBPReaderDeviceSn,
		excludeBPReaderDevices
	} from '@/pages/api/bpReaderDevice.js';
	import {
		mapState,
		mapMutations
	} from 'vuex'
	import {
		getLocalTimeAllJSON,
		getTimezoneSignature,
		shiftCalendarDay
	} from '../../api/unitls/timezone.js';
	import WeightConverter from '../../api/unitls/weightConverter.js';
	import {
		clearManualCircumferences,
		initCircumferenceRulers,
		readCircumferenceCm,
		switchCircumferenceInputs
	} from '../../api/unitls/circumferenceInput.js'
	import {
		classifyBloodPressure
	} from '../../api/unitls/bloodPressureLevel.js';
	const platformres = uni.getSystemInfoSync();
	export default {
		components: {
			MeasurementTimezoneConfirm
		},
		computed: {
			...mapState(['info', 'bianhuadata', 'TenddeviceSn']),
			circumferenceUnit() {
				return this.circumferenceUnitIndex === 0 ? 'inch' : 'cm';
			},
			circumferenceRulerMax() {
				return this.circumferenceUnitIndex === 0 ? Math.round(150 / WeightConverter.INCH_TO_CM * 10) : 1500;
			},
		},
		onPullDownRefresh() {
			this.queryDevices()
		},
		data() {
			// 获取本地时间
			const local = getLocalTimeAllJSON();
			const [year, month, day, hours, minutes, seconds] = local.YMDHMS.split(/[- :]/);
			const localDate = local.YMD;
			const dateSlash = `${year}/${month}/${day}`;
			const monthSlash = `${year}/${month}`;
			const yearSlash = `${year}`;
			const dateTimeEnd = `${year}-${month}-${day} 23:59:59`;
			return {
				trendFollowToday: {
					week: true,
					month: true,
					year: true
				},
				types_index: Number(uni.getStorageSync("types_index")),
				types_array: [this.$t("手表"), this.$t("血压计"), this.$t("体重")],
				endtimesss: localDate,
				datass: `${year}-${month}-${day}T${hours}:${minutes}:${seconds}`,
				showTotal_date: `${month}/${day}`,
				fillOut: false,
				tihziRulerReady: 0,
				Blood: uni.getStorageSync("Blood") === 0 || uni.getStorageSync("Blood") === "" ? "mmHg" : "kPa",
				tizhong: "",
				xiongwei: "",
				yaowei: "",
				tunwei: "",
				measurementZoneActive: false,
				shangtunwei: "",
				datuiwei: "",
				xiaotuiwei: "",
				xw_value: "",
				yw_value: "",
				tw_value: "",
				stw_value: "",
				dtw_value: "",
				xtw_value: "",
				birthday111: this.$t('今天'),
				birthday1: this.$t('今天'),
				birthday2: this.$t('今天'),
				act: this.$t('平均'),
				act1: '',
				data_type: 0,
				tendentypes: true,
				date_0: dateSlash,
				date_1: monthSlash,
				date_2: yearSlash,
				date_00: dateTimeEnd,
				date_11: dateTimeEnd,
				date_22: dateTimeEnd,
				WEEK: true,
				MON: false,
				YEAR: false,
				Systolic_blood_pressure: "--",
				Diastolic_blood_pressure: "--",
				chartData: {
					categories: [0],
					series: [{
						legendShape: "#FC7F41",
						name: this.$t("收缩压"),
						data: [0],
						connectNulls: true, // 不连接null值
						pointShape: 'circle',
						showSymbol: true // 显示数据点
					}, {
						legendShape: "#4CD964",
						name: this.$t("舒张压"),
						data: [0],
						connectNulls: true, // 不连接null值
						pointShape: 'circle',
						showSymbol: true // 显示数据点
					}]
				},
				xeuyaopts: {
					color: ["#FC7F41", "#4CD964"],
					padding: [15, 10, 0, 15],
					enableScroll: false,
					xAxis: {
						disableGrid: true,
						gridType: "dash",
						fontSize: 10,
						calibration: false,
						axisLine: false,
					},
					yAxis: {
						splitNumber: 4,
						gridType: "dash",
						data: [{
							min: 0,
							max: 200,
							position: "left",
							fontSize: 10,
							textAlign: "left",
							calibration: false,
							axisLine: true,
						}],
					},
					extra: {
						line: {
							type: "straight",
							width: 2,
							activeType: "hollow"
						}
					}
				},
				lately_Blood_pressure: "--",
				lately_Systolic_blood_pressure: "--",
				lately_Diastolic_blood_pressure: "--",
				lately_pulse: "--",
				average_Blood_pressure: "-",
				average_Systolic_blood_pressure: "--",
				average_Diastolic_blood_pressure: "--",
				average_pulse: "--",
				Maximum_Blood_pressure: "-",
				Maximum_Systolic_blood_pressure: "--",
				Maximum_Diastolic_blood_pressure: "--",
				Maximum_pulse: "--",
				Minimum_Blood_pressure: "-",
				Minimum_Systolic_blood_pressure: "--",
				Minimum_Diastolic_blood_pressure: "--",
				Minimum_pulse: "--",
				level_weight: '--',
				max_weight: '--',
				min_weight: '--',
				avg_weight: '--',
				newweightKG: 'KG',
				horizontal: 'right',
				direction: 'horizontal',
				pattern: {
					color: '#7A7E83',
					backgroundColor: '#fff',
					selectedColor: '#007AFF',
					buttonColor: '#007AFF',
					iconColor: '#fff'
				},
				pattern1: {
					color: '#7A7E83',
					backgroundColor: '#fff',
					selectedColor: '#007AFF',
					buttonColor: '#007AFF',
					iconColor: '#fff'
				},
				is_color_type: false,
				chartData2: {
					categories: [0],
					series: [{
						legendShape: "#3298F7",
						name: this.$t("体重"),
						data: [0]
					}, ]
				},
				tizhonngopts: {
					color: ["#3298F7"],
					padding: [15, 10, 0, 15],
					enableScroll: false,
					legend: {},
					xAxis: {
						disableGrid: true,
						gridType: "dash",
						fontSize: 10,
						calibration: false,
						axisLine: false,
					},
					yAxis: {
						splitNumber: 5,
						gridType: "dash",
						data: [{
							min: 0,
							max: 200,
							position: "left",
							fontSize: 10,
							textAlign: "left",
							calibration: false,
							axisLine: true,
						}],
					},
					extra: {
						line: {
							type: "straight",
							width: 2,
							activeType: "hollow"
						}
					}
				},
				Mean_value: "-",
				bmi: "-",
				weight_value: "-",
				weight: this.$t("增重速度"),
				Detection_result: this.$t("您的身体数据均为正常请继续保持"),
				birthday: this.$t('今天'),
				shousuoya: "",
				shuzhangya: "",
				maibo: "",
				aggregateType: 'average',
				timeLevel: 0,
				startTime: this.GetTime(7, localDate + ' 00:00:00'),
				endTime: localDate + ' 23:59:59',
				arrrylist: [],
				tempBuffer: 0,
				quotient: 0,
				quotient1: 0,
				dataBuffer: [],
				Protocolsubcommand: '',
				writeuuid: '',
				tendtimer: null,
				slaveSn: '3',
				bloodUnitIndex: 0,
				weightUnitIndex: 0,
				circumferenceUnitIndex: 1,
				circumferenceSourceCm: {},
				bpMinMaxRaw: null,
				bpMonthAvgRaw: null,
				weightDayRaw: null,
				weightAvgRaw: null,
				trendRawCache: null,
				bpChartReshow: true,
				weightChartReshow: true,
			};
		},

		onLoad() {
			uni.$on('UNIT_SETTINGS_CHANGED', this.syncUnitSettings);
			uni.$on('HEALTH_REMINDER_TIMEZONE_CHANGED', this.onTrendTimezoneChanged);
			uni.$on('APP_SCREEN_AWAKE', this.onTrendScreenAwake);
		},

		onUnload() {
			cancelTabRefresh(this);
			this._trendVisible = false;
			invalidateReportRequests(this);
			this.clearTimer();
			uni.$off('HEALTH_REMINDER_TIMEZONE_CHANGED', this.onTrendTimezoneChanged);
			uni.$off('APP_SCREEN_AWAKE', this.onTrendScreenAwake);
			uni.$off('UNIT_SETTINGS_CHANGED', this.syncUnitSettings);
			this.cancelTrendChartReshow();
		},

		onNavigationBarButtonTap(e) {
			uni.navigateTo({
				url: "../tendency/Historical_record"
			})
		},

		onHide() {
			cancelTabRefresh(this);
			this.measurementZoneActive = false;
			this._trendVisible = false;
			invalidateReportRequests(this);
			this.clearTimer()
			this.cancelTrendChartReshow();
		},
		onShow() {
			this.measurementZoneActive = true;
			this._trendVisible = true;
			uni.setNavigationBarTitle({
				title: this.$t('趋势')
			})
			switch (this.types_index) {
				case 0:
					this.slaveSn = "3"
					this.tendentypes = true
					break
				case 1:
					this.slaveSn = "2"
					this.tendentypes = true
					break
				case 2:
					this.tendentypes = false
					break
				default:
					this.tendentypes = true
					this.types_index = 0
					uni.setStorageSync("types_index", this.types_index)
					break
			}
			this.syncUnitSettings();
			this.refreshTrendTimezone(false);
			this.clearTimer();
			scheduleTabRefresh(this, () => {
				if (!(this.tendentypes ? this.bpChartReshow : this.weightChartReshow)) this.nudgeTrendCharts();
				this.messs();
				this.tendtimer = setInterval(() => {
					if (this.bianhuadata !== 0) {
						this.messs();
						this.setbanhua(0);
					}
				}, 2000);
			});
		},

		methods: {
			onTrendTimezoneChanged() {
				if (this._trendVisible) this.refreshTrendTimezone();
			},
			onTrendScreenAwake(awake) {
				if (awake !== false) this.onTrendTimezoneChanged();
			},
			refreshTrendTimezone(reload = true) {
				const local = getLocalTimeAllJSON();
				const key = getTimezoneSignature() + '|' + local.YMD;
				if (this._trendCalendarKey === key) return;
				this._trendCalendarKey = key;
				invalidateReportRequests(this);
				this.endtimesss = local.YMD;
				this.datass = local.YMDHMS.replace(' ', 'T');
				this.showTotal_date = local.MD;
				for (const [period, display, selected, length] of [
						['week', 'date_0', 'date_00', 10],
						['month', 'date_1', 'date_11', 7],
						['year', 'date_2', 'date_22', 4]
					]) {
					if (!this.trendFollowToday[period]) continue;
					this[display] = local.YMD.slice(0, length).replace(/-/g, '/');
					this[selected] = local.YMD + ' 23:59:59';
				}
				const day = this.dateFormat(this.WEEK ? this.date_00 : this.MON ? this.date_11 : this.date_22).slice(0,
					10);
				this.startTime = (this.WEEK ? shiftCalendarDay(day, -6) : this.MON ? day.slice(0, 7) + '-01' : day.slice(0,
					4) + '-01-01') + ' 00:00:00';
				this.endTime = (this.WEEK ? day : this.MON ? this.trendMonthEnd(day) : day.slice(0, 4) + '-12-31') +
					' 23:59:59';
				this.trendRawCache = {
					dataMap: {},
					weightMap: {},
					dateList: this.trendDateList(this.startTime, this.endTime)
				};
				this.bpMonthAvgRaw = this.bpMinMaxRaw = this.weightAvgRaw = this.weightDayRaw = null;
				for (const field of ['Systolic_blood_pressure', 'Diastolic_blood_pressure', 'Mean_value', 'bmi',
						'weight_value', 'level_weight', 'max_weight', 'min_weight', 'avg_weight'
					]) this[field] = '--';
				for (const prefix of ['lately', 'average', 'Maximum', 'Minimum']) {
					for (const field of ['Blood_pressure', 'Systolic_blood_pressure', 'Diastolic_blood_pressure', 'pulse'])
						this[prefix + '_' + field] = '--';
				}
				this.renderTrendCharts(this.trendRawCache);
				if (reload) this.queryDevices();
			},
			trendMonthEnd(value) {
				const [year, month] = String(value).slice(0, 7).split('-').map(Number);
				return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
			},
			trendDateList(start, end) {
				const days = [];
				for (let date = String(start).slice(0, 10);
					/^\d{4}-\d{2}-\d{2}$/.test(date) && date <= String(end).slice(0, 10); date = shiftCalendarDay(date, 1)
				) {
					const [year, month, day] = date.split('-').map(Number);
					days.push({
						dateStr: date,
						year,
						month,
						day,
						fullDate: new Date(date + 'T00:00:00Z')
					});
				}
				return days;
			},
			trendRequestGuard() {
				const current = reportRequestGuard(this);
				const selection = () => JSON.stringify([this.startTime, this.endTime, this.types_index, this.data_type,
					this.aggregateType
				]);
				const selected = selection();
				return () => this._trendVisible !== false && current() && selected === selection();
			},

			...mapMutations(['getInfo', 'setbanhua', 'setTenddeviceSn']),

			normalizeUnitIndex(val) {
				if (val === '' || val == null) return 0;
				return Number(val) === 1 ? 1 : 0;
			},
			syncUnitSettings() {
				this.bloodUnitIndex = this.normalizeUnitIndex(uni.getStorageSync('Blood'));
				this.syncMeasurementInputUnits();
				const displayKey = JSON.stringify([this.bloodUnitIndex, this.weightUnitIndex,
					this.$i18n && this.$i18n.locale, this.$t('收缩压'), this.$t('舒张压'), this.$t('体重')
				]);
				if (this._trendDisplayKey === displayKey) return;
				this._trendDisplayKey = displayKey;
				this.Blood = this.bloodUnitIndex === 0 ? 'mmHg' : 'kPa';
				this.xeuyaopts = Object.assign({}, this.xeuyaopts, {
					yAxis: Object.assign({}, this.xeuyaopts.yAxis, {
						data: [Object.assign({}, this.xeuyaopts.yAxis.data[0], {
							min: 0,
							max: this.Blood === 'kPa' ? 50 : 200
						})]
					})
				});
				this.tizhonngopts = Object.assign({}, this.tizhonngopts, {
					yAxis: Object.assign({}, this.tizhonngopts.yAxis, {
						data: [Object.assign({}, this.tizhonngopts.yAxis.data[0], {
							min: 0,
							max: this.isKgWeightUnit() ? 200 : 400
						})]
					})
				});
				this.applyUnitDisplay();
			},
			// 输入框保存当前显示单位；切换设置时同时换算尚未提交的数值。
			syncMeasurementInputUnits() {
				const weightUnit = this.normalizeUnitIndex(uni.getStorageSync('danwei2'));
				const circumferenceUnit = String(uni.getStorageSync('danwei1')) === '0' ? 0 : 1;
				if (weightUnit !== this.weightUnitIndex) {
					this.tizhong = this.convertMeasurementInput(this.tizhong, value => weightUnit === 1 ?
						WeightConverter.kgToLb(value) : WeightConverter.lbToKg(value));
				}
				if (circumferenceUnit !== this.circumferenceUnitIndex) {
					switchCircumferenceInputs(this, circumferenceUnit === 0 ? 'inch' : 'cm');
				}
				this.weightUnitIndex = weightUnit;
				this.circumferenceUnitIndex = circumferenceUnit;
				this.newweightKG = weightUnit === 1 ? this.$t('英镑') : this.$t('千克');
			},
			convertMeasurementInput(value, convert) {
				if (value == null || value === '' || !Number.isFinite(Number(value))) return value;
				return convert(Number(value));
			},
			circumferenceRulerValue(value) {
				const initial = this.circumferenceUnitIndex === 0 ? WeightConverter.cmToInch(100) : 100;
				const display = value == null || value === '' ? initial : Number(value);
				return Math.max(0, Math.min(this.circumferenceRulerMax, Math.round(display * 10)));
			},
			// 六围接口仍使用 cm，英寸仅用于弹窗显示和输入。
			circumferenceToCm(field) {
				return readCircumferenceCm(this, field);
			},
			formatBpValue(val) {
				if (val == null || val === '') return '-';
				if (this.Blood === 'mmHg') return val;
				return (Number(val) * 0.133).toFixed(1);
			},
			formatBpChartValue(val) {
				if (val == null || val === '') return null;
				const display = this.formatBpValue(val);
				if (display === '-' || display == null || display === '') return null;
				const num = Number(display);
				return Number.isFinite(num) ? num : null;
			},
			formatWeightChartValue(kg) {
				if (kg == null || kg === '') return null;
				const display = this.formatWeightValue(kg);
				if (display == null || display === '' || display === '--') return null;
				const num = Number(display);
				return Number.isFinite(num) ? num : null;
			},
			isKgWeightUnit() {
				return this.weightUnitIndex === 0;
			},
			formatWeightValue(kg) {
				if (kg == null || kg === '' || kg === '--') return kg;
				const value = Number(kg);
				if (!Number.isFinite(value)) return kg;
				if (this.isKgWeightUnit()) {
					return Number(value.toFixed(1));
				}
				return WeightConverter.formatLbFromKg(value);
			},
			applyUnitDisplay() {
				if (this.bpMinMaxRaw) this.applyBpMinMaxDisplay(this.bpMinMaxRaw);
				if (this.bpMonthAvgRaw) this.applyBpMonthAvgDisplay(this.bpMonthAvgRaw);
				if (this.weightDayRaw) this.applyWeightDayDisplay(this.weightDayRaw);
				if (this.weightAvgRaw) this.applyWeightAvgDisplay(this.weightAvgRaw);
				if (this.trendRawCache) this.renderTrendCharts(this.trendRawCache);
			},
			applyBpMinMaxDisplay(data) {
				if (!data) return;
				this.lately_Blood_pressure = this.bgaaa(data.last.lowPressure, data.last.highPressure);
				this.lately_Systolic_blood_pressure = data.last.highPressure === null ? '-' :
					this.formatBpValue(data.last.highPressure);
				this.lately_Diastolic_blood_pressure = data.last.lowPressure === null ? '-' :
					this.formatBpValue(data.last.lowPressure);
				this.lately_pulse = data.last.heartrate === null ? '-' : data.last.heartrate;
				this.average_Blood_pressure = this.bgaaa(data.avg.lowPressure, data.avg.highPressure);
				this.average_Systolic_blood_pressure = this.formatBpValue(data.avg.highPressure);
				this.average_Diastolic_blood_pressure = this.formatBpValue(data.avg.lowPressure);
				this.average_pulse = data.avg.heartrate;
				this.Maximum_Blood_pressure = this.bgaaa(data.max.lowPressure, data.max.highPressure);
				this.Maximum_Systolic_blood_pressure = this.formatBpValue(data.max.highPressure);
				this.Maximum_Diastolic_blood_pressure = this.formatBpValue(data.max.lowPressure);
				this.Maximum_pulse = data.max.heartrate === null ? '-' : data.max.heartrate;
				this.Minimum_Blood_pressure = this.bgaaa(data.min.lowPressure, data.min.highPressure);
				this.Minimum_Systolic_blood_pressure = data.min.highPressure == null ? '-' :
					this.formatBpValue(data.min.highPressure);
				this.Minimum_Diastolic_blood_pressure = data.min.lowPressure == null ? '-' :
					this.formatBpValue(data.min.lowPressure);
				this.Minimum_pulse = data.min.heartrate == null ? '-' : data.min.heartrate;
			},
			applyBpMonthAvgDisplay(data) {
				if (!data || !data.avg) return;
				this.Systolic_blood_pressure = this.formatBpValue(data.avg.highPressure);
				this.Diastolic_blood_pressure = this.formatBpValue(data.avg.lowPressure);
			},
			applyWeightDayDisplay(data) {
				const stats = data || {};
				const display = value => value == null || value === '' ? '--' : this.formatWeightValue(value);
				this.level_weight = stats.level || '--';
				this.max_weight = display(stats.max);
				this.min_weight = display(stats.min);
				this.avg_weight = display(stats.avg);
			},
			applyWeightAvgDisplay(data) {
				if (!data) return;
				this.Mean_value = this.formatWeightValue(data.avgWeight);
				this.bmi = data.bmi;
				this.weight_value = data.change;
			},
			mapToPlain(mapObj) {
				const plain = {};
				if (!mapObj || !mapObj.forEach) return plain;
				mapObj.forEach((value, key) => {
					plain[key] = value;
				});
				return plain;
			},
			plainToBpMap(plain) {
				const map = new Map();
				Object.keys(plain || {}).forEach((key) => {
					map.set(key, plain[key]);
				});
				return map;
			},
			plainToWeightMap(plain) {
				const map = new Map();
				Object.keys(plain || {}).forEach((key) => {
					map.set(key, plain[key]);
				});
				return map;
			},
			buildTrendCategories(dateList) {
				const categories = [];
				if (!dateList || !dateList.length) return categories;
				if (this.WEEK) {
					const startLabel = `${dateList[0].month}/${dateList[0].day}`;
					const endLabel = `${dateList[dateList.length - 1].month}/${dateList[dateList.length - 1].day}`;
					dateList.forEach((item, index) => {
						if (index === 0) categories.push(startLabel);
						else if (index === dateList.length - 1) categories.push(endLabel);
						else categories.push('');
					});
					return categories;
				}
				if (this.MON) {
					const startLabel = `${dateList[0].month}/${dateList[0].day}`;
					const today = new Date(getLocalTimeAllJSON().YMD + 'T00:00:00Z');
					const queryEndYear = dateList[dateList.length - 1].year;
					const queryEndMonth = dateList[dateList.length - 1].month;
					const queryEndDay = dateList[dateList.length - 1].day;
					let endLabel;
					if (queryEndYear === today.getUTCFullYear() && queryEndMonth === (today.getUTCMonth() + 1)) {
						endLabel = `${today.getUTCMonth() + 1}/${today.getUTCDate()}`;
					} else {
						endLabel = `${queryEndMonth}/${queryEndDay}`;
					}
					dateList.forEach((item, index) => {
						if (index === 0) categories.push(startLabel);
						else if (index === dateList.length - 1) categories.push(endLabel);
						else categories.push('');
					});
					return categories;
				}
				const startYear = dateList[0].year;
				const startMonth = dateList[0].month.toString().padStart(2, '0');
				const today = new Date(getLocalTimeAllJSON().YMD + 'T00:00:00Z');
				const queryEndYear = dateList[dateList.length - 1].year;
				const queryEndMonth = dateList[dateList.length - 1].month.toString().padStart(2, '0');
				let endLabel;
				if (queryEndYear === today.getUTCFullYear() && queryEndYear === startYear) {
					endLabel = `${(today.getUTCMonth() + 1).toString().padStart(2, '0')}`;
				} else {
					endLabel = `${queryEndMonth}`;
				}
				const startLabel = `${startYear}/${startMonth}`;
				dateList.forEach((item, index) => {
					if (index === 0) categories.push(startLabel);
					else if (index === dateList.length - 1) categories.push(endLabel);
					else categories.push('');
				});
				return categories;
			},
			updateTrendChartYAxis(highData, lowData, weightData) {
				const bpMin = 0;
				const bpMax = this.Blood === 'kPa' ? 50 : 200;
				this.xeuyaopts = Object.assign({}, this.xeuyaopts, {
					yAxis: Object.assign({}, this.xeuyaopts.yAxis, {
						data: [Object.assign({}, this.xeuyaopts.yAxis.data[0], {
							min: bpMin,
							max: bpMax
						})]
					})
				});
				const weightMin = 0;
				const weightMax = this.isKgWeightUnit() ? 200 : 400;
				this.tizhonngopts = Object.assign({}, this.tizhonngopts, {
					yAxis: Object.assign({}, this.tizhonngopts.yAxis, {
						data: [Object.assign({}, this.tizhonngopts.yAxis.data[0], {
							min: weightMin,
							max: weightMax
						})]
					})
				});
			},
			cancelTrendChartReshow() {
				this._trendReshowGeneration = (this._trendReshowGeneration || 0) + 1;
				this._trendReshowPending = false;
				if (this._trendReshowTimer) {
					clearTimeout(this._trendReshowTimer);
					this._trendReshowTimer = null;
				}
			},
			nudgeTrendCharts() {
				if (this._trendReshowPending) return;
				this.cancelTrendChartReshow();
				this.bpChartReshow = false;
				this.weightChartReshow = false;
				if (this._trendVisible === false) return;
				this._trendReshowPending = true;
				const generation = this._trendReshowGeneration;
				// 等容器完成布局后再 reshow，避免量到 0 宽高 / Not Found 刷屏
				this.$nextTick(() => {
					if (generation !== this._trendReshowGeneration) return;
					this._trendReshowTimer = setTimeout(() => {
						if (generation !== this._trendReshowGeneration) return;
						this._trendReshowTimer = null;
						this._trendReshowPending = false;
						// 只唤醒当前可见图表，避免对未挂载实例触发无效查询
						if (this.tendentypes) {
							this.bpChartReshow = true;
						} else {
							this.weightChartReshow = true;
						}
					}, 200);
				});
			},
			renderTrendCharts(cache) {
				if (!cache || !cache.dateList) return;
				const dataMap = this.plainToBpMap(cache.dataMap);
				const weightMap = this.plainToWeightMap(cache.weightMap);
				const dateList = cache.dateList;
				const categories = this.buildTrendCategories(dateList);
				const highData = [];
				const lowData = [];
				const weightData = [];
				dateList.forEach((item) => {
					const dayData = dataMap.get(item.dateStr);
					highData.push(dayData && dayData.high !== null ? this.formatBpChartValue(dayData.high) : null);
					lowData.push(dayData && dayData.low !== null ? this.formatBpChartValue(dayData.low) : null);
					const weightKg = weightMap.get(item.dateStr);
					weightData.push(weightKg != null ? this.formatWeightChartValue(weightKg) : null);
				});
				const chartData = {
					categories: categories.slice(),
					series: [{
						legendShape: '#FC7F41',
						name: this.$t('收缩压'),
						data: highData.slice(),
						connectNulls: true,
						pointShape: 'circle',
						showSymbol: true
					}, {
						legendShape: '#4CD964',
						name: this.$t('舒张压'),
						data: lowData.slice(),
						connectNulls: true,
						pointShape: 'circle',
						showSymbol: true
					}]
				};
				const chartData2 = {
					categories: categories.slice(),
					series: [{
						legendShape: '#3298F7',
						name: this.$t('体重'),
						format: this.isKgWeightUnit() ? '' : 'weightLb',
						data: weightData.slice()
					}]
				};
				const mode = JSON.stringify([this.tendentypes, this.Blood, this.weightUnitIndex]);
				if (this._trendRenderedMode === mode && JSON.stringify(this.chartData) === JSON.stringify(chartData) &&
					JSON.stringify(this.chartData2) === JSON.stringify(chartData2)) return;
				this._trendRenderedMode = mode;
				this.chartData = chartData;
				this.chartData2 = chartData2;
				this.updateTrendChartYAxis(highData, lowData, weightData);
				this.nudgeTrendCharts();
			},
			clearTimer() {
				if (this.tendtimer) {
					clearInterval(this.tendtimer);
					this.tendtimer = null;
				}
			},
			messs() {
				const isCurrent = reportRequestGuard(this);
				const selectedType = this.types_index;
				const token = uni.getStorageSync("token");
				if (!token) {
					uni.redirectTo({
						url: "/pages/login/login_land"
					});
					return;
				}
				this.$get(this.$url_APP_IP + this.$url_getInfo, {}, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json;charset=UTF-8'
				}).then(res => {
					if (!isCurrent() || this._trendVisible === false || selectedType !== this.types_index) return;
					if (res.code !== 200) return;
					if (!res.data.email && !res.data.phonenumber) {
						uni.reLaunch({
							url: "/pages/login/true_register_email"
						});
						return;
					}
					this.getInfo(res.data);
					this.queryDevices();
				});
			},

			types_change(e) {
				this.types_index = Number(e.detail.value)
				switch (this.types_index) {
					case 0:
						this.slaveSn = "3"
						this.tendentypes = true
						break
					case 1:
						this.slaveSn = "2"
						this.tendentypes = true
						break
					case 2:
						this.tendentypes = false
						break
				}
				uni.setStorageSync("types_index", this.types_index)
				this.queryDevices()
			},

			Body_circumference() {
				this.syncMeasurementInputUnits()
				this.fillOut = false
				this.$nextTick(() => {
					this.$refs.tihzi_popup_hd.open("center")
				})
			},

			onTihziPopupHdChange(e) {
				if (this._tihziRulerTimer) {
					clearTimeout(this._tihziRulerTimer)
					this._tihziRulerTimer = null
				}
				if (e.show) {
					this.syncMeasurementInputUnits()
					initCircumferenceRulers(this)
					this.tihziRulerReady = 0
					const mountNext = () => {
						if (this.tihziRulerReady < 6) {
							this.tihziRulerReady++
							this._tihziRulerTimer = setTimeout(mountNext, 32)
						}
					}
					this._tihziRulerTimer = setTimeout(mountNext, 40)
				} else {
					this.tihziRulerReady = 0
				}
			},

			Keep() {
				this.syncMeasurementInputUnits()
				this.fillOut = false
				this.$refs.tizhong_popup.open("center")
			},

			dataclick() {
				this.$refs.myPicker.show();
			},

			handleSubmit(e) {
				this.birthday111 = `${e.year}-${e.month}-${e.day} ${e.hour}:${e.minute}`;
			},

			dataclick1() {
				this.$refs.myPicker1.show();
			},

			handleSubmit1(e) {
				this.birthday1 = `${e.year}-${e.month}-${e.day} ${e.hour}:${e.minute}`;
			},

			bindDateChange2s(e) {
				this.birthday2 = e.detail.value
			},
			// 六围手动输入
			sdsr() {
				this.$refs.tihzi_popup_hd.close()
				this.$refs.tihzi_popup_sd.open("center")
			},
			//六围滑动输入
			hdsr() {
				this.$refs.tihzi_popup_sd.close()
				this.$refs.tihzi_popup_hd.open("center")
			},

			ddclosess() {
				this.fillOut = false
			},

			sd_closess() {
				this.fillOut = false
				this.$refs.tihzi_popup_sd.close()
			},

			tz_closess() {
				this.fillOut = false
				this.$refs.tizhong_popup.close()
			},

			hd_closess() {
				this.fillOut = false
				this.$refs.tihzi_popup_hd.close()
			},
			//血压普通弹窗关闭按钮
			knowe() {
				this.$refs.popup.close()
			},
			//BMI普通弹窗按钮
			knowe1() {
				this.$refs.popup1.close()
			},
			//手动输入体重确认按钮
			jitizhong_tc() {
				if (!this.tizhong) {
					uni.showToast({
						title: this.$t("请输入体重"),
						icon: 'none'
					});
					return;
				}
				this.fat_scale_tz();
			},

			select_ruler() {
				this.fat_scale_1()
			},
			//用户在app手动上报重量数据
			fat_scale_tz() {
				let that = this;
				const timestamp = this.birthday2 === this.$t('今天') ? manualMeasurementTimestamp() :
					parsePhoneMeasurementTime(this.birthday2 + ' 00:00:00');
				if (!Number.isFinite(timestamp)) {
					uni.showToast({
						title: this.$t('失败'),
						icon: 'none'
					});
					return;
				}
				let data = {
					deviceSn: uni.getStorageSync("userid"),
					slaveSn: "0",
					slaveData: {
						weight: that.isKgWeightUnit() ? that.tizhong : WeightConverter.lbToKg(that.tizhong)
					},
					...measurementUploadFields(timestamp)
				}
				console.log("手动上报体重数据", data)
				that.$post(that.$url_APP_IP + that.$url_fat_scale, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json'
				}).then((res) => {
					console.log("手动上报体重数据", res)
					if (res.code === 200) {
						that.tizhong = ''
						that.birthday2 = that.$t('今天')
						uni.showToast({
							title: that.$t("成功"),
							icon: 'none'
						})
						that.$refs.tizhong_popup.close()
						that.refreshWeightStats()
					} else {
						uni.showToast({
							title: that.$t("失败"),
							icon: 'none'
						})
					}
				})
			},
			//通用时间（跟随设备时区，改时区后实时生效）
			getTimeAllJSON() {
				return getLocalTimeAllJSON()
			},
			/** UTC 时间戳（上报 measurementTs 用） */
			UTCdatatime() {
				return {
					timestampMs: Date.now(),
					timestampSec: Math.floor(Date.now() / 1000)
				};
			},
			//用户在app手动上报六围数据
			fat_scale() {
				let that = this;
				const timestamp = parsePhoneMeasurementTime((this.birthday111 === this.$t('今天') ? formatMeasurementTime(
					Date.now()).slice(0, 10) : this.birthday111) + ' 00:00:00');
				if (!Number.isFinite(timestamp)) {
					uni.showToast({
						title: this.$t('失败'),
						icon: 'none'
					});
					return;
				}
				uni.request({
					url: that.$url_APP_IP + that.$url_fat_scale,
					method: 'POST',
					data: {
						slaveSn: "1",
						slaveData: {
							//初始体重
							start_weight: '',
							//目标体重 
							goal_weight: '',
							//胸围    
							chest_circumference: that.circumferenceToCm('xiongwei'),
							//腰围   
							waistline: that.circumferenceToCm('yaowei'),
							//臀围   
							hipline: that.circumferenceToCm('tunwei'),
							//上臂围   
							biceps_circumference: that.circumferenceToCm('shangtunwei'),
							//大腿围  
							thigh_circumference: that.circumferenceToCm('datuiwei'),
							//小腿围   
							calf_circumference: that.circumferenceToCm('xiaotuiwei'),
						},
						...measurementUploadFields(timestamp),
					},
					header: {
						'Authorization': 'Bearer ' + uni.getStorageSync("token"),
						'content-type': 'application/json' //自定义请求头信息
					},
					success: function(res) {
						if (res.data.code == 200) {
							that.birthday111 = that.$t('今天')
							clearManualCircumferences(that)

							uni.showToast({
								title: res.data.msg,
								icon: 'none'
							})
							that.$refs.tihzi_popup_sd.close()
						} else {
							uni.showToast({
								title: res.data.msg,
								icon: 'none'
							})
						}
					}
				})
			},
			//用户在app手动上报六围数据
			fat_scale_1() {
				let that = this;
				const timestamp = parsePhoneMeasurementTime((this.birthday1 === this.$t('今天') ? formatMeasurementTime(Date
					.now()).slice(0, 10) : this.birthday1) + ' 00:00:00');
				if (!Number.isFinite(timestamp)) {
					uni.showToast({
						title: this.$t('失败'),
						icon: 'none'
					});
					return;
				}
				uni.request({
					url: that.$url_APP_IP + that.$url_fat_scale,
					method: 'POST',
					data: {
						slaveSn: "1",
						slaveData: {
							//初始体重
							start_weight: '',
							//目标体重 
							goal_weight: '',
							//胸围    
							chest_circumference: that.circumferenceToCm('xw_value'),
							//腰围   
							waistline: that.circumferenceToCm('yw_value'),
							//臀围   
							hipline: that.circumferenceToCm('tw_value'),
							//上臂围   
							biceps_circumference: that.circumferenceToCm('stw_value'),
							//大腿围  
							thigh_circumference: that.circumferenceToCm('dtw_value'),
							//小腿围   
							calf_circumference: that.circumferenceToCm('xtw_value'),
						},
						...measurementUploadFields(timestamp)
					},
					header: {
						'Authorization': 'Bearer ' + uni.getStorageSync("token"),
						'content-type': 'application/json' //自定义请求头信息
					},
					success: function(res) {
						if (res.data.code == 200) {
							uni.showToast({
								title: res.data.msg,
								icon: 'none'
							})
							that.$refs.tihzi_popup_hd.close()
						} else {
							uni.showToast({
								title: res.data.msg,
								icon: 'none'
							})
						}
					}
				})
			},
			// 体围确认（手动输入）
			popup_sd() {
				this.validateAndProceed();
			},
			// 验证六围数据并提交
			validateAndProceed() {
				const measurements = [{
						value: this.xiongwei,
						message: this.$t('请输入胸围')
					},
					{
						value: this.yaowei,
						message: this.$t('请输入腰围')
					},
					{
						value: this.tunwei,
						message: this.$t('请输入臀围')
					},
					{
						value: this.shangtunwei,
						message: this.$t('请输入上臂围')
					},
					{
						value: this.datuiwei,
						message: this.$t('请输入大腿围')
					},
					{
						value: this.xiaotuiwei,
						message: this.$t('请输入小腿围')
					}
				];
				for (const {
						value,
						message
					}
					of measurements) {
					if (value == null || String(value).trim() === '' || !Number.isFinite(Number(value))) {
						uni.showToast({
							title: message,
							icon: 'none'
						});
						return;
					}
				}
				this.fat_scale();
			},
			// 手动记录和秤测记录按账号统计，今日体重始终使用手机本地日期。
			refreshWeightStats() {
				if (this._trendVisible === false || this.types_index !== 2) return
				const today = getLocalTimeAllJSON().YMD
				this.query_weight_day(today + ' 00:00:00', today + ' 23:59:59')
				this.get_trend_data(this.startTime, this.endTime)
				this.query_weight_avg(this.startTime, this.endTime)
			},
			//获取已绑定的设备
			queryDevices() {
				if (this.types_index === 2) this.refreshWeightStats()
				const isCurrent = this.trendRequestGuard();
				this.$post(this.$url_APP_IP + this.$url_queryDevices, {}, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json;charset=UTF-8'
				}).then(res => {
					if (!isCurrent()) return;
					if (res.code === 200) {
						res.rows = excludeBPReaderDevices(res.rows);
						uni.stopPullDownRefresh(); // 停止下拉刷新动画
						if (res.rows && res.rows.length) {
							this.aaaa(res.rows);
						} else if (this.types_index !== 2) {
							this.get_trend_data(this.startTime, this.endTime)
							this.query_month_avg(this.startTime, this.endTime)
							this.query_minmax(this.startTime, this.endTime)
						}
					}
				})
			},
			// 判断设备并对对应设备蓝牙连接
			aaaa(rows) {
				rows = excludeBPReaderDevices(rows);
				for (let i = 0; rows.length > i; i++) {
					switch (this.types_index) {
						case 0:
							this.tendentypes = true
							if (rows[i].deviceTypeId === "13") {
								this.slaveSn = "3"
								this.get_device_info(rows[i].deviceSn)
							} else {
								this.slaveSn = "3"
								this.setTenddeviceSn("")
								this.chartData.categories = []
								this.chartData.series[0].data = []
								this.chartData.series[1].data = []
								this.chartData2.categories = []
								this.chartData2.series[0].data = []
								this.Systolic_blood_pressure = "--"
								this.Diastolic_blood_pressure = "--"
								//最近
								this.lately_Blood_pressure = "--"
								this.lately_Systolic_blood_pressure = "--"
								this.lately_Diastolic_blood_pressure = "--"
								this.lately_pulse = "--"
								//平均
								this.average_Blood_pressure = "--"
								this.average_Systolic_blood_pressure = "--"
								this.average_Diastolic_blood_pressure = "--"
								this.average_pulse = "--"
								//最高
								this.Maximum_Blood_pressure = "--"
								this.Maximum_Systolic_blood_pressure = "--"
								this.Maximum_Diastolic_blood_pressure = "--"
								this.Maximum_pulse = "--"
								//最低
								this.Minimum_Blood_pressure = "--"
								this.Minimum_Systolic_blood_pressure = "--"
								this.Minimum_Diastolic_blood_pressure = "--"
								this.Minimum_pulse = "--"
							}
							break
						case 1:
							this.tendentypes = true
							if (rows[i].deviceTypeId === "10") {
								this.slaveSn = "2"
								this.get_device_info(rows[i].deviceSn)
							} else {
								this.setTenddeviceSn("")
								this.chartData.categories = []
								this.chartData.series[0].data = []
								this.chartData.series[1].data = []
								this.chartData2.categories = []
								this.chartData2.series[0].data = []
								this.Systolic_blood_pressure = "--"
								this.Diastolic_blood_pressure = "--"
								//最近
								this.lately_Blood_pressure = "--"
								this.lately_Systolic_blood_pressure = "--"
								this.lately_Diastolic_blood_pressure = "--"
								this.lately_pulse = "--"
								//平均
								this.average_Blood_pressure = "--"
								this.average_Systolic_blood_pressure = "--"
								this.average_Diastolic_blood_pressure = "--"
								this.average_pulse = "--"
								//最高
								this.Maximum_Blood_pressure = "--"
								this.Maximum_Systolic_blood_pressure = "--"
								this.Maximum_Diastolic_blood_pressure = "--"
								this.Maximum_pulse = "--"
								//最低
								this.Minimum_Blood_pressure = "--"
								this.Minimum_Systolic_blood_pressure = "--"
								this.Minimum_Diastolic_blood_pressure = "--"
								this.Minimum_pulse = "--"
							}
							break;
						case 2:
							this.tendentypes = false
							if (rows[i].deviceTypeId == "11") {
								this.setTenddeviceSn(rows[i].deviceSn)
								const TestUniPlugin = uni.requireNativePlugin("DCTestUniPlugin-TestModule");
								TestUniPlugin.startScan("", (callback) => {
									clearInterval(this.heartbeatInterval1)
									this.heartbeatInterval1 = null
									if (rows[i].mac === callback.data.mac) {
										if (callback.data.weightStatus === 1 && callback.data.weight !== "0.00" &&
											callback.data.testStatus === 255) {
											this.jakoblife_fat_scale1(rows[i].deviceSn, rows[i].mac, callback
												.data, "")
										}
									}
								});
							}
							break;
					}
				}
			},
			jakoblife_fat_scale1(deviceSn, deviceId, parsedData, listleng) {
				const data = {
					deviceSn: deviceSn,
					mac: deviceId,
					deviceTypeId: "0",
					slaveData: {
						weight: parsedData.weightUnit === 2 ? WeightConverter.parseStoneString(parsedData.weight)
							.toFixed(2) : (parsedData.weightUnit === 6 || parsedData.weightUnit === 4 ? WeightConverter
								.lbToKg(parsedData.weight) : parsedData.weight),
						adc: parsedData.adc
					},
				}
				return uploadPeripheralMeasurement(this, data, parsedData.createTime).then(res => {
					if (res.code === 500) {
						uni.showToast({
							title: res.msg,
							icon: 'none'
						})
						return
					}
					if (res.code === 200 && !res.duplicateSkipped && this.types_index === 2) this
						.refreshWeightStats()
					return res;
				})
			},
			//平均按钮
			button_pingju() {
				this.act = this.$t("平均");
				this.act1 = "";
				this.aggregateType = 'average';
				const setPeriod = (start, end) => {
					this.startTime = start;
					this.endTime = end;
					this.get_trend_data(start, end);
					this.query_month_avg(start, end);
					this.query_minmax(start, end);
					this.query_weight_avg(start, end);
				};
				if (this.WEEK) {
					const weekStart = this.GetTime(7, this.dateFormat(this.date_00).slice(0, 10) + ' 00:00:00');
					const weekEnd = this.dateFormat(this.date_00).slice(0, 10) + ' 23:59:59';
					setPeriod(weekStart, weekEnd);
				} else if (this.MON) {
					const monthStart = this.dateFormat(this.date_11).slice(0, 7) + '-01 00:00:00';
					const monthEnd = this.trendMonthEnd(this.dateFormat(this.date_11)) + ' 23:59:59';
					setPeriod(monthStart, monthEnd);
				} else if (this.YEAR) {
					const yearStart = this.dateFormat(this.date_22).slice(0, 4) + '-01-01 00:00:00';
					const yearEnd = this.dateFormat(this.date_22).slice(0, 4) + '-12-31 23:59:59';
					setPeriod(yearStart, yearEnd);
				}
			},
			//最高按钮
			button_zuigao() {
				this.act = "";
				this.act1 = this.$t("最高");
				this.aggregateType = 'max';
				const setPeriod = (start, end) => {
					this.startTime = start;
					this.endTime = end;
					this.get_trend_data(start, end);
					this.query_month_avg(start, end);
					this.query_minmax(start, end);
					this.query_weight_avg(start, end);
				};
				if (this.WEEK) {
					const weekStart = this.GetTime(7, this.dateFormat(this.date_00).slice(0, 10) + ' 00:00:00');
					const weekEnd = this.dateFormat(this.date_00).slice(0, 10) + ' 23:59:59';
					setPeriod(weekStart, weekEnd);
				} else if (this.MON) {
					const monthStart = this.dateFormat(this.date_11).slice(0, 7) + '-01 00:00:00';
					const monthEnd = this.trendMonthEnd(this.dateFormat(this.date_11)) + ' 23:59:59';
					setPeriod(monthStart, monthEnd);
				} else if (this.YEAR) {
					const yearStart = this.dateFormat(this.date_22).slice(0, 4) + '-01-01 00:00:00';
					const yearEnd = this.dateFormat(this.date_22).slice(0, 4) + '-12-31 23:59:59';
					setPeriod(yearStart, yearEnd);
				}
			},
			getcolor(id) {
				return {
					color: id === this.$t("平均") ? "#3298F7" : "black"
				}
			},
			getcolor1(id) {
				return {
					color: id === this.$t("最高") ? "#3298F7" : "black"
				}
			},
			//获取设备基础信息
			get_device_info(deviceSn) {
				if (isBPReaderDeviceSn(deviceSn)) return;
				const isCurrent = this.trendRequestGuard();
				const data = {
					deviceSn: deviceSn
				}
				this.$post(this.$url_APP_IP + this.$url_get_device_info, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/x-www-form-urlencoded'
				}).then(res => {
					if (!isCurrent()) return;
					if (res.code == 200) {
						switch (this.types_index) {
							case 0:
								// if (res.data.deviceTypeId === "13") {
								this.setTenddeviceSn(deviceSn)
								this.get_trend_data(this.startTime, this.endTime)
								this.query_month_avg(this.startTime, this.endTime)
								this.query_minmax(this.startTime, this.endTime)
								// } else {
								// 	this.setTenddeviceSn("")
								// 	this.chartData.categories = []
								// 	this.chartData.series[0].data = []
								// 	this.chartData.series[1].data = []
								// 	this.chartData2.categories = []
								// 	this.chartData2.series[0].data = []
								// 	this.Systolic_blood_pressure = "--"
								// 	this.Diastolic_blood_pressure = "--"
								// 	//最近
								// 	this.lately_Blood_pressure = "--"
								// 	this.lately_Systolic_blood_pressure = "--"
								// 	this.lately_Diastolic_blood_pressure = "--"
								// 	this.lately_pulse = "--"
								// 	//平均
								// 	this.average_Blood_pressure = "--"
								// 	this.average_Systolic_blood_pressure = "--"
								// 	this.average_Diastolic_blood_pressure = "--"
								// 	this.average_pulse = "--"
								// 	//最高
								// 	this.Maximum_Blood_pressure = "--"
								// 	this.Maximum_Systolic_blood_pressure = "--"
								// 	this.Maximum_Diastolic_blood_pressure = "--"
								// 	this.Maximum_pulse = "--"
								// 	//最低
								// 	this.Minimum_Blood_pressure = "--"
								// 	this.Minimum_Systolic_blood_pressure = "--"
								// 	this.Minimum_Diastolic_blood_pressure = "--"
								// 	this.Minimum_pulse = "--"
								// }
								break
							case 1:
								// if (res.data.deviceTypeId === "10") {
								this.setTenddeviceSn(deviceSn)
								this.get_trend_data(this.startTime, this.endTime)
								this.query_month_avg(this.startTime, this.endTime)
								this.query_minmax(this.startTime, this.endTime)
								// } else {
								// 	this.setTenddeviceSn("")
								// 	this.chartData.categories = []
								// 	this.chartData.series[0].data = []
								// 	this.chartData.series[1].data = []
								// 	this.chartData2.categories = []
								// 	this.chartData2.series[0].data = []
								// 	this.Systolic_blood_pressure = "--"
								// 	this.Diastolic_blood_pressure = "--"
								// 	//最近
								// 	this.lately_Blood_pressure = "--"
								// 	this.lately_Systolic_blood_pressure = "--"
								// 	this.lately_Diastolic_blood_pressure = "--"
								// 	this.lately_pulse = "--"
								// 	//平均
								// 	this.average_Blood_pressure = "--"
								// 	this.average_Systolic_blood_pressure = "--"
								// 	this.average_Diastolic_blood_pressure = "--"
								// 	this.average_pulse = "--"
								// 	//最高
								// 	this.Maximum_Blood_pressure = "--"
								// 	this.Maximum_Systolic_blood_pressure = "--"
								// 	this.Maximum_Diastolic_blood_pressure = "--"
								// 	this.Maximum_pulse = "--"
								// 	//最低
								// 	this.Minimum_Blood_pressure = "--"
								// 	this.Minimum_Systolic_blood_pressure = "--"
								// 	this.Minimum_Diastolic_blood_pressure = "--"
								// 	this.Minimum_pulse = "--"
								// }
								break
						}
					} else if (res.code == 500) {
						return
					} else {
						uni.setStorageSync("deviceSn", "")
						this.chartData.categories = [""]
						this.chartData.series[0].data = [""]
						this.chartData.series[1].data = [""]
						this.chartData2.categories = [""]
						this.chartData2.series[0].data = [""]
						this.Systolic_blood_pressure = "--"
						this.Diastolic_blood_pressure = "--"
						//最近
						this.lately_Blood_pressure = "--"
						this.lately_Systolic_blood_pressure = "--"
						this.lately_Diastolic_blood_pressure = "--"
						this.lately_pulse = "--"
						//平均
						this.average_Blood_pressure = "--"
						this.average_Systolic_blood_pressure = "--"
						this.average_Diastolic_blood_pressure = "--"
						this.average_pulse = "--"
						//最高
						this.Maximum_Blood_pressure = "--"
						this.Maximum_Systolic_blood_pressure = "--"
						this.Maximum_Diastolic_blood_pressure = "--"
						this.Maximum_pulse = "--"
						//最低
						this.Minimum_Blood_pressure = "--"
						this.Minimum_Systolic_blood_pressure = "--"
						this.Minimum_Diastolic_blood_pressure = "--"
						this.Minimum_pulse = "--"
					}
				})
			},
			//数据趋势
			get_trend_data(startTime, endTime) {
				const isCurrent = this.trendRequestGuard();
				const range = localRangeToChinaQueryRange(startTime, endTime);
				if (!range) return;
				let data = {
					deviceSn: uni.getStorageSync("userid"),
					timeLevel: this.timeLevel,
					slaveList: [{
							slaveSn: this.slaveSn,
							register: "highPressure"
						},
						{
							slaveSn: this.slaveSn,
							register: "lowPressure"
						},
						{
							slaveSn: "0",
							register: "weight"
						}
					],
					startTime: range.start,
					endTime: range.end,
					aggregateType: this.aggregateType
				}
				// console.log("【get_trend_data】", data)
				this.$post(this.$url_APP_IP + this.$url_get_trend_data, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json;charset=UTF-8'
				}).then(res => {
					if (!isCurrent()) return;
					// console.log("【get_trend_datares】", res)
					if (res.code == 200) {
						// ========== 辅助函数 ==========
						const clock = measurementClock();
						const timestampToDateStr = timestamp => /^\d{4}-\d{2}-\d{2}$/.test(String(timestamp)) ?
							String(timestamp) : formatMeasurementTime(parseServerMeasurementTime(timestamp), clock)
							.slice(0, 10);
						// ========== 处理血压数据 ==========
						let dataMap = new Map()
						if (res.data.highPressure) {
							res.data.highPressure.forEach(item => {
								let dateStr = timestampToDateStr(item[1])
								if (!dataMap.has(dateStr)) {
									dataMap.set(dateStr, {
										high: null,
										low: null
									})
								}
								dataMap.get(dateStr).high = item[0] ? parseFloat(item[0]) : null
							})
						}

						if (res.data.lowPressure) {
							res.data.lowPressure.forEach(item => {
								let dateStr = timestampToDateStr(item[1])
								if (!dataMap.has(dateStr)) {
									dataMap.set(dateStr, {
										high: null,
										low: null
									})
								}
								dataMap.get(dateStr).low = item[0] ? parseFloat(item[0]) : null
							})
						}

						const dateList = this.trendDateList(startTime, endTime);

						let weightMap = new Map()
						if (res.data.weight && res.data.weight.length > 0) {
							res.data.weight.forEach(item => {
								let dateStr = timestampToDateStr(item[1])
								weightMap.set(dateStr, item[0] ? parseFloat(item[0]) : null)
							})
						}

						// 4. 缓存原始数据并按当前单位渲染
						this.trendRawCache = {
							dataMap: this.mapToPlain(dataMap),
							weightMap: this.mapToPlain(weightMap),
							dateList: dateList.slice()
						};
						this.renderTrendCharts(this.trendRawCache);
					} else if (res.code == 500) {
						this.trendRawCache = null
						this.setDefaultData()
						return
					} else {
						uni.showToast({
							title: res.msg,
							icon: 'none'
						})
						this.trendRawCache = null
						this.setDefaultData()
						return
					}
				})
			},

			setDefaultData() {
				this.trendRawCache = null
				this.chartData = {
					categories: ['0'],
					series: [{
						legendShape: '#FC7F41',
						name: this.$t('收缩压'),
						data: [null],
						connectNulls: true,
						pointShape: 'circle',
						showSymbol: true
					}, {
						legendShape: '#4CD964',
						name: this.$t('舒张压'),
						data: [null],
						connectNulls: true,
						pointShape: 'circle',
						showSymbol: true
					}]
				}
				this.chartData2 = {
					categories: ['0'],
					series: [{
						legendShape: '#3298F7',
						name: this.$t('体重'),
						data: [null]
					}]
				}
				this.nudgeTrendCharts()
			},

			//血压计统计每日平均值计算总最大最小值
			query_month_avg(startTime, endTime) {
				const isCurrent = this.trendRequestGuard();
				const range = localRangeToChinaQueryRange(startTime, endTime);
				if (!range) return;
				let data = {
					deviceSn: uni.getStorageSync("userid"),
					slaveList: [{
						slaveSn: this.slaveSn,
						register: "highPressure"
					}, ],
					startTime: range.start,
					endTime: range.end,
				}
				// console.log("【血压计统计每日平均值计算总最大最小值data】", data)
				this.$post(this.$url_APP_IP + this.$url_query_month_avg, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json;charset=UTF-8'
				}).then(res => {
					if (!isCurrent()) return;
					// console.log("【血压计统计每日平均值计算总最大最小值res】", res)
					if (res.code == 200) {
						this.bpMonthAvgRaw = res.data
						this.applyBpMonthAvgDisplay(res.data)
					} else if (res.code == 500) {
						this.bpMonthAvgRaw = null
						this.Systolic_blood_pressure = "--"
						this.Diastolic_blood_pressure = "--"
						return
					} else {
						uni.showToast({
							title: res.msg,
							icon: 'none'
						})
					}
				})
			},
			//血压计最高最低平均数值
			query_minmax(startTime, endTime) {
				const isCurrent = this.trendRequestGuard();
				const range = localRangeToChinaQueryRange(startTime, endTime);
				if (!range) return;
				let data = {
					deviceSn: uni.getStorageSync("userid"),
					dataType: "min",
					slaveList: [{
						slaveSn: this.slaveSn,
						register: "highPressure"
					}, ],
					startTime: range.start,
					endTime: range.end,
				}
				this.$post(this.$url_APP_IP + this.$url_query_minmax, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json;charset=UTF-8'
				}).then(res => {
					if (!isCurrent()) return;
					if (res.code == 200) {
						this.bpMinMaxRaw = res.data
						this.applyBpMinMaxDisplay(res.data)
					} else if (res.code == 500) {
						this.bpMinMaxRaw = null
						//最近
						this.lately_Blood_pressure = "--"
						this.lately_Systolic_blood_pressure = "--"
						this.lately_Diastolic_blood_pressure = "--"
						this.lately_pulse = "--"
						//平均
						this.average_Blood_pressure = "--"
						this.average_Systolic_blood_pressure = "--"
						this.average_Diastolic_blood_pressure = "--"
						this.average_pulse = "--"
						//最高
						this.Maximum_Blood_pressure = "--"
						this.Maximum_Systolic_blood_pressure = "--"
						this.Maximum_Diastolic_blood_pressure = "--"
						this.Maximum_pulse = "--"
						//最低
						this.Minimum_Blood_pressure = "--"
						this.Minimum_Systolic_blood_pressure = "--"
						this.Minimum_Diastolic_blood_pressure = "--"
						this.Minimum_pulse = "--"
					} else {
						uni.showToast({
							title: res.msg,
							icon: 'none'
						})
					}
				})
			},
			//体脂秤统计最近1周/月平均体重、bmi、变化速度
			query_weight_avg(startTime, endTime) {
				const isCurrent = this.trendRequestGuard();
				const range = localRangeToChinaQueryRange(startTime, endTime);
				if (!range) return;
				let data = {
					deviceSn: uni.getStorageSync("userid"),
					startTime: range.start,
					endTime: range.end,
				}
				this.$post(this.$url_APP_IP + this.$url_query_weight_avg, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json;charset=UTF-8'
				}).then(res => {
					if (!isCurrent()) return;
					if (res.code == 200) {
						this.weightAvgRaw = res.data
						this.applyWeightAvgDisplay(res.data)
					} else if (res.code == 500) {
						this.weightAvgRaw = null
						this.Mean_value = "--"
						this.bmi = "--"
						this.weight_value = "--"
					} else {
						uni.showToast({
							title: res.msg,
							icon: 'none'
						})
					}
				})
			},
			//体脂秤计算当天最高/最低/平均体重和肥胖等级
			query_weight_day(startTime, endTime) {
				// 切换图表周期不影响今日统计。保存后的新请求优先于之前的查询。
				const isCurrent = reportRequestGuard(this);
				const range = localRangeToChinaQueryRange(startTime, endTime);
				if (!range) return;
				const requestId = this._weightDayRequestId = (this._weightDayRequestId || 0) + 1;
				let data = {
					deviceSn: uni.getStorageSync("userid"),
					startTime: range.start,
					endTime: range.end,
				}
				console.log("【体脂秤计算当天最高/最低/平均体重和肥胖等级data】", data)
				this.$post(this.$url_APP_IP + this.$url_query_weight_day, data, {
					'Authorization': 'Bearer ' + uni.getStorageSync("token"),
					'content-type': 'application/json;charset=UTF-8'
				}).then(res => {
					console.log("【体脂秤计算当天最高/最低/平均体重和肥胖等级res】", res)
					if (requestId !== this._weightDayRequestId || this._trendVisible === false ||
						this.types_index !== 2 || !isCurrent()) return;
					if (res.code == 200 || res.code == 500) {
						this.weightDayRaw = res.code == 200 ? res.data : null
						this.applyWeightDayDisplay(this.weightDayRaw)
					} else {
						uni.showToast({
							title: res.msg,
							icon: 'none'
						})
					}
				})
			},
			//时间戳转时间
			formatDate(value) {
				const ymd = /^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? String(value) : formatMeasurementTime(
					parseServerMeasurementTime(value)).slice(0, 10);
				const data = new Date(ymd + 'T00:00:00Z');
				const month = data.getUTCMonth() + 1;
				const day = data.getUTCDate();
				const year = data.getUTCFullYear();
				const hours = data.getHours();
				const minutes = data.getMinutes();
				const seconds = data.getSeconds();
				let formattedTime
				if (this.WEEK == true) {
					formattedTime = `${month}.${day}`;
				} else if (this.MON == true) {
					formattedTime = `${day}`;
				} else if (this.YEAR == true) {
					formattedTime = `${month}`;
				}
				return formattedTime;
			},
			bg(bg) {
				const bloodPressureColors = {
					[this.$t("血压偏低")]: "#FFF176",
					[this.$t("正常血压")]: "#58BF78",
					[this.$t("正常高血压值")]: "#FFEC01",
					[this.$t("一级高血压")]: "#FCCD41",
					[this.$t("二级高血压")]: "#F55A5A"
				};
				return {
					background: bloodPressureColors[bg] || '#FFFFFF'
				};
			},
			bgaaa(lowPressure, highPressure) {
				const {
					key
				} = classifyBloodPressure(lowPressure, highPressure);
				return this.$t(key);
			},
			bg1(bg) {
				const weightStatusColors = {
					[this.$t("体重过轻")]: "#FCCD41",
					[this.$t("正常体重")]: "#58BF78",
					[this.$t("超重")]: "#FC7F41",
					[this.$t("一级肥胖")]: "#F55A5A",
					[this.$t("二级肥胖")]: "#7A0101",
					[this.$t("三级肥胖或病态肥胖")]: "#333333"
				};
				return {
					background: weightStatusColors[bg] || '#FFFFFF'
				};
			},
			bindDateChange1(e) {
				this.trendFollowToday.week = e.detail.value.slice(0, 10) === getLocalTimeAllJSON().YMD.slice(0, 10);
				this.date_0 = e.detail.value.replace(/-/g, "/");
				this.date_00 = e.detail.value;
				const formattedDate = this.dateFormat(this.date_00).slice(0, 10);
				const weekStart = this.GetTime(7, formattedDate + ' 00:00:00');
				const weekEnd = formattedDate + ' 23:59:59';
				this.startTime = weekStart;
				this.endTime = weekEnd;
				this.get_trend_data(weekStart, weekEnd);
				this.query_month_avg(weekStart, weekEnd);
				this.query_minmax(weekStart, weekEnd);
				this.query_weight_avg(weekStart, weekEnd);
			},
			bindDateChange2(e) {
				this.trendFollowToday.month = e.detail.value.slice(0, 7) === getLocalTimeAllJSON().YMD.slice(0, 7);
				this.date_1 = e.detail.value.slice(0, 7).replace("-", "/");
				this.date_11 = e.detail.value;
				const monthStart = this.dateFormat(this.date_11).slice(0, 7) + '-01 00:00:00';
				const monthEnd = this.trendMonthEnd(this.dateFormat(this.date_11)) + ' 23:59:59';
				this.startTime = monthStart;
				this.endTime = monthEnd;
				this.get_trend_data(monthStart, monthEnd);
				this.query_month_avg(monthStart, monthEnd);
				this.query_minmax(monthStart, monthEnd);
				this.query_weight_avg(monthStart, monthEnd);
			},
			bindDateChange3(e) {
				this.trendFollowToday.year = e.detail.value.slice(0, 4) === getLocalTimeAllJSON().YMD.slice(0, 4);
				this.date_2 = e.detail.value.slice(0, 4);
				this.date_22 = e.detail.value;
				const yearStart = this.dateFormat(this.date_22).slice(0, 4) + '-01-01 00:00:00';
				const yearEnd = this.dateFormat(this.date_22).slice(0, 4) + '-12-31 23:59:59';
				this.startTime = yearStart;
				this.endTime = yearEnd;
				this.get_trend_data(yearStart, yearEnd);
				this.query_month_avg(yearStart, yearEnd);
				this.query_minmax(yearStart, yearEnd);
				this.query_weight_avg(yearStart, yearEnd);
			},
			bindDateChange(e) {
				this.birthday = e.detail.value.replace(/-/g, "/");
			},
			//当前时间
			dateFormat(time) {
				const match = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(
					String(time || ''));
				if (match) return match[1] + '-' + match[2].padStart(2, '0') + '-' + (match[3] || '01').padStart(2, '0') +
					' ' + (match[4] || '00').padStart(2, '0') + ':' + (match[5] || '00') + ':' + (match[6] || '00');
				if (/^\d{4}$/.test(String(time))) return time + '-01-01 00:00:00';
				return formatMeasurementTime(parsePhoneMeasurementTime(time));
			},
			GetTime(day_ID, date_riqi) {
				const calendar = this.dateFormat(date_riqi);
				return shiftCalendarDay(calendar.slice(0, 10), 1 - day_ID) + calendar.slice(10);
			},
			button_WEEK() {
				this.WEEK = true;
				this.MON = false;
				this.YEAR = false;
				this.data_type = 0;
				this.timeLevel = 0;
				const formattedDate = this.dateFormat(this.date_00).slice(0, 10);
				const weekStart = this.GetTime(7, formattedDate + ' 00:00:00');
				const weekEnd = formattedDate + ' 23:59:59';
				this.startTime = weekStart;
				this.endTime = weekEnd;
				this.get_trend_data(weekStart, weekEnd);
				this.query_month_avg(weekStart, weekEnd);
				this.query_minmax(weekStart, weekEnd);
				this.query_weight_avg(weekStart, weekEnd);
			},
			button_MON() {
				this.WEEK = false;
				this.MON = true;
				this.YEAR = false;
				this.data_type = 1;
				this.timeLevel = 0;
				const monthStart = this.dateFormat(this.date_11).slice(0, 7) + '-01 00:00:00';
				const monthEnd = this.trendMonthEnd(this.dateFormat(this.date_11)) + ' 23:59:59';
				this.startTime = monthStart;
				this.endTime = monthEnd;
				this.get_trend_data(monthStart, monthEnd);
				this.query_month_avg(monthStart, monthEnd);
				this.query_minmax(monthStart, monthEnd);
				this.query_weight_avg(monthStart, monthEnd);
			},
			button_YEAR() {
				this.WEEK = false;
				this.MON = false;
				this.YEAR = true;
				this.data_type = 2;
				this.timeLevel = 1;
				const yearStart = this.dateFormat(this.date_22).slice(0, 4) + '-01-01 00:00:00';
				const yearEnd = this.dateFormat(this.date_22).slice(0, 4) + '-12-31 23:59:59';
				this.startTime = yearStart;
				this.endTime = yearEnd;
				this.get_trend_data(yearStart, yearEnd);
				this.query_month_avg(yearStart, yearEnd);
				this.query_minmax(yearStart, yearEnd);
				this.query_weight_avg(yearStart, yearEnd);
			},
			//悬浮框点击按钮
			fabClick() {
				this.fillOut = true
			},
			BMI_tap() {
				this.$refs.popup.open("center")
			},
			BMI_tap2() {
				this.$refs.popup1.open("center")
			},
		}
	};
</script>

<style lang="scss" scoped>
	.pagedsismj {
		color: #1A1A1A;
		min-height: 100vh;
		background: #F5F7FA;
	}

	.pagedsismj_1 {
		background: #F5F7FA;
		padding-bottom: 120px;
	}

	.pagedsismj_2 {
		padding-top: 20px;
		display: flex;
		flex-direction: column;
		align-items: center;
	}

	.title_all {
		height: 60px;
		padding: 30px 10px 10px 10px;
		display: flex;
		flex-direction: row;
		align-items: center;
		position: fixed;
		width: 100vw;
		top: 0;
		background: #F5F7FA;
	}

	.title {
		color: black;
		text-align: center;
		width: 85%;
		font-weight: bold;
		font-size: 16px;
	}

	.title_time {
		width: 88vw;
		border-radius: 12px;
		background: #EEF1F6;
		display: flex;
		padding: 4px;
		flex-direction: row;
		justify-content: space-between;
		align-items: center;
		text-align: center;
		box-sizing: border-box;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
	}

	.button_time_1 {
		flex: 1;
		height: 36px;
		font-size: 14px;
		font-weight: 600;
		color: #FFFFFF;
		display: flex;
		background: #3298F7;
		border-radius: 10px;
		justify-content: center;
		align-items: center;
		box-shadow: 0 2px 8px rgba(50, 152, 247, 0.28);
	}

	.button_time_2 {
		flex: 1;
		height: 36px;
		font-size: 14px;
		font-weight: 500;
		display: flex;
		background: transparent;
		justify-content: center;
		border: none;
		color: #333333;
		align-items: center;
	}

	.view_bor {
		width: 1px;
		height: 18px;
		background: #D5DBE5;
		flex-shrink: 0;
		margin: 0 2px;
	}

	.pagedsismj_3 {
		width: 88vw;
		margin-top: 16px;
		display: flex;
		justify-content: space-between;
		align-items: center;
		box-sizing: border-box;
	}

	.pagedsismj_4 {
		flex: 0 0 auto;
		display: flex;
		flex-direction: row;
		align-items: center;
	}

	.pagedsismj_5 {
		display: flex;
		flex-direction: row;
		justify-content: center;
		align-items: center;
		padding: 6px 10px;
		border-radius: 10px;
		border: 1px solid #E5E8EF;
		background: #FFFFFF;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
	}

	.device_picker_icon {
		width: 18px;
		height: 18px;
		margin-right: 6px;
		flex-shrink: 0;
	}

	.device_picker_text {
		font-size: 13px;
		color: #1A1A1A;
		font-weight: 500;
		margin-right: 2px;
		max-width: 56px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.data_type_0 {
		flex: 1;
		display: flex;
		justify-content: center;
		align-items: center;
		padding: 0 8px;
		min-width: 0;
	}

	.date_picker_row {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
	}

	.date_picker_text {
		font-size: 13px;
		color: #666666;
		margin-right: 2px;
		max-width: 42vw;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.pagedsismj_6 {
		flex: 0 0 auto;
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
		background: #EEF1F6;
		border-radius: 10px;
		padding: 3px;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
	}

	.ziti,
	.ziti_1 {
		font-weight: 600;
		font-size: 12px;
		color: #666666;
		padding: 6px 10px;
		border-radius: 8px;
		line-height: 1;
		margin: 0;
	}

	.metric-active {
		background: #3298F7;
		color: #FFFFFF !important;
		box-shadow: 0 2px 6px rgba(50, 152, 247, 0.25);
	}

	.table_bg {
		width: auto;
		background: #FFFFFF;
		margin: 16px 16px 0;
		padding: 16px 14px 8px;
		border-radius: 16px;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
	}

	.chart_card_title {
		font-size: 16px;
		font-weight: 700;
		color: #1A1A1A;
		margin-bottom: 10px;
	}

	.table_jjj_1 {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: flex-start;
	}

	.chart_summary_left {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}

	.chart_summary_divider {
		width: 1px;
		height: 40px;
		background: #E5E8EF;
		margin: 0 16px;
		flex-shrink: 0;
	}

	.chart_summary_legend {
		display: flex;
		flex-direction: column;
		justify-content: center;
		flex-shrink: 0;
		padding-right: 4px;
	}

	.chart_legend_item {
		display: flex;
		flex-direction: row;
		align-items: center;
	}

	.chart_legend_item+.chart_legend_item {
		margin-top: 8px;
	}

	.chart_legend_text {
		font-size: 12px;
		color: #999999;
		margin-left: 6px;
	}

	.pingjun {
		display: flex;
		flex-direction: row;
		align-items: center;
	}

	.pingjun_1 {
		background: #FC7F41;
		width: 8px;
		height: 8px;
		border-radius: 50%;
	}

	.pingjun_2 {
		background: #4CD964;
		width: 8px;
		height: 8px;
		border-radius: 50%;
	}

	.pingjun_3 {
		color: #999999;
		font-size: 12px;
		margin-left: 0;
	}

	.table_item_text {
		font-size: 20px;
		font-weight: 700;
		margin-top: 4px;
		color: #1A1A1A;
	}

	.bp_summary_value {
		display: flex;
		flex-direction: row;
		align-items: baseline;
		margin-top: 4px;
		flex-wrap: wrap;
	}

	.bp_summary_value_sm {
		margin-top: 2px;
	}

	.bp_sys {
		font-size: 28px;
		font-weight: 700;
		color: #FC7F41;
		line-height: 1.2;
	}

	.bp_slash {
		font-size: 22px;
		font-weight: 600;
		color: #999999;
	}

	.bp_dia {
		font-size: 28px;
		font-weight: 700;
		color: #4CD964;
		line-height: 1.2;
	}

	.bp_unit {
		font-size: 13px;
		color: #999999;
		font-weight: 500;
		margin-left: 2px;
	}

	.bp_summary_value_sm .bp_sys,
	.bp_summary_value_sm .bp_dia {
		font-size: 22px;
	}

	.bp_summary_value_sm .bp_slash {
		font-size: 18px;
	}

	.bp_summary_value_sm .bp_unit {
		font-size: 12px;
	}

	.charts-box {
		margin-top: 12px;
		padding: 0;
		background: #FFFFFF;
		border-radius: 12px;
		width: 100%;
		height: 280px;
	}

	.img_iocn_bg {
		width: 28px;
		height: 28px;
		object-fit: contain;
	}

	.xueya_type {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: #258C41;
		margin-left: 0;
		margin-right: 4px;
		flex-shrink: 0;
	}

	.title_font_bg {
		margin-left: 5px;
		font-size: 14px;
		font-weight: 400;
	}

	.xueyastylesss {
		margin-top: 6px;
		text-align: center;
		line-height: 15px;
		width: 52px;
		font-size: 12px;
		font-weight: 400;
		color: #666666;
	}

	.typesstyle_title {
		display: flex;
		flex-direction: column;
		margin-left: 12px;
		margin-right: 8px;
		flex: 1;
		min-width: 0;
	}

	.card_item_title {
		font-size: 13px;
		color: #666666;
		font-weight: 500;
		margin-bottom: 2px;
	}

	.card_meta_row {
		display: flex;
		flex-direction: row;
		align-items: center;
		margin-top: 4px;
	}

	.card_meta_text {
		font-size: 12px;
		color: #999999;
		margin-left: 4px;
	}

	.card_right_area {
		display: flex;
		flex-direction: row;
		align-items: center;
		flex-shrink: 0;
		margin-right: 8px;
	}

	.status_badge {
		display: flex;
		flex-direction: row;
		align-items: center;
		max-width: 28vw;
		padding: 4px 8px;
		border-radius: 999px;
		background: #F2F4F7;
		margin-right: 4px;
	}

	.status_badge_text {
		font-size: 11px;
		color: #666666;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.title_type_bg {
		display: flex;
		flex-direction: row;
		align-items: center;
		margin-left: 5px;
	}

	.border_bg {
		width: auto;
		background: #EEEEEE;
		height: 1px;
		margin-top: 5px;
	}

	.title_all_bg {
		display: flex;
		flex-direction: row;
		justify-content: space-between;
		margin-top: 5px;
		align-items: center;
	}

	.text_item_bg {
		font-size: 10px;
		color: #999999;
		margin-top: 2px;
	}

	.text_item_bg_1 {
		font-weight: 700;
		margin-top: 4px;
		font-size: 15px;
		color: #1A1A1A;
	}

	.tizhongsds {
		width: 80vw;
		margin-left: 20px;
		margin-right: 20px;
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-top: 20px;
	}

	.icon_item_bg,
	.icon_item_bgsdsadsa {
		min-height: 88px;
		height: auto;
		margin-top: 12px;
		margin-left: 16px;
		margin-right: 16px;
		padding: 12px 4px;
		display: flex;
		justify-content: flex-start;
		align-items: center;
		flex-direction: row;
		background: #FFFFFF;
		border-radius: 16px;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
		box-sizing: border-box;
	}

	.icon_item_bgsdsadsa {
		margin-top: 12px;
	}

	.icon_item_bg_toast {
		text-align: center;
		margin: 12px 16px 20px;
		color: #3298F7;
		padding: 14px 0;
		background: #FFFFFF;
		border-radius: 16px;
		box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
		font-size: 14px;
	}

	.icon_item_bg_1 {
		flex: 0 0 auto;
		width: 48px;
		height: 48px;
		margin-left: 12px;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		border-radius: 50%;
		background: #E8F3FF;
	}

	.icon_circle_blue {
		background: #E8F3FF;
	}

	.icon_circle_green {
		background: #E8F8EE;
	}

	.icon_circle_orange {
		background: #FFF1E8;
	}

	.text_title_types_1 {
		width: auto;
		display: flex;
		flex-direction: row;
		justify-content: space-between;
		align-items: flex-start;
		padding: 0 4px;
	}

	.weight_summary_item {
		display: flex;
		flex-direction: column;
		align-items: center;
		flex: 1;
	}

	.weight_summary_value {
		font-size: 16px;
		font-weight: 700;
		color: #1A1A1A;
		margin-top: 4px;
	}

	.text_title_types_2 {
		width: auto;
		margin-top: 4px;
		text-align: center;
		color: #999999;
		font-weight: 400;
		font-size: 11px;
	}

	.weight_card_values {
		display: flex;
		flex-direction: row;
		justify-content: space-between;
		margin-top: 6px;
	}

	.weight_card_col {
		flex: 1;
	}

	.popupsdind {
		border-radius: 20px;
		background: #fff;
		margin-top: 60px;
		padding-bottom: 10px;
		align-items: center;
		width: 85vw;
		box-sizing: border-box;
	}

	.popupsdind-header {
		display: flex;
		flex-direction: row;
		align-items: center;
		padding: 15px;
		width: 100%;
		box-sizing: border-box;
	}

	.popupsdind-header-side {
		min-width: 72px;
		height: 44px;
		display: flex;
		align-items: center;
		justify-content: flex-start;
		flex-shrink: 0;
	}

	.popupsdind-header-side:last-child {
		justify-content: flex-end;
	}

	.popupsdind-header-center {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: center;
		min-width: 0;
	}

	.popupsdind-close {
		font-size: 22px;
		line-height: 22px;
		color: #333;
	}

	.popupsdind-link {
		color: #3298F7;
		font-size: 14px;
		white-space: nowrap;
	}

	.popupsdind-date {
		display: flex;
		flex-direction: row;
		align-items: center;
		justify-content: center;
	}

	.popupsdind-date-text {
		font-size: 16px;
		color: #000;
		line-height: 22px;
		margin-right: 4px;
	}

	.popupsdind-body {
		padding: 20px;
		width: 100%;
		box-sizing: border-box;
	}

	.popupsdind_1 {
		display: flex;
		flex-direction: row;
		align-items: center;
		background: #F7F7F7;
		padding: 15px 20px;
		border-radius: 10px;
		width: 100%;
		box-sizing: border-box;
	}

	.popupsdind-input {
		flex: 1;
		min-width: 0;
		width: 0;
		text-align: center;
	}

	.popupsdind-unit {
		flex-shrink: 0;
		margin-left: 12px;
		min-width: 36px;
		text-align: right;
		white-space: nowrap;
	}

	.butonsd {
		margin: 40px 50px 20px 50px;
		border-radius: 30px;
		background: #3298F7;
		color: white;
	}

	.showTotal {
		.over {
			width: 100%;
			height: 100%;
			background: linear-gradient(180deg, #dceefc 0%, #eef6fc 45%, #f4f7fb 100%);
			position: fixed;
			top: 0;
			left: 0;
			z-index: 999;
		}

		.show {
			width: 100vw;
			height: 100vh;
			position: fixed;
			left: 0;
			right: 0;
			top: 0;
			bottom: 0;
			padding: 120px 32px 0;
			margin: auto;
			z-index: 10000;
			display: flex;
			flex-direction: column;
			align-items: stretch;
			justify-content: flex-start;
			box-sizing: border-box;
		}

		.showTotal-header {
			text-align: left;
			width: 100%;
		}

		.showTotal-date {
			color: #1a1a1a;
			font-size: 52px;
			font-weight: 700;
			letter-spacing: 1px;
			line-height: 1.2;
		}

		.showTotal-tip-row {
			display: flex;
			flex-direction: row;
			align-items: stretch;
			margin-top: 20px;
			width: 100%;
		}

		.showTotal-divider {
			width: 3px;
			flex-shrink: 0;
			margin-right: 14px;
			border-radius: 2px;
			background: linear-gradient(180deg, #2595D3, #3298F7);
		}

		.showTotal-tip {
			flex: 1;
			color: #2595D3;
			font-size: 15px;
			line-height: 1.6;
		}

		.showTotal-actions {
			display: flex;
			flex-direction: row;
			justify-content: flex-start;
			margin-top: 32px;
			width: 100%;
		}

		.showTotal-action-item {
			display: flex;
			flex-direction: column;
			align-items: center;
			padding: 24px 28px;
			border-radius: 20px;
			background: #f8fbff;
			box-shadow: 0 1px 4px rgba(0, 0, 0, 0.4);
		}

		.showTotal-action-item+.showTotal-action-item {
			margin-left: 32px;
		}

		.showTotal-action-item:active {
			opacity: 0.85;
			transform: scale(0.97);
		}

		.showTotal-action-icon {
			width: 68px;
			height: 68px;
			border-radius: 50%;
			background: linear-gradient(145deg, #eef6fc 0%, #ffffff 100%);
			display: flex;
			align-items: center;
			justify-content: center;
			box-shadow: 0 4px 12px rgba(37, 149, 211, 0.12);
		}

		.showTotal-icon-img {
			width: 46px;
			height: 46px;
			border-radius: 50%;
			object-fit: contain;
		}

		.showTotal-action-label {
			margin-top: 12px;
			font-weight: 600;
			font-size: 14px;
			text-align: center;
			color: #333333;
			width: 80px;
		}

		.showTotal-close {
			display: flex;
			justify-content: center;
			align-items: center;
			align-self: center;
			margin-top: auto;
			margin-bottom: 80px;
			width: 52px;
			height: 52px;
			border-radius: 50%;
			background: #ffffff;
			box-shadow: 0 2px 10px rgba(50, 152, 247, 0.18);
		}

		.showTotal-close:active {
			background: #e8f0fe;
		}
	}

	.uni_popup_bg {
		width: 85vw;
		height: 80vh;
		padding: 10px;
		margin: 15px;
		border-radius: 20px;
		background: white;
	}

	.scroll-Y {
		height: 70vh;
	}

	.xueyastyle {
		background: #FFFFFF;
		width: 85vw;
		margin-left: 8vw;
		margin-right: 8vw;
		border-radius: 24px;
		display: flex;
		flex-direction: column;
		justify-content: center;
		align-items: center;
		padding-top: 20px;
		padding-left: 10px;
		padding-right: 10px;
		padding-bottom: 40px;
	}
</style>