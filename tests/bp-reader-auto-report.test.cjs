const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/BPReader.vue'), 'utf8');
const script = source.split('<script>')[1].split('</script>')[0]
  .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '')
  .replace('export default', 'module.exports =');
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ query = {}, versionDeferred = false } = {}) {
  let now = Date.parse('2026-11-02T06:00:00Z');
  let nextTimer = 0;
  const timers = new Map();
  const state = { reports: [], scans: [], liveScans: [], liveCancels: [], pageNavigations: [],
    opens: 0, usage: 0, firstScans: 0, removed: [], homeNavigations: [] };
  const storage = new Map([['token', 'test-token']]);
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  }
  const uni = {
    setNavigationBarTitle() {}, hideKeyboard() {}, showToast() {},
    getStorageSync: key => storage.get(key),
    getLocale: () => state.systemLocale || 'zh-Hans',
    setStorageSync: (key, value) => storage.set(key, value),
    navigateTo: options => state.pageNavigations.push(options),
    navigateBack: options => state.pageNavigations.push(options),
    redirectTo: options => state.pageNavigations.push(options),
    reLaunch: options => state.pageNavigations.push(options),
    switchTab: options => { state.homeNavigations.push(options.url); options.success(); },
    requireNativePlugin: () => ({
      getVersion(options, callback) {
        state.respondVersion = () => callback({ pluginVersion: '1.1.2', sdkVersion: '1.1.0', nativeLiveScan: true });
        if (!versionDeferred) state.respondVersion();
      },
      startLiveScan(options, callback) {
        if (state.liveStartFailure) throw new Error('Activity unavailable');
        state.liveScans.push({ options, callback });
      },
      cancelLiveScan(options, callback) {
        state.liveCancels.push(options.requestId);
        const scan = state.liveScans.find(scan => scan.options.requestId === options.requestId);
        if (scan) scan.callback({ requestId: options.requestId, errorCode: 'E_CANCELLED' });
        callback({ cancelled: true });
      },
      recognize: (options, callback) => state.scans.push({ options, callback })
    }),
    chooseImage: options => { state.album = options; }
  };
  const context = vm.createContext({
    module: { exports: {} }, uni, Date: ClockDate, BpLiveScan: {},
    console: { log() {}, warn() {}, error() {} },
    setTimeout: (callback, delay) => {
      timers.set(++nextTimer, { callback, due: now + delay });
      return nextTimer;
    },
    clearTimeout: id => timers.delete(id),
    getLocalTimeAllJSON: () => ({ YMDHMS: '2026-11-02 14:00:00' }),
    plus: {
      io: { convertLocalFileSystemURL: value => value,
        resolveLocalFileSystemURL: (file, callback) => callback({ remove: () => state.removed.push(file) }) },
      camera: { getCamera: () => ({ captureImage: (success, fail) => { state.camera = { success, fail }; } }) }
    },
    createBPReaderUsage: () => ({
      check: async () => ({ allowed: true }),
      recordSuccess: async () => { state.usage++; return { limitReached: false }; }
    }),
    createBPReaderExpiry: () => ({ recordFirstScan: async () => { state.firstScans++; } }),
    createBPReaderDevice: () => ({ ensureBound: async () => ({ deviceSn: 'PHOTO-SN' }), assertAccount() {} })
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/bp-reader.js'), 'utf8').replace(/export /g, ''), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/bp-live-controller.js'), 'utf8').replace(/export /g, ''), context);
  context.getDeviceTimeZone = () => 'Asia/Shanghai';
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../pages/api/unitls/measurementTime.js'), 'utf8').replace(/^import .*$/gm, '').replace(/export /g, ''), context);
  vm.runInContext(script, context);
  const component = context.module.exports;
  const page = {
    $t: key => key, $nextTick: fn => fn(),
    $url_APP_IP: 'https://test.invalid', $url_pressure_data: '/pressure',
    $post: async (url, data) => {
      assert.equal(url, 'https://test.invalid/pressure');
      state.reports.push(JSON.parse(JSON.stringify(data)));
      if (state.reportWait) await state.reportWait;
      return { code: state.reportFailure ? 500 : 200 };
    },
    $refs: { editor: { open: () => { state.opens++; }, close() {} } },
    $store: { commit() {} }, getOpenerEventChannel: () => ({ emit() {} })
  };
  Object.assign(page, component.data.call(page));
  for (const [key, fn] of Object.entries(component.methods)) page[key] = fn.bind(page);
  for (const [key, fn] of Object.entries(component.computed)) Object.defineProperty(page, key, { get: () => fn.call(page) });
  component.onLoad.call(page, query);
  page.preparePhoto = (image, id, success) => success(image);

  async function advance(ms) {
    const end = now + ms;
    while (true) {
      const next = [...timers].filter(([, timer]) => timer.due <= end).sort((a, b) => a[1].due - b[1].due)[0];
      if (!next) break;
      const [id, timer] = next;
      now = timer.due;
      timers.delete(id);
      timer.callback();
      await flush();
    }
    now = end;
    await flush();
  }
  async function scan(sourceType = 'camera') {
    await page.choosePhoto(sourceType);
    if (sourceType === 'camera') state.camera.success('_doc/photo.jpg');
    else {
      state.album.success({ tempFilePaths: ['_doc/photo.jpg'] });
      state.album.complete();
    }
    await flush();
    return state.scans.at(-1);
  }
  function recognize(scan, overrides = {}) {
    scan.callback({
      requestId: scan.options.requestId, recognitionStatus: 'recognized', phase: 'complete', photoStatus: 'saved',
      readings: { systolic: 137, diastolic: 86, pulse: 85 }, unit: 'mmHg', unitStatus: 'recognized', unitSource: 'image_text', ...overrides
    });
  }
  function completeLive(overrides = {}, index = state.liveScans.length - 1) {
    recognize(state.liveScans[index], { photoStatus: 'not_requested', ...overrides });
  }
  async function recognizeSource(sourceType, overrides = {}) {
    if (sourceType === 'live') {
      await page.openLiveScan();
      completeLive(overrides);
    } else recognize(await scan(sourceType), overrides);
  }
  return { page, component, state, storage, timers, advance, scan, recognize, completeLive, recognizeSource };
}

for (const sourceType of ['camera', 'album', 'live']) {
  test(`${sourceType}: recognition does not open editor and submits mmHg once after 10 seconds`, async () => {
    const h = setup();
    await h.recognizeSource(sourceType);
    assert.equal(h.state.opens, 0);
    assert.equal(h.page.editorVisible, false);
    assert.equal(h.page.form.unit, 'mmHg');
    assert.equal(h.page.autoReportSeconds, 10);
    await h.advance(9000);
    assert.equal(h.page.autoReportSeconds, 1);
    assert.equal(h.state.reports.length, 0);
    assert.equal(h.state.homeNavigations.length, 0);
    await h.advance(1000);
    assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '137', lowPressure: '86', heartrate: '85' });
    await h.advance(60000);
    assert.equal(h.state.reports.length, 1);
    assert.equal(h.state.usage, 1);
    assert.equal(h.state.opens, 0);
    assert.equal(h.page.reported, true);
    assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
  });
}

async function assertCaptureEntriesBlocked(h) {
  const timer = h.page._autoReportTimer;
  const seconds = h.page.autoReportSeconds;
  const requestId = h.page._activeRequestId;
  const scanCount = h.state.liveScans.length;
  const camera = h.state.camera;
  const album = h.state.album;
  assert.equal(h.page.captureEntryDisabled, true);
  await h.page.openLiveScan();
  await h.page.choosePhoto('camera');
  await h.page.choosePhoto('album');
  assert.equal(h.state.liveScans.length, scanCount);
  assert.equal(h.state.camera, camera);
  assert.equal(h.state.album, album);
  assert.equal(h.page._autoReportTimer, timer, 'blocked taps must not stop or restart the countdown');
  assert.equal(h.page.autoReportSeconds, seconds);
  assert.equal(h.page._activeRequestId, requestId);
}

for (const sourceType of ['live', 'camera', 'album']) {
test(`${sourceType}: countdown and in-flight reporting block all capture entries until success`, async () => {
  const h = setup(); await h.recognizeSource(sourceType);
  await assertCaptureEntriesBlocked(h);
  await h.advance(9000);
  assert.equal(h.page.autoReportSeconds, 1);
  await assertCaptureEntriesBlocked(h);
  let finishReport;
  h.state.reportWait = new Promise(resolve => { finishReport = resolve; });
  await h.advance(1000);
  assert.equal(h.page.submitting, true);
  await assertCaptureEntriesBlocked(h);
  assert.equal(h.state.reports.length, 1);
  finishReport(); await flush();
  assert.equal(h.page.reported, true);
  assert.equal(h.page.captureEntryDisabled, false);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
});

for (const nextSource of ['live', 'camera', 'album']) {
  test(`${sourceType}: review remains editable while capture is locked, and success restores ${nextSource}`, async () => {
    const h = setup(); await h.recognizeSource(sourceType);
    await h.advance(3000);
    h.page.openEditor();
    assert.equal(h.state.opens, 1);
    h.page.form.systolic = '128';
    h.page.form.diastolic = '78';
    await assertCaptureEntriesBlocked(h);
    h.page.closeEditor();
    assert.equal(h.page.autoReportSeconds, 7);
    await assertCaptureEntriesBlocked(h);
    h.page.openEditor();
    await h.page.confirmReadings();
    assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '128', lowPressure: '78', heartrate: '85' });
    assert.equal(h.page.captureEntryDisabled, false);
    await h.recognizeSource(nextSource);
    assert.equal(h.page.autoReportSeconds, 10, 'a new result can start its own countdown');
    assert.equal(h.page.reported, false);
    assert.equal(h.page.captureEntryDisabled, true);
  });
}

test(`${sourceType}: failed reporting keeps capture locked while manual review and retry remain available`, async () => {
  const h = setup(); h.state.reportFailure = true;
  await h.recognizeSource(sourceType);
  await h.advance(10000);
  assert.equal(h.page.submitting, false);
  assert.equal(h.page.reported, false);
  await assertCaptureEntriesBlocked(h);
  h.page.openEditor();
  assert.equal(h.state.opens, 1);
  h.state.reportFailure = false;
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 2);
  assert.equal(h.page.captureEntryDisabled, false);
});

test(`${sourceType}: capture lock survives backgrounding but does not lock invalid results that never started a countdown`, async () => {
  const h = setup(); await h.recognizeSource(sourceType);
  await h.advance(3000); h.component.onHide.call(h.page);
  assert.equal(h.page.autoReportSeconds, 0);
  assert.equal(h.page.captureEntryDisabled, true);
  h.component.onShow.call(h.page);
  assert.equal(h.page.autoReportSeconds, 10);
  await assertCaptureEntriesBlocked(h);
  const invalid = setup();
  await invalid.recognizeSource(sourceType, { readings: { systolic: 70, diastolic: 90, pulse: 80 } });
  assert.equal(invalid.page.autoReportSeconds, 0);
  assert.equal(invalid.page.captureEntryDisabled, false);
  await invalid.recognizeSource(sourceType);
  assert.equal(invalid.page.autoReportSeconds, 10);
});
}

for (const sourceType of ['camera', 'album']) {
  test(`${sourceType}: failed, unreadable or timed-out recognition permits every capture entry again`, async () => {
    for (const failure of ['failed', 'invalid-json', 'timeout']) for (const nextSource of ['camera', 'album', 'live']) {
      const h = setup();
      const scan = await h.scan(sourceType);
      await assertCaptureEntriesBlocked(h);
      if (failure === 'timeout') await h.advance(45000);
      else if (failure === 'invalid-json') scan.callback('invalid-json');
      else scan.callback({ recognitionStatus: 'failed', phase: 'complete' });
      assert.equal(h.page.captureEntryDisabled, false, failure);
      assert.equal(h.page.hasReadings, false);
      assert.equal(h.state.reports.length, 0);
      await h.recognizeSource(nextSource);
      assert.equal(h.page.autoReportSeconds, 10);
      assert.equal(h.page.captureEntryDisabled, true);
    }
  });

  test(`${sourceType}: cancelled selection permits retry without locking capture entries`, async () => {
    const h = setup();
    await h.page.choosePhoto(sourceType);
    if (sourceType === 'camera') h.state.camera.fail({ errMsg: 'cancel' });
    else { h.state.album.fail({ errMsg: 'cancel' }); h.state.album.complete(); }
    assert.equal(h.page.captureEntryDisabled, false);
    assert.equal(h.state.scans.length, 0);
    await h.recognizeSource(sourceType);
    assert.equal(h.page.autoReportSeconds, 10);
  });
}

test('editing pauses the countdown; closing resumes its remaining time with the edited readings', async () => {
  const h = setup();
  const scan = await h.scan();
  h.recognize(scan, { phase: 'recognized' });
  await h.advance(9000);
  const staleTick = h.timers.get(h.page._autoReportTimer).callback;
  h.page.openEditor();
  assert.equal(h.state.opens, 1);
  assert.equal(h.page.autoReportSeconds, 0);
  h.page.form.systolic = '128';
  h.page.form.diastolic = '78';
  h.recognize(scan);
  staleTick();
  await h.advance(20000);
  assert.equal(h.state.reports.length, 0);
  h.page.closeEditor();
  assert.equal(h.page.displayedReadings.systolic, '128');
  assert.equal(h.page.autoReportSeconds, 1);
  await h.advance(1000);
  assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '128', lowPressure: '78', heartrate: '85' });
});

test('confirming in the editor submits immediately and prevents countdown or duplicate submissions while pending', async () => {
  const h = setup();
  h.recognize(await h.scan());
  h.page.openEditor();
  let resolveReport;
  h.state.reportWait = new Promise(resolve => { resolveReport = resolve; });
  const submission = h.page.confirmReadings();
  await flush();
  await h.advance(15000);
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.state.opens, 1);
  assert.equal(h.state.homeNavigations.length, 0);
  resolveReport();
  await submission;
  h.page.onEditorChange({ show: false });
  await h.advance(20000);
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 1);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
});

for (const sourceType of ['camera', 'live']) {
  test(`${sourceType}: cancel, X, popup close and back all resume once from the paused countdown`, async () => {
    for (const close of ['cancel-or-x', 'popup-event', 'back']) {
      const h = setup(); await h.recognizeSource(sourceType);
      await h.advance(3000);
      h.page.openEditor(); h.page.onEditorChange({ show: true });
      assert.equal(h.page.autoReportSeconds, 0);
      await h.advance(30000);
      assert.equal(h.state.reports.length, 0);
      if (close === 'cancel-or-x') h.page.closeEditor();
      else if (close === 'back') assert.equal(h.component.onBackPress.call(h.page), true);
      else h.page.onEditorChange({ show: false });
      assert.equal(h.page.editorVisible, false);
      assert.equal(h.page.autoReportSeconds, 7);
      h.page.onEditorChange({ show: false });
      await h.advance(6000);
      assert.equal(h.state.reports.length, 0);
      assert.equal(h.page.autoReportSeconds, 1);
      h.page.onEditorChange({ show: false });
      assert.equal(h.page.autoReportSeconds, 1, 'duplicate close events must not restart the countdown');
      await h.advance(1000);
      assert.equal(h.state.reports.length, 1);
      assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
    }
  });
}

test('editor countdown stays paused in the background and cannot resume after unload or with invalid edits', async () => {
  for (const action of ['return', 'unload', 'invalid']) {
    const h = setup(); await h.recognizeSource('live');
    await h.advance(4000); h.page.openEditor();
    h.component.onHide.call(h.page);
    await h.advance(30000);
    h.page.closeEditor();
    assert.equal(h.page.autoReportSeconds, 0);
    if (action === 'unload') h.component.onUnload.call(h.page);
    else {
      if (action === 'invalid') h.page.form.pulse = '';
      h.component.onShow.call(h.page);
    }
    if (action === 'return') assert.equal(h.page.autoReportSeconds, 6);
    await h.advance(6000);
    assert.equal(h.state.reports.length, action === 'return' ? 1 : 0);
  }
});

test('saving photo does not restart countdown or prevent report while saving', async () => {
  for (const completePhoto of [true, false]) {
    const h = setup();
    const scan = await h.scan();
    h.recognize(scan, { phase: 'recognized' });
    await h.advance(5000);
    if (completePhoto) h.recognize(scan);
    assert.equal(h.page.autoReportSeconds, 5);
    await h.advance(5000);
    assert.equal(h.state.reports.length, 1);
  }
});

test('after successful reporting a new photo starts a fresh timer and ignores old plugin callbacks', async () => {
  const h = setup();
  const oldScan = await h.scan();
  h.recognize(oldScan);
  await h.advance(9000);
  const staleTick = h.timers.get(h.page._autoReportTimer).callback;
  await h.advance(1000);
  assert.equal(h.state.reports.length, 1);
  const newScan = await h.scan('album');
  h.recognize(newScan, { readings: { systolic: 125, diastolic: 75, pulse: 65 } });
  staleTick();
  h.recognize(oldScan);
  await h.advance(9000);
  assert.equal(h.state.reports.length, 1);
  await h.advance(1000);
  assert.equal(h.state.reports.length, 2);
  assert.equal(h.state.reports[1].slaveData.highPressure, '125');
});

for (const sample of [
  { name: 'recognized mmHg', unit: 'mmHg', systolic: 128, diastolic: 78, expected: 'mmHg', high: '128', low: '78' },
  { name: 'recognized kPa', unit: 'kPa', systolic: 17.33, diastolic: 10.66, expected: 'kPa', high: '130', low: '80' },
  { name: 'unknown unit below 30', unit: null, systolic: 17.33, diastolic: 10.66, expected: 'kPa', high: '130', low: '80' },
  { name: 'unknown unit above 30', unit: null, systolic: 128, diastolic: 78, expected: 'mmHg', high: '128', low: '78' }
]) {
  test(`after reporting, retaking a photo with ${sample.name} starts a full countdown for the new readings`, async () => {
    for (const resultWhileHidden of [false, true]) {
      const h = setup();
      h.storage.set('Blood', sample.expected === 'kPa' ? 0 : 1);
      const oldScan = await h.scan(); h.recognize(oldScan);
      await h.advance(3000);
      const staleTick = h.timers.get(h.page._autoReportTimer).callback;
      h.page.openEditor(); h.page.closeEditor();
      await h.advance(7000);
      assert.equal(h.state.reports.length, 1);
      await h.page.choosePhoto('camera');
      assert.equal(h.page.autoReportSeconds, 0);
      h.component.onHide.call(h.page);
      h.state.camera.success('_doc/retaken-photo.jpg');
      await flush();
      const newScan = h.state.scans.at(-1);
      assert.notEqual(newScan.options.requestId, oldScan.options.requestId);
      const result = {
        unit: sample.unit, unitStatus: sample.unit ? 'recognized' : 'unknown', unitSource: sample.unit ? 'image_text' : null,
        readings: { systolic: sample.systolic, diastolic: sample.diastolic, pulse: 70 }
      };
      if (!resultWhileHidden) h.component.onShow.call(h.page);
      h.recognize(newScan, { ...result, phase: 'recognized' });
      if (resultWhileHidden) {
        await h.advance(15000);
        assert.equal(h.state.reports.length, 1);
        h.component.onShow.call(h.page);
      }
      assert.equal(h.page.form.unit, sample.expected);
      assert.equal(h.page.autoReportSeconds, 10);
      assert.equal(h.page.editorVisible, false);
      staleTick(); h.recognize(oldScan);
      await h.advance(3000);
      h.recognize(newScan, result);
      assert.equal(h.page.autoReportSeconds, 7, 'saving the new photo must not restart its countdown');
      await h.advance(6000);
      assert.equal(h.state.reports.length, 1);
      await h.advance(1000);
      assert.deepEqual(h.state.reports[1].slaveData, { highPressure: sample.high, lowPressure: sample.low, heartrate: '70' });
      await h.advance(60000);
      assert.equal(h.state.reports.length, 2);
      assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main', '/pages/tabBar/main/Main']);
    }
  });
}

test('hidden or unloaded pages never auto-submit; returning gives a fresh 10 seconds', async () => {
  for (const sourceType of ['camera', 'live']) for (const resultWhileHidden of [false, true]) {
    const h = setup();
    let scan;
    if (sourceType === 'live') await h.page.openLiveScan();
    else scan = await h.scan();
    const complete = () => sourceType === 'live' ? h.completeLive() : h.recognize(scan);
    if (!resultWhileHidden) complete();
    h.component.onHide.call(h.page);
    if (resultWhileHidden) complete();
    await h.advance(15000);
    assert.equal(h.state.reports.length, 0);
    h.component.onShow.call(h.page);
    assert.equal(h.page.autoReportSeconds, 10);
    await h.advance(9000);
    assert.equal(h.state.reports.length, 0);
    h.component.onUnload.call(h.page);
    await h.advance(20000);
    assert.equal(h.state.reports.length, 0);
    assert.equal(h.timers.size, 0);
  }
});

for (const sourceType of ['camera', 'live']) {
test(`${sourceType}: invalid readings remain editable without countdown or automatic popup`, async () => {
  const h = setup();
  await h.recognizeSource(sourceType, { readings: { systolic: 120, diastolic: 80 } });
  assert.equal(h.page.autoReportSeconds, 0);
  assert.ok(h.page.formError);
  await h.advance(10000);
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 0);
  assert.equal(h.state.opens, 0);
  h.page.openEditor();
  h.page.form.pulse = '70';
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 1);
});
}

test('manually confirmed kPa values still convert to mmHg exactly once', async () => {
  const h = setup();
  h.storage.set('Blood', 0);
  h.recognize(await h.scan(), { unit: null, unitStatus: 'unknown', unitSource: null,
    readings: { systolic: 17.33, diastolic: 10.66, pulse: 70 } });
  assert.equal(h.page.form.unit, 'kPa');
  assert.equal(h.page.autoReportSeconds, 10);
  h.page.openEditor();
  await h.advance(10000);
  assert.equal(h.state.reports.length, 0);
  h.page.confirmSourceUnit('kPa');
  h.page.form.systolic = '17.33';
  h.page.form.diastolic = '10.66';
  h.page.form.pulse = '70';
  await h.page.confirmReadings();
  assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '130', lowPressure: '80', heartrate: '70' });
});

for (const sourceType of ['camera', 'live']) {
test(`${sourceType}: failed auto-report does not retry by itself; manual retry remains available`, async () => {
  const h = setup();
  h.state.reportFailure = true;
  await h.recognizeSource(sourceType);
  await h.advance(60000);
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.page.reported, false);
  assert.equal(h.page.submitting, false);
  assert.ok(h.page.formError);
  assert.equal(h.state.usage, 0);
  assert.equal(h.state.homeNavigations.length, 0);
  h.state.reportFailure = false;
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 2);
  assert.equal(h.page.reported, true);
  assert.equal(h.state.usage, 1);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
});
}

test('changed form and failed callbacks stop automatic submission; recognition errors release capture entries', async () => {
  for (const action of ['change', 'failure', 'invalid-json']) {
    const h = setup();
    const scan = await h.scan();
    h.recognize(scan, { phase: action === 'failure' || action === 'invalid-json' ? 'recognized' : 'complete' });
    if (action === 'change') h.page.form.systolic = '125';
    else if (action === 'failure') scan.callback({ recognitionStatus: 'failed', phase: 'complete' });
    else scan.callback('invalid-json');
    await h.advance(20000);
    assert.equal(h.state.reports.length, 0, action);
    assert.equal(h.page.autoReportSeconds, 0, action);
    assert.equal(h.page.captureEntryDisabled, action === 'change');
    if (action !== 'change') {
      await h.recognizeSource('camera');
      assert.equal(h.page.autoReportSeconds, 10);
    }
  }
});

test('recognized mmHg takes priority over a kPa display preference', async () => {
  const h = setup();
  h.storage.set('Blood', 1);
  h.recognize(await h.scan());
  assert.equal(h.page.form.unit, 'mmHg');
  assert.equal(h.page.unitStatus, 'recognized');
  await h.advance(10000);
  assert.equal(h.state.reports[0].slaveData.highPressure, '137');
});

test('photo readings at the unit threshold still require explicit review instead of automatic submission', async () => {
  for (const configuredUnit of [0, 1, 'unsupported']) {
    const h = setup();
    h.storage.set('Blood', configuredUnit);
    h.recognize(await h.scan('album'), {
      readings: { systolic: 30, diastolic: 20, pulse: 70 }, unit: null, unitStatus: 'unknown', unitSource: null
    });
    assert.equal(h.page.form.unit, configuredUnit === 1 ? 'kPa' : configuredUnit === 0 ? 'mmHg' : '');
    assert.equal(h.page.unitStatus, configuredUnit === 'unsupported' ? 'unknown' : 'inferred');
    assert.equal(h.state.opens, 0);
    await h.advance(60000);
    assert.equal(h.state.reports.length, 0);
    await h.page.confirmReadings();
    assert.equal(h.state.opens, 1);
    assert.equal(h.state.reports.length, 0);
    h.page.confirmSourceUnit('mmHg');
    assert.equal(h.page.form.systolic, '30', 'confirming the original unit must not convert the digits');
    h.page.form.systolic = '120';
    h.page.form.diastolic = '80';
    await h.page.confirmReadings();
    assert.equal(h.state.reports[0].slaveData.highPressure, '120');
  }
});

test('scan=live entry opens native scanning; candidate waits for onShow then automatically reports without a popup', async () => {
  const h = setup({ query: { scan: 'live' } });
  h.component.onShow.call(h.page);
  h.component.onReady.call(h.page);
  await flush();
  assert.equal(h.page.liveScanOpen, true);
  assert.equal(h.state.pageNavigations.length, 0);
  assert.equal(h.state.liveScans.length, 1);
  assert.deepEqual(Object.keys(h.state.liveScans[0].options), ['requestId', 'locale']);
  h.component.onHide.call(h.page);
  assert.equal(h.state.firstScans, 0);
  const candidate = { captureId: 'capture-3', phase: 'complete',
      recognitionStatus: 'recognized', unit: 'mmHg', unitStatus: 'recognized', unitSource: 'image_text',
      readings: { systolic: 134, diastolic: 89, pulse: 86 }, photoStatus: 'not_requested' };
  assert.equal(h.state.reports.length, 0);
  assert.equal(h.state.usage, 0);
  assert.equal(h.state.liveCancels.length, 0, 'hiding BPReader for the native Activity must not cancel it');
  h.completeLive(candidate); h.completeLive(candidate);
  assert.equal(h.state.firstScans, 1);
  assert.equal(h.page.liveScanOpen, false);
  assert.equal(h.state.opens, 0, 'wait until the native Activity returns to BPReader');
  await h.advance(15000);
  assert.equal(h.state.reports.length, 0, 'do not report behind the native scanner');
  h.component.onShow.call(h.page);
  assert.equal(h.state.opens, 0);
  assert.equal(h.page.editorVisible, false);
  assert.equal(h.page.imagePath, '');
  assert.equal(h.page.autoReportSeconds, 10);
  await h.advance(9000);
  assert.equal(h.state.reports.length, 0);
  await h.advance(1000);
  assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '134', lowPressure: '89', heartrate: '86' });
  await h.advance(60000);
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.state.opens, 0);
  assert.equal(h.state.usage, 1);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
  const audit = [...h.storage].find(([key]) => key.startsWith('bp_reader_reviews:'))[1][0];
  assert.equal(audit.corrected, false);
  assert.equal(audit.source, 'live');
  assert.equal(audit.candidate.readings.systolic, 134);
  assert.equal(audit.final.systolic, 134);
});

test('automatic live entry waits for both page and plugin readiness, and cancellation never reopens it', async () => {
  for (const versionFirst of [true, false]) {
    const h = setup({ query: { scan: 'live' }, versionDeferred: true });
    h.component.onShow.call(h.page);
    if (versionFirst) h.state.respondVersion();
    await flush();
    assert.equal(h.state.liveScans.length, 0);
    h.component.onReady.call(h.page);
    if (!versionFirst) {
      await flush();
      assert.equal(h.state.liveScans.length, 0);
      h.state.respondVersion();
    }
    await flush();
    assert.equal(h.state.liveScans.length, 1);
    h.component.onHide.call(h.page);
    h.completeLive({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
    h.component.onShow.call(h.page);
    h.state.respondVersion();
    await flush();
    assert.equal(h.state.liveScans.length, 1);
    assert.equal(h.page.busy, false);
    assert.equal(h.state.pageNavigations.length, 0);
    assert.equal(h.state.reports.length, 0);
  }
});

test('ordinary BPReader entry does not auto-scan, and delayed plugin callbacks cannot open an unloaded page', async () => {
  const ordinary = setup();
  ordinary.component.onShow.call(ordinary.page); ordinary.component.onReady.call(ordinary.page);
  await flush();
  assert.equal(ordinary.state.liveScans.length, 0);
  const departed = setup({ query: { scan: 'live' }, versionDeferred: true });
  departed.component.onReady.call(departed.page);
  departed.component.onUnload.call(departed.page);
  departed.state.respondVersion();
  await flush();
  assert.equal(departed.state.liveScans.length, 0);
});

test('editing a live result pauses automatic upload and manual submission preserves the corrections', async () => {
  const h = setup(); await h.recognizeSource('live');
  await h.advance(9000);
  const staleTick = h.timers.get(h.page._autoReportTimer).callback;
  h.page.openEditor();
  assert.equal(h.page.autoReportSeconds, 0);
  h.page.form.systolic = '130';
  h.completeLive(); staleTick();
  await h.advance(60000);
  assert.equal(h.state.reports.length, 0);
  await h.page.confirmReadings();
  assert.equal(h.state.reports[0].slaveData.highPressure, '130');
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
  const audit = [...h.storage].find(([key]) => key.startsWith('bp_reader_reviews:'))[1][0];
  assert.equal(audit.corrected, true);
  assert.equal(audit.source, 'live');
});

test('native live entry requires runtime capability and accepts newer plugins with the same recognition core', async () => {
  for (const unsupported of ['old-version', 'missing-start', 'missing-cancel']) {
    const h = setup();
    if (unsupported === 'old-version') h.page.pluginVersionInfo = { pluginVersion: '1.1.0', sdkVersion: '1.1.0' };
    if (unsupported === 'missing-start') delete h.page._bpPlugin.startLiveScan;
    if (unsupported === 'missing-cancel') delete h.page._bpPlugin.cancelLiveScan;
    await h.page.openLiveScan();
    assert.equal(h.state.pageNavigations.length, 0);
    assert.equal(h.state.liveScans.length, 0);
    assert.match(h.page.errorMessage, /1\.1\.2/);
  }
  const h = setup();
  h.page.pluginVersionInfo = { pluginVersion: '1.1.3', sdkVersion: '1.1.0', nativeLiveScan: true };
  await h.page.openLiveScan();
  assert.equal(h.state.liveScans.length, 1);
  assert.equal(h.state.pageNavigations.length, 0);
});

test('unknown units at the threshold or on different sides of it still require confirmation', async () => {
  for (const [systolic, diastolic] of [[30, 20], [40, 30], [120, 20]]) {
  const h = setup();
  h.storage.set('Blood', 1);
  await h.page.openLiveScan();
  h.component.onHide.call(h.page);
  h.completeLive({
    captureId: 'capture-native', phase: 'complete', recognitionStatus: 'recognized',
    readings: { systolic, diastolic, pulse: 86 }, unit: null, unitStatus: 'unknown', photoStatus: 'not_requested'
  });
  h.component.onShow.call(h.page);
  assert.equal(h.page.imagePath, '');
  assert.equal(h.page.form.unit, '');
  assert.equal(h.page.photoStatusMessage, '');
  assert.equal(h.page.editorVisible, false);
  assert.equal(h.page.autoReportSeconds, 0);
  await h.advance(60000);
  assert.equal(h.state.opens, 0);
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 0);
  h.page.confirmSourceUnit('mmHg');
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.state.reports[0].slaveData.highPressure, String(systolic));
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
  }
});

for (const sample of [
  { name: 'detected kPa', unit: 'kPa', systolic: 17.33, diastolic: 10.66, high: '130', low: '80', expected: 'kPa' },
  { name: 'detected mmHg below 30', unit: 'mmHg', systolic: 25, diastolic: 15, high: '25', low: '15', expected: 'mmHg' },
  { name: 'detected kPa above 30', unit: 'kPa', systolic: 40, diastolic: 35, high: '300', low: '263', expected: 'kPa' },
  { name: 'unknown unit below 30', unit: null, systolic: '17.33', diastolic: '10.66', high: '130', low: '80', expected: 'kPa' },
  { name: 'unknown unit above 30', unit: null, systolic: '134', diastolic: '89', high: '134', low: '89', expected: 'mmHg' }
]) {
  test(`live ${sample.name}: chooses the original unit, auto-reports once after 10 seconds and returns home`, async () => {
    for (const setting of [0, 1]) {
      const h = setup(); h.storage.set('Blood', setting);
      await h.recognizeSource('live', {
        unit: sample.unit, unitStatus: sample.unit ? 'recognized' : 'unknown', unitSource: sample.unit ? 'image_text' : null,
        readings: { systolic: sample.systolic, diastolic: sample.diastolic, pulse: 70 }
      });
      assert.equal(h.page.form.unit, sample.expected);
      assert.equal(h.page.form.systolic, String(sample.systolic), 'only convert at upload, not when interpreting raw digits');
      assert.equal(h.page.unitSource, sample.unit ? 'image_text' : 'readings_threshold');
      assert.equal(h.page.sourceUnitConfirmed, !!sample.unit);
      assert.equal(h.page.canUseReadingUnit, true);
      assert.equal(h.page.autoReportSeconds, 10);
      assert.equal(h.page.editorVisible, false);
      await h.advance(9000);
      assert.equal(h.state.reports.length, 0);
      await h.advance(1000);
      assert.deepEqual(h.state.reports[0].slaveData, { highPressure: sample.high, lowPressure: sample.low, heartrate: '70' });
      await h.advance(60000);
      assert.equal(h.state.reports.length, 1);
      assert.equal(h.state.opens, 0);
      assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
      const audit = [...h.storage].find(([key]) => key.startsWith('bp_reader_reviews:'))[1][0];
      assert.equal(audit.candidate.unitSource, sample.unit ? 'image_text' : 'readings_threshold');
    }
  });
}

test('editing an inferred live unit pauses the countdown and retains the raw digits for explicit confirmation', async () => {
  const h = setup();
  await h.recognizeSource('live', { unit: null, unitStatus: 'unknown', unitSource: null,
    readings: { systolic: 25, diastolic: 15, pulse: 70 } });
  assert.equal(h.page.form.unit, 'kPa');
  h.page.openEditor(); h.page.confirmSourceUnit('mmHg');
  h.page.closeEditor(); h.page.openEditor();
  assert.equal(h.page.form.unit, 'mmHg', 'reopening must preserve the manually confirmed unit');
  assert.equal(h.page.form.systolic, '25');
  await h.advance(60000);
  assert.equal(h.state.reports.length, 0);
  await h.page.confirmReadings();
  assert.equal(h.state.reports[0].slaveData.highPressure, '25');
});

for (const sourceType of ['camera', 'live']) {
  test(`${sourceType}: review defaults unknown units from the original readings and preserves detected units`, async () => {
    for (const sample of [
      { unit: null, systolic: 17.33, diastolic: 10.66, expected: 'kPa', high: '130', low: '80', setting: 0 },
      { unit: null, systolic: 134, diastolic: 89, expected: 'mmHg', high: '134', low: '89', setting: 1 },
      { unit: 'mmHg', systolic: 25, diastolic: 15, expected: 'mmHg', high: '25', low: '15', setting: 1 },
      { unit: 'kPa', systolic: 40, diastolic: 35, expected: 'kPa', high: '300', low: '263', setting: 0 }
    ]) {
      const h = setup(); h.storage.set('Blood', sample.setting);
      await h.recognizeSource(sourceType, {
        unit: sample.unit, unitStatus: sample.unit ? 'recognized' : 'unknown', unitSource: sample.unit ? 'image_text' : null,
        readings: { systolic: sample.systolic, diastolic: sample.diastolic, pulse: 70 }
      });
      h.page.openEditor();
      assert.equal(h.page.form.unit, sample.expected);
      assert.equal(h.page.readings.unit, sample.expected);
      assert.equal(h.page.form.systolic, String(sample.systolic));
      assert.equal(h.page.form.diastolic, String(sample.diastolic));
      assert.equal(h.page.autoReportSeconds, 0);
      await h.advance(20000);
      assert.equal(h.state.reports.length, 0);
      await h.page.confirmReadings();
      assert.deepEqual(h.state.reports[0].slaveData, { highPressure: sample.high, lowPressure: sample.low, heartrate: '70' });
      assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
    }
  });
}

for (const sourceType of ['camera', 'live']) {
  test(`${sourceType}: default mmHg switches to kPa and back while upload retains the original mmHg readings`, async () => {
    for (const switchBack of [false, true]) {
      const h = setup();
      await h.recognizeSource(sourceType, { unit: null, unitStatus: 'unknown', unitSource: null,
        readings: { systolic: 120, diastolic: 80, pulse: 70 } });
      h.page.openEditor();
      assert.equal(h.page.form.unit, 'mmHg');
      assert.equal(h.page.sourceUnitConfirmed, false);
      h.page.setUnit('kPa');
      assert.equal(h.page.form.unit, 'kPa');
      assert.equal(h.page.form.systolic, '16.00');
      assert.equal(h.page.form.diastolic, '10.67');
      assert.equal(h.page.readings.unit, 'mmHg');
      if (switchBack) {
        h.page.setUnit('mmHg');
        assert.equal(h.page.form.systolic, '120');
        assert.equal(h.page.form.diastolic, '80');
      }
      assert.equal(h.page.form.pulse, '70');
      await h.advance(20000);
      assert.equal(h.state.reports.length, 0);
      await h.page.confirmReadings();
      assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '120', lowPressure: '80', heartrate: '70' });
      assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
    }
  });

  test(`${sourceType}: default kPa switches to mmHg and back without converting upload twice`, async () => {
    for (const switchBack of [false, true]) {
      const h = setup();
      await h.recognizeSource(sourceType, { unit: null, unitStatus: 'unknown', unitSource: null,
        readings: { systolic: 17.33, diastolic: 10.66, pulse: 70 } });
      h.page.openEditor();
      assert.equal(h.page.form.unit, 'kPa');
      assert.equal(h.page.sourceUnitConfirmed, false);
      h.page.setUnit('mmHg');
      assert.equal(h.page.form.unit, 'mmHg');
      assert.equal(h.page.form.systolic, '130');
      assert.equal(h.page.form.diastolic, '80');
      assert.equal(h.page.readings.unit, 'kPa');
      if (switchBack) {
        h.page.setUnit('kPa');
        assert.equal(h.page.form.systolic, '17.33');
        assert.equal(h.page.form.diastolic, '10.67');
      }
      assert.equal(h.page.form.pulse, '70');
      await h.page.confirmReadings();
      assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '130', lowPressure: '80', heartrate: '70' });
    }
  });
}

test('editing converted display values uploads the edits instead of the cached original pressures', async () => {
  const h = setup();
  await h.recognizeSource('live', { unit: null, unitStatus: 'unknown', unitSource: null });
  h.page.openEditor(); h.page.setUnit('kPa');
  h.page.form.systolic = '17.33'; h.page.form.diastolic = '10.66';
  await h.page.confirmReadings();
  assert.deepEqual(h.state.reports[0].slaveData, { highPressure: '130', lowPressure: '80', heartrate: '85' });
});

test('each live scan passes the current App language, with device language only as fallback', async () => {
  const h = setup(); h.state.systemLocale = 'zh-Hans';
  h.page.$i18n = { locale: 'en-US' };
  await h.page.openLiveScan();
  assert.equal(h.state.liveScans.at(-1).options.locale, 'en-US');
  h.completeLive({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
  h.page.$i18n.locale = 'zh-CN';
  await h.page.openLiveScan();
  assert.equal(h.state.liveScans.at(-1).options.locale, 'zh-CN');
  h.completeLive({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
  delete h.page.$i18n;
  h.state.systemLocale = 'en';
  await h.page.openLiveScan();
  assert.equal(h.state.liveScans.at(-1).options.locale, 'en');
});

test('returning while a native task is pending keeps photo entry locked; stale account candidates are discarded', async () => {
  const h = setup();
  await h.page.openLiveScan();
  h.component.onHide.call(h.page); h.component.onShow.call(h.page);
  await h.page.choosePhoto('camera');
  assert.equal(h.state.camera, undefined);
  h.completeLive({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
  assert.equal(h.page.busy, false);
  await h.page.openLiveScan();
  h.storage.set('token', 'another-account');
  h.completeLive();
  assert.equal(h.page.busy, false);
  assert.equal(h.state.opens, 0);
  assert.equal(h.state.reports.length, 0);
});

test('after reporting, native cancellation before or after onShow preserves BPReader without any intermediate page', async () => {
  for (const beforeShow of [true, false]) {
    const h = setup();
    h.recognize(await h.scan());
    await h.advance(10000);
    await h.page.openLiveScan();
    h.component.onHide.call(h.page);
    if (!beforeShow) h.component.onShow.call(h.page);
    h.completeLive({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
    if (beforeShow) h.component.onShow.call(h.page);
    h.completeLive(); // A late success must not turn cancellation into a result.
    assert.equal(h.state.pageNavigations.length, 0);
    assert.equal(h.state.homeNavigations.length, 1);
    assert.equal(h.page.liveScanOpen, false);
    assert.equal(h.page.busy, false);
    assert.equal(h.page.form.systolic, '137');
    assert.equal(h.page.imagePath, '_doc/photo.jpg');
    assert.equal(h.page.errorMessage, '');
    assert.equal(h.state.firstScans, 1, 'only the original photo starts expiry');
    await h.advance(60000);
    assert.equal(h.state.reports.length, 1);
    assert.equal(h.state.opens, 0);
    await h.page.choosePhoto('camera');
    assert.ok(h.state.camera);
  }
});

test('after reporting, native startup and camera failures release BPReader for retry without changing the old result', async () => {
  for (const error of ['throw', 'E_CAMERA', 'E_BUSY']) {
    const h = setup(); h.recognize(await h.scan());
    await h.advance(10000);
    h.state.liveStartFailure = error === 'throw';
    await h.page.openLiveScan();
    if (error !== 'throw') h.completeLive({ recognitionStatus: 'error', errorCode: error });
    assert.equal(h.page.busy, false);
    assert.ok(h.page.errorMessage);
    assert.equal(h.page.form.systolic, '137');
    assert.equal(h.state.opens, 0);
    await h.advance(60000);
    assert.equal(h.state.reports.length, 1);
    h.state.liveStartFailure = false;
    await h.page.openLiveScan();
    assert.equal(h.page.liveScanOpen, true);
    assert.equal(h.state.pageNavigations.length, 0);
  }
});

test('reopening after cancellation ignores old callbacks and accepts a new result after onShow', async () => {
  const h = setup(); await h.page.openLiveScan();
  await h.page.openLiveScan();
  assert.equal(h.state.liveScans.length, 1, 'double taps cannot open two native Activities');
  h.completeLive({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
  await h.page.openLiveScan();
  assert.equal(h.state.liveScans.length, 2);
  h.completeLive({}, 0);
  assert.equal(h.page.liveScanOpen, true);
  assert.equal(h.state.opens, 0);
  h.component.onHide.call(h.page); h.component.onShow.call(h.page);
  h.completeLive(); h.completeLive();
  assert.equal(h.state.opens, 0);
  assert.equal(h.page.autoReportSeconds, 10);
  await h.advance(10000);
  assert.equal(h.state.reports.length, 1);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
  assert.equal(h.state.firstScans, 1);
  assert.equal(h.state.pageNavigations.length, 0);
});

test('unloading BPReader or returning under a changed account cancels native work and discards late results', async () => {
  for (const action of ['unload', 'userid', 'token', 'host']) {
    const h = setup(); await h.page.openLiveScan(); h.component.onHide.call(h.page);
    if (action === 'unload') h.component.onUnload.call(h.page);
    else {
      if (action === 'host') h.page.$url_APP_IP = 'https://other.invalid';
      else h.storage.set(action, 'other');
      h.component.onShow.call(h.page);
    }
    assert.equal(h.state.liveCancels.length, 1);
    assert.equal(h.page.busy, false);
    h.completeLive();
    assert.equal(h.state.opens, 0);
    assert.equal(h.state.firstScans, 0);
    assert.equal(h.state.reports.length, 0);
    assert.equal(h.state.pageNavigations.length, 0);
  }
});
