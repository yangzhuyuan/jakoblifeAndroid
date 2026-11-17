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
  let now = 1000000;
  const timers = new Map(), starts = [], watches = [], events = [];
  const storage = new Map([['BPW6devicemac', 'WATCH-6']]);
  const calls = { xfer: 0, tips: 0 };
  const manager = {
    ensureBcServiceReady: async () => {},
    ensurePpgPreferForDevice: noop, getPpgDeviceProfile: () => 'compat',
    startPPGMeasurementWithDuration: (...args) => new Promise((resolve, reject) => {
      starts.push({ args, resolve, reject });
    }),
    watchPpgMeasurementComplete: ms => new Promise(resolve => watches.push({ ms, resolve }))
  };
  const context = vm.createContext({
    Date: class extends Date { static now() { return now; } },
    console: { log: noop, warn: noop, error: noop }, APP_IP_CN: '',
    u16proBLE: manager, keepAliveManager: {},
    setTimeout(fn, ms) { const id = {}; timers.set(id, { fn, at: now + ms }); return id; },
    clearTimeout: id => timers.delete(id),
    uni: {
      getStorageSync: key => storage.get(key) ?? '',
      setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: key => storage.delete(key),
      $emit: (...args) => events.push(args)
    }
  });
  vm.runInContext(source, context);
  Object.assign(context, {
    ensureQxBleBackgroundRuntime: async () => {},
    requestMainBpw6ScheduledPpgStart: async () => 'no-listener',
    refreshKeepAliveNotificationIfNeeded: noop,
    markQxPpgXferBusy: () => calls.xfer++, ensureQxPpgXferBackgroundRuntime: noop,
    emitAiTrainTipPpgStart: () => calls.tips++
  });
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]); now = due[1].at; due[1].fn(); await flush();
    }
    now = end; await flush();
  }
  return { context, manager, starts, watches, events, storage, calls, advance };
}

test('90-second protocol completion wait is not overlapped by a new start at 12 seconds', async () => {
  const h = setup();
  const pending = h.context.startBpw6PpgDirectFromSchedule('WATCH-6');
  await flush();
  await h.advance(13000);
  assert.equal(h.starts.length, 1, 'must wait for the first protocol operation to settle');
  assert.equal(h.watches.length, 0, 'scheduler must not compete for the protocol completion waiter');
  await h.advance(77000);
  h.starts[0].resolve({ success: true, waitedComplete: true, cmd: 0x4B });
  assert.equal((await pending).waitedComplete, true);
  assert.equal(h.starts.length, 1);
  assert.equal(h.watches.length, 0, 'completion already arrived, do not arm another five-minute wait');
});

test('positive start ACK arms one completion watch after startup settles', async () => {
  const h = setup();
  const pending = h.context.startBpw6PpgDirectFromSchedule('WATCH-6');
  await flush();
  assert.equal(h.watches.length, 0);
  h.starts[0].resolve({ success: true, cmd: 0x4A });
  assert.equal((await pending).success, true);
  assert.equal(h.watches.length, 1);
  assert.equal(h.watches[0].ms, 300000);
});

test('a failed protocol operation returns to the slot retry owner instead of nesting three more starts', async () => {
  const h = setup();
  let error;
  h.context.startBpw6PpgDirectFromSchedule('WATCH-6').catch(e => { error = e; });
  await flush();
  h.starts[0].resolve({ success: false, status: 0 });
  await flush();
  assert.ok(error);
  await h.advance(5000);
  assert.equal(h.starts.length, 1);
  assert.equal(h.watches.length, 0);
});

test('completion during startup does not restart measuring state or training UI', async () => {
  const h = setup();
  const pending = h.context.runOneBpw6QxMeasurement('WATCH-6');
  await flush();
  const before = h.events.length;
  h.starts[0].resolve({ success: true, waitedComplete: true, cmd: 0x58 });
  assert.equal((await pending).waitedComplete, true);
  assert.equal(h.calls.xfer, 0);
  assert.equal(h.calls.tips, 0);
  assert.equal(h.events.length, before, 'do not re-emit busy=true after completion');
});

test('actual compatibility path keeps one completion waiter after rejection until the device finishes', async () => {
  const h = setup();
  const protocol = fs.readFileSync(path.join(__dirname, '../pages/api/protocol/u16pro-ble-manager.js'), 'utf8');
  const methods = ['_getPendingBcRequestKey', '_waitForBcResponse', '_tryResolvePendingBcRequest',
    '_waitPpgCompleteAfterPossibleStart', '_startPpgPathCompat'].map(name => {
    const match = protocol.match(new RegExp('^\\t(?:async )?' + name + '\\(', 'm'));
    assert.ok(match, name);
    return protocol.slice(match.index, protocol.indexOf('\n\t}', match.index) + 3);
  });
  h.context.CMD = { PPG_MEASUREMENT_COMPLETE: 0x58, PPG_STOP: 0x4B };
  h.context.BC_PACKET = { SUCCESS_DATA: 1, FAIL_DATA: 0 };
  Object.assign(h.manager, vm.runInContext('({' + methods.join(',') + '})', h.context), {
    state: { ppgMeasuring: false }, _pendingBcRequests: {},
    _setPpgDeviceProfile: noop, _tryStartPpgDuration4A: async () => ({ success: false, status: 0 })
  });
  let starts = 0;
  h.manager.startPPGMeasurementWithDuration = (seconds, deviceId) => {
    starts++;
    return h.manager._startPpgPathCompat(seconds, deviceId);
  };
  const pending = h.context.runOneBpw6QxMeasurement('WATCH-6');
  await flush();
  assert.equal(Object.keys(h.manager._pendingBcRequests).length, 1);
  await h.advance(60000);
  assert.equal(starts, 1);
  assert.equal(h.manager._pendingBcRequests['88'].deadline, 1090000);
  h.manager._tryResolvePendingBcRequest({ cmd: 0x4B, parsed: { success: true, status: 1 } });
  assert.equal((await pending).waitedComplete, true);
  assert.equal(Object.keys(h.manager._pendingBcRequests).length, 0);
  assert.equal(h.manager.state.ppgMeasuring, false);
  assert.equal(h.watches.length, 0);
  assert.equal(h.calls.tips, 0);
});

function prepareSlot(h) {
  const counts = { failed: 0, replanned: 0, watchdog: 0 };
  Object.assign(h.context, {
    isSwitchOn: () => true, isCurrentlyInScheduleWindow: () => true,
    isQxBpw6EmotionMode: () => true, isQxEmotionImmediateBusy: () => false,
    resolveQxDueSlotForDispatch: () => 1000000, readNextFireAt: () => 1000000,
    isQxSlotSupersededByNextInterval: () => false,
    isQxScheduleMeasureBusy: () => false, isSameQxSlotAlreadyClaimed: () => false,
    pauseQxBleTimeSyncForMeasure: noop,
    resolveQxMeasurementTarget: async () => ({ deviceId: 'WATCH-6', useBpw6: true }),
    verifyQxBleWatchConnected: async () => {}, ensureQxBleDeviceConnectedForWrite: async () => true,
    clearQxSlotOnDispatchFail: () => counts.failed++, resetQxScheduleBusyState: noop,
    resumeQxBleTimeSyncAfterMeasure: noop, scheduleQxDispatchAfterSlotClear: () => counts.replanned++,
    getNextUnionAlignedSlotDate: () => new Date(1600000),
    startQxMeasureWatchdog: () => counts.watchdog++
  });
  return counts;
}

test('the slot owns exactly three sequential protocol attempts and advances after all three fail', async () => {
  const h = setup(), counts = prepareSlot(h);
  const pending = h.context.executeQxMeasurementOnce();
  await flush();
  for (let attempt = 0; attempt < 3; attempt++) {
    assert.equal(h.starts.length, attempt + 1);
    await h.advance(13000);
    assert.equal(h.starts.length, attempt + 1, 'pending attempt cannot be overlapped');
    h.starts[attempt].resolve({ success: false, status: 0 });
    await flush();
    if (attempt < 2) await h.advance(800);
  }
  assert.equal(await pending, false);
  assert.equal(h.starts.length, 3);
  assert.equal(counts.failed, 1);
  assert.equal(counts.replanned, 1);
  assert.equal(counts.watchdog, 0);
});

test('a slot already finished by Main cannot acquire another measurement watchdog', async () => {
  const h = setup(), counts = prepareSlot(h);
  const pending = h.context.executeQxMeasurementOnce();
  await flush();
  vm.runInContext('qxMeasureInFlight = false', h.context);
  h.starts[0].resolve({ success: true, waitedComplete: true, cmd: 0x4B });
  assert.equal(await pending, true);
  assert.equal(counts.watchdog, 0);
  assert.equal(h.storage.get('qx_ble_next_fire_at'), 1600000);
});
