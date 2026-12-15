const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const strip = text => text.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });

function setup(days, { zone = 'America/Los_Angeles', now = '2026-11-29T17:40:00-08:00', intl = true } = {}) {
  // Android can retain the old WebView timezone after the native timezone changes.
  process.env.TZ = 'Asia/Shanghai';
  let nativeZone = zone;
  const requests = [], toasts = [], logs = [], storage = new Map([['userid', 'one'], ['token', 'token']]);
  const offset = at => {
    const p = new Intl.DateTimeFormat('en-GB', { timeZone: nativeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
    const get = key => p.find(x => x.type === key).value;
    return Date.UTC(+get('year'), +get('month') - 1, +get('day'), +get('hour'), +get('minute'), +get('second')) - Math.floor(at / 1000) * 1000;
  };
  const context = vm.createContext({
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [Date.parse(now)])); } static now() { return Date.parse(now); } },
    Intl: intl ? Intl : undefined, console: { log: (...args) => logs.push(args), warn() {} },
    plus: { os: { name: 'Android' }, android: { importClass: () => ({ getDefault: () => ({ getID: () => nativeZone, getOffset: offset }) }) } },
    uni: { getStorageSync: key => storage.get(key) ?? '', showToast: value => toasts.push(value), setNavigationBarTitle() {}, $on() {}, $off() {} }
  });
  for (const file of ['timezone', 'measurementTime', 'reportTimezone', 'monitorReport']) vm.runInContext(strip(read('pages/api/unitls/' + file + '.js')), context);
  const file = days === 1 ? 'hour_monitoring_report_24.vue' : 'day_monitoring_report_7.vue';
  const script = read('pages/tabBar/main/globalweather/' + file).split('<script>')[1].split('</script>')[0];
  const mod = vm.runInContext(strip(script).replace('default {', 'globalThis.component = {'), context);
  const page = Object.assign(mod.data.call({ $t: x => x }), mod.methods, {
    $t: x => x, $url_APP_IP: 'api', $url_get_trend_data: '/trend', $url_query_month_avg: '/average',
    $nextTick: fn => fn(), $forceUpdate() {},
    $post: (url, data) => new Promise((resolve, reject) => requests.push({ url, data, resolve, reject }))
  });
  const details = () => requests.filter(r => r.url.endsWith('/get_retVarList'));
  return { page, context, storage, requests, toasts, logs, details, show: () => mod.onShow.call(page), hide: () => mod.onHide.call(page), zone: z => { nativeZone = z; } };
}

async function settleDetails(h, answer) {
  for (let pass = 0; pass < 12; pass++) {
    const pending = h.details().filter(req => !req.settled);
    if (!pending.length) return;
    pending.forEach(req => { req.settled = true; req.resolve(answer(req)); });
    await flush();
  }
  throw new Error('report requests did not settle');
}

const oldRow = '2026-11-28 04:24:00,120,80,70';
const newRows = '2026-11-29 04:10:00,110,85,70;2026-11-29 04:16:00,120,95,71;2026-11-29 04:18:00,110,80,72';
const response = raw => ({ code: 200, data: { retVarList: raw } });
const decemberBatch = '2026-11-30 14:33:55,124.00,81.00,70.00; 2026-11-30 14:42:37,119.00,72.00,83.00; 2026-12-01 13:42:02,142.00,84.00,81.00; 2026-12-01 14:01:10,136.00,83.00,64.00; 2026-12-01 14:02:46,105.00,73.00,60.00; 2026-12-01 14:03:59,108.00,73.00,61.00; 2026-12-02 02:28:14,121.00,79.00,79.00; 2026-12-02 04:56:36,137.00,89.00,100.00';

for (const intl of [true, false]) test(`reported December batch retains API clocks for filtering, classification and display in Los Angeles (Intl=${intl})`, async () => {
  const h = setup(1, { now: '2026-12-01T18:59:00-08:00', intl }); h.show();
  assert.equal(h.details()[0].data.profDate, '2026-12-01 00:00:00');
  await settleDetails(h, () => ({ msg: '操作成功', code: 200, data: { profDate: 1796140800000, filterVarList: 'JLvFLGvJL01v2D', retVarList: decemberBatch } }));
  assert.deepEqual(plain(h.page.monitorInfo), { startTime: '2026-11-30 06:00:00', endTime: '2026-12-01 06:00:00' });
  assert.deepEqual(Array.from(h.page.monitorData, row => row.detailTime), [
    '2026-11-30 14:33:55', '2026-11-30 14:42:37'
  ]);
  assert.ok(h.page.monitorData.every(row => row.fullTime === row.detailTime && row.period === 'day'));
  assert.equal(h.page.dayCount, 2); assert.equal(h.page.nightCount, 0);
  assert.deepEqual(plain(h.page.stats.max), { systolic:'124.00', diastolic:'81.00', time:'2026-11-30 14:33:55' });
  assert.deepEqual(plain(h.page.stats.min), { systolic:'119.00', diastolic:'72.00', time:'2026-11-30 14:42:37' });
  const groups = h.context.component.computed.groupedData.call({ ...h.page, filteredData: h.page.monitorData });
  assert.deepEqual(Object.keys(groups), ['2026-11-30']);
});

for (const intl of [true, false]) test(`7-day report groups and classifies the supplied December batch by API time (Intl=${intl})`, async () => {
  const h = setup(7, { now: '2026-12-01T18:59:00-08:00', intl }); h.show();
  await settleDetails(h, () => response(decemberBatch));
  assert.equal(h.page.monitorData.length, 6);
  assert.deepEqual(Array.from(h.page.monitorData, row => row.detailTime), [
    '2026-11-30 14:33:55', '2026-11-30 14:42:37', '2026-12-01 13:42:02', '2026-12-01 14:01:10',
    '2026-12-01 14:02:46', '2026-12-01 14:03:59'
  ]);
  assert.deepEqual([h.page.dayCount, h.page.nightCount], [6, 0]);
  assert.deepEqual(Array.from(h.page.dailyStats, row => [row.date, row.count]),
    [['2026-12-01', 4], ['2026-11-30', 2]]);
  assert.equal(h.page.stats.max.time, '2026-12-01 13:42:02');
  assert.equal(h.page.stats.min.time, '2026-12-01 14:02:46');
});

for (const days of [1, 7]) for (const intl of [true, false]) {
  test(`${days}d: supplied API time stays unchanged in Los Angeles, including DST and native fallback (Intl=${intl})`, () => {
    const h = setup(days, { intl });
    for (const [raw, expected] of [
      ['2026-11-30 14:42:37', '2026-11-30 14:42:37'],
      ['2026-07-01 14:42:37', '2026-07-01 14:42:37'],
      ['2026-03-08 17:59:59', '2026-03-08 17:59:59'],
      ['2026-03-08 18:00:00', '2026-03-08 18:00:00'],
      ['2026-11-01 16:30:00', '2026-11-01 16:30:00'],
      ['2026-11-01 17:30:00', '2026-11-01 17:30:00'],
      ['2026-11-30T14:42:37+08:00', '2026-11-30 14:42:37'],
      [String(Date.parse('2026-11-30T14:42:37+08:00')), '2026-11-30 14:42:37']
    ]) {
      const rows = h.page.processRetVarList(raw + ',119.00,72.00,83.00');
      assert.equal(rows.length, 1, raw);
      assert.equal(rows[0].detailTime, raw, raw);
      assert.equal(rows[0].fullTime, expected, raw);
      assert.equal(rows[0].systolic, '119.00');
    }
    const repeated = h.page.processRetVarList('2026-11-01 16:30:00,120,80,70;2026-11-01 17:30:00,120,80,70');
    assert.equal(repeated.length, 2);
    assert.equal(repeated[1].timestamp - repeated[0].timestamp, 3600000);
    assert.notEqual(repeated[0].detailTime, repeated[1].detailTime);
    h.zone('Asia/Shanghai');
    for (const raw of ['2026-11-30 14:42:37', '2026/11/9 6:01']) {
      assert.equal(h.page.processRetVarList(raw + ',119,72,83')[0].detailTime, raw);
    }
  });
}

for (const zone of ['Asia/Shanghai', 'America/Los_Angeles', 'Asia/Kathmandu']) {
  test(`24-hour screenshot: retain and classify readings by their displayed clock in ${zone}`, async () => {
    const h = setup(1, { zone, now: '2026-11-30T20:00:00Z' }); h.show();
    h.page.monitorInfo = { startTime: '2026-11-29 06:00:00', endTime: '2026-11-30 06:00:00' };
    await settleDetails(h, () => response([
      '2026-11-30 14:33:55,124,81,70', '2026-11-30 14:42:37,119,72,72',
      '2026-11-29 22:33:55,124,81,70', '2026-11-29 22:42:37,119,72,72'
    ].join(';')));
    const clocks = [['22:33:55', 'night'], ['22:42:37', 'night']];
    assert.deepEqual(Array.from(h.page.monitorData, r => [r.detailTime, r.period]),
      clocks.map(([time, period]) => ['2026-11-29 ' + time, period]));
    assert.equal(h.page.stats.totalCount, clocks.length);
    assert.equal(h.page.nightCount, clocks.filter(([, period]) => period === 'night').length);
    assert.equal(h.page.dayCount, clocks.filter(([, period]) => period === 'day').length);
  });
}

for (const days of [1, 7]) test(`${days}d uses API clocks at the 06:00 and 21:30 classification boundaries in every zone`, () => {
  const h = setup(days);
  const times = ['05:59:59', '06:00:00', '14:33:55', '21:29:59', '21:30:00', '22:33:55'];
  for (const zone of ['America/Los_Angeles', 'Asia/Shanghai']) {
    h.zone(zone);
    const rows = h.page.processRetVarList(times.map(time => '2026-11-29 ' + time + ',120,80,70').join(';'));
    assert.deepEqual(Array.from(rows, r => r.period), ['night','day','day','day','night','night']);
  }
});

test('report batch lookup keeps both 06:00 boundaries covered by the one matching batch', () => {
  const h = setup(1);
  assert.deepEqual(Array.from(h.context.reportProfDatesForRange('2026-11-29 06:00:00', '2026-11-30 06:00:00')), ['2026-11-30']);
  for (const [time, expected] of [['05:59:59', '2026-11-30'], ['06:00:00', '2026-11-30'], ['06:00:01', '2026-12-01']]) {
    assert.deepEqual(Array.from(h.context.reportProfDatesForRange('2026-11-30 '+time, '2026-11-30 '+time)), [expected]);
  }
});

test('report clocks normalize calendar fields without phone conversion and reject invalid times', () => {
  const h = setup(1);
  for (const [value, expected] of [
    ['2026/11/9 6:01', '2026-11-09 06:01:00'],
    ['2026-11-29T14:33:55-08:00', '2026-11-29 14:33:55'],
    ['2026-11-29T14:33:55Z', '2026-11-29 14:33:55'],
    [Date.parse('2026-11-29T14:33:55+08:00'), '2026-11-29 14:33:55'],
    ['2026-02-30 14:33:55', ''], ['2026-11-29 25:00:00', ''], ['invalid', '']
  ]) assert.equal(h.context.reportMeasurementTime(value).fullTime, expected);
  assert.deepEqual(Array.from(h.context.reportProfDatesForRange('invalid', '2026-11-30 06:00:00')), []);
});

for (const days of [1, 7]) test(`${days}d: detail dates, groups and seconds stay unchanged across phone timezones`, () => {
  const h = setup(days);
  const raw = '2026-11-30 00:12:50,120,80,70;2026-11-29 23:59:59,110,75,65;2026-11-30 00:12:49,120,80,70';
  for (const zone of ['America/Los_Angeles', 'Asia/Shanghai', 'America/Los_Angeles']) {
    h.zone(zone);
    const rows = h.page.processRetVarList(raw);
    const groups = h.context.component.computed.groupedData.call({ ...h.page, filteredData: rows });
    assert.deepEqual(Object.keys(groups), ['2026-11-30', '2026-11-29']);
    assert.deepEqual(Array.from(groups['2026-11-30'], r => r.detailClock), ['00:12:49', '00:12:50']);
    assert.deepEqual(Array.from(rows, r => r.detailTime), [
      '2026-11-29 23:59:59', '2026-11-30 00:12:49', '2026-11-30 00:12:50'
    ]);
    // Identity keeps the original instant; classifications follow the displayed clock.
    assert.equal(rows[1].timestamp, Date.parse('2026-11-30T00:12:49+08:00'));
    assert.equal(rows[1].fullTime, '2026-11-30 00:12:49');
    assert.equal(rows[1].period, 'night');
  }
});

for (const intl of [true, false]) test(`7-day ratios refresh across Los Angeles, Shanghai and back (Intl=${intl})`, async () => {
  const h = setup(7, { now: '2026-11-30T12:16:00+08:00', intl });
  const raw = newRows.replaceAll('04:', '20:') + ';2026-11-28 22:00:00,120,80,70';
  for (const [zone, dayCount, nightCount, dayRatio, nightRatio] of [
    ['America/Los_Angeles', 3, 1, 75, 25],
    ['Asia/Shanghai', 3, 1, 75, 25],
    ['America/Los_Angeles', 3, 1, 75, 25]
  ]) {
    h.zone(zone); h.show();
    await settleDetails(h, () => response(raw));
    assert.equal(h.page.stats.totalCount, 4, zone);
    assert.deepEqual([h.page.dayCount, h.page.nightCount], [dayCount, nightCount], zone);
    assert.deepEqual([h.page.dayRatio, h.page.nightRatio], [dayRatio, nightRatio], zone);
    assert.equal(h.page.reportIncomplete, false);
  }
});

test('7-day ratios calculate on a fresh China page and clear when its details become empty', async () => {
  const h = setup(7, { zone: 'Asia/Shanghai', now: '2026-11-30T12:16:00+08:00' });
  h.show();
  await settleDetails(h, () => response(newRows.replaceAll('04:', '20:')));
  assert.deepEqual([h.page.dayRatio, h.page.nightRatio], [100, 0]);
  // Replacing the current details must replace the prior percentages, including zero.
  h.page.monitorData = h.page.processRetVarList('2026-11-29 22:00:00,120,80,70');
  h.page.updateStatistics(h.page.monitorData);
  assert.deepEqual([h.page.dayRatio, h.page.nightRatio], [0, 100]);
  h.page.monitorData = [];
  h.page.updateStatistics(h.page.monitorData);
  assert.deepEqual([h.page.stats.totalCount, h.page.dayCount, h.page.nightCount, h.page.dayRatio, h.page.nightRatio], [0, 0, 0, 0, 0]);
});

for (const zone of ['Asia/Shanghai', 'America/Los_Angeles']) {
  for (const summaryFirst of [true, false]) test(`7d ${zone} applies server average with summaryFirst=${summaryFirst}`, async () => {
    const h = setup(7, { zone }); h.show();
    const summary = h.requests.find(r => r.url.endsWith('/average'));
    assert.ok(summary);
    assert.equal(summary.data.startTime, h.page.monitorInfo.startTime);
    assert.equal(summary.data.endTime, h.page.monitorInfo.endTime);
    if (summaryFirst) {
      summary.resolve({ code: 200, data: { avg: { highPressure: 128, lowPressure: 78 } } }); await flush();
    }
    await settleDetails(h, () => ({ code: 200, data: { retVarList: '2026-11-28 23:30:00,119,72,83' } }));
    if (!summaryFirst) {
      summary.resolve({ code: 200, data: { avg: { highPressure: 128, lowPressure: 78 } } }); await flush();
    }
    assert.equal(h.page.stats.avg7d.systolic, 128);
    assert.equal(h.page.stats.avg7d.diastolic, 78);
    assert.equal(h.page.monitorData.length, 1);
  });
}

for (const days of [1, 7]) {
  for (const intl of [true, false]) test(`${days}d uses API clocks for details and averages (Intl=${intl})`, async () => {
    const h = setup(days, { intl }); h.show();
    const expectedDates = ['2026-11-29'];
    assert.deepEqual(h.details().map(r => r.data.profDate.slice(0, 10)), expectedDates);
    // Complete in reverse order; overlapping week batches must not double-count rows.
    h.details().slice().reverse().forEach(req => req.resolve(response(
      days === 7 ? oldRow+';'+newRows : newRows
    )));
    await flush();
    assert.deepEqual(Array.from(h.page.monitorData, r => r.fullTime), [
      ...(days === 7 ? ['2026-11-28 04:24:00'] : []),
      '2026-11-29 04:10:00', '2026-11-29 04:16:00', '2026-11-29 04:18:00'
    ]);
    assert.equal(h.page.stats.totalCount, days === 1 ? 3 : 4);
    assert.equal(h.page.nightCount, h.page.stats.totalCount);
    assert.equal(h.page.dayRatio, 0);
    assert.equal(h.page.stats[days === 1 ? 'avg24h' : 'avg7d'].systolic, days === 1 ? 113 : 115);
    const summary = h.requests.find(r => r.url.endsWith(days === 1 ? '/get_finalRetVarList' : '/average'));
    assert.ok(summary);
    if (days === 1) assert.equal(summary.data.profDate, '2026-11-29 00:00:00');
    if (days === 7) {
      assert.deepEqual(Array.from(h.page.dailyStats, row => [row.date, row.count]), [['2026-11-29', 3], ['2026-11-28', 1]]);
      const trend = h.requests.find(r => r.url.endsWith('/trend'));
      assert.equal(trend.data.startTime, '2026-11-23 08:00:00');
      assert.equal(trend.data.endTime, '2026-11-29 21:05:00');
    }
  });

  test(`${days}d overlapping batches deduplicate identical readings but retain different values/seconds`, async () => {
    const h = setup(days); h.show();
    const rows = '2026-11-29 04:10:00,110,85,70;2026-11-29 04:10:00,130,90,75;2026-11-29 04:10:01,110,85,70;2026-11-29 04:10:00,110,85,70';
    h.details().forEach(req => req.resolve(response(rows))); await flush();
    assert.equal(h.page.monitorData.length, 3);
    assert.deepEqual(Array.from(h.page.monitorData, row => row.systolic), ['110', '130', '110']);
    assert.equal(h.page.stats[days === 1 ? 'avg24h' : 'avg7d'].systolic, 117);
  });

  test(`${days}d uses absolute instants for ISO and Unix times and does not convert twice`, () => {
    const h = setup(days); h.page.calculateTimeRange();
    const at = Date.parse('2026-11-29T20:10:00+08:00');
    const input = ['2026-11-29 20:10:00', '2026-11-29T04:10:00-08:00', '2026-11-29T12:10:00Z', at / 1000, at];
    const rows = h.page.processRetVarList(input.map(t => t + ',110,85,70').join(';'));
    assert.equal(rows.length, 1); assert.equal(rows[0].timestamp, at);
    assert.equal(rows[0].fullTime, '2026-11-29 20:10:00');
    assert.equal(rows[0].period, 'day');
  });

  test(`${days}d keeps API clocks across DST and retains separate instants`, () => {
    const h = setup(days); h.page.calculateTimeRange();
    const autumn = h.page.processRetVarList('2026-11-01 16:30:00,120,80,70;2026-11-01 17:30:00,120,80,70');
    assert.equal(autumn.length, 2);
    assert.equal(autumn[0].fullTime, '2026-11-01 16:30:00'); assert.equal(autumn[1].fullTime, '2026-11-01 17:30:00');
    assert.equal(autumn[1].timestamp - autumn[0].timestamp, 3600000);
    const spring = h.page.processRetVarList('2026-03-08 17:30:00,120,80,70;2026-03-08 18:30:00,120,80,70');
    assert.deepEqual(Array.from(spring, r => r.fullTime), ['2026-03-08 17:30:00', '2026-03-08 18:30:00']);
  });

  test(`${days}d excludes records one second outside each full API-clock boundary`, () => {
    const h = setup(days); h.page.calculateTimeRange();
    const start = h.context.parseServerMeasurementTime(h.page.monitorInfo.startTime);
    const end = h.context.parseServerMeasurementTime(h.page.monitorInfo.endTime);
    const rows = h.page.processRetVarList([start-1,start,end,end+1].map(t => t+',120,80,70').join(';'));
    const filtered = days === 1 ? h.page.filterByMonitorTimeRange(rows) : h.page.filterByMonitorDateRange(rows);
    assert.deepEqual(Array.from(filtered, r => r.timestamp), [start*1000, end*1000]);
  });

  for (const failure of ['network', 'server']) test(`${days}d does not publish a failed batch as a complete report: ${failure}`, async () => {
    const h = setup(days); h.show(); const reqs = h.details();
    reqs.slice(1).forEach(req => req.resolve(response(newRows)));
    if (failure === 'network') reqs[0].reject(new Error('offline')); else reqs[0].resolve({ code: 500 });
    await flush();
    if (days === 1) {
      assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.stats.totalCount, 0);
      assert.equal(h.toasts.length, 1);
    } else {
      assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.stats.totalCount, 0);
      assert.equal(h.page.reportIncomplete, true); assert.equal(h.page.reportLoading, false);
      assert.deepEqual(Array.from(h.page.reportFailedDates), ['2026-11-29']);
      assert.equal(h.page.stats.avg7d.systolic, '-'); assert.equal(h.page.dailyStats.length, 0);
      assert.equal(h.page.canExportReport(), false);
    }
    const before = h.requests.length; h.show();
    h.requests.slice(before).filter(req => req.url.endsWith('/get_retVarList')).forEach(req => req.resolve(response(newRows)));
    await flush(); assert.equal(h.page.monitorData.length, 3);
    if (days === 7) {
      assert.equal(h.page.reportIncomplete, false); assert.equal(h.page.reportLoading, false);
      assert.equal(h.page.reportFailedDates.length, 0); assert.equal(h.page.canExportReport(), true);
      assert.equal(h.page.stats.avg7d.systolic, 113);
    }
  });

  for (const action of ['account', 'environment', 'timezone', 'hide']) test(`${days}d discards all pending batches after ${action} changes`, async () => {
    const h = setup(days); h.show(); const pending = h.details();
    if (action === 'account') h.storage.set('userid', 'two');
    if (action === 'environment') h.page.$url_APP_IP = 'other';
    if (action === 'timezone') h.zone('Asia/Shanghai');
    if (action === 'hide') h.hide();
    pending.forEach(req => req.resolve(response(newRows))); await flush();
    assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.stats.totalCount, 0);
  });
}

test('Beijing batch lookup covers the shared 06:00 endpoint and the following minute', () => {
  const h = setup(1, { zone: 'Asia/Shanghai' });
  for (const [time, dates] of [['05:59:59', ['2026-11-29']], ['06:00:00', ['2026-11-29', '2026-11-30']], ['06:00:01', ['2026-11-30']], ['06:30:00', ['2026-11-30']]]) {
    assert.deepEqual(plain(h.context.chinaProfDatesForLocalRange('2026-11-29 '+time, '2026-11-29 '+time)), dates);
  }
});

for (const code of [200, '200']) test(`report batch accepts numeric/string success code ${JSON.stringify(code)}`, async () => {
  const h = setup(7); h.show();
  h.details().forEach(req => req.resolve({ code, data: { retVarList: newRows } }));
  await flush();
  assert.equal(h.page.monitorData.length, 3); assert.equal(h.page.reportIncomplete, false);
});

for (const message of ['暂无数据', '未查询到相关数据', 'No data found', '数据不存在']) test(`an explicitly empty week does not query another date: ${message}`, async () => {
  const h = setup(7); h.show();
  await settleDetails(h, () => ({ code: 500, msg: message, data: null }));
  assert.deepEqual(h.details().map(r => r.data.profDate), ['2026-11-29 00:00:00']);
  assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.reportIncomplete, false);
  assert.equal(h.page.stats.avg7d.systolic, '-'); assert.equal(h.page.canExportReport(), true);
});

for (const code of [401, 403]) test(`authentication failure ${code} is not treated as an empty batch`, async () => {
  const h = setup(7); h.show();
  h.details()[0].resolve({ code, msg: '暂无数据' });
  h.details().slice(1).forEach(req => req.resolve(response(newRows)));
  await flush();
  assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.reportIncomplete, true);
  assert.equal(h.page.stats.avg7d.systolic, '-'); assert.equal(h.toasts.length, 1);
});

test('a strict batch failure preserves the date, business code and backend message in diagnostics', async () => {
  const h = setup(1);
  const promise = h.context.fetchMonitorReportBatches(h.page, ['2026-11-25']);
  const rejected = assert.rejects(promise, error => {
    assert.equal(error.batch.profDate, '2026-11-25'); assert.equal(error.batch.code, 500);
    assert.equal(error.batch.message, 'database timeout');
    assert.match(error.message, /2026-11-25; code=500; message=database timeout/);
    return true;
  });
  h.details()[0].resolve({ code: 500, msg: 'database timeout' });
  await rejected;
});

test('an incomplete 7-day report cannot be shared or printed', async () => {
  const h = setup(7); h.show();
  h.details().forEach(req => req.resolve({ code: 500, msg: 'report not generated' }));
  await flush();
  assert.equal(h.page.reportIncomplete, true); assert.equal(h.page.monitorData.length, 0);
  h.page.printPDF(); h.page.executePrint(); await h.page.generatePDF();
  assert.equal(h.toasts.length, 3);
  assert.equal(h.page.showPrintPreview, false); assert.equal(h.page.showPDFPreview, false);
});

test('7-day raw-clock window does not request an unnecessary December 1 batch', async () => {
  const h = setup(7, { now: '2026-11-29T20:01:26-08:00' }); h.show();
  const emptyDates = new Set(['2026-11-25', '2026-11-26', '2026-11-27', '2026-12-01']);
  h.details().forEach(req => {
    const date = req.data.profDate.slice(0, 10);
    req.resolve(emptyDates.has(date) ? { code: 500, msg: '数据不存在' } : response(
      date === '2026-11-29' ? oldRow+';'+newRows : ''
    ));
  });
  await flush();
  assert.equal(h.page.reportIncomplete, false); assert.equal(h.page.reportLoading, false);
  assert.deepEqual(Array.from(h.page.reportFailedDates), []); assert.equal(h.toasts.length, 0);
  assert.equal(h.page.stats.totalCount, 4); assert.equal(h.page.stats.avg7d.systolic, 115);
  assert.equal(h.page.monitorData.length, 4);
  assert.deepEqual(Array.from(h.page.dailyStats, row => [row.date, row.count]), [['2026-11-29', 3], ['2026-11-28', 1]]);
  assert.equal(h.page.canExportReport(), true);
  assert.deepEqual(h.details().map(r => r.data.profDate), ['2026-11-29 00:00:00']);
});

test('24-hour report accepts explicit string 500 no-data without querying another batch', async () => {
  const h = setup(1); h.page.calculateTimeRange();
  h.page.monitorInfo.startTime = '2026-11-27 06:00:00'; h.page.get_retVarList();
  h.details()[0].resolve({ code: '500', msg: '数据不存在' });
  await flush();
  assert.deepEqual(h.details().map(r => r.data.profDate), ['2026-11-29 00:00:00']);
  assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.stats.avg24h.systolic, '-');
  assert.equal(h.toasts.length, 0);
});

test('a complete weekly report uses the local ready batch in a fractional-hour timezone', async () => {
  const h = setup(7, { zone: 'Asia/Kolkata', now: '2026-11-29T12:00:00+05:30' }); h.show();
  assert.deepEqual(h.details().map(req => req.data.profDate), ['2026-11-29 00:00:00']);
  await settleDetails(h, () => response(newRows));
  assert.equal(h.details().length, 1); assert.equal(h.page.monitorData.length, 3);
});

for (const [name, available, expectedCount] of [
  ['all generated', ['2026-11-24','2026-11-25','2026-11-26','2026-11-27','2026-11-28','2026-11-29','2026-11-30','2026-12-01'], 1],
  ['missing dates from the device log', ['2026-11-24','2026-11-28','2026-11-29','2026-11-30'], 1],
  ['missing left-edge batch', ['2026-11-29','2026-12-01'], 2],
  ['both latest missing', ['2026-11-29'], 2],
  ['only the earliest generated', ['2026-11-24'], 7],
  ['no generated batch', [], 7]
]) test('legacy multi-batch helper retains its explicit coverage contract: '+name, async () => {
  const h = setup(7); h.page.calculateTimeRange();
  const days = Array.from(h.context.reportProfDatesForRange(h.page.monitorInfo.startTime,h.page.monitorInfo.endTime));
  const pending = h.context.fetchWeeklyMonitorReportBatches(h.page, days);
  const start = h.context.parseServerMeasurementTime(h.page.monitorInfo.startTime), end = h.context.parseServerMeasurementTime(h.page.monitorInfo.endTime);
  const instants = new Set([start-1,start,end,end+1]);
  for(let at=start;at<=end;at+=21600) instants.add(at);
  const rows = Array.from(instants).map((at,i) => ({at,raw:at+','+(110+i%3*10)+',80,70'}));
  const rawFor = day => {
    const until = Date.parse(day+'T06:00:00+08:00')/1000;
    return available.includes(day) ? rows.filter(row => row.at >= until-7*86400 && row.at <= until).map(row=>row.raw).join(';') : '';
  };
  const oldRaw = days.map(rawFor).filter(Boolean).join(';');
  const expected = h.page.filterByMonitorDateRange(h.page.processRetVarList(oldRaw));
  await settleDetails(h, req => {
    const day = req.data.profDate.slice(0,10);
    return available.includes(day) ? response(rawFor(day)) : {code:500,msg:'数据不存在'};
  });
  const actual = h.page.filterByMonitorDateRange(h.page.processRetVarList(await pending));
  assert.deepEqual(Array.from(actual,row=>row.timestamp),Array.from(expected,row=>row.timestamp));
  assert.equal(h.details().length,expectedCount);
  assert.equal(new Set(h.details().map(req=>req.data.profDate)).size,expectedCount,'never retry the same missing batch');
});

test('generated but empty weekly batches finish without guessing coverage from measurement timestamps', async () => {
  const h=setup(7);h.show();await settleDetails(h,()=>response(''));
  assert.equal(h.details().length,1);assert.equal(h.page.monitorData.length,0);assert.equal(h.page.reportIncomplete,false);
});

test('an explicitly empty weekly result matches iOS for strict callers too', async () => {
  const h = setup(7);
  const pending = h.context.fetchWeeklyMonitorReportBatches(h.page, ['2026-11-30']);
  await settleDetails(h, () => ({ code: 500, msg: '数据不存在' }));
  assert.equal(await pending, '');
});

test('a malformed weekly success still rejects for strict callers', async () => {
  const h = setup(7);
  const pending = h.context.fetchWeeklyMonitorReportBatches(h.page, ['2026-11-30']);
  const rejected = assert.rejects(pending, error => {
    assert.equal(error.batch.profDate, '2026-11-30');
    assert.equal(error.batch.code, 'INCOMPLETE_COVERAGE');
    return true;
  });
  await settleDetails(h, () => ({ code: 200, data: null }));
  await rejected;
});

test('a successful response without generated report data does not prove weekly coverage', async () => {
  const h = setup(7); h.show();
  await settleDetails(h, () => ({ code: 200, data: null }));
  assert.equal(h.page.reportIncomplete, true);
  assert.deepEqual(Array.from(h.page.reportFailedDates), ['2026-11-29']);
  assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.stats.avg7d.systolic, '-');
  assert.equal(h.details().length, 1);
});

test('refreshing an explicitly empty weekly candidate picks up new rows without caching no-data', async () => {
  const h = setup(7); h.show();
  await settleDetails(h, () => ({ code: 500, msg: '数据不存在' }));
  assert.equal(h.page.reportIncomplete, false); assert.equal(h.page.canExportReport(), true);
  assert.equal(h.page.monitorData.length, 0); assert.equal(h.page.stats.avg7d.systolic, '-');
  h.page.get_retVarList(); await settleDetails(h, req => response(newRows+';2026-11-29 12:00:00,130,90,75'));
  assert.equal(h.page.reportIncomplete, false); assert.equal(h.page.reportFailedDates.length, 0);
  assert.equal(h.page.monitorData.length, 4); assert.equal(h.page.stats.avg7d.systolic, 118);
  assert.equal(h.page.canExportReport(), true);
  assert.deepEqual(h.details().map(r => r.data.profDate), ['2026-11-29 00:00:00', '2026-11-29 00:00:00']);
});

test('repeated refresh shares pending batches and logs each actual network response once', async () => {
  const h=setup(7);h.show();h.show();h.show();
  assert.equal(h.details().length,1);
  await settleDetails(h,()=>response(newRows));
  assert.equal(h.page.monitorData.length,3);
  assert.equal(h.logs.filter(log => log[0] === '[monitor] get_retVarList').length,1);
  assert.equal(h.logs[0][0],'[monitor] get_retVarList');
  assert.equal(h.logs[0][1].filterVarList,'JLvFLGvJL01v1W');
  assert.equal(h.logs[0][1].rowCount,3);
  assert.equal(h.logs[0][1].firstMeasurementRaw,'2026-11-29 04:10:00');
  assert.equal(h.logs[0][1].lastMeasurementRaw,'2026-11-29 04:18:00');
});

test('completed results are not cached so a fresh load sees newly uploaded measurements', async () => {
  const h=setup(7);h.show();await settleDetails(h,()=>response(oldRow));
  h.show();assert.equal(h.details().length,2);
  await settleDetails(h,()=>response(oldRow+';'+newRows));
  assert.equal(h.page.monitorData.length,4);
});

test('missing-batch fallback stops when its page has left the current request context', async () => {
  const h=setup(7);h.show();h.hide();
  await settleDetails(h,()=>({code:500,msg:'数据不存在'}));
  assert.equal(h.details().length,1);assert.equal(h.page.monitorData.length,0);
});

for(const change of ['account','token','environment','timezone','filter']) test('pending request sharing is isolated by '+change, async () => {
  const h=setup(7), day=['2026-11-30'];
  const one=h.context.fetchMonitorReportBatches(h.page,day);
  if(change==='account')h.storage.set('userid','two');
  if(change==='token')h.storage.set('token','new-token');
  if(change==='environment')h.page.$url_APP_IP='other-api';
  if(change==='timezone')h.zone('Asia/Shanghai');
  if(change==='filter')h.page.filterVarList='JLvFLGvJL01v1D';
  const two=h.context.fetchMonitorReportBatches(h.page,day);
  assert.equal(h.details().length,2);
  h.details().forEach(req=>req.resolve(response('')));await Promise.all([one,two]);
});

test('date-only and midnight batch values normalize to one request', async () => {
  const h=setup(7), result=h.context.fetchMonitorReportBatches(h.page,['2026-11-30','2026-11-30','2026-11-30 00:00:00']);
  assert.equal(h.details().length,1);assert.equal(h.details()[0].data.profDate,'2026-11-30 00:00:00');
  h.details()[0].resolve(response(oldRow));
  assert.equal(await result,oldRow);
});
