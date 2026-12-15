const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const base = 'pages/tabBar/main/Reminders/';
const imports = /^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm;
const now = new Date(2026, 10, 12, 22, 30).getTime();
const plan = (times, extra = {}) => ({ id: 'r1', name: 'Reminder', enabled: true, sound: 'system',
  dose: '', note: '', weekdays: [1, 2, 3, 4, 5, 6, 7], times, ...extra });
const reading = (time, highPressure, lowPressure = 80) => ({ time, highPressure, lowPressure });
const row = (details, dateTime = '2026-11-12', extra = {}) => ({ dateTime, object: { details }, ...extra });
const measuredValues = result => Array.from(result.points, point => [point.time, point.high, point.low]);

function setup(options = {}) {
  const storage = new Map([['token', 'token1'], ['userid', 'user1'], ['URL_APP_IP', 'mock']]);
  const requests = [], records = new Map();
  if (options.bp) records.set('BloodPressureReminder', options.bp);
  if (options.medication) records.set('MedicationReminder', { version: 1, reminders: options.medication });
  const context = vm.createContext({ module: { exports: {} }, ReminderIcon: {}, console,
    Date: class extends Date { constructor(...args) { super(...(args.length ? args : [options.now || now])); } static now() { return options.now || now; } },
    uni: { getStorageSync: key => storage.get(key) ?? '' } });
  for (const file of ['medicationReminder', 'bloodPressureReminder', 'healthReminders', 'healthReminderText', 'medicationEffectTrend']) {
    vm.runInContext(read(base + 'api/' + file + '.js').replace(imports, '').replace(/\bexport /g, ''), context);
  }
  const trend = vm.runInContext('medicationEffectTrend', context);
  vm.runInContext(read(base + 'components/MedicationEffectReport.vue').split('<script>')[1].split('</script>')[0]
    .replace(imports, '').replace('export default', 'module.exports ='), context);
  const component = context.module.exports;
  const page = { enabled: true, days: component.props.days.default, refreshKey: 0, $url_APP_IP: 'mock', $url_query_log_v2: '/query', $t: value => value,
    $get: async (url, data) => {
      requests.push({ method: 'GET', url, data });
      if (options.failSettings) throw new Error('settings unavailable');
      return { code: 200, rows: records.has(data.dataType) ? [{ dataType: data.dataType, data: JSON.stringify(records.get(data.dataType)) }] : [] };
    },
    $post: async (url, data) => { requests.push({ method: 'POST', url, data }); return options.pressure ? options.pressure() : { code: 200, data: options.rows || [] }; }
  };
  Object.assign(page, component.data.call(page));
  for (const [key, fn] of Object.entries(component.methods)) page[key] = fn.bind(page);
  for (const [key, get] of Object.entries(component.computed)) Object.defineProperty(page, key, { get: () => get.call(page) });
  return { trend, context, page, storage, records, requests };
}

test('BP reminders select latest paired reading in each +/-30-minute window, excluding all other readings', () => {
  const { trend } = setup();
  const result = trend([row([
    reading('07:29:59', 190), reading('07:30', 150), reading('08:05', 140), reading('08:30', 130, 80),
    reading('08:30:01', 180), reading('12:59', 200), reading('19:30', 125), reading('20:30', 120, 70), reading('20:30:01', 190)
  ])], 1, now, { bp: [plan(['08:00', '20:00'])], medication: [plan(['13:00'])] });
  assert.deepEqual(measuredValues(result), [['08:30:00', 130, 80], ['20:30:00', 120, 70]]);
  assert.equal(result.enough, true);
  assert.equal(result.comparable, false);
  assert.equal(result.highChange, null);
  assert.equal(result.highAverage, null);
  assert.equal(result.lowAverage, null);
});

test('without BP reminders use earliest pre-medication reading and latest midday/evening reading', () => {
  const { trend } = setup();
  const result = trend([row([
    reading('06:59:59', 190), reading('07:00', 140, 90), reading('07:10', 130), reading('08:00:01', 180),
    reading('11:00', 135), reading('12:50', 128), reading('13:00', 126, 80), reading('13:00:01', 190),
    reading('20:00', 124), reading('21:50', 120), reading('22:00', 118, 70), reading('22:00:01', 190)
  ])], 1, now, { medication: [plan(['08:00'])] });
  assert.deepEqual(measuredValues(result), [['07:00:00', 140, 90], ['13:00:00', 126, 80], ['22:00:00', 118, 70]]);
});

test('a reading matched by overlapping reminders or repeated API rows counts once', () => {
  const { trend } = setup();
  const data = row([reading('08:10', 130), reading('08:20', 120), reading('20:00', 140)]);
  const result = trend([data, data], 1, now, { bp: [plan(['08:00', '08:10', '20:00'])] });
  assert.deepEqual(measuredValues(result), [['08:20:00', 120, 80], ['20:00:00', 140, 80]]);
  const fallback = trend([row([reading('13:00', 120), reading('21:00', 140)])], 1, now,
    { medication: [plan(['14:00']), plan(['14:00'], { id: 'r2' })] });
  assert.equal(fallback.points.length, 2);
});

test('today keeps actual readings in time order while seven days averages the same selected readings by day', () => {
  const { trend } = setup();
  const rows = [row([reading('20:10', 120.5, 72), reading('08:10', 139, 85)])];
  const schedules = { bp: [plan(['20:00', '08:00'])] };
  const today = trend(rows, 1, now, schedules), week = trend(rows, 7, now, schedules);
  assert.deepEqual(measuredValues(today), [['08:10:00', 139, 85], ['20:10:00', 120.5, 72]]);
  assert.equal(today.comparable, false);
  const daily = week.points.filter(point => point.count);
  assert.equal(daily.length, 1);
  assert.equal(daily[0].date, '2026-11-12');
  assert.equal(daily[0].count, 2);
  assert.equal(daily[0].high, 129.8);
  assert.equal(daily[0].low, 78.5);
  assert.equal(week.highAverage, 129.8);
});

test('each of the seven days uses its weekday schedule and excludes days outside the range', () => {
  const { trend } = setup();
  const rows = [];
  for (let day = 5; day <= 12; day++) rows.push(row([reading('08:10', 130 - day), reading('12:00', 200)], `2026-11-${String(day).padStart(2, '0')}`));
  const result = trend(rows, 7, now, { bp: [plan(['08:00'], { weekdays: [1, 4] })] });
  assert.equal(result.points.length, 7);
  assert.equal(result.points[0].date, '2026-11-06');
  assert.deepEqual(Array.from(result.points.filter(point => point.count), point => point.date), ['2026-11-09', '2026-11-12']);
  assert.equal(result.highChange, -3);
  assert.equal(result.comparable, true);
});

test('an active BP plan without an occurrence today does not fall back to unrelated midday readings', () => {
  const { trend } = setup();
  assert.equal(trend([row([reading('12:00', 130)])], 1, now, { bp: [plan(['08:00'], { weekdays: [1] })] }).enough, false);
  assert.equal(trend([row([reading('12:00', 130)])], 1, now, { bp: [plan(['08:00'], { enabled: false })] }).points[0].high, 130);
});

test('all enabled medication times contribute pre-reminder readings, respecting weekdays', () => {
  const { trend } = setup();
  const result = trend([row([reading('07:05', 120), reading('09:05', 140), reading('15:05', 200)])], 1, now,
    { medication: [plan(['08:00', '10:00']), plan(['16:00'], { id: 'other', weekdays: [1] })] });
  assert.deepEqual(measuredValues(result), [['07:05:00', 120, 80], ['09:05:00', 140, 80]]);
});

test('summary-only, untimed, invalid and unpaired readings cannot enter the filtered report', () => {
  const { trend } = setup();
  const result = trend([
    { dateTime: '2026-11-12', object: { summary: { highPressureAvg: 150, lowPressureAvg: 95 } } },
    row([reading(undefined, 140), reading('24:00', 130), reading('12:00', 120, 0), reading('12:10', null, 85)]),
    { object: '{broken' }, null
  ], 1, now);
  assert.equal(result.enough, false);
  assert.equal(result.points.length, 0);
});

test('default today excludes yesterday, future readings and cross-midnight window spillover', () => {
  const { trend } = setup();
  const result = trend([
    row([reading('23:50', 180)], '2026-11-11'), row([reading('00:10', 120), reading('23:59', 190)])
  ], undefined, now, { bp: [plan(['00:00', '23:50'])] });
  assert.equal(result.points.length, 1);
  assert.equal(result.points[0].high, 120);
});

test('timestamps, date/time strings, JSON objects and multiple row sources are handled without overwriting the day', () => {
  const { trend } = setup();
  const result = trend([
    row([reading(new Date(2026, 10, 12, 8, 10).getTime() / 1000, 130)]),
    row([], '2026-11-12', { object: JSON.stringify({ details: [reading('2026-11-12 20:10:00', 120)] }) })
  ], 1, now, { bp: [plan(['08:00', '20:00'])] });
  assert.deepEqual(measuredValues(result), [['08:10:00', 130, 80], ['20:10:00', 120, 80]]);
});

test('report defaults to today and reads only reminder settings plus pressure, with no configuration writes', async () => {
  const h = setup({ bp: { version: 1, enabled: true, reminders: [plan(['08:00'])] }, rows: [row([reading('08:10', 130)])] });
  assert.equal(h.page.days, 1);
  await h.page.loadTrend();
  const query = h.requests.find(request => request.method === 'POST');
  assert.equal(query.data.startTime, '2026-11-12 00:00:00');
  assert.equal(query.data.endTime, '2026-11-12 23:59:59');
  assert.equal(h.requests.filter(request => request.method === 'POST').length, 1);
  assert.deepEqual(h.requests.filter(request => request.method === 'GET').map(request => request.data.dataType).sort(), ['BloodPressureReminder', 'MedicationReminder']);
  assert.deepEqual(Array.from(h.page.chartData.categories), ['08:10:00']);
  assert.deepEqual(Array.from(h.page.chartData.series[0].data), [130]);
  assert.equal(h.page.trend.highAverage, null);
  assert.equal(h.page.deltas.length, 0);
  assert.equal(h.page.bothDown, false);
  h.page.days = 7;
  await h.page.loadTrend();
  assert.equal(h.requests.filter(request => request.method === 'POST').at(-1).data.startTime, '2026-11-06 00:00:00');
  assert.equal(h.page.chartData.categories.at(-1), '11-12');
  assert.equal(h.page.deltas[0].value, 130);
});

test('disabled BP master switch uses medication/midday/evening selection', async () => {
  const h = setup({ bp: { version: 1, enabled: false, reminders: [plan(['08:00'])] }, medication: [plan(['08:00'])],
    rows: [row([reading('07:05', 120), reading('08:10', 200), reading('12:50', 140)])] });
  await h.page.loadTrend();
  assert.deepEqual(measuredValues(h.page.trend), [['07:05:00', 120, 80], ['12:50:00', 140, 80]]);
});

test('failed reminder settings never fall back to all-pressure averages', async () => {
  const h = setup({ failSettings: true, rows: [row([reading('12:00', 130)])] });
  await h.page.loadTrend();
  assert.equal(h.page.failed, true);
  assert.equal(h.page.rows.length, 0);
  assert.equal(h.page.trend.enough, false);
});

test('late responses after account changes never display the previous account data', async () => {
  let resolve;
  const h = setup({ pressure: () => new Promise(done => { resolve = done; }) });
  const pending = h.page.loadTrend();
  h.storage.set('userid', 'user2');
  resolve({ code: 200, data: [row([reading('12:00', 130)])] });
  await pending;
  assert.equal(h.page.rows.length, 0);
});

test('range choices are only today and seven days, including accounts with a saved 30-day preference', async () => {
  const source = read(base + 'components/MedicationEffectReport.vue');
  assert.ok(source.includes("[hrt('days1'), hrt('days7')]"));
  assert.equal(source.includes('days30'), false);
  const h = setup();
  const parent = read(base + 'MedicationReminder.vue').match(/async loadAnalysisSettings\(\) \{([\s\S]*?)\n\t\t\t\},/)[1];
  const loadSettings = vm.runInContext('(async function() {' + parent + '})', h.context);
  const page = { $url_APP_IP: 'mock', createHealthStore: () => ({ isCurrent: () => true, loadAnalysis: async () => ({ enabled: true, days: 30 }) }) };
  await loadSettings.call(page);
  assert.equal(page.analysisSettings.days, 1);
  assert.equal(page.savedAnalysisEnabled, true);
});
