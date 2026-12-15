const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const flush = () => new Promise(resolve => setImmediate(resolve));
const smoothFile = 'pages/tabBar/main/report_all_type/Smooth_BP_Data.vue';
const weekFile = 'pages/tabBar/main/globalweather/day_monitoring_report_7.vue';
const continuousFiles = ['pages/tabBar/tendency/Report.vue', 'pages/tabBar/tendency/dtyulanya.vue'];
const event = 'HEALTH_REMINDER_TIMEZONE_CHANGED';

function setup(zone = 'Asia/Shanghai', jsZone = zone, iso = '2026-11-28T03:00:00Z') {
  process.env.TZ = jsZone;
  let nativeZone = zone, now = Date.parse(iso);
  const storage = new Map([['userid', 'one'], ['token', 'token']]);
  const listeners = new Map(), requests = [], timers = [];
  const offset = at => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: nativeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
    const p = key => parts.find(x => x.type === key).value;
    return Date.parse(['year', 'month', 'day'].map(p).join('-') + 'T' + ['hour', 'minute', 'second'].map(p).join(':') + 'Z') - Math.floor(at / 1000) * 1000;
  };
  const context = vm.createContext({ Intl, Date: class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; }
  }, console: { log() {}, warn() {}, error() {} }, setTimeout: fn => { timers.push(fn); return timers.length; },
  plus: { os: { name: 'Android' }, android: { importClass: () => ({ getDefault: () => ({
    getID: () => nativeZone, getOffset: offset, getRawOffset: () => offset(now), getDSTSavings: () => 0
  }) }) } },
  uni: { getStorageSync: key => storage.get(key) ?? '', setStorageSync: (key, value) => storage.set(key, value),
    setNavigationBarTitle() {}, $on: (key, fn) => listeners.set(key, fn),
    $off: (key, fn) => { if (listeners.get(key) === fn) listeners.delete(key); }, request: options => requests.push({ ...options, direct: true }) },
  mapState: () => ({}), mapMutations: () => ({ setBloodPressureLevel() {} }), excludeBPReaderDevices: rows => rows });
  const stripImports = s => s.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '');
  for (const name of ['timezone', 'measurementTime', 'reportTimezone']) {
    vm.runInContext(stripImports(read('pages/api/unitls/' + name + '.js')).replace(/\bexport /g, ''), context);
  }
  function load(file) {
    const mod = vm.runInContext(stripImports(read(file).split('<script>')[1].split('</script>')[0]).replace('export default', 'globalThis.component ='), context);
    const request = (url, data) => new Promise((resolve, reject) => requests.push({ url, data, resolve, reject }));
    const page = Object.assign({ $t: (key, params) => params ? params.date : key, $i18n: { locale: 'zh-CN' },
      $url_APP_IP: 'api', $url_getInfo: '/info', $url_queryDevices: '/devices', $url_get_trend_data: '/trend',
      $url_query_month_avg: '/average', $url_query_log_v2: '/history', $get: request, $post: request,
      $nextTick: fn => fn(), $forceUpdate() {} }, mod.methods);
    Object.assign(page, mod.data.call(page));
    for (const [key, get] of Object.entries(mod.computed || {})) Object.defineProperty(page, key, { get: () => get.call(page) });
    return { page, mod, show: () => mod.onShow.call(page), hide: () => mod.onHide.call(page), unload: () => mod.onUnload.call(page) };
  }
  return { context, storage, requests, listeners, timers, load, zone: z => { nativeZone = z; }, time: t => { now = Date.parse(t); } };
}

for (const [zone, jsZone, day, expectedOffset] of [
  ['Asia/Shanghai', 'Asia/Shanghai', '2026-11-27', '+08:00'],
  ['America/Los_Angeles', 'America/Los_Angeles', '2026-11-25', '-08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-11-25', '-08:00'],
  ['Asia/Shanghai', 'America/Los_Angeles', '2026-11-27', '+08:00'],
  ['Asia/Kathmandu', 'Asia/Shanghai', '2026-11-26', '+05:45']
]) {
  for (const file of [smoothFile, weekFile]) test(path.basename(file) + ': server clock retained in ' + zone + ', WebView ' + jsZone, () => {
    const h = setup(zone, jsZone), r = h.load(file); r.show();
    const fullTime = day + ' 12:34:56', row = r.page.processRetVarList(fullTime + ',125,75,70')[0];
    assert.ok(row, 'a valid local-date measurement is retained');
    assert.equal(row.time, day + ' 12:34');
    assert.equal(row.timestamp, Date.parse(fullTime.replace(' ', 'T') + expectedOffset));
    assert.equal(row.period, 'day');
    assert.equal(h.listeners.size, 1);
    if (file === smoothFile) assert.ok(r.page.getTargetDateSet().has(day));
    else assert.equal(r.page.currentDateTime, h.context.getLocalTimeAllJSON().YMDHMS);
    r.show(); assert.equal(h.listeners.size, 1);
    r.hide(); assert.equal(h.listeners.size, 0);
    r.unload(); assert.equal(h.listeners.size, 0);
  });
}

test('smooth report freezes dates across midnight and refreshes on a timezone event', async () => {
  const h = setup('America/Los_Angeles', 'Asia/Shanghai', '2026-11-27T23:59:59-08:00'), r = h.load(smoothFile); r.show();
  const old = h.requests[0], dates = Array.from(r.page.getTargetDateSet());
  h.time('2026-11-28T00:00:01-08:00');
  assert.deepEqual(Array.from(r.page.getTargetDateSet()), dates);
  old.resolve({ code: 200, data: { retVarList: '2026-11-25 20:00:00,120,80,70' } }); await flush();
  assert.equal(r.page.dataList.length, 1);
  h.zone('Asia/Shanghai'); h.listeners.get(event).call(r.page);
  assert.equal(r.page.dataList.length, 0);
  assert.deepEqual(Array.from(r.page.getTargetDateSet()), ['2026-11-26', '2026-11-27']);
});

for (const file of [smoothFile, weekFile]) test(path.basename(file) + ': old detail/failed requests cannot replace refreshed data', async () => {
  const h = setup(), r = h.load(file); r.show(); const old = h.requests[0];
  h.zone('America/Los_Angeles'); h.listeners.get(event).call(r.page);
  const latest = h.requests.filter(x => x.url.endsWith('get_retVarList')).at(-1);
  latest.resolve({ code: 200, data: { retVarList: '2026-11-25 20:00:00,125,75,70' } }); await flush();
  const rows = () => r.page.dataList || r.page.monitorData;
  assert.equal(rows().length, 1);
  old.resolve({ code: 200, data: { retVarList: '2026-11-27 20:00:00,190,120,70' } }); await flush();
  assert.equal(rows()[0].systolic, '125');
  r.show(); const failed = h.requests.filter(x => x.url.endsWith('get_retVarList')).at(-1);
  r.show(); const good = h.requests.filter(x => x.url.endsWith('get_retVarList')).at(-1);
  good.resolve({ code: 200, data: { retVarList: '2026-11-25 20:00:00,126,76,71' } }); await flush();
  failed.reject(new Error('late network error')); await flush();
  assert.equal(rows()[0].systolic, '126');
});

test('7-day trend groups absolute timestamps by the native local date and ignores old trend/average responses', async () => {
  const h = setup(), r = h.load(weekFile); r.show();
  const oldAverage = h.requests.find(x => x.url.endsWith('/average')), oldTrend = h.requests.find(x => x.url.endsWith('/trend'));
  h.zone('America/Los_Angeles'); h.listeners.get(event).call(r.page);
  const at = Date.parse('2026-11-27T10:00:00+08:00'); // Nov 26 evening in LA.
  const latestTrend = h.requests.filter(x => x.url.endsWith('/trend')).at(-1);
  latestTrend.resolve({ code: 200, data: { highPressure: [[123, at]], lowPressure: [[76, at]] } }); await flush();
  assert.equal(r.page.chartData.series[0].data[5], 123);
  assert.equal(r.page.chartData.series[0].data[6], null);
  assert.equal(r.page.chartData.categories[6], '11/27');
  const goodAverage = h.requests.filter(x => x.url.endsWith('/average')).at(-1);
  goodAverage.resolve({ code: 200, data: { avg: { highPressure: 123, lowPressure: 76 } } }); await flush();
  const chart = JSON.stringify(r.page.chartData);
  oldAverage.resolve({ code: 200, data: { avg: { highPressure: 999, lowPressure: 999 } } });
  oldTrend.resolve({ code: 200, data: { highPressure: [[999, at]], lowPressure: [[999, at]] } }); await flush();
  assert.equal(JSON.stringify(r.page.chartData), chart); assert.equal(r.page.stats.avg7d.systolic, 123);
  h.zone('Asia/Shanghai'); h.listeners.get(event).call(r.page);
  assert.equal(r.page.stats.avg7d.systolic, '-'); assert.equal(r.page.chartData.categories.length, 0);
});

for (const file of continuousFiles) {
  test(path.basename(file) + ': refresh preserves the selected date/period and drops old device callbacks and delayed work', async () => {
    const h = setup(), r = h.load(file); Object.assign(r.page, { pacitime: '2026-11-20 00:00:00', period: '1W', filterVarList: 'week' });
    r.show(); const oldInfo = h.requests[0], devices = h.requests[1];
    devices.success({ data: { code: 200, rows: [] } });
    const oldDetail = h.requests.find(x => x.url.endsWith('get_retVarList'));
    h.zone('America/Los_Angeles'); h.listeners.get(event).call(r.page);
    const beforeTimers = h.requests.length; h.timers.forEach(fn => fn());
    assert.equal(h.requests.length, beforeTimers);
    oldInfo.resolve({ code: 200, data: { nickName: 'old', birthTime: 50, sex: '0' } });
    oldDetail.resolve({ code: 200, data: { retVarList: '2026-11-19 20:00:00,190,120,70' } }); await flush();
    assert.notEqual(r.page.name, 'old'); assert.equal(r.page.listall.length, 0);
    devices.success({ data: { code: 200, rows: [] } });
    assert.equal(h.requests.length, beforeTimers);
    assert.equal(r.page.pacitime, '2026-11-20 00:00:00'); assert.equal(r.page.period, '1W');
    r.page.get_retVarList(); const fresh = h.requests.at(-1);
    fresh.resolve({ code: 200, data: { retVarList: '2026-11-19 20:00:00,120,80,70' } }); await flush();
    assert.equal(r.page.listall[0].date, '2026-11-19'); assert.equal(r.page.listall[0].time, '20:00:00');
    r.hide(); assert.equal(h.listeners.size, 0);
  });

  test(path.basename(file) + ': weight query calendar periods remain identical in China, LA and stale WebViews', () => {
    for (const [zone, jsZone] of [['Asia/Shanghai', 'Asia/Shanghai'], ['America/Los_Angeles', 'America/Los_Angeles'],
      ['America/Los_Angeles', 'Asia/Shanghai'], ['Asia/Shanghai', 'America/Los_Angeles']]) {
      const h = setup(zone, jsZone), r = h.load(file); r.page.pacitime = '2026-11-27 00:00:00';
      for (const [period, date] of [['1D', '2026-11-27'], ['2D', '2026-11-26'], ['1W', '2026-11-21'],
        ['2W', '2026-11-14'], ['3W', '2026-11-07'], ['1M', '2026-10-27'], ['2M', '2026-09-27'], ['3M', '2026-08-27']]) {
        r.page.period = period; r.page.query_log_v22(['one']);
        assert.equal(h.requests.at(-1).data.startTime, date + ' 00:00:00');
        assert.equal(h.requests.at(-1).data.endTime, '2026-11-27 23:59:59');
      }
      r.page.period = '1M'; r.page.pacitime = '2026-03-31 00:00:00'; r.page.query_log_v22(['one']);
      assert.equal(h.requests.at(-1).data.startTime, '2026-03-03 00:00:00', 'preserve existing calendar-month rollover policy');
    }
  });
}

for (const file of [smoothFile, weekFile, ...continuousFiles]) test(path.basename(file) + ': account change or leaving a page rejects pending report data', async () => {
  for (const action of ['account', 'hide']) {
    const h = setup(), r = h.load(file); r.page.pacitime = '2026-11-28 00:00:00';
    if (continuousFiles.includes(file)) r.page.get_retVarList(); else r.show();
    const pending = h.requests.find(x => x.url.endsWith('get_retVarList'));
    if (action === 'account') h.storage.set('userid', 'two'); else r.hide();
    pending.resolve({ code: 200, data: { retVarList: '2026-11-27 20:00:00,190,120,70' } }); await flush();
    assert.equal((r.page.dataList || r.page.monitorData || r.page.listall).length, 0);
  }
});
