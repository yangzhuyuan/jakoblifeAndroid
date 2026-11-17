const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/Main.vue'), 'utf8');
const methods = source.slice(source.indexOf('\t\t\tasync syncEnvironmentSnapshot()'),
  source.indexOf('\t\t\tonDeviceBindingStateChanged('));
const flush = () => new Promise(resolve => setImmediate(resolve));

function setup() {
  const storage = new Map([['token', 'test-token'], ['userid', 'user-1']]);
  const state = {
    queries: [], reports: [], logs: [],
    timezone: 'Asia/Shanghai', offset: 480,
    info: { osLanguage: 'zh-Hans-CN', platform: 'ios', deviceBrand: 'Apple', osVersion: '18' },
    current: { ianaTimezoneId: 'Asia/Shanghai', utcOffsetMinutes: 480, systemLanguage: 'zh', systemLocale: 'zh-CN' }
  };
  const context = vm.createContext({
    uni: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      getSystemInfoSync: () => state.info
    },
    // 持久化原生 API 与本次比较逻辑无关，测试使用 uni 存储分支。
    plus: { os: { name: '' } },
    getDeviceTimeZone: () => state.timezone,
    getDeviceTimezoneOffsetMinutes: () => state.offset,
    console: { log: (...args) => state.logs.push(args) }
  });
  const page = vm.runInContext('({' + methods + '})', context);
  Object.assign(page, {
    $url_APP_IP: 'https://test.invalid',
    $get: async (url, params, headers) => {
      state.queries.push({ url, params, headers });
      if (state.queryWait) await state.queryWait;
      if (state.queryFailure) return { code: 500, msg: 'query failed' };
      return { code: 200, data: state.current };
    },
    $myRequest: async (url, method, data, headers) => {
      state.reports.push({ url, method, data: JSON.parse(JSON.stringify(data)), headers });
      if (state.reportWait) await state.reportWait;
      if (state.reportFailure) return { code: 500, msg: 'report failed' };
      state.current = { ...data };
      return { code: 200 };
    }
  });
  return { page, state, storage };
}

test('equivalent simplified Chinese locale spellings do not upload repeatedly', async () => {
  const locales = ['zh-CN', 'zh-Hans-CN', 'zh-Hans', 'zh_Hans_CN', 'ZH-cn', ' zh-CN ', 'zh-SG'];
  for (const savedLocale of locales) {
    for (const phoneLocale of locales.filter(value => value === value.trim())) {
      const h = setup();
      h.state.current.systemLocale = savedLocale;
      h.state.info.osLanguage = phoneLocale;
      await h.page.syncEnvironmentSnapshot();
      await h.page.syncEnvironmentSnapshot();
      assert.equal(h.state.reports.length, 0, `${savedLocale} / ${phoneLocale}`);
    }
  }
});

test('systemLanguage compares primary language; systemLocale still detects script changes', async () => {
  for (const language of ['zh', 'zh-CN', 'zh-Hans', 'zh-Hans-CN']) {
    const h = setup();
    h.state.current.systemLanguage = language;
    await h.page.syncEnvironmentSnapshot();
    assert.equal(h.state.reports.length, 0, language);
  }
  for (const locale of ['zh-Hant', 'zh-TW', 'zh-HK', 'en-US']) {
    const h = setup();
    h.state.info.osLanguage = locale;
    await h.page.syncEnvironmentSnapshot();
    assert.equal(h.state.reports.length, 1, locale);
    assert.equal(h.state.reports[0].data.systemLocale, locale);
  }
});

test('other language regions remain distinct', async () => {
  const h = setup();
  Object.assign(h.state.current, { systemLanguage: 'en', systemLocale: 'en-US' });
  h.state.info.osLanguage = 'en-GB';
  await h.page.syncEnvironmentSnapshot();
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.state.reports[0].data.systemLocale, 'en-GB');
});

test('missing server snapshot uploads once with raw locale, original payload and second precision', async () => {
  for (const missing of [null, undefined, '', [], {}]) {
    const h = setup();
    h.state.current = missing;
    await h.page.syncEnvironmentSnapshot();
    assert.equal(h.state.reports.length, 1);
    const report = h.state.reports[0];
    assert.equal(report.method, 'PATCH');
    assert.equal(report.url, 'https://test.invalid/prod-api/device_app/base_info/add');
    assert.equal(report.headers.Authorization, 'Bearer test-token');
    assert.equal(report.data.systemLocale, 'zh-Hans-CN');
    assert.equal(report.data.systemLanguage, 'zh');
    assert.equal(report.data.mobilePlatform, 'ios');
    assert.match(report.data.observedTime, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    assert.match(report.data.sourceEventId, /^[\da-f-]{36}$/);
    assert.ok(report.data.clientInstanceId);
    assert.equal(Object.keys(h.state.queries[0].params).length, 0);
    await h.page.syncEnvironmentSnapshot();
    assert.equal(h.state.reports.length, 1);
  }
});

test('timezone and daylight saving offset changes still trigger one report', async () => {
  for (const change of [{ timezone: 'America/New_York', offset: -300 }, { offset: 420 }]) {
    const h = setup();
    Object.assign(h.state, change);
    await h.page.syncEnvironmentSnapshot();
    await h.page.syncEnvironmentSnapshot();
    assert.equal(h.state.reports.length, 1);
    const diagnostic = h.state.logs.find(log => log[0] === '[Environment] 环境变化字段');
    assert.ok(JSON.parse(diagnostic[1]).some(diff => diff.field === 'utcOffsetMinutes'));
  }
});

test('simultaneous calls share the active task and do not duplicate initial upload', async () => {
  const h = setup();
  h.state.current = null;
  let release;
  h.state.reportWait = new Promise(resolve => { release = resolve; });
  const first = h.page.syncEnvironmentSnapshot();
  await flush();
  const repeated = Array.from({ length: 8 }, () => h.page.syncEnvironmentSnapshot());
  assert.equal(h.state.reports.length, 1);
  release();
  await Promise.all([first, ...repeated]);
  assert.equal(h.state.reports.length, 1);
  assert.equal(h.page._environmentSnapshotTask, null);
});

test('a real change while uploading is checked again and is not suppressed', async () => {
  const h = setup();
  h.state.current = null;
  let release;
  h.state.reportWait = new Promise(resolve => { release = resolve; });
  const first = h.page.syncEnvironmentSnapshot();
  await flush();
  h.state.info.osLanguage = 'en-US';
  const next = h.page.syncEnvironmentSnapshot();
  release();
  await Promise.all([first, next]);
  assert.equal(h.state.reports.length, 2);
  assert.equal(h.state.reports[1].data.systemLocale, 'en-US');
});

test('query or upload failure is not cached as a successful snapshot', async () => {
  const h = setup();
  h.state.current = null;
  h.state.queryFailure = true;
  await assert.rejects(h.page.syncEnvironmentSnapshot(), /query failed/);
  assert.equal(h.state.reports.length, 0);
  h.state.queryFailure = false;
  h.state.reportFailure = true;
  await assert.rejects(h.page.syncEnvironmentSnapshot(), /report failed/);
  assert.equal(h.state.reports.length, 1);
  h.state.reportFailure = false;
  await h.page.syncEnvironmentSnapshot();
  assert.equal(h.state.reports.length, 2);
});

test('account switch or page disposal while querying prevents stale upload', async () => {
  for (const action of ['account', 'dispose']) {
    const h = setup();
    h.state.current = null;
    let release;
    h.state.queryWait = new Promise(resolve => { release = resolve; });
    const pending = h.page.syncEnvironmentSnapshot();
    if (action === 'account') h.storage.set('userid', 'user-2');
    else h.page._environmentSnapshotDisposed = true;
    release();
    await pending;
    assert.equal(h.state.reports.length, 0);
  }
});
