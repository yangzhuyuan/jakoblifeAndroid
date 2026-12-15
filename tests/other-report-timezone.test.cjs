const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const flush = () => new Promise(resolve => setImmediate(resolve));
const supplementFile = 'pages/tabBar/tendency/supplement.vue';
async function resolveDetails(requests, from, raw) {
  // Bounded workers may enqueue more batches after each group completes.
  for (let pass = 0; pass < 40; pass++) {
    const pending = requests.slice(from).filter(r => r.url.endsWith('get_retVarList') && !r.settled);
    if (!pending.length) break;
    pending.forEach(r => { r.settled = true; r.resolve({ code: 200, data: { retVarList: raw } }); });
    await flush();
  }
}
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
  for (const name of ['timezone', 'measurementTime', 'reportTimezone', 'monitorReport', 'continuousReport']) {
    vm.runInContext(stripImports(read('pages/api/unitls/' + name + '.js')).replace(/\bexport /g, ''), context);
  }
  function load(file) {
    const mod = vm.runInContext(stripImports(read(file).split('<script>')[1].split('</script>')[0]).replace('export default', 'globalThis.component ='), context);
    const request = (url, data, header, options) => new Promise((resolve, reject) => requests.push({ url, data, header, options, resolve, reject }));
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

// Exercise the page entry and outgoing request, not just the ready-date helper.
const allReportFiles = ['pages/tabBar/main/globalweather/hour_monitoring_report_24.vue', weekFile, smoothFile, ...continuousFiles];
function finishReportDeviceQuery(h, file) {
  if (continuousFiles.includes(file)) h.requests.filter(r => r.direct && r.url.endsWith('/devices')).at(-1)
    .success({ data: { code: 200, rows: [] } });
}
for (const [zone, jsZone, today, yesterday, offset] of [
  ['Asia/Shanghai', 'America/Los_Angeles', '2026-12-01', '2026-11-30', '+08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-12-01', '2026-11-30', '-08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-12-04', '2026-12-03', '-08:00'],
  ['Asia/Kathmandu', 'Asia/Shanghai', '2026-12-04', '2026-12-03', '+05:45'],
  ['Asia/Singapore', 'America/Los_Angeles', '2026-12-04', '2026-12-03', '+08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-11-30', '2026-11-29', '-08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-12-31', '2026-12-30', '-08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-03-08', '2026-03-07', '-07:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-11-01', '2026-10-31', '-08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2028-02-29', '2028-02-28', '-08:00']
]) for (const clock of ['06:59:59', '07:00:00', '07:00:01']) for (const file of allReportFiles) {
  test(`${path.basename(file)}: outgoing profDate uses ${zone} ${today} ${clock} despite stale WebView`, async () => {
    const h = setup(zone, jsZone, today+'T'+clock+offset), r = h.load(file);
    if (continuousFiles.includes(file)) Object.assign(r.page, { selectedYmd: today, period: '1D', filterVarList: 'JLvFLGvJL01v1D' });
    r.show(); finishReportDeviceQuery(h, file);
    const ready = clock < '07:00:00' ? yesterday : today;
    const batch = ready;
    const details = () => h.requests.filter(req => req.url.endsWith('/get_retVarList'));
    assert.deepEqual(details().map(req => req.data.profDate), [batch+' 00:00:00']);
    assert.equal(h.context.resolveReportProfYmd(), batch);
    assert.equal(h.context.resolveChinaReportReadyYmd(), ready, 'legacy entry uses the same phone-local rule');
    for (const req of h.requests.filter(req => req.url.endsWith('/get_finalRetVarList'))) assert.equal(req.data.profDate, ready+' 00:00:00');
    await resolveDetails(h.requests, 0, '');
    assert.equal(details().length, 1, 'empty reports must not advance or backfill the chosen batch');
    if (file !== smoothFile) {
      const endpoint = file === weekFile ? '/average' : '/get_finalRetVarList';
      assert.equal(h.requests.filter(req => req.url.endsWith(endpoint)).length, 1);
    }
    for (const req of h.requests.filter(req => req.url.endsWith('/get_finalRetVarList'))) assert.equal(req.data.profDate, ready+' 00:00:00');
    if (file.includes('hour_monitoring')) {
      const start = h.context.shiftCalendarDay(ready, -1);
      assert.equal(r.page.monitorInfo.startTime, start+' 06:00:00');
      assert.equal(r.page.monitorInfo.endTime, ready+' 06:00:00');
    }
  });
}

for (const [zone, offset] of [['Asia/Shanghai', '+08:00'], ['America/Los_Angeles', '-08:00']]) {
  test(`24-hour summary retains the original ready date while details cross 07:00: ${zone}`, async () => {
    const h = setup(zone, 'Asia/Shanghai', '2026-12-04T06:59:59'+offset), r = h.load(allReportFiles[0]);
    r.show();
    const detail = h.requests.find(req => req.url.endsWith('/get_retVarList'));
    const detailDay = '2026-12-03';
    assert.equal(detail.data.profDate, detailDay+' 00:00:00');
    h.time('2026-12-04T07:00:00'+offset);
    await resolveDetails(h.requests, 0, '');
    assert.equal(h.requests.find(req => req.url.endsWith('/get_finalRetVarList')).data.profDate, '2026-12-03 00:00:00');
    const from = h.requests.length;
    r.show();
    await resolveDetails(h.requests, from, '');
    assert.equal(h.requests.slice(from).find(req => req.url.endsWith('/get_finalRetVarList')).data.profDate, '2026-12-04 00:00:00');
    assert.equal(h.requests.slice(from).find(req => req.url.endsWith('/get_retVarList')).data.profDate,
      '2026-12-04 00:00:00');
  });

  for (const file of continuousFiles) {
    for (const clock of ['06:59:59', '07:00:00']) test(`${path.basename(file)}: all continuous periods share the local ready date in ${zone} at ${clock}`, () => {
      for (const period of ['1D', '2D', '3D', '4D', '5D', '6D', '1W', '2W', '3W', '1M', '2M', '3M']) {
        const h = setup(zone, 'Asia/Shanghai', '2026-12-04T'+clock+offset), r = h.load(file);
        Object.assign(r.page, { selectedYmd: '2026-12-04', period, filterVarList: 'JLvFLGvJL01v'+period });
        r.page.get_retVarList();
        const originalBatch = r.page.pacitime;
        r.page.get_finalRetVarList();
        const summaryDay = clock < '07:00:00' ? '2026-12-03' : '2026-12-04';
        const detailDay = summaryDay;
        const detail = h.requests.find(req => req.url.endsWith('/get_retVarList'));
        const summary = h.requests.find(req => req.url.endsWith('/get_finalRetVarList'));
        assert.equal(detail.data.profDate, detailDay+' 00:00:00');
        assert.equal(detail.data.filterVarList, 'JLvFLGvJL01v'+period);
        assert.equal(summary.data.profDate, summaryDay+' 00:00:00');
        assert.equal(summary.data.period, period);
        assert.equal(r.page.pacitime, originalBatch, 'summary must not overwrite the detail/export batch');
      }
    });

    test(`${path.basename(file)}: historical summary selection never jumps to today in ${zone}`, () => {
      const h = setup(zone, 'Asia/Shanghai', '2026-12-04T08:00:00'+offset), r = h.load(file);
      Object.assign(r.page, { selectedYmd: '2026-11-20', period: '1W', filterVarList: 'JLvFLGvJL01v1W' });
      r.page.get_retVarList(); r.page.get_finalRetVarList();
      assert.equal(h.requests.find(req => req.url.endsWith('/get_retVarList')).data.profDate,
        (zone === 'Asia/Shanghai' ? '2026-11-21' : '2026-11-20')+' 00:00:00');
      assert.equal(h.requests.find(req => req.url.endsWith('/get_finalRetVarList')).data.profDate,
        (zone === 'Asia/Shanghai' ? '2026-11-21' : '2026-11-20')+' 00:00:00');
    });
  }
}

for (const file of allReportFiles) test(path.basename(file)+': timezone event updates the outgoing batch without restarting the app', () => {
  const h = setup('Asia/Shanghai', 'Asia/Shanghai', '2026-11-30T23:00:00Z'), r = h.load(file);
  if (continuousFiles.includes(file)) Object.assign(r.page, { selectedYmd: '2026-12-01', period: '1D', filterVarList: 'JLvFLGvJL01v1D' });
  r.show(); finishReportDeviceQuery(h, file);
  assert.equal(h.requests.find(req => req.url.endsWith('/get_retVarList')).data.profDate, '2026-12-01 00:00:00');
  const from = h.requests.length;
  h.zone('America/Los_Angeles'); h.listeners.get(event).call(r.page); finishReportDeviceQuery(h, file);
  assert.deepEqual(h.requests.slice(from).filter(req => req.url.endsWith('/get_retVarList')).map(req => req.data.profDate), ['2026-11-30 00:00:00']);
});

for (const [zone, jsZone, day, expectedOffset] of [
  ['Asia/Shanghai', 'Asia/Shanghai', '2026-11-27', '+08:00'],
  ['America/Los_Angeles', 'America/Los_Angeles', '2026-11-25', '-08:00'],
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-11-25', '-08:00'],
  ['Asia/Shanghai', 'America/Los_Angeles', '2026-11-27', '+08:00'],
  ['Asia/Kathmandu', 'Asia/Shanghai', '2026-11-26', '+05:45']
]) {
  for (const file of [smoothFile, weekFile]) test(path.basename(file) + ': API detail clock in ' + zone + ', WebView ' + jsZone, () => {
    const h = setup(zone, jsZone), r = h.load(file); r.show();
    const fullTime = day + ' 12:34:56';
    const timestamp = Date.parse(fullTime.replace(' ', 'T') + '+08:00');
    const row = r.page.processRetVarList(fullTime + ',125,75,70')[0];
    assert.ok(row, 'a valid API-date measurement is retained');
    const expectedTime = fullTime.slice(0,16);
    assert.equal(row.time, expectedTime);
    assert.equal(row.timestamp, timestamp);
    assert.equal(row.period, r.page.getPeriod(expectedTime.slice(11)).period);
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
  await resolveDetails(h.requests, 0, '2026-11-26 20:00:00,120,80,70');
  assert.equal(r.page.dataList.length, 1);
  h.zone('Asia/Shanghai'); h.listeners.get(event).call(r.page);
  assert.equal(r.page.dataList.length, 0);
  assert.deepEqual(Array.from(r.page.getTargetDateSet()), ['2026-11-26', '2026-11-27']);
});

for (const file of [smoothFile, weekFile]) test(path.basename(file) + ': old detail/failed requests cannot replace refreshed data', async () => {
  const h = setup(), r = h.load(file); r.show(); const old = h.requests[0];
  const before = h.requests.length;
  h.zone('America/Los_Angeles'); h.listeners.get(event).call(r.page);
  const latest = h.requests.slice(before).filter(x => x.url.endsWith('get_retVarList'));
  latest.forEach(req => req.resolve({ code: 200, data: { retVarList: '2026-11-25 20:00:00,125,75,70' } })); await flush();
  const rows = () => r.page.dataList || r.page.monitorData;
  assert.equal(rows().length, 1);
  old.resolve({ code: 200, data: { retVarList: '2026-11-27 20:00:00,190,120,70' } }); await flush();
  assert.equal(rows()[0].systolic, '125');
  const prior = h.requests.length;r.show(); const failed = h.requests.slice(prior).filter(x => x.url.endsWith('get_retVarList'));
  h.storage.set('token', 'refreshed-token'); // A new session must not reuse an older pending failure.
  const next = h.requests.length;r.show(); const good = h.requests.slice(next).filter(x => x.url.endsWith('get_retVarList'));
  good.forEach(req => req.resolve({ code: 200, data: { retVarList: '2026-11-25 20:00:00,126,76,71' } })); await flush();
  failed.forEach(req => req.reject(new Error('late network error'))); await flush();
  assert.equal(rows()[0].systolic, '126');
});

test('7-day trend keeps API dates and query clocks after a timezone switch and ignores old responses', async () => {
  const h = setup(), r = h.load(weekFile); r.show();
  const oldAverage = h.requests.find(x => x.url.endsWith('/average')), oldTrend = h.requests.find(x => x.url.endsWith('/trend'));
  const before = h.requests.length;
  h.zone('America/Los_Angeles'); h.listeners.get(event).call(r.page);
  const at = Date.parse('2026-11-27T10:00:00+08:00'); // Nov 26 evening in LA.
  const latestTrend = h.requests.filter(x => x.url.endsWith('/trend')).at(-1);
  latestTrend.resolve({ code: 200, data: { highPressure: [[123, at]], lowPressure: [[76, at]] } }); await flush();
  assert.equal(r.page.chartData.series[0].data[5], null);
  assert.equal(r.page.chartData.series[0].data[6], 123);
  assert.equal(r.page.chartData.categories[6], '11/27');
  assert.equal(latestTrend.data.startTime, '2026-11-21 08:00:00');
  assert.equal(latestTrend.data.endTime, '2026-11-27 21:05:00');
  r.page.processTrendData({ data: { highPressure: [[123, at]], lowPressure: [[76, at]] } });
  assert.equal(r.page.chartData.series[0].data[5], null);
  assert.equal(r.page.chartData.series[0].data[6], 123);
  const latestAverage = h.requests.slice(before).find(x => x.url.endsWith('/average'));
  assert.ok(latestAverage);
  assert.equal(latestAverage.data.startTime, r.page.monitorInfo.startTime);
  assert.equal(latestAverage.data.endTime, r.page.monitorInfo.endTime);
  latestAverage.resolve({ code: 200, data: { avg: { highPressure: 125, lowPressure: 78 } } }); await flush();
  h.requests.slice(before).filter(x => x.url.endsWith('get_retVarList')).forEach(req =>
    req.resolve({ code: 200, data: { retVarList: '2026-11-27 10:00:00,123,76,70' } })); await flush();
  const chart = JSON.stringify(r.page.chartData);
  oldAverage.resolve({ code: 200, data: { avg: { highPressure: 999, lowPressure: 999 } } });
  oldTrend.resolve({ code: 200, data: { highPressure: [[999, at]], lowPressure: [[999, at]] } }); await flush();
  assert.equal(JSON.stringify(r.page.chartData), chart); assert.equal(r.page.stats.avg7d.systolic, 125);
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
    const freshStart = h.requests.length; r.page.get_retVarList();
    await resolveDetails(h.requests, freshStart, '2026-11-19 20:00:00,120,80,70');
    assert.equal(r.page.listall[0].date, '2026-11-19'); assert.equal(r.page.listall[0].time, '20:00:00');
    r.hide(); assert.equal(h.listeners.size, 0);
  });

  test(path.basename(file) + ': report weight queries preserve API clocks in every phone zone', () => {
    for (const [zone, jsZone] of [['Asia/Shanghai', 'Asia/Shanghai'], ['America/Los_Angeles', 'America/Los_Angeles'],
      ['America/Los_Angeles', 'Asia/Shanghai'], ['Asia/Shanghai', 'America/Los_Angeles']]) {
      const h = setup(zone, jsZone), r = h.load(file); r.page.pacitime = '2026-11-27 00:00:00';
      for (const [period, date] of [['1D', '2026-11-27'], ['2D', '2026-11-26'], ['1W', '2026-11-21'],
        ['2W', '2026-11-14'], ['3W', '2026-11-07'], ['1M', '2026-10-27'], ['2M', '2026-09-27'], ['3M', '2026-08-27']]) {
        r.page.period = period; r.page.query_log_v22(['one']);
        assert.equal(h.requests.at(-1).data.startTime, date + ' 00:00:00');
        assert.equal(h.requests.at(-1).data.endTime, '2026-11-27 23:59:59');
        assert.equal(h.requests.at(-1).options.preserveServerTime, true);
      }
      r.page.period = '1M'; r.page.pacitime = '2026-03-31 00:00:00'; r.page.query_log_v22(['one']);
      assert.equal(h.requests.at(-1).data.startTime, '2026-03-03 00:00:00', 'preserve existing calendar-month rollover policy');
    }
  });
}

for (const file of [smoothFile, weekFile, ...continuousFiles]) test(path.basename(file) + ': account change or leaving a page rejects pending report data', async () => {
  for (const action of ['account', 'hide']) {
    const h = setup(), r = h.load(file); r.page.pacitime = '2026-11-28 00:00:00'; r.page.period = '1D';
    if (continuousFiles.includes(file)) r.page.get_retVarList(); else r.show();
    const pending = h.requests.find(x => x.url.endsWith('get_retVarList'));
    if (action === 'account') h.storage.set('userid', 'two'); else r.hide();
    pending.resolve({ code: 200, data: { retVarList: '2026-11-27 20:00:00,190,120,70' } }); await flush();
    assert.equal((r.page.dataList || r.page.monitorData || r.page.listall).length, 0);
  }
});

for (const jsZone of ['Asia/Shanghai', 'America/Los_Angeles']) test('report date follows native timezone changes with a WebView cached in ' + jsZone, () => {
  const h = setup('America/Los_Angeles', jsZone, '2026-11-30T02:00:00Z'), s = h.load(supplementFile);
  s.show(); assert.equal(s.page.profDate, '2026-11-29');
  for (const [zone, date] of [['Asia/Shanghai', '2026-11-30'], ['America/Los_Angeles', '2026-11-29']]) {
    h.zone(zone);
    assert.equal(typeof h.listeners.get(event), 'function');
    h.listeners.get(event).call(s.page);
    assert.equal(s.page.profDate, date);
    assert.equal(s.page.getProfDateForNextPage(), date);
    assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, jsZone);
  }
  assert.equal(h.requests.length, 0, 'refreshing the date must not fetch reports');
});

test('report date refreshes after a timezone event was missed in the background and cleans up listeners', () => {
  const h = setup('America/Los_Angeles', 'Asia/Shanghai', '2026-11-30T02:00:00Z'), s = h.load(supplementFile);
  s.show(); s.show(); assert.equal(h.listeners.size, 1);
  s.hide(); assert.equal(h.listeners.size, 0);
  h.zone('Asia/Shanghai'); s.show();
  assert.equal(s.page.profDate, '2026-11-30');
  s.unload(); assert.equal(h.listeners.size, 0);
});

test('report date refresh preserves a manually selected calendar day and the other form fields', () => {
  const h = setup('America/Los_Angeles', 'Asia/Shanghai', '2026-11-30T02:00:00Z'), s = h.load(supplementFile);
  s.show(); s.page.bindDateChange({ detail: { value: '2026-11-20' } });
  Object.assign(s.page, { index1: '7', time: '06:30', time1: '22:00' });
  h.zone('Asia/Shanghai');
  assert.equal(typeof h.listeners.get(event), 'function');
  h.listeners.get(event).call(s.page); s.show();
  assert.equal(s.page.profDate, '2026-11-20');
  assert.equal(s.page.index1, '7'); assert.equal(s.page.time, '06:30'); assert.equal(s.page.time1, '22:00');
  assert.equal(s.page.getProfDateForNextPage(), '2026-11-21', 'retain the existing domestic batch mapping');
  h.zone('America/Los_Angeles'); h.listeners.get(event).call(s.page);
  assert.equal(s.page.profDate, '2026-11-20'); assert.equal(s.page.getProfDateForNextPage(), '2026-11-20');
});

test('the default report date advances on returning after local midnight while keeping the 07:00 batch rule', () => {
  const h = setup('America/Los_Angeles', 'Asia/Shanghai', '2026-11-29T23:59:59-08:00'), s = h.load(supplementFile);
  s.show(); assert.equal(s.page.profDate, '2026-11-29');
  h.time('2026-11-30T00:00:01-08:00'); s.show();
  assert.equal(s.page.profDate, '2026-11-30'); assert.equal(s.page.getProfDateForNextPage(), '2026-11-29');
  h.time('2026-11-30T07:00:00-08:00');
  assert.equal(s.page.getProfDateForNextPage(), '2026-11-30');
});

test('confirming before the timezone event arrives updates the displayed date and navigation together', () => {
  const h = setup('America/Los_Angeles', 'Asia/Shanghai', '2026-11-30T02:00:00Z'), s = h.load(supplementFile);
  const urls = []; h.context.uni.navigateTo = ({ url }) => urls.push(url);
  s.show(); Object.assign(s.page, { index1: '1', time: '06:00', time1: '21:30', select: '否', index: 1, select2: '否', select4: '否' });
  h.zone('Asia/Shanghai'); s.page.btn_tuesss();
  assert.equal(s.page.profDate, '2026-11-30');
  assert.equal(new URLSearchParams(urls[0].split('?')[1]).get('profDate'), '2026-11-30');
});

test('the iOS date picker limit follows the native timezone and clamps a formerly valid manual date', () => {
  const h = setup('Asia/Shanghai', 'Asia/Shanghai', '2026-11-30T02:00:00Z'), s = h.load(supplementFile);
  s.show(); s.page.bindDateChange({ detail: { value: '2026-11-30' } });
  assert.equal(s.page.localToday, '2026-11-30');
  h.zone('America/Los_Angeles'); h.listeners.get(event).call(s.page);
  assert.equal(s.page.localToday, '2026-11-29'); assert.equal(s.page.profDate, '2026-11-29');
});

for (const file of continuousFiles) {
  test(path.basename(file)+': original selected date recomputes its batch after a timezone change', () => {
    const h = setup('Asia/Shanghai', 'Asia/Shanghai', '2026-11-29T23:30:00Z'), r = h.load(file);
    h.context.syncContinuousReportDate(r.page, { selectedYmd: '2026-11-29', profDate: '2026-11-30' });
    r.page.period = '1D'; r.page.filterVarList = 'JLvFLGvJL01v1D'; r.show();
    assert.equal(r.page.pacitime, '2026-11-30 00:00:00'); assert.equal(r.page.pacidata, '2026-11-29');
    h.zone('America/Los_Angeles'); h.listeners.get(event).call(r.page);
    assert.equal(r.page.pacitime, '2026-11-29 00:00:00'); assert.equal(r.page.pacidata, '2026-11-29');
    r.page.query_log_v22(['one']);
    assert.equal(h.requests.at(-1).data.startTime, '2026-11-29 00:00:00');
    assert.equal(h.requests.at(-1).data.endTime, '2026-11-29 23:59:59');
    h.zone('Asia/Shanghai'); h.listeners.get(event).call(r.page);
    assert.equal(r.page.pacitime, '2026-11-30 00:00:00');
  });

  test(path.basename(file)+': the selected day stays displayed across 07:00 while its batch updates exactly once', () => {
    const h = setup('America/Los_Angeles', 'Asia/Shanghai', '2026-11-30T06:59:59-08:00'), r = h.load(file);
    h.context.syncContinuousReportDate(r.page, { selectedYmd: '2026-11-30', profDate: '2026-11-29' });
    r.show(); assert.equal(r.page.pacidata, '2026-11-30'); assert.equal(r.page.pacitime, '2026-11-29 00:00:00');
    h.time('2026-11-30T07:00:00-08:00'); r.show(); r.show();
    assert.equal(r.page.selectedYmd, '2026-11-30'); assert.equal(r.page.pacidata, '2026-11-30');
    assert.equal(r.page.pacitime, '2026-11-30 00:00:00');
  });

  test(path.basename(file)+': legacy batch-only links are not converted for a second time', () => {
    const h = setup('Asia/Shanghai', 'Asia/Shanghai', '2026-11-30T10:00:00+08:00'), r = h.load(file);
    h.context.syncContinuousReportDate(r.page, { profDate: '2026-11-29 00:00:00' });
    r.show(); r.show();
    assert.equal(r.page.selectedYmd, ''); assert.equal(r.page.pacitime, '2026-11-29 00:00:00');
  });
}

for (const file of continuousFiles) {
  for (const [zone, jsZone, today] of [
    ['Asia/Shanghai', 'America/Los_Angeles', '2026-11-30'],
    ['America/Los_Angeles', 'Asia/Shanghai', '2026-11-29']
  ]) test(path.basename(file)+': only native local today at/after 07:00 is blue in '+zone, () => {
    const h = setup(zone, jsZone, '2026-11-30T02:00:00Z'), r = h.load(file);
    r.page.period = '1D';
    const yesterday = h.context.shiftCalendarDay(today, -1), tomorrow = h.context.shiftCalendarDay(today, 1);
    const clocks = [yesterday+' 12:00:00', today+' 06:59:59', today+' 07:00:00', today+' 12:00:00', today+' 23:59:59', tomorrow+' 07:00:00'];
    const raw = clocks.map(t => t+',120,80,70').join(';');
    for (const reportDay of [yesterday, today, tomorrow]) {
      r.page.pacitime = reportDay+' 00:00:00'; r.page.selectedYmd = reportDay;
      r.page.buildListallFromRetVarList(raw);
      assert.deepEqual(Array.from(r.page.listall.filter(row => row.rowBlue), row => row.date+' '+row.time),
        [today+' 07:00:00', today+' 12:00:00', today+' 23:59:59']);
      assert.equal(r.page.listall.length, 6, 'highlighting must not remove returned measurements');
    }
  });

  test(path.basename(file)+': highlight compares API clocks with the phone current date', () => {
    const h = setup('Asia/Shanghai', 'Asia/Shanghai', '2026-11-30T02:00:00Z'), r = h.load(file);
    const raw = '2026-11-30 02:00:00,121,80,70;2026-11-29 23:30:00,122,80,70;2026-11-30 10:00:00,123,80,70;2026-12-01 02:00:00,124,80,70';
    r.page.pacitime = '2026-11-30 00:00:00';
    const highlighted = () => Array.from(r.page.listall.filter(row => row.rowBlue), row => row.highPressure).sort();
    r.page.buildListallFromRetVarList(raw); assert.deepEqual(highlighted(), [123]);
    h.zone('America/Los_Angeles');
    r.page.buildListallFromRetVarList(raw); assert.deepEqual(highlighted(), [122]);
    h.zone('Asia/Shanghai');
    r.page.buildListallFromRetVarList(raw); assert.deepEqual(highlighted(), [123]);
  });

  test(path.basename(file)+': rebuilding after local midnight removes yesterday blue marks', () => {
    const h = setup('America/Los_Angeles', 'Asia/Shanghai', '2026-11-29T23:59:59-08:00'), r = h.load(file);
    r.page.pacitime = '2026-11-29 00:00:00';
    const raw = '2026-11-29 22:00:00,120,80,70';
    r.page.buildListallFromRetVarList(raw); assert.equal(r.page.listall[0].rowBlue, true);
    h.time('2026-11-30T00:00:00-08:00');
    r.page.buildListallFromRetVarList(raw); assert.equal(Boolean(r.page.listall[0].rowBlue), false);
  });
}
