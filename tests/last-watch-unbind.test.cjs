const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const noop = () => {};
const flush = () => new Promise(resolve => setImmediate(resolve));
const strip = source => source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"]\s*;?\r?\n/gm, '').replace(/^export /gm, '');
const watches = [{ deviceSn: 'watch-1', deviceModelId: '30000' }, { deviceSn: 'watch-6', deviceModelId: '30001' }];
const meter = { deviceSn: 'meter', deviceModelId: '10005' };

function setup() {
  const storage = new Map(Object.entries({ token: 'account-a', URL_APP_IP: 'https://test.invalid',
    switchHER: true, switchEmotion: true, starttime: '07:00', endtime: '19:00', Interval_time: 1,
    starttimeEmotion: '09:00', endtimeEmotion: '20:00', Interval_time_emotion: 2,
    userid: 'user-a', blood_pressure_timer_config: { currentMode: '24h' } }));
  const events = new Map(), requests = [], timers = new Map(), writes = [];
  const uni = {
    getStorageSync: key => storage.get(key) ?? '', setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key), getSystemInfoSync: () => ({ platform: 'test' }),
    $on: (key, fn) => { if (!events.has(key)) events.set(key, []); events.get(key).push(fn); },
    $emit: (key, ...args) => (events.get(key) || []).forEach(fn => fn(...args)),
    request: options => { requests.push(options); return { abort: noop }; }
  };
  const context = vm.createContext({ uni, console: { log: noop, warn: noop, error: noop }, Date,
    Vue: { prototype: {} }, APP_IP_CN: '', getActiveAppBaseUrl: () => storage.get('URL_APP_IP'),
    u16proBLE: {}, keepAliveManager: { registerQxBleWakeHandler: noop, registerQxBleHeartbeat: noop,
      registerQxBleMeasuringCheck: noop, updateNotification: noop },
    setTimeout: (fn, ms) => { const id = {}; timers.set(id, { fn, ms }); return id; },
    setInterval: (fn, ms) => { const id = {}; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id), clearInterval: id => timers.delete(id)
  });
  for (const file of ['pages/api/bpReaderDevice.js', 'pages/api/deviceBindingState.js', 'pages/api/qxBleAlignedSchedule.js']) {
    vm.runInContext(strip(read(file)), context);
  }
  context.writeBpw1ScheduleCommand = async (...args) => writes.push(args);
  const binding = vm.runInContext('({ recordBoundDevices, recordDeviceUnbound, markDeviceBound, getDeviceBindingContext, hasAnyBoundDevice })', context);
  const respond = (request, data) => request.success({ statusCode: 200, data });
  const cloud = '{starttime:06:00,endtime:22:00,intervalMinute:30,SWITCH_QX:true,starttimeEmotion:10:00,endtimeEmotion:23:00,intervalMinuteEmotion:120,SWITCH_QX_EMOTION:true,extra:keep}';
  const respondConfig = request => respond(request, { code: 200, rows: [{ data: cloud }] });
  return { context, binding, storage, events, requests, timers, writes, respond, respondConfig };
}

for (const watch of watches) {
  test(`last ${watch.deviceModelId} closes both schedules, preserves other devices/config, and persists false to QX_DATA`, async () => {
    const h = setup();
    h.binding.recordBoundDevices([watch, meter]);
    vm.runInContext('qxBleTimer = setTimeout(() => {}, 60000); startScheduleHeartbeat = () => {}; qxHeartbeatTimer = setInterval(() => {}, 15000)', h.context);
    const oldTimers = [...h.timers.keys()];
    h.binding.recordDeviceUnbound(watch.deviceSn, [watch, meter]);
    assert.equal(h.storage.get('switchHER'), false);
    assert.equal(h.storage.get('switchEmotion'), false);
    for (const key of ['starttime', 'endtime', 'Interval_time', 'starttimeEmotion', 'endtimeEmotion', 'Interval_time_emotion']) {
      assert.equal(h.storage.has(key), false, key);
    }
    assert.ok(oldTimers.every(id => !h.timers.has(id)), 'cancel JS schedule and heartbeat immediately');
    assert.equal(h.storage.get('userid'), 'user-a');
    assert.equal(h.storage.get('blood_pressure_timer_config').currentMode, '24h');
    assert.equal(h.binding.hasAnyBoundDevice(), false);
    h.binding.recordBoundDevices([meter]);
    assert.equal(h.binding.hasAnyBoundDevice(), false, 'remaining non-watch cannot restart keepalive');
    assert.equal(h.requests.length, 1);
    h.respondConfig(h.requests[0]);
    await flush();
    const save = h.requests[1];
    assert.equal(save.method, 'POST');
    assert.equal(save.url, 'https://test.invalid/prod-api/device/data/editData');
    assert.equal(save.data.dataType, 'QX_DATA');
    const data = h.context.parseQxDataRow(save.data.data);
    assert.equal(data.SWITCH_QX, false);
    assert.equal(data.SWITCH_QX_EMOTION, false);
    assert.equal(data.starttime, '06:00');
    assert.equal(data.intervalMinuteEmotion, 120);
    assert.equal(data.extra, 'keep');
    h.respond(save, { code: 200 });
    await flush();
    assert.equal(h.storage.has('qx_watch_unbind_pending'), false);
    h.binding.markDeviceBound('30000');
    assert.equal(h.binding.hasAnyBoundDevice(), true, 'new watch restores ordinary keepalive eligibility');
    assert.equal(h.storage.get('switchHER'), false, 'rebinding does not enable measurement');
  });
}

test('another watch, non-watch removal, failed unbind, and stale account response do not close schedules', () => {
  for (const kind of ['another-watch', 'non-watch', 'failed', 'old-account']) {
    const h = setup();
    const rows = [...watches, meter];
    h.binding.recordBoundDevices(rows);
    const old = h.binding.getDeviceBindingContext();
    if (kind === 'old-account') h.storage.set('token', 'account-b');
    if (kind !== 'failed') h.binding.recordDeviceUnbound(kind === 'non-watch' ? 'meter' : 'watch-1', rows, old);
    assert.equal(h.requests.length, 0, kind);
    assert.equal(h.storage.get('switchHER'), true, kind);
    assert.equal(h.storage.get('switchEmotion'), true, kind);
  }
});

test('failed server save stays off and is retried before reading cloud configuration', async () => {
  const h = setup();
  h.binding.recordDeviceUnbound('watch-1', [watches[0]]);
  h.respondConfig(h.requests[0]);
  await flush();
  h.respond(h.requests[1], { code: 500 });
  await flush();
  assert.ok(h.storage.has('qx_watch_unbind_pending'));
  const restore = h.context.fetchQxDataAndApplyStorage();
  h.respondConfig(h.requests[2]);
  await flush();
  assert.equal(h.storage.get('switchHER'), false);
  h.respond(h.requests[3], { code: 200 });
  await flush();
  h.respond(h.requests[4], { code: 200, rows: [{ data: '{SWITCH_QX:false,SWITCH_QX_EMOTION:false}' }] });
  await restore;
  assert.equal(h.storage.get('switchEmotion'), false);
  assert.equal(h.storage.has('qx_watch_unbind_pending'), false);
});

test('cloud response started before last unbind cannot restore enabled flags', async () => {
  const h = setup();
  const readPending = h.context.fetchQxDataAndApplyStorage();
  await flush();
  const oldRead = h.requests[0];
  h.binding.recordDeviceUnbound('watch-6', [watches[1]]);
  h.respondConfig(oldRead);
  assert.equal(await readPending, false);
  assert.equal(h.storage.get('switchHER'), false);
});

test('account switch during reset never writes config using the new account', async () => {
  const h = setup();
  h.binding.recordDeviceUnbound('watch-1', [watches[0]]);
  h.storage.set('token', 'account-b');
  h.respondConfig(h.requests[0]);
  await flush();
  assert.equal(h.requests.length, 1);
  await h.context.syncQxWatchUnbindReset();
  assert.equal(h.requests.length, 1);
});

test('reopening the measurement settings waits for the server reset and shows both switches off', async () => {
  const h = setup();
  h.binding.recordDeviceUnbound('watch-1', [watches[0]]);
  h.context.module = { exports: {} };
  const script = read('pages/tabBar/main/sleep_report/Reports_Alerts_new.vue').split('<script>')[1].split('</script>')[0];
  vm.runInContext('(function () {\n' + strip(script.replace('export default', 'module.exports =')) + '\n})()', h.context);
  const page = { ...h.context.module.exports.methods, $url_APP_IP: 'https://test.invalid', $t: key => key, $forceUpdate: noop,
    switchHER: false, switchEmotion: false,
    $get: async () => ({ code: 200, rows: [{ data: '{SWITCH_QX:false,SWITCH_QX_EMOTION:false}' }] }) };
  const load = page.QX_DATA();
  assert.equal(h.requests.length, 1, 'reuse the pending reset instead of racing another request');
  h.respondConfig(h.requests[0]);
  await flush();
  h.respond(h.requests[1], { code: 200 });
  await load;
  assert.equal(page.switchHER, false);
  assert.equal(page.switchEmotion, false);
});

for (const afterProbe of [false, true]) {
  test(`BPW1 delayed measurement cannot write after last unbind (probe sent: ${afterProbe})`, async () => {
    const h = setup();
    const pending = h.context.runOneBpw1QxMeasurement('watch', 'service', 'characteristic');
    if (afterProbe) {
      [...h.timers.values()].find(t => t.ms === 3000).fn();
      await flush();
    }
    h.binding.recordDeviceUnbound('watch-1', [watches[0]]);
    const before = h.writes.length;
    [...h.timers.values()].filter(t => t.ms === 3000).forEach(t => t.fn());
    await pending;
    assert.equal(h.writes.length, before);
    assert.equal(h.storage.has('sendwatch'), false);
  });
}

test('BPW6 channel preparation cannot start PPG after last unbind', async () => {
  const h = setup();
  let ready;
  h.context.ensureQxBleBackgroundRuntime = async () => {};
  h.context.u16proBLE.ensureBcServiceReady = () => new Promise(resolve => { ready = resolve; });
  h.context.u16proBLE.startPPGMeasurementWithDuration = () => { throw new Error('must not start'); };
  const pending = h.context.startBpw6PpgDirectFromSchedule('watch-6');
  await flush();
  h.binding.recordDeviceUnbound('watch-6', [watches[1]]);
  ready();
  await assert.rejects(pending, /QX watch unbound/);
});
