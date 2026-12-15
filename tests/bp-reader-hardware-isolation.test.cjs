const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const mainFile = 'pages/tabBar/main/Main.vue';
const readerSn = '1000512345678901CARM';
const reader = { deviceSn: readerSn, deviceModelId: '10005', deviceTypeId: '10', mac: '02:11:22:33:44:55' };
const watch = { deviceSn: '30000041421B6C1330', deviceModelId: '30000', deviceTypeId: '13', mac: 'WATCH-MAC' };
const noop = () => {};
const flush = () => new Promise(resolve => setImmediate(resolve));

function openMonitoring(h) {
  const source = read(mainFile);
  const entry = source.indexOf("icon: '/static/page_icon/dingshiBP.png'");
  const start = source.indexOf('handler: () => {', entry) + 'handler: '.length;
  const end = source.indexOf('\n\t\t\t\t\t}', start) + '\n\t\t\t\t\t}'.length;
  assert.ok(entry >= 0 && end > start);
  let url;
  h.context.uni.navigateTo = options => { url = options.url; };
  h.context.homePage = h.page;
  vm.runInContext('(function () { return ' + source.slice(start, end) + '; }).call(homePage)()', h.context);
  const options = Object.fromEntries(new URL(url, 'https://example.invalid').searchParams);
  const monitoring = methods('pages/tabBar/main/globalweather/Monitoring.vue',
    ['parseRouteFlag', 'resolveHasBpw1', 'resolveHasAnyWatch', 'applyBpw1Gate'], h.context);
  monitoring.applyBpw1Gate(options);
  return { options, hasBpw1: monitoring.resolveHasBpw1(options),
    hasAny: monitoring.resolveHasAnyWatch(options), hideBpTimer: monitoring.devicetype };
}

function methods(file, names, context) {
  const source = read(file);
  return vm.runInContext('({' + names.map(name => {
    const match = source.match(new RegExp('^\\t\\t\\t(?:async )?' + name + '\\(', 'm'));
    assert.ok(match, name);
    const end = source.indexOf('\n\t\t\t},', match.index);
    return source.slice(match.index, end + 5);
  }).join(',\n') + '})', context);
}

function setup() {
  const storage = new Map([['userid', 'user'], ['token', 'token'], ['appQX', '1']]);
  const calls = { requests: [], bindings: [], matched: [], history: [], info: [] };
  const context = vm.createContext({ console: { log: noop, warn: noop }, setTimeout: noop,
    getDeviceTimeZone: () => 'Asia/Shanghai',
    getDeviceBindingContext: () => ({}), recordBoundDevices: rows => calls.bindings.push(rows),
    uni: { getStorageSync: key => storage.get(key) ?? '', setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: key => storage.delete(key), getSystemInfoSync: () => ({ platform: 'android' }),
      getNetworkType: options => options.success({ networkType: 'none' }), setBLEMTU: noop,
      $on: noop, $emit: noop }
  });
  vm.runInContext(read('pages/api/bpReaderDevice.js').replace(/export /g, ''), context);
  vm.runInContext(read('pages/api/unitls/measurementTime.js').replace(/^import .*$/gm, '').replace(/export /g, ''), context);
  vm.runInContext(read('pages/api/unitls/measurementProvenance.js').replace(/^import .*$/gm,'').replace(/export /g,''), context);
  const helpers = vm.runInContext('({ excludeBPReaderDevices, clearBPReaderHardwareCache })', context);
  const page = Object.assign(methods(mainFile, ['queryDevices', 'resolveZk872BleRows', 'aaaa',
    'geturl_queryDevices', 'handleDeviceType10And13', 'handleDeviceType11', 'get_device_info',
    'resolveBpw1DeviceSn', 'isPlaceholderBpw1Id', 'getCurrentWatchStepsSourceKey', 'sendBindCommand',
    'postWatchPpgRawData', 'share_data_fat_scale', 'Watch_Historical_data', 'jakoblife_fat_scale',
    'jakoblife_fat_scale1', 'jakoblife_fat_scale2', 'jakoblife_fat_scale22', 'jakoblife_fat_scale3'], context), {
    queryDevicesDone: true, currentIndex: 0, deviceList: [], shoubiaosn: '0', shoubiaomac: '0',
    $url_APP_IP: 'https://example.invalid', $url_queryDevices: '/query', $url_jakoblife_fat_scale: '/report',
    $post: (url, data) => { calls.requests.push({ url, data }); return Promise.resolve({ code: 200 }); },
    isEmotionMeasureBusySession: () => false, syncEmotionMeasureBusyFromStorage: noop,
    dropStaleBpw6Binding: noop, isBleReconnectBlocked: () => false, initBluetooth: noop,
    queryBloodPressureData: list => calls.history.push(Array.from(list)),
    getBLEDeviceCharacteristics1: (...args) => calls.matched.push(args),
    getBLEDeviceCharacteristics3: (...args) => calls.matched.push(args),
    resolveBpw1DeviceMac: () => watch.mac, normalizeBleMac: value => String(value).toUpperCase(),
    resolveUploadTime: value => value, UTCdatatime: () => ({ timestampSec: 123 }),
    getTimeAllJSON: () => ({ YMDHMS: '2026-10-28 10:00:00' })
  });
  return { page, storage, calls, context, helpers,
    async query(rows) {
      page.$post = async () => ({ code: 200, rows });
      page.queryDevices();
      await flush();
    }
  };
}

test('online device lists exclude photo SN regardless of server model, while watch identity remains unchanged', async () => {
  const h = setup();
  await h.query([reader, watch, { ...reader, deviceModelId: '30000', deviceTypeId: '13' }]);
  assert.deepEqual(Array.from(h.page.deviceList), [watch.mac]);
  assert.deepEqual(Array.from(h.storage.get('lixianlist'), item => item.deviceSn), [watch.deviceSn]);
  assert.equal(h.storage.get('deviceSn'), watch.deviceSn);
  assert.deepEqual(h.calls.history, [[watch.deviceSn]]);
  assert.deepEqual(Array.from(h.calls.bindings[0], item => item.deviceSn), [watch.deviceSn]);
});

test('a photo-only account has no BLE target, no watch measurement and no shared hardware SN', async () => {
  const h = setup();
  h.page.deviceList = [reader.mac];
  h.storage.set('deviceList', [reader.mac]);
  await h.query([reader]);
  assert.equal(h.page.deviceList.length, 0);
  assert.equal(h.storage.get('deviceList').length, 0);
  assert.equal(h.storage.get('lixianlist').length, 0);
  assert.equal(h.storage.has('deviceSn'), false);
  assert.equal(h.page.sleep_alertdisabled, true);
});

test('photo-only and empty accounts never enter monitoring with a default or stale watch count', async () => {
  for (const appQX of ['0', '1']) {
    for (const rows of [[], [reader]]) {
      const h = setup();
      h.storage.set('appQX', appQX);
      h.page.devicetype = 30000;
      h.page.devicetypelist = [30000];
      await h.query(rows);
      assert.equal(h.page.devicetypelist.length, 0);
      const monitoring = openMonitoring(h);
      assert.equal(monitoring.hasBpw1, false);
      assert.equal(monitoring.hasAny, false);
      assert.equal(monitoring.hideBpTimer, false, 'retain the existing timer entry for unbound accounts');
    }
  }
});

test('monitoring uses real BPW1/BPW6 bindings even when BLE permission is off or photo devices coexist', async () => {
  const watch6 = { ...watch, deviceSn: 'WATCH6-SN', mac: 'WATCH6-MAC', deviceModelId: '30001' };
  for (const appQX of ['0', '1']) {
    for (const rows of [[watch], [watch6], [watch, watch6]]) {
      const h = setup();
      h.storage.set('appQX', appQX);
      h.page.devicetype = 30000;
      h.page.devicetypelist = [];
      h.page.isDeviceBindingPageActive = () => true;
      await h.query([reader, ...rows]);
      const monitoring = openMonitoring(h);
      const hasBpw1 = rows.includes(watch);
      assert.equal(monitoring.hasBpw1, hasBpw1);
      assert.equal(monitoring.hasAny, true);
      assert.equal(monitoring.hideBpTimer, !hasBpw1);
    }
  }
});

test('offline reconnect and online/offline service matching never select a photo device', async () => {
  const h = setup();
  h.storage.set('lixianlist', [reader, { ...reader, deviceModelId: '30000', deviceTypeId: '13' }, watch]);
  h.page.aaaa(h.storage.get('lixianlist'));
  assert.deepEqual(Array.from(h.page.devicdsdmac1), [watch.mac]);
  const devices = [{ deviceId: reader.mac, services: [{ uuid: 'a' }, { uuid: 'b' }, { uuid: 'c' }] }];
  for (const offline of [false, true]) {
    h.page.$post = () => offline ? Promise.reject(Error('offline')) : Promise.resolve({ code: 200, rows: [reader, watch] });
    h.page.geturl_queryDevices(devices);
    await flush();
  }
  assert.equal(h.calls.matched.length, 0);
  assert.equal(h.page.xeuyejisn, undefined);
});

test('legacy hardware caches are cleaned without changing third-party identity or real watch data', () => {
  const h = setup();
  const key = 'bp_reader_device:https://example.invalid:user';
  h.storage.set(key, reader);
  h.storage.set('lixianlist', [reader, watch]);
  h.storage.set('deviceSn', readerSn);
  h.storage.set('BPW1deviceSn', watch.deviceSn);
  h.storage.set('deviceList', [reader.mac, watch.mac]);
  h.storage.set('devicdsdmac', [reader.mac.toLowerCase()]);
  h.storage.set('devicdsdmac1', [watch.mac]);
  h.storage.set('xueyadata', { deviceSn: readerSn });
  h.storage.set('xueyadatatype', '1');
  h.storage.set('tizhidata', { deviceSn: 'REAL-SCALE' });
  h.helpers.clearBPReaderHardwareCache(h.context.uni);
  assert.equal(h.storage.get(key), reader);
  assert.equal(h.storage.has('deviceSn'), false);
  assert.equal(h.storage.get('BPW1deviceSn'), watch.deviceSn);
  assert.deepEqual(Array.from(h.storage.get('deviceList')), [watch.mac]);
  assert.equal(h.storage.get('devicdsdmac').length, 0);
  assert.deepEqual(Array.from(h.storage.get('devicdsdmac1')), [watch.mac]);
  assert.equal(h.storage.has('xueyadata'), false);
  assert.equal(h.storage.has('xueyadatatype'), false);
  assert.equal(h.storage.get('tizhidata').deviceSn, 'REAL-SCALE');
});

test('watch SN fallback rejects photo SN and recovers the real watch from its binding', () => {
  const h = setup();
  h.page.shoubiaosn = readerSn;
  h.storage.set('deviceSn', readerSn);
  h.storage.set('BPW1deviceSn', readerSn);
  h.storage.set('lixianlist', [reader, watch]);
  assert.equal(h.page.resolveBpw1DeviceSn(), watch.deviceSn);
  assert.equal(h.page.shoubiaosn, watch.deviceSn);
  assert.equal(h.storage.get('deviceSn'), watch.deviceSn);
  assert.equal(h.page.getCurrentWatchStepsSourceKey(), watch.deviceSn);
  h.page.shoubiaosn = readerSn;
  h.storage.set('BPW1deviceSn', readerSn);
  h.storage.set('deviceSn', readerSn);
  h.storage.set('lixianlist', [reader]);
  assert.equal(h.page.resolveBpw1DeviceSn(), '');
  assert.equal(h.page.getCurrentWatchStepsSourceKey(), '');
});

test('a photo SN cannot be written by hardware selection or serialized into watch binding commands', () => {
  const h = setup();
  h.page.initBluetooth = () => assert.fail('must not initialize BLE');
  h.page.snToBytes = () => assert.fail('must not encode a photo SN for the watch');
  h.page.handleDeviceType10And13(reader);
  h.page.handleDeviceType11(reader);
  h.page.get_device_info(readerSn);
  h.page.sendBindCommand(watch.mac, 'service', 'char', readerSn);
  assert.equal(h.storage.has('deviceSn'), false);
  assert.equal(h.calls.requests.length, 0);
});

test('physical reports reject photo SN before reading sensor data, caching or uploading', async () => {
  const h = setup();
  await assert.rejects(h.page.postWatchPpgRawData({ deviceSn: readerSn }), /cannot upload watch data/);
  assert.equal((await h.page.Watch_Historical_data(watch.mac, 120, 80, 70, readerSn, 123)).code, -1);
  assert.equal((await h.page.jakoblife_fat_scale3(watch.mac, {}, readerSn, 'steps', 123)).code, -1);
  h.page.jakoblife_fat_scale(watch.mac, null, readerSn);
  h.page.jakoblife_fat_scale1(readerSn, watch.mac, null);
  h.page.jakoblife_fat_scale2(watch.mac, 120, 80, 70, readerSn);
  h.page.jakoblife_fat_scale22(watch.mac, 120, 80, 70, readerSn);
  h.storage.set('deviceSn', readerSn);
  h.page.share_data_fat_scale('', watch.mac, 123, {});
  assert.equal(h.calls.requests.length, 0);
  assert.equal(h.storage.has('xueyadata'), false);
  assert.equal(h.storage.has('tizhidata'), false);
  h.page.share_data_fat_scale(watch.deviceSn, watch.mac, 123, { emotion: 1 });
  await h.page.postWatchPpgRawData({ deviceSn: watch.deviceSn });
  assert.deepEqual(h.calls.requests.map(item => item.data.deviceSn), [watch.deviceSn, watch.deviceSn]);
});

test('photo-only binding does not enable background keepalive or keep it enabled after last watch unbind', () => {
  const h = setup();
  vm.runInContext(read('pages/api/deviceBindingState.js').replace(/^import .*\r?\n/m, '').replace(/export /g, ''), h.context);
  const binding = vm.runInContext('({ recordBoundDevices, hasAnyBoundDevice, recordDeviceUnbound })', h.context);
  binding.recordBoundDevices([reader]);
  assert.equal(binding.hasAnyBoundDevice(), false);
  binding.recordBoundDevices([reader, watch]);
  assert.equal(binding.hasAnyBoundDevice(), true);
  binding.recordDeviceUnbound(watch.deviceSn, [reader, watch]);
  assert.equal(binding.hasAnyBoundDevice(), false);
});

test('third-party rows do not select or clear the watch in the trend page', () => {
  const h = setup();
  const page = Object.assign(methods('pages/tabBar/tendency/Tendency.vue', ['aaaa'], h.context), {
    types_index: 0, get_device_info: sn => h.calls.info.push(sn),
    setTenddeviceSn: () => assert.fail('photo row must not clear selected watch')
  });
  page.aaaa([watch, reader]);
  assert.deepEqual(h.calls.info, [watch.deviceSn]);
});
