const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const strip = source => source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const main = read('pages/tabBar/main/Main.vue');
const plain = value => JSON.parse(JSON.stringify(value));

function setup(kind, saved = new Map(), zone = 'Asia/Shanghai') {
  if (!saved.has('userid')) saved.set('userid', 'user');
  if (!saved.has('token')) saved.set('token', 'token');
  saved.set('BPW6deviceSn', 'watch');
  const modals = [], requests = [], queries = [], prompts = [];
  let foreground = true, queryError = false, queryResponse = { code: 200, data: [] }, result = { code: 200 }, afterPost = () => {}, choice = zone;
  const uni = { getStorageSync: key => saved.has(key) ? plain(saved.get(key)) : '',
    setStorageSync: (key, value) => saved.set(key, plain(value)), showModal: options => modals.push(options) };
  const c = vm.createContext({ Date, Intl, uni, isBPReaderDeviceSn: () => false,
    console: { log() {}, warn() {} }, setTimeout: fn => setTimeout(fn, 0),
    isQxBleAppInForeground: () => foreground,
    plus: { os: { name: 'Android' }, android: { importClass: () => ({ getDefault: () => ({ getID: () => zone }) }) } } });
  for (const name of ['timezone', 'measurementTime', 'measurementProvenance', 'measurementTimezoneConfirmation']) {
    vm.runInContext(strip(read('pages/api/unitls/' + name + '.js')), c);
  }
  c.rememberDeviceTimezone(zone);
  const page = { $url_APP_IP: 'api', $url_query_log_v2: '/history', $url_jakoblife_fat_scale: '/upload', $t: key => key,
    shoubiaosn: 'watch', shoubiaomac: 'mac', bpResult: [], hrResult: [],
    $post: async (url, data) => {
      if (url.endsWith('/history')) {
        queries.push(plain(data)); if (queryError) throw Error('offline'); return queryResponse;
      }
      requests.push(plain(data)); await afterPost(data);
      if (result instanceof Error) throw result;
      return result;
    },
    $refs: { measurementTimezoneConfirm: { request: async records => { prompts.push(records); return choice; } } },
    isValidBpw1HeartRate: value => Number(value) > 0, isBpw6LiveBpUploadWindow: () => false,
    scheduleHomeRefreshAfterHistoryUpload() {}, hydrateBpw6UploadedHrSlots() {}, persistBpw6UploadedHrSlots() {},
    markBpw6BpSlotUploaded() {}, markBpw6HrSlotUploaded() {}, rememberBpw1BpHrPairUpload() {},
    isBpw1BgStuckSyncJustMeasuredBp: () => false, isBpw1HrConsumedByBp: () => false,
    uploadBpw1HeartRateMissingInDb: async () => {},
    pairBpw1HistoryBpWithHr: (bp, hr) => ({ pairs: bp.filter(row => hr.some(r => r.time === row.time)).map(row => ({
      bp: row, bpKey: row.dateTimeKey, bpTs: row.timestamp, hr: row, hrKey: row.dateTimeKey, skew: 0
    })), leftoverHr: [], unmatchedBp: bp.filter(row => !hr.some(r => r.time === row.time)) })
  };
  for (const name of ['beginOfflineHistoryBpTipSession', 'noteOfflineHistoryBpNeedUpload', 'flushDeferredOfflineHistoryBpTip',
    'queryBloodPressureData', 'getTimeAllJSON', 'ensureBpw6ServerHistoryLoaded', 'Watch_Historical_data',
    'uploadBPW6BpHistoryWithDeduplication', 'mergeAndUploadWithDeduplication', 'normalizeDateTimeKey', 'normalizeUnixTimestamp',
    'datatime', 'formatTimestampKey', 'formatPhoneLocalTimestampKey', 'parseLocalDateTimeToUnix',
    'getExistingBloodPressureTimeSet', 'buildHistoryDedupLookup', 'isBpw1BpAlreadyUploaded', 'rememberBpw1BpUploadKey']) {
    const start = main.search(new RegExp('^\\t{3}(?:async )?' + name + '\\(', 'm'));
    assert.ok(start >= 0, name);
    const end = main.indexOf('\n\t\t\t},', start) + 6;
    page[name] = vm.runInContext('({' + main.slice(start, end) + '})', c)[name];
  }
  function begin() { page.beginOfflineHistoryBpTipSession(); page._bpw1HistoryDedupQueriedAt = 0; }
  begin();
  function rows(count, start = 0) {
    return Array.from({ length: count }, (_, i) => {
      const dateTimeKey = '2026-12-01 10:' + String(start + i).padStart(2, '0') + ':02';
      return { dateTimeKey, rawTime: dateTimeKey, date: dateTimeKey.slice(0, 10), time: dateTimeKey.slice(11),
        timestamp: c.parsePhoneMeasurementTime(dateTimeKey), highPressure: 120, lowPressure: 80, heartRate: 70 };
    });
  }
  async function run(bp, hr = bp) {
    if (kind === 'BPW6') { page.bpw6BpBuffer = bp.map(row => ({ ...row })); await page.uploadBPW6BpHistoryWithDeduplication('mac', 'watch'); }
    else await page.mergeAndUploadWithDeduplication(hr, bp);
  }
  function server(rows) {
    queryResponse = { code: 200, data: [{ deviceSn: 'watch', object: { details: rows.map(row => ({ timestamp: row.timestamp,
      highPressure: row.highPressure, lowPressure: row.lowPressure, heartrate: row.heartRate })) } }] };
  }
  return { page, saved, c, rows, run, begin, server, modals, requests, queries, prompts,
    count: () => page._offlineHistBpNeedUploadKeys.size,
    foreground: value => { foreground = value; }, queryError: value => { queryError = value; },
    queryResponse: value => { queryResponse = value; }, result: value => { result = value; },
    afterPost: fn => { afterPost = fn; }, choice: value => { choice = value; } };
}

for (const kind of ['BPW1', 'BPW6']) {
  for (const zone of ['Asia/Shanghai', 'America/Los_Angeles']) test(`${kind} ${zone}: exactly three new successful BP uploads show one tip`, async () => {
    const h = setup(kind, undefined, zone);
    await h.run(h.rows(2)); assert.equal(h.modals.length, 0); assert.equal(h.count(), 2);
    await h.run(h.rows(1, 2)); assert.equal(h.modals.length, 1); assert.equal(h.count(), 3);
    await h.run(h.rows(1, 3)); assert.equal(h.modals.length, 1); assert.equal(h.requests.length, 4);
    assert.equal(h.queries.length, kind === 'BPW1' ? 1 : 3, 'no additional lookup was added for the tip');
    assert.equal(h.modals[0].showCancel, false);
    assert.ok(h.requests.every(row => row.measurementTimezone === zone && row.time === row.measurementTs));
  });

  test(`${kind}: existing server BP does not count; fewer than three missing readings stay silent`, async () => {
    const h = setup(kind), rows = h.rows(5); h.server(rows.slice(0, 3));
    await h.run(rows); assert.equal(h.requests.length, 2); assert.equal(h.count(), 2); assert.equal(h.modals.length, 0);
  });

  test(`${kind}: reopening with successful receipts skips both upload and the offline tip`, async () => {
    const first = setup(kind); await first.run(first.rows(3)); assert.equal(first.modals.length, 1);
    const reopened = setup(kind, first.saved); await reopened.run(reopened.rows(3));
    assert.equal(reopened.requests.length, 0); assert.equal(reopened.count(), 0); assert.equal(reopened.modals.length, 0);
    await reopened.run(reopened.rows(2, 3)); assert.equal(reopened.count(), 2); assert.equal(reopened.modals.length, 0);
  });

  for (const failure of ['network', 'server', 'malformed']) test(`${kind}: ${failure} dedup lookup suppresses only the tip`, async () => {
    const h = setup(kind);
    if (failure === 'network') h.queryError(true);
    if (failure === 'server') h.queryResponse({ code: 500 });
    if (failure === 'malformed') h.queryResponse({ code: 200, data: null });
    await h.run(h.rows(3));
    assert.equal(h.requests.length, 3); assert.equal(h.count(), 0); assert.equal(h.modals.length, 0);
  });

  for (const failure of ['network', 'server']) test(`${kind}: ${failure} upload failure remains retryable without a false tip`, async () => {
    const h = setup(kind); h.result(failure === 'network' ? Error('offline') : { code: 500 });
    const rows = h.rows(3); await h.run(rows);
    assert.equal(h.requests.length, 3); assert.equal(h.count(), 0); assert.equal(h.modals.length, 0);
    assert.equal(h.c.pendingHistoricalMeasurements('api').length, 3);
    h.result({ code: 200 }); await h.run(rows);
    assert.equal(h.requests.length, 6); assert.equal(h.modals.length, 1);
    assert.equal(h.c.pendingHistoricalMeasurements('api').length, 0);
  });

  test(`${kind}: same-time records count once and do not change upload values`, async () => {
    const h = setup(kind), row = h.rows(1)[0];
    await h.run([row, { ...row }, { ...row }]);
    assert.equal(h.requests.length, 1); assert.equal(h.count(), 1); assert.equal(h.modals.length, 0);
    assert.deepEqual(h.requests[0].slaveData, { heartrate: 70, lowPressure: 80, highPressure: 120 });
  });

  test(`${kind}: a deferred timezone decision does not count or lose pending records`, async () => {
    const h = setup(kind); h.saved.set('measurementPhoneTimezoneHistory', {current:'America/Los_Angeles'}); h.choice(null);
    await h.run(h.rows(3));
    assert.equal(h.requests.length, 0); assert.equal(h.count(), 0); assert.equal(h.modals.length, 0);
    assert.equal(h.c.pendingHistoricalMeasurements('api').length, 3);
  });

  test(`${kind}: a previous sync's late response cannot add to a new tip session`, async () => {
    const h = setup(kind); let reset = false;
    h.afterPost(() => { if (!reset) { reset = true; h.begin(); } });
    await h.run(h.rows(3));
    assert.equal(h.requests.length, 3); assert.equal(h.count(), 0); assert.equal(h.modals.length, 0);
    h.afterPost(() => {}); await h.run(h.rows(3, 3)); assert.equal(h.modals.length, 1);
  });

  test(`${kind}: background sync defers one tip until foreground without blocking uploads`, async () => {
    const h = setup(kind); h.foreground(false); await h.run(h.rows(4));
    assert.equal(h.requests.length, 4); assert.equal(h.modals.length, 0);
    h.page.flushDeferredOfflineHistoryBpTip(); assert.equal(h.modals.length, 0);
    h.foreground(true); h.page.flushDeferredOfflineHistoryBpTip(); h.page.flushDeferredOfflineHistoryBpTip();
    assert.equal(h.modals.length, 1);
  });

  test(`${kind}: account switch while posting cannot count toward the tip`, async () => {
    const h = setup(kind); h.afterPost(() => h.saved.set('userid', 'other'));
    await h.run(h.rows(3)); assert.equal(h.count(), 0); assert.equal(h.modals.length, 0);
  });
}

test('BPW1 unmatched BP is retained without being counted as a new upload', async () => {
  const h = setup('BPW1'), rows = h.rows(3); h.page.bpResult = rows;
  await h.run(rows, []); assert.equal(h.requests.length, 0); assert.equal(h.count(), 0); assert.equal(h.modals.length, 0);
  assert.equal(h.page.bpResult.length, 3);
});

test('BPW1 failed refresh does not reuse a previously verified lookup for the tip', async () => {
  const h = setup('BPW1'); await h.run(h.rows(2));
  h.page._bpw1HistoryDedupQueriedAt = 0; h.queryError(true); await h.run(h.rows(1, 2));
  assert.equal(h.count(), 2); assert.equal(h.modals.length, 0); assert.equal(h.requests.length, 3);
});

for (const live of ['window', 'measurement']) test(`BPW6 ${live} real-time BP remains outside the offline tip`, async () => {
  const h = setup('BPW6'), rows = h.rows(3);
  if (live === 'window') h.page.isBpw6LiveBpUploadWindow = () => true;
  else rows.forEach(row => { row.liveMeasurement = { time: row.timestamp, measurementTs: row.timestamp, measurementTimezone: 'Asia/Shanghai' }; });
  await h.run(rows); assert.equal(h.requests.length, 3); assert.equal(h.count(), 0); assert.equal(h.modals.length, 0);
});
