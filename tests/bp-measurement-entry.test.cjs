const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const now = new Date('2026-10-28T08:45:30+08:00');
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup(bloodUnit = 0) {
  const state = { requests: [], deviceRequests: [], deviceRows: [], navigations: [], toasts: [], opens: 0, closes: 0, refreshes: 0, reports: 0, code: 200 };
  const storage = new Map([['deviceSn', 'original-manual-device'], ['userid', 'account-id'], ['token', 'token'], ['Blood', bloodUnit]]);
  const runtime = vm.createContext({ module: { exports: {} }, ManualBloodPressurePopup: {}, HealthReminderCard: {},
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
      static now() { return now.getTime(); }
    },
    getDeviceTimeZone: () => 'Asia/Shanghai',
    getLocalTimeAllJSON: () => ({ YMDHMS: '2026-10-28 08:45:30' }),
    uni: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      navigateTo: options => state.navigations.push(options),
      showToast: options => state.toasts.push(options)
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../pages/api/bpReaderDevice.js'), 'utf8').replace(/export /g, ''), runtime);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../pages/api/unitls/measurementTime.js'), 'utf8').replace(/^import .*$/gm, '').replace(/export /g, ''), runtime);
  function instance(name, extra = {}) {
    const source = fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/', name + '.vue'), 'utf8')
      .split('<script>')[1].split('</script>')[0]
      .replace(/import[\s\S]*?from\s+'[^']+';?/g, '').replace('export default', 'module.exports =');
    vm.runInContext(source, runtime);
    const component = runtime.module.exports;
    const page = Object.assign({ $t: (key, values = {}) => key.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match) }, extra);
    for (const [name, method] of Object.entries(component.methods)) page[name] = method.bind(page);
    if (component.data) Object.assign(page, component.data.call(page));
    for (const [name, getValue] of Object.entries(component.computed || {})) {
      Object.defineProperty(page, name, { get: () => getValue.call(page) });
    }
    return page;
  }
  const panel = instance('Health_Summary_Panel');
  panel.refreshData = () => { state.refreshes++; };
  panel.$emit = name => { assert.equal(name, 'manual-bp-reported'); state.reports++; };
  const measurement = instance('BPMeasurement', {
    getOpenerEventChannel: () => ({ emit: (name, data) => state.navigations[0].events[name](data) })
  });
  const popup = instance('ManualBloodPressurePopup', {
    $url_APP_IP: 'https://example.invalid', $url_pressure_data: '/pressure',
    $url_jakoblife_fat_scale: '/register', $url_bind_device: '/bind', $url_queryDevices: '/query',
    $post: async (url, data, headers) => {
      if (url.endsWith('/query')) {
        state.deviceRequests.push({ url, data, headers });
        return { code: 200, rows: state.deviceRows };
      }
      if (url.endsWith('/register') || url.endsWith('/bind')) {
        state.deviceRequests.push({ url, data, headers });
        if (url.endsWith('/bind')) state.deviceRows.push({ ...data });
        return { code: 200 };
      }
      state.requests.push({ url, data, headers });
      return { code: state.code };
    },
    $refs: { qs_popup: {
      open: position => { assert.equal(position, 'center'); state.opens++; },
      close: () => { state.closes++; }
    } },
    $emit: (name, data) => { assert.equal(name, 'submitted'); measurement.onManualReported(data); }
  });
  measurement.$refs = { manualInput: popup };
  return { panel, measurement, popup, state, storage };
}

function changeUnitSetting(h, unit) {
  h.storage.set('Blood', unit === 'kPa' ? 1 : 0);
  h.popup.open();
}

test('home camera opens the selection page and manual input opens the existing popup without a photo access check', () => {
  const h = setup();
  h.panel.openBPMeasurement();
  assert.equal(h.state.navigations.length, 1);
  assert.equal(h.state.navigations[0].url, '/pages/tabBar/main/BPMeasurement');
  h.measurement.openManualInput();
  assert.equal(h.state.opens, 1);
  assert.equal(h.state.requests.length, 0);
  assert.equal(h.state.toasts.length, 0);
});

for (const date of ['今天', '2026-10-20']) {
  test(`manual entry retains its request values and date, resets the popup and refreshes home (${date})`, async () => {
    const h = setup();
    h.panel.openBPMeasurement();
    Object.assign(h.popup, { shousuoya: '128', shuzhangya: '82', maibo: '71' });
    if (date !== '今天') h.popup.bindDateChange({ detail: { value: date } });
    h.popup.truesss();
    await flush();
    assert.equal(h.state.requests.length, 1);
    const request = h.state.requests[0];
    assert.equal(request.url, 'https://example.invalid/pressure');
    assert.equal(request.headers.Authorization, 'Bearer token');
    assert.deepEqual(JSON.parse(JSON.stringify(request.data)), {
      deviceSn: h.storage.get('bp_reader_device:https://example.invalid:account-id').deviceSn, slaveSn: '0',
      deviceModel: 'ZK-B872', deviceTypeId: '1',
      slaveData: { lowPressure: '82', highPressure: '128', heartrate: '71' },
      time: Date.parse(`2026-10-${date === '今天' ? 28 : 20}T08:45:30+08:00`) / 1000,
      measurementTs: Date.parse(`2026-10-${date === '今天' ? 28 : 20}T08:45:30+08:00`) / 1000,
      measurementTimezone: 'Asia/Shanghai'
    });
    assert.equal(h.state.closes, 1);
    assert.equal(h.popup.birthday1111, '今天');
    for (const field of ['shousuoya', 'shuzhangya', 'maibo']) assert.equal(h.popup[field], '');
    assert.equal(h.state.refreshes, 1);
    assert.equal(h.state.reports, 1);
    assert.equal(h.state.toasts[0].title, '成功');
  });
}

test('missing manual readings do not submit and a rejected report keeps the popup values for correction', async () => {
  const h = setup();
  h.popup.truesss();
  assert.equal(h.state.requests.length, 0);
  Object.assign(h.popup, { shousuoya: '128', shuzhangya: '82', maibo: '71' });
  h.state.code = 500;
  h.popup.truesss();
  await flush();
  assert.equal(h.state.requests.length, 1);
  assert.equal(h.state.closes, 0);
  assert.equal(h.state.reports, 0);
  assert.equal(h.state.refreshes, 0);
  assert.equal(h.popup.shousuoya, '128');
  assert.equal(h.popup.shuzhangya, '82');
  assert.equal(h.popup.maibo, '71');
  assert.equal(h.state.toasts.at(-1).title, '失败');
});

test('manual kPa entry follows number/string settings and submits converted mmHg values', async () => {
  for (const setting of [1, '1']) {
    const h = setup(setting);
    h.panel.openBPMeasurement();
    h.measurement.openManualInput();
    assert.equal(h.popup.bloodPressureUnit, 'kPa');
    Object.assign(h.popup, { shousuoya: '16', shuzhangya: '10.67', maibo: '71' });
    assert.match(h.popup.uploadPreview, /120 \/ 80 mmHg/);
    h.popup.truesss();
    await flush();
    assert.deepEqual(JSON.parse(JSON.stringify(h.state.requests[0].data.slaveData)), {
      lowPressure: '80', highPressure: '120', heartrate: '71'
    });
    assert.equal(h.state.reports, 1);
    assert.equal(h.popup.convertedPressure, null);
  }
});

test('unit setting changes retain original readings and edits after conversion use the edited values', () => {
  const h = setup();
  Object.assign(h.popup, { shousuoya: '128', shuzhangya: '82', maibo: '71' });
  for (let i = 0; i < 3; i++) {
    changeUnitSetting(h, 'kPa');
    assert.equal(h.popup.shousuoya, '17.07');
    assert.equal(h.popup.shuzhangya, '10.93');
    assert.equal(h.popup.buildReportReadings().upload.systolic, 128);
    changeUnitSetting(h, 'mmHg');
    assert.equal(h.popup.shousuoya, '128');
    assert.equal(h.popup.shuzhangya, '82');
    assert.equal(h.popup.maibo, '71');
  }
  changeUnitSetting(h, 'kPa');
  h.popup.shousuoya = '17.33';
  assert.equal(h.popup.buildReportReadings().upload.systolic, 130);
  changeUnitSetting(h, 'mmHg');
  assert.equal(h.popup.shousuoya, '130');
  assert.equal(h.popup.shuzhangya, '82');
});

test('unit setting changes convert partially entered readings and do not fill empty fields', () => {
  for (const field of ['shousuoya', 'shuzhangya']) {
    const h = setup();
    const other = field === 'shousuoya' ? 'shuzhangya' : 'shousuoya';
    h.popup[field] = '120';
    changeUnitSetting(h, 'kPa');
    assert.equal(h.popup[field], '16.00');
    assert.equal(h.popup[other], '');
    changeUnitSetting(h, 'mmHg');
    assert.equal(h.popup[field], '120');
    assert.equal(h.popup[other], '');
  }
  const h = setup();
  changeUnitSetting(h, 'kPa');
  assert.equal(h.popup.shousuoya, '');
  assert.equal(h.popup.shuzhangya, '');
});

test('each opening follows current settings and converts any saved draft', () => {
  const h = setup(1);
  h.popup.shousuoya = '16';
  h.storage.set('Blood', 0);
  h.popup.open();
  assert.equal(h.popup.bloodPressureUnit, 'mmHg');
  assert.equal(h.popup.shousuoya, '120');
  assert.equal(h.popup.shuzhangya, '');
  h.popup.shousuoya = '';
  h.storage.set('Blood', '1');
  h.popup.open();
  assert.equal(h.popup.bloodPressureUnit, 'kPa');
});

test('invalid manual readings cannot be submitted or reinterpreted after settings change', () => {
  for (const values of [
    { shousuoya: '128.5' }, { shousuoya: 'NaN' }, { shousuoya: '0' },
    { maibo: '70.5' },
    { bloodPressureUnit: 'kPa', shousuoya: '16.123', shuzhangya: '10.67' },
    { bloodPressureUnit: 'kPa', shousuoya: '0.02', shuzhangya: '0.01' },
    { bloodPressureUnit: 'kPa', shousuoya: '0.01', shuzhangya: '10.67' }
  ]) {
    const h = setup();
    Object.assign(h.popup, { shousuoya: '128', shuzhangya: '82', maibo: '71' }, values);
    h.popup.truesss();
    assert.equal(h.state.requests.length, 0);
    assert.equal(h.state.toasts.length, 1);
  }
  const h = setup();
  h.popup.shousuoya = '128.5';
  changeUnitSetting(h, 'kPa');
  assert.equal(h.popup.bloodPressureUnit, 'kPa');
  assert.equal(h.popup.shousuoya, '');
});

test('manual input submits equal or reversed pressures without swapping values, including kPa conversion', async () => {
  for (const [unit, high, low, uploadedHigh, uploadedLow] of [
    ['mmHg', '80', '128', '80', '128'], ['mmHg', '100', '100', '100', '100'],
    ['kPa', '10.67', '17.33', '80', '130'], ['kPa', '10.67', '10.67', '80', '80'],
    ['kPa', '10.68', '10.67', '80', '80']
  ]) {
    const h = setup(unit === 'kPa' ? 1 : 0);
    h.panel.openBPMeasurement();
    h.measurement.openManualInput();
    Object.assign(h.popup, { shousuoya: high, shuzhangya: low, maibo: '71' });
    assert.equal(h.popup.buildReportReadings().error, undefined);
    await h.popup.truesss();
    assert.equal(h.state.requests.length, 1);
    assert.equal(h.state.requests[0].data.slaveData.highPressure, uploadedHigh);
    assert.equal(h.state.requests[0].data.slaveData.lowPressure, uploadedLow);
    assert.equal(h.state.reports, 1);
  }
});

test('manual settings and photo units retain their conversions while photo-only pressure ordering stays enforced', () => {
  const source = fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/BPReader.vue'), 'utf8')
    .split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace('export default', 'module.exports =');
  const runtime = vm.createContext({ module: { exports: {} }, BpLiveScan: {} });
  vm.runInContext(source, runtime);
  const component = runtime.module.exports;
  const reader = { $t: key => key };
  Object.assign(reader, component.data.call(reader));
  for (const [name, method] of Object.entries(component.methods)) reader[name] = method.bind(reader);
  for (const [unit, high, low] of [['mmHg', '128', '82'], ['kPa', '17.33', '10.67'], ['kPa', '40', '20']]) {
    const h = setup(unit === 'kPa' ? 1 : 0);
    h.popup.open();
    Object.assign(h.popup, { shousuoya: high, shuzhangya: low, maibo: '71' });
    reader.form = { unit, systolic: high, diastolic: low, pulse: '71' };
    assert.deepEqual(JSON.parse(JSON.stringify(h.popup.buildReportReadings().upload)),
      JSON.parse(JSON.stringify(reader.buildReportReadings().upload)));
  }
  for (const [unit, high, low] of [['mmHg', '80', '128'], ['mmHg', '100', '100'], ['kPa', '10.67', '17.33']]) {
    reader.form = { unit, systolic: high, diastolic: low, pulse: '71' };
    assert.match(reader.buildReportReadings().error, /收缩压应大于舒张压/);
  }
});
