const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('pages/tabBar/main/Main.vue');
const noop = () => {};
const harness = { require, Buffer, __dirname, setImmediate, module: { exports: {} } };
const isolation = read('tests/ble-device-isolation.test.cjs');
vm.runInNewContext(isolation.slice(0, isolation.indexOf('\nfor (const mode of')) +
  '\nmodule.exports = { setup, extract, packet, BPW1 };', harness);
const { setup: setupBle, extract, packet, BPW1 } = harness.module.exports;

function setup({ owner = 'bpw1', flag = 1, dual = false, scheduled = true } = {}) {
  const h = setupBle();
  let now = 1794272400000;
  h.context.Date = class extends Date { static now() { return now; } };
  h.advance = ms => { now += ms; };
  h.context.emotionDeadBusyColdStartResetDone = false;
  h.context.hasQxBleLiveMeasureRuntime = () => false;
  h.context.markQxPpgXferBusy = noop;
  h.context.onQxBleWatchCollectionEnded = () => {
    h.storage.delete('sendwatch'); h.storage.delete('qx_ble_scheduled_measure');
    // Match the scheduler's existing storage reset and EMOTION_MEASURE_BUSY(false) notification.
    h.storage.set('sleep_alertdisabled', false);
    h.page.onEmotionMeasureBusy(false, 'bpw1');
  };
  h.calls.acks = []; h.calls.uploads = [];
  Object.assign(h.page, extract(source, [
    'hasLiveBpw6EmotionSession', 'hasSilentBpw6PpgWork', 'hasLiveBpw1EmotionSession',
    'clearOrphanBpw6EmotionBusyMarks', 'clearBpw6PpgSessionBusyMark',
    'clearBpw6AfterBpPpgBusyMark', 'isEmotionMeasureBusySession', 'syncEmotionMeasureBusyFromStorage',
    'applyEmotionButtonIdleByBind', 'hasBoundBpw1OrBpw6', 'isAfterBpAiTrainSessionActive',
    'notifyQxScheduledMeasureEnd', 'restoreEmotionPageButtons', 'setBpw6EmotionPpgPhase', 'onEmotionMeasureBusy',
    'resetBpw1LiveWorkGatesOnBleDown'
  ], h.context), {
    sleep_alertdisabled: true, hideBpw6PpgLoading: noop, endAfterBpAiTrainLoading: noop,
    clearBpw1LiveBpHrFlushTimer: noop, clearBpw1AfterBpPpgTick: noop, clearBpw1LiveBpMeasureGate: noop,
    parseBinaryTime: () => ({}), parsePPGConfigDescOrder: () => ({}), packInt16: samples => samples,
    sendack: (...args) => h.calls.acks.push(args), ppgdata: (...args) => h.calls.uploads.push(args)
  });
  if (!dual) h.storage.delete('BPW6devicemac');
  h.storage.set('sendwatch', flag);
  if (scheduled) h.storage.set('qx_ble_scheduled_measure', flag);
  if (owner) h.storage.set('qx_ble_scheduled_device', owner);
  h.storage.set('sleep_alertdisabled', true);
  h.page.clearOrphanBpw6EmotionBusyMarks('cold restart');
  h.bindWatch();
  h.status = (status, id = 'WATCH-1') => h.emit(packet(id, BPW1, 'e0000b0003001d00000000050001' + status));
  return h;
}

for (const options of [{}, { flag: '1' }, { owner: '' }, { dual: true }]) {
  test(`BPW1 cold restart resumes Status01 and uploads through the original completion path ${JSON.stringify(options)}`, () => {
    const h = setup(options);
    assert.equal(h.page.sleep_alertdisabled, false);
    assert.equal(h.storage.has('sendwatch'), false);
    assert.equal(h.storage.has('qx_ble_scheduled_measure'), false);
    assert.equal(h.page.isBpw1ActivePpgSession(), false, 'a pending receipt must not block reconnect');
    h.page.resetBpw1LiveWorkGatesOnBleDown('cold-recover');
    h.page.handleProtocol0e('0e000600030025000101', '03', '0e00');
    assert.equal(h.page.sleep_alertdisabled, false, 'ACK25 alone must not recreate a stuck button');
    h.status('01', 'watch-1'); h.runTimers(50);
    assert.equal(h.calls.acks.length, 1);
    assert.equal(h.page.bpw1PpgTransferActive, true);
    assert.equal(h.storage.get('sendwatch'), 1);
    assert.equal(h.page.sleep_alertdisabled, true);
    assert.ok(h.page.watchtimer2, 'reuse the original transfer watchdog');
    h.page.bufferPPG = [120, -20, 130];
    h.status('02'); h.runTimers(3000);
    assert.equal(h.calls.uploads.length, 1);
    assert.deepEqual(h.calls.uploads[0].slice(0, 3), [[120, -20, 130], 'SN-1', 'WATCH-1']);
    assert.equal(h.calls.uploads[0][3].wasImmediateCloud, false);
    assert.equal(h.page.sleep_alertdisabled, false);
    assert.equal(h.storage.has('sendwatch'), false);
    assert.equal(h.page.bpw1PpgTransferActive, false);
    const acks = h.calls.acks.length;
    h.status('01'); h.runTimers(50);
    assert.equal(h.calls.acks.length, acks, 'consume recovery once; ignore later orphan requests');
    assert.equal(h.page.sleep_alertdisabled, false);
  });
}

test('BPW1 recovered transfer without data or Status02 still restores the button at the original timeout', () => {
  const h = setup();
  h.status('01'); h.runTimers(50);
  assert.equal(h.calls.acks.length, 1);
  h.advance(80001); h.runTimers(1000);
  assert.equal(h.page.bpw1PpgTransferActive, false);
  assert.equal(h.page.sleep_alertdisabled, false);
  assert.equal(h.storage.has('sendwatch'), false);
  assert.equal(h.calls.uploads.length, 0);
  h.status('01'); h.runTimers(50);
  assert.equal(h.calls.acks.length, 1, 'a timed-out recovery cannot start again');
});

test('BPW1 pending receipt does not disable the button and expires after five minutes without packets', () => {
  const h = setup();
  h.advance(300001);
  h.page.syncEmotionMeasureBusyFromStorage();
  assert.equal(h.page.sleep_alertdisabled, false);
  assert.equal(h.timers.size, 0);
  h.status('01'); h.runTimers(50);
  assert.equal(h.calls.acks.length, 0);
  assert.equal(h.page.sleep_alertdisabled, false);
});

test('BPW1 completion or failure before a start packet consumes the pending cold receipt', () => {
  for (const status of ['02', '03']) {
    const h = setup();
    h.status(status);
    const pendingAcks = h.calls.acks.length;
    h.status('01'); h.runTimers(50);
    assert.equal(h.calls.acks.length, pendingAcks, status);
    assert.equal(h.storage.has('sendwatch'), false, status);
    assert.equal(h.page.sleep_alertdisabled, false, status);
  }
});

test('BPW1 recovery does not accept a foreign or unbound watch', () => {
  for (const state of ['foreign', 'unbound', 'rebound']) {
    const h = setup();
    if (state === 'unbound') h.storage.delete('deviceIdwatch');
    if (state === 'rebound') h.storage.set('deviceIdwatch', 'NEW-WATCH');
    h.status('01', state === 'foreign' ? 'FOREIGN' : 'WATCH-1'); h.runTimers(50);
    assert.equal(h.calls.acks.length, 0, state);
    assert.equal(h.storage.has('sendwatch'), false, state);
  }
});

test('BPW6 and ambiguous dual-bound remnants and non-scheduled sendwatch cannot create BPW1 recovery', () => {
  for (const options of [{ owner: 'bpw6', dual: true }, { owner: '', dual: true }, { scheduled: false }]) {
    const h = setup(options);
    h.status('01'); h.runTimers(50);
    assert.equal(h.calls.acks.length, 0, JSON.stringify(options));
    assert.equal(h.storage.has('sendwatch'), false);
  }
});

test('BPW1 cold receipt cannot reclassify a new immediate or after-BP session as scheduled', () => {
  for (const state of ['immediateEmotionMeasure', 'yalixueyatype']) {
    const h = setup(); h.page[state] = true;
    h.status('01'); h.runTimers(50);
    assert.equal(h.calls.acks.length, 1, state);
    assert.equal(h.storage.has('sendwatch'), false, state);
    assert.equal(h.page[state], true, state);
  }
});

test('BPW1 pending receipt cannot interfere with another measurement or cloud wait', () => {
  for (const state of ['bpw6PpgMeasuring', 'bpw6PpgTransferStarted', 'ppgUploadInProgress',
    'bpw1CloudWaitActive', 'bpw1PendingEmotionMeasure', 'afterBpAiTrainCloudActive', 'managed-read']) {
    const h = setup(); h.page[state] = true; h.page.sleep_alertdisabled = true;
    if (state === 'managed-read') h.manager.isPpgManagedRead = () => true;
    h.status('01'); h.runTimers(50);
    assert.equal(h.calls.acks.length, 0, state);
    assert.equal(h.storage.has('sendwatch'), false, state);
    assert.equal(h.page[state], true, state);
    assert.equal(h.page.sleep_alertdisabled, true, state);
  }
});
