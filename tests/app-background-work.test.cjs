const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const flush = () => new Promise(setImmediate);
function methods(file, names) {
  const source = read(file);
  return '({' + names.map(name => {
    const start = source.indexOf('\t\t\t' + name + '('), end = source.indexOf('\n\t\t\t},', start);
    assert.ok(start >= 0 && end > start, name);
    return source.slice(start, end + 5);
  }).join(',') + '})';
}
function setup() {
  const storage = new Map(), timers = new Map(), requests = [], storageCallbacks = [], calls = [];
  let id = 0;
  const context = vm.createContext({ console, module: {exports: {}}, HealthReminderCard: {}, Vue: {prototype: {$globalTimers: {}}},
    getTimezoneSignature: () => 'Asia/Shanghai|480',
    isDingweiEnabled: () => true, checkNotificationPermissions: () => calls.push('permission'),
    setInterval: (fn, ms) => { timers.set(++id, {fn, ms, interval: true}); return id; },
    setTimeout: (fn, ms) => { timers.set(++id, {fn, ms}); return id; },
    clearInterval: key => timers.delete(key), clearTimeout: key => timers.delete(key),
    uni: {
      getStorageSync: key => storage.get(key) || '', setStorageSync: (key, value) => storage.set(key, value),
      $off() {}, setNavigationBarTitle() {},
      getStorageInfo: options => storageCallbacks.push(options.success),
      request: options => {
        const task = {abort() { calls.push('abort'); options.complete(); }};
        requests.push({...options, task}); return task;
      }
    }
  });
  vm.runInContext(read('pages/api/unitls/tabRefresh.js').replace(/\bexport /g, ''), context);
  const app = vm.runInContext(methods('App.vue', ['startNotificationPermissionWatch', 'stopNotificationPermissionWatch',
    'cancelReceiverRequest', 'startInterval', 'stopInterval', 'receiver_list']), context);
  Object.assign(app, {$url_APP_IP: 'api', $url_receiver_list: '/share'});
  app.receiver_list = app.receiver_list.bind(app);
  const login = (user = 'one', token = 'token') => { storage.set('userid', user); storage.set('token', token); };
  function run(ms) {
    for (const [key, timer] of [...timers]) if (timer.ms === ms) {
      if (!timer.interval) timers.delete(key);
      timer.fn();
    }
  }
  return {context, storage, timers, requests, storageCallbacks, calls, app, login, run};
}

test('app-wide sharing poll is idle while logged out and bounds unfinished requests after login', () => {
  const h = setup();
  for (let i = 0; i < 20; i++) { h.app.startInterval(); h.run(5000); }
  assert.equal(h.timers.size, 1); assert.equal(h.requests.length, 0);
  h.login(); for (let i = 0; i < 20; i++) h.run(5000);
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].timeout, 15000);
  h.requests[0].fail({errMsg: 'timeout'}); h.requests[0].complete(); h.run(5000);
  assert.equal(h.requests.length, 2, 'next tick retries without overlapping the timed-out request');
});

test('logout aborts the previous request and same-account relogin ignores its late result', () => {
  const h = setup(); h.login(); h.app.receiver_list(); const old = h.requests[0];
  h.app.cancelReceiverRequest(); h.storage.clear(); h.app.receiver_list();
  assert.equal(h.requests.length, 1); assert.deepEqual(h.calls, ['abort']);
  h.login(); h.app.receiver_list(); const current = h.app._receiverRequest;
  old.success({data: {code: 200, data: [{id: 'old'}]}}); old.complete();
  assert.equal(h.storageCallbacks.length, 0); assert.equal(h.app._receiverRequest, current);
  h.requests[1].success({data: {code: 200, data: [{id: 'new'}]}}); h.requests[1].complete();
  assert.equal(h.storageCallbacks.length, 1, 'new session still processes shared data');
});

for (const change of ['user', 'token', 'server']) test('sharing responses and storage callbacks are isolated after changing ' + change, () => {
  const h = setup(); h.login(); h.app.receiver_list(); const old = h.requests[0];
  old.success({data: {code: 200, data: [{id: 'old'}]}});
  const lateStorage = h.storageCallbacks[0];
  if (change === 'user') h.storage.set('userid', 'two');
  if (change === 'token') h.storage.set('token', 'new');
  if (change === 'server') h.app.$url_APP_IP = 'other';
  h.app.receiver_list(); old.complete();
  assert.ok(h.app._receiverRequest); assert.equal(h.requests.length, 2);
  // No switchList is present: reaching the old callback body would throw on .length.
  assert.doesNotThrow(() => lateStorage({keys: ['switchList']}));
});

test('native request startup failure releases the sharing poll lock', () => {
  const h = setup(); h.login(); const request = h.context.uni.request;
  h.context.uni.request = () => {throw Error('bridge not ready');};
  assert.doesNotThrow(() => h.app.receiver_list()); assert.equal(h.app._receiverRequest, null);
  h.context.uni.request = request; h.app.receiver_list(); assert.equal(h.requests.length, 1);
});

test('native cancellation failure cannot prevent logout or retain the poll lock', () => {
  const h = setup(); h.login(); h.app.receiver_list();
  h.requests[0].task.abort = () => {throw Error('native task already closed');};
  assert.doesNotThrow(() => h.app.cancelReceiverRequest());
  assert.equal(h.app._receiverRequest, null);
  h.app.receiver_list(); assert.equal(h.requests.length, 2);
});

test('repeated foreground entries keep one permission wait and old callbacks cannot cancel it', () => {
  const h = setup(); h.app.startNotificationPermissionWatch(); const old = [...h.timers.values()][0].fn;
  for (let i = 0; i < 20; i++) h.app.startNotificationPermissionWatch();
  assert.equal(h.timers.size, 1); h.login(); old(); assert.equal(h.timers.size, 1);
  h.run(2000); assert.equal(h.timers.size, 0); assert.deepEqual(h.calls, ['permission']);
  h.app.startNotificationPermissionWatch(); h.app.stopNotificationPermissionWatch(); assert.equal(h.timers.size, 0);
});

function summary() {
  const h = setup(); h.login();
  const source = read('pages/tabBar/main/Health_Summary_Panel.vue').split('<script>')[1].split('</script>')[0]
    .replace(/import[\s\S]*?from\s+'[^']+';?/g, '').replace('export default', 'module.exports =');
  vm.runInContext(source, h.context);
  const component = h.context.module.exports;
  const panel = Object.assign({embedded: true, tabActive: true, $url_APP_IP: 'api', $url_list_recipe: '/overview',
    $post: (url, data) => new Promise(resolve => h.requests.push({url, data, resolve})),
    $t: key => key, $nextTick: fn => fn(),
    sparkChartBp: {series: [{data: [120]}, {data: [80]}]}, sparkChartHr: {series: [{data: [70]}]}
  }, component.methods);
  const visible = value => { panel.tabActive = value; component.watch.tabActive.call(panel, value); };
  return {...h, panel, component, visible};
}

test('hidden summary does no card syncing, layout retries or data querying', () => {
  const h = summary(); h.visible(false);
  h.panel.applyHomeSync = () => h.calls.push('sync');
  for (let i = 0; i < 20; i++) {
    h.panel.scheduleHomeSync(); h.panel.refreshData(); h.panel.nudgeSparkCharts();
    h.panel.loadHomeMetrics(); h.panel.loadTrendStability(); h.panel.loadWeekTrendChart(); h.panel.mountSparkWhenReady(0);
  }
  assert.equal(h.timers.size, 0); assert.equal(h.requests.length, 0); assert.equal(h.calls.length, 0);
});

test('summary refresh triggers coalesce after navigation and resume with current values', () => {
  const h = summary(); let latest = 120;
  h.panel.syncUnitSettings = () => {};
  h.panel.applyLocalHomeCache = () => h.calls.push(latest);
  for (const name of ['loadHomeMetrics', 'loadTrendStability', 'loadWeekTrendChart', 'nudgeSparkCharts'])
    h.panel[name] = () => h.calls.push(name);
  for (let i = 0; i < 20; i++) h.panel.refreshData();
  assert.equal(h.calls.length, 0); assert.equal(h.timers.size, 1);
  h.visible(false); h.run(120); assert.equal(h.calls.length, 0);
  latest = 135; h.visible(true); h.panel.refreshData(); h.run(120);
  assert.equal(h.calls[0], 135); assert.equal(h.calls.length, 5); assert.equal(h.timers.size, 0);
});

test('hiding the summary cancels pending syncing, chart retries and account waits', () => {
  const h = summary(); h.panel.scheduleHomeSync(); h.panel.nudgeSparkCharts();
  h.panel._useridRetry = h.context.setTimeout(() => assert.fail('hidden retry'), 400);
  assert.ok(h.timers.size >= 4); const queued = [...h.timers.values()].map(t => t.fn);
  h.visible(false); assert.equal(h.timers.size, 0);
  // The cancellable UI callbacks also test visibility in case already queued by the bridge.
  queued.slice(0, 3).forEach(fn => fn()); assert.equal(h.timers.size, 0);
});

for (const change of ['hidden', 'revisited', 'logout', 'token', 'server']) test('summary metrics discard a stale response after ' + change, async () => {
  const h = summary(); h.panel.loadHomeMetrics(); const old = h.requests[0]; let applied = 0;
  h.panel.getLatestBloodPressurePair = () => { applied++; return {}; };
  if (change === 'hidden' || change === 'revisited') h.visible(false);
  if (change === 'revisited') {h.visible(true); h.run(0);}
  if (change === 'logout') {h.panel.onAppLogout(); h.storage.clear(); h.login();}
  if (change === 'token') h.storage.set('token', 'new');
  if (change === 'server') h.panel.$url_APP_IP = 'other';
  old.resolve({code: 200, data: []}); await flush(); assert.equal(applied, 0);
});

test('destroyed summary cannot restart work from a pending visible callback', () => {
  const h = summary(); h.panel.refreshData(); h.component.beforeDestroy.call(h.panel);
  assert.equal(h.timers.size, 0); h.panel.refreshData(); assert.equal(h.timers.size, 0);
});

function heartbeat() {
  const h = setup(); h.login();
  const source = methods('pages/tabBar/main/Main.vue', ['stopBpw1HeartbeatInterval', 'startBpw1ReconnectHeartbeat']);
  const create = () => Object.assign(vm.runInContext(source, h.context), { acktypes: 0,
    hasBpw1NeedGattRecover: () => false, shouldDeferBpw1ForceRecover: () => false,
    ensureBpw1BleWhenClassicConnected: () => false, onBluetoothDeviceFound: () => h.calls.push('reconnect') });
  return {...h, create};
}

test('leaving the home tab keeps device reconnects, but logout stops the old heartbeat', () => {
  const h = heartbeat(), home = h.create(); home.QX_HIDE = false;
  home.startBpw1ReconnectHeartbeat('30000'); h.run(2500); assert.deepEqual(h.calls, ['reconnect']);
  h.storage.clear(); h.run(2500); assert.equal(h.timers.size, 0); assert.equal(h.calls.length, 1);
  home.startBpw1ReconnectHeartbeat('30000'); assert.equal(h.timers.size, 0);
});

test('late callbacks from a disposed home cannot stop or replace the new login heartbeat', () => {
  const h = heartbeat(), old = h.create(); old.startBpw1ReconnectHeartbeat('30000');
  const oldTick = [...h.timers.values()][0].fn;
  old._homeDisposed = true; old.stopBpw1HeartbeatInterval();
  const current = h.create(); current.startBpw1ReconnectHeartbeat('30000');
  const timer = h.context.Vue.prototype.$globalTimers.heartbeatInterval;
  oldTick(); old.stopBpw1HeartbeatInterval(); old.startBpw1ReconnectHeartbeat('30000');
  assert.equal(h.context.Vue.prototype.$globalTimers.heartbeatInterval, timer);
  assert.equal(h.timers.size, 1); h.run(2500); assert.deepEqual(h.calls, ['reconnect']);
  current.acktypes = 1; h.run(2500); assert.equal(h.timers.size, 0);
});

test('an account change invalidates reconnects even before the old page unloads', () => {
  const h = heartbeat(), home = h.create(); home.startBpw1ReconnectHeartbeat('30000');
  h.login('two', 'new-token'); h.run(2500);
  assert.equal(h.timers.size, 0); assert.equal(h.calls.length, 0);
});

test('real home unload releases its heartbeat', () => {
  const h = heartbeat(), home = h.create(), source = read('pages/tabBar/main/Main.vue');
  const start = source.indexOf('\t\tonUnload()'), end = source.indexOf('\n\t\t},', start);
  const hook = source.slice(start, end + 4);
  for (const [, name] of hook.matchAll(/this\.(\w+)\(/g)) if (!home[name]) home[name] = () => {};
  Object.assign(h.context, {clearBPReminderMeasurementHost() {}, DEVICE_BINDING_STATE_CHANGED: 'binding'});
  home.startBpw1ReconnectHeartbeat('30000');
  vm.runInContext('({' + hook + '})', h.context).onUnload.call(home);
  assert.equal(h.timers.size, 0); assert.equal(home._homeDisposed, true);
});
