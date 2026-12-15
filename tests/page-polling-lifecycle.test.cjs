const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const share = read('pages/tabBar/share/Share.vue');
const main = read('pages/tabBar/main/Main.vue');

function methods(source, names, indent = 3) {
  const tabs = '\t'.repeat(indent);
  return names.map(name => {
    const start = source.indexOf(tabs + name + '(');
    assert.ok(start >= 0, name);
    const end = source.indexOf('\n' + tabs + '}', start);
    return source.slice(start, end + tabs.length + 2);
  }).join(',\n');
}

function setup() {
  const delayed = new Map(), timers = new Map(), requests = [];
  let timerId = 0;
  const storage = new Map([['token', 'token-1'], ['userid', 'user-1']]);
  const context = vm.createContext({
    setInterval(fn, ms) { timers.set(++timerId, { fn, ms }); return timerId; },
    clearInterval(id) { timers.delete(id); },
    setTimeout(fn, ms) { delayed.set(++timerId,{fn,ms}); return timerId; },
    clearTimeout(id) { delayed.delete(id); },
    uni: {
      getStorageSync: key => storage.get(key),
      setStorageSync: (key, value) => storage.set(key, value),
      request(options) {
        const request = { ...options, aborted: false };
        requests.push(request);
        return { abort() { request.aborted = true; options.complete(); } };
      }
    }
  });
  vm.runInContext(read('pages/api/unitls/tabRefresh.js').replace(/\bexport /g, ''), context);
  const page = vm.runInContext('({' + methods(share, [
    'startTimer', 'clearTimer', 'cancelShareRequest', 'refreshShareList',
    'shareList', 'receiverList', 'clicked1', 'clicked2'
  ]) + ',' + methods(share, ['onShow', 'onHide', 'onUnload'], 2) + '})', context);
  Object.assign(page, { lettimer: null, show1: true, show2: false, shareShow: false,
    swiperlist: [], $url_APP_IP: 'https://test.invalid', $url_share_list: '/share',
    $url_receiver_list: '/receiver' });
  const finish = (request, data = []) => {
    request.success({ statusCode: 200, data: { code: 200, data } });
    request.complete();
  };
  const tick = () => [...timers.values()].forEach(timer => timer.fn());
  const enter = () => { page.onShow(); for(const [key,t] of [...delayed]) { delayed.delete(key); t.fn(); } };
  return { page, timers, requests, storage, context, finish, tick, enter, delayed };
}

test('slow sharing requests stay bounded across repeated polling ticks', () => {
  const h = setup();
  h.enter();
  assert.equal(h.requests.length, 1, 'fetch after the tab entry frame');
  for (let i = 0; i < 100; i++) h.tick();
  assert.equal(h.requests.length, 1, 'no request pile-up while the network is slow');
  assert.equal(h.requests[0].timeout, 15000);
  assert.equal(h.timers.size, 1);
  assert.ok([...h.timers.values()][0].ms >= 5000);
  h.finish(h.requests[0], [{ id: 1 }]);
  assert.equal(h.page.swiperlist[0].id, 1);
  h.tick();
  assert.equal(h.requests.length, 2);
});

test('sharing timeout or network failure permits a later retry', () => {
  const h = setup();
  h.enter();
  h.requests[0].complete({ errMsg: 'request:fail timeout' });
  h.tick();
  assert.equal(h.requests.length, 2);
  h.finish(h.requests[1], [{ id: 2 }]);
  assert.equal(h.page.swiperlist[0].id, 2);
});

for (const hook of ['onHide', 'onUnload']) {
  test(`${hook} cancels sharing polling and ignores responses arriving after exit`, () => {
    const h = setup();
    h.enter();
    h.page[hook]();
    assert.equal(h.timers.size, 0);
    assert.equal(h.requests[0].aborted, true);
    h.finish(h.requests[0], [{ id: 'stale' }]);
    assert.equal(h.page.swiperlist.length, 0);
    h.enter();
    h.requests[0].complete();
    h.tick();
    assert.equal(h.requests.length, 2, 'old completion cannot clear the new request lock');
  });
}

test('changing sharing direction cancels the old request and loads the new tab immediately', () => {
  const h = setup();
  h.enter();
  h.page.clicked2();
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[0].aborted, true);
  assert.equal(h.requests[1].url, 'https://test.invalid/receiver');
  assert.equal(h.requests[1].data.receiverId, 'user-1');
  h.finish(h.requests[1], [{ id: 'received' }]);
  h.finish(h.requests[0], [{ id: 'outgoing' }]);
  assert.equal(h.page.swiperlist[0].id, 'received');
  h.page.clicked1();
  assert.equal(h.requests[2].url, 'https://test.invalid/share');
  h.finish(h.requests[2]);
  assert.equal(h.page.swiperlist.length, 0);
  assert.equal(h.page.shareShow, true);
});

test('repeated sharing page entry leaves one timer and uses current login credentials', () => {
  const h = setup();
  h.enter();
  h.storage.set('token', 'token-2');
  h.storage.set('userid', 'user-2');
  h.finish(h.requests[0], [{ id: 'old-account' }]);
  assert.equal(h.page.swiperlist.length, 0);
  h.enter();
  h.enter();
  assert.equal(h.timers.size, 1);
  assert.equal(h.requests[1].aborted, true);
  assert.equal(h.requests[2].header.Authorization, 'Bearer token-2');
  assert.equal(h.requests[2].data.shareId, 'user-2');
});

function setupHome() {
  const h = setup();
  const calls = [];
  const page = vm.runInContext('({' + methods(main, ['processUserInfo', 'stopHomeOverviewPoll']) + '})', h.context);
  Object.assign(page, { QX_HIDE: true, currentIndex: 0,
    getInfo() {}, queryDevices() {}, questionnairelist() {},
    pending(id) { calls.push(id); }, list_recipe() { calls.push('overview'); }
  });
  return { ...h, page, calls };
}

test('repeated profile responses leave only one home overview timer', () => {
  const h = setupHome();
  for (let i = 0; i < 100; i++) h.page.processUserInfo({ userId: 'user-1' });
  assert.equal(h.timers.size, 1);
  h.calls.length = 0;
  h.tick();
  assert.deepEqual(h.calls, ['user-1', 'overview']);
  h.page.stopHomeOverviewPoll();
  assert.equal(h.timers.size, 0);
});

test('late profile responses after leaving home cannot restart its timer', () => {
  const h = setupHome();
  h.page.processUserInfo({ userId: 'user-1' });
  h.page.QX_HIDE = false;
  h.tick();
  assert.equal(h.timers.size, 0);
  h.page.processUserInfo({ userId: 'user-1' });
  assert.equal(h.timers.size, 0);
  h.page.QX_HIDE = true;
  h.page.processUserInfo({ userId: 'user-1' });
  assert.equal(h.timers.size, 1);
});

test('home hide and unload both stop the owned overview timer', () => {
  for (const hook of ['onHide', 'onUnload']) {
    assert.match(methods(main, [hook], 2), /this\.stopHomeOverviewPoll\(\)/);
  }
});
