const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const originalZone = process.env.TZ;
test.after(() => { if (originalZone === undefined) delete process.env.TZ; else process.env.TZ = originalZone; });

function setup(days, time, zone = 'Asia/Shanghai') {
  process.env.TZ = zone;
  let now = Date.parse(time);
  const requests = [];
  const context = vm.createContext({
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    Intl, console: { log() {}, warn() {}, error() {} }, module: { exports: {} },
    uni: { getStorageSync: key => ({ userid: 'user', token: 'token' }[key] || ''), setNavigationBarTitle() {}, $on() {}, $off() {} }
  });
  vm.runInContext(read('pages/api/unitls/timezone.js').replace(/\bexport /g, ''), context);
  vm.runInContext(read('pages/api/unitls/measurementTime.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, ''), context);
  vm.runInContext(read('pages/api/unitls/reportTimezone.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, ''), context);
  vm.runInContext(read('pages/api/unitls/monitorReport.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, ''), context);
  const file = days === 1 ? 'hour_monitoring_report_24.vue' : 'day_monitoring_report_7.vue';
  const script = read('pages/tabBar/main/globalweather/' + file).split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '')
    .replace('export default', 'module.exports =');
  vm.runInContext(script, context);
  const component = context.module.exports;
  const page = Object.assign(component.data.call({ $t: value => value }), component.methods, {
    $t: value => value, $url_APP_IP: '', $url_get_trend_data: '/trend', $url_query_month_avg: '/average',
    $post: (url, data) => new Promise(resolve => requests.push({ url, data, resolve }))
  });
  return { page, context, requests, show: () => component.onShow.call(page),
    setTime: time => { now = Date.parse(time); } };
}

for (const days of [1, 7]) {
  for (const [time, end, start, profYmd] of [
    ['2026-10-23T00:00:00+08:00', '2026-10-22', days === 1 ? '2026-10-21' : '2026-10-16', '2026-10-22'],
    ['2026-10-23T06:59:59+08:00', '2026-10-22', days === 1 ? '2026-10-21' : '2026-10-16', '2026-10-22'],
    ['2026-10-23T07:00:00+08:00', '2026-10-23', days === 1 ? '2026-10-22' : '2026-10-17', '2026-10-23'],
    ['2026-10-23T07:01:00+08:00', '2026-10-23', days === 1 ? '2026-10-22' : '2026-10-17', '2026-10-23'],
    ['2026-10-23T23:59:59+08:00', '2026-10-23', days === 1 ? '2026-10-22' : '2026-10-17', '2026-10-23'],
    ['2026-11-05T06:59:59+08:00', '2026-11-04', days === 1 ? '2026-11-03' : '2026-10-29', '2026-11-04'],
    ['2026-11-05T07:00:00+08:00', '2026-11-05', days === 1 ? '2026-11-04' : '2026-10-30', '2026-11-05'],
    ['2026-11-05T07:01:00+08:00', '2026-11-05', days === 1 ? '2026-11-04' : '2026-10-30', '2026-11-05'],
    ['2027-01-01T06:59:59+08:00', '2026-12-31', days === 1 ? '2026-12-30' : '2026-12-25', '2026-12-31'],
    ['2027-01-01T07:00:00+08:00', '2027-01-01', days === 1 ? '2026-12-31' : '2026-12-26', '2027-01-01'],
    ['2028-03-01T07:00:00+08:00', '2028-03-01', days === 1 ? '2028-02-29' : '2028-02-24', '2028-03-01']
  ]) {
    test(`${days}d China: ${time} keeps display and requests on the same report period`, async () => {
      const h = setup(days, time);
      h.show();
      assert.equal(h.page.monitorInfo.startTime, start + (days === 1 ? ' 06:00:00' : ' 08:00:00'));
      assert.equal(h.page.monitorInfo.endTime, end + (days === 1 ? ' 06:00:00' : ' 21:05:00'));
      assert.equal(h.requests[0].data.profDate, profYmd + ' 00:00:00', 'API uses the report date, not the monitoring end date');
      assert.equal(h.requests[0].data.filterVarList, days === 1 ? 'JLvFLGvJL01v1D' : 'JLvFLGvJL01v1W');
      for (const request of h.requests.slice(1)) {
        assert.equal(request.data.startTime, h.page.monitorInfo.startTime);
        assert.equal(request.data.endTime, h.page.monitorInfo.endTime);
      }
      // Backend rows outside the displayed window must not enter details/statistics.
      const times = days === 1 ?
        [start + ' 05:59:59', start + ' 06:00:00', end + ' 05:59:59', end + ' 06:00:00', end + ' 06:00:01'] :
        [h.context.shiftCalendarDay(start, -1) + ' 23:59:59', start + ' 08:00:00', end + ' 08:00:00', end + ' 21:05:00', h.context.shiftCalendarDay(end, 1) + ' 00:00:00'];
      h.requests[0].resolve({ code: 200, data: { retVarList: times.map(t => `${t},120,80,70`).join(';') } });
      await flush();
      assert.deepEqual(Array.from(h.page.monitorData, row => row.fullTime), times.slice(1, 4));
      assert.equal(h.page.stats.totalCount, 3);
      if (days === 1) {
        assert.equal(h.requests[1].data.profDate, profYmd + ' 00:00:00', 'summary follows detail profDate');
        assert.equal(h.requests[1].data.period, '1D', 'summary and details both request one day');
        const variables = h.requests[1].data.retVarList;
        assert.equal(variables, h.page.finlretVarList1);
        assert.equal(variables, variables.toLowerCase());
        assert.ok(variables.split(',').every(value => value.includes('v1d') && !value.includes('v2d')));
      }
    });
  }

  test(`${days}d China: crossing 07:00 cannot split one request batch; returning refreshes it`, async () => {
    const h = setup(days, '2026-10-23T06:59:59+08:00');
    h.page.calculateTimeRange();
    h.setTime('2026-10-23T07:00:00+08:00');
    h.page.get_retVarList();
    assert.equal(h.requests[0].data.profDate, '2026-10-22 00:00:00');
    h.requests[0].resolve({ code: 200, data: { retVarList: '' } });
    await flush();
    assert.equal(h.requests.length, days === 1 ? 2 : 1, 'domestic empty data must not trigger overseas fallback');
    if (days === 1) assert.equal(h.requests[1].data.profDate, '2026-10-22 00:00:00');
    h.show();
    assert.equal(h.page.monitorInfo.endTime, '2026-10-23' + (days === 1 ? ' 06:00:00' : ' 21:05:00'));
    assert.equal(h.requests.findLast(r => r.url.endsWith('/get_retVarList')).data.profDate, '2026-10-23 00:00:00');
  });

  for (const zone of ['America/Los_Angeles', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Kathmandu',
    'Asia/Singapore', 'Australia/Perth', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    for (const clock of ['06:59:59', '07:00:00', '07:00:01']) test(`${days}d ${zone}: ${clock} uses the local completed batch`, () => {
      const h = setup(days, '2026-10-23T' + clock, zone);
      const early = clock < '07:00:00', end = early ? '2026-10-22' : '2026-10-23';
      const start = days === 1 ? (early ? '2026-10-21' : '2026-10-22') : (early ? '2026-10-16' : '2026-10-17');
      h.show();
      assert.equal(h.page.chinaMonitorRange, null);
      assert.equal(h.page.monitorInfo.startTime, start + (days === 1 ? ' 06:00:00' : ' 08:00:00'));
      assert.equal(h.page.monitorInfo.endTime, end + (days === 1 ? ' 06:00:00' : ' 21:05:00'));
      const batch = end;
      assert.deepEqual(h.requests.filter(r => r.url.endsWith('/get_retVarList')).map(r => r.data.profDate), [batch + ' 00:00:00']);
    });
  }

  test(`${days}d overseas: empty data does not fall back again during Beijing midnight`, async () => {
    const h = setup(days, '2026-10-23T00:30:00+08:00', 'America/Los_Angeles');
    h.show();
    const initial = h.requests.filter(r => r.url.endsWith('/get_retVarList'));
    assert.equal(h.page.monitorInfo.endTime.slice(0,10), '2026-10-22');
    initial.forEach(r => r.resolve({ code: 200, data: { retVarList: '' } }));
    await flush();
    const details = h.requests.filter(r => r.url.endsWith('/get_retVarList'));
    assert.equal(details.length, initial.length);
    const summary = h.requests.find(r => r.url.endsWith(days === 1 ? '/get_finalRetVarList' : '/average'));
    assert.ok(summary);
    if (days === 1) assert.equal(summary.data.profDate, '2026-10-22 00:00:00');
  });

  for (const date of ['2026-03-08', '2026-11-01', '2027-01-01', '2028-03-01']) test(`${days}d overseas: ${date} changes batch only at local 07:00`, () => {
    const h = setup(days, date + 'T06:59:59', 'America/Los_Angeles');
    h.show();
    const previous = h.context.shiftCalendarDay(date, -1);
    assert.equal(h.page.monitorInfo.endTime.slice(0, 10), previous);
    const oldDates = h.requests.filter(r => r.url.endsWith('/get_retVarList')).map(r => r.data.profDate);
    const before = h.requests.length;
    h.setTime(date + 'T07:00:00'); h.show();
    assert.notDeepEqual(h.requests.slice(before).filter(r => r.url.endsWith('/get_retVarList')).map(r => r.data.profDate), oldDates);
    assert.equal(h.page.monitorInfo.endTime.slice(0, 10), date);
  });

  test(`${days}d overseas: a request started before 07:00 keeps its range until refresh`, async () => {
    const h = setup(days, '2026-11-27T06:59:59-08:00', 'America/Los_Angeles');
    h.show(); const original = h.requests.filter(r => r.url.endsWith('/get_retVarList')).map(r => r.data.profDate);
    h.setTime('2026-11-27T07:00:01-08:00'); const before = h.requests.length;
    h.page.get_retVarList();
    assert.equal(h.requests.slice(before).filter(r => r.url.endsWith('/get_retVarList')).length, 0, 'reuse identical pending batches');
    assert.equal(h.page.monitorInfo.endTime.slice(0, 10), '2026-11-26');
    h.show();
    assert.equal(h.page.monitorInfo.endTime.slice(0, 10), '2026-11-27');
  });
}

test('the shared ready-date rule for all reports switches at phone-local 07:00', () => {
  const h = setup(1, '2026-10-23T06:59:59+08:00');
  assert.equal(h.context.resolveReportProfYmd(), '2026-10-22');
  h.setTime('2026-10-23T00:59:59+08:00');
  assert.equal(h.context.resolveReportProfYmd(), '2026-10-22');
  h.setTime('2026-10-23T01:00:00+08:00');
  assert.equal(h.context.resolveReportProfYmd(), '2026-10-22');
  h.setTime('2026-10-23T07:00:00+08:00');
  assert.equal(h.context.resolveReportProfYmd(), '2026-10-23');
});
