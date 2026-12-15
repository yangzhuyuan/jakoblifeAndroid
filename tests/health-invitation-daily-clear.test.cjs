const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const stripImports = source => source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '');
const originalZone = process.env.TZ;
test.beforeEach(() => { process.env.TZ = 'Asia/Shanghai'; });
test.after(() => {
  if (originalZone === undefined) delete process.env.TZ;
  else process.env.TZ = originalZone;
});

const cn = 'https://cn.invitation.test', us = 'https://us.invitation.test';
const ids = rows => Array.from(rows, row => String(row.id));
function setup({ now = new Date(2026, 11, 11, 10).getTime(), storage, cnHost = cn } = {}) {
  const state = { now, requests: [], rows: [
    { id: 'one', inviteeId: 'owner', status: 0, metrics: ['heartrate'], expiresAt: now + 7 * 86400000 },
    { id: 'two', inviteeId: 'owner', status: 0, metrics: ['oxygen'] }
  ] };
  storage ||= new Map([['userid', 'owner'], ['token', 'token'], ['URL_APP_IP', cnHost]]);
  const context = vm.createContext({
    module: { exports: {} }, APP_IP_CN: cnHost, APP_IP_US: us, URL_APP_IP_STORAGE_KEY: 'URL_APP_IP',
    languageMessages: { 'en-US': { invitationClearedLocal: 'Hidden for today',
      invitationClearFailed: 'Could not clear', invitationServiceUnavailable: 'Unavailable' } },
    resolveAppLocale: locale => locale,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [state.now])); }
      static now() { return state.now; }
    },
    uni: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, JSON.parse(JSON.stringify(value))),
      showToast() {},
      request(options) {
        state.requests.push(options);
        options.success({ statusCode: 200, data: { code: 200, data: state.rows } });
      }
    },
    mapMutations: () => ({ setpendinglenth(count) { state.messageCount = count; } })
  });
  const api = vm.runInContext(stripImports(read('pages/api/healthInvitations.js')).replace(/export /g, '') +
    ';({listHealthInvitations, clearHealthInvitationMessages})', context);
  return {
    state, storage,
    list: () => api.listHealthInvitations(storage.get('URL_APP_IP')),
    clear: rows => api.clearHealthInvitationMessages(storage.get('URL_APP_IP'), rows),
    page() {
      vm.runInContext(stripImports(read('pages/tabBar/my/message.vue').split('<script>')[1].split('</script>')[0])
        .replace('export default', 'module.exports ='), context);
      const component = context.module.exports;
      const page = { ...component.data(), pageVisible: true, $url_APP_IP: cnHost,
        $url_pending: '/legacy/pending', $i18n: { locale: 'en-US' },
        $post: async () => ({ code: 200, data: [] }) };
      for (const [key, method] of Object.entries(component.methods)) page[key] = method.bind(page);
      for (const [key, getter] of Object.entries(component.computed)) {
        Object.defineProperty(page, key, { get: getter.bind(page) });
      }
      return page;
    }
  };
}

test('clear hides only the cleared invitations for today without accepting or rejecting them', async () => {
  const app = setup();
  const rows = await app.list();
  const requestsBefore = app.state.requests.length;
  assert.deepEqual(Array.from(app.clear([rows[0], { id: 'legacy', invitationKind: 'share' }])), ['one']);
  assert.equal(app.state.requests.length, requestsBefore);
  assert.deepEqual(ids(await app.list()), ['two']);
  assert.equal(app.state.rows[0].status, 0);
  assert.ok(app.state.requests.every(request => request.method === 'GET' && request.url.endsWith('/pending')));
  const reopened = setup({ storage: app.storage, now: new Date(2026, 11, 11, 23).getTime() });
  assert.deepEqual(ids(await reopened.list()), ['two']);
});

for (const [zone, year, month, day, hour] of [
  ['Asia/Shanghai', 2026, 11, 11, 23],
  ['America/Los_Angeles', 2026, 11, 11, 23],
  ['Asia/Shanghai', 2026, 11, 31, 23],
  ['Asia/Shanghai', 2028, 1, 29, 23],
  ['America/New_York', 2026, 2, 8, 0],
  ['America/New_York', 2026, 10, 1, 0]
]) {
  test(`pending invitations reappear at local midnight: ${zone} ${year}-${month + 1}-${day}`, async () => {
    process.env.TZ = zone;
    const app = setup({ now: new Date(year, month, day, hour, 30).getTime() });
    app.clear(await app.list());
    const midnight = new Date(year, month, day + 1).getTime();
    app.state.now = midnight - 1;
    assert.deepEqual(ids(await app.list()), []);
    app.state.now = midnight;
    assert.deepEqual(ids(await app.list()), ['one', 'two']);
  });
}

test('repeated clears accumulate for today and can be applied again tomorrow', async () => {
  const app = setup();
  const rows = await app.list();
  app.clear([rows[0]]);
  app.clear([rows[1]]);
  assert.deepEqual(ids(await app.list()), []);
  app.state.now = new Date(2026, 11, 12, 8).getTime();
  assert.deepEqual(ids(await app.list()), ['one', 'two']);
  app.clear([rows[0]]);
  assert.deepEqual(ids(await app.list()), ['two']);
  app.state.now = new Date(2026, 11, 13).getTime();
  assert.deepEqual(ids(await app.list()), ['one', 'two']);
});

test('new invitations stay visible and removed server invitations are not restored tomorrow', async () => {
  const app = setup();
  app.clear(await app.list());
  app.state.rows.push({ id: 'new', inviteeId: 'owner', status: 0 });
  assert.deepEqual(ids(await app.list()), ['new']);
  // The pending endpoint no longer returns accepted, rejected or expired invitations.
  app.state.rows = app.state.rows.filter(row => row.id !== 'one');
  app.state.now = new Date(2026, 11, 12).getTime();
  assert.deepEqual(ids(await app.list()), ['two', 'new']);
});

test('daily hiding stays isolated by account and environment', async () => {
  const app = setup();
  const rows = await app.list();
  app.clear(rows);
  app.storage.set('URL_APP_IP', us);
  assert.deepEqual(ids(await app.list()), ['one', 'two']);
  app.storage.set('URL_APP_IP', cn);
  app.storage.set('userid', 'other-owner');
  assert.deepEqual(ids(await app.list()), ['one', 'two']);
  assert.throws(() => app.clear(rows), /staleRequest/);
  app.storage.set('userid', 'owner');
  assert.deepEqual(ids(await app.list()), []);
});

test('old records without a clear date do not continue hiding invitations for seven days', async () => {
  const app = setup();
  app.storage.set('health-invitation-messages:hidden:v1:' + encodeURIComponent(cn) + ':owner', [
    { id: 'one', expiresAt: app.state.now + 7 * 86400000 }
  ]);
  assert.deepEqual(ids(await app.list()), ['one', 'two']);
});

test('production does not load invitations or include them in the shared message count', async () => {
  const app = setup({ cnHost: 'https://jakoblife.jakob-techs.com' });
  const page = app.page();
  page.$post = async () => ({ code: 200, data: [{ id: 'shared' }] });
  page.selectMessageType('requested');
  await page.pending();
  assert.equal(page.activeMessageType, 'shared');
  assert.deepEqual(ids(page.visibleMessages), ['shared']);
  assert.equal(app.state.messageCount, 1);
  assert.equal(app.state.requests.length, 0);
  assert.equal(page.loadError, false);
});

test('QA refresh restores invitations and their message count on the next day', async () => {
  const app = setup({ cnHost: 'https://jakoblife-qa.jakob-techs.com' });
  const page = app.page();
  page.selectMessageType('requested');
  await page.pending();
  assert.equal(app.state.messageCount, 2);
  page.clearMessages();
  assert.equal(page.visibleMessages.length, 0);
  assert.equal(app.state.messageCount, 0);
  await page.pending();
  assert.equal(page.visibleMessages.length, 0);
  app.state.now = new Date(2026, 11, 12).getTime();
  await page.pending();
  assert.deepEqual(ids(page.visibleMessages), ['one', 'two']);
  assert.equal(app.state.messageCount, 2);
});
