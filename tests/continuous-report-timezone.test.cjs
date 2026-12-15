const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const strip = s => s.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const smooth = 'pages/tabBar/main/report_all_type/Smooth_BP_Data.vue';
const continuous = ['pages/tabBar/tendency/Report.vue', 'pages/tabBar/tendency/dtyulanya.vue'];
const response = raw => ({ code: 200, data: { retVarList: raw } });
const summaryResponse = (average = 131) => {
  const values = Array(118).fill('0');
  values[3] = '7'; values[16] = String(average); values[113] = '4.5';
  return response(values.join(','));
};
const sampleTimes = ['2026-11-29 10:39:08', '2026-11-29 18:53:13', '2026-11-29 21:23:05',
  '2026-11-29 21:56:31', '2026-11-30 14:33:55', '2026-11-30 14:42:37'];
const sampleValues = ['111.00,74.00,75.00', '114.00,81.00,83.00', '107.00,74.00,85.00',
  '111.00,73.00,75.00', '124.00,81.00,70.00', '119.00,72.00,83.00'];

function setup(file, { zone = 'America/Los_Angeles', period = '1D', date = file === smooth ? '2026-11-29' : '2026-11-30', pdf = false, nowIso = (file === smooth ? '2026-11-29' : '2026-11-30')+'T17:40:00-08:00' } = {}) {
  process.env.TZ = 'Asia/Shanghai';
  let nativeZone = zone;
  const now = Date.parse(nowIso), requests = [], toasts = [], exports = [];
  const storage = new Map([['userid', 'one'], ['token', 'token'], ['pdfreport', pdf]]);
  const offset = at => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: nativeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
    const get = key => parts.find(p => p.type === key).value;
    return Date.UTC(+get('year'), +get('month')-1, +get('day'), +get('hour'), +get('minute'), +get('second')) - Math.floor(at/1000)*1000;
  };
  const context = vm.createContext({ Intl, Date: class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); } static now() { return now; }
  }, console: { log() {}, warn() {} }, mapState: () => ({}), mapMutations: () => ({ setBloodPressureLevel() {} }),
  plus: { os: { name: 'Android' }, android: { importClass: () => ({ getDefault: () => ({ getID: () => nativeZone, getOffset: offset }) }) } },
  uni: { getStorageSync: k => storage.get(k) ?? '', setStorageSync: (k, v) => storage.set(k, v), showToast: v => toasts.push(v),
    setNavigationBarTitle() {}, $on() {}, $off() {} } });
  for (const lib of ['timezone', 'measurementTime', 'reportTimezone', 'monitorReport', 'continuousReport']) vm.runInContext(strip(read('pages/api/unitls/'+lib+'.js')), context);
  const mod = vm.runInContext(strip(read(file).split('<script>')[1].split('</script>')[0]).replace('default {', 'globalThis.component = {'), context);
  const page = Object.assign({ $t: x => x, $i18n: { locale: 'zh-CN' } }, mod.methods);
  Object.assign(page, mod.data.call(page), { pacitime: date+' 00:00:00', period, idsss: period === '1D' ? '1' : '7', filterVarList: 'JLvFLGvJL01v'+period,
    $url_APP_IP: 'api', $post: (url, data) => new Promise((resolve, reject) => requests.push({ url, data, resolve, reject })),
    generatePDF: () => exports.push({ rows: plain(page.listall), count: page.youxiao_SZY_H, average: page.junzhi_SZY_H }) });
  for (const [key, get] of Object.entries(mod.computed || {})) Object.defineProperty(page, key, { get: () => get.call(page) });
  const start = () => { if (file === smooth) page.calculateTimeRange(); return page.get_retVarList(); };
  async function settle(rawForRequest, from = 0) {
    for (let pass = 0; pass < 50; pass++) {
      const pending = requests.slice(from).filter(r => !r.settled && r.url.endsWith('/get_retVarList'));
      if (!pending.length) return;
      pending.forEach(r => { r.settled = true; r.resolve(response(typeof rawForRequest === 'function' ? rawForRequest(r) : rawForRequest)); });
      await flush();
    }
    throw new Error('requests did not finish');
  }
  return { page, context, requests, toasts, exports, storage, start, settle, hide: () => mod.onHide.call(page), zone: z => { nativeZone = z; } };
}

for (const file of continuous) for (const [clock, day] of [['06:59:59', '2026-12-02'], ['07:00:00', '2026-12-03']]) {
  test(`${path.basename(file)}: local ready date selects the batch without trimming returned dates at ${clock}`, async () => {
    const h = setup(file, { nowIso: '2026-12-03T'+clock+'-08:00', pdf: true });
    h.context.syncContinuousReportDate(h.page, { selectedYmd: '2026-12-03' });
    const pending = h.start();
    assert.equal(h.requests[0].data.profDate, day+' 00:00:00');
    const previous = h.context.shiftCalendarDay(day, -1), next = h.context.shiftCalendarDay(day, 1);
    const raw = [
      previous+' 23:59:59,190,120,70',day+' 00:00:00,110,70,60',day+' 15:20:07,118,76,75',
      day+' 23:59:59,120,80,70',next+' 00:00:00,190,120,70'
    ].join(';');
    await h.settle(raw); await pending;
    const expected = [previous+' 23:59:59',day+' 00:00:00',day+' 15:20:07',day+' 23:59:59',next+' 00:00:00'];
    assert.deepEqual(Array.from(h.page.listall, row=>row.date+' '+row.time), expected);
    assert.deepEqual(plain(h.page.chartData.series[0].data), [190,110,118,120,190]);
    h.page.buildListallFromRetVarList(raw);
    assert.deepEqual(Array.from(h.page.listall, row=>row.date+' '+row.time), expected);
    if (file.endsWith('dtyulanya.vue')) assert.deepEqual(h.exports.at(-1).rows, plain(h.page.listall));
  });
}

for (const file of continuous) test(`${path.basename(file)}: supplied December 3 1D batch displays all five readings in Los Angeles`, async () => {
  const h = setup(file, { date: '2026-12-03', nowIso: '2026-12-03T08:00:00-08:00', pdf: true });
  h.context.syncContinuousReportDate(h.page, { selectedYmd: '2026-12-03' });
  const pending = h.start();
  assert.equal(h.requests[0].data.profDate, '2026-12-03 00:00:00');
  assert.equal(h.requests[0].data.filterVarList, 'JLvFLGvJL01v1D');
  const raw = '2026-12-02 10:28:48,122.00,79.00,83.00;2026-12-03 02:36:43,123.00,80.00,83.00;2026-12-03 05:06:20,150.00,90.00,65.00;2026-12-02 13:45:45,138.00,85.00,73.00;2026-12-02 13:57:27,107.00,70.00,78.00';
  await h.settle(raw); await pending;
  const expected = ['2026-12-02 10:28:48','2026-12-02 13:45:45','2026-12-02 13:57:27','2026-12-03 02:36:43','2026-12-03 05:06:20'];
  assert.deepEqual(Array.from(h.page.listall, row=>row.date+' '+row.time), expected);
  assert.deepEqual(plain(h.page.chartData.series[0].data), [122,138,107,123,150]);
  assert.equal(h.page.youxiao_SZY_H, 5);
  h.page.buildListallFromRetVarList(raw);
  assert.deepEqual(Array.from(h.page.listall, row=>row.date+' '+row.time), expected);
  if (file.endsWith('dtyulanya.vue')) assert.deepEqual(h.exports.at(-1).rows, plain(h.page.listall));
});

for (const file of continuous) {
  for (const zone of ['Asia/Shanghai', 'America/Los_Angeles']) {
    for (const summaryFirst of [true, false]) test(`${path.basename(file)}: ${zone} server summary wins with summaryFirst=${summaryFirst}`, async () => {
      const h = setup(file, { zone }); h.start();
      const done = h.page.get_finalRetVarList();
      const summary = h.requests.find(r => r.url.endsWith('/get_finalRetVarList'));
      assert.ok(summary); assert.equal(summary.data.profDate, '2026-11-30 00:00:00');
      assert.equal(h.requests[0].data.profDate, '2026-11-30 00:00:00', 'legacy detail batch stays unchanged');
      assert.equal(summary.data.period, h.page.period);
      if (summaryFirst) { summary.resolve(summaryResponse()); await done; }
      await h.settle('2026-11-30 16:42:37,119,72,83');
      if (!summaryFirst) { summary.resolve(summaryResponse()); await done; }
      assert.equal(h.page.junzhi_SZY_H, '131');
      assert.equal(h.page.youxiao_SZY_H, '7');
      assert.equal(h.page.byxs_SZY_H, '4.5');
      assert.equal(h.page.listall.length, 1);
      assert.equal(h.page.listall[0].detailDate + ' ' + h.page.listall[0].detailClock,
        '2026-11-30 16:42:37');
    });
  }
  test(`${path.basename(file)}: same-date refresh ignores old summaries and failed summary retains fallback`, async () => {
    const h = setup(file); h.start(); const oldDone = h.page.get_finalRetVarList();
    const old = h.requests.at(-1);
    h.start(); const done = h.page.get_finalRetVarList();
    const current = h.requests.at(-1);
    old.resolve(summaryResponse(199)); await oldDone;
    assert.equal(h.page._continuousSummaryReady, false);
    await h.settle('2026-11-30 16:42:37,119,72,83');
    current.reject(new Error('offline')); await done;
    assert.equal(h.page.junzhi_SZY_H, 119);
    assert.equal(h.page.byxs_SZY_H, 'NA');
  });
}

for (const zone of ['Asia/Shanghai', 'America/Los_Angeles']) test(`continuous PDF waits for the ${zone} summary before rendering`, async () => {
  const h = setup(continuous[1], { zone, pdf: true });
  Object.assign(h.context.uni, { showLoading() {}, hideLoading() {}, removeStorageSync: key => h.storage.delete(key) });
  h.context.setTimeout = fn => fn();
  h.page.handleImage = async () => {};
  h.page.$refs = { renderRef: { h2pRenderDom: () => h.exports.push({ average: h.page.junzhi_SZY_H, rows: plain(h.page.listall) }) } };
  h.page.generatePDF = h.context.component.methods.generatePDF;
  h.start(); const done = h.page.get_finalRetVarList();
  const summary = h.requests.at(-1);
  await h.settle('2026-11-30 16:42:37,119,72,83');
  assert.equal(h.exports.length, 0);
  summary.resolve(summaryResponse()); await done; await flush();
  assert.equal(h.exports.length, 1); assert.equal(h.exports[0].average, '131');
  assert.deepEqual(h.exports[0].rows, plain(h.page.listall));
});

for (const file of continuous) test(`${path.basename(file)}: a selected 1D report retains returned readings from earlier local dates`, async () => {
  const h = setup(file, { nowIso: '2026-11-30T19:00:00-08:00', pdf: true });
  h.context.syncContinuousReportDate(h.page, { selectedYmd: '2026-11-30' });
  const done = h.start();
  assert.equal(h.page.pacidata, '2026-11-30');
  assert.equal(h.requests[0].data.profDate, '2026-11-30 00:00:00');
  assert.equal(h.requests[0].data.filterVarList, 'JLvFLGvJL01v1D');
  const raw = '2026-11-30 14:33:55,124,81,70;2026-11-30 14:42:37,119,72,83;2026-12-01 02:36:43,123,80,83;2026-12-01 05:06:20,150,90,65';
  await h.settle(raw); await done;
  const expected = ['2026-11-30 14:33:55', '2026-11-30 14:42:37', '2026-12-01 02:36:43', '2026-12-01 05:06:20'];
  assert.deepEqual(Array.from(h.page.listall, row => row.detailDate + ' ' + row.detailClock), expected);
  assert.deepEqual([h.page.youxiao_SZY_H, h.page.youxiao_SZY_b, h.page.youxiao_SZY_Y], [4, 2, 2]);
  assert.deepEqual(plain(h.page.chartData.series[0].data), [124, 119, 123, 150]);
  // Rebuilding details and the PDF must preserve the entire selected API batch.
  h.page.buildListallFromRetVarList(raw);
  assert.deepEqual(Array.from(h.page.listall, row => row.detailDate + ' ' + row.detailClock), expected);
  if (file.endsWith('dtyulanya.vue')) assert.deepEqual(h.exports.at(-1).rows, plain(h.page.listall));
});

for (const file of [smooth, ...continuous]) test(`${path.basename(file)}: supplied December batch respects the report's record-selection contract`, async () => {
  const h = setup(file, { period: '2D', date: '2026-12-02', nowIso: '2026-12-01T18:59:00-08:00', pdf: true });
  const done = h.start();
  assert.equal(h.requests[0].data.profDate, (file === smooth ? '2026-12-01' : '2026-12-02')+' 00:00:00');
  await h.settle('2026-11-30 14:33:55,124.00,81.00,70.00; 2026-11-30 14:42:37,119.00,72.00,83.00; 2026-12-01 13:42:02,142.00,84.00,81.00; 2026-12-01 14:01:10,136.00,83.00,64.00; 2026-12-01 14:02:46,105.00,73.00,60.00; 2026-12-01 14:03:59,108.00,73.00,61.00; 2026-12-02 02:28:14,121.00,79.00,79.00; 2026-12-02 04:56:36,137.00,89.00,100.00');
  await done;
  if (file === smooth) {
    assert.deepEqual(Array.from(h.page.dataList, row => row.detailTime), [
      '2026-11-30 14:42:37', '2026-11-30 14:33:55'
    ]);
    assert.ok(h.page.dataList.every(row => row.fullTime === row.detailTime && row.period === 'day'));
  } else {
    assert.equal(h.requests[0].data.filterVarList, 'JLvFLGvJL01v2D');
    assert.deepEqual(Array.from(h.page.listall, row => row.detailDate + ' ' + row.detailClock), [
      '2026-11-30 14:33:55', '2026-11-30 14:42:37', '2026-12-01 13:42:02', '2026-12-01 14:01:10',
      '2026-12-01 14:02:46', '2026-12-01 14:03:59', '2026-12-02 02:28:14', '2026-12-02 04:56:36'
    ]);
    assert.deepEqual([h.page.youxiao_SZY_H, h.page.youxiao_SZY_b, h.page.youxiao_SZY_Y], [8, 6, 2]);
    assert.deepEqual(plain(h.page.chartData.series[0].data), [124, 119, 142, 136, 105, 108, 121, 137]);
    if (file.endsWith('dtyulanya.vue')) assert.deepEqual(h.exports[0].rows, plain(h.page.listall));
  }
});

for (const file of [smooth, ...continuous]) test(`${path.basename(file)}: supplied Beijing times stay unchanged after a phone timezone change`, async () => {
  const h = setup(file, { date: '2026-11-30', period: '2D', pdf: true, nowIso: '2026-12-01T20:00:00Z' });
  const raw = sampleTimes.map((time, i) => time + ',' + sampleValues[i]).join('; ');
  for (const zone of ['Asia/Shanghai', 'America/Los_Angeles', 'Asia/Shanghai']) {
    h.zone(zone); const from = h.requests.length; const done = h.start();
    await h.settle(raw, from); await done;
    const rows = file === smooth ? h.page.dataList : h.page.listall;
    const expected = [...sampleTimes];
    if (file === smooth) expected.reverse();
    assert.deepEqual(Array.from(rows, r => r.detailDate + ' ' + r.detailClock), expected);
    assert.equal(rows.length, expected.length); assert.equal(h.toasts.length, 0);
    if (file.endsWith('dtyulanya.vue')) assert.deepEqual(h.exports.at(-1).rows, plain(rows));
  }
});

test('smooth report uses one ready batch for its two calendar days, preserving seconds', async () => {
  const h = setup(smooth); h.start();
  assert.deepEqual(h.requests.map(r => r.data.profDate), ['2026-11-29 00:00:00']);
  await h.settle('2026-11-28 23:30:00,120,80,70;2026-11-28 23:30:01,120,80,70;2026-11-29 00:00:00,190,120,70;2026-11-28 04:24:00,125,85,72');
  assert.deepEqual(Array.from(h.page.dataList, r => r.datePart+' '+r.clockPart), ['2026-11-28 23:30','2026-11-28 23:30','2026-11-28 04:24']);
  assert.equal(h.page.dataList[0].timestamp - h.page.dataList[1].timestamp, 1000);
  assert.equal(h.page.nightCount, 3); assert.equal(h.page.loading, false);
});

test('smooth report preserves different raw values even when kPa rounding makes them look identical', () => {
  const h = setup(smooth); h.page.calculateTimeRange(); h.page.bloodUnit = 'kPa';
  const rows = h.page.processRetVarList('2026-11-28 20:24:00,120,80,70;2026-11-28 20:24:00,120.1,80,70');
  assert.equal(rows.length, 2); assert.equal(rows[0].systolic, rows[1].systolic);
});

test('smooth detail shows the API day and full seconds within its report window', async () => {
  const h = setup(smooth); h.start();
  await h.settle('2026-11-28 00:12:49,120,80,70;2026-11-29 16:00:00,190,120,70');
  assert.equal(h.page.dataList.length, 1);
  const row = h.page.dataList[0];
  assert.equal(row.detailDate + ' ' + row.detailClock, '2026-11-28 00:12:49');
  assert.equal(row.datePart + ' ' + row.clockPart, '2026-11-28 00:12');
  assert.equal(row.period, 'night');
});

for (const file of continuous) test(`${path.basename(file)}: details and PDF retain the selected API batch across local dates`, async () => {
  const h = setup(file, { pdf: true }); h.start();
  await h.settle('2026-11-29 22:12:50,120,80,70;2026-11-30 12:10:02,110,70,60;2026-11-29 22:12:49,120,80,70;2026-11-30 22:00:01,190,120,70');
  assert.deepEqual(Array.from(h.page.listall, r => r.detailDate + ' ' + r.detailClock), [
    '2026-11-29 22:12:49', '2026-11-29 22:12:50', '2026-11-30 12:10:02', '2026-11-30 22:00:01'
  ]);
  assert.deepEqual(Array.from(h.page.listall, r => Boolean(r.rowBlue)), [false, false, true, true]);
  assert.equal(h.page.listall[1].timestamp - h.page.listall[0].timestamp, 1000);
  assert.equal(h.page.youxiao_SZY_H, 4);
  if (file.endsWith('dtyulanya.vue')) {
    assert.equal(h.exports.length, 1);
    assert.deepEqual(h.exports[0].rows.map(r => r.detailDate + ' ' + r.detailClock),
      Array.from(h.page.listall, r => r.detailDate + ' ' + r.detailClock));
  }
});

for (const file of [smooth, ...continuous]) test(`${path.basename(file)}: an empty batch stays on the selected date and refresh can retrieve new readings`, async () => {
  const h = setup(file); h.start();
  h.requests[0].resolve({ code: 500, msg: '数据不存在' });
  await flush();
  assert.equal(h.toasts.length, 0);
  assert.equal(h.requests.length, 1);
  assert.equal((file === smooth ? h.page.dataList : h.page.listall).length, 0);
  h.start();
  await h.settle(file === smooth ? '2026-11-28 20:24:00,120,80,70' : '2026-11-30 20:10:00,120,80,70', 1);
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].data.profDate, h.requests[0].data.profDate);
  assert.equal((file === smooth ? h.page.dataList : h.page.listall).length, 1);
  if (file !== smooth) assert.equal(h.page.junzhi_SZY_H, 120);
});

for (const file of continuous) {
  const name = path.basename(file);
  test(`${name}: selected historical date retains all readings in its returned batch`, async () => {
    const h = setup(file, { pdf: true });
    h.context.syncContinuousReportDate(h.page, { selectedYmd: '2026-11-28', profDate: '2026-11-29' });
    h.start();
    assert.equal(h.page.pacidata, '2026-11-28'); assert.equal(h.page.pacitime, '2026-11-28 00:00:00');
    assert.deepEqual(h.requests.map(r => r.data.profDate), ['2026-11-28 00:00:00']);
    await h.settle('2026-11-27 23:59:59,190,120,70;2026-11-28 06:00:00,110,70,60;2026-11-28 16:00:00,120,80,70;2026-11-28 23:59:59,130,90,80;2026-11-29 06:00:01,190,120,70');
    assert.deepEqual(Array.from(h.page.listall, r => r.date+' '+r.time), ['2026-11-27 23:59:59','2026-11-28 06:00:00','2026-11-28 16:00:00','2026-11-28 23:59:59','2026-11-29 06:00:01']);
    assert.equal(h.page.junzhi_SZY_H, 148); assert.equal(h.page.youxiao_SZY_H, 5);
    assert.deepEqual(plain(h.page.chartData.series[0].data), [190,110,120,130,190]);
    if (name === 'dtyulanya.vue') {
      assert.equal(h.exports.length, 1); assert.deepEqual(h.exports[0].rows, plain(h.page.listall));
    }
  });

  test(`${name}: a selected-calendar change invalidates responses even when both dates resolve to the same batch`, async () => {
    const h = setup(file);
    h.context.syncContinuousReportDate(h.page, { selectedYmd: '2026-11-28', profDate: '2026-11-29' });
    h.start(); h.page.selectedYmd = '2026-11-29';
    await h.settle('2026-11-29 08:00:00,120,80,70');
    assert.equal(h.page.listall.length, 0); assert.equal(h.page.junzhi_SZY_H, 'NA');
  });

  test(`${name}: empty server summary falls back to the selected API batch`, async () => {
    const h = setup(file, { pdf: true }); h.start(); h.page.get_finalRetVarList();
    assert.deepEqual(h.requests.map(r => r.data.profDate), ['2026-11-30 00:00:00', '2026-11-30 00:00:00']);
    h.requests[1].resolve(response('')); await flush();
    await h.settle('2026-11-29 23:59:59,190,120,70;2026-11-30 00:00:00,120,80,NA;2026-11-30 00:00:00,120,80,NA;2026-11-30 20:10:00,110,70,60;2026-11-30 20:10:00,130,90,80;2026-12-01 00:00:00,190,120,70');
    assert.deepEqual(Array.from(h.page.listall, r => r.date+' '+r.time), ['2026-11-29 23:59:59','2026-11-30 00:00:00','2026-11-30 20:10:00','2026-11-30 20:10:00','2026-12-01 00:00:00']);
    assert.deepEqual(plain(h.page.chartData.series.map(s => s.data)), [[190,120,110,130,190],[120,80,70,90,120],[70,null,60,80,70]]);
    assert.equal(h.page.youxiao_SZY_H, 5); assert.equal(h.page.youxiao_SZY_b, 2); assert.equal(h.page.youxiao_SZY_Y, 3);
    assert.equal(h.page.junzhi_SZY_H, 148); assert.equal(h.page.junzhi_pulse_H, 70);
    assert.equal(h.page.zuida_SZY_H, 190); assert.equal(h.page.zuixiaozhi_SSY_H, 70); assert.equal(h.page.zhongweishu_SZY_H, 130);
    assert.equal(h.page.xeuyafuhe_SZY_H, 'NA'); assert.equal(h.page.xycf_SZY_H, 'NA'); assert.equal(h.page.dmyhzs_SSY_H, 'NA');
    assert.equal(h.page.getblackgroud('').background, '#FFFFFF');
    if (name === 'dtyulanya.vue') { assert.equal(h.exports.length, 1); assert.equal(h.exports[0].count, 5); assert.equal(h.exports[0].average, 148); }
  });

  test(`${name}: repeated autumn clocks retain separate instants and match chart/table order`, async () => {
    const h = setup(file, { date: '2026-11-01' }); h.start();
    await h.settle('2026-11-01T01:30:00-07:00,120,80,70;2026-11-01T01:30:00-08:00,120,80,70');
    assert.equal(h.page.listall.length, 2); assert.equal(h.page.listall[0].time, '01:30:00'); assert.equal(h.page.listall[1].time, '01:30:00');
    assert.equal(h.page.listall[1].timestamp - h.page.listall[0].timestamp, 3600000);
    assert.equal(h.page.youxiao_SZY_H, 2); assert.equal(h.page.chartData.series[0].data.length, 2);
  });

  test(`${name}: a multi-month period uses one batch and can retry a failed request`, async () => {
    const h = setup(file, { period: '3M' }); h.start(); assert.equal(h.requests.length, 1);
    h.requests[0].reject(new Error('offline')); await flush();
    h.requests.slice(1).forEach(r => r.resolve(response('2026-11-29 20:10:00,120,80,70'))); await flush();
    assert.equal(h.requests.length, 1); assert.equal(h.page.listall.length, 0); assert.equal(h.toasts.length, 1);
    const from = h.requests.length; h.start();
    await h.settle('2026-11-29 20:10:00,120,80,70', from);
    assert.equal(h.requests.length - from, 1); assert.equal(h.page.listall.length, 1); assert.equal(h.page.youxiao_SZY_H, 1);
    assert.ok(h.requests.every(r => r.data.filterVarList === 'JLvFLGvJL01v3M'));
    assert.equal(h.page.period, '3M'); assert.equal(h.page.filterVarList, 'JLvFLGvJL01v3M');
  });

  for (const action of ['account','timezone','period','date','hide']) test(`${name}: ${action} change discards pending batches and stops queued work`, async () => {
    const h = setup(file, { period: '3M' }); h.start();
    if (action === 'account') h.storage.set('userid', 'two');
    if (action === 'timezone') h.zone('Asia/Shanghai');
    if (action === 'period') h.page.period = '1D';
    if (action === 'date') h.page.pacitime = '2026-11-28 00:00:00';
    if (action === 'hide') h.hide();
    await h.settle('2026-11-29 20:10:00,120,80,70');
    assert.equal(h.requests.length, 1); assert.equal(h.page.listall.length, 0); assert.equal(h.page.junzhi_SZY_H, 'NA');
  });

  test(`${name}: empty refresh clears prior overseas values and advice`, async () => {
    const h = setup(file); h.page.junzhi_SZY_H = 999; h.page.xeuyafuhe_SZY_H = 99; h.page.fenxi = 'old'; h.page.jianyi = 'old';
    h.start(); await h.settle('');
    assert.equal(h.page.junzhi_SZY_H, 'NA'); assert.equal(h.page.xeuyafuhe_SZY_H, 'NA');
    assert.equal(h.page.fenxi, ''); assert.equal(h.page.jianyi, ''); assert.equal(h.page.youxiao_SZY_H, 0);
  });
}

test('continuous ranges retain batch boundaries and separate weight calendar boundaries including DST', () => {
  const h = setup(continuous[0]);
  for (const [period,start] of [['1D','2026-11-28'],['2D','2026-11-27'],['6D','2026-11-23'],['1W','2026-11-22'],['2W','2026-11-15'],['3W','2026-11-08'],['1M','2026-10-29'],['2M','2026-09-29'],['3M','2026-08-29']]) {
    assert.deepEqual(plain(h.context.continuousReportRange('2026-11-29',period)), {startTime:start+' 06:00:00',endTime:'2026-11-29 06:00:00'});
    const calendarStart = period.endsWith('M') ? start : h.context.shiftCalendarDay(start, 1);
    assert.deepEqual(plain(h.context.continuousReportRange('2026-11-29',period,true)), {startTime:calendarStart+' 00:00:00',endTime:'2026-11-29 23:59:59'});
  }
  for (const [day,hours] of [['2026-03-08',23],['2026-11-01',25]]) {
    const range = h.context.continuousReportRange(day,'1D');
    assert.equal((h.context.parsePhoneMeasurementTime(range.endTime)-h.context.parsePhoneMeasurementTime(range.startTime))/3600,hours);
    const calendar = h.context.continuousReportRange(day,'1D',true);
    assert.equal((h.context.parsePhoneMeasurementTime(calendar.endTime)-h.context.parsePhoneMeasurementTime(calendar.startTime)+1)/3600,hours);
  }
});

for (const file of continuous) for (const zone of ['Asia/Shanghai', 'America/Los_Angeles']) {
  for (const [today, time] of [['2026-11-30','07:00:00'], ['2026-12-01','06:59:59']]) {
    test(path.basename(file)+': returned 1D batch shows both supplied readings at '+zone+' '+today+' '+time, async () => {
      const offset = zone === 'Asia/Shanghai' ? '+08:00' : '-08:00';
      const h = setup(file, { zone, pdf: true, nowIso: today+'T'+time+offset });
      h.context.syncContinuousReportDate(h.page, { selectedYmd: today });
      const done = h.start();
      assert.equal(h.requests.length, 1);
      const domestic = zone === 'Asia/Shanghai';
      const batch = '2026-11-30';
      const readingDay = domestic ? '2026-11-29' : '2026-11-30';
      assert.equal(h.requests[0].data.profDate, batch + ' 00:00:00');
      assert.equal(h.requests[0].data.filterVarList, 'JLvFLGvJL01v1D');
      h.requests[0].resolve({ msg: '操作成功', code: 200, data: {
        deviceSn: null, profDate: Date.parse(batch + 'T00:00:00+08:00'), filterVarList: 'JLvFLGvJL01v1D',
        retVarList: readingDay + ' 22:33:55,124.00,81.00,70.00; ' + readingDay + ' 22:42:37,119.00,72.00,83.00'
      } });
      await done;
      assert.deepEqual(Array.from(h.page.listall, r => r.detailDate+' '+r.detailClock),
        zone === 'Asia/Shanghai' ? ['2026-11-29 22:33:55', '2026-11-29 22:42:37'] :
          ['2026-11-30 22:33:55', '2026-11-30 22:42:37']);
      assert.deepEqual(plain(h.page.chartData.series[0].data), [124,119]);
      assert.deepEqual(plain(h.page._monitorRange), domestic ?
        {startTime:readingDay+' 06:00:00',endTime:batch+' 06:00:00'} :
        {startTime:batch+' 00:00:00',endTime:batch+' 23:59:59'});
      if (zone !== 'Asia/Shanghai') assert.equal(h.page.youxiao_SZY_H, 2);
      if (file.endsWith('dtyulanya.vue')) {
        assert.equal(h.exports.length, 1);
        assert.deepEqual(h.exports[0].rows, plain(h.page.listall));
      }
    });
  }
}
