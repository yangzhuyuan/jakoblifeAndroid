const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../pages/tabBar/main/Main.vue'), 'utf8');
const start = source.indexOf('\t\t\tgetcurrent()');
const end = source.indexOf('\n\t\t\t}', start) + '\n\t\t\t}'.length;
assert.ok(start >= 0 && end > start);
const now = Date.parse('2026-11-26T23:59:59.987Z');
const gateway = 'https://jakoblife-qa.jakob-techs.com';
const token = 'private-test-token';

function setup() {
  const state = { requests: [], logs: [], token };
  const log = (...args) => state.logs.push(args);
  const context = vm.createContext({
    Date: class extends Date { static now() { return now; } },
    console: { log, warn: log },
    uni: { getStorageSync: () => state.token }
  });
  const page = vm.runInContext('({' + source.slice(start, end) + '})', context);
  page.$url_APP_IP = gateway;
  page.$post = async (url, body, headers) => {
    state.requests.push({ method: 'POST', url, body, headers });
    if (state.waitPost) await state.waitPost;
    if (state.postError) throw state.postError;
    state.plan = { measurementPlanId: 123, ...body };
    return state.postResponse || { code: 200, data: state.plan };
  };
  page.$get = async (url, body, headers) => {
    state.requests.push({ method: 'GET', url, body, headers });
    if (state.getError) throw state.getError;
    return state.getResponse || { code: 200, data: state.plan };
  };
  return { page, state };
}

test('manual debug saves once, then reads and checks the current plan using the same auth', async () => {
  const { page, state } = setup();
  let release;
  state.waitPost = new Promise(resolve => { release = resolve; });
  const pending = page.getcurrent();
  assert.equal(page.getcurrent(), pending);
  assert.equal(state.requests.length, 1, 'GET must wait for POST success');
  release();
  const report = await pending;
  assert.equal(report.ok, true);
  assert.equal(report.checks.length, 6);
  assert.ok(report.checks.every(check => check.matches && check.matchesRequest));
  assert.deepEqual(state.requests.map(r => [r.method, r.url]), [
    ['POST', gateway + '/prod-api/app/v1/bp-medication/measurement-plans/revisions'],
    ['GET', gateway + '/prod-api/app/v1/bp-medication/measurement-plans/current']
  ]);
  const body = state.requests[0].body;
  assert.deepEqual(JSON.parse(JSON.stringify(body)), {
    timezone: 'Asia/Shanghai', morningStart: '07:00:00', morningEnd: '09:00:00',
    eveningStart: '19:00:00', eveningEnd: '21:00:00', effectiveFrom: '2026-11-27T07:59:59+08:00'
  });
  assert.ok(Date.parse(body.effectiveFrom) <= now);
  assert.ok(now - Date.parse(body.effectiveFrom) < 1000);
  assert.equal(report.postRequestedAt, '2026-11-27T07:59:59.987+08:00');
  assert.equal(report.currentRequestedAt, report.postRequestedAt);
  assert.equal(state.requests[0].headers.Authorization, 'Bearer ' + token);
  assert.equal(state.requests[0].headers['content-type'], 'application/json;charset=UTF-8');
  assert.equal(state.requests[1].headers, state.requests[0].headers);
  assert.equal(await page.getcurrent(), report);
  assert.equal(state.requests.length, 2);
  assert.ok(!JSON.stringify(state.logs).includes(token));
  const script = source.slice(source.indexOf('<script>'), source.indexOf('</script>'));
  assert.ok(!/^\s*this\.getcurrent\(\)/m.test(script), 'lifecycle must not automatically write test plans');
});

test('production, lookalike gateways and missing authentication never send requests', async () => {
  for (const url of ['', 'https://jakoblife.jakob-techs.com', gateway + '.invalid', gateway + '/path']) {
    const { page, state } = setup();
    page.$url_APP_IP = url;
    assert.equal((await page.getcurrent()).ok, false);
    assert.equal(state.requests.length, 0);
  }
  const { page, state } = setup();
  state.token = '';
  assert.equal((await page.getcurrent()).ok, false);
  assert.equal(state.requests.length, 0);
});

test('LocalTime arrays remain in redacted responses and compare to the submitted clock times', async () => {
  const { page, state } = setup();
  state.postResponse = { code: 200, msg: 'success', data: { measurementPlanId: '1', timezone: 'Asia/Shanghai',
    morningStart: [7, 0], morningEnd: [9, 0, 0], eveningStart: [19, 0, 0, 0], eveningEnd: [21, 0], effectiveFrom: 1795674035 } };
  state.getResponse = { code: 200, data: { ...state.postResponse.data, morningStart: '07:00:00', eveningEnd: [21, 0, 0] } };
  const report = await page.getcurrent();
  assert.equal(report.ok, true);
  assert.deepEqual(Array.from(report.postResponse.data.morningStart), [7, 0]);
  assert.deepEqual(Array.from(report.currentResponse.data.eveningEnd), [21, 0, 0]);
  for (const invalid of [[7, 60], [24, 0], [7, 0, 0, 1], [7, 0, token]]) {
    const h = setup();
    h.state.postResponse = h.state.getResponse = { code: 200, data: { ...state.postResponse.data, morningStart: invalid } };
    const failed = await h.page.getcurrent();
    assert.equal(failed.ok, false);
    assert.ok(!JSON.stringify({ failed, logs: h.state.logs }).includes(token));
  }
});

test('failed or uncertain POST never triggers GET or automatically creates another revision', async () => {
  for (const failure of ['business', 'network']) {
    const { page, state } = setup();
    if (failure === 'business') state.postResponse = { code: 500, msg: token };
    else state.postError = { errMsg: 'timeout ' + token, headers: { Authorization: token } };
    assert.equal((await page.getcurrent()).ok, false);
    await page.getcurrent();
    assert.equal(state.requests.length, 1);
    assert.ok(!JSON.stringify(state.logs).includes(token));
  }
});

test('GET failure preserves the saved response without retrying the write', async () => {
  for (const failure of ['business', 'network']) {
    const { page, state } = setup();
    if (failure === 'business') state.getResponse = { code: 401, msg: token };
    else state.getError = new Error(token);
    const report = await page.getcurrent();
    assert.equal(report.ok, false);
    assert.equal(report.postResponse.data.measurementPlanId, 123);
    await page.getcurrent();
    assert.equal(state.requests.length, 2);
    assert.ok(!JSON.stringify(state.logs).includes(token));
  }
});

test('timezone failures retain the message and Beijing request time without retrying', async () => {
  for (const rejected of [false, true]) {
    const { page, state } = setup();
    const failure = { code: 500, msg: '生效时间偏移与IANA时区不一致' };
    if (rejected) state.postError = failure;
    else state.postResponse = failure;
    const report = await page.getcurrent();
    assert.equal(report.postRequestedAt, '2026-11-27T07:59:59.987+08:00');
    assert.equal(report.postResponse.msg, failure.msg);
    assert.equal(report.postResponse.code, 500);
    assert.equal(report.currentRequestedAt, null);
    assert.equal(report.currentResponse, null);
    const output = JSON.stringify({ report, logs: state.logs });
    assert.ok(output.includes(failure.msg));
    assert.ok(output.includes(report.postRequestedAt));
    assert.ok(!output.includes(token));
    await page.getcurrent();
    assert.equal(state.requests.length, 1);
  }
});

test('missing, mismatched or consistently incorrect response fields do not pass verification', async () => {
  for (const data of [null, {}, { measurementPlanId: 999 }, { measurementPlanId: 123, timezone: 'UTC' }]) {
    const { page, state } = setup();
    state.getResponse = { code: 200, data };
    assert.equal((await page.getcurrent()).ok, false);
  }
  const { page, state } = setup();
  const wrongPlan = {
    measurementPlanId: 123, timezone: 'UTC', morningStart: '07:00:00', morningEnd: '09:00:00',
    eveningStart: '19:00:00', eveningEnd: '21:00:00'
  };
  state.postResponse = state.getResponse = { code: 200, data: wrongPlan };
  const report = await page.getcurrent();
  assert.ok(report.checks.every(check => check.matches));
  assert.equal(report.ok, false, 'matching responses must also match the submitted schedule');
});

test('returned and logged responses omit personal fields and redact credentials even in selected fields', async () => {
  const { page, state } = setup();
  state.postResponse = state.getResponse = {
    code: 200, msg: token, accessToken: token,
    data: { measurementPlanId: 123, userId: 456, phone: '13800138000', name: 'Private Name',
      timezone: token, morningStart: 'Bearer other-secret', morningEnd: { token } }
  };
  const report = await page.getcurrent();
  const output = JSON.stringify({ report, logs: state.logs });
  for (const secret of [token, 'other-secret', '13800138000', 'Private Name', 'userId', 'accessToken']) {
    assert.ok(!output.includes(secret), secret);
  }
  assert.equal(report.postResponse.data.measurementPlanId, 123);
  assert.equal(report.postResponse.data.morningEnd, null);
});
