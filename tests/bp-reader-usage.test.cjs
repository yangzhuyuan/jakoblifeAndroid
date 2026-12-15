const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const purchaseMessage = '请购买设备，可以精确使用AI功能，进行数据分析';

// 原有用例继续覆盖恢复限制后的行为；新增停用用例直接使用生产默认配置。
function setup({ count = 0, devices = [], storage = new Map(), restoreUsageLimit = true } = {}) {
  if (!storage.has('token')) storage.set('token', 'test-token');
  if (!storage.has('userid')) storage.set('userid', 'user-1');
  const state = { count, devices, requests: [], modals: [], toasts: [], homeNavigations: [], camera: 0, album: 0,
    firstScanData: null, firstScanWrites: [], recognitions: [], registrations: [], bindings: [], reports: [], closed: 0, edits: [], events: [], manualEvents: [], commits: [] };
  const uni = {
    getStorageSync: key => storage.has(key) ? storage.get(key) : '',
    setStorageSync: (key, value) => storage.set(key, value),
    setNavigationBarTitle() {}, hideToast() {}, hideKeyboard() {},
    showToast: options => state.toasts.push(options),
    showModal: options => state.modals.push(options),
    switchTab: options => { state.homeNavigations.push(options.url); options.success(); },
    chooseImage: options => { state.album++; state.photoOptions = options; },
    getSystemInfoSync: () => ({ platform: 'android' }),
    requireNativePlugin: () => ({ getVersion() {}, recognize: (options, cb) => state.recognitions.push({ options, cb }) })
  };
  const context = vm.createContext({ module: { exports: {} }, uni, BpLiveScan: {},
    console: { log() {}, warn() {}, error() {} },
    setTimeout: () => 1, clearTimeout() {},
    getLocalTimeAllJSON: () => ({ YMDHMS: '2026-10-27 12:00:00' }),
    plus: {
      camera: { getCamera: () => ({ captureImage: () => { state.camera++; } }) },
      io: { convertLocalFileSystemURL: value => value }
    }
  });
  context.getDeviceTimeZone = () => 'Asia/Shanghai';
  vm.runInContext(read('pages/api/unitls/measurementTime.js').replace(/^import .*$/gm, '').replace(/export /g, ''), context);
  vm.runInContext(read('pages/api/bpReaderExpiry.js').replace(/export /g, ''), context);
  vm.runInContext(read('pages/api/bpReaderDevice.js').replace(/export /g, ''), context);
  vm.runInContext(read('pages/tabBar/main/bp-reader.js').replace(/export /g, ''), context);
  let usageSource = read('pages/api/bpReaderUsage.js');
  if (restoreUsageLimit) usageSource = usageSource.replace(
    /^export const BP_READER_USAGE_LIMIT_ENABLED = false$/m,
    'export const BP_READER_USAGE_LIMIT_ENABLED = true');
  vm.runInContext(usageSource.replace(/^import .*\n/gm, '').replace(/export /g, ''), context);
  vm.runInContext('module.exports = { createBPReaderUsage, BP_READER_USAGE_DATA_TYPE }', context);
  const { createBPReaderUsage, BP_READER_USAGE_DATA_TYPE } = context.module.exports;
  const get = async (url, data, headers) => {
    state.requests.push({ method: 'GET', url, data, headers });
    if (data.dataType === 'BPReaderFirstScan') return { code: 200, rows: state.firstScanData ? [{ data: state.firstScanData }] : [] };
    if (state.usageWait) await state.usageWait;
    if (state.readFailure) throw new Error('offline');
    if (state.readResponse) return state.readResponse;
    return { code: 200, rows: state.count === 0 ? [] : [{ data: '{successCount:' + state.count + '}' }] };
  };
  const post = async (url, data, headers) => {
    assert.match(url, /^https?:\/\//, 'App requests must include the HTTP(S) server address');
    state.requests.push({ method: 'POST', url, data, headers });
    if (url.endsWith('/queryDevices')) {
      if (state.deviceFailure) throw new Error('offline');
      return state.deviceResponse || { code: 200, rows: state.devices };
    }
    if (url.endsWith('/editData') && data.dataType === 'BPReaderFirstScan') {
      state.firstScanWrites.push(data);
      state.firstScanData = data.data;
      return { code: 200 };
    }
    if (url.endsWith('/editData')) {
      state.edits.push(data);
      if (state.saveFailure) return { code: 500 };
      state.count = Number(data.data.match(/successCount:(\d+)/)[1]);
      return { code: 200 };
    }
    if (url.endsWith('/register')) {
      state.registrations.push(data);
      if (state.registrationWait) await state.registrationWait;
      return { code: state.registrationFailure ? 500 : 200 };
    }
    if (url.endsWith('/bind')) {
      state.bindings.push(data);
      if (state.bindingWait) await state.bindingWait;
      if (!state.bindingFailure) state.devices.push({ ...data, deviceTypeId: '10', deviceModelId: '10005' });
      return { code: state.bindingFailure ? 500 : 200 };
    }
    if (url === 'https://test.invalid/pressure') {
      state.reports.push(data);
      if (state.reportWait) await state.reportWait;
      return { code: state.reportFailure ? 500 : 200 };
    }
    throw new Error('Unexpected URL: ' + url);
  };
  const createUsage = (baseUrl = 'https://test.invalid') => createBPReaderUsage({
    baseUrl, get, post, storage: uni
  });
  const script = read('pages/tabBar/main/BPReader.vue').split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '')
    .replace('export default', 'module.exports =');
  vm.runInContext(script, context);
  const component = context.module.exports;
  const page = {
    $t: key => key, $nextTick: fn => fn(),
    $get: get, $post: post, $url_APP_IP: 'https://test.invalid', $url_queryDevices: '/queryDevices',
    $url_pressure_data: '/pressure', $url_jakoblife_fat_scale: '/register', $url_bind_device: '/bind',
    $refs: { editor: { open() {}, close: () => state.closed++ } },
    $store: { commit: (...args) => state.commits.push(args) },
    getOpenerEventChannel: () => ({ emit: (...args) => state.events.push(args) })
  };
  Object.assign(page, component.data.call(page));
  for (const [key, fn] of Object.entries(component.methods)) page[key] = fn.bind(page);
  for (const [key, getValue] of Object.entries(component.computed)) {
    Object.defineProperty(page, key, { get: () => getValue.call(page) });
  }
  component.onLoad.call(page);
  page.form = { systolic: '120', diastolic: '80', pulse: '70', unit: 'mmHg' };
  page.sourceUnitConfirmed = true; // 本组上报用例从用户已核对的表单开始。
  page.imagePath = '_doc/photo.jpg';
  page.preparePhoto = (image, id, onSuccess) => onSuccess(image);
  function createManualInput() {
    const source = read('pages/tabBar/main/ManualBloodPressurePopup.vue').split('<script>')[1].split('</script>')[0]
      .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace('export default', 'return');
    const manual = vm.runInContext('(function() {' + source + '\n})()', context);
    const popup = {
      $t: key => key, $post: post, $url_APP_IP: page.$url_APP_IP,
      $url_pressure_data: '/pressure', $url_jakoblife_fat_scale: '/register',
      $url_bind_device: '/bind', $url_queryDevices: '/queryDevices',
      $refs: { qs_popup: { open() {}, close() {} } },
      $emit: (...args) => state.manualEvents.push(args)
    };
    Object.assign(popup, manual.data.call(popup));
    for (const [key, fn] of Object.entries(manual.methods)) popup[key] = fn.bind(popup);
    Object.assign(popup, { shousuoya: '120', shuzhangya: '80', maibo: '70' });
    return popup;
  }
  return { page, component, state, storage, createUsage, createManualInput, dataType: BP_READER_USAGE_DATA_TYPE };
}

test('quota is temporarily disabled by default: exhausted accounts can take photos, select photos, retry and report', async () => {
  for (const count of [14, 15, 30]) {
    const h = setup({ count, restoreUsageLimit: false });
    const usageKey = 'bp_reader_usage:https://test.invalid:user-1';
    h.storage.set(usageKey, { successCount: count });
    h.state.readFailure = true;
    h.state.saveFailure = true;
    await h.page.choosePhoto('camera');
    assert.equal(h.state.camera, 1);
    h.page.choosing = false; // 模拟关闭相机后改选相册。
    await h.page.choosePhoto('album');
    assert.equal(h.state.album, 1);
    h.state.photoOptions.complete();
    await h.page.recognizePhoto();
    const scan = h.state.recognitions[0];
    scan.cb({ requestId: scan.options.requestId, recognitionStatus: 'failed', phase: 'complete' });
    await h.page.recognizePhoto();
    assert.equal(h.state.recognitions.length, 2);
    h.page.form = { systolic: '120', diastolic: '80', pulse: '70', unit: 'mmHg' };
    h.page.sourceUnitConfirmed = true;
    h.page.recognizing = false;
    await h.page.confirmReadings();
    await h.page.confirmReadings();
    assert.equal(h.state.reports.length, 1);
    assert.equal(h.page.reported, true);
    assert.equal(h.page.submitting, false);
    assert.equal(h.state.toasts.at(-1).title, '上报成功');
    assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
    assert.equal(h.state.events[0][0], 'bpReaderReported');
    assert.equal(h.state.count, count);
    assert.equal(h.storage.get(usageKey).successCount, count);
    assert.equal(h.state.requests.some(r => r.data.dataType === h.dataType), false);
    assert.equal(h.state.modals.length, 0);
  }
});

test('disabled quota still rejects stale accounts and prevents photo selection after leaving', async () => {
  for (const action of ['switch', 'logout', 'leave']) {
    const h = setup({ count: 15, restoreUsageLimit: false });
    if (action === 'switch') h.storage.set('userid', 'other-user');
    if (action === 'logout') h.storage.delete('token');
    if (action === 'leave') h.component.onUnload.call(h.page);
    await h.page.choosePhoto('camera');
    assert.equal(h.state.camera, 0);
    assert.equal(h.state.modals.length, 0);
  }
});

test('manual input neither checks nor changes photo quota, including after all 15 uses are exhausted', async () => {
  for (const count of [0, 14, 15]) {
    const h = setup({ count });
    const usageKey = 'bp_reader_usage:https://test.invalid:user-1';
    h.storage.set(usageKey, { successCount: count });
    h.state.readFailure = true; // 拍照次数接口不可用也不影响手动录入。
    const manual = h.createManualInput();
    await manual.truesss();
    assert.equal(h.state.reports.length, 1);
    assert.equal(h.state.manualEvents[0][0], 'submitted');
    assert.equal(h.state.count, count);
    assert.equal(h.storage.get(usageKey).successCount, count);
    assert.equal(h.state.requests.some(r => r.data.dataType === h.dataType), false);
    assert.equal(h.state.edits.length, 0);
    assert.equal(h.state.firstScanWrites.length, 0);
    assert.equal(h.state.modals.length, 0);
  }
});

test('manual and photo share a third-party SN with a bound watch, but only the photo report consumes quota', async () => {
  const h = setup({ count: 14, devices: [{ deviceTypeId: '13', deviceModelId: '30000', deviceSn: 'real-watch' }] });
  await h.createManualInput().truesss();
  await h.createManualInput().truesss();
  assert.equal(h.state.count, 14);
  assert.equal(h.state.edits.length, 0);

  await h.page.confirmReadings();
  assert.equal(h.state.count, 15);
  assert.equal(h.state.edits.length, 1);
  assert.equal(h.state.modals.length, 0);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);

  await h.createManualInput().truesss();
  assert.equal(h.state.reports.length, 4);
  assert.equal(h.state.manualEvents.length, 3);
  assert.equal(h.state.events[0][0], 'bpReaderReported');
  const deviceSn = h.state.reports[0].deviceSn;
  assert.match(deviceSn, /^10005\d{11}CARM$/);
  assert.equal(h.state.reports.every(report => report.deviceSn === deviceSn), true);
  assert.equal(h.state.count, 15);
  assert.equal(h.state.edits.length, 1);
  assert.equal(h.state.modals.length, 0);
});

test('15 successful unbound reports persist with a new, matching dataType and survive reopening', async () => {
  const h = setup();
  const usage = h.createUsage();
  for (let i = 1; i <= 15; i++) {
    const access = await usage.check();
    assert.equal(access.allowed, true);
    assert.equal((await usage.recordSuccess()).limitReached, i === 15);
    assert.equal(h.state.count, i);
  }
  assert.equal((await h.createUsage().check()).allowed, false);
  assert.equal(h.state.edits.length, 15);
  assert.notEqual(h.dataType, 'Unitdata');
  for (const request of h.state.requests.filter(r => /\/data\//.test(r.url))) {
    assert.equal(request.data.dataType, h.dataType);
    assert.equal(request.headers.Authorization, 'Bearer test-token');
  }
});

for (const device of [
  { deviceTypeId: '10', deviceModelId: '10005', mac: null, online: false },
  { deviceTypeId: 13, deviceModelId: '30000', online: false },
  { deviceTypeId: '13', deviceModelId: '30001' },
  { deviceModelId: '10006' }, { deviceModelId: 30001 }
]) {
  test(`bound BP monitor/watch still counts successful photo uploads and enforces quota: ${JSON.stringify(device)}`, async () => {
    for (const count of [0, 14]) {
      const h = setup({ count, devices: [device] });
      await h.page.confirmReadings();
      assert.equal(h.state.reports.length, 1);
      assert.match(h.state.reports[0].deviceSn, /^10005\d{11}CARM$/);
      assert.equal(h.state.count, count + 1);
      assert.equal(h.state.edits.length, 1);
      assert.equal(h.state.requests.some(r => r.method === 'GET' && r.data.dataType === h.dataType), true);
      if (count === 14) {
        for (const action of [() => h.page.choosePhoto('camera'), () => h.page.choosePhoto('album'), () => h.page.recognizePhoto()]) {
          await action();
          h.state.modals.at(-1).complete();
        }
        assert.equal(h.state.camera + h.state.album + h.state.recognitions.length, 0);
        assert.equal(h.state.modals.length, 3);
      }
    }
  });
}

test('a scale or unrelated device does not remove the restriction', async () => {
  for (const device of [{ deviceTypeId: '11', deviceModelId: '20000' }, { deviceTypeId: '12' }, {}]) {
    const h = setup({ count: 15, devices: [device] });
    await h.page.choosePhoto('album');
    assert.equal(h.state.album, 0);
    assert.equal(h.state.modals[0].content, purchaseMessage);
  }
});

test('15th successful report returns home; subsequent camera, album, and retry requests remain blocked', async () => {
  const h = setup({ count: 14 });
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.state.count, 15);
  assert.equal(h.page.reported, true);
  assert.equal(h.page.submitting, false);
  assert.equal(h.state.events[0][0], 'bpReaderReported');
  assert.equal(h.storage.get('highPressure'), '120');
  assert.equal(h.state.closed, 1);
  assert.equal(h.state.modals.length, 0);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
  for (const action of [() => h.page.choosePhoto('camera'), () => h.page.choosePhoto('album'), () => h.page.recognizePhoto()]) {
    await action();
    h.state.modals.at(-1).complete();
  }
  assert.equal(h.state.modals.length, 3);
  assert.equal(h.state.modals[0].content, purchaseMessage);
  assert.equal(h.state.modals[0].showCancel, false);
  assert.equal(h.state.modals[0].confirmText, '确定');
  assert.equal(h.state.camera + h.state.album + h.state.recognitions.length, 0);
  assert.equal(h.state.edits.length, 1);
});

test('unsuccessful report does not consume a use; retry counts exactly once', async () => {
  const h = setup({ count: 14 });
  h.state.reportFailure = true;
  await h.page.confirmReadings();
  assert.equal(h.state.count, 14);
  assert.equal(h.state.edits.length, 0);
  assert.equal(h.page.reported, false);
  assert.equal(h.page.submitting, false);
  assert.equal(h.state.homeNavigations.length, 0);
  h.state.reportFailure = false;
  await h.page.confirmReadings();
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 2);
  assert.equal(h.state.edits.length, 1);
  assert.equal(h.state.count, 15);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
});

test('recognition alone, recognition failure, and invalid values do not consume a use', async () => {
  const h = setup({ count: 14 });
  await h.page.recognizePhoto();
  const recognition = h.state.recognitions[0];
  recognition.cb({ requestId: recognition.options.requestId, recognitionStatus: 'failed', phase: 'complete' });
  assert.equal(h.state.count, 14);
  assert.equal(h.state.edits.length, 0);
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 0);
});

test('double taps during access checking or submission do not start duplicate work', async () => {
  const h = setup({ count: 14 });
  let release;
  h.state.reportWait = new Promise(resolve => { release = resolve; });
  const first = h.page.confirmReadings();
  await h.page.confirmReadings();
  await h.page.choosePhoto('album');
  release();
  await first;
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.state.edits.length, 1);
  assert.equal(h.state.album, 0);
});

test('binding and unbinding other devices do not unlock an exhausted account', async () => {
  const h = setup({ count: 15 });
  await h.page.choosePhoto('album');
  h.state.modals[0].complete();
  h.state.devices = [{ deviceTypeId: '13', deviceModelId: '30001' }];
  await h.page.choosePhoto('album');
  assert.equal(h.state.album, 0);
  h.state.modals.at(-1).complete();
  h.state.devices = [];
  await h.page.choosePhoto('camera');
  assert.equal(h.state.camera, 0);
  assert.equal(h.state.modals.length, 3);
});

test('failed quota save preserves a successful report and the limit across page recreation', async () => {
  const h = setup({ count: 14 });
  h.state.saveFailure = true;
  await h.page.confirmReadings();
  assert.equal(h.page.reported, true);
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.state.events.length, 1);
  assert.equal(h.state.modals.length, 0);
  assert.deepEqual(h.state.homeNavigations, ['/pages/tabBar/main/Main']);
  assert.equal((await h.createUsage().check()).allowed, false);
  assert.equal(h.state.count, 14);
  h.state.saveFailure = false;
  assert.equal((await h.createUsage().check()).allowed, false);
  assert.equal(h.state.count, 15);
});

test('pending count below the limit must sync before another use; never re-upload blood pressure', async () => {
  const h = setup({ count: 3 });
  h.state.saveFailure = true;
  await h.page.confirmReadings();
  assert.equal(h.page.reported, true);
  assert.equal(h.state.modals.length, 0);
  assert.match(h.state.toasts.at(-1).title, /上报成功/);
  await h.page.choosePhoto('album');
  assert.equal(h.state.album, 0);
  assert.equal(h.state.reports.length, 1);
  h.state.saveFailure = false;
  await h.page.choosePhoto('album');
  assert.equal(h.state.count, 4);
  assert.equal(h.state.album, 1);
});

test('network errors and malformed remote counts neither reset quota nor show a purchase prompt', async () => {
  for (const flags of [
    { readFailure: true },
    { readResponse: { code: 500, rows: [] } }, { readResponse: { code: 200 } },
    { readResponse: { code: 200, rows: [{ data: 'broken' }] } },
    { readResponse: { code: 200, rows: [{ data: '{successCount:-1}' }] } }
  ]) {
    const h = setup();
    Object.assign(h.state, flags);
    await h.page.choosePhoto('camera');
    assert.equal(h.state.camera, 0);
    assert.equal(h.state.modals.length, 0);
    assert.equal(h.state.edits.length, 0);
    assert.equal(h.page.busy, false);
    assert.match(h.state.toasts[0].title, /请检查网络后重试/);
  }
});

test('quota checks do not query devices; third-party device lookup failure still prevents uploads', async () => {
  for (const flags of [{ deviceFailure: true }, { deviceResponse: { code: 500, rows: [] } }]) {
    const h = setup({ count: 3 });
    Object.assign(h.state, flags);
    assert.equal((await h.createUsage().check()).allowed, true);
    assert.equal(h.state.requests.some(r => r.url.endsWith('/queryDevices')), false);
    await h.page.confirmReadings();
    assert.equal(h.state.reports.length, 0);
    assert.equal(h.state.count, 3);
    assert.equal(h.state.edits.length, 0);
    assert.match(h.page.formError, /上报失败/);
  }
});

test('remote usage accepts the API string format, JSON, array and object variants', async () => {
  for (const data of ['{successCount:15}', '{"successCount":15}', '[{"successCount":15}]', { successCount: 15 }]) {
    const h = setup();
    h.state.readResponse = { code: 200, rows: [{ data }] };
    assert.equal((await h.createUsage().check()).allowed, false);
  }
});

test('local count is isolated by account and API host, while stale requests cannot open the camera', async () => {
  const h = setup({ count: 14 });
  h.state.saveFailure = true;
  await h.page.confirmReadings();
  h.state.count = 0;
  h.state.saveFailure = false;
  assert.equal((await h.createUsage('https://other.invalid').check()).allowed, true);
  h.storage.set('userid', 'user-2');
  h.storage.set('token', 'other-token');
  assert.equal((await h.createUsage().check()).allowed, true);
  await h.page.choosePhoto('camera');
  assert.equal(h.state.camera, 0);
});

test('leaving during access check prevents photo selection', async () => {
  const h = setup();
  let release;
  h.state.usageWait = new Promise(resolve => { release = resolve; });
  const selection = h.page.choosePhoto('camera');
  h.component.onUnload.call(h.page);
  release();
  await selection;
  assert.equal(h.state.camera, 0);
});

test('new prompts resolve in Chinese and English', () => {
  const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'module.exports ='),
    { module: { exports: {} } });
  for (const key of [purchaseMessage, '无法检查设备绑定或识别次数，请检查网络后重试。',
    '上报成功，识别次数待同步，请联网后重试。', '温馨提示', '确定']) {
    assert.equal(typeof messages['zh-CN'][key], 'string');
    assert.equal(typeof messages['en-US'][key], 'string');
    assert.ok(!/[\u4e00-\u9fff]/.test(messages['en-US'][key]));
  }
  assert.equal(messages['zh-CN'][purchaseMessage], purchaseMessage);
});


test('first scan starts on actual recognition, including bound accounts, without consuming report quota', async () => {
  for (const devices of [[], [{ deviceTypeId: '10' }]]) {
    const h = setup({ devices });
    assert.equal(h.state.firstScanWrites.length, 0);
    const beforeScan = Math.floor(Date.now() / 1000);
    await h.page.recognizePhoto();
    await h.page._firstScanSyncPromise;
    assert.equal(h.state.firstScanWrites.length, 1);
    assert.equal(h.state.firstScanWrites[0].dataType, 'BPReaderFirstScan');
    const firstData = h.state.firstScanData;
    const firstScanAt = Number(firstData.match(/firstScanAt:(\d+)/)[1]);
    assert.ok(firstScanAt >= beforeScan && firstScanAt <= Math.floor(Date.now() / 1000),
      'actual recognition uploads the phone clock in seconds');
    const scan = h.state.recognitions[0];
    scan.cb({ requestId: scan.options.requestId, recognitionStatus: 'failed', phase: 'complete' });
    await h.page.recognizePhoto();
    await h.page._firstScanSyncPromise;
    assert.equal(h.state.firstScanData, firstData);
    assert.equal(h.state.firstScanWrites.length, 1);
    assert.equal(h.state.count, 0);
    assert.equal(h.state.reports.length, 0);
    assert.equal(h.state.registrations.length, 0);
  }
});

test('opening the reader, cancelling photo selection, invalid images and native invocation errors do not start expiry', async () => {
  const h = setup();
  await h.page.choosePhoto('album');
  assert.equal(h.state.firstScanWrites.length, 0);
  h.state.photoOptions.fail({ errMsg: 'chooseImage:fail cancel' });
  assert.equal(h.state.firstScanWrites.length, 0);
  h.page.preparePhoto = (path, id, success, failure) => failure('Invalid photo');
  await h.page.recognizePhoto();
  assert.equal(h.state.recognitions.length, 0);
  assert.equal(h.state.firstScanWrites.length, 0);
  h.page.preparePhoto = (path, id, success) => success(path);
  h.page._bpPlugin.recognize = () => { throw new Error('Native call failed'); };
  await h.page.recognizePhoto();
  assert.equal(h.state.firstScanWrites.length, 0);
});

test('first report waits for registration and subsequent reports reuse the registered SN across page recreation', async () => {
  const h = setup();
  let release;
  h.state.registrationWait = new Promise(resolve => { release = resolve; });
  const submitting = h.page.confirmReadings();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.state.registrations.length, 1);
  assert.equal(h.state.reports.length, 0);
  await h.page.confirmReadings();
  assert.equal(h.state.registrations.length, 1);
  release();
  await submitting;
  const device = h.state.registrations[0];
  assert.match(device.deviceSn, /^10005\d{11}CARM$/);
  assert.match(device.mac, /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/);
  assert.equal(device.deviceTypeId, '1');
  assert.equal(Object.keys(device.slaveData).length, 0);
  assert.ok(Math.abs(device.time - Date.now() / 1000) < 5);
  assert.equal(h.state.reports[0].deviceSn, device.deviceSn);
  assert.equal(h.state.bindings[0].deviceSn, device.deviceSn);
  const h2 = setup({ storage: h.storage, count: 1, devices: h.state.devices });
  await h2.page.confirmReadings();
  assert.equal(h2.state.registrations.length, 0);
  assert.equal(h2.state.bindings.length, 0);
  assert.equal(h2.state.reports[0].deviceSn, device.deviceSn);
  assert.equal(h2.state.count, 2);
});

test('registration failure blocks reporting and quota consumption; retry keeps the original identifiers', async () => {
  const h = setup({ count: 14 });
  h.state.registrationFailure = true;
  await h.page.confirmReadings();
  assert.equal(h.state.reports.length, 0);
  assert.equal(h.state.count, 14);
  assert.equal(h.page.submitting, false);
  assert.equal(h.page.reported, false);
  assert.match(h.page.formError, /上报失败/);
  const original = h.state.registrations[0];
  const h2 = setup({ storage: h.storage, count: 14 });
  await h2.page.confirmReadings();
  assert.equal(h2.state.registrations[0].deviceSn, original.deviceSn);
  assert.equal(h2.state.registrations[0].mac, original.mac);
  assert.equal(h2.state.reports[0].deviceSn, original.deviceSn);
  assert.equal(h2.state.count, 15);
});

test('blood pressure report failure does not register the device again on retry', async () => {
  const h = setup();
  h.state.reportFailure = true;
  await h.page.confirmReadings();
  h.state.reportFailure = false;
  await h.page.confirmReadings();
  assert.equal(h.state.registrations.length, 1);
  assert.equal(h.state.reports.length, 2);
  assert.equal(h.state.reports[0].deviceSn, h.state.reports[1].deviceSn);
  assert.equal(h.state.count, 1);
});

test('the synthetic device never unlocks quota even when the API classifies its SN as a BP monitor', async () => {
  const h = setup({ count: 14 });
  await h.page.confirmReadings();
  const deviceSn = h.state.reports[0].deviceSn;
  for (const row of [{ deviceTypeId: '2', deviceSn }, { deviceTypeId: '10', deviceSn },
    { deviceTypeId: '13', deviceSn }, { deviceModelId: '10005', deviceSn }]) {
    h.state.devices = [row];
    assert.equal((await h.createUsage().check()).allowed, false);
  }
  h.state.devices.push({ deviceTypeId: '10', deviceSn: 'real-monitor' });
  assert.equal((await h.createUsage().check()).allowed, false);
});

test('account switch or leaving while registering prevents the pending blood pressure report', async () => {
  for (const action of ['switch', 'logout', 'leave']) {
    const h = setup();
    let release;
    h.state.registrationWait = new Promise(resolve => { release = resolve; });
    const submitting = h.page.confirmReadings();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.state.registrations.length, 1);
    if (action === 'switch') {
      h.storage.set('userid', 'another-account');
      h.storage.set('token', 'another-token');
    } else if (action === 'logout') h.storage.clear();
    else h.component.onUnload.call(h.page);
    release();
    await submitting;
    assert.equal(h.state.reports.length, 0);
    assert.equal(h.state.edits.length, 0);
    if (action === 'logout') assert.equal(h.storage.size, 0);
  }
});
