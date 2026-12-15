const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = { module: { exports: {} } };
const source = fs.readFileSync(path.join(__dirname, '../pages/api/bpReaderExpiry.js'), 'utf8');
vm.runInNewContext(source.replace(/\bexport /g, '') + '\nmodule.exports = getBPReaderExpiryState;', context);
const getState = context.module.exports;
const localDate = (year, month, day, hour = 12) => new Date(year, month - 1, day, hour);

test('July 27 expires on January 27 and warns starting January 24', () => {
  for (const [day, expected] of [[23, 'active'], [24, 'expiring'], [26, 'expiring'], [27, 'expired'], [28, 'expired']]) {
    const result = getState('2026-07-27', localDate(2027, 1, day, 0));
    assert.equal(result.status, expected);
    assert.equal(result.expiresOn, '2027-01-27');
  }
  assert.equal(getState('2026-07-27', localDate(2027, 1, 23, 23)).status, 'active');
  assert.equal(getState('2026-07-27', localDate(2027, 1, 26, 23)).status, 'expiring');
  assert.equal(getState('2026-07-27', localDate(2026, 10, 27)).status, 'active');
});

test('calendar months clamp at month end and handle leap years and year boundaries', () => {
  for (const [start, expires] of [
    ['2026-01-31', '2026-07-31'], ['2026-03-31', '2026-09-30'],
    ['2026-08-31', '2027-02-28'], ['2023-08-31', '2024-02-29'],
    ['2026-12-27', '2027-06-27']
  ]) {
    const [year, month, day] = expires.split('-').map(Number);
    const result = getState(start, localDate(year, month, day));
    assert.equal(result.expiresOn, expires);
    assert.equal(result.status, 'expired');
  }
});

test('invalid first-scan dates cannot silently grant a new validity period', () => {
  for (const value of ['', 'bad-date', '2026-02-30', '2026-13-01', null]) {
    assert.throws(() => getState(value, localDate(2026, 10, 27)), /Invalid BP reader start date/);
  }
});

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const scan = date => {
  const [year, month, day] = date.split('-').map(Number);
  return { data: { firstScanAt: localDate(year, month, day).getTime(), firstScanDay: Number(date.replace(/-/g, '')) } };
};
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ today = localDate(2027, 1, 24), records = [scan('2026-07-27')], autoConfirm = true } = {}) {
  let now = today.getTime();
  const state = { records, autoConfirm, modals: [], navigations: [], requests: [], writes: [], toasts: [] };
  const storage = new Map([['userid', 'user-1'], ['token', 'test-token']]);
  const uni = {
    getStorageSync: key => storage.get(key) || '',
    setStorageSync: (key, value) => storage.set(key, value),
    showToast: options => state.toasts.push(options),
    showModal: options => {
      state.modals.push(options);
      if (state.autoConfirm) options.success({ confirm: true });
    },
    navigateTo: options => { state.navigations.push(options); options.success(); }
  };
  const runtime = vm.createContext({ module: { exports: {} }, uni,
    console: { warn() {}, log() {}, error() {} }, ManualBloodPressurePopup: {},
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    }
  });
  vm.runInContext(source.replace(/\bexport /g, ''), runtime);
  const pageSource = read('pages/tabBar/main/BPMeasurement.vue').split('<script>')[1].split('</script>')[0]
    .replace(/import[\s\S]*?from\s+'[^']+';?/g, '').replace('export default', 'module.exports =');
  vm.runInContext(pageSource, runtime);
  const page = { $t: key => key, $url_APP_IP: 'https://test.invalid',
    $get: async (url, data, headers) => {
      state.requests.push({ url, data, headers });
      if (state.pending) await state.pending;
      if (state.failure) throw new Error('offline');
      return state.response || { code: 200, rows: state.records };
    },
    $post: async (url, data, headers) => {
      assert.equal(url.endsWith('/prod-api/device/data/editData'), true);
      assert.equal(data.dataType, 'BPReaderFirstScan');
      state.writes.push({ url, data, headers });
      if (state.saveFailure) return { code: 500 };
      state.records = [{ data: data.data }];
      return { code: 200 };
    }
  };
  const component = runtime.module.exports;
  Object.assign(page, component.data.call(page));
  for (const [name, method] of Object.entries(component.methods)) page[name] = method.bind(page);
  for (const [name, method] of Object.entries(component.computed)) {
    Object.defineProperty(page, name, { get: () => method.call(page) });
  }
  const createExpiry = (baseUrl = page.$url_APP_IP) => runtime.createBPReaderExpiry({
    baseUrl, get: page.$get, post: page.$post, storage: uni
  });
  return { page, state, storage, createExpiry, setNow: date => { now = date.getTime(); } };
}

test('entry checks the dedicated first scan record and keeps the warning inline without a dialog', async () => {
  const h = setup({ records: [scan('2026-10-23'), scan('2026-08-12'), scan('2026-07-27')] });
  await h.page.openBPReader();
  const request = h.state.requests[0];
  assert.equal(request.url, 'https://test.invalid/prod-api/device/data/list');
  assert.equal(request.data.dataType, 'BPReaderFirstScan');
  assert.equal(request.headers.Authorization, 'Bearer test-token');
  assert.equal(h.state.writes.length, 0);
  assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
  assert.equal(h.state.modals.length, 0);
  assert.equal(h.state.navigations[0].url, '/pages/tabBar/main/BPReader?scan=live');
  assert.equal(h.state.navigations[0].animationType, 'none');
  assert.equal(h.page._bpReaderOpening, false);
});

test('before warning period and before the first scan entry remains available without starting the timer', async () => {
  for (const options of [{ today: localDate(2027, 1, 23) }, { records: [] }]) {
    const h = setup(options);
    await h.page.openBPReader();
    assert.equal(h.state.modals.length, 0);
    assert.equal(h.state.navigations.length, 1);
    assert.equal(h.state.writes.length, 0);
    assert.ok(h.state.requests.every(request => request.data.dataType === 'BPReaderFirstScan'));
  }
});

test('expiry day and later stay blocked, even when newer records exist', async () => {
  for (const today of [localDate(2027, 1, 27, 0), localDate(2027, 1, 28), localDate(2027, 6, 1)]) {
    const h = setup({ today, records: [scan('2026-07-27'), scan('2026-10-27')] });
    await h.page.openBPReader();
    assert.equal(h.state.modals[0].content, '已到期，该功能无法使用，请及时续费');
    assert.equal(h.state.navigations.length, 0);
    assert.equal(h.page._bpReaderOpening, false);
  }
});

test('record row dates do not replace the actual first scan date', async () => {
  const h = setup({ records: [{ dateTime: '2020-01-01', createTime: '2020-01-01', ...scan('2026-10-23') }] });
  await h.page.openBPReader();
  assert.equal(h.state.modals.length, 0);
  assert.equal(h.state.navigations.length, 1);
});

test('red page notice uses the first scan record without opening a dialog or starting a scan', async () => {
  const h = setup();
  for (const day of [24, 25, 26]) {
    h.setNow(localDate(2027, 1, day));
    await h.page.refreshBPReaderExpiry();
    assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
  }
  h.setNow(localDate(2027, 1, 27));
  await h.page.refreshBPReaderExpiry();
  assert.equal(h.page.bpReaderExpiryMessage, '已到期，该功能无法使用，请及时续费');
  assert.equal(h.state.modals.length, 0);
  assert.equal(h.state.navigations.length, 0);
  assert.equal(h.state.writes.length, 0);
});

test('warning stays visible during scan checks and repeated taps do not duplicate requests or navigation', async () => {
  const h = setup({ autoConfirm: false });
  await h.page.refreshBPReaderExpiry();
  h.state.requests.length = 0;
  let release;
  h.state.pending = new Promise(resolve => { release = resolve; });
  const opening = h.page.openBPReader();
  await flush();
  assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
  assert.equal(h.state.navigations.length, 0);
  await h.page.openBPReader();
  assert.equal(h.state.requests.length, 1);
  assert.equal(h.state.modals.length, 0);
  release();
  await opening;
  assert.equal(h.state.navigations.length, 1);
  assert.equal(h.state.modals.length, 0);
  assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
});

test('a scan check completed after midnight on expiry day replaces the warning and blocks entry', async () => {
  const h = setup({ today: localDate(2027, 1, 26, 23) });
  await h.page.refreshBPReaderExpiry();
  let release;
  h.state.pending = new Promise(resolve => { release = resolve; });
  const opening = h.page.openBPReader();
  await flush();
  assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
  h.setNow(localDate(2027, 1, 27, 0));
  release();
  await opening;
  assert.equal(h.page.bpReaderExpiryMessage, '已到期，该功能无法使用，请及时续费');
  assert.equal(h.state.modals.length, 1);
  assert.equal(h.state.modals[0].content, '已到期，该功能无法使用，请及时续费');
  assert.equal(h.state.navigations.length, 0);
});

test('failed or malformed first-scan checks block entry without declaring the account expired', async () => {
  for (const flags of [
    { failure: true }, { response: { code: 500, rows: [] } }, { response: { code: 200, rows: null } },
    { records: [scan('invalid-date')] }, { records: [scan('2026-02-30')] }
  ]) {
    const h = setup();
    Object.assign(h.state, flags);
    await h.page.openBPReader();
    assert.equal(h.state.navigations.length, 0);
    assert.equal(h.state.modals.length, 0);
    assert.equal(h.state.toasts[0].title, '无法检查首次扫描时间，请检查网络后重试。');
    assert.equal(h.page._bpReaderOpening, false);
  }
});

test('leaving the measurement page or switching accounts while checking does not navigate', async () => {
  for (const change of [h => { h.page._bpMeasurementDestroyed = true; }, h => h.storage.set('userid', 'user-2')]) {
    const h = setup();
    let release;
    h.state.pending = new Promise(resolve => { release = resolve; });
    const opening = h.page.openBPReader();
    change(h);
    release();
    await opening;
    assert.equal(h.state.navigations.length, 0);
    assert.equal(h.state.modals.length, 0);
  }
});

test('dismissal and account switch during the expired dialog never navigate', async () => {
  for (const switchAccount of [false, true]) {
    const h = setup({ today: localDate(2027, 1, 27), autoConfirm: false });
    const opening = h.page.openBPReader();
    await flush();
    if (switchAccount) h.storage.set('token', 'new-account-token');
    h.state.modals[0].success({ confirm: switchAccount });
    await opening;
    assert.equal(h.state.navigations.length, 0);
  }
});

test('expiry and first-scan-check prompts have Chinese and English translations', () => {
  const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'module.exports ='),
    { module: { exports: {} } });
  for (const key of ['即将到期，请及时续费', '已到期，该功能无法使用，请及时续费', '无法检查首次扫描时间，请检查网络后重试。']) {
    assert.equal(messages['zh-CN'][key], key);
    assert.equal(typeof messages['en-US'][key], 'string');
    assert.ok(!/[\u4e00-\u9fff]/.test(messages['en-US'][key]));
  }
});


test('first scan persists across reopening, repeated scans and another phone without extending the start', async () => {
  const h = setup({ records: [] });
  const firstAt = localDate(2026, 7, 27);
  firstAt.setMilliseconds(741);
  assert.equal(await h.createExpiry().loadFirstScanDate(), '');
  assert.equal(h.state.writes.length, 0);
  await h.createExpiry().recordFirstScan(firstAt);
  const saved = JSON.parse(h.state.writes[0].data.data.replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":'));
  assert.equal(saved.firstScanAt, Math.floor(firstAt.getTime() / 1000), 'new uploads use integer seconds');
  assert.equal(saved.firstScanDay, 20260727);
  assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanAt, saved.firstScanAt);
  await h.createExpiry().recordFirstScan(localDate(2026, 10, 23));
  assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-07-27');
  assert.equal(h.state.writes.length, 1);
  for (const key of storageKeys(h.storage)) h.storage.delete(key);
  assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-07-27');
  assert.equal(h.state.writes.length, 1);
});

function storageKeys(storage) {
  return [...storage.keys()].filter(key => key.startsWith('bp_reader_first_scan:'));
}

test('reported time-only response preserves November 2 as the start and extends expiry to May 2', async () => {
  const originalZone = process.env.TZ;
  process.env.TZ = 'Asia/Shanghai';
  try {
    const h = setup({ today: localDate(2026, 11, 5), records: [{ data: '{time:1793627501741}' }] });
    await h.page.openBPReader();
    assert.equal(h.state.toasts.length, 0);
    assert.equal(h.state.navigations.length, 1);
    assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-11-02');
    assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanAt, 1793627501);
    assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20261102);
    assert.equal(await h.createExpiry().recordFirstScan(localDate(2026, 11, 5)), '2026-11-02');
    assert.equal(h.state.writes.length, 0, 'compatibility must not overwrite the original server timestamp');
    assert.equal(getState('2026-11-02', localDate(2027, 5, 2)).expiresOn, '2027-05-02');
    h.setNow(localDate(2027, 2, 2));
    await h.page.refreshBPReaderExpiry();
    assert.equal(h.page.bpReaderExpiryStatus, 'active', 'the old three-month expiry no longer blocks this record');
    h.setNow(localDate(2027, 4, 28));
    await h.page.refreshBPReaderExpiry();
    assert.equal(h.page.bpReaderExpiryStatus, 'active', 'four days before expiry must not show a warning');
    h.setNow(localDate(2027, 4, 29));
    await h.page.refreshBPReaderExpiry();
    assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
    h.setNow(localDate(2027, 5, 2));
    await h.page.openBPReader();
    assert.equal(h.state.modals.at(-1).content, '已到期，该功能无法使用，请及时续费');
    assert.equal(h.state.navigations.length, 1, 'expired legacy records must still block entry');
    assert.equal(h.state.writes.length, 0);
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test('reported seconds timestamp shows the three-day warning, including a previously misparsed cache', async () => {
  const originalZone = process.env.TZ;
  process.env.TZ = 'Asia/Shanghai';
  try {
    const seconds = 1778209393;
    const wronglyParsed = new Date(seconds);
    const wrongRecord = {
      firstScanAt: seconds,
      firstScanDay: wronglyParsed.getFullYear() * 10000 + (wronglyParsed.getMonth() + 1) * 100 + wronglyParsed.getDate()
    };
    for (const scenario of ['fresh', 'old-cache', 'old-server-record']) {
      const h = setup({ today: localDate(2026, 11, 4), records: [
        { data: scenario === 'old-server-record' ? wrongRecord : '{time:1778209393}' }
      ] });
      if (scenario === 'old-cache') h.storage.set('bp_reader_first_scan:https://test.invalid:user-1', wrongRecord);
      await h.page.refreshBPReaderExpiry();
      assert.equal(h.page.bpReaderExpiryStatus, 'active');
      assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-05-08');
      assert.equal(getState('2026-05-08', localDate(2026, 11, 5)).expiresOn, '2026-11-08');
      assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanAt, seconds);
      assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20260508);
      for (const day of [5, 6, 7]) {
        h.setNow(localDate(2026, 11, day));
        await h.page.refreshBPReaderExpiry();
        assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
        await h.page.openBPReader();
        assert.equal(h.state.modals.length, 0);
        assert.equal(h.page.bpReaderExpiryMessage, '即将到期，请及时续费');
      }
      assert.equal(h.state.navigations.length, 3);
      h.setNow(localDate(2026, 11, 8, 0));
      await h.page.openBPReader();
      assert.equal(h.state.modals.at(-1).content, '已到期，该功能无法使用，请及时续费');
      assert.equal(h.state.navigations.length, 3);
      assert.equal(h.state.toasts.length, 0);
      assert.equal(h.state.writes.length, 0, 'unit correction must not overwrite the server start date');
    }
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test('the reported unquoted firstScanAt record supports inline warnings and expired entry checks in both units', async () => {
  for (const data of [
    '{firstScanAt:1778209393,firstScanDay:20260508}',
    '{firstScanAt:1778209393000,firstScanDay:20260508}'
  ]) {
    for (const [day, status, message] of [
      [4, 'active', ''], [5, 'expiring', '即将到期，请及时续费'],
      [6, 'expiring', '即将到期，请及时续费'], [7, 'expiring', '即将到期，请及时续费'],
      [8, 'expired', '已到期，该功能无法使用，请及时续费'],
      [9, 'expired', '已到期，该功能无法使用，请及时续费']
    ]) {
      // Each date starts without a cache, so server parsing must work on its own.
      const h = setup({ today: localDate(2026, 11, day, 0), records: [{ data }] });
      await h.page.refreshBPReaderExpiry();
      assert.equal(h.page.bpReaderExpiryStatus, status);
      assert.equal(h.page.bpReaderExpiryMessage, message);
      assert.equal(h.state.modals.length, 0, 'displaying the notice must not open a dialog');
      await h.page.openBPReader();
      assert.equal(h.page.bpReaderExpiryMessage, message);
      assert.equal(h.state.navigations.length, status === 'expired' ? 0 : 1);
      assert.equal(h.state.modals.length, status === 'expired' ? 1 : 0);
      if (status === 'expired') assert.equal(h.state.modals[0].content, message);
      assert.equal(h.state.toasts.length, 0);
      assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanAt, 1778209393);
      assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20260508);
      assert.equal(h.state.writes.length, 0, 'compatibility must not overwrite the server start date');
    }
  }
});

test('both record formats and timestamp units use the same warning and expiry dates', async () => {
  const milliseconds = localDate(2026, 5, 8).getTime();
  const seconds = milliseconds / 1000;
  for (const field of ['time', 'firstScanAt']) {
    for (const timestamp of [seconds, milliseconds, String(seconds), String(milliseconds)]) {
      const data = field === 'time' ? { time: timestamp } : { firstScanAt: timestamp, firstScanDay: 20260508 };
      const h = setup({ records: [{ data: JSON.stringify(data) }] });
      for (const [day, status, message] of [
        [4, 'active', ''], [5, 'expiring', '即将到期，请及时续费'],
        [7, 'expiring', '即将到期，请及时续费'], [8, 'expired', '已到期，该功能无法使用，请及时续费']
      ]) {
        h.setNow(localDate(2026, 11, day, 0));
        await h.page.refreshBPReaderExpiry();
        assert.equal(h.page.bpReaderExpiryStatus, status);
        assert.equal(h.page.bpReaderExpiryMessage, message);
      }
      assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanAt, seconds);
      assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20260508);
      assert.equal(h.state.writes.length, 0, 'old records need no server rewrite merely to convert units');
    }
  }
});

test('first scan uses the phone clock and local calendar date, preserving it after a timezone change', async () => {
  const originalZone = process.env.TZ;
  const instant = new Date('2026-11-05T00:30:00.987+08:00');
  try {
    for (const [zone, date, day, expiresOn] of [
      ['Asia/Shanghai', '2026-11-05', 20261105, '2027-05-05'],
      ['America/Los_Angeles', '2026-11-04', 20261104, '2027-05-04']
    ]) {
      process.env.TZ = zone;
      const h = setup({ today: instant, records: [] });
      assert.equal(await h.createExpiry().recordFirstScan(), date);
      const saved = JSON.parse(h.state.writes[0].data.data.replace(/([{,]\s*)(\w+)\s*:/g, '$1"$2":'));
      assert.equal(saved.firstScanAt, Math.floor(instant.getTime() / 1000));
      assert.equal(saved.firstScanDay, day);
      process.env.TZ = zone === 'Asia/Shanghai' ? 'America/Los_Angeles' : 'Asia/Shanghai';
      assert.equal(await h.createExpiry().loadFirstScanDate(), date);
      assert.equal(getState(date).expiresOn, expiresOn);
      assert.equal(h.state.writes.length, 1);
    }
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test('server records control expiry in both units without being overwritten by older or newer local caches', async () => {
  const first = scan('2026-05-08').data;
  const later = scan('2026-07-27').data;
  for (const localFirst of [true, false]) {
    for (const localSeconds of [true, false]) {
      const local = { ...(localFirst ? first : later) };
      const remote = { ...(localFirst ? later : first) };
      if (localSeconds) local.firstScanAt /= 1000;
      else remote.firstScanAt /= 1000;
      const h = setup({ records: [{ data: remote }] });
      h.storage.set('bp_reader_first_scan:https://test.invalid:user-1', local);
      const expectedDate = localFirst ? '2026-07-27' : '2026-05-08';
      const expiry = h.createExpiry();
      assert.equal(await expiry.loadFirstScanDate(), expectedDate);
      assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanAt,
        (localFirst ? later : first).firstScanAt / 1000);
      assert.equal(await expiry.recordFirstScan(localDate(2026, 4, 1)), expectedDate);
      assert.equal(await expiry.loadFirstScanDate(), expectedDate);
      assert.equal(h.state.writes.length, 0, 'an existing server record must never be rewritten');
    }
  }
});

test('legacy time formats retain the earliest scan when mixed with newer records', async () => {
  const timestamp = localDate(2026, 7, 27).getTime();
  for (const data of [{ time: timestamp }, JSON.stringify({ time: timestamp }), [{ time: timestamp }],
    { time: String(timestamp) }, '{time:' + timestamp + '}',
    { time: timestamp / 1000 }, { time: String(timestamp / 1000) }, [{ time: timestamp / 1000 }]]) {
    const h = setup({ today: localDate(2027, 1, 27), records: [scan('2026-10-23'), { data }] });
    assert.equal(await h.createExpiry().recordFirstScan(localDate(2027, 1, 27)), '2026-07-27');
    await h.page.openBPReader();
    assert.equal(h.state.modals[0].content, '已到期，该功能无法使用，请及时续费');
    assert.equal(h.state.navigations.length, 0);
    assert.equal(h.state.writes.length, 0);
  }
});

test('legacy and invalid local caches cannot replace the server date or prevent an expiry check', async () => {
  for (const cache of [{ time: localDate(2026, 7, 27).getTime() }, '{time:bad-cache}']) {
    const h = setup({ records: [scan('2026-10-23')] });
    h.storage.set('bp_reader_first_scan:https://test.invalid:user-1', cache);
    assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-10-23');
    assert.equal(h.state.writes.length, 0);
    assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20261023);
    assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-10-23');
    assert.equal(h.state.writes.length, 0);
  }
});

test('a missing server record is not restored from cache by displaying expiry or clicking scan', async () => {
  for (const cache of [scan('2026-05-08').data, { time: 1778209393 }, '{time:bad-cache}']) {
    const h = setup({ today: localDate(2026, 11, 5), records: [] });
    h.storage.set('bp_reader_first_scan:https://test.invalid:user-1', cache);
    const expiry = h.createExpiry();
    assert.equal(await expiry.loadFirstScanDate(), '');
    await h.page.refreshBPReaderExpiry();
    await h.page.openBPReader();
    assert.equal(h.page.bpReaderExpiryMessage, '');
    assert.equal(h.state.modals.length, 0);
    assert.equal(h.state.toasts.length, 0);
    assert.equal(h.state.navigations.length, 1);
    assert.equal(h.state.writes.length, 0);
    assert.equal(await expiry.recordFirstScan(localDate(2026, 11, 5)), '2026-11-05');
    assert.equal(h.state.writes.length, 1, 'only an actual scan may create the missing record');
    assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20261105);
  }
});

test('iOS local time strings keep their calendar date and support both warning and expired scan checks', async () => {
  const originalZone = process.env.TZ;
  try {
    for (const zone of ['Asia/Shanghai', 'America/Los_Angeles']) {
      process.env.TZ = zone;
      for (const data of ['{time:"2026-05-08 00:30:13"}', '{time:"2026-05-08"}',
        JSON.stringify({ time: '2026-05-08 11:03:13' }), [{ time: '2026-05-08 11:03:13' }]]) {
        const h = setup({ records: [{ data }] });
        assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-05-08');
        for (const day of [5, 6, 7, 8]) {
          h.setNow(localDate(2026, 11, day, 0));
          await h.page.refreshBPReaderExpiry();
          assert.equal(h.page.bpReaderExpiryMessage, day < 8 ?
            '即将到期，请及时续费' : '已到期，该功能无法使用，请及时续费');
          await h.page.openBPReader();
          assert.equal(h.state.modals.length, day < 8 ? 0 : 1);
        }
        assert.equal(h.state.navigations.length, 3);
        assert.equal(h.state.modals[0].content, '已到期，该功能无法使用，请及时续费');
        assert.equal(h.state.toasts.length, 0);
        assert.equal(await h.createExpiry().recordFirstScan(localDate(2026, 11, 8)), '2026-05-08');
        assert.equal(h.state.writes.length, 0);
      }
    }
  } finally {
    if (originalZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalZone;
  }
});

test('current record fields take priority over legacy time and invalid dates still block entry', async () => {
  const data = { ...scan('2026-07-27').data, time: localDate(2026, 6, 1).getTime() };
  const h = setup({ records: [{ data }] });
  assert.equal(await h.createExpiry().loadFirstScanDate(), '2026-07-27');
  for (const invalid of [null, '', 'bad-time', 0, -1, 1.5, Infinity, 9e15,
    '2026-02-30 11:03:13', '2026-05-08 24:00:00', '2026-05-08 11:60:00', '2026-05-08 11:03:60']) {
    const invalidRecord = setup({ records: [{ data: { time: invalid } }] });
    await invalidRecord.page.openBPReader();
    assert.equal(invalidRecord.state.navigations.length, 0);
    assert.equal(invalidRecord.state.toasts.length, 1);
    assert.equal(invalidRecord.state.writes.length, 0);
  }
  for (const invalid of [{ ...data, firstScanAt: 0 }, { ...data, firstScanDay: 20260230 }]) {
    const invalidRecord = setup({ records: [{ data: invalid }] });
    await assert.rejects(invalidRecord.createExpiry().loadFirstScanDate(), /Invalid BP reader/);
    assert.equal(invalidRecord.state.writes.length, 0);
  }
});

test('a failed first-scan upload is not retried by expiry checks; the next actual scan can create the record', async () => {
  for (const failure of ['failure', 'saveFailure']) {
    const h = setup({ records: [] });
    const expiry = h.createExpiry();
    h.state[failure] = true;
    await assert.rejects(expiry.recordFirstScan(localDate(2026, 7, 27)));
    assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20260727);
    h.state[failure] = false;
    const writesAfterFailure = h.state.writes.length;
    assert.equal(await expiry.loadFirstScanDate(), '');
    await h.page.openBPReader();
    assert.equal(h.page.bpReaderExpiryMessage, '');
    assert.equal(h.state.modals.length, 0);
    assert.equal(h.state.writes.length, writesAfterFailure);
    assert.equal(await expiry.recordFirstScan(localDate(2026, 7, 28)), '2026-07-28');
    assert.equal(h.state.writes.length, writesAfterFailure + 1);
    assert.equal(await expiry.loadFirstScanDate(), '2026-07-28');
  }
});

test('an earlier remote scan wins over a later local scan, and data formats remain compatible', async () => {
  for (const serialize of [value => value, JSON.stringify, value => [value],
    value => JSON.stringify(value).replace(/"/g, '')]) {
    const h = setup({ records: [{ data: serialize(scan('2026-07-27').data) }] });
    assert.equal(await h.createExpiry().recordFirstScan(localDate(2026, 10, 23)), '2026-07-27');
    assert.equal(h.storage.get(storageKeys(h.storage)[0]).firstScanDay, 20260727);
    assert.equal(h.state.writes.length, 0);
  }
});

test('first scan caches are isolated by account and host; stale account requests cannot save', async () => {
  const h = setup({ records: [] });
  await h.createExpiry().recordFirstScan(localDate(2026, 7, 27));
  h.state.records = [];
  assert.equal(await h.createExpiry('https://other.invalid').loadFirstScanDate(), '');
  const oldAccount = h.createExpiry();
  h.storage.set('userid', 'user-2');
  h.storage.set('token', 'token-2');
  assert.equal(await h.createExpiry().loadFirstScanDate(), '');
  await assert.rejects(oldAccount.recordFirstScan(localDate(2026, 10, 23)), /account changed/);
  assert.equal(h.state.writes.length, 1);
  let release;
  h.state.pending = new Promise(resolve => { release = resolve; });
  const reading = h.createExpiry().loadFirstScanDate();
  h.storage.set('token', 'token-3');
  release();
  await assert.rejects(reading, /account changed/);
  assert.equal(h.state.writes.length, 1);
});

test('simultaneous first-scan callbacks share persistence and keep the earliest timestamp', async () => {
  const h = setup({ records: [] });
  let release;
  h.state.pending = new Promise(resolve => { release = resolve; });
  const expiry = h.createExpiry();
  const first = expiry.recordFirstScan(localDate(2026, 7, 27));
  const second = expiry.recordFirstScan(localDate(2026, 10, 23));
  release();
  assert.deepEqual(await Promise.all([first, second]), ['2026-07-27', '2026-07-27']);
  assert.equal(h.state.requests.length, 1);
  assert.equal(h.state.writes.length, 1);
});

test('an in-flight read-only check does not swallow an actual first scan or initiate its upload', async () => {
  const h = setup({ records: [] });
  let release;
  h.state.pending = new Promise(resolve => { release = resolve; });
  const expiry = h.createExpiry();
  const reading = expiry.loadFirstScanDate();
  const recording = expiry.recordFirstScan(localDate(2026, 7, 27));
  assert.equal(h.state.writes.length, 0);
  release();
  assert.deepEqual(await Promise.all([reading, recording]), ['', '2026-07-27']);
  assert.equal(h.state.requests.length, 2);
  assert.equal(h.state.writes.length, 1);
});
