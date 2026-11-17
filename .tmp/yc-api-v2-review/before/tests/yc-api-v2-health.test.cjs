const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const moduleFile = 'pages/tabBar/newatch/util/ycApiV2Health.js';
const context = vm.createContext({ module: { exports: {} }, setTimeout, clearTimeout, console });
vm.runInContext(fs.readFileSync(path.join(root, moduleFile), 'utf8').replace(/export /g, '') +
  '\nmodule.exports = { API_V2_MEASUREMENTS, normalizeApiV2Result, subscribeApiV2Event, createApiV2Bridge, parseApiV2Ppg, createApiV2HealthSession };', context);
const api = context.module.exports;
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ delayed = false, responses = [] } = {}) {
  let connected = true, current, timerId = 0;
  const calls = [], changes = [], receivers = {}, timers = new Map();
  const bridge = {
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

test('PPG sends 04 then 08 only after acknowledgement; double clicks cannot overlap the pair', async () => {
  const h = setup({ delayed: true });
  const started = h.session.ppg(true);
  assert.equal(await h.session.ppg(true), false);
  await flush();
  assert.deepEqual(h.calls.map(call => call.args), [[1, 4]]);
  assert.equal(h.state.ppgActive, false);
  h.calls[0].finish({ code: 0 }); await flush();
  assert.deepEqual(h.calls.map(call => call.args), [[1, 4], [1, 8]]);
  h.calls[1].finish({ code: 0 });
  assert.equal(await started, true);
  assert.equal(h.state.ppgActive, true);
  assert.equal(h.state.ppgPackets, 0, 'command acknowledgement is not PPG data');
  const stopped = h.session.ppg(false); await flush();
  assert.deepEqual(h.calls[2].args, [0, 4]);
  h.calls[2].finish({ code: 0 }); await flush();
  assert.deepEqual(h.calls[3].args, [0, 8]);
  h.calls[3].finish({ code: 0 });
  assert.equal(await stopped, true);
  assert.equal(h.state.ppgActive, false);
  await h.session.close();
  assert.equal(h.calls.length, 4);
});

test('a partially failed PPG start is reported as failure and both attempted channels are closed', async () => {
  for (const results of [[0, 2], [1, 0]]) {
    const h = setup({ responses: results });
    assert.equal(await h.session.ppg(true), false);
    assert.deepEqual(h.calls.map(call => call.args), [[1, 4], [1, 8], [0, 4], [0, 8]]);
    assert.equal(h.state.ppgActive, false);
    assert.equal(h.state.ppgPackets, 0);
    assert.ok(h.state.message.includes('失败') || h.state.message.includes('不支持'));
    await h.session.close();
  }
});

test('a failed stop still attempts the second channel and does not claim that PPG is off', async () => {
  const h = setup({ responses: [0, 0, 1, 0] });
  await h.session.ppg(true);
  assert.equal(await h.session.ppg(false), false);
  assert.equal(h.state.ppgActive, true);
  assert.deepEqual(h.calls.slice(2).map(call => call.args), [[0, 4], [0, 8]]);
  await h.session.close();
  assert.deepEqual(h.calls.slice(4).map(call => call.args), [[0, 4], [0, 8]]);
});

test('leaving during the first start waits for it and closes both channels without starting the second', async () => {
  const h = setup({ delayed: true });
  const started = h.session.ppg(true); await flush();
  const close = h.session.close();
  assert.equal(h.session.close(), close);
  const changes = h.changes.length;
  h.calls[0].finish({ code: 0 }); await flush();
  assert.equal(await started, false);
  assert.deepEqual(h.calls.map(call => call.args), [[1, 4], [0, 4]]);
  h.calls[1].finish({ code: 0 }); await flush();
  assert.deepEqual(h.calls[2].args, [0, 8]);
  h.calls[2].finish({ code: 0 }); await close;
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
  assert.deepEqual(calls.map(call => call[0]), ['ppg', 'heartRate', 'bloodOxygen', 'bloodPressure', 'inflatableBloodPressure']);
  page.active = false; component.watch.active.call(page); await flush();
  assert.equal(page.available, false);
  page.acceptNativeRealData(1551, { green: [20] });
  assert.equal(calls.length, 6);
  component.beforeDestroy.call(page);
  assert.equal(calls.length, 6, 'close is not called twice for the same session');
});
