const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const source = read('pages/tabBar/main/Main.vue');
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
const fields = ['moodIndex', 'depressionRiskScore', 'stressIndex', 'fatigueIndex', 'recoveryIndex'];
const record = (offset = 0) => ({ analysisTime: '2026-11-18 10:00:00',
  ...Object.fromEntries(fields.map((key, i) => [key, i + 1 + offset])) });

function setup(rawPage = false, initialStorage = {}) {
  const storage = new Map([['token', 'token-1'], ['userid', 'user-1'], ...Object.entries(initialStorage)]);
  const requests = [], toasts = [], pages = [];
  const context = vm.createContext({ console: { log() {}, warn() {}, error() {} }, Date, Language: 'zh-Hans',
    getCurrentPages: () => pages,
    uni: { getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, plain(value)),
      setNavigationBarTitle() {}, showToast: value => toasts.push(value) } });
  const methods = ['types_change', 'getEmptyPpgChartData', 'updateEmptyPpgMarkLines', 'ppgresultslist', 'ppgresultslist2', 'ppgresultslist3', 'calculateDailyStats'].map(name => {
    const start = source.search(new RegExp('^\\t\\t\\t' + name + '\\(', 'm'));
    assert.ok(start >= 0, name);
    const end = source.indexOf('\n\t\t\t}', start);
    return source.slice(start, end + '\n\t\t\t}'.length);
  }).join(',\n');
  const main = vm.runInContext('({' + methods + '})', context);
  const readMetricSelection = () => vm.runInContext(source.match(/^\t{4}types_index:\s*(.+),\r?$/m)[1], context);
  Object.assign(main, { types_index: readMetricSelection(), types_array: ['Mood', 'Risk', 'Stress', 'Fatigue', 'Recovery'],
    $url_APP_IP: 'https://test.invalid', $get_result_list_by_patient_id: '/emotion', $t: key => key,
    $get: (url, data, headers) => new Promise((resolve, reject) => requests.push({ url, data, headers, resolve, reject })),
    getTimeAllJSON: () => ({ YMD: '2026-11-18' }), getUpdateTime: () => '11/18',
    optsPPG: { extra: { markLine: { data: [{}, {}, {}, {}] } } },
    optsPPG2: { extra: { markLine: { data: [{}, {}, {}, {}] } } },
    Indicatorlist: [{ zh: '心情状态', val: '>=8', desc: '积极愉悦2', red: false }] });
  main.chartDataPPG = main.getEmptyPpgChartData();main.chartDataPPG2 = main.getEmptyPpgChartData();
  const snapshot = Object.fromEntries(['types_index', 'types_array', 'chartDataPPG', 'optsPPG', 'chartDataPPG2', 'optsPPG2', 'Indicatorlist'].map(key => [key, plain(main[key])]));
  storage.set('emotion_trend_detail', snapshot);
  if (rawPage) { main.$page = { fullPath: '/pages/tabBar/main/Main?from=detail' };pages.push(main); }
  else pages.push({ route: 'pages/tabBar/main/Main', $vm: main });
  pages.push({ route: 'pages/tabBar/main/emotion_trend_detail' });
  const component = vm.runInContext(read('pages/tabBar/main/emotion_trend_detail.vue').split('<script>')[1].split('</script>')[0].replace('export default', 'component ='), context);
  const detail = { ...component.data(), $t: key => key };
  for (const [key, value] of Object.entries(component.methods)) detail[key] = value.bind(detail);
  component.onLoad.call(detail);
  function resolveBatch(batch, offset = 0) {
    batch[0].resolve({ code: 200, data: [record(offset + 2), record(offset)] });
    batch[1].resolve({ code: 200, data: [record(offset + 2), record(offset)] });
    batch[2].resolve({ code: 200, data: [record(offset)] });
  }
  return { main, detail, component, storage, requests, toasts, pages, resolveBatch, context, readMetricSelection };
}

for (let index = 0; index < 5; index++) test('selecting metric '+index+' reloads both charts, threshold lines and the detail cache', async () => {
  const h = setup(index === 4);
  const pending = h.detail.onTypeChange({ detail: { value: String(index) } });
  assert.equal(h.requests.length, 3);assert.equal(h.detail.types_index, index);
  assert.ok(h.requests.every(row => row.url === 'https://test.invalid/emotion' && row.data.patientId === 'user-1' && row.headers.Authorization === 'Bearer token-1'));
  assert.equal(h.requests[0].data.startTime, '2026-11-18 00:00:00');
  assert.equal(h.requests[1].data.startTime, '2026-11-05 00:00:00');
  await flush();assert.deepEqual(plain(h.detail.chartDataPPG.categories), [''], 'pending queries must not keep the previous metric curve');
  h.resolveBatch(h.requests);await pending;
  assert.deepEqual(plain(h.detail.chartDataPPG.series[index].data), [index + 1, index + 3]);
  assert.deepEqual(plain(h.detail.chartDataPPG2.series[index].data), [(index + 2).toFixed(1)]);
  assert.equal(h.detail.optsPPG.extra.markLine.data[0].value, index < 2 ? 8 : 5);
  assert.deepEqual(plain(h.detail.optsPPG2), plain(h.main.optsPPG2));
  assert.deepEqual(plain(h.detail.Indicatorlist), plain(h.main.Indicatorlist));
  assert.deepEqual(h.storage.get('emotion_trend_detail').chartDataPPG, plain(h.detail.chartDataPPG));
  assert.notEqual(h.detail.chartDataPPG, h.main.chartDataPPG);assert.equal(h.storage.get('emotion_types_index'), index);
  assert.equal(h.storage.has('types_index'), false, 'metric switching must not create a device selection');
  assert.equal(h.toasts.length, 0);
});

for (const deviceIndex of [0,1,2]) test('emotion selection and device source '+deviceIndex+' persist independently', async () => {
  const h = setup(false, { types_index: deviceIndex, emotion_types_index: 4 });
  assert.equal(h.main.types_index, 4);assert.equal(h.detail.types_index, 4);
  for (let index = 0; index < 5; index++) {
    const start = h.requests.length;
    const pending = h.detail.onTypeChange({ detail: { value: index } });
    assert.equal(h.storage.get('types_index'), deviceIndex);
    h.resolveBatch(h.requests.slice(start));await pending;
    assert.equal(h.storage.get('types_index'), deviceIndex);
    assert.equal(h.readMetricSelection(), index, 'reopening Main must restore the emotion selection');
  }
  h.storage.set('types_index', (deviceIndex + 1) % 3);
  assert.equal(h.readMetricSelection(), 4, 'changing devices must not change the emotion selection');
});

for (const order of [[0,1],[1,0]]) test('each chart updates independently in completion order '+order+' while the summary is pending', async () => {
  const h = setup(), index = 2;
  let completed = false;
  const pending = h.detail.onTypeChange({ detail: { value: index } }).then(() => { completed = true; });
  const chartKeys = ['chartDataPPG', 'chartDataPPG2'];
  for (const [position, requestIndex] of order.entries()) {
    h.requests[requestIndex].resolve({ code: 200, data: [record()] });await flush();
    const key = chartKeys[requestIndex];
    assert.deepEqual(plain(h.detail[key].series[index].data), requestIndex === 0 ? [3] : ['3.0']);
    assert.deepEqual(h.storage.get('emotion_trend_detail')[key], plain(h.detail[key]));
    if (position === 0) assert.deepEqual(plain(h.detail[chartKeys[order[1]]].series[index].data), [null]);
    assert.equal(completed, false, 'the summary is still pending when the chart becomes visible');
  }
  const before = plain(h.detail.chartDataPPG);
  if (order[0] === 0) h.requests[2].resolve({ code: 200, data: [record()] });
  else h.requests[2].reject(Error('summary unavailable'));
  await pending;
  assert.deepEqual(plain(h.detail.chartDataPPG), before);
  assert.equal(h.toasts.length, order[0] === 0 ? 0 : 1);
});

test('rapid A-B-A selection ignores out-of-order results, including a previous request for the same metric', async () => {
  const h = setup();
  const pending = [1,3,1].map(value => h.detail.onTypeChange({ detail: { value } }));
  h.resolveBatch(h.requests.slice(6), 2);await pending[2];
  const final = plain(h.detail.chartDataPPG), saved = h.storage.get('emotion_trend_detail');
  h.resolveBatch(h.requests.slice(3,6), 4);h.resolveBatch(h.requests.slice(0,3));await Promise.all(pending);
  assert.equal(h.detail.types_index, 1);assert.deepEqual(plain(h.detail.chartDataPPG), final);
  assert.deepEqual(plain(h.main.chartDataPPG), final);assert.deepEqual(h.storage.get('emotion_trend_detail'), saved);
});

for (const change of ['leave', 'account', 'token', 'server']) test(change+' during queries prevents late page and cache updates', async () => {
  const h = setup(), pending = h.detail.onTypeChange({ detail: { value: 2 } });
  const saved = h.storage.get('emotion_trend_detail');
  if (change === 'leave') h.component.onUnload.call(h.detail);
  if (change === 'account') h.storage.set('userid', 'user-2');
  if (change === 'token') h.storage.set('token', 'token-2');
  if (change === 'server') h.main.$url_APP_IP = 'https://other.invalid';
  h.resolveBatch(h.requests);await pending;
  assert.deepEqual(h.storage.get('emotion_trend_detail'), saved);
  assert.deepEqual(plain(h.detail.chartDataPPG.categories), ['']);assert.equal(h.toasts.length, 0);
});

test('a failed query does not retain the previous curve and does not prevent successful chart updates', async () => {
  const h = setup(), pending = h.detail.onTypeChange({ detail: { value: 3 } });
  h.requests[0].reject(Error('offline'));h.requests[1].resolve({ code: 200, data: [record()] });
  await flush();
  assert.deepEqual(plain(h.detail.chartDataPPG.categories), ['']);
  assert.deepEqual(plain(h.detail.chartDataPPG2.series[3].data), ['4.0']);
  h.requests[2].resolve({ code: 200, data: [] });await pending;
  assert.equal(h.toasts.length, 1);assert.equal(h.toasts[0].title, '请求失败');
});

test('empty results clear both charts, while absent home page and invalid picker values leave the cached selection intact', async () => {
  const h = setup(), pending = h.detail.onTypeChange({ detail: { value: 2 } });
  h.requests.forEach(row => row.resolve({ code: 200, data: [] }));await pending;
  assert.deepEqual(plain(h.detail.chartDataPPG.categories), ['']);assert.deepEqual(plain(h.detail.chartDataPPG2.categories), ['']);
  for (const value of [-1, 5, 'bad', 1.5]) await h.detail.onTypeChange({ detail: { value } });
  h.pages.splice(0,1);await h.detail.onTypeChange({ detail: { value: 1 } });
  assert.equal(h.requests.length, 3);assert.equal(h.detail.types_index, 2);
});

test('detail cache write failures cannot interrupt live chart synchronization', async () => {
  const h = setup(), save = h.context.uni.setStorageSync;
  h.context.uni.setStorageSync = (key, value) => { if (key === 'emotion_trend_detail') throw Error('storage full');save(key, value); };
  const pending = h.detail.onTypeChange({ detail: { value: 2 } });
  h.resolveBatch(h.requests);await pending;
  assert.deepEqual(plain(h.detail.chartDataPPG.series[2].data), [3,5]);
  assert.deepEqual(plain(h.detail.chartDataPPG2.series[2].data), ['4.0']);assert.equal(h.toasts.length, 0);
});

test('home metric switching still works without a detail-page callback', async () => {
  const h = setup(), pending = h.main.types_change({ detail: { value: '4' } });
  h.resolveBatch(h.requests);assert.deepEqual(plain(await pending), [true,true,true]);
  assert.deepEqual(plain(h.main.chartDataPPG.series[4].data), [5,7]);
  assert.equal(h.storage.get('emotion_types_index'), 4);
  assert.equal(h.storage.has('types_index'), false);
});

const expectedLines = [
  [[8,'积极愉悦2'],[6,'平静稳定2'],[4,'轻微压力2'],[0,'明显压力2']],
  [[8,'较高风险2'],[5,'中等风险2'],[0,'较低风险2']],
  [[5,'压力大2'],[0,'压力小2']],
  [[5,'疲劳度高2'],[0,'疲劳度低2']],
  [[5,'恢复快2'],[0,'恢复慢2']]
];
for (const hasWeeklyData of [true,false]) for (let index = 0; index < 5; index++) {
  test('empty daily chart switches thresholds for metric '+index+', weekly data='+hasWeeklyData, async () => {
    const h = setup();
    // Start with real, different metric labels, as a cached chart does on the device.
    const first = h.detail.onTypeChange({ detail: { value: index === 0 ? 4 : 0 } });
    h.resolveBatch(h.requests);await first;
    const pending = h.detail.onTypeChange({ detail: { value: String(index) } });
    const batch = h.requests.slice(3);
    batch[0].resolve({ code: 200, data: [] });
    batch[1].resolve({ code: 200, data: hasWeeklyData ? [record()] : [] });
    batch[2].resolve({ code: 200, data: hasWeeklyData ? [record()] : [] });
    await pending;
    const lines = opts => plain(opts.extra.markLine.data.filter(line => line.showLabel).map(line => [line.value,line.labelText]));
    assert.deepEqual(lines(h.detail.optsPPG), expectedLines[index]);
    assert.deepEqual(lines(h.detail.optsPPG2), expectedLines[index]);
    assert.ok(h.detail.chartDataPPG.series.every(series => series.data.every(value => value === null)));
    if (hasWeeklyData) assert.deepEqual(plain(h.detail.chartDataPPG2.series[index].data), [(index+1).toFixed(1)]);
    else assert.ok(h.detail.chartDataPPG2.series.every(series => series.data.every(value => value === null)));
    assert.deepEqual(lines(h.storage.get('emotion_trend_detail').optsPPG), expectedLines[index]);
    assert.equal(h.toasts.length, 0);
  });
}
