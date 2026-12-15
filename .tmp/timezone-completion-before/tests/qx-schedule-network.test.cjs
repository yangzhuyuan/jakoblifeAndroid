const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../pages/api/qxBleAlignedSchedule.js'), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*;?\r?\n/gm, '')
  .replace(/^export /gm, '');
const noop = () => {};
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup() {
  const storage = new Map(Object.entries({ token: 'account-a', switchHER: true, switchEmotion: false,
    starttime: '08:00', endtime: '23:00', Interval_time: 0,
    starttimeEmotion: '08:00', endtimeEmotion: '23:00', Interval_time_emotion: 0 }));
  const requests = [], timers = new Map(), planned = [];
  const context = vm.createContext({
    console: { log: noop, warn: noop, error: noop }, Date,
    Vue: { prototype: {} }, getActiveAppBaseUrl: () => 'https://test.invalid', APP_IP_CN: '',
    DEVICE_BINDING_STATE_CHANGED: 'binding', hasAnyBoundDevice: () => true,
    keepAliveManager: {}, u16proBLE: {},
    // The old implementation used the shared, twenty-minute request wrapper.
    getRequest: () => new Promise(() => {}),
    setTimeout(fn, ms) { const id = {}; timers.set(id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
    uni: {
      $on: noop,
      getStorageSync: key => storage.get(key) ?? '',
      setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: key => storage.delete(key),
      getSystemInfoSync: () => ({ platform: 'test' }),
      request(options) {
        const request = { ...options, aborted: false };
        requests.push(request);
        return { abort() { request.aborted = true; options.fail({ errMsg: 'abort' }); } };
      }
    }
  });
  vm.runInContext(source, context);
  const nextAt = Date.now() + 60000;
  Object.assign(context, {
    reconcileQxScheduleBusyState: noop, clearStaleQxScheduledMeasureState: noop,
    clearTimer: noop, hasOngoingQxWork: () => false,
    readQxEmotionDeviceId: () => 'BPW6', isCurrentlyInScheduleWindow: () => true,
    readMeasureSlotAt: () => 0, shouldPreserveCurrentMeasureSlot: () => false,
    syncNextAlignedFireAt: () => nextAt,
    schedulePlanNext: ms => planned.push(ms), scheduleQxBleNativeAlarm: noop,
    startScheduleHeartbeat: noop, stopScheduleHeartbeat: noop,
    initQxBleConnectionMonitor: noop, isQxMeasureSessionActive: () => false,
    ensureQxBleKeepAliveForBackground: noop, clearQxBleScheduleTasks: noop
  });
  const respond = (request, fields = 'SWITCH_QX:false,SWITCH_QX_EMOTION:false') => {
    request.success({ statusCode: 200, data: { code: 200, rows: [{ data: '{' + fields + '}' }] } });
  };
  return { storage, requests, timers, planned, context, respond };
}

test('saved BPW6 schedule arms its timer while the config server never responds', async () => {
  const h = setup();
  let settled = false;
  h.context.planNext().then(() => { settled = true; });
  await flush();
  assert.equal(settled, true, 'local schedule must not wait for the network');
  assert.equal(h.planned.length, 1);
});

test('cold start restores a saved BPW6 schedule without waiting for config refresh', async () => {
  const h = setup();
  let started = 0;
  h.context.startGlobalQxBleAlignedSchedule = () => { started++; };
  h.context.resumeQxBleScheduleIfEnabled();
  await flush();
  assert.equal(started, 1);
});

test('emotion-only schedule does not wait for unused wugan fields', async () => {
  const h = setup();
  h.storage.set('switchHER', false);
  h.storage.set('switchEmotion', true);
  h.storage.delete('starttime');
  h.storage.delete('endtime');
  h.storage.delete('Interval_time');
  let settled = false;
  h.context.planNext().then(() => { settled = true; });
  await flush();
  assert.equal(settled, true);
  assert.equal(h.planned.length, 1);
});

test('legacy numeric enabled flags still require their active configuration', () => {
  for (const flag of [1, '1']) {
    const h = setup();
    h.storage.set('switchHER', flag);
    h.storage.delete('starttime');
    assert.equal(h.context.needsQxStorageRefresh(), true);
  }
});

test('missing active config waits for the bounded request, then releases planning on timeout', async () => {
  const h = setup();
  h.storage.delete('starttime');
  let settled = false;
  h.context.planNext().then(() => { settled = true; });
  await flush();
  assert.equal(settled, false);
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].timeout, 10000);
  const watchdog = [...h.timers.values()].find(timer => timer.ms === 10000);
  assert.ok(watchdog);
  watchdog.fn();
  await flush();
  assert.equal(settled, true);
  assert.equal(h.requests[0].aborted, true);
  assert.equal(h.timers.size, 0);
  h.respond(h.requests[0]);
  await flush();
  assert.equal(h.storage.get('switchHER'), true, 'late native success must not apply after timeout');
});

for (const change of ['settings', 'account', 'host']) {
  test(`in-flight cloud response cannot overwrite a newer ${change} selection`, async () => {
    const h = setup();
    await h.context.maybeRefreshQxFromServer();
    if (change === 'settings') h.storage.set('Interval_time', 1);
    if (change === 'account') h.storage.set('token', 'account-b');
    if (change === 'host') h.context.getActiveAppBaseUrl = () => 'https://other.invalid';
    h.respond(h.requests[0]);
    await flush();
    assert.equal(h.storage.get('switchHER'), true);
    assert.equal(h.timers.size, 0);
    assert.equal(h.planned.length, 0);
  });
}

test('a changed cloud config is applied and replanned after the local timer is already armed', async () => {
  const h = setup();
  await h.context.planNext();
  assert.equal(h.planned.length, 1);
  h.respond(h.requests[0], 'intervalMinute:30,SWITCH_QX:true,SWITCH_QX_EMOTION:false');
  await flush();
  assert.equal(h.storage.get('Interval_time'), 1);
  assert.equal(h.planned.length, 2);
  assert.equal(h.requests.length, 1, 'replanning does not start a refresh loop');
  assert.equal(h.timers.size, 0);
});

test('cloud changes preserve a running measurement and an unchanged response leaves the timer alone', async () => {
  const h = setup();
  let cleared = 0;
  h.context.clearNextFireAt = () => { cleared++; };
  h.context.isQxMeasureSessionActive = () => true;
  h.context.isQxScheduleMeasureBusy = () => true;
  await h.context.planNext();
  h.respond(h.requests[0], 'intervalMinute:30,SWITCH_QX:true,SWITCH_QX_EMOTION:false');
  await flush();
  assert.equal(cleared, 0);
  assert.equal(h.planned.length, 1);

  const unchanged = setup();
  await unchanged.context.planNext();
  unchanged.respond(unchanged.requests[0], 'intervalMinute:10,SWITCH_QX:true,SWITCH_QX_EMOTION:false');
  await flush();
  assert.equal(unchanged.planned.length, 1);
});

test('network failure releases its watchdog without disabling the saved schedule', async () => {
  const h = setup();
  await h.context.planNext();
  h.requests[0].fail({ errMsg: 'offline' });
  await flush();
  assert.equal(h.timers.size, 0);
  assert.equal(h.storage.get('switchHER'), true);
  assert.equal(h.planned.length, 1);
});
