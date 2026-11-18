const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const main = read('pages/tabBar/main/Main.vue');
const body = read('pages/tabBar/main/BodyFatSwiperItem.vue');
const flush = () => new Promise(resolve => setImmediate(resolve));

function extract(source, names) {
  return names.map(name => {
    const start = source.search(new RegExp('^\\t\\t\\t(?:async )?' + name + '\\(', 'm'));
    assert.ok(start >= 0, name);
    const end = source.indexOf('\n\t\t\t}', start);
    assert.ok(end > start, name);
    return source.slice(start, end + '\n\t\t\t}'.length);
  }).join(',\n');
}

function setup(index = 1) {
  let now = 0, timerId = 0;
  const timers = new Map(), requests = [];
  const storage = new Map([['token', 'token-1'], ['userid', 'user-1'], ['weightkg', 60]]);
  const converter = { kgToLb: weight => Math.round(Number(weight) * 2.20462 * 10) / 10 };
  const context = vm.createContext({
    console: { log() {}, warn() {}, error() {} }, WeightConverter: converter, Language: 'en',
    clearDailyGoalData() {},
    setTimeout: (fn, ms) => { timers.set(++timerId, { fn, at: now + ms }); return timerId; },
    clearTimeout: id => timers.delete(id),
    uni: { getStorageSync: key => storage.get(key) || '', setStorageSync: (key, value) => storage.set(key, value) }
  });
  const request = (url, data, headers) => new Promise((resolve, reject) => requests.push({ url, data, headers, resolve, reject }));
  const page = vm.runInContext('({' + extract(main, [
    'onHomePullScroll', 'onHomePullTouchStart', 'onHomePullTouchMove', 'onHomePullTouchEnd',
    'onHomePullRefresh', 'stopHomePullRefresh', 'refreshHomeWeightData', 'swtichSwiper',
    'ppgresultslist', 'ppgresultslist2', 'ppgresultslist3', 'updateEmptyPpgMarkLines', 'cardlist2',
    'processWeightData', 'findValue', 'getRegisterVal'
  ]) + '})', context);
  Object.assign(page, {
    currentIndex: index, types_index: 0, emotionRefreshing: false, weightRefreshing: false,
    homePullScrollTop: { 1: 0, 2: 0 }, homePullAllowed: { 1: true, 2: true }, disabletouch: false,
    $url_APP_IP: 'https://test.invalid', $url_getInfo: '/user', $url_list_recipe: '/overview',
    $get_result_list_by_patient_id: '/emotion', $get: request, $post: request, $t: key => key,
    $nextTick: callback => Promise.resolve().then(callback),
    getTimeAllJSON: () => ({ YMD: '2026-11-02' }), getUpdateTime: () => '11/02',
    robustParseData: JSON.parse, lastWeightbishi: '', newweightKG: 'KG', chuhsikg: 'kg', list2: [],
    Latest_weight: 60, Initial_weight: 60, Target_weight: 55,
    sleep_alertdisabled: true, queryDevicesDone: true, chartDataPPG: { categories: [], series: [] },
    getEmptyPpgChartData: () => ({ categories: [], series: [] }),
    optsPPG: { extra: { markLine: { data: [{}, {}, {}, {}] } } },
    optsPPG2: { extra: { markLine: { data: [{}, {}, {}, {}] } } }
  });
  const child = vm.runInContext('({' + extract(body, ['queryBodyFatData', 'fetchTodayTrend', 'getTodayRange']) + '})', context);
  Object.assign(child, {
    $post: request, $url_APP_IP: page.$url_APP_IP, $url_query_log_v2: '/trend',
    trendRawData: ['old trend'], trendLoaded: true,
    buildTrendChart: rows => { child.renderedTrend = rows; }
  });
  page.$refs = { bodyFatSwiperItem: child };
  async function advance(ms) {
    const end = now + ms;
    for (;;) {
      const next = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      now = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
      await flush();
    }
    now = end;
    await flush();
  }
  const flag = () => index === 1 ? page.emotionRefreshing : page.weightRefreshing;
  return { page, child, requests, storage, timers, advance, flag };
}

test('emotion pull refresh waits for all three existing requests and updates the latest summary', async () => {
  const h = setup();
  const pending = h.page.onHomePullRefresh(1);
  await flush();
  assert.equal(h.flag(), true);
  assert.equal(h.requests.length, 3);
  assert.ok(h.requests.every(r => r.url.endsWith('/emotion') && r.data.patientId === 'user-1'));
  h.requests[0].resolve({ code: 200, data: [] });
  h.requests[1].resolve({ code: 200, data: [] });
  await flush();
  assert.equal(h.flag(), true);
  h.requests[2].resolve({ code: 200, data: [{ moodIndex: 8, moodDescription: '积极愉悦', stressIndex: 2 }] });
  await pending;
  assert.equal(h.page.ppgnewpoint, '8/10');
  assert.equal(h.page.stress_Index, 2);
  assert.equal(h.flag(), false);
  assert.equal(h.timers.size, 0);
  assert.equal(h.page.sleep_alertdisabled, true);
  assert.equal(h.page.queryDevicesDone, true);
});

test('weight refresh loads profile, card layout, overview and trend without initializing devices', async () => {
  const h = setup(2);
  const pending = h.page.onHomePullRefresh(2);
  await flush();
  assert.equal(h.requests.length, 3);
  h.requests.find(r => r.url.endsWith('/user')).resolve({ code: 200, data: { weight: 65 } });
  h.requests.find(r => r.url.endsWith('/list')).resolve({ code: 200, total: 0 });
  h.requests.find(r => r.url.endsWith('/trend')).resolve({ code: 200, data: ['new trend'] });
  await flush();
  assert.equal(h.flag(), true);
  const values = { weight: 72, goal_weight: 68, chest_circumference: 90, waistline: 80,
    hipline: 95, biceps_circumference: 30, thigh_circumference: 50, calf_circumference: 35 };
  h.requests.find(r => r.url.endsWith('/overview')).resolve({ code: 200,
    data: Object.entries(values).map(([register, registerVal]) => ({ register, registerVal })) });
  await pending;
  assert.equal(h.flag(), false);
  assert.equal(h.page.Latest_weight, 72);
  assert.equal(h.page.Initial_weight, 65);
  assert.equal(h.page.Target_weight, 68);
  assert.equal(h.page.waistline, 80);
  assert.equal(h.storage.get('weightkg'), 72);
  assert.deepEqual(h.child.trendRawData, ['new trend']);
  assert.equal(h.page.sleep_alertdisabled, true);
  assert.equal(h.page.queryDevicesDone, true);
});

for (const index of [1, 2]) {
  test(`tab ${index}: network failure stops animation immediately and ignores remaining late responses`, async () => {
    const h = setup(index);
    const pending = h.page.onHomePullRefresh(index);
    await flush();
    h.requests[0].reject(new Error('offline'));
    await pending;
    assert.equal(h.flag(), false);
    assert.equal(h.timers.size, 0);
    for (const r of h.requests.slice(1)) r.resolve({ code: 200, total: 1, rows: [{ data: '[]' }], data: [{ moodIndex: 1 }] });
    await flush();
    assert.equal(h.page.ppgnewpoint, undefined);
    assert.deepEqual(h.child.trendRawData, ['old trend']);
  });

  test(`tab ${index}: a hanging request stops after 10 seconds and old completion cannot stop the next refresh`, async () => {
    const h = setup(index);
    const first = h.page.onHomePullRefresh(index);
    await flush();
    const oldRequests = h.requests.slice();
    await h.advance(9999);
    assert.equal(h.flag(), true);
    await h.advance(1);
    await first;
    assert.equal(h.flag(), false);
    const second = h.page.onHomePullRefresh(index);
    await flush();
    for (const r of oldRequests) r.resolve({ code: 200, total: 0, data: [] });
    await flush();
    assert.equal(h.flag(), true);
    await h.advance(10000);
    await second;
    assert.equal(h.flag(), false);
  });

  test(`tab ${index}: duplicate gestures share one task, leaving cancels the indicator`, async () => {
    const h = setup(index);
    const first = h.page.onHomePullRefresh(index);
    assert.equal(h.page.onHomePullRefresh(index), first);
    await flush();
    assert.equal(h.requests.length, 3);
    h.page.stopHomePullRefresh();
    await first;
    assert.equal(h.flag(), false);
    assert.equal(h.timers.size, 0);
    for (const r of h.requests) r.resolve({ code: 200, total: 0, data: [] });
    await flush();
    assert.deepEqual(h.child.trendRawData, ['old trend']);
  });
}

test('other tabs and missing accounts issue no refresh requests', async () => {
  const h = setup(0);
  for (const index of [0, 1, 2, 3, 4]) await h.page.onHomePullRefresh(index);
  assert.equal(h.requests.length, 0);
  h.page.currentIndex = 1;
  h.storage.delete('userid');
  await h.page.onHomePullRefresh(1);
  assert.equal(h.requests.length, 0);
  assert.equal(h.page.emotionRefreshing, false);
});

test('account switching rejects old profile, trend and card responses', async () => {
  const h = setup(2);
  const pending = h.page.onHomePullRefresh(2);
  await flush();
  h.storage.set('userid', 'user-2');
  for (const r of h.requests) r.resolve({ code: 200, total: 0, data: { weight: 100 } });
  await pending;
  assert.equal(h.page.Initial_weight, 60);
  assert.deepEqual(h.child.trendRawData, ['old trend']);
  assert.equal(h.requests.length, 3);
});

test('trend failure during pull refresh preserves the displayed chart', async () => {
  const h = setup(2);
  const pending = h.page.onHomePullRefresh(2);
  await flush();
  h.requests.find(r => r.url.endsWith('/trend')).reject(new Error('offline'));
  await pending;
  assert.equal(h.flag(), false);
  assert.deepEqual(h.child.trendRawData, ['old trend']);
  assert.equal(h.child.renderedTrend, undefined);
});

test('emotion business errors stop refreshing without replacing the current chart with empty data', async () => {
  for (const failedIndex of [0, 1, 2]) {
    const h = setup();
    const chart = h.page.chartDataPPG;
    const pending = h.page.onHomePullRefresh(1);
    await flush();
    h.requests[failedIndex].resolve({ code: 500, msg: 'unavailable' });
    await pending;
    assert.equal(h.flag(), false);
    assert.equal(h.page.chartDataPPG, chart);
  }
});

for (const index of [1, 2]) {
  test(`tab ${index}: a late native refresh event after switching tabs is acknowledged and reset`, async () => {
    const h = setup(0);
    const ticks = [];
    h.page.$nextTick = callback => ticks.push(callback);
    const pending = h.page.onHomePullRefresh(index);
    const stateKey = index === 1 ? 'emotionRefreshing' : 'weightRefreshing';
    await flush();
    assert.equal(h.requests.length, 0);
    // The view must receive true before false, even when there is no request.
    assert.equal(h.page[stateKey], true);
    assert.equal(ticks.length, 1);
    ticks.shift()();
    assert.equal(h.page[stateKey], false);
    // Ignore a duplicate native event while the reset is still being rendered.
    assert.equal(h.page.onHomePullRefresh(index), pending);
    ticks.shift()();
    await pending;
    assert.equal(h.timers.size, 0);
    assert.equal(h.page._homePullRefreshTasks[index], undefined);
  });

  test(`tab ${index}: an immediate cancellation still renders the native reset`, async () => {
    const h = setup(index), ticks = [];
    h.page.$nextTick = callback => ticks.push(callback);
    const pending = h.page.onHomePullRefresh(index);
    h.page.stopHomePullRefresh(index);
    await flush();
    assert.equal(h.requests.length, 0);
    assert.equal(h.flag(), true);
    ticks.shift()();
    assert.equal(h.flag(), false);
    ticks.shift()();
    await pending;
    assert.equal(h.timers.size, 0);
  });

  test(`tab ${index}: tapping another tab cancels refresh before the swiper change callback`, async () => {
    const h = setup(index);
    const pending = h.page.onHomePullRefresh(index);
    await flush();
    h.page.swtichSwiper(3);
    await pending;
    assert.equal(h.flag(), false);
    assert.equal(h.timers.size, 0);
    assert.equal(h.page.currentIndex, 3);
    for (const r of h.requests) r.resolve({ code: 200, total: 0, data: [] });
    await flush();
    assert.deepEqual(h.child.trendRawData, ['old trend']);
  });
}

const touch = (x, y) => ({ touches: [{ pageX: x, pageY: y }] });
const scroll = top => ({ detail: { scrollTop: top } });

for (const index of [1, 2]) {
  test(`tab ${index}: scrolling back to the top cannot turn the same gesture into refresh`, async () => {
    const h = setup(index);
    h.page.onHomePullScroll(index, scroll(150));
    h.page.onHomePullTouchStart(index, touch(100, 200));
    h.page.onHomePullScroll(index, scroll(0));
    h.page.onHomePullTouchMove(index, touch(100, 420));
    h.page.onHomePullTouchEnd(index);
    await h.page.onHomePullRefresh(index); // Even a delayed native event cannot send requests.
    assert.equal(h.requests.length, 0);
    assert.equal(h.flag(), false);
    h.page.onHomePullTouchStart(index, touch(100, 200));
    h.page.onHomePullTouchMove(index, touch(100, 320));
    const pending = h.page.onHomePullRefresh(index);
    await flush();
    assert.equal(h.requests.length, 3);
    h.page.stopHomePullRefresh(index);
    await pending;
  });

  test(`tab ${index}: upward or horizontal swipes stay scrolling when the finger reverses`, async () => {
    for (const [x, y] of [[100, 160], [180, 220]]) {
      const h = setup(index);
      h.page.onHomePullTouchStart(index, touch(100, 200));
      h.page.onHomePullTouchMove(index, touch(x, y));
      h.page.onHomePullTouchMove(index, touch(100, 400));
      h.page.onHomePullTouchEnd(index);
      await h.page.onHomePullRefresh(index);
      assert.equal(h.requests.length, 0);
      assert.equal(h.flag(), false);
    }
  });

  test(`tab ${index}: native scroll events block refresh even if touchmove did not bubble`, async () => {
    const h = setup(index);
    h.page.onHomePullTouchStart(index, touch(100, 200));
    h.page.onHomePullScroll(index, scroll(20));
    h.page.onHomePullScroll(index, scroll(0));
    h.page.onHomePullTouchMove(index, touch(100, 400));
    await h.page.onHomePullRefresh(index);
    assert.equal(h.requests.length, 0);
    assert.equal(h.flag(), false);
  });

  test(`tab ${index}: multi-touch cancels eligibility and a new single-finger pull still works`, async () => {
    const h = setup(index);
    h.page.onHomePullTouchStart(index, touch(100, 200));
    h.page.onHomePullTouchMove(index, { touches: [{ pageX: 100, pageY: 210 }, { pageX: 140, pageY: 210 }] });
    h.page.onHomePullTouchEnd(index);
    await h.page.onHomePullRefresh(index);
    assert.equal(h.requests.length, 0);
    h.page.onHomePullTouchStart(index, touch(100, 200));
    h.page.onHomePullTouchMove(index, touch(102, 198)); // Minor jitter must not block a deliberate pull.
    h.page.onHomePullTouchMove(index, touch(100, 320));
    const pending = h.page.onHomePullRefresh(index);
    await flush();
    assert.equal(h.requests.length, 3);
    h.page.stopHomePullRefresh(index);
    await pending;
  });

  test(`tab ${index}: scrolling during a refresh does not interrupt its data requests`, async () => {
    const h = setup(index);
    const pending = h.page.onHomePullRefresh(index);
    await flush();
    h.page.onHomePullScroll(index, scroll(200));
    assert.equal(h.flag(), true);
    assert.equal(h.page.onHomePullRefresh(index), pending);
    h.page.stopHomePullRefresh(index);
    await pending;
  });
}

test('weight card dragging cannot trigger pull refresh', async () => {
  const h = setup(2);
  h.page.disabletouch = true;
  h.page.onHomePullTouchStart(2, touch(100, 200));
  h.page.onHomePullTouchMove(2, touch(100, 400));
  await h.page.onHomePullRefresh(2);
  assert.equal(h.requests.length, 0);
});

const ppgSessions = {
  'BPW6 immediate measurement': { bpw6EmotionPpgActive: true, bpw6PpgMeasuring: true,
    bpw6EmotionPpgPhase: 'measuring', bpw6EmotionPpgTimer: 901, bpw6PpgLoadingActive: true },
  'BPW1 immediate measurement': { immediateEmotionMeasure: true, sleep_alertid: 1,
    bpw1ImmediateCmdStarted: true, watchtimer2: 902 },
  'scheduled PPG': { bpw6PpgMeasuring: true, bpw6PpgStartInProgress: true },
  'PPG after blood pressure': { afterBpAiTrainPpgRunning: true, afterBpAiTrainProgressActive: true,
    bpw6PendingPpgAfterBp: true },
  'PPG transfer and cloud calculation': { ppgUploadInProgress: true, bpw6PpgFinishing: true,
    bpw6EmotionPpgPhase: 'transferring', bpw1CloudWaitActive: true, afterBpAiTrainAwaitResult: true }
};

for (const [name, session] of Object.entries(ppgSessions)) {
  test(`${name}: refresh success, failure and timeout never restore measurement buttons or clear the session`, async () => {
    for (const outcome of ['success', 'failure', 'timeout']) {
      const h = setup();
      const expected = { ...session, sleep_alertdisabled: true };
      Object.assign(h.page, expected);
      h.storage.set('sleep_alertdisabled', true);
      h.storage.set('sendwatch', 1);
      h.storage.set('qx_ble_scheduled_measure', 1);
      h.storage.set('bpw6_after_bp_ppg', 1);
      const stored = [...h.storage];
      const forbiddenCalls = [];
      for (const method of ['restoreEmotionPageButtons', 'setEmotionMeasureBusy', 'queryDevices',
        'hideBpw6PpgLoading', 'clearBpw6EmotionPpgSession', 'applyEmotionButtonIdleByBind']) {
        h.page[method] = () => forbiddenCalls.push(method);
      }
      const pending = h.page.onHomePullRefresh(1);
      await flush();
      if (outcome === 'success') {
        h.requests[0].resolve({ code: 200, data: [] });
        h.requests[1].resolve({ code: 200, data: [] });
        h.requests[2].resolve({ code: 200, data: [{ moodIndex: 8, moodDescription: '积极愉悦' }] });
      } else if (outcome === 'failure') {
        h.requests[0].reject(new Error('offline'));
      } else {
        await h.advance(10000);
      }
      await pending;
      assert.equal(h.flag(), false);
      for (const [key, value] of Object.entries(expected)) assert.equal(h.page[key], value, key);
      assert.deepEqual([...h.storage], stored);
      assert.deepEqual(forbiddenCalls, []);
    }
  });
}
