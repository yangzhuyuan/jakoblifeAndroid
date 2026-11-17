const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const moduleFile = 'pages/tabBar/newatch/util/ycApiV2Health.js';
const apiLogs = [];
const context = vm.createContext({ module: { exports: {} }, setTimeout, clearTimeout,
  console: { log: (...args) => apiLogs.push(args), warn: (...args) => apiLogs.push(args) } });
vm.runInContext(fs.readFileSync(path.join(root, moduleFile), 'utf8').replace(/export /g, '') +
  '\nmodule.exports = { API_V2_MEASUREMENTS, normalizeApiV2Result, logApiV2Data, subscribeApiV2Event, prepareApiV2Events, createApiV2Bridge, parseApiV2Ppg, parseApiV2Ecg, createApiV2HealthSession };', context);
const api = context.module.exports;
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ delayed = false, responses = [] } = {}) {
  let connected = true, current, timerId = 0;
  const calls = [], changes = [], receivers = {}, timers = new Map();
  const bridge = {
    syncEcgHistory(index, receive) { calls.push({ method: 'collectEcgDataWithIndex', args: [0, index] }); receivers.history = receive;
      return () => { delete receivers.history; }; },
    subscribe(kind, callback) { receivers[kind] = callback; return () => { delete receivers[kind]; }; },
    invoke(method, args) {
      return new Promise(resolve => {
        calls.push({ method, args: plain(args), finish: resolve });
        if (!delayed) resolve({ code: responses.length ? responses.shift() : 0 });
      });
    }
  };
  const session = api.createApiV2HealthSession({ bridge, isConnected: () => connected,
    onChange: state => { current = plain(state); changes.push(current); },
    setTimer: callback => { timers.set(++timerId, callback); return timerId; },
    clearTimer: id => timers.delete(id)
  });
  return { session, calls, changes, receivers, timers, get state() { return current; },
    disconnect: () => { connected = false; },
    publish: () => { const callbacks = [...timers.values()]; timers.clear(); callbacks.forEach(fn => fn()); }
  };
}

test('API responses retain failure/unsupported codes and never treat absent results as success', () => {
  assert.equal(api.normalizeApiV2Result('{"code":"0","data":{"ok":true}}').code, 0);
  for (const code of [1, 2, -1, -2]) assert.equal(api.normalizeApiV2Result({ code: String(code) }).code, code);
  for (const raw of [0, null, {}, { code: '' }, { code: false }, { code: '0oops' }, { code: 0.5 }]) {
    assert.equal(api.normalizeApiV2Result(raw).code, -1);
  }
});

test('measurement commands use booleans and API V2 measurement enums, not history-query enums', async () => {
  const h = setup();
  for (const type of [0, 2, 4, 5, 10, 12]) {
    assert.equal(await h.session.measure(type, true), true);
    assert.equal(await h.session.measure(type, false), true);
  }
  assert.deepEqual(h.calls.map(call => [call.method, call.args]), [0, 2, 4, 5, 10, 12].flatMap(type => [
    ['appControlMeasureHealthData', [true, type]], ['appControlMeasureHealthData', [false, type]]
  ]));
  assert.equal(await h.session.measure(1, true), false);
  assert.equal(await h.session.measure(0, 1), false);
  assert.equal(h.calls.length, 12);
  await h.session.close();
  assert.equal(h.calls.length, 12, 'completed measurements are not stopped again');
});

test('ECG buttons send dedicated start/stop commands and a completed stop is not repeated on exit', async () => {
  assert.ok(api.API_V2_MEASUREMENTS.some(item => item.type === 'ecg' && item.label === 'ECG'));
  const h = setup();
  assert.equal(await h.session.measure('ecg', true), true);
  assert.deepEqual(h.state.activeMeasurements, ['ecg']);
  assert.equal(await h.session.measure('ecg', false), true);
  assert.deepEqual(h.state.activeMeasurements, []);
  await h.session.close();
  assert.deepEqual(h.calls.map(call => [call.method, call.args]), [
    ['startECGMeasurement', []], ['stopECGMeasurement', []]
  ]);
});

test('leaving during ECG start waits for acknowledgement and stops only the ECG started by this panel', async () => {
  const h = setup({ delayed: true });
  const start = h.session.measure('ecg', true); await flush();
  assert.equal(await h.session.measure('ecg', true), false, 'an in-flight command blocks double clicks');
  const close = h.session.close();
  h.calls[0].finish({ code: 0 }); await flush();
  assert.equal(await start, true);
  assert.deepEqual(h.calls.map(call => call.method), ['startECGMeasurement', 'stopECGMeasurement']);
  h.calls[1].finish({ code: 0 }); await close;
});

test('unsupported ECG start is reported as failure and is not stopped later', async () => {
  const h = setup({ responses: [2] });
  assert.equal(await h.session.measure('ecg', true), false);
  assert.match(h.state.message, /不支持/);
  assert.deepEqual(h.state.activeMeasurements, []);
  await h.session.close();
  assert.equal(h.calls.length, 1);
});

test('ECG native methods receive only a callback and preserve failure codes on both platforms', async () => {
  for (const platform of ['android', 'ios']) {
    const calls = [];
    const plugin = {};
    for (const method of ['startECGMeasurement', 'stopECGMeasurement']) {
      plugin[method] = function(...args) {
        assert.equal(this, plugin);
        assert.equal(args.length, 1, 'ECG does not accept a parameter array');
        assert.equal(typeof args[0], 'function');
        calls.push(method);
        args[0]({ code: method === 'startECGMeasurement' ? 0 : 2 });
      };
    }
    const bridge = api.createApiV2Bridge({ platform, plugin });
    assert.equal((await bridge.invoke('startECGMeasurement', [])).code, 0);
    assert.equal((await bridge.invoke('stopECGMeasurement', [])).code, 2);
    assert.deepEqual(calls, ['startECGMeasurement', 'stopECGMeasurement']);
    const missing = api.createApiV2Bridge({ platform, plugin: {} });
    assert.equal((await missing.invoke('startECGMeasurement', [])).code, -2);
    assert.equal((await missing.invoke('stopECGMeasurement', [])).code, -2);
  }
});

test('blood pressure has its own menu item and uses the documented integer flag start/stop API', async () => {
  assert.ok(api.API_V2_MEASUREMENTS.some(item => item.type === 'bloodPressure' && item.label === '血压'));
  const h = setup();
  assert.equal(await h.session.measure('bloodPressure', true), true);
  assert.equal(h.state.bloodPressure, null, 'a successful command does not fabricate a pressure result');
  assert.equal(await h.session.measure('bloodPressure', false), true);
  assert.deepEqual(h.calls.map(call => [call.method, call.args]), [
    ['appStartBloodMeasurement', [1]], ['appStartBloodMeasurement', [0]]
  ]);
  await h.session.close();
  assert.equal(h.calls.length, 2);
});

test('leaving during a blood pressure start waits for acknowledgement then sends the blood pressure stop', async () => {
  const h = setup({ delayed: true });
  const start = h.session.measure('bloodPressure', true); await flush();
  const close = h.session.close();
  h.calls[0].finish({ code: 0 }); await flush();
  assert.equal(await start, true);
  assert.deepEqual(h.calls.map(call => [call.method, call.args]), [
    ['appStartBloodMeasurement', [1]], ['appStartBloodMeasurement', [0]]
  ]);
  h.calls[1].finish({ code: 0 }); await close;
});

test('blood pressure values come from real events and accept both ordinary and inflatable structured results', async () => {
  const h = setup();
  h.receivers.bloodPressure('{"data":{"bloodSBP":128,"bloodDBP":78}}');
  assert.deepEqual(h.state.bloodPressure, { systolic: 128, diastolic: 78 });
  h.receivers.inflatableBloodPressure({ systolicBloodPressure: '135', diastolicBloodPressure: '85', heartRate: 72 });
  assert.deepEqual(h.state.bloodPressure, { systolic: 135, diastolic: 85 });
  for (const payload of [{ code: 0 }, { bloodSBP: 120 }, { bloodSBP: 0, bloodDBP: 0 }, { datas: [0, 120, 80, 70] }]) {
    h.receivers.bloodPressure(payload);
    assert.deepEqual(h.state.bloodPressure, { systolic: 135, diastolic: 85 });
  }
  await h.session.measure('bloodPressure', true);
  assert.equal(h.state.bloodPressure, null, 'starting a new measurement clears the previous pressure result');
  await h.session.close();
});

test('PPG configures the demo sample rate before 04 and 08; double clicks cannot overlap', async () => {
  const h = setup({ delayed: true });
  const started = h.session.ppg(true);
  assert.equal(await h.session.ppg(true), false);
  await flush();
  assert.deepEqual(h.calls.map(call => [call.method, call.args]), [['appConfigureSampleRate', [0, 2500]]]);
  assert.equal(h.state.ppgActive, false);
  h.calls[0].finish({ code: 0 }); await flush();
  assert.deepEqual(h.calls.map(call => call.args), [[0, 2500], [1, 4]]);
  h.calls[1].finish({ code: 0 }); await flush();
  assert.deepEqual(h.calls.map(call => call.args), [[0, 2500], [1, 4], [1, 8]]);
  h.calls[2].finish({ code: 0 });
  assert.equal(await started, true);
  assert.equal(h.state.ppgActive, true);
  assert.equal(h.state.ppgPackets, 0, 'command acknowledgement is not PPG data');
  const stopped = h.session.ppg(false); await flush();
  assert.deepEqual(h.calls[3].args, [0, 4]);
  h.calls[3].finish({ code: 0 }); await flush();
  assert.deepEqual(h.calls[4].args, [0, 8]);
  h.calls[4].finish({ code: 0 });
  assert.equal(await stopped, true);
  assert.equal(h.state.ppgActive, false);
  await h.session.close();
  assert.equal(h.calls.length, 5);
});

test('a partially failed PPG start is reported as failure and both attempted channels are closed', async () => {
  for (const results of [[0, 2], [1, 0]]) {
    const h = setup({ responses: [0, ...results] });
    assert.equal(await h.session.ppg(true), false);
    assert.deepEqual(h.calls.map(call => call.args), [[0, 2500], [1, 4], [1, 8], [0, 4], [0, 8]]);
    assert.equal(h.state.ppgActive, false);
    assert.equal(h.state.ppgPackets, 0);
    assert.ok(h.state.message.includes('失败') || h.state.message.includes('不支持'));
    await h.session.close();
  }
});

test('a failed stop still attempts the second channel and does not claim that PPG is off', async () => {
  const h = setup({ responses: [0, 0, 0, 1, 0] });
  await h.session.ppg(true);
  assert.equal(await h.session.ppg(false), false);
  assert.equal(h.state.ppgActive, true);
  assert.deepEqual(h.calls.slice(3).map(call => call.args), [[0, 4], [0, 8]]);
  await h.session.close();
  assert.deepEqual(h.calls.slice(5).map(call => call.args), [[0, 4], [0, 8]]);
});

test('leaving during the first start waits for it and closes both channels without starting the second', async () => {
  const h = setup({ delayed: true });
  const started = h.session.ppg(true); await flush();
  h.calls[0].finish({ code: 0 }); await flush();
  const close = h.session.close();
  assert.equal(h.session.close(), close);
  const changes = h.changes.length;
  h.calls[1].finish({ code: 0 }); await flush();
  assert.equal(await started, false);
  assert.deepEqual(h.calls.map(call => call.args), [[0, 2500], [1, 4], [0, 4]]);
  h.calls[2].finish({ code: 0 }); await flush();
  assert.deepEqual(h.calls[3].args, [0, 8]);
  h.calls[3].finish({ code: 0 }); await close;
  h.session.receive('heartRate', { heartValue: 80 });
  assert.equal(h.changes.length, changes);
  assert.deepEqual(Object.keys(h.receivers), []);
});

test('disconnect or device switch prevents remaining start/cleanup commands from reaching another device', async () => {
  const h = setup({ delayed: true });
  const start = h.session.ppg(true); await flush();
  h.disconnect(); const close = h.session.close();
  h.calls[0].finish({ code: 0 });
  await start; await close;
  assert.equal(h.calls.length, 1);
  assert.equal(await h.session.measure(0, true), false);
});

test('sample-rate failure or leaving during configuration never starts PPG upload', async () => {
  for (const code of [1, 2, -1, -2]) {
    const h = setup({ responses: [code] });
    assert.equal(await h.session.ppg(true), false);
    assert.match(h.state.message, /采样率设置失败/);
    await h.session.close();
    assert.deepEqual(h.calls.map(call => call.method), ['appConfigureSampleRate']);
  }
  const h = setup({ delayed: true });
  const start = h.session.ppg(true); await flush();
  const close = h.session.close();
  h.calls[0].finish({ code: 0 }); await start; await close;
  assert.equal(h.calls.length, 1);
});

test('sample rate uses the V2 plugin first and the native SDK method when available', async () => {
  const pluginCalls = [];
  const nativeCalls = [];
  const android = { importClass: () => ({ appConfigureSampleRate(type, rate, callback) {
    nativeCalls.push([type, rate]); callback.onDataResponse(253, 0, null);
  } }), implements: (name, callback) => callback };
  const bridge = api.createApiV2Bridge({ platform: 'android', android,
    plugin: { appConfigureSampleRate(args, callback) { pluginCalls.push(plain(args)); callback({ code: 0 }); } } });
  assert.equal((await bridge.invoke('appConfigureSampleRate', [0, 2500])).code, 0);
  assert.deepEqual(pluginCalls, [[0, 2500]]);
  assert.equal(nativeCalls.length, 0);
  const fallback = api.createApiV2Bridge({ platform: 'android', plugin: {}, android });
  assert.equal((await fallback.invoke('appConfigureSampleRate', [0, 2500])).code, 2);
  assert.deepEqual(nativeCalls, [[0, 2500]]);
});

test('an old custom base without the sample-rate response parser requests a native rebuild instead of sending unknown commands', async () => {
  const android = { implements: (name, callback) => callback, importClass(name) {
    if (name.endsWith('.YCBTClient')) return {};
    assert.fail('Unexpected native class: ' + name);
  } };
  const bridge = api.createApiV2Bridge({ platform: 'android', plugin: {}, android });
  const result = await bridge.invoke('appConfigureSampleRate', [0, 2500]);
  assert.equal(result.code, -2);
  assert.match(result.message, /重新打包/);
});

test('ECG raw history keeps all packets until explicit completion, blocks duplicate requests and releases callbacks', async () => {
  const h = setup();
  const result = h.session.syncEcgHistory(3); await flush();
  assert.deepEqual(h.calls[0].args, [0, 3]);
  assert.equal(await h.session.syncEcgHistory(3), false);
  const receive = h.receivers.history;
  for (let i = 0; i < 3; i++) receive({ code: 0, data: { progress: i / 3, data: [i] } });
  assert.equal(h.state.busy, true);
  assert.equal(h.state.ecgHistoryPackets, 3);
  receive({ code: 0, data: { progress: 1, isFinished: true, data: [99] } });
  assert.equal(await result, true);
  assert.equal(h.state.ecgHistoryPackets, 4);
  assert.equal(h.state.ecgHistoryProgress, 100);
  assert.equal(h.state.busy, false);
  assert.equal(h.receivers.history, undefined);
  assert.equal(h.timers.size, 0);
  receive({ code: 0, data: { data: [100] } });
  assert.equal(h.state.ecgHistoryPackets, 4);
  await h.session.close();
});

test('ECG history handles invalid indexes, SDK failures, timeout, and page exit without false completion', async () => {
  const invalid = setup();
  for (const index of [-1, NaN, 1.5, 65536]) assert.equal(await invalid.session.syncEcgHistory(index), false);
  assert.equal(invalid.calls.length, 0); await invalid.session.close();
  for (const mode of ['failure', 'timeout', 'close', 'switch']) {
    const h = setup();
    const result = h.session.syncEcgHistory(0); await flush();
    if (mode === 'failure') h.receivers.history({ code: 2 });
    if (mode === 'timeout') h.publish();
    if (mode === 'close') await h.session.close();
    if (mode === 'switch') { h.disconnect(); h.receivers.history({ code: 0, data: { progress: 1 } }); }
    assert.equal(await result, false);
    assert.equal(h.state.ecgHistoryPackets, 0);
    assert.equal(h.timers.size, 0);
    assert.equal(h.receivers.history, undefined);
    await h.session.close();
  }
});

test('Android ECG history receives repeated SDK data, prints full payloads and preserves failure codes', () => {
  let nativeCallback;
  const received = [];
  const android = { importClass: () => ({ collectHistoryDataWithIndex(type, index, callback) {
    assert.deepEqual([type, index], [0, 2]); nativeCallback = callback;
  } }), implements: (name, callback) => callback };
  const bridge = api.createApiV2Bridge({ platform: 'android', android, plugin: {} });
  const off = bridge.syncEcgHistory(2, result => received.push(plain(result)));
  const payload = { progress: 0.5, data: Array.from({ length: 1000 }, (_, i) => i) };
  nativeCallback.onDataResponse(0, 0.5, payload);
  nativeCallback.onDataResponse(0, 1, { progress: 1, data: [1000] });
  nativeCallback.onDataResponse(253, 0, null);
  assert.equal(received.length, 3);
  assert.equal(received[0].data.data.length, 1000);
  assert.equal(received[2].code, 2);
  assert.ok(apiLogs.some(args => args[0].includes('ECG 历史原始数据 index=2') && args[0].includes('998,999')));
  off(); nativeCallback.onDataResponse(0, 0, {});
  assert.equal(received.length, 3);
});

test('iOS ECG history calls the demo API with [0,index] and preserves repeated callbacks', () => {
  let callback;
  const received = [];
  const bridge = api.createApiV2Bridge({ platform: 'ios', plugin: {
    collectEcgDataWithIndex(args, cb) { assert.deepEqual(plain(args), [0, 0]); callback = cb; }
  } });
  const off = bridge.syncEcgHistory(0, result => received.push(result));
  callback({ code: 0, data: { progress: 0.2 } }); callback({ code: 0, data: { progress: 1 } });
  assert.equal(received.length, 2); off();
});

test('closing an idle panel never sends stop commands for measurements started by another page', async () => {
  const h = setup();
  h.receivers.measurement({ healthDataType: 2, state: 1 });
  await h.session.close();
  assert.equal(h.calls.length, 0);
  const own = setup();
  await own.session.measure(0, true); await own.session.close();
  assert.deepEqual(own.calls.map(call => call.args), [[true, 0], [false, 0]]);
});

test('a rejected start is not recorded as a running measurement or stopped on another page later', async () => {
  for (const code of [1, 2, -2]) {
    const h = setup({ responses: [code] });
    assert.equal(await h.session.measure(2, true), false);
    assert.deepEqual(h.state.activeMeasurements, []);
    await h.session.close();
    assert.equal(h.calls.length, 1);
  }
});

test('PPG channel data preserves numeric width and stores only the latest bounded sample preview', () => {
  const samples = Array.from({ length: 100 }, (_, i) => 16777216 + i);
  const result = api.parseApiV2Ppg(JSON.stringify({ data: { sampleType: 1, green: samples, red: [-2147483648, 0], ir: [42] } }));
  assert.equal(result.sampleType, 1);
  assert.equal(result.channels[0].count, 100);
  assert.equal(result.channels[0].samples.length, 64);
  assert.equal(result.channels[0].samples[0], samples[36]);
  assert.deepEqual(plain(result.channels[2].samples), [-2147483648, 0]);
  assert.equal(result.raw.length <= 1200, true);
  assert.deepEqual(plain(api.parseApiV2Ppg({ dataType: 1540, data: [1, 255, 4] }).channels), []);
});

test('events, rather than command responses, update heart rate, oxygen and throttled PPG snapshots', async () => {
  const h = setup();
  await h.session.measure(0, true);
  assert.equal(h.state.heartRate, null);
  h.receivers.heartRate('{"data":{"heartValue":72}}');
  h.receivers.bloodOxygen({ bloodOxygenValue: '98' });
  assert.equal(h.state.heartRate, 72);
  assert.equal(h.state.bloodOxygen, 98);
  const before = h.changes.length;
  for (let i = 0; i < 50; i++) h.receivers.ppg({ green: [i], red: [i + 1], ir: [i + 2] });
  assert.equal(h.timers.size, 1);
  assert.equal(h.changes.length, before);
  h.publish();
  assert.equal(h.state.ppgPackets, 50);
  assert.equal(h.state.ppg.channels[0].samples[0], 49);
  assert.equal(h.state.heartRate, 72, 'PPG samples must not be interpreted as heart rate');
  h.receivers.ppg({ green: [51] });
  await h.session.close();
  assert.equal(h.timers.size, 0);
});

test('event teardown removes only this receiver and never clears native listeners owned by other pages', () => {
  let additions = 0, other = 0, first = 0, second = 0;
  const nativeListeners = [() => other++];
  const events = {
    addEventListener(name, callback) { assert.equal(name, 'deviceRealHeartRate'); additions++; nativeListeners.push(callback); },
    removeEventListener() { assert.fail('must not remove all listeners for a native event'); }
  };
  const removeFirst = api.subscribeApiV2Event(events, 'deviceRealHeartRate', () => first++);
  const removeSecond = api.subscribeApiV2Event(events, 'deviceRealHeartRate', () => second++);
  nativeListeners.forEach(fn => fn({ heartValue: 72 }));
  removeFirst(); nativeListeners.forEach(fn => fn({ heartValue: 73 }));
  removeSecond(); nativeListeners.forEach(fn => fn({ heartValue: 74 }));
  const removeThird = api.subscribeApiV2Event(events, 'deviceRealHeartRate', () => {}); removeThird();
  assert.deepEqual([additions, other, first, second], [1, 3, 1, 2]);
});

test('the bridge prefers the documented plugin method and accepts each command callback once', async () => {
  let callback, imports = 0;
  const bridge = api.createApiV2Bridge({ platform: 'android',
    plugin: { appControlWave(params, done) { assert.deepEqual(plain(params), [1, 4]); callback = done; } },
    android: { importClass() { imports++; } }
  });
  const result = bridge.invoke('appControlWave', [1, 4]);
  callback({ code: '0', data: { accepted: true } }); callback({ code: 1 });
  assert.equal((await result).code, 0);
  assert.equal(imports, 0);
});

test('blood pressure prefers the dedicated native method and does not retry via another API on rejection', async () => {
  const calls = [];
  const bridge = api.createApiV2Bridge({ platform: 'android', plugin: {
    appStartBloodMeasurement(args, callback) { calls.push(plain(args)); callback({ code: 2 }); },
    appControlMeasureHealthData() { assert.fail('must not send a second measurement command after rejection'); }
  } });
  assert.equal((await bridge.invoke('appStartBloodMeasurement', [1])).code, 2);
  assert.equal((await bridge.invoke('appStartBloodMeasurement', [0])).code, 2);
  assert.deepEqual(calls, [[1], [0]]);
});

test('the existing plugin blood pressure compatibility route receives boolean start/stop and measurement type 1', async () => {
  const calls = [];
  const bridge = api.createApiV2Bridge({ platform: 'android', plugin: {
    appControlMeasureHealthData(args, callback) { calls.push(plain(args)); callback({ code: 0 }); }
  } });
  assert.equal((await bridge.invoke('appStartBloodMeasurement', [1])).code, 0);
  assert.equal((await bridge.invoke('appStartBloodMeasurement', [0])).code, 0);
  assert.deepEqual(calls, [[true, 1], [false, 1]]);
  const missing = api.createApiV2Bridge({ platform: 'android', plugin: {} });
  assert.equal((await missing.invoke('appStartBloodMeasurement', [1])).code, -2);
});

test('iOS event warmup happens once per plugin and does not remove any shared event listeners', () => {
  let warmed = 0, registered = 0;
  const plugin = { addEventListener(callback) { assert.equal(typeof callback, 'function'); warmed++; } };
  const globalEvent = { addEventListener() { registered++; } };
  const first = api.createApiV2Bridge({ platform: 'ios', plugin, globalEvent });
  const offHeart = first.subscribe('heartRate', () => {});
  const offOxygen = first.subscribe('bloodOxygen', () => {});
  const second = api.createApiV2Bridge({ platform: 'ios', plugin, globalEvent });
  const offSecond = second.subscribe('heartRate', () => {});
  offHeart(); offOxygen(); offSecond();
  assert.equal(warmed, 1);
  assert.equal(registered, 2);
});

test('the old Android plugin uses the verified SDK appControlWave signature without replacing callbacks', async () => {
  const calls = [];
  const bridge = api.createApiV2Bridge({ platform: 'android', plugin: {}, toObject: value => ({ converted: value }),
    android: {
      importClass(name) { assert.equal(name, 'com.yucheng.ycbtsdk.YCBTClient'); return {
        appControlWave(enable, channel, callback) { calls.push([enable, channel]); callback.onDataResponse(0, 1, 'map'); }
      }; },
      implements(name, implementation) { assert.equal(name, 'com.yucheng.ycbtsdk.response.BleDataResponse'); return implementation; }
    }
  });
  const result = await bridge.invoke('appControlWave', [1, 8]);
  assert.deepEqual(calls, [[1, 8]]);
  assert.deepEqual(plain(result.data), { converted: 'map' });
});

test('unsupported/missing methods, thrown calls and timeout are failures; late callbacks are ignored', async () => {
  const ios = api.createApiV2Bridge({ platform: 'ios', plugin: { appControlWave() { assert.fail(); } } });
  assert.equal((await ios.invoke('appControlWave', [1, 4])).code, 2);
  assert.equal((await ios.invoke('appControlMeasureHealthData', [true, 0])).code, -2);
  let timeout, callback;
  const bridge = api.createApiV2Bridge({ platform: 'android',
    plugin: { appControlMeasureHealthData(params, done) { callback = done; } },
    setTimer: fn => { timeout = fn; return 1; }, clearTimer() {}
  });
  const pending = bridge.invoke('appControlMeasureHealthData', [true, 0]);
  timeout(); callback({ code: 0 });
  assert.equal((await pending).code, -1);
  const throws = api.createApiV2Bridge({ platform: 'android', plugin: {
    appControlMeasureHealthData() { throw new Error('native failure'); }
  } });
  assert.equal((await throws.invoke('appControlMeasureHealthData', [true, 0])).code, -1);
});

function loadVue(relativePath, globals) {
  const source = fs.readFileSync(path.join(root, relativePath), 'utf8');
  const script = source.split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace('export default', 'module.exports =');
  const context = vm.createContext({ module: { exports: {} }, console, ...globals });
  vm.runInContext(script, context);
  return { component: context.module.exports, context };
}

test('existing Android callbacks still handle heart/oxygen normally while forwarding new panel data', () => {
  const received = [], queries = [];
  const { component } = loadVue('pages/tabBar/newatch/newwatchindex.vue', { ApiV2HealthPanel: {}, uni: { showToast() {} } });
  const page = { $refs: { apiV2Health: { acceptNativeRealData: (type, data) => received.push([type, data]) } },
    javaMapToObject: data => data, appendLog() {}, summarizeRealData: () => '',
    scheduleHealthQuery: types => queries.push(plain(types)) };
  component.methods.onAndroidRealData.call(page, 1537, { heartValue: 73 });
  component.methods.onAndroidRealData.call(page, 1538, { bloodOxygen: 98 });
  component.methods.onAndroidRealData.call(page, 1551, { green: [1000000] });
  assert.deepEqual(queries, [[2], [4]]);
  assert.deepEqual(received.map(([type]) => type), [1537, 1538, 1551]);
});

test('panel errors cannot block the existing heart/oxygen handling', () => {
  const queries = [];
  const { component } = loadVue('pages/tabBar/newatch/newwatchindex.vue', {
    ApiV2HealthPanel: {}, uni: { showToast() {} }, console: { log() {}, warn() {} }
  });
  const page = { $refs: { apiV2Health: { acceptNativeRealData() { throw new Error('bad panel'); } } },
    javaMapToObject: data => data, appendLog() {}, summarizeRealData: () => '',
    scheduleHealthQuery: types => queries.push(plain(types)) };
  component.methods.onAndroidRealData.call(page, 1537, { heartValue: 73 });
  component.methods.onAndroidRealData.call(page, 1538, { bloodOxygen: 98 });
  assert.deepEqual(queries, [[2], [4]]);
});

test('native inflatable blood pressure parsing is reused without altering existing history refresh or result toast', () => {
  for (const panelThrows of [false, true]) {
    const forwarded = [], queries = [], toasts = [];
    const { component } = loadVue('pages/tabBar/newatch/newwatchindex.vue', {
      ApiV2HealthPanel: {}, uni: { showToast: options => toasts.push(options.title) }, console: { log() {}, warn() {} }
    });
    const page = { $refs: { apiV2Health: { acceptNativeBloodPressure(payload) {
      if (panelThrows) throw new Error('bad panel');
      forwarded.push(plain(payload));
    } } }, decodeDatasBytes: value => value, parseInflatedBloodResult: component.methods.parseInflatedBloodResult,
      appendLog() {}, scheduleHealthQuery: types => queries.push(plain(types)) };
    component.methods.onInflatedBloodMeasureResult.call(page, { datas: [0, 128, 78, 72] }, null);
    if (!panelThrows) assert.deepEqual(forwarded[0], {
      status: 0, systolicBloodPressure: 128, diastolicBloodPressure: 78, heartRate: 72, raw: [0, 128, 78, 72]
    });
    assert.deepEqual(queries, [[3, 2]]);
    assert.deepEqual(toasts, ['128/78']);
  }
});

test('the existing delayed ReadWriteOK polling also enables the new panel when the device becomes ready', () => {
  let nativeState = 9;
  const { component } = loadVue('pages/tabBar/newatch/newwatchindex.vue', {
    ApiV2HealthPanel: {}, console: { log() {}, warn() {} }
  });
  const page = { getNativeConnectState: () => nativeState, appendLog() {}, registerAndroidRealDataCallback() {},
    enableHeartRealUpload() {}, enableBloodOxygenRealUpload() {}, clearRwOkRetryTimer() {} };
  component.methods.retryHeartOxygenRealUpload.call(page, 'timeout-retry-at-9');
  assert.equal(page.apiV2Ready, false);
  nativeState = 10;
  component.methods.retryHeartOxygenRealUpload.call(page, 'poll-to-10');
  assert.equal(page.apiV2Ready, true);
});

test('panel forwards only documented result streams and disposes its own session on hide/unmount', async () => {
  const calls = [], sessions = [];
  const { component } = loadVue('pages/tabBar/newatch/components/ApiV2HealthPanel.vue', {
    ...api, uni: { getSystemInfoSync: () => ({ platform: 'android' }), requireNativePlugin: () => ({}) },
    createApiV2Bridge: () => ({}),
    createApiV2HealthSession(options) {
      const session = { receive: (kind, data) => calls.push([kind, data]), close: async () => calls.push(['close']),
        measure() {}, ppg() {} };
      sessions.push(session); options.onChange({ message: 'ready' }); return session;
    }
  });
  const page = { deviceId: 'watch-a', ready: true, active: true, toPlainObject: value => value };
  Object.assign(page, component.data.call(page));
  for (const [key, fn] of Object.entries(component.methods)) page[key] = fn.bind(page);
  Object.defineProperty(page, 'available', { get: () => component.computed.available.call(page) });
  component.mounted.call(page); await flush();
  assert.equal(page.available, true);
  page.acceptNativeRealData(1551, { green: [10] });
  page.acceptNativeRealData(1537, { heartValue: 70 });
  page.acceptNativeRealData(1538, { bloodOxygen: 98 });
  page.acceptNativeRealData(1539, { bloodSBP: 128, bloodDBP: 78 });
  page.acceptNativeBloodPressure({ systolicBloodPressure: 130, diastolicBloodPressure: 80 });
  page.acceptNativeRealData(1541, { data: [1, 2] });
  page.acceptNativeRealData(1546, { tempInteger: 36, tempFloat: 5 });
  page.acceptNativeRealData(1552, { hrvInteger: 45, pressureInteger: 30 });
  assert.deepEqual(calls.map(call => call[0]), ['ppg', 'heartRate', 'bloodOxygen', 'bloodPressure', 'inflatableBloodPressure', 'ecg', 'combined', 'bodyIndex']);
  page.active = false; component.watch.active.call(page); await flush();
  assert.equal(page.available, false);
  page.acceptNativeRealData(1551, { green: [20] });
  assert.equal(calls.length, 9);
  component.beforeDestroy.call(page);
  assert.equal(calls.length, 9, 'close is not called twice for the same session');
});

test('documented named event envelopes decode without interpreting failure responses as readings', async () => {
  const h = setup();
  h.receivers.heartRate({ deviceRealHeartRate: { heartValue: 72 } });
  h.receivers.bloodOxygen({ data: { deviceRealBloodOxygen: 98 } });
  h.receivers.bloodPressure({ data: { deviceRealBloodPressure: { systolicBloodPressure: 128, diastolicBloodPressure: 78 } } });
  assert.equal(h.state.heartRate, 72);
  assert.equal(h.state.bloodOxygen, 98);
  assert.deepEqual(h.state.bloodPressure, { systolic: 128, diastolic: 78 });
  h.receivers.heartRate({ code: 1, data: { heartValue: 200 } });
  assert.equal(h.state.heartRate, 72);
  h.receivers.temperature({ deviceRealTemperature: { temperature: 36.5 } });
  h.receivers.bloodGlucose({ data: { deviceRealBloodGlucose: { bloodGlucose: 5.6 } } });
  h.session.receive('bodyIndex', { hrvInteger: 45, hrvFloat: 12 });
  assert.deepEqual(JSON.parse(h.state.temperature), { temperature: 36.5 });
  assert.deepEqual(JSON.parse(h.state.bloodGlucose), { bloodGlucose: 5.6 });
  assert.deepEqual(JSON.parse(h.state.bodyIndex), { hrvInteger: 45, hrvFloat: 12 });
  await h.session.close();
});

test('ECG preserves original and filtered sample formats, bounds previews and throttles high frequency updates', async () => {
  const samples = Array.from({length: 100}, (_, index) => index - 50);
  for (const payload of [samples, { data: samples }, { originalData: samples },
    { originalData: [999], data: samples }, { data: { deviceRealECGData: [999], deviceRealECGFilteredData: samples } }]) {
    const result = api.parseApiV2Ecg(payload);
    assert.equal(result.count, 100);
    assert.deepEqual(plain(result.samples), samples.slice(-64));
  }
  const h = setup();
  for (let index = 0; index < 30; index++) h.receivers.ecg({ data: samples });
  assert.equal(h.timers.size, 1);
  h.publish();
  assert.equal(h.state.ecgPackets, 30);
  assert.equal(h.state.ecg.count, 100);
  assert.equal(h.state.heartRate, null);
  await h.session.measure('ecg', true);
  assert.equal(h.state.ecgPackets, 0);
  assert.equal(h.state.ecg, null);
  await h.session.close();
});

test('ECG result queries preserve native responses and report failures without inventing results', async () => {
  const h = setup({ delayed: true });
  const reading = h.session.queryEcgResult(); await flush();
  assert.equal(h.calls[0].method, 'getECGResult');
  assert.equal(h.calls[0].args, 0);
  h.calls[0].finish({ code: 0, data: { heartRate: 72, hrv: 35 } });
  assert.equal(await reading, true);
  assert.deepEqual(JSON.parse(h.state.ecgResult), { heartRate: 72, hrv: 35 });
  const failed = h.session.queryEcgResult(); await flush();
  h.calls[1].finish({ code: 2 });
  assert.equal(await failed, false);
  assert.match(h.state.message, /不支持/);
  await h.session.close();
});

test('Android ECG uses separate SDK acknowledgement and repeated data callbacks, without replacing shared real-time callbacks', async () => {
  let ack, stream, stopAck;
  const events = [], received = [];
  const bridge = api.createApiV2Bridge({ platform: 'android', plugin: {
    startECGMeasurement() { assert.fail('legacy one-shot callback must not carry continuous ECG'); }
  }, globalEvent: { addEventListener: (name, receive) => events.push([name, receive]) },
  android: {
    importClass(name) { assert.equal(name, 'com.yucheng.ycbtsdk.YCBTClient'); return {
      appEcgTestStart(a, s) { ack = a; stream = s; }, appEcgTestEnd(a) { stopAck = a; },
      appRegisterRealDataCallBack() { assert.fail('must not override the shared callback'); }
    }; },
    implements(name, callback) { return callback; }
  }, toObject: value => value });
  const off = bridge.subscribe('ecg', data => received.push(plain(data)));
  const opening = bridge.invoke('startECGMeasurement', []);
  stream.onRealDataResponse(1541, { originalData: [1], data: [2] });
  ack.onDataResponse(0, 1, null);
  assert.equal((await opening).code, 0);
  stream.onRealDataResponse(1541, { data: [3] });
  assert.equal(received.length, 2, 'samples continue after the command promise resolves');
  const stopping = bridge.invoke('stopECGMeasurement', []);
  stopAck.onDataResponse(253, 0, null);
  assert.equal((await stopping).code, 2, 'unsupported stop must not be reported as success');
  off(); stream.onRealDataResponse(1541, { data: [4] });
  assert.equal(received.length, 2);
});

function setupWatch({ platform = 'android', initCode = 0, denied = false, delayConnect = false, delayScan = false } = {}) {
  const state = { calls: [], logs: [], consoleLogs: [], toasts: [], permissions: [], nativeState: 9,
    scanResponse: { code: '0', data: [{ name: 'Watch', macAddress: 'AA:BB:CC:DD:EE:FF', rssiValue: -50 }] },
    disconnectResponse: { code: 0 }, storage: {}, monitorResponse: { code: 0 } };
  const events = new Map(), timers = new Map(); let timerId = 0, now = 0;
  const plugin = {
    addEventListener() { state.calls.push(['warmup']); },
    initPlugin(callback) { state.calls.push(['init']); callback({ code: initCode }); },
    scanDevice(seconds, callback) { state.calls.push(['scan', seconds]); state.scanCallback = callback; if (!delayScan) callback(state.scanResponse); },
    connectDevice(address, callback) { state.calls.push(['connect', address]); state.connectCallback = callback; if (!delayConnect) callback({ code: '0' }); },
    disconnectDevice(...args) { state.calls.push(['disconnect']); state.disconnectArgs = args.slice(0, -1); args.at(-1)(state.disconnectResponse); },
    disConnectDevice(ids, callback) { state.calls.push(['disconnect-ios', plain(ids)]); callback(state.disconnectResponse); },
    setDeviceSyncPhoneTime(callback) { state.calls.push(['time']); callback({ code: 0 }); },
    setDeviceLanguage(language, callback) { state.calls.push(['language', language]); callback({ code: 0 }); },
    setDeviceHealthMonitoringMode(args, callback) { state.calls.push(['monitor', plain(args)]); state.monitorCallback = callback;
      if (state.monitorResponse) callback(state.monitorResponse); },
    queryDeviceHealthData(type, callback) { state.calls.push(['history', type]); state.historyCallback = callback; }
  };
  const client = { connectState: () => state.nativeState,
    settingHeartMonitor(mode, interval, callback) { state.calls.push(['native-monitor', mode, interval]); callback.onDataResponse(0, 0, null); },
    settingBloodOxygenModeMonitor() {}, appRealAllDataFromDevice() {},
    registerBleStateChange(callback) { state.bleCallback = callback; },
    appRegisterRealDataCallBack(callback) { state.realCallback = callback; } };
  const globalEvent = {
    addEventListener(name, callback) { if (!events.has(name)) events.set(name, []); events.get(name).push(callback); },
    removeEventListener() { assert.fail('must not clear listeners owned by other pages'); }
  };
  const loaded = loadVue('pages/tabBar/newatch/newwatchindex.vue', { ...api, ApiV2HealthPanel: {},
    requireYcBle: () => plugin, console: { log: (...args) => state.consoleLogs.push(args), warn() {}, error() {} },
    setTimeout: (callback, ms) => { timers.set(++timerId, { callback, ms, due: now + ms }); return timerId; },
    clearTimeout: id => timers.delete(id),
    uni: { getSystemInfoSync: () => ({ platform }), requireNativePlugin: () => globalEvent,
      getStorageSync: key => state.storage[key], setStorageSync: (key, value) => { state.storage[key] = value; },
      showLoading() {}, hideLoading() {}, showToast: options => state.toasts.push(options.title) },
    plus: { android: {
      importClass: name => name === 'android.os.Build$VERSION' ? { SDK_INT: 33 } : client,
      implements: (name, callback) => callback,
      requestPermissions(permissions, callback) { state.permissions.push(plain(permissions)); callback({ deniedPresent: denied ? ['permission'] : [] }); }
    } }
  });
  const createPage = () => {
    const page = { $refs: {} };
    Object.assign(page, loaded.component.data.call(page));
    for (const [name, method] of Object.entries(loaded.component.methods)) page[name] = method.bind(page);
    Object.assign(page, { stopUniBleBroadcast: async () => {}, stopUniBleNotify() {}, startUniBleNotify() {},
      setupAndroidDevicePush() {}, tryCreateBondAfterConnect() {}, appendLog: text => state.logs.push(text),
      scheduleHealthQuery() {}, detectHistoryChange: () => state.calls.push(['history-result']) });
    loaded.component.onShow.call(page);
    return page;
  };
  const emit = (name, payload) => (events.get(name) || []).forEach(callback => callback(payload));
  const advance = async ms => {
    const target = now + ms;
    while (true) {
      const entry = [...timers].filter(([, timer]) => timer.due <= target).sort((a, b) => a[1].due - b[1].due)[0];
      if (!entry) break;
      now = entry[1].due;
      timers.delete(entry[0]); entry[1].callback();
      await flush();
    }
    now = target;
  };
  const page = createPage();
  return { ...loaded, page, state, plugin, globalEvent, events, timers, createPage, emit, advance,
    unload: target => loaded.component.onUnload.call(target || page) };
}

test('watch initialization and global BLE listeners are reused; unloading and reopening target only the current page', async () => {
  const h = setupWatch(); await h.page.initMethods();
  h.component.onShow.call(h.page); await h.page.initMethods();
  assert.equal(h.state.calls.filter(call => call[0] === 'init').length, 1);
  assert.equal(h.events.size, 2);
  assert.ok([...h.events.values()].every(list => list.length === 1));
  let old = 0, fresh = 0;
  h.page.onPluginBleConnected = () => old++;
  h.emit('bluetoothStateChange', '{"data":{"bluetoothStateChange":2}}');
  assert.equal(old, 1);
  h.page.registerAndroidRealDataCallback();
  h.unload();
  const page2 = h.createPage(); await page2.initMethods();
  page2.onPluginBleConnected = () => fresh++;
  page2.onAndroidRealData = () => fresh++;
  h.emit('bluetoothStateChange', { bluetoothStateChange: 2 });
  h.state.realCallback.onRealDataResponse(1537, { heartValue: 70 });
  assert.deepEqual([old, fresh], [1, 2]);
  assert.ok([...h.events.values()].every(list => list.length === 1));
  h.unload(page2);
  h.emit('bluetoothStateChange', 2);
  assert.equal(fresh, 2);
});

test('failed initialization or denied permissions cannot start scanning; scan results require success and an array', async () => {
  for (const options of [{ initCode: 1 }, { denied: true }]) {
    const h = setupWatch(options); await h.page.startScan();
    assert.equal(h.state.calls.filter(call => call[0] === 'scan').length, 0);
    assert.equal(h.page.scanning, false);
    h.unload();
  }
  const h = setupWatch(); await h.page.startScan();
  assert.equal(h.page.deviceList.length, 1);
  assert.ok(h.state.permissions[0].includes('android.permission.BLUETOOTH_SCAN'));
  h.state.scanResponse = { code: 1, data: [{ name: 'Wrong' }] };
  await h.page.startScan();
  assert.equal(h.page.deviceList[0].name, 'Watch');
  h.state.scanResponse = { code: 0, data: {} };
  await h.page.startScan();
  assert.equal(h.page.deviceList.length, 1);
  assert.match(h.state.logs.at(-1), /格式无效/);
  h.unload();
});

test('duplicate scan taps share one native request and late results after leaving are discarded', async () => {
  const h = setupWatch({ delayScan: true });
  const scanning = h.page.startScan(); await flush();
  await h.page.startScan();
  await h.page.toConnect('watch-a');
  assert.equal(h.state.calls.filter(call => call[0] === 'scan').length, 1);
  assert.equal(h.state.calls.filter(call => call[0] === 'connect').length, 0);
  h.unload(); h.state.scanCallback(h.state.scanResponse); await scanning;
  assert.equal(h.page.deviceList.length, 0);
});

test('Android scan accepts the native list delivered at scan argument times 2000 ms, after the ordinary timeout', async () => {
  const h = setupWatch({ delayScan: true });
  const scanning = h.page.startScan(); await flush();
  const scanArg = h.state.calls.find(call => call[0] === 'scan')[1];
  assert.equal(scanArg, 6, 'keep the existing native scan argument');
  h.context.setTimeout(() => h.state.scanCallback(h.state.scanResponse), scanArg * 2000);
  await h.advance(10000);
  assert.equal(h.page.scanning, true, 'the normal twelve-second callback must not time out at ten seconds');
  assert.ok(!h.state.logs.some(log => /超时/.test(log)));
  await h.advance(2000); await scanning;
  assert.equal(h.page.scanning, false);
  assert.equal(h.page.deviceList[0].macAddress, 'AA:BB:CC:DD:EE:FF');
  await h.advance(10000);
  assert.ok(!h.state.logs.some(log => /超时/.test(log)), 'successful callback clears the watchdog');
  h.unload();
});

test('an unresponsive Android scan still times out after its native callback window and ignores late data', async () => {
  const h = setupWatch({ delayScan: true });
  const scanning = h.page.startScan(); await flush();
  await h.advance(16999); assert.equal(h.page.scanning, true);
  await h.advance(1); await scanning;
  assert.equal(h.page.scanning, false);
  assert.match(h.state.logs.at(-1), /蓝牙指令响应超时：scanDevice/);
  h.state.scanCallback(h.state.scanResponse); await flush();
  assert.equal(h.page.deviceList.length, 0);
  h.unload();
});

test('iOS scanning and other plugin commands retain their ten-second timeout', async () => {
  const ios = setupWatch({ platform: 'ios', delayScan: true });
  const scanning = ios.page.startScan(); await flush();
  await ios.advance(9999); assert.equal(ios.page.scanning, true);
  await ios.advance(1); await scanning;
  assert.equal(ios.page.scanning, false);
  assert.match(ios.state.logs.at(-1), /超时：scanDevice/);
  ios.unload();
  const android = setupWatch({ delayConnect: true });
  const connecting = android.page.toConnect('watch-a'); await flush();
  await android.advance(9999); assert.equal(android.page.connecting, true);
  await android.advance(1); await connecting;
  assert.equal(android.page.connecting, false);
  assert.match(android.state.logs.at(-1), /超时：connectDevice/);
  android.unload();
});

test('Android connection acknowledgement does not synchronize settings until ReadWriteOK, and readiness only syncs once', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  assert.equal(h.page.apiV2Ready, false);
  assert.equal(h.state.calls.filter(call => call[0] === 'time').length, 0);
  h.state.nativeState = 10;
  h.page.onAndroidBleReady(10);
  h.page.onPluginBleConnected();
  assert.equal(h.page.apiV2Ready, true);
  assert.equal(h.page.connecting, false);
  assert.equal(h.state.calls.filter(call => call[0] === 'time').length, 1);
  assert.equal(h.state.calls.filter(call => call[0] === 'language').length, 1);
  h.unload();
});

test('an early ready event before the connect acknowledgement is retained, and late acknowledgements after unload do nothing', async () => {
  const h = setupWatch({ delayConnect: true });
  const connecting = h.page.toConnect('watch-a'); await flush();
  await h.page.toConnect('watch-b');
  assert.equal(h.state.calls.filter(call => call[0] === 'connect').length, 1);
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  h.state.connectCallback({ code: 0 }); await connecting;
  assert.equal(h.page.apiV2Ready, true);
  assert.equal(h.state.calls.filter(call => call[0] === 'time').length, 1);
  h.unload();
  const late = setupWatch({ delayConnect: true });
  const pending = late.page.toConnect('watch-c'); await flush(); late.unload();
  late.state.connectCallback({ code: 0 }); await pending;
  assert.equal(late.state.calls.filter(call => call[0] === 'time').length, 0);
});

test('disconnect failures preserve the connection; iOS uses an identifier array and accepts identifier-only scan devices', async () => {
  const h = setupWatch({ platform: 'ios' }); await h.page.initMethods();
  h.page.fillDeviceList([{ identifier: 'watch-ios', name: 'Watch' }]);
  assert.equal(h.page.deviceList.length, 1);
  await h.page.toConnect('watch-ios'); h.emit('bluetoothStateChange', 2);
  assert.equal(h.page.apiV2Ready, true);
  h.state.disconnectResponse = { code: 1 };
  await h.page.disconnectDevice();
  assert.equal(h.page.apiV2Ready, true);
  assert.equal(h.page.showListView, false);
  assert.equal(h.state.toasts.length, 0);
  assert.deepEqual(h.state.calls.find(call => call[0] === 'disconnect-ios'), ['disconnect-ios', ['watch-ios']]);
  h.state.disconnectResponse = { code: 0 }; await h.page.disconnectDevice();
  assert.equal(h.page.apiV2Ready, false);
  assert.equal(h.page.showListView, true);
  assert.equal(h.state.toasts[0], '断连成功');
  h.unload();
});

test('history responses from a failed query or an invalidated connection cannot update the current device', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.page.queryHealthByTypes([2]); h.state.historyCallback({ code: 1, data: [{ heartRate: 99 }] });
  assert.equal(h.state.calls.filter(call => call[0] === 'history-result').length, 0);
  h.page.queryHealthByTypes([2]); const stale = h.state.historyCallback;
  h.page.invalidateWatchConnection(); stale({ code: 0, data: [{ heartRate: 99 }] });
  assert.equal(h.state.calls.filter(call => call[0] === 'history-result').length, 0);
  h.unload();
});

test('BP timer validates minutes and persists only successful settings; auto upload retries keep that interval', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  for (const value of ['', '0', '61', '1.5', 'abc']) {
    h.page.bpMonitorInterval = value;
    assert.equal(await h.page.setBloodPressureInterval(), false);
  }
  assert.equal(h.state.calls.filter(call => call[0] === 'monitor').length, 0);
  h.page.bpMonitorInterval = '20';
  assert.equal(await h.page.setBloodPressureInterval(), true);
  assert.deepEqual(h.state.calls.find(call => call[0] === 'monitor'), ['monitor', [1, 20]]);
  assert.equal(h.state.storage['ycHealthMonitorInterval:watch-a'], 20);
  h.state.monitorResponse = { code: 2 };
  h.page.bpMonitorInterval = '30';
  assert.equal(await h.page.setBloodPressureInterval(), false);
  assert.equal(h.page.readHealthMonitorInterval(), 20);
  h.page.enableDeviceHealthMonitor();
  h.page.enableHeartRealUpload();
  assert.deepEqual(h.state.calls.filter(call => call[0] === 'monitor').at(-1), ['monitor', [1, 20]]);
  assert.deepEqual(h.state.calls.filter(call => call[0] === 'native-monitor').at(-1), ['native-monitor', 1, 20]);
  assert.equal(h.page.readHealthMonitorInterval('watch-b'), null);
  h.page._healthMonitorIntervals = null;
  assert.equal(h.page.readHealthMonitorInterval('watch-a'), 20, 'saved interval is restored without an in-memory cache');
  h.unload();
});

test('BP interval in-flight requests block duplicates and auto resets; timeout or switched-device responses never save', async () => {
  for (const mode of ['timeout', 'switch']) {
    const h = setupWatch(); await h.page.toConnect('watch-a');
    h.state.nativeState = 10; h.page.onAndroidBleReady(10);
    h.state.monitorResponse = null;
    h.page.bpMonitorInterval = '25';
    const result = h.page.setBloodPressureInterval(); await flush();
    assert.equal(await h.page.setBloodPressureInterval(), false);
    h.page.enableDeviceHealthMonitor(); h.page.enableHeartRealUpload();
    assert.equal(h.state.calls.filter(call => call[0] === 'monitor').length, 1);
    assert.equal(h.state.calls.filter(call => call[0] === 'native-monitor').length, 0);
    if (mode === 'timeout') await h.advance(10000);
    else { h.page._connectGeneration++; h.state.monitorCallback({ code: 0 }); }
    assert.equal(await result, false);
    assert.equal(h.state.storage['ycHealthMonitorInterval:watch-a'], undefined);
    assert.equal(h.page.bpMonitorBusy, false);
    h.unload();
  }
});

test('Android monitor callbacks use the actual status in data instead of the fixed successful envelope code', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  h.page.bpMonitorInterval = '15';
  for (const data of [1, 2, '1', '2']) {
    h.state.monitorResponse = { code: 0, data };
    assert.equal(await h.page.setBloodPressureInterval(), false);
    assert.equal(h.page.readHealthMonitorInterval(), null);
  }
  h.state.monitorResponse = { code: 0, data: 0 };
  assert.equal(await h.page.setBloodPressureInterval(), true);
  assert.equal(h.page.readHealthMonitorInterval(), 15);
  h.unload();
});

test('V2 Android disconnect passes the current identifier while older custom bases keep their no-argument signature', async () => {
  for (const v2 of [false, true]) {
    const h = setupWatch();
    if (v2) h.plugin.appConfigureSampleRate = () => {};
    await h.page.toConnect('watch-a');
    h.state.nativeState = 10; h.page.onAndroidBleReady(10);
    await h.page.disconnectDevice();
    assert.deepEqual(plain(h.state.disconnectArgs), v2 ? ['watch-a'] : []);
    h.unload();
  }
});

test('health history logs every callback, including repeated or failed responses, before existing result filtering', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  const start = apiLogs.length;
  h.page.queryHealthByTypes([2]);
  const payload = { code: 0, data: [{ heartRate: 77, time: 1 }] };
  h.state.historyCallback(payload); h.state.historyCallback(payload);
  h.state.historyCallback({ code: 2, data: { reason: 'unsupported' } });
  const entries = apiLogs.slice(start).filter(args => args[0].includes('接收原始数据') && args[0].includes('健康历史数据'));
  assert.equal(entries.length, 3);
  assert.equal(entries[0][1], payload);
  assert.equal(entries[2][1].code, 2);
  assert.equal(h.state.calls.filter(call => call[0] === 'history-result').length, 2);
  h.unload();
});

test('iOS warms the native event channel before connecting and shares that warmup with measurement subscriptions', async () => {
  const h = setupWatch({ platform: 'ios' }); await h.page.initMethods();
  assert.equal(h.state.calls.filter(call => call[0] === 'warmup').length, 1);
  const globalEvent = { addEventListener() {} };
  const bridge = api.createApiV2Bridge({ plugin: h.plugin, platform: 'ios', globalEvent });
  const off = bridge.subscribe('heartRate', () => {});
  assert.equal(h.state.calls.filter(call => call[0] === 'warmup').length, 1);
  off(); h.unload();
});

test('missing settings methods do not interrupt readiness or falsely report synchronization success', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  delete h.plugin.setDeviceSyncPhoneTime;
  delete h.plugin.setDeviceLanguage;
  h.state.nativeState = 10;
  h.page.onAndroidBleReady(10); await flush();
  assert.equal(h.page.apiV2Ready, true);
  assert.equal(h.page.connecting, false);
  assert.ok(h.state.logs.some(log => /同步手机时间/.test(log) && /"code":-2/.test(log)));
  h.unload();
});

test('delayed pairing cannot pair a switched device or use a failed capability response', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  let callback, paired = 0;
  h.plugin.getDeviceFeature = cb => { callback = cb; };
  h.context.plus.android.importClass = name => name.includes('FunctionConstant') ? {} : {
    isSupportFunction: () => true, isBond: () => false, createBond: () => paired++
  };
  const pair = () => h.component.methods.tryCreateBondAfterConnect.call(h.page);
  pair(); callback({ code: 1 }); assert.equal(paired, 0);
  pair(); h.page.invalidateWatchConnection(); callback({ code: 0 }); assert.equal(paired, 0);
  pair(); callback({ code: 0 }); assert.equal(paired, 1);
  h.unload();
});

test('connection readiness timeout restores the device list for retry on both platforms', async () => {
  for (const platform of ['android', 'ios']) {
    const h = setupWatch({ platform }); h.state.nativeState = 3;
    await h.page.toConnect('watch-a');
    for (let count = 0; count < 65 && h.page.connecting; count++) {
      const entry = [...h.timers].find(([, timer]) => timer.ms === (platform === 'android' ? 500 : 30000));
      assert.ok(entry, 'readiness must have a bounded timeout');
      h.timers.delete(entry[0]); entry[1].callback();
    }
    assert.equal(h.page.connecting, false);
    assert.equal(h.page.apiV2Ready, false);
    assert.equal(h.page.showListView, true);
    h.unload();
  }
});

const healthEventNames = ['deviceRealStep', 'deviceRealSport', 'deviceInfo',
  'deviceHealthDataMeasureStateChange', 'deviceRealHeartRate', 'deviceRealBloodOxygen',
  'deviceRealBloodPressure', 'deviceRealTemperature', 'deviceRealBloodGlucose', 'bloodData',
  'deviceSportStateChange', 'deviceRealECG', 'deviceMultiChannelPPGData'];
const healthEventLogs = h => h.state.consoleLogs.filter(args => String(args[0]).includes('[API V2 健康广播]') &&
  String(args[0]).includes(' data='));

test('API V2 health broadcasts subscribe after readiness and log every documented raw event without sending commands', async () => {
  for (const platform of ['android', 'ios']) {
    const h = setupWatch({ platform }); await h.page.toConnect('watch-a');
    assert.ok(healthEventNames.every(name => !h.events.has(name)), 'connection acknowledgement alone is not ready');
    if (platform === 'android') { h.state.nativeState = 10; h.page.onAndroidBleReady(10); }
    else h.emit('bluetoothStateChange', 2);
    assert.ok(healthEventNames.every(name => h.events.get(name).length === 1));
    const commands = plain(h.state.calls);
    h.page.startApiV2HealthEvents();
    healthEventNames.forEach(name => h.emit(name, { sample: 72, nested: { value: [1, 2] } }));
    assert.equal(healthEventLogs(h).length, healthEventNames.length);
    assert.ok(healthEventLogs(h).every(args => String(args[0]).endsWith('data={"sample":72,"nested":{"value":[1,2]}}')));
    h.emit('deviceRealStep', '{"steps":1234}');
    assert.match(healthEventLogs(h).at(-1)[0], /data=\{"steps":1234\}$/);
    assert.deepEqual(h.state.calls, commands, 'listening does not start measurements or change upload settings');
    assert.ok(healthEventNames.every(name => h.events.get(name).length === 1), 'repeated ready events do not duplicate listeners');
    h.unload();
  }
});

test('health event teardown leaves other receivers intact and resubscribes once when returning to the page', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  let otherReceived = 0;
  const off = api.subscribeApiV2Event(h.globalEvent, 'deviceRealHeartRate', () => otherReceived++);
  h.emit('deviceRealHeartRate', 71); assert.equal(healthEventLogs(h).length, 1);
  h.component.onHide.call(h.page);
  h.emit('deviceRealHeartRate', 72);
  assert.equal(healthEventLogs(h).length, 1);
  assert.equal(otherReceived, 2);
  h.component.onShow.call(h.page);
  h.emit('deviceRealHeartRate', 73);
  assert.equal(healthEventLogs(h).length, 2);
  assert.equal(h.events.get('deviceRealHeartRate').length, 1);
  h.unload(); h.emit('deviceRealHeartRate', 74);
  assert.equal(healthEventLogs(h).length, 2);
  assert.equal(otherReceived, 4);
  off();
});

test('disconnect and device switching isolate health broadcasts; failed disconnect restores monitoring', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  h.emit('deviceRealBloodPressure', { bloodSBP: 120, bloodDBP: 80 });
  const oldSession = h.page._healthEventSession;
  h.page.invalidateWatchConnection(); h.emit('deviceRealBloodPressure', {});
  assert.equal(healthEventLogs(h).length, 1);
  h.state.nativeState = 9; await h.page.toConnect('watch-b');
  h.emit('deviceRealBloodPressure', {}); assert.equal(healthEventLogs(h).length, 1);
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  assert.notEqual(h.page._healthEventSession, oldSession);
  h.emit('deviceRealBloodPressure', { bloodSBP: 125, bloodDBP: 82 });
  assert.match(healthEventLogs(h).at(-1)[0], /device=watch-b/);
  h.state.disconnectResponse = { code: 1 };
  await h.page.disconnectDevice(); h.emit('deviceRealBloodPressure', {});
  assert.equal(healthEventLogs(h).length, 3);
  h.state.disconnectResponse = { code: 0 };
  await h.page.disconnectDevice(); h.emit('deviceRealBloodPressure', {});
  assert.equal(healthEventLogs(h).length, 3);
  h.unload();
});

test('existing Android raw callbacks also feed health broadcast detection while preserving panel and history handling', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  const forwarded = [], queries = [];
  h.page.javaMapToObject = value => value;
  h.page.mapGetNumber = (value, key) => value[key];
  h.page.$refs.apiV2Health = { acceptNativeRealData: (type, value) => forwarded.push([type, value]),
    acceptNativeMeasurement: value => forwarded.push(['measurement', value]) };
  h.page.scheduleHealthQuery = types => queries.push(plain(types));
  h.page.onDeviceMeasureResult = () => {};
  h.page.onAndroidRealData(1537, { heartValue: 73 });
  h.page.onAndroidRealData(1538, { bloodOxygen: 98 });
  h.page.onAndroidRealData(1551, { sampleType: 5, green: '[]', red: '[]', ir: '[]' });
  h.page.onAndroidDeviceToApp(0, { dataType: 1038, datas: [0, 1] });
  assert.deepEqual(forwarded.map(item => item[0]), [1537, 1538, 1551, 'measurement']);
  assert.deepEqual(queries, [[2], [4]]);
  assert.equal(healthEventLogs(h).length, 4);
  assert.match(healthEventLogs(h)[0][0], /event=deviceRealHeartRate source=androidRealData/);
  assert.match(healthEventLogs(h)[3][0], /event=deviceHealthDataMeasureStateChange source=androidDeviceToApp/);
  const count = healthEventLogs(h).length;
  h.component.onHide.call(h.page);
  h.page.onAndroidRealData(1537, { heartValue: 74 });
  assert.equal(healthEventLogs(h).length, count);
  assert.equal(forwarded.length, 5, 'only the added monitor is stopped; existing handling remains intact');
  h.unload();
});

test('connected Android state 9 prints subscription and received data logs without enabling measurements', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 9;
  h.page.onAndroidBleReady(9);
  assert.equal(h.page.apiV2Ready, false, 'logging must not enable measurement commands before ReadWriteOK');
  assert.equal(h.state.calls.filter(call => call[0] === 'time' || call[0] === 'language').length, 0);
  const subscribed = () => h.state.consoleLogs.filter(args => String(args[0]).includes('[API V2 健康广播] 已订阅'));
  assert.equal(subscribed().length, healthEventNames.length);
  assert.ok(h.state.consoleLogs.some(args => String(args[0]).includes('等待设备上报数据')));
  h.emit('deviceRealBloodPressure', { bloodSBP: 120, bloodDBP: 80 });
  assert.match(healthEventLogs(h).at(-1)[0], /收到数据 血压 event=deviceRealBloodPressure/);
  h.page.onAndroidBleReady(9);
  assert.equal(subscribed().length, healthEventNames.length, 'repeat callbacks must not duplicate subscriptions');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  assert.equal(subscribed().length, healthEventNames.length);
  h.page.invalidateWatchConnection(); h.emit('deviceRealBloodPressure', { bloodSBP: 121, bloodDBP: 81 });
  assert.equal(healthEventLogs(h).length, 1, 'disconnection still stops data logging');
  assert.ok(h.state.consoleLogs.some(args => String(args[0]).includes('已停止监听，设备=watch-a')));
  h.state.nativeState = 3; h.page.startApiV2HealthEvents();
  assert.equal(subscribed().length, healthEventNames.length, 'disconnected devices cannot restart the monitor');
  h.unload();
});

test('broadcast payload logging preserves the complete callback, including empty or non-JSON payloads', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  const samples = Array.from({ length: 1000 }, (_, i) => i * 100000);
  const payloads = [{ green: samples, ir: [], red: [] }, { sampleType: 5, green: '[]' }, null, ''];
  const circular = {}; circular.self = circular;
  payloads.push(circular);
  payloads.forEach(payload => h.emit('deviceMultiChannelPPGData', payload));
  const rawLogs = h.state.consoleLogs.filter(args => String(args[0]).startsWith('[API V2 广播原始数据]'));
  assert.equal(rawLogs.length, payloads.length);
  payloads.forEach((payload, index) => assert.equal(rawLogs[index][1], payload, 'log the complete callback without filtering or slicing'));
  assert.equal(rawLogs[0][1].green.length, 1000);
  h.emit('deviceRealHeartRate', { heartValue: 72 });
  assert.match(healthEventLogs(h).at(-1)[0], /data=\{"heartValue":72\}$/);
  h.unload();
});

test('unmapped Android broadcast types are printed without changing existing processing', async () => {
  const h = setupWatch(); await h.page.toConnect('watch-a');
  h.state.nativeState = 10; h.page.onAndroidBleReady(10);
  h.page.javaMapToObject = value => value;
  h.page.mapGetNumber = (value, key) => value[key];
  const forwarded = [];
  h.page.$refs.apiV2Health = { acceptNativeRealData: (type, data) => forwarded.push([type, data]) };
  const combined = { dataType: 1546, tempInteger: 36, tempFloat: 5 };
  const unknown = { dataType: 9999, datas: [1, 2, 3] };
  h.page.onAndroidRealData(1546, combined);
  h.page.onAndroidDeviceToApp(0, unknown);
  const rawLogs = h.state.consoleLogs.filter(args => String(args[0]).startsWith('[API V2 广播原始数据]'));
  assert.equal(rawLogs.length, 2);
  assert.match(rawLogs[0][0], /event=nativeRealData:1546/);
  assert.equal(rawLogs[0][1], combined);
  assert.match(rawLogs[1][0], /event=nativeDeviceToApp:9999/);
  assert.equal(rawLogs[1][1], unknown);
  assert.deepEqual(forwarded, [[1546, combined]]);
  h.unload();
});
