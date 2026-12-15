const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const imports = /^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm;
const calendarDir = 'uni_modules/week-fold-calendar/components/week-fold-calendar/';
const flush = () => new Promise(resolve => setImmediate(resolve));
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });

function setup({ zone = 'Asia/Shanghai', now = '2026-11-30T03:28:00Z', intlAvailable = true } = {}) {
  // Keep JS Date in Shanghai throughout, even when Android's native zone changes.
  process.env.TZ = 'Asia/Shanghai';
  const state = { zone, now: Date.parse(now), calls: [], toasts: [], hold: false };
  const storage = new Map([['userid', 'user'], ['token', 'token']]), events = new Map();
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])); }
    static now() { return state.now; }
  }
  const nativeOffset = ms => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: state.zone, year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
    const p = key => Number(parts.find(part => part.type === key).value);
    return Date.UTC(p('year'), p('month') - 1, p('day'), p('hour') % 24, p('minute'), p('second')) - Math.floor(ms / 1000) * 1000;
  };
  const samples = [
    ['2026-11-29T02:10:24Z', 120], ['2026-11-29T10:20:49Z', 130], ['2026-11-30T01:30:15Z', 140]
  ].map(([iso, highPressure]) => ({ timestamp: Date.parse(iso) / 1000, highPressure, lowPressure: 80, heartrate: 70, oxygen: 97, weight: 65, bmi: 22 }));
  function response(call) {
    if (call.url.endsWith('/queryDevices')) return { code: 200, rows: [{ deviceSn: 'watch' }] };
    const start = Date.parse(call.data.startTime.replace(' ', 'T') + '+08:00') / 1000;
    const end = Date.parse(call.data.endTime.replace(' ', 'T') + '+08:00') / 1000;
    const groups = new Map();
    for (const row of samples.filter(row => row.timestamp >= start && row.timestamp <= end)) {
      const china = new Date(row.timestamp * 1000 + 8 * 3600000).toISOString();
      const day = china.slice(0, 10);
      if (!groups.has(day)) groups.set(day, { dateTime: day, deviceSn: 'watch', object: { summary: {}, details: [] } });
      groups.get(day).object.details.push({ ...row, time: china.slice(11, 19) });
    }
    for (const row of groups.values()) row.object.summary.highPressureAvg = row.object.details.reduce((n, d) => n + d.highPressure, 0) / row.object.details.length;
    return { code: 200, data: [...groups.values()] };
  }
  const uni = {
    getStorageSync: key => storage.get(key) || '', setStorageSync: (key, value) => storage.set(key, value),
    setNavigationBarTitle() {}, showToast: options => state.toasts.push(options),
    $on: (event, fn) => { if (!events.has(event)) events.set(event, new Set()); events.get(event).add(fn); },
    $off: (event, fn) => events.get(event)?.delete(fn),
    $emit: (event, value) => { for (const fn of events.get(event) || []) fn(value); },
    request: options => {
      const call = { ...options, done: result => options.success({ statusCode: 200, data: result || response(options) }) };
      state.calls.push(call);
      if (!state.hold) call.done();
    }
  };
  const c = vm.createContext({ Date: ClockDate, Intl: intlAvailable ? Intl : undefined, uni, setTimeout, clearTimeout, console: { log() {}, warn() {}, error() {} },
    plus: { os: { name: 'Android' }, android: { importClass: () => ({ getDefault: () => ({ getID: () => state.zone, getOffset: nativeOffset }) }) } },
    BloodPressureList: {}, BodyFatList: {}, BloodOxygenList: {}, BloodPressurePopup: {}, BmiPopup: {}, BloodOxygenPopup: {}, ExportPopup: {}
  });
  for (const file of ['pages/api/unitls/timezone.js', 'pages/api/unitls/measurementTime.js', 'pages/api/unitls/bloodPressureLevel.js',
    'pages/tabBar/main/Reminders/api/healthMeasurement.js', 'pages/api/request.js', calendarDir + 'dateManage.js'])
    vm.runInContext(read(file).replace(imports, '').replace(/\bexport default/g, 'void').replace(/\bexport /g, ''), c, { filename: file });
  function component(file) {
    const script = read(file).split('<script>')[1].split('</script>')[0];
    return vm.runInContext('(function(){' + script.replace(imports, '').replace('export default', 'return') + '\n})()', c);
  }
  const history = component('pages/tabBar/tendency/Historical_record.vue');
  const calendarComponent = component(calendarDir + 'week-fold-calendar.vue');
  function bind(def, extra) {
    const instance = { $t: key => key, $nextTick: fn => Promise.resolve().then(fn), ...extra };
    for (const [key, fn] of Object.entries(def.methods)) instance[key] = fn.bind(instance);
    Object.assign(instance, def.data.call(instance));
    for (const [key, fn] of Object.entries(def.computed || {})) Object.defineProperty(instance, key, { get: () => fn.call(instance) });
    return instance;
  }
  const page = bind(history, { $url_APP_IP: 'https://test.invalid', $url_queryDevices: '/queryDevices',
    $url_query_log_v2: '/prod-api/device_app/query_log_v2', $post: vm.runInContext('postRequest', c) });
  let calendar;
  // Emulate Vue's queued watchers so current changes are observed after days are rebuilt.
  function reactive(object, key, callback) {
    let value = object[key], queued = false;
    Object.defineProperty(object, key, { configurable: true, get: () => value, set(next) {
      if (next === value) return;
      value = next;
      if (!queued) { queued = true; Promise.resolve().then(() => { queued = false; callback(value); }); }
    } });
  }
  function mountCalendar() {
    calendar = bind(calendarComponent, { value: page.currentDate, today: page.localToday, dots: [], keyName: 'value',
      allowFuture: true, defaultViewType: 'week', minDate: '', showLunarCalendar: false, showSolarTerm: false, showFestival: false,
      $emit: (event, item) => { if (event === 'change') page.onDateChange(item); } });
    for (const key of ['value', 'today', 'current']) reactive(calendar, key, value => calendarComponent.watch[key].call(calendar, value));
    calendarComponent.created.call(calendar);
    return calendar;
  }
  reactive(page, 'currentDate', value => { if (calendar) calendar.value = value; });
  reactive(page, 'localToday', value => { if (calendar) calendar.today = value; });
  mountCalendar();
  history.onLoad.call(page);
  const show = async () => { await history.onShow.call(page); await flush(); };
  const emit = async (event, value) => { uni.$emit(event, value); await flush(); };
  const calls = () => state.calls.filter(call => call.url.endsWith('/query_log_v2'));
  return { state, storage, events, c, page, history, show, emit, calls, get calendar() { return calendar; }, mountCalendar };
}

test('foreground timezone change updates today, selection, range, details and average without restarting', async () => {
  const h = setup(); await h.show();
  assert.equal(h.page.currentDate, '2026-11-30');
  assert.equal(h.page.swipeList[0].object.summary.highPressureAvg, 140);
  h.state.zone = 'America/Los_Angeles';
  await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(h.page.currentDate, '2026-11-29');
  assert.equal(h.calendar.current, '2026-11-29');
  assert.equal(h.calendar.days.find(day => day.today).date, '2026-11-29');
  assert.equal(h.calendar.days.find(day => day.today).day, '今');
  assert.equal(h.calls().length, 2, 'one refresh, no duplicate from calendar watchers');
  assert.equal(h.calls()[1].data.startTime, '2026-11-29 16:00:00');
  assert.equal(h.calls()[1].data.endTime, '2026-11-30 15:59:59');
  const group = h.page.swipeList[0];
  assert.equal(group.dateTime, '2026-11-29');
  assert.deepEqual(Array.from(group.object.details, d => d.time), ['17:30:15', '02:20:49']);
  assert.equal(group.object.summary.highPressureAvg, 135);
  assert.equal(h.page.loading, false);
  h.state.zone = 'Asia/Shanghai'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(h.page.currentDate, '2026-11-30');
  assert.equal(h.calendar.days.find(day => day.today).date, '2026-11-30');
  assert.equal(h.page.swipeList[0].object.details.length, 1);
});

test('calendar helper re-reads native date in the same loaded module when WebView Intl is unavailable', async () => {
  const h = setup({ intlAvailable: false }); await h.show();
  assert.equal(h.c.currentDate(), '2026-11-30');
  h.state.zone = 'America/Los_Angeles'; await h.emit('APP_SCREEN_AWAKE', true);
  assert.equal(h.c.currentDate(), '2026-11-29');
  assert.equal(h.calendar.days.find(day => day.today).date, '2026-11-29');
  assert.equal(h.page.swipeList[0].object.summary.highPressureAvg, 135);
});

for (const resume of ['onShow', 'APP_SCREEN_AWAKE']) test(`returning from system settings refreshes through ${resume}`, async () => {
  const h = setup(); await h.show();
  if (resume === 'onShow') h.history.onHide.call(h.page);
  h.state.zone = 'America/Los_Angeles';
  if (resume === 'onShow') await h.show(); else await h.emit(resume, true);
  assert.equal(h.calendar.current, '2026-11-29');
  assert.equal(h.page.swipeList[0].object.summary.highPressureAvg, 135);
  const count = h.calls().length;
  await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  await h.emit('APP_SCREEN_AWAKE', true);
  assert.equal(h.calls().length, count, 'duplicate lifecycle/timezone notifications do not refetch');
});

test('explicit historical selection stays selected and Back to today uses the new timezone', async () => {
  const h = setup(); await h.show();
  await h.page.onDateChange({ date: '2026-11-28' }); await flush();
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(h.page.currentDate, '2026-11-28');
  assert.equal(h.calendar.current, '2026-11-28');
  assert.equal(h.calendar.days.find(day => day.today), undefined, 'today lies in the following week');
  assert.equal(h.page.swipeList[0].object.details[0].time, '18:10:24');
  h.calendar.backToday(); await flush();
  assert.equal(h.page.currentDate, '2026-11-29');
  assert.equal(h.calendar.days.find(day => day.today).date, '2026-11-29');
  assert.equal(h.page.swipeList[0].object.summary.highPressureAvg, 135);
});

test('same calendar day still refetches when only the timezone changes', async () => {
  const h = setup({ now: '2026-11-30T12:00:00Z' }); await h.show();
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(h.page.currentDate, '2026-11-30'); assert.equal(h.calls().length, 2);
  assert.equal(h.calls()[1].data.startTime, '2026-11-30 16:00:00');
});

for (const date of ['2026-12-01T03:00:00Z', '2027-01-01T03:00:00Z']) test(`month/year boundary follows native today: ${date}`, async () => {
  const h = setup({ now: date }); await h.show();
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  const expected = date.startsWith('2027') ? '2026-12-31' : '2026-11-30';
  assert.equal(h.page.currentDate, expected);
  assert.equal(h.page.currentMonth, expected.slice(0, 7));
  assert.equal(h.calendar.dateLabel, expected.slice(0, 7));
});

test('browsed list month is preserved across timezone change and calendar remount preserves its date', async () => {
  const h = setup({ now: '2026-12-01T03:00:00Z' }); await h.show();
  await h.page.onDateChange({ date: '2026-10-15' });
  await h.page.switchView('list'); h.page.currentMonth = '2026-10';
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(h.page.currentMonth, '2026-10');
  assert.equal(h.calls().at(-1).data.startTime, '2026-10-01 15:00:00');
  await h.page.switchView('calendar'); h.mountCalendar(); await flush();
  assert.equal(h.calendar.current, '2026-10-15');
  assert.equal(h.calendar.today, '2026-11-30');
});

test('next local day is refreshed on resume, even without a timezone change', async () => {
  const h = setup({ zone: 'America/Los_Angeles', now: '2026-11-30T07:59:00Z' }); await h.show();
  h.state.now = Date.parse('2026-11-30T08:01:00Z'); await h.emit('APP_SCREEN_AWAKE', true);
  assert.equal(h.page.currentDate, '2026-11-30');
  assert.equal(h.calendar.days.find(day => day.today).date, '2026-11-30');
});

for (const [day, start, end] of [
  ['2026-03-08', '2026-03-08 16:00:00', '2026-03-09 14:59:59'],
  ['2026-11-01', '2026-11-01 15:00:00', '2026-11-02 15:59:59']
]) test(`native calendar query handles DST day ${day}`, async () => {
  const h = setup({ zone: 'America/Los_Angeles', now: day + 'T20:00:00Z' }); await h.show();
  assert.equal(h.page.currentDate, day);
  assert.equal(h.calls()[0].data.startTime, start); assert.equal(h.calls()[0].data.endTime, end);
});

for (const fail of [false, true]) test(`stale ${fail ? 'error' : 'success'} cannot replace the new timezone's data`, async () => {
  const h = setup(); await h.show();
  h.state.hold = true;
  const old = h.page.fetchData(), oldCall = h.calls().at(-1);
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  const newCall = h.calls().at(-1);
  assert.notEqual(oldCall, newCall);
  newCall.done(); await flush();
  const content = JSON.stringify(h.page.swipeList);
  oldCall.done(fail ? { code: 500, msg: 'old failure' } : undefined); await old;
  assert.equal(JSON.stringify(h.page.swipeList), content);
  assert.equal(h.page.loading, false); assert.equal(h.state.toasts.length, 0);
});

test('stale response does not hide the loading state of the new request', async () => {
  const h = setup(); await h.show(); h.state.hold = true;
  const old = h.page.fetchData(), oldCall = h.calls().at(-1);
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  oldCall.done(); await old;
  assert.equal(h.page.loading, true); assert.equal(h.page.swipeList.length, 0);
  h.calls().at(-1).done(); await flush(); assert.equal(h.page.loading, false);
});

test('stale network failure cannot clear new data or show an error for the new timezone', async () => {
  const h = setup(); await h.show(); h.state.hold = true;
  const old = h.page.fetchData(), oldCall = h.calls().at(-1);
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  h.calls().at(-1).done(); await flush();
  oldCall.fail(new Error('old connection failed')); await old;
  assert.equal(h.page.swipeList[0].object.summary.highPressureAvg, 135);
  assert.equal(h.state.toasts.length, 0);
});

test('timezone change during device loading uses latest date with only one history query', async () => {
  const h = setup(); h.state.hold = true;
  const pending = h.show(), deviceCall = h.state.calls[0];
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(h.calls().length, 0);
  deviceCall.done(); await flush();
  assert.equal(h.calls().length, 1);
  assert.equal(h.calls()[0].data.startTime, '2026-11-29 16:00:00');
  h.calls()[0].done(); await pending;
});

for (const kind of ['血氧', '体重', '心电']) test(`switching away from pressure invalidates its pending response: ${kind}`, async () => {
  const h = setup(); await h.show(); h.state.hold = true;
  const old = h.page.fetchData(), oldCall = h.calls().at(-1);
  const next = h.page.chooseItem({ name: kind });
  oldCall.done(); await old;
  assert.equal(h.page.swipeList.length, 0);
  if (kind !== '心电') h.calls().at(-1).done();
  await next;
});

for (const key of ['userid', 'token', 'baseUrl']) test(`account/environment changes discard pending data: ${key}`, async () => {
  const h = setup(); await h.show(); h.state.hold = true;
  const pending = h.page.fetchData(), call = h.calls().at(-1);
  if (key === 'baseUrl') h.page.$url_APP_IP = 'https://other.invalid'; else h.storage.set(key, 'other');
  call.done(); await pending;
  assert.equal(h.page.swipeList.length, 0); assert.equal(h.state.toasts.length, 0);
});

test('hiding or unloading removes event listeners and rejects pending updates', async () => {
  const h = setup(); await h.show(); h.state.hold = true;
  const pending = h.page.fetchData(), call = h.calls().at(-1);
  h.history.onHide.call(h.page); h.history.onUnload.call(h.page);
  h.state.zone = 'America/Los_Angeles'; await h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(h.events.get('HEALTH_REMINDER_TIMEZONE_CHANGED').size, 0);
  assert.equal(h.events.get('APP_SCREEN_AWAKE').size, 0);
  call.done(); await pending; assert.equal(h.page.swipeList.length, 0);
  h.state.hold = false; await h.show();
  assert.equal(h.events.get('HEALTH_REMINDER_TIMEZONE_CHANGED').size, 1);
  assert.equal(h.page.currentDate, '2026-11-29');
});
