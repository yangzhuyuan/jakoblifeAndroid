const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const flush = () => new Promise(resolve => setImmediate(resolve));
const reportedFirmware = '69C0EB890656352E382E370741423536313043';
const ogsFirmware = '6AB4877D0A56352E382E382D4F47530741423536313043';
const previousFirmwares = ['69D616630656352E382E380741423536313043',
  '69E5814C0656352E382E390741423536313043', '69E587830656352E382E380741423536313043'];
const unknownFirmware = '69C0EB890656352E382E360741423536313043';
const probe = 'e0000609200101000100';
const items = [
  { index: 0, enabled: true, startHour: 6, startMinute: 0, endHour: 21, endMinute: 30, interval: 30 },
  { index: 1, enabled: true, startHour: 21, startMinute: 30, endHour: 6, endMinute: 0, interval: 60 }
];

function setup(file = 'quick_index', reply = reportedFirmware) {
  let now = 0, timerId = 0;
  const timers = new Map();
  const storage = new Map([['deviceIdwatch', 'BPW1-MAC'], ['BPW6devicemac', 'BPW6-MAC']]);
  const state = { writes: [], toasts: [], modals: [], modalTasks: [], events: [], bpw6: [], busyFailures: 0 };
  const later = (fn, delay = 0) => { timers.set(++timerId, { fn, at: now + delay }); return timerId; };
  const context = vm.createContext({ module: { exports: {} },
    console: { log() {}, warn() {}, error() {} }, setTimeout: later, clearTimeout: id => timers.delete(id),
    Date: class extends Date { static now() { return now; } },
    u16proBLE: { setBPDynamicParams: async (...args) => state.bpw6.push(args) },
    uni: {
      getStorageSync: key => storage.get(key) || '', setStorageSync: (key, value) => storage.set(key, value),
      removeStorageSync: key => storage.delete(key), hideLoading() {}, showLoading() {},
      showToast: value => state.toasts.push(value),
      showModal: value => {
        state.modals.push(value);
        if (value.success) state.modalTasks.push(value.success({ confirm: true }));
      },
      $emit: (...args) => state.events.push(args),
      writeBLECharacteristicValue: options => {
        const bytes = new Uint8Array(options.value);
        const hex = Buffer.from(bytes).toString('hex');
        const write = { bytes: Array.from(bytes), hex, at: now, deviceId: options.deviceId, success: true };
        state.writes.push(write);
        if (hex !== probe && state.busyFailures > 0) {
          state.busyFailures--;
          write.success = false;
          options.fail({ errCode: 10007 });
          return;
        }
        options.success({});
        if (hex === probe && reply !== null) later(() => {
          storage.set('otaBP', reply.toUpperCase());
          if (!state.keepOtaCache) storage.set('otadatares', reply.toUpperCase());
        }, 100);
      }
    }
  });
  const checksum = vm.runInContext('(function() {' + read('pages/api/unitls/bluetooth/checksum.js')
    .replace(/export /g, '') + '\nreturn { buildPacket, parsePacket }; })()', context);
  context.buildPacket = checksum.buildPacket;
  const timerModule = vm.runInContext('(function() {' + read('pages/api/unitls/bluetooth/bloodPressureTimer.js')
    .replace(/import[\s\S]*?from\s+'[^']+';?/g, '').replace(/export /g, '') +
    '\nreturn { buildBloodPressureTimerPacket, parseBloodPressureTimerResponse }; })()', context);
  context.require = name => {
    assert.equal(name, '../../../api/unitls/bluetooth/bloodPressureTimer.js');
    return timerModule;
  };
  const source = read('pages/tabBar/main/globalweather/' + file + '.vue').split('<script>')[1].split('</script>')[0]
    .replace(/import[\s\S]*?from\s+'[^']+';?/g, '').replace('export default', 'module.exports =');
  vm.runInContext(source, context);
  const component = context.module.exports;
  const page = { $t: (key, values = {}) => key.replace(/\{(\w+)\}/g, (match, name) => values[name] || match),
    $forceUpdate() {}, $nextTick: fn => fn() };
  Object.assign(page, component.data.call(page));
  for (const [key, fn] of Object.entries(component.methods)) page[key] = fn.bind(page);

  async function advance(ms) {
    const target = now + ms;
    await flush();
    for (;;) {
      const next = [...timers].filter(([, task]) => task.at <= target).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      now = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
      await flush();
    }
    now = target;
    await flush();
  }
  function configuredTimers() {
    const bytes = state.writes.filter(w => w.hex !== probe && w.success).flatMap(w => w.bytes);
    const packet = checksum.parsePacket(Uint8Array.from(bytes));
    assert.equal(packet.cmd, 0x03);
    assert.equal(packet.key, 0x21);
    return JSON.parse(JSON.stringify(timerModule.parseBloodPressureTimerResponse(packet.keyValue).timers));
  }
  return { page, storage, state, advance, configuredTimers };
}

for (const firmware of [reportedFirmware, ogsFirmware, ...previousFirmwares]) {
  test('24-hour configuration accepts supported BPW1 firmware and retains both timer intervals: ' + firmware, async () => {
    const h = setup('quick_index', firmware);
    h.page.set24HourMode();
    await h.advance(10000);
    await Promise.all(h.state.modalTasks);
    assert.equal(h.page.activeMode, '24h');
    assert.equal(h.page.sending, false);
    assert.equal(h.storage.get('blood_pressure_timer_config').currentMode, '24h');
    assert.deepEqual(h.configuredTimers(), items);
    assert.equal(h.state.writes[0].hex, probe);
    assert.ok(h.state.writes[1].at - h.state.writes[0].at >= 700);
    assert.ok(h.state.writes.every(w => w.deviceId === 'BPW1-MAC'));
    assert.equal(h.state.toasts.at(-1).title, '配置成功');
  });
}

for (const firmware of [reportedFirmware, ogsFirmware]) {
test('BPW1 retains 7-day intervals: ' + firmware, async () => {
  const h = setup('quick_index', firmware);
  h.page.set7DayMode();
  await h.advance(10000);
  assert.equal(h.page.activeMode, '7d');
  assert.deepEqual(h.configuredTimers().map(t => t.interval), [360, 180]);
});

for (const file of ['custom_index', 'bloodpressuretimer']) {
  test('BPW1 works through the custom timer entry: ' + file + ' / ' + firmware, async () => {
    const h = setup(file, firmware);
    h.page.config.items = items;
    const completion = file === 'custom_index' ? new Promise((resolve, reject) => h.page.OTAdata(resolve, reject)) : null;
    if (!completion) h.page.OTAdata();
    await h.advance(10000);
    if (completion) await completion;
    assert.deepEqual(h.configuredTimers(), items);
  });
}

test('custom settings can also disable timers: ' + firmware, async () => {
  const h = setup('custom_index', firmware);
  h.page.config.items = items;
  const completion = h.page.sendDisableConfigToDevice();
  await h.advance(10000);
  await completion;
  assert.ok(h.configuredTimers().every(t => !t.enabled));
});
}

test('unrecognized fresh firmware cannot pass using an older supported cache, and the prior mode is restored', async () => {
  const h = setup('quick_index', unknownFirmware);
  h.state.keepOtaCache = true;
  h.storage.set('otadatares', previousFirmwares[0]);
  h.page.set24HourMode();
  await h.advance(10000);
  assert.equal(h.state.writes.length, 1);
  assert.equal(h.page.activeMode, 'custom');
  assert.equal(h.page.sending, false);
  assert.equal(h.storage.has('blood_pressure_timer_config'), false);
  assert.match(h.state.modals.at(-1).content, /V5\.8\.6.*兼容性校验/);
});

test('missing or malformed device replies show a connection/information error instead of claiming configuration success', async () => {
  for (const reply of [null, '69C0EB890656', 'not-hex']) {
    const h = setup('quick_index', reply);
    h.page.set24HourMode();
    await h.advance(10000);
    assert.equal(h.state.writes.length, 1);
    assert.equal(h.page.activeMode, 'custom');
    assert.equal(h.state.modals.at(-1).content, '未收到有效的手表设备信息，请检查连接后重试。');
  }
});

test('BLE busy retry still resends the same packet after the original delay', async () => {
  const h = setup();
  h.state.busyFailures = 1;
  h.page.set24HourMode();
  await h.advance(10000);
  assert.equal(h.state.writes[1].hex, h.state.writes[2].hex);
  assert.equal(h.state.writes[2].at - h.state.writes[1].at, 500);
  assert.deepEqual(h.configuredTimers(), items);
});

test('BPW6 24-hour settings retain their original command path', async () => {
  const h = setup();
  h.page.devicetype = 'true';
  h.page.set24HourMode();
  await flush();
  assert.equal(h.state.writes.length, 0);
  assert.equal(h.state.bpw6.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.state.bpw6[0])), [
    { enabled: 1, startHour: 6, dayInterval: 30, nightInterval: 60 }, 'BPW6-MAC'
  ]);
});

test('new firmware and connection prompts have Chinese and English translations', () => {
  const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'module.exports ='), { module: { exports: {} } });
  for (const key of ['当前手表固件 {version} 未通过定时监测兼容性校验，请升级固件后重试。', '未收到有效的手表设备信息，请检查连接后重试。']) {
    assert.equal(messages['zh-CN'][key], key);
    assert.equal(typeof messages['en-US'][key], 'string');
    assert.equal(/[\u4e00-\u9fff]/.test(messages['en-US'][key]), false);
  }
});
