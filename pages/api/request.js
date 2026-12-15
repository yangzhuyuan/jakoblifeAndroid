// request.js
import { measurementRequestOptions } from './unitls/measurementTime.js'
import { healthPressureRequestScope, observeHealthPressureSuccess } from '../tabBar/main/Reminders/api/healthMeasurement.js'
function request(url, method, data = {}, header = {}, options = {}) {
	// Bound small device/history requests; waveform uploads keep their existing timeout.
	const deviceRequest = /\/(?:jakoblife\/fat_scale|device_app\/(?:query_log_v2|get_device_info|list_recipe)|device\/data\/list)(?:\?|$)/.test(url);
	const reminderWrite = method === 'POST' && /\/device\/data\/editData(?:\?|$)/.test(url) &&
		['MedicationReminder', 'BloodPressureReminder', 'MedicationEffectAnalysis', 'BloodPressureReminderChecks',
			'MedicationReminderChecks', 'BloodPressureReminderHistory', 'MedicationReminderHistory'].includes(data && data.dataType);
	let healthScope = null
	try { if (method === 'POST') healthScope = healthPressureRequestScope(url) } catch (e) {}
	return new Promise((resolve, reject) => {
		uni.request(measurementRequestOptions({
			url: url,
			method: method,
			data: data,
			header: header,
			timeout: Number.isFinite(options.timeout) && options.timeout > 0 ? options.timeout : (deviceRequest || reminderWrite ? 15000 : 60000 * 20),
			success: (res) => {
				// 这里可以根据你的需要处理响应结果
				if (res.statusCode === 200) {
					resolve(res.data);
					try { observeHealthPressureSuccess(healthScope, data, res.data) } catch (e) {}
				} else {
					// Opt-in diagnostics for measurement uploads; preserve other callers' error contract.
					const body = res.data;
					reject(options.errorDetails ? {
						statusCode: res.statusCode,
						code: body && body.code,
						msg: body && (body.msg || body.message) || 'HTTP ' + res.statusCode
					} : body);
				}
			},
			fail: (err) => {
				reject(err);
			}
		}, options));
	});
}

export const myRequest = (url, method, data = {}, header = {}) => {
	return request(url, method, data, header);
};


// 导出封装的请求方法
export const getRequest = (url, data = {}, header = {}) => {
	return request(url, 'GET', data, header);
};

export const postRequest = (url, data = {}, header = {}, options = {}) => {
	return request(url, 'POST', data, header, options);
};

export const putRequest = (url, data = {}, header = {}) => {
	return request(url, 'PUT', data, header);
};


// 可以根据需要继续添加其他 HTTP 方法的封装，如 putRequest, deleteRequest 等。
