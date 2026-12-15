const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function setup() {
  const storage = new Map([['userid', 'account-1'], ['token', 'token-1'], ['deviceSn', 'real-device']]);
  const state = { requests: [], response: { code: 200 }, devices: new Map(), randomCalls: 0 };
  const source = fs.readFileSync(path.join(__dirname, '../pages/api/bpReaderDevice.js'), 'utf8');
  const randomMath = Object.create(Math);
  randomMath.random = () => { state.randomCalls++; return Math.random(); };
  const context = vm.createContext({ module: { exports: {} }, Math: randomMath });
  vm.runInContext(source.replace(/export /g, '') + '\nmodule.exports = { createBPReaderDevice, getBPReaderDeviceSn };', context);
  const options = {
    baseUrl: 'https://test.invalid', registerUrl: '/prod-api/jakoblife/fat_scale',
    queryDevicesUrl: '/query', bindUrl: '/bind',
    storage: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => {
        if (state.storageFailure) throw new Error('Storage unavailable');
        storage.set(key, JSON.parse(JSON.stringify(value)));
      }
    },
    post: async (url, data, headers) => {
      state.requests.push({ url, data, headers });
      const owner = storage.get('userid');
      if (state.wait) await state.wait;
      if (url.endsWith('/query')) {
        if (state.queryFailure) throw new Error('offline');
        return state.queryResponse || { code: 200, rows: state.devices.get(owner) || [] };
      }
      if (url.endsWith('/bind')) {
        state.devices.set(owner, [{ ...data }]);
        return { code: 200 };
      }
      if (state.networkFailure) throw new Error('offline');
      return state.response;
    }
  };
  return { storage, state, options,
    create: overrides => context.module.exports.createBPReaderDevice({ ...options, ...overrides }),
    getSn: () => context.module.exports.getBPReaderDeviceSn(options) };
}

test('registration uses the original device endpoint headers while account queries/binding retain authorization', async () => {
  const h = setup();
  assert.equal(h.getSn(), '');
  assert.equal(h.state.requests.length, 0);
  const first = await h.create().ensureBound();
  const request = h.state.requests[1];
  assert.equal(request.url, 'https://test.invalid/prod-api/jakoblife/fat_scale');
  assert.deepEqual(Object.keys(request.headers), ['content-type']);
  assert.equal(request.headers['content-type'], 'application/json;charset=UTF-8');
  assert.equal(h.state.requests[0].headers.Authorization, 'Bearer token-1');
  assert.equal(h.state.requests[2].headers.Authorization, 'Bearer token-1');
  assert.equal(parseInt(first.mac.slice(0, 2), 16) & 3, 2);
  h.storage.set('token', 'refreshed-token');
  const second = await h.create().ensureBound();
  assert.equal(second.deviceSn, first.deviceSn);
  assert.equal(second.mac, first.mac);
  assert.equal(h.state.requests.filter(r => r.url.endsWith('/fat_scale')).length, 1);
  assert.equal(h.storage.get('deviceSn'), 'real-device');
  assert.equal(h.getSn(), first.deviceSn);
});

test('concurrent requests across page instances share a single registration', async () => {
  const h = setup();
  let release;
  h.state.wait = new Promise(resolve => { release = resolve; });
  const one = h.create().ensureBound();
  const two = h.create().ensureBound();
  assert.equal(h.state.requests.length, 1);
  release();
  const results = await Promise.all([one, two]);
  assert.equal(results[0].deviceSn, results[1].deviceSn);
  assert.equal(results[0].registered, true);
  assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query', 'fat_scale', 'bind']);
});

test('network or API rejection preserves the identifiers for retry', async () => {
  for (const response of [undefined, { code: 500 }, { code: 401 }, { code: 403 },
    { status: 403, error: 'Forbidden', path: '/jakoblife/fat_scale' }, { code: 200, networkFailure: true }]) {
    const h = setup();
    h.state.response = response;
    h.state.networkFailure = !!(response && response.networkFailure);
    await assert.rejects(h.create().ensureBound());
    const first = h.state.requests[1].data;
    assert.equal(h.state.requests.some(r => r.url.endsWith('/bind')), false);
    assert.equal(h.storage.get('bp_reader_device:https://test.invalid:account-1').registered, false);
    h.state.response = { code: 200 };
    h.state.networkFailure = false;
    const retry = await h.create().ensureBound();
    assert.equal(retry.deviceSn, first.deviceSn);
    assert.equal(retry.mac, first.mac);
    assert.equal(h.state.requests.filter(r => r.url.endsWith('/fat_scale')).length, 2);
  }
});

test('account switching isolates identity and logging back into the same account restores its server identity', async () => {
  const h = setup();
  const old = h.create();
  const first = await old.ensureBound();
  h.storage.set('userid', 'account-2');
  h.storage.set('token', 'token-2');
  assert.equal(h.getSn(), '');
  await assert.rejects(old.ensureBound(), /account changed/);
  const second = await h.create().ensureBound();
  assert.notEqual(second.deviceSn, first.deviceSn);
  assert.notEqual(second.mac, first.mac);
  h.storage.clear();
  await assert.rejects(h.create().ensureBound(), /account changed/);
  h.storage.set('userid', 'account-2');
  h.storage.set('token', 'new-session');
  const nextSession = await h.create().ensureBound();
  assert.equal(nextSession.deviceSn, second.deviceSn);
  assert.equal(nextSession.mac, second.mac);
});

test('failure to persist identifiers stops registration instead of using an unstable SN', async () => {
  const h = setup();
  h.state.storageFailure = true;
  await assert.rejects(h.create().ensureBound(), /Storage unavailable/);
  assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query']);
});

test('a second phone with empty local storage reuses the account device without generating or registering anything', async () => {
  const phone1 = setup();
  const first = await phone1.create().ensureBound();
  const phone2 = setup();
  phone2.state.devices = phone1.state.devices;
  const reused = await phone2.create().ensureBound();
  assert.equal(reused.deviceSn, first.deviceSn);
  assert.equal(reused.mac, first.mac);
  assert.equal(phone2.getSn(), first.deviceSn);
  assert.equal(phone2.state.randomCalls, 0);
  assert.deepEqual(phone2.state.requests.map(r => r.url.split('/').pop()), ['query']);
});

test('a device already bound on another phone takes precedence over a locally generated, unbound draft', async () => {
  const h = setup();
  const key = 'bp_reader_device:https://test.invalid:account-1';
  h.storage.set(key, { deviceSn: '1000599999999999CARM', mac: '02:99:99:99:99:99', registered: true, bound: false });
  h.state.devices.set('account-1', [{ deviceSn: '1000512345678901CARM', mac: '0a1234567890' }]);
  const restored = await h.create().ensureBound();
  assert.equal(restored.deviceSn, '1000512345678901CARM');
  assert.equal(restored.mac, '0A:12:34:56:78:90');
  assert.equal(h.state.randomCalls, 0);
  assert.equal(h.storage.get(key).bound, true);
  assert.equal(h.state.requests.length, 1);
});

test('all phones select the same existing device when old duplicates are returned in different orders', async () => {
  const rows = [
    { deviceSn: '1000599999999999CARM', mac: '02:99:99:99:99:99' },
    { deviceSn: '1000511111111111CARM', mac: '02:11:11:11:11:11' }
  ];
  for (const ordered of [rows, [...rows].reverse()]) {
    const h = setup();
    h.state.devices.set('account-1', ordered);
    assert.equal((await h.create().ensureBound()).deviceSn, rows[1].deviceSn);
    assert.equal(h.state.randomCalls, 0);
  }
});

test('query failures and malformed responses never generate a replacement device', async () => {
  for (const flags of [{ queryFailure: true }, { queryResponse: { code: 500, rows: [] } },
    { queryResponse: { code: 200 } }, { queryResponse: { code: 200, rows: {} } }]) {
    const h = setup();
    Object.assign(h.state, flags);
    await assert.rejects(h.create().ensureBound());
    assert.equal(h.state.randomCalls, 0);
    assert.equal(h.getSn(), '');
    assert.equal(h.state.requests.length, 1);
  }
});

test('switching accounts during the server query cannot copy another account device into local storage', async () => {
  const h = setup();
  h.state.devices.set('account-1', [{ deviceSn: '1000512345678901CARM', mac: '02:11:22:33:44:55' }]);
  let release;
  h.state.wait = new Promise(resolve => { release = resolve; });
  const loading = h.create().ensureBound();
  h.storage.set('userid', 'account-2');
  h.storage.set('token', 'token-2');
  release();
  await assert.rejects(loading, /account changed/);
  assert.equal([...h.storage.keys()].some(key => key.startsWith('bp_reader_device:')), false);
  assert.equal(h.state.randomCalls, 0);
});

test('a bound device whose server row omits MAC still reuses its SN instead of inventing a replacement', async () => {
  const h = setup();
  h.state.devices.set('account-1', [{ deviceSn: '1000512345678901CARM', mac: null }]);
  const restored = await h.create().ensureBound();
  assert.equal(restored.deviceSn, '1000512345678901CARM');
  assert.equal(restored.mac, '');
  assert.equal(h.state.randomCalls, 0);
  assert.equal(h.state.requests.length, 1);
});

test('bound server devices tolerate placeholder MAC values without replacing their identity', async () => {
  for (const mac of ['null', 'undefined', '0', '--', 'unknown', 'AA:BB:CC:DD:EE:GG']) {
    const h = setup();
    const deviceSn = '1000512345678901CARM';
    h.state.devices.set('account-1', [{ deviceSn, mac }]);
    const restored = await h.create().ensureBound();
    assert.equal(restored.deviceSn, deviceSn);
    assert.equal(restored.mac, '');
    assert.equal(restored.bound, true);
    assert.equal(h.state.randomCalls, 0);
    assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query']);
    assert.equal(h.storage.get('deviceSn'), 'real-device');
  }
});

test('server and same-SN cached MAC formats are normalized without borrowing another device MAC', async () => {
  const deviceSn = '1000512345678901CARM';
  const key = 'bp_reader_device:https://test.invalid:account-1';
  for (const [remoteMac, cachedSn, cachedMac, expected] of [
    [' 0a-12-34-56-78-90 ', '', '', '0A:12:34:56:78:90'],
    ['null', deviceSn, '0a1234567890', '0A:12:34:56:78:90'],
    [null, deviceSn, '0a:12:34:56:78:90', '0A:12:34:56:78:90'],
    ['unknown', deviceSn, 'invalid', ''],
    ['null', '1000599999999999CARM', '02:99:99:99:99:99', '']
  ]) {
    const h = setup();
    if (cachedSn) h.storage.set(key, { deviceSn: cachedSn, mac: cachedMac, registered: true, bound: true });
    h.state.devices.set('account-1', [{ deviceSn, mac: remoteMac }]);
    const restored = await h.create().ensureBound();
    assert.equal(restored.deviceSn, deviceSn);
    assert.equal(restored.mac, expected);
    assert.equal(h.storage.get(key).mac, expected);
    assert.equal(h.state.randomCalls, 0);
    assert.equal(h.state.requests.length, 1);
  }
});

test('an invalid unbound local MAC still blocks registration instead of creating a new identity', async () => {
  const h = setup();
  const deviceSn = '1000512345678901CARM';
  h.storage.set('bp_reader_device:https://test.invalid:account-1', {
    deviceSn, mac: 'invalid', registered: false, bound: false
  });
  await assert.rejects(h.create().ensureBound(), /Invalid BP reader device cache/);
  assert.equal(h.getSn(), deviceSn);
  assert.equal(h.state.randomCalls, 0);
  assert.deepEqual(h.state.requests.map(r => r.url.split('/').pop()), ['query']);
});
