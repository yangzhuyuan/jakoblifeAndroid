const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const cacheKey = 'bp_reader_device:https://test.invalid:user-1';
const thirdParty = '1000512345678901CARM';

function setup() {
  const storage = new Map([['userid', 'user-1'], ['token', 'token-1'], ['deviceSn', 'physical-device']]);
  const state = { requests: [], nativeRequests: [], toasts: [], modals: [], rows: [], bindCode: 200, unbindCode: 200, events: [] };
  const uni = {
    getStorageSync: key => storage.get(key) || '',
    setStorageSync: (key, value) => storage.set(key, JSON.parse(JSON.stringify(value))),
    clearStorageSync: () => storage.clear(),
    $emit: (...args) => state.events.push(args),
    setNavigationBarTitle() {}, getLocale: () => 'zh-Hans', closeBluetoothAdapter() {},
    showToast: value => state.toasts.push(value), showModal: value => state.modals.push(value),
    request: value => state.nativeRequests.push(value)
  };
  const runtime = vm.createContext({ module: { exports: {} }, uni,
    console: { log() {}, error() {}, warn() {} }, setTimeout: () => 1, clearTimeout() {},
    Vue: { prototype: { $globalTimers: {} } }, BluetoothManager: class {},
    mapMutations: () => ({}), mapState: () => ({}), ManualBloodPressurePopup: {},
    getDeviceBindingContext: () => ({}),
    getLocalTimeAllJSON: () => ({ YMDHMS: '2026-10-28 12:00:00' })
  });
  runtime.getDeviceTimeZone = () => 'Asia/Shanghai';
  vm.runInContext(read('pages/api/unitls/measurementTime.js').replace(/^import .*$/gm, '').replace(/export /g, ''), runtime);
  for (const file of ['bpReaderDevice', 'bpReaderUsage', 'bpReaderExpiry']) {
    vm.runInContext(read('pages/api/' + file + '.js').replace(/^import .*\n/gm, '').replace(/export /g, ''), runtime);
  }
  const post = async (url, data, headers) => {
    assert.match(url, /^https?:\/\//, 'App requests must include the HTTP(S) server address');
    state.requests.push({ url, data, headers });
    if (url.endsWith('/register')) return { code: 200 };
    if (url.endsWith('/bind')) {
      if (state.bindWait) await state.bindWait;
      if (state.bindCode === 200) state.rows.push({ ...data, deviceTypeId: '10', deviceModelId: '10005' });
      if (state.lostBindResponse) throw new Error('Connection lost after binding');
      return { code: state.bindCode };
    }
    if (url.endsWith('/query')) {
      if (state.queryWait) await state.queryWait;
      return { code: 200, rows: state.rows };
    }
    if (url.endsWith('/unbind')) {
      if (state.unbindCode === 200) state.rows = state.rows.filter(row => row.deviceSn !== data.deviceSn);
      return { code: state.unbindCode };
    }
    if (url.endsWith('/pressure') || url.endsWith('/delete')) return { code: 200 };
    throw new Error('Unexpected URL: ' + url);
  };
  function instance(file) {
    const script = read(file).split('<script>')[1].split('</script>')[0]
      .replace(/import[\s\S]*?from\s+['"][^'"]+['"];?/g, '').replace('export default', 'return');
    const component = vm.runInContext('(function() {' + script + '\n})()', runtime);
    const page = {
      $t: key => key, $url_APP_IP: 'https://test.invalid', $url_jakoblife_fat_scale: '/register',
      $url_bind_device: '/bind', $url_queryDevices: '/query', $url_getunbind: '/unbind',
      $url_delete_self: '/delete', $url_pressure_data: '/pressure', $post: post,
      $emit: (...args) => state.events.push(args), $refs: { qs_popup: { open() {}, close() {} } }
    };
    Object.assign(page, component.data.call(page));
    for (const [key, fn] of Object.entries(component.methods)) page[key] = fn.bind(page);
    return { page, component };
  }
  return { storage, state, instance, runtime };
}

test('entering measurement queries the account before generating and binding, without starting scan expiry or quota', async () => {
  const h = setup();
  const { page, component } = h.instance('pages/tabBar/main/BPMeasurement.vue');
  component.onLoad.call(page);
  assert.equal(h.storage.has(cacheKey), false);
  await page._bpDeviceReady;
  const initial = h.storage.get(cacheKey);
  assert.match(initial.deviceSn, /^10005\d{11}CARM$/);
  assert.equal(h.storage.get(cacheKey).bound, true);
  assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query', 'register', 'bind']);
  assert.equal(h.state.requests[2].headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(h.state.requests[2].data.deviceSn, initial.deviceSn);
  assert.equal(h.state.requests[2].data.mac, initial.mac);
  assert.equal(h.storage.get('deviceSn'), 'physical-device');
  component.onLoad.call(page);
  await page._bpDeviceReady;
  assert.equal(h.storage.get(cacheKey).deviceSn, initial.deviceSn);
  assert.equal(h.state.requests.length, 4);
});

test('manual and photo reports await the same binding and reuse one SN', async () => {
  const h = setup();
  let release;
  h.state.bindWait = new Promise(resolve => { release = resolve; });
  const entry = h.instance('pages/tabBar/main/BPMeasurement.vue');
  entry.component.onLoad.call(entry.page);
  const manual = h.instance('pages/tabBar/main/ManualBloodPressurePopup.vue').page;
  manual.shousuoya = '120'; manual.shuzhangya = '80'; manual.maibo = '70';
  const reader = h.instance('pages/tabBar/main/BPReader.vue');
  reader.page.initializePlugin = () => {};
  reader.component.onLoad.call(reader.page);
  const submissions = [manual.pressure_data(), reader.page.pressure_data({ sys: '125', dia: '82', pul: '72' })];
  await flush();
  assert.equal(h.state.requests.filter(r => r.url.endsWith('/bind')).length, 1);
  assert.equal(h.state.requests.filter(r => r.url.endsWith('/pressure')).length, 0);
  release();
  await Promise.all(submissions);
  const reports = h.state.requests.filter(r => r.url.endsWith('/pressure'));
  assert.equal(reports.length, 2);
  assert.equal(reports.every(r => r.url === 'https://test.invalid/pressure'), true);
  assert.equal(reports[0].data.deviceSn, h.storage.get(cacheKey).deviceSn);
  assert.equal(reports[1].data.deviceSn, reports[0].data.deviceSn);
  assert.equal(h.state.requests.filter(r => r.url.endsWith('/register')).length, 1);
  assert.equal(h.state.events[0][0], 'submitted');
});

test('binding failure blocks manual reports; retries reuse the registration and retain input values', async () => {
  const h = setup();
  h.state.bindCode = 500;
  const entry = h.instance('pages/tabBar/main/BPMeasurement.vue');
  entry.component.onLoad.call(entry.page);
  await entry.page._bpDeviceReady;
  const original = h.storage.get(cacheKey).deviceSn;
  const manual = h.instance('pages/tabBar/main/ManualBloodPressurePopup.vue').page;
  Object.assign(manual, { shousuoya: '120', shuzhangya: '80', maibo: '70' });
  await manual.pressure_data();
  assert.equal(manual.shousuoya, '120');
  assert.equal(manual.submitting, false);
  assert.equal(h.state.requests.filter(r => r.url.endsWith('/pressure')).length, 0);
  h.state.bindCode = 200;
  await manual.pressure_data();
  assert.equal(h.state.requests.at(-1).data.deviceSn, original);
  assert.equal(h.state.requests.filter(r => r.url.endsWith('/register')).length, 1);
});

test('previous numeric SN is migrated once to CARM and remains fixed afterwards', async () => {
  const h = setup();
  const previous = { deviceSn: '10005123456789012345', mac: '02:12:34:56:78:90', registered: true };
  h.storage.set(cacheKey, previous);
  const entry = h.instance('pages/tabBar/main/BPMeasurement.vue');
  entry.component.onLoad.call(entry.page);
  await entry.page._bpDeviceReady;
  assert.equal(h.storage.get(cacheKey).deviceSn, previous.deviceSn.slice(0, -4) + 'CARM');
  assert.equal(h.state.requests[1].data.mac, previous.mac);
  assert.equal(h.storage.get(cacheKey).bound, true);
});

test('lost binding response is reconciled against the server before manual data is reported', async () => {
  const h = setup();
  h.state.lostBindResponse = true;
  const manual = h.instance('pages/tabBar/main/ManualBloodPressurePopup.vue').page;
  Object.assign(manual, { shousuoya: '120', shuzhangya: '80', maibo: '70' });
  await manual.pressure_data();
  assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query', 'register', 'bind', 'query', 'pressure']);
  assert.equal(h.storage.get(cacheKey).bound, true);
});

for (const file of ['pages/tabBar/device/Equipment_management.vue', 'pages/tabBar/my/Equipment_management1.vue']) {
  test('third-party device name and removal guard preserve real device behavior: ' + file, () => {
    const h = setup();
    const { page } = h.instance(file);
    const item = { deviceSn: thirdParty, deviceModelId: '10005', mac: '02:11:22:33:44:55' };
    const real = { deviceSn: '1000503200000010', deviceModelId: '10005', mac: 'AA:BB:CC:DD:EE:FF' };
    page.list = page.formatDeviceList([item, real]);
    assert.equal(page.list[0].name, '虚拟设备');
    assert.equal(page.list[1].name, 'ZK-B872B');
    assert.equal(page.isWifiSettableDevice(page.list[0]), false);
    assert.equal(page.isWifiSettableDevice(page.list[1]), true);
    page.checkClick(0, page.list[0]);
    assert.equal(page.act, -1);
    assert.equal(h.state.modals[0].content, '此设备为虚拟设备，无需解绑');
    page.deviceSn = thirdParty;
    page.deleteDevice();
    page.handleDeleteConfirm({ confirm: true });
    page.getunbind(thirdParty, item.mac, item.deviceModelId);
    assert.equal(h.state.nativeRequests.length, 0);
    assert.equal(h.state.modals.length, 4);
    page.clearHeartbeatInterval = () => {};
    page.refreshBleConnectionState = () => {};
    page.checkClick(1, real);
    assert.equal(page.act, 1);
    assert.equal(page.deviceSn, real.deviceSn);
    page.getunbind(real.deviceSn, real.mac, real.deviceModelId);
    assert.equal(h.state.nativeRequests.length, 1);
  });
}

test('account deletion unbinds all third-party devices before deleting, without individually unbinding real devices', async () => {
  const h = setup();
  h.state.rows = [{ deviceSn: thirdParty }, { deviceSn: '1000598765432109CARM' }, { deviceSn: thirdParty }, { deviceSn: 'real-device' }];
  const { page } = h.instance('pages/tabBar/my/Cancel_account_1.vue');
  page.calculateChecksumsss = () => {};
  page.disconnectAllBluetoothDevices = () => {};
  await page.delete_self();
  assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query', 'unbind', 'unbind', 'delete']);
  assert.equal(h.state.requests[1].data.deviceSn, thirdParty);
  assert.equal(h.storage.size, 0);
  assert.equal(page._cancellingAccount, false);
});

test('unbind failure or account switch prevents account deletion and preserves local state', async () => {
  for (const mode of ['failure', 'switch']) {
    const h = setup();
    h.state.rows = [{ deviceSn: thirdParty }];
    const { page } = h.instance('pages/tabBar/my/Cancel_account_1.vue');
    let release;
    if (mode === 'failure') h.state.unbindCode = 500;
    else h.state.queryWait = new Promise(resolve => { release = resolve; });
    const deleting = page.delete_self();
    if (release) {
      h.storage.set('userid', 'user-2');
      h.storage.set('token', 'token-2');
      release();
    }
    await deleting;
    assert.equal(h.state.requests.some(r => r.url.endsWith('/delete')), false);
    assert.equal(h.storage.size > 0, true);
    assert.equal(h.state.toasts.at(-1).title, '第三方设备解绑失败，请检查网络后重试。');
    assert.equal(page._cancellingAccount, false);
  }
});

test('account deletion waits for an ongoing binding so the generated device cannot be missed', async () => {
  const h = setup();
  let release;
  h.state.bindWait = new Promise(resolve => { release = resolve; });
  const entry = h.instance('pages/tabBar/main/BPMeasurement.vue');
  entry.component.onLoad.call(entry.page);
  await flush();
  const { page } = h.instance('pages/tabBar/my/Cancel_account_1.vue');
  page.calculateChecksumsss = () => {};
  page.disconnectAllBluetoothDevices = () => {};
  const deleting = page.delete_self();
  await flush();
  assert.equal(h.state.requests.filter(r => r.url.endsWith('/query')).length, 1);
  release();
  await deleting;
  assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query', 'register', 'bind', 'query', 'unbind', 'delete']);
});

test('page entry and both reporting methods restore an existing device created on another phone', async () => {
  const h = setup();
  h.state.rows = [{ deviceSn: thirdParty, mac: '02:11:22:33:44:55', deviceTypeId: '10', deviceModelId: '10005' }];
  const entry = h.instance('pages/tabBar/main/BPMeasurement.vue');
  entry.component.onLoad.call(entry.page);
  await entry.page._bpDeviceReady;
  assert.equal(h.storage.get(cacheKey).deviceSn, thirdParty);
  const manual = h.instance('pages/tabBar/main/ManualBloodPressurePopup.vue').page;
  Object.assign(manual, { shousuoya: '120', shuzhangya: '80', maibo: '70' });
  const reader = h.instance('pages/tabBar/main/BPReader.vue');
  reader.page.initializePlugin = () => {};
  reader.component.onLoad.call(reader.page);
  await manual.pressure_data();
  await reader.page.pressure_data({ sys: '125', dia: '82', pul: '72' });
  const reports = h.state.requests.filter(r => r.url.endsWith('/pressure'));
  assert.equal(reports.length, 2);
  assert.equal(reports.every(r => r.data.deviceSn === thirdParty), true);
  assert.equal(h.state.requests.some(r => r.url.endsWith('/register') || r.url.endsWith('/bind')), false);
});

test('third-party device labels and errors are localized in Chinese and English', () => {
  const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'module.exports ='), { module: { exports: {} } });
  for (const key of ['虚拟设备', '此设备为虚拟设备，无需解绑', '第三方设备初始化失败，请检查网络后重试。', '第三方设备解绑失败，请检查网络后重试。']) {
    assert.equal(messages['zh-CN'][key], key);
    assert.equal(typeof messages['en-US'][key], 'string');
    assert.equal(/[\u4e00-\u9fff]/.test(messages['en-US'][key]), false);
  }
});

test('manual and photo reports reuse the bound SN even when its server MAC is a placeholder', async () => {
  const h = setup();
  h.state.rows = [{ deviceSn: thirdParty, mac: 'null', deviceTypeId: '10', deviceModelId: '10005' }];
  const manual = h.instance('pages/tabBar/main/ManualBloodPressurePopup.vue').page;
  Object.assign(manual, { shousuoya: '120', shuzhangya: '80', maibo: '70' });
  const reader = h.instance('pages/tabBar/main/BPReader.vue');
  reader.page.initializePlugin = () => {};
  reader.component.onLoad.call(reader.page);
  await manual.pressure_data();
  await reader.page.pressure_data({ sys: '125', dia: '82', pul: '72' });
  const reports = h.state.requests.filter(r => r.url.endsWith('/pressure'));
  assert.equal(reports.length, 2);
  assert.equal(reports.every(r => r.data.deviceSn === thirdParty), true);
  assert.equal(h.state.events[0][0], 'submitted');
  assert.equal(h.storage.get(cacheKey).deviceSn, thirdParty);
  assert.equal(h.storage.get('deviceSn'), 'physical-device');
  assert.equal(h.state.requests.some(r => r.url.endsWith('/register') || r.url.endsWith('/bind')), false);
});
