const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('components/sharevue/HealthInvitation.vue');
const withoutImports = code => code.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '');
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'result ='), {});

function setup(overrides = {}) {
  const invitation = {
    id: 'invite-1', inviteeId: 'owner', inviterName: 'Member', inviterAccount: 'member-account',
    status: 0, expired: false, metrics: ['highPressure', 'lowPressure', 'heartrate'],
    grantedMetrics: [], ...overrides
  };
  const requests = [], pendingResponses = [], events = [], toasts = [];
  let backCount = 0;
  const origin = 'https://invitation.test';
  const storage = { token: 'test-token', userid: 'owner', URL_APP_IP: origin };
  const context = vm.createContext({
    module: { exports: {} }, languageMessages: messages, resolveAppLocale: locale => locale,
    APP_IP_CN: origin, APP_IP_US: origin, URL_APP_IP_STORAGE_KEY: 'URL_APP_IP',
    uni: {
      getStorageSync: key => storage[key],
      request(options) {
        requests.push({ method: options.method, url: options.url, data: JSON.parse(JSON.stringify(options.data)) });
        if (options.method === 'GET') {
          options.success({ statusCode: 200, data: { code: 200, data: invitation } });
        } else pendingResponses.push(options);
      },
      $emit: event => events.push(event), showToast: options => toasts.push(options.title),
      navigateBack: () => backCount++
    }
  });
  vm.runInContext(withoutImports(read('pages/api/healthInvitations.js')).replace(/export /g, ''), context);
  vm.runInContext(withoutImports(source.split('<script>')[1].split('</script>')[0])
    .replace('export default', 'module.exports ='), context);
  const component = context.module.exports;
  const page = { ...component.data(), invitationId: invitation.id, $url_APP_IP: origin, $i18n: { locale: 'zh-CN' } };
  for (const [key, method] of Object.entries(component.methods)) page[key] = method.bind(page);
  for (const [key, getter] of Object.entries(component.computed)) {
    Object.defineProperty(page, key, { get: getter.bind(page) });
  }
  return {
    page, requests, events, toasts, invitation, get backCount() { return backCount; },
    respond(error) {
      const options = pendingResponses.shift();
      assert.ok(options, 'a response must be pending');
      options.success({ statusCode: 200, data: error ? { code: 409, msg: error } : {
        code: 200, data: { ...invitation, status: options.data.accepted ? 1 : 2,
          grantedMetrics: options.data.metrics || [] }
      } });
    }
  };
}

test('opening an invitation loads its metrics without submitting any response', async () => {
  const app = setup();
  await app.page.load();
  assert.equal(app.page.canRespond, true);
  assert.deepEqual(Array.from(app.page.invitation.metrics), app.invitation.metrics);
  assert.deepEqual(app.requests.map(request => request.method), ['GET']);
  assert.equal(app.backCount, 0);
});

test('accept sends the complete invitation metrics and ignores any old selection state', async () => {
  const app = setup();
  await app.page.load();
  app.page.selected = ['heartrate'];
  const pending = app.page.respond(true);
  assert.deepEqual(app.requests[1].data, { accepted: true, metrics: app.invitation.metrics });
  assert.ok(app.requests[1].url.endsWith('/invite-1/respond'));
  app.respond();
  await pending;
  assert.deepEqual(app.events, ['health-invitations-changed']);
  assert.equal(app.backCount, 1);
});

test('reject sends no metrics and returns to the message list', async () => {
  const app = setup();
  await app.page.load();
  const pending = app.page.respond(false);
  assert.deepEqual(app.requests[1].data, { accepted: false });
  app.respond();
  await pending;
  assert.equal(app.page.invitation.status, 2);
  assert.equal(app.backCount, 1);
});

test('rapid actions submit once; a failed response can be retried with the full metrics', async () => {
  const app = setup();
  await app.page.load();
  const pending = app.page.respond(true);
  await app.page.respond(true);
  await app.page.respond(false);
  assert.equal(app.requests.length, 2);
  app.respond('invitationBusy');
  await pending;
  assert.equal(app.page.error, 'invitationBusy');
  assert.equal(app.page.busy, false);
  assert.equal(app.backCount, 0);
  assert.deepEqual(app.events, []);
  const retry = app.page.respond(true);
  assert.deepEqual(app.requests[2].data, { accepted: true, metrics: app.invitation.metrics });
  app.respond();
  await retry;
  assert.equal(app.backCount, 1);
});

test('expired, handled, invalid and other-account invitations cannot submit responses', async () => {
  for (const fixture of [{ expired: true }, { status: 1 }, { status: 2 }, { metrics: [] },
    { metrics: null }, { inviteeId: 'another-owner' }]) {
    const app = setup(fixture);
    await app.page.load();
    assert.ok(!app.page.canRespond);
    await app.page.respond(true);
    await app.page.respond(false);
    assert.equal(app.requests.length, 1, JSON.stringify(fixture));
  }
});

test('recipient view has no metric selection controls and uses the requested copy', () => {
  const template = source.split('<script>')[0];
  assert.doesNotMatch(template, /<checkbox|<radio|<switch|@change/);
  assert.equal(messages['zh-CN'].invitationOwnerConsent, '对方邀请您共享健康数据');
  assert.equal(messages['zh-CN'].invitationRequestSummary, '对方邀请您共享健康数据');
  assert.equal(messages['zh-CN'].invitationAccept, '接收');
  assert.equal(messages['zh-CN'].reject, '拒绝');
});
