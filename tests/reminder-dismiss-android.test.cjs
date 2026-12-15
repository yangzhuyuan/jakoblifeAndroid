const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/Reminders/api', name + '.js'), 'utf8');
const source = read('medicationNotificationDismissAndroid').replace(/\bexport /g, '');
const scope = 'server:user';
const at = 1794441600000;
const event = extra => ({ kind: 'bp', action: 'reminded', itemIds: ['bp1'], at, ...extra });
function delivery(extra = {}) {
  const row = { id: 1000, tag: 'jakob_medication', when: at - 5, postedAt: at + 5, extras: {}, ...extra };
  return { ...row, getTag: () => row.tag, getId: () => row.id, getPostTime: () => row.postedAt,
    getNotification: () => ({ when: row.when, extras: { getString: key => row.extras[key] || null } }) };
}
function setup(active = []) {
  const prefs = new Map([['scope', scope], ['health.bp.rows', JSON.stringify([{ id: 'bp1' }, { id: 'bp2' }])], ['rows', JSON.stringify([{ id: 'med1' }])]]);
  const cancelled = [], alarms = [at + 86400000], checks = {};
  const manager = { getActiveNotifications: () => active, cancel: (tag, id) => {
    cancelled.push({ tag, id }); active = active.filter(row => row.tag !== tag || row.id !== id);
  } };
  const android = { runtimeMainActivity: () => ({
    getSharedPreferences: (name, mode) => {
      assert.equal(name, 'jakob_medication_v1'); assert.equal(mode, 0);
      return { getString: (key, fallback) => prefs.has(key) ? prefs.get(key) : fallback };
    }, getSystemService: name => { assert.equal(name, 'notification'); return manager; }
  }), invoke: (target, method, ...args) => target[method](...args), getAttribute: (target, key) => target[key] };
  const dismiss = vm.runInNewContext(source + '\ndismissAndroidHealthReminder');
  return { android, prefs, cancelled, alarms, checks, manager, active: () => active,
    dismiss: value => dismiss(android, { scope, event: JSON.stringify(value) }) };
}

test('legacy Android delivery stops through NotificationManager with no new plugin endpoint', () => {
  const h = setup([delivery(), delivery({ id: 1001 }), delivery({ tag: null, id: 1000 })]);
  assert.equal(h.dismiss(event()).dismissed, 1);
  assert.deepEqual(h.cancelled, [{ tag: 'jakob_medication', id: 1000 }]);
  assert.equal(h.active().length, 2, 'other reminders and keepalive notification remain');
  assert.deepEqual(h.alarms, [at + 86400000]); assert.deepEqual(h.checks, {});
  assert.equal(h.dismiss(event()).dismissed, 0, 'dismiss is idempotent');
});

test('legacy notification IDs use the current row index and medication/BP namespaces', () => {
  const h = setup([delivery({ id: 0 }), delivery(), delivery({ id: 1001 })]);
  h.dismiss(event({ itemIds: ['bp2'] }));
  h.dismiss(event({ kind: 'medication', itemIds: ['med1'] }));
  assert.deepEqual(h.cancelled.map(row => row.id), [1001, 0]);
  assert.equal(h.active()[0].id, 1000);
});

test('old dialogs cannot stop a newer delivery reusing the same notification ID', () => {
  for (const offset of [1, 60000, 86400000]) {
    const h = setup([delivery({ when: at + offset, postedAt: at + offset + 5 })]);
    assert.equal(h.dismiss(event()).dismissed, 0);
  }
});

test('legacy matching requires event creation between notification construction and posting', () => {
  for (const value of [event({ at: at - 6 }), event({ at: at + 6 }), event({ at: null }), event({ itemIds: ['removed'] }), event({ action: 'openBP' })]) {
    const h = setup([delivery()]); assert.equal(h.dismiss(value).dismissed, 0);
  }
  const h = setup([delivery({ when: 0 })]); assert.equal(h.dismiss(event()).dismissed, 0);
});

test('snoozed legacy delivery matches the actual delivery time, not the earlier scheduled time', () => {
  const h = setup([delivery()]);
  assert.equal(h.dismiss(event({ scheduledAt: at - 600000 })).dismissed, 1);
});

test('new delivery token matches the exact notification even after the row order changes', () => {
  const h = setup([delivery({ id: 1007, when: at - 600000, extras: { 'jakob.reminder.token': 'delivery-1', 'jakob.reminder.scope': scope } })]);
  assert.equal(h.dismiss(event({ notificationToken: 'delivery-1', action: 'openBP' })).dismissed, 1);
  assert.equal(h.cancelled[0].id, 1007);
});

test('tokens and account scope cannot fall back to legacy ID matching', () => {
  for (const [notificationToken, deliveredToken, deliveredScope] of [
    ['old', 'new', scope], ['', 'new', scope], ['new', '', scope], ['new', 'new', 'server:another-user']
  ]) {
    const h = setup([delivery({ extras: { 'jakob.reminder.token': deliveredToken, 'jakob.reminder.scope': deliveredScope } })]);
    assert.equal(h.dismiss(event({ notificationToken })).dismissed, 0);
  }
});

test('logout, unknown reminder kinds and unavailable system service fail without cancelling anything', () => {
  const h = setup([delivery()]);
  h.prefs.set('scope', 'another-account'); assert.throws(() => h.dismiss(event()), /session changed/);
  h.prefs.set('scope', scope); assert.throws(() => h.dismiss(event({ kind: 'unknown' })), /Invalid/);
  h.manager.getActiveNotifications = () => undefined;
  assert.throws(() => h.dismiss(event()), /unavailable/); assert.deepEqual(h.cancelled, []);
});

test('runtime directly dismisses on an old Android base, with no native timeout or server write', async () => {
  const h = setup([delivery()]);
  const values = new Map([['userid', 'user'], ['token', 'signed-in']]);
  const storage = { getStorageSync: key => values.get(key) || '' };
  const create = vm.runInNewContext(read('medicationNotifications').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '') + '\ncreateMedicationNotifications', { setTimeout, clearTimeout });
  const calls = [];
  const service = create({ storage, getBaseUrl: () => 'server',
    plugin: { setSession: (args, cb) => { calls.push('setSession'); cb({ ok: true }); } },
    dismissDelivered: args => { assert.equal(args.scope, scope); return h.dismiss(JSON.parse(args.event)); }
  });
  const result = await service.health('dismissHealthReminder', { event: JSON.stringify(event()) });
  assert.equal(result.dismissed, 1); assert.deepEqual(calls, ['setSession']);
  const pending = service.health('dismissHealthReminder', { event: JSON.stringify(event()) });
  values.set('userid', 'another-user'); await assert.rejects(pending, /session changed/);
  values.delete('token'); await assert.rejects(service.health('dismissHealthReminder', { event: JSON.stringify(event()) }));
  assert.equal(h.cancelled.length, 1);
});
