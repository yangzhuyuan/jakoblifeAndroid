const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const imports = /^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm;
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });

function setup(entry, zone = 'America/Los_Angeles', intlAvailable = true) {
  // Android's native zone can change while WebView Date keeps the old zone.
  process.env.TZ = 'Asia/Shanghai';
  const state = { zone, now: Date.parse('2026-11-30T10:14:24.760-08:00'), requests: [], toasts: [] };
  const storage = new Map([['deviceSn', 'manual-device'], ['token', 'token']]);
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])); }
    static now() { return state.now; }
  }
  const nativeOffset = ms => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: state.zone, year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms));
    const part = key => Number(parts.find(p => p.type === key).value);
    return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour') % 24, part('minute'), part('second')) - Math.floor(ms / 1000) * 1000;
  };
  const c = vm.createContext({ Date: ClockDate, Intl: intlAvailable ? Intl : undefined,
    console: { log() {}, warn() {}, error() {} },
    uni: { getStorageSync: k => storage.get(k) || '', setStorageSync: (k, v) => storage.set(k, v),
      showToast: options => state.toasts.push(options) },
    plus: { os: { name: 'Android' }, android: { importClass: () => ({ getDefault: () => ({
      getID: () => state.zone, getOffset: nativeOffset }) }) } },
    createBPReaderDevice: () => ({ ensureBound: async () => {
      if (state.binding) await state.binding;
      return { deviceSn: 'manual-device' };
    }, assertAccount() {} })
  });
  for (const file of ['timezone.js', 'measurementTime.js'])
    vm.runInContext(read('pages/api/unitls/' + file).replace(imports, '').replace(/\bexport /g, ''), c);
  const page = { $t: key => key === '今天' ? 'Today' : key, $url_APP_IP: 'https://test.invalid',
    $url_pressure_data: '/pressure', $refs: { qs_popup: { close() {} } }, $emit() {}, list_recipe() {},
    $post: async (url, data) => { state.requests.push(data); return { code: 200 }; }
  };
  if (entry === 'popup') {
    const source = read('pages/tabBar/main/ManualBloodPressurePopup.vue').split('<script>')[1].split('</script>')[0];
    const component = vm.runInContext('(function(){' + source.replace(imports, '').replace('export default', 'return') + '\n})()', c);
    Object.assign(page, component.data.call(page));
    for (const [name, fn] of Object.entries(component.methods)) page[name] = fn.bind(page);
  } else {
    const source = read('pages/tabBar/main/Main.vue');
    const start = source.indexOf('\n\t\t\tpressure_data()');
    const end = source.indexOf('\n\t\t\t},', start) + '\n\t\t\t}'.length;
    assert.ok(start >= 0);
    page.pressure_data = vm.runInContext('({' + source.slice(start, end) + '})', c).pressure_data.bind(page);
  }
  const submit = async (iso, date = 'Today') => {
    state.now = Date.parse(iso);
    Object.assign(page, { birthday1111: date, shousuoya: '120', shuzhangya: '80', maibo: '70' });
    await page.pressure_data();
  };
  return { state, page, submit, c };
}

for (const entry of ['popup', 'legacy']) {
  for (const [zone, offset] of [['Asia/Shanghai', '+08:00'], ['America/Los_Angeles', '-08:00'], ['Asia/Kathmandu', '+05:45']]) {
    test(`${entry}: same-minute uploads retain distinct seconds in ${zone}`, async () => {
      const h = setup(entry, zone);
      for (const second of ['24', '49']) {
        const iso = `2026-11-30T10:14:${second}.760${offset}`;
        await h.submit(iso);
        const payload = h.state.requests.at(-1);
        assert.equal(payload.time, Math.floor(Date.parse(iso) / 1000));
        assert.equal(payload.measurementTs, payload.time);
        assert.equal(payload.measurementTimezone, zone);
        assert.equal(payload.deviceSn, 'manual-device');
      }
      assert.equal(h.state.requests.length, 2);
      assert.equal(h.state.requests[1].time - h.state.requests[0].time, 25);
    });
  }

  test(`${entry}: historical day retains local seconds and that date's DST offset`, async () => {
    const h = setup(entry);
    await h.submit('2026-11-30T17:05:02.999-08:00', '2026-07-14');
    assert.equal(h.state.requests[0].time, Date.parse('2026-07-14T17:05:02-07:00') / 1000);
  });

  test(`${entry}: Android native fallback keeps seconds when Intl is unavailable`, async () => {
    const h = setup(entry, 'America/Los_Angeles', false);
    await h.submit('2026-11-30T17:05:02-08:00', '2026-11-28');
    assert.equal(h.state.requests[0].time, Date.parse('2026-11-28T17:05:02-08:00') / 1000);
  });

  test(`${entry}: today's selected date preserves both actual instants in a repeated hour`, async () => {
    const h = setup(entry);
    for (const offset of ['-07:00', '-08:00']) {
      const iso = '2026-11-01T01:30:24' + offset;
      await h.submit(iso, '2026-11-01');
      assert.equal(h.state.requests.at(-1).time, Date.parse(iso) / 1000);
    }
    assert.equal(h.state.requests[1].time - h.state.requests[0].time, 3600);
  });

  test(`${entry}: invalid or ambiguous historical time is not uploaded`, async () => {
    const h = setup(entry);
    await h.submit('2026-11-30T01:30:24-08:00', '2026-11-01');
    await h.submit('2026-11-30T02:30:24-08:00', '2026-03-08');
    await h.submit('2026-11-30T10:14:24-08:00', '2026-02-30');
    assert.equal(h.state.requests.length, 0);
    assert.equal(h.state.toasts.length, 3);
    assert.notEqual(h.page.submitting, true);
  });

  test(`${entry}: same-second submissions keep their real timestamp without artificial increments`, async () => {
    const h = setup(entry);
    await h.submit('2026-11-30T10:14:24.100-08:00');
    await h.submit('2026-11-30T10:14:24.900-08:00');
    assert.equal(h.state.requests.length, 2);
    assert.equal(h.state.requests[0].time, h.state.requests[1].time);
  });
}

test('popup: binding delay and timezone change preserve the captured time and block duplicate taps', async () => {
  const h = setup('popup');
  let release;
  h.state.binding = new Promise(resolve => { release = resolve; });
  const iso = '2026-11-30T10:14:24-08:00';
  const pending = h.submit(iso);
  assert.equal(h.page.submitting, true);
  await h.submit('2026-11-30T10:14:49-08:00');
  h.state.zone = 'Asia/Shanghai';
  release();
  await pending;
  assert.equal(h.state.requests.length, 1);
  assert.equal(h.state.requests[0].time, Date.parse(iso) / 1000);
  assert.equal(h.state.requests[0].measurementTimezone, 'America/Los_Angeles');
  assert.equal(h.page.submitting, false);
});
