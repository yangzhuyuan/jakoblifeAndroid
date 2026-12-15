const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const readerFile = path.join(root, 'pages/api/bpReaderDevice.js');
const entry = path.join(root, 'pages/tabBar/main/Reminders/api/bpReminderMeasurement.js');
const reader = fs.readFileSync(readerFile, 'utf8');
const repair = fs.readFileSync(path.join(root, '.tmp/reminder-export-fixture.txt'), 'utf8');
const oldReader = reader.replace(/^export function excludeBPReaderDevices\(rows\) \{[\s\S]*?^\}/m, '');
assert.notEqual(oldReader, reader);

// Load real ES module exports and their relative dependencies, rather than injecting a mock filter.
function load(file, readerSource = reader) {
  const cache = new Map();
  function url(filename) {
    if (cache.has(filename)) return cache.get(filename);
    const source = (filename === readerFile ? readerSource : fs.readFileSync(filename, 'utf8')).replace(/(['\"])@\//g, (_, quote) => quote + path.relative(path.dirname(filename), root).replace(/\\/g, '/') + '/');
    const linked = source.replace(/(\bfrom\s+)(['"])(\.[^'"]+)\2/g,
      (_, prefix, quote, relative) => prefix + quote + url(path.resolve(path.dirname(filename), relative)) + quote);
    const result = 'data:text/javascript;base64,' + Buffer.from(linked).toString('base64');
    cache.set(filename, result);
    return result;
  }
  return import(url(file));
}

test('real reminder imports reject a reader module with the reported missing export', async () => {
  await assert.rejects(load(entry, oldReader), /does not provide an export named 'excludeBPReaderDevices'/);
});

test('delivered export repair preserves virtual-device exclusion and existing reader exports', async () => {
  const current = await load(readerFile), fixed = await load(readerFile, oldReader + '\n' + repair);
  assert.deepEqual(Object.keys(fixed).sort(), Object.keys(current).sort());
  const realCuff = { deviceModelId: '10005', deviceSn: 'real-cuff' };
  const realWatch = { deviceModelId: '30001', deviceSn: 'real-watch' };
  const rows = [null, { deviceModelId: '10005', deviceSn: '100051234CARM' },
    { deviceModelId: '30000', deviceSn: '100059876CARM' }, realCuff, realWatch];
  const before = JSON.stringify(rows);
  assert.deepEqual(fixed.excludeBPReaderDevices(rows), [realCuff, realWatch]);
  for (const input of [rows, [], null, undefined])
    assert.deepEqual(fixed.excludeBPReaderDevices(input), current.excludeBPReaderDevices(input));
  assert.equal(JSON.stringify(rows), before);
});

for (const [label, source] of [['workspace', reader], ['delivered Mac repair', oldReader + '\n' + repair]]) {
  test(label + ' generates BP notification text through the real module dependency graph', async () => {
    const previous = global.uni;
    const storage = new Map([['token', 'test-token'], ['URL_APP_IP', 'https://test.invalid']]);
    global.uni = { getStorageSync: key => storage.get(key) || '', $on: () => {} };
    try {
      const api = await load(entry, source);
      const reminder = { id: 'bp8', enabled: true, times: ['08:00'], sound: 'alarm', soundSeconds: 24 };
      const cases = [
        [[], '健康提醒血压到点提示'],
        [[{ deviceModelId: '10005', deviceSn: '100051234CARM' }], '健康提醒血压到点提示'],
        [[{ deviceModelId: '10005', deviceSn: 'real-cuff' }], '健康提醒血压计通知'],
        [[{ deviceModelId: '30001', deviceSn: 'real-watch' }], '健康提醒手表通知'],
        [null, '健康提醒血压到点提示']
      ];
      for (const [rows, body] of cases) {
        const prompts = api.createBPReminderPrompts({ $t: key => key, $url_queryDevices: '/devices',
          $post: async () => { if (rows === null) throw new Error('offline'); return { code: 200, rows }; }
        }, { account: () => ({ baseUrl: 'https://test.invalid', token: 'test-token', userId: 'user1' }),
          store: () => ({}), isActive: () => true, dismiss: async () => {} });
        assert.deepEqual(await prompts.decorate([reminder]), [{ ...reminder, notificationBody: body }]);
      }
    } finally {
      if (previous === undefined) delete global.uni;
      else global.uni = previous;
    }
  });
}
