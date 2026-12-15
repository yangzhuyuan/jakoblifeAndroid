const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const main = read('pages/tabBar/main/Main.vue');
const schedule = read('pages/api/qxBleAlignedSchedule.js');
const noop = () => {};

function extractMethods(names, context) {
  const body = names.map(name => {
    const match = main.match(new RegExp('^\\t\\t\\t(?:async )?' + name + '\\(', 'm'));
    assert.ok(match, name);
    const start = match.index;
    const end = main.indexOf('\n\t\t\t},', start);
    assert.ok(end > start, name);
    return main.slice(start, end + 5);
  }).join(',\n');
  return vm.runInContext('({' + body + '})', context);
}

function extractFunction(name) {
  const match = schedule.match(new RegExp('^(?:export )?(?:async )?function ' + name + '\\(', 'm'));
  assert.ok(match, name);
  return schedule.slice(match.index, schedule.indexOf('\n}', match.index) + 2).replace(/^export /, '');
}

function setup() {
  const storage = new Map([['BPW6devicemac', 'WATCH-6'], ['sleep_alertdisabled', true],
    ['switchHER', false], ['switchEmotion', false]]);
  const timers = new Map();
  const context = vm.createContext({
    console: { log: noop, warn: noop, error: noop }, Date,
    getDeviceTimeZone: () => 'Asia/Shanghai',
    emotionDeadBusyColdStartResetDone: false,
    hasQxBleLiveMeasureRuntime: () => context.qxMeasureInFlight,
    u16proBLE: { state: { ppgMeasuring: false }, isPpgManagedRead: () => false,
      isPpgOperationInProgress: () => false },
    uni: { getStorageSync: key => storage.get(key) ?? '',
      setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: key => storage.delete(key), hideLoading: noop },
    setTimeout: (fn, ms) => { const id = {}; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => timers.delete(id), clearInterval: id => timers.delete(id),
    QX_BLE_SCHEDULED_MEASURE_KEY: 'qx_ble_scheduled_measure',
    QX_BLE_SCHEDULED_DEVICE_KEY: 'qx_ble_scheduled_device',
    QX_BLE_MEASURE_SLOT_AT_KEY: 'qx_ble_measure_slot_at',
    QX_MAIN_SLEEP_ALERT_DISABLED_KEY: 'sleep_alertdisabled',
    QX_MEASURE_SESSION_MAX_MS: 300000,
    qxMeasureInFlight: false, qxMeasureWatchdogTimer: null,
    qxMeasureSessionStartedAt: 0, qxSlotClaimedAt: 0, deferredPlanNextRetry: 0,
    qxScheduleSessionFirstRun: false,
    isQxBpw6EmotionMode: () => true, isQxSlotClaimActive: () => false,
    isQxEmotionImmediateBusy: () => false, isSwitchOn: () => false,
    releaseQxSlotExecuteLock: noop, clearQxPpgXferBusy: noop,
    resumeQxBleTimeSyncAfterMeasure: noop, refreshKeepAliveNotificationIfNeeded: noop,
    setQxBleAppForegroundState: noop, stopBpw6BgGattReconnectWatch: noop,
    stopQxBleTimeSyncLoop: noop, requestBpw6SilentReconnect: noop,
    initQxBleConnectionMonitor: noop, maybeRefreshQxFromServer: async () => {}
  });
  for (const f of ['timezone.js','measurementTime.js','measurementProvenance.js']) vm.runInContext(read('pages/api/unitls/'+f).replace(/^import .*$/gm,'').replace(/\bexport /g,''), context);
  const page = Object.assign(extractMethods([
    'hasLiveBpw6EmotionSession', 'hasSilentBpw6PpgWork', 'hasLiveBpw1EmotionSession',
    'clearOrphanBpw6EmotionBusyMarks', 'clearBpw6PpgSessionBusyMark',
    'clearBpw6AfterBpPpgBusyMark', 'isEmotionMeasureBusySession',
    'syncEmotionMeasureBusyFromStorage', 'applyEmotionButtonIdleByBind', 'hasBoundBpw1OrBpw6',
    'onEmotionMeasureBusy', 'markBpw6PpgSessionBusy', 'setEmotionMeasureBusy',
    'handleBPW6PPGCommand', 'isBpw6EmotionImmediateUi', 'isBpw6AfterBpPpgSession',
    'isAfterBpAiTrainSessionActive', 'reconcileBpw6PpgUiAfterForeground', 'isQxScheduledPpgSession'
  ], context), {
    sleep_alertdisabled: true, hideBpw6PpgLoading: noop,
    syncBpw6EmotionPpgPhaseFromStorage: noop
  });
  context.uni.$emit = (event, ...args) => {
    if (event === 'EMOTION_MEASURE_BUSY') page.onEmotionMeasureBusy(...args);
  };
  vm.runInContext([
    'hasActiveQxBleCollection', 'getQxScheduledMeasureDevice', 'clearQxScheduledMeasureStorage',
    'clearMeasureSlotAt', 'isQxScheduledMeasureStorageOn', 'isMainSleepAlertMeasureBusy',
    'clearQxMeasureWatchdog', 'startQxMeasureWatchdog', 'resetQxScheduleBusyState',
    'finishQxBleMeasurementSession', 'onQxBleAppForeground', 'resumeQxBleScheduleIfEnabled'
  ].map(extractFunction).join('\n'), context);
  return { page, storage, context, timers };
}

for (const flag of [1, '1']) {
  test(`cold boot: stale sendwatch=${JSON.stringify(flag)} recovers with schedules off`, async () => {
    const h = setup();
    h.storage.set('sendwatch', flag);
    h.storage.set('qx_ble_scheduled_measure', flag);
    h.storage.set('bpw6_ppg_busy', 1);
    h.context.onQxBleAppForeground();
    await h.context.resumeQxBleScheduleIfEnabled();
    h.page.clearOrphanBpw6EmotionBusyMarks('initPage');
    h.page.reconcileBpw6PpgUiAfterForeground();
    assert.equal(h.page.sleep_alertdisabled, false);
    assert.equal(h.storage.get('sleep_alertdisabled'), false);
    assert.equal(h.storage.has('sendwatch'), false);
    assert.equal(h.storage.has('qx_ble_scheduled_measure'), false);
  });
}

test('cold cleanup retains real BPW1/BPW6 sessions, live schedules, and warm-start behavior', () => {
  for (const state of ['immediateEmotionMeasure', 'bpw1PendingEmotionMeasure',
    'bpw1PpgTransferActive', 'yalixueyatype', 'bpw6EmotionPpgActive',
    'bpw6PendingPpgAfterBp', 'bpw6PpgMeasuring', 'ppgUploadInProgress', 'schedule', 'warm']) {
    const h = setup();
    h.storage.set('sendwatch', 1);
    if (state === 'schedule') h.context.qxMeasureInFlight = true;
    else if (state === 'warm') h.context.emotionDeadBusyColdStartResetDone = true;
    else h.page[state] = true;
    assert.equal(h.page.clearOrphanBpw6EmotionBusyMarks('foreground'), false, state);
    assert.equal(h.storage.get('sendwatch'), 1, state);
    assert.equal(h.page.sleep_alertdisabled, true, state);
  }
});

test('cold cleanup keeps an unbound device disabled and restores a standalone after-BP orphan', () => {
  for (const bound of [false, true]) {
    const h = setup();
    if (!bound) h.storage.delete('BPW6devicemac');
    h.storage.set('sendwatch', 1);
    h.storage.set('bpw6_after_bp_ppg', 1);
    h.page.clearOrphanBpw6EmotionBusyMarks('initPage');
    assert.equal(h.page.sleep_alertdisabled, !bound);
    assert.equal(h.storage.has('bpw6_after_bp_ppg'), false);
  }
});

test('BPW6 scheduled start followed by missing completion recovers at the existing watchdog timeout', () => {
  const h = setup();
  h.context.qxMeasureInFlight = true;
  h.storage.set('sendwatch', 1);
  h.storage.set('qx_ble_scheduled_measure', 1);
  h.storage.set('qx_ble_scheduled_device', 'bpw6');
  h.page.handleBPW6PPGCommand({ success: true, cmd: 0x49 }, 'WATCH-6', 'SN-6');
  h.context.u16proBLE.state.ppgMeasuring = true;
  h.context.startQxMeasureWatchdog();
  const timer = [...h.timers.values()][0];
  assert.equal(timer.ms, 300000);
  timer.fn();
  assert.equal(h.storage.has('sendwatch'), false);
  assert.equal(h.storage.has('qx_ble_scheduled_measure'), false);
  assert.equal(h.page.bpw6PpgMeasuring, false);
  assert.equal(h.context.u16proBLE.state.ppgMeasuring, false);
  assert.equal(h.page.sleep_alertdisabled, false);
  h.page.reconcileBpw6PpgUiAfterForeground();
  assert.equal(h.page.sleep_alertdisabled, false);
});

test('schedule cleanup cannot clear another active measurement or transfer', () => {
  for (const state of ['bpw6EmotionPpgActive', 'bpw6PendingPpgAfterBp', '_bpw6AfterBpAwaitConfirm',
    'afterBpAiTrainCloudActive', 'bpw6PpgStartInProgress', 'bpw6PpgFinishing',
    'ppgUploadInProgress', 'bpw6PpgTransferStarted', 'after-bp-storage', 'managed-read', 'bpw1', 'generic']) {
    const h = setup();
    h.page.bpw6PpgMeasuring = true;
    h.context.u16proBLE.state.ppgMeasuring = true;
    if (state === 'after-bp-storage') h.storage.set('bpw6_after_bp_ppg', 1);
    else if (state === 'managed-read') h.context.u16proBLE.isPpgManagedRead = () => true;
    else if (!['bpw1', 'generic'].includes(state)) h.page[state] = true;
    h.page.onEmotionMeasureBusy(false, state === 'bpw1' ? 'bpw1' : state === 'generic' ? undefined : 'bpw6');
    assert.equal(h.page.bpw6PpgMeasuring, true, state);
    assert.equal(h.context.u16proBLE.state.ppgMeasuring, true, state);
    assert.equal(h.page.sleep_alertdisabled, true, state);
  }
});

const flush = () => new Promise(resolve => setImmediate(resolve));

for (const success of [true, false]) {
  test(`scheduled BPW6 completion without a start ACK still reads data on 0x4B success=${success}`, () => {
    const h = setup();
    h.storage.set('sendwatch', 1);
    h.storage.set('qx_ble_scheduled_measure', 1);
    h.storage.set('qx_ble_scheduled_device', 'bpw6');
    let completed = 0;
    h.page.endBpw6QxScheduledMeasureIfNeeded = noop;
    h.page.handleBPW6PPGComplete = () => { completed++; };
    h.page.handleBPW6PPGCommand({ cmd: 0x4B, success, status: success ? 1 : 0 }, 'WATCH-6', 'SN-6');
    assert.equal(completed, 1);
  });
}

test('scheduled completion fallback ignores pre-stop replies, transfers and another device session', () => {
  for (const state of ['starting', 'silent-stop', 'transfer', 'bpw1']) {
    for (const success of [true, false]) {
      const h = setup();
      h.storage.set('sendwatch', 1);
      h.storage.set('qx_ble_scheduled_measure', 1);
      h.storage.set('qx_ble_scheduled_device', state === 'bpw1' ? 'bpw1' : 'bpw6');
      if (state === 'starting') h.context.u16proBLE.isPpgOperationInProgress = () => true;
      if (state === 'silent-stop') h.context.u16proBLE._ppgSilentStopGuardUntil = Date.now() + 5000;
      if (state === 'transfer') h.page.ppgUploadInProgress = true;
      let completed = 0;
      h.page.endBpw6QxScheduledMeasureIfNeeded = noop;
      h.page.handleBPW6PPGComplete = () => { completed++; };
      h.page.handleBPW6PPGCommand({ cmd: 0x4B, success, status: success ? 1 : 0 }, 'WATCH-6', 'SN-6');
      assert.equal(completed, 0, state);
    }
  }
});

function setupRestart() {
  const h = setup();
  const calls = { reads: 0, uploads: 0, polls: 0, watches: [] };
  Object.assign(h.page, extractMethods([
    'armBpw6PpgCompleteWatch', 'handleBPW6PPGComplete', 'handleBPW6PPGData',
    'uploadBPW6PPGRawData', 'bpw6PpgRawData', 'endBpw6QxScheduledMeasureIfNeeded',
    'beginBpw6PpgTransferLoading', 'hideBpw6PpgLoading', 'setBpw6EmotionPpgPhase',
    'restoreEmotionPageButtons'
  ], h.context), {
    bpw6PpgRawBuffer: [], bpw6PpgMeasuring: false, bpw6PpgFinishing: false,
    clearBpw1PpgTransferWatchdog: noop, clearBpw1LiveBpHrFlushTimer: noop,
    clearBpw1AfterBpPpgTick: noop, clearBpw1LiveBpMeasureGate: noop,
    endAfterBpAiTrainLoading: noop, markAfterBpAiTrainCloudPhase: noop,
    showBpw6PpgLoading: noop, packInt16: () => 'AQAAAA==',
    getTimeAllJSON: () => ({ YMDHMS: '2026-11-10 09:01:00' }),
    UTCdatatime: () => ({ timestampSec: 1794272460 }),
    postWatchPpgRawData: async () => { calls.uploads++; return { code: 200 }; },
    deviceppgdatalist: () => { calls.polls++; }
  });
  h.context.U16ProProtocol = { parsePpgAdcSamples: () => ({ samples: [1] }) };
  h.context.BC_PACKET = { PPG_SAMPLE_RATE_HZ: 200 };
  h.context.u16proBLE.readAllPPGData = async () => { calls.reads++; return { ppgData: [1, 0, 0, 0] }; };
  h.context.u16proBLE.watchPpgMeasurementComplete = ms => new Promise((resolve, reject) => {
    const timer = h.context.setTimeout(() => reject(Error('completion timeout')), ms);
    calls.watches.push({ ms, resolve, reject, timer });
  });
  h.context.u16proBLE.cancelPpgMeasurementCompleteWatch = () => {
    const watch = calls.watches.at(-1);
    if (watch) {
      h.context.clearTimeout(watch.timer);
      watch.reject(Error('已由0x4B完成，取消0x58等待'));
    }
  };
  h.storage.set('sendwatch', 1);
  h.storage.set('qx_ble_scheduled_measure', 1);
  h.storage.set('bpw6_ppg_busy', 1);
  h.page.clearOrphanBpw6EmotionBusyMarks('cold restart');
  assert.equal(h.page.sleep_alertdisabled, false);
  assert.equal(h.storage.has('qx_ble_scheduled_measure'), false);
  return { ...h, calls };
}

for (const result of ['empty', 'read-error', 'invalid-samples', 'upload-error', 'upload-rejected', 'success']) {
  test(`restarted BPW6 completion restores button after ${result} without a scheduler watchdog`, async () => {
    const h = setupRestart();
    if (result === 'empty') h.context.u16proBLE.readAllPPGData = async () => ({ ppgData: [] });
    if (result === 'read-error') h.context.u16proBLE.readAllPPGData = async () => { throw Error('read failed'); };
    if (result === 'invalid-samples') h.context.U16ProProtocol.parsePpgAdcSamples = () => ({ samples: [] });
    if (result === 'upload-error') h.page.postWatchPpgRawData = async () => ({ code: 500 });
    if (result === 'upload-rejected') h.page.postWatchPpgRawData = async () => { throw Error('upload failed'); };
    const pending = h.page.handleBPW6PPGComplete({ success: true, cmd: 0x58, completed: true }, 'WATCH-6', 'SN-6');
    assert.equal(h.page.sleep_alertdisabled, true, 'keep disabled while reading');
    await pending; await flush();
    assert.equal(h.page.sleep_alertdisabled, false);
    assert.equal(h.storage.get('sleep_alertdisabled'), false);
    assert.equal(h.storage.has('bpw6_ppg_busy'), false);
    assert.equal(h.context.qxMeasureWatchdogTimer, null);
    if (result === 'success') {
      assert.equal(h.calls.reads, 1); assert.equal(h.calls.uploads, 1); assert.equal(h.calls.polls, 1);
    }
  });
}

for (const cmd of [0x49, 0x4A]) {
  test(`restarted BPW6 start ACK ${cmd} gets one existing five-minute completion timeout`, async () => {
    const h = setupRestart();
    h.page.handleBPW6PPGCommand({ success: true, cmd }, 'WATCH-6', 'SN-6');
    h.page.handleBPW6PPGCommand({ success: true, cmd }, 'WATCH-6', 'SN-6');
    assert.equal(h.page.sleep_alertdisabled, true);
    assert.equal(h.calls.watches.length, 1, 'duplicate ACK must not replace the wait or extend its deadline');
    assert.equal(h.calls.watches[0].ms, 300000);
    h.context.u16proBLE.state.ppgMeasuring = true;
    h.timers.get(h.calls.watches[0].timer).fn(); await flush();
    assert.equal(h.page.sleep_alertdisabled, false);
    assert.equal(h.page.bpw6PpgMeasuring, false);
    assert.equal(h.context.u16proBLE.state.ppgMeasuring, false);
    assert.equal(h.calls.reads, 0);
  });
}

test('normal startup paths retain their existing completion watchers and UI behavior', () => {
  for (const state of ['scheduled', 'sendwatch', 'runtime', 'immediate', 'after-bp', 'starting', 'operation', 'transfer']) {
    const h = setupRestart();
    if (state === 'scheduled') h.storage.set('qx_ble_scheduled_measure', 1);
    if (state === 'sendwatch') h.storage.set('sendwatch', 1);
    if (state === 'runtime') h.context.qxMeasureInFlight = true;
    if (state === 'immediate') h.page.bpw6EmotionPpgActive = true;
    if (state === 'after-bp') h.storage.set('bpw6_after_bp_ppg', 1);
    if (state === 'starting') h.page.bpw6PpgStartInProgress = true;
    if (state === 'operation') h.context.u16proBLE.isPpgOperationInProgress = () => true;
    if (state === 'transfer') h.page.bpw6PpgTransferStarted = true;
    h.page.handleBPW6PPGCommand({ success: true, cmd: 0x4A }, 'WATCH-6', 'SN-6');
    assert.equal(h.calls.watches.length, 0, state);
  }
});

test('orphan completion fallback preserves another measurement, transfer, upload, or cloud wait', () => {
  for (const state of ['immediateEmotionMeasure', 'bpw1PpgTransferActive', 'ppgUploadInProgress',
    'bpw6PpgTransferStarted', 'afterBpAiTrainCloudActive', 'sendwatch', 'managed-read']) {
    const h = setupRestart();
    h.page.markBpw6PpgSessionBusy('previous read');
    if (state === 'sendwatch') h.storage.set('sendwatch', 1);
    else if (state === 'managed-read') h.context.u16proBLE.isPpgManagedRead = () => true;
    else h.page[state] = true;
    h.page.endBpw6QxScheduledMeasureIfNeeded('previous read ended');
    assert.equal(h.page.sleep_alertdisabled, true, state);
    assert.equal(h.storage.get('bpw6_ppg_busy'), 1, state);
    if (!['sendwatch', 'managed-read'].includes(state)) assert.equal(h.page[state], true, state);
  }
});

test('recovered completion continues reading/uploading once and invalidates the old timeout', async () => {
  const h = setupRestart();
  h.page.handleBPW6PPGCommand({ success: true, cmd: 0x4A }, 'WATCH-6', 'SN-6');
  assert.equal(h.calls.watches.length, 1);
  const old = h.calls.watches[0];
  old.resolve({ success: true, cmd: 0x58, completed: true });
  await h.page.handleBPW6PPGComplete({ success: true, cmd: 0x58, completed: true }, 'WATCH-6', 'SN-6');
  await flush();
  assert.equal(h.calls.reads, 1); assert.equal(h.calls.uploads, 1);
  assert.equal(h.page.sleep_alertdisabled, false);
  h.page.handleBPW6PPGCommand({ success: true, cmd: 0x4A }, 'WATCH-6', 'SN-6');
  old.reject(Error('late timeout')); await flush();
  assert.equal(h.page.sleep_alertdisabled, true);
  assert.equal(h.page._bpw6PpgCompleteWatchArmed, true);
});

function setupBpw1Ack() {
  const h = setupRestart();
  h.storage.delete('BPW6devicemac');
  h.storage.set('deviceIdwatch', 'WATCH-1');
  h.context.setInterval = h.context.setTimeout;
  h.context.refreshQxBleKeepAliveNotification = noop;
  Object.assign(h.page, extractMethods([
    'handleProtocol0e', 'isBpw1ActivePpgSession', 'clearBpw1PpgAckTimeout'
  ], h.context), { isBpw1HistorySyncing: () => false, resetDataState: noop });
  h.ack = () => h.page.handleProtocol0e('0e000600030025000101', '03', '0e00');
  return h;
}

test('BPW1 late ACK after cold cleanup cannot disable an idle bound watch without a recovery timer', () => {
  const h = setupBpw1Ack();
  h.ack(); h.ack();
  assert.equal(h.page.sleep_alertdisabled, false);
  assert.equal(h.storage.get('sleep_alertdisabled'), false);
  assert.equal(h.storage.has('sendwatch'), false);
  assert.equal(h.storage.has('qx_ble_scheduled_measure'), false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.page.isBpw1ActivePpgSession(), false);
});

test('BPW1 normal scheduled, immediate, after-BP and transfer ACKs retain busy state and original timers', () => {
  for (const state of ['scheduled', 'immediate', 'after-bp', 'transfer', 'transfer-timer', 'legacy-scheduled']) {
    const h = setupBpw1Ack();
    if (state === 'scheduled' || state === 'legacy-scheduled') h.storage.set('sendwatch', 1);
    if (state === 'immediate') h.page.bpw1ImmediateCmdStarted = true;
    if (state === 'after-bp') h.page.yalixueyatype = true;
    if (state === 'transfer') h.page.bpw1PpgTransferActive = true;
    if (state === 'transfer-timer') h.page.watchtimer2 = {};
    if (state === 'legacy-scheduled') h.page.handleProtocol0e('0e000600060004000101', '06', '0e00');
    else h.ack();
    assert.equal(h.page.sleep_alertdisabled, true, state);
    assert.equal(h.storage.get('sleep_alertdisabled'), true, state);
    if (state.startsWith('transfer')) {
      assert.equal(h.page.watchtimer || null, null, 'transfer must keep its existing watchdog');
      assert.equal(h.timers.size, 0);
    } else {
      assert.equal(h.timers.get(h.page.watchtimer).ms, 1000, state);
      assert.equal(h.timers.size, 1, state);
    }
  }
});

test('BPW1 orphan ACK preserves BPW6 measurement, transfer and cloud wait without creating another timer', () => {
  for (const state of ['bpw6PpgMeasuring', 'bpw6PpgFinishing', 'ppgUploadInProgress', 'afterBpAiTrainCloudActive']) {
    const h = setupBpw1Ack();
    h.page[state] = true;
    h.page.setEmotionMeasureBusy(true, state);
    h.ack();
    assert.equal(h.page[state], true, state);
    assert.equal(h.page.sleep_alertdisabled, true, state);
    assert.equal(h.timers.size, 0, state);
    assert.equal(h.page.bpw6EmotionPpgActive || false, false, state);
  }
});

test('BPW1 card heart rate and ordinary blood pressure ACKs retain their original enabled button', () => {
  const card = setupBpw1Ack(); card.page.bpw1CardHrOnly = true; card.ack();
  assert.equal(card.page.sleep_alertdisabled, false);
  assert.equal(card.timers.size, 0);
  const bp = setupBpw1Ack();
  bp.page.handleProtocol0e('0e000600060004000101', '06', '0e00');
  assert.equal(bp.page.sleep_alertdisabled, false);
  assert.equal(bp.page.bpw1AwaitingBpHrPair, true);
  assert.equal(bp.timers.size, 0);
});
