const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../pages/tabBar/main');
const source = fs.readFileSync(path.join(root, 'bp-live-scan.vue'), 'utf8');
const recognized = overrides => ({ recognitionStatus: 'recognized', phase: 'complete', captureId: 'capture-1',
  readings: { systolic: 134, diastolic: 89, pulse: 86 }, unit: 'mmHg', unitStatus: 'recognized',
  unitSource: 'image_text', photoStatus: 'not_requested', ...overrides });

function setup() {
  const state = { starts: [], cancels: [], events: [], backs: 0, logs: [] };
  const storage = new Map([['userid', 'user-1'], ['token', 'token-1'], ['Blood', 1]]);
  const plugin = {
    recognize() { throw new Error('Live scanning must not recognize JS screenshots'); },
    startLiveScan(options, callback) {
      if (state.startFailure) throw new Error('Activity unavailable');
      state.starts.push({ options, callback });
    },
    cancelLiveScan(options, callback) {
      state.cancels.push(options.requestId);
      const pending = state.starts.find(scan => scan.options.requestId === options.requestId);
      if (pending) pending.callback({ requestId: options.requestId, errorCode: 'E_CANCELLED' });
      callback({ cancelled: true });
    }
  };
  const context = vm.createContext({ module: { exports: {} },
    console: { warn: (...args) => state.logs.push(args) },
    uni: {
      getStorageSync: key => storage.get(key), setNavigationBarTitle() {},
      requireNativePlugin: () => plugin,
      navigateBack(options) {
        assert.equal(options.delta, 1, 'Return to the existing BPReader page');
        state.backs++;
        if (state.backFailure) return options.fail();
        component.onHide.call(page);
        component.onUnload.call(page);
      }
    }
  });
  for (const name of ['bp-reader.js', 'bp-live-controller.js']) {
    vm.runInContext(fs.readFileSync(path.join(root, name), 'utf8').replace(/export /g, ''), context);
  }
  const script = source.split('<script>')[1].split('</script>')[0]
    .replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace('export default', 'module.exports =');
  vm.runInContext(script, context);
  const component = context.module.exports;
  const page = { ...component.data(), $t: key => key, $url_APP_IP: 'https://test.invalid',
    getOpenerEventChannel: () => ({ emit: (name, value) => state.events.push({ name, value }) }) };
  for (const [name, method] of Object.entries(component.methods)) page[name] = method.bind(page);
  component.onLoad.call(page);
  component.onShow.call(page);
  return { page, component, state, storage, plugin, context,
    start: () => component.onReady.call(page),
    complete: (value = recognized(), index = state.starts.length - 1) => {
      const scan = state.starts[index];
      scan.callback({ requestId: scan.options.requestId, ...value });
    },
    events: name => state.events.filter(event => event.name === name)
  };
}

test('native scanner opens once without JS camera, screenshots or default unit inference', () => {
  const h = setup();
  h.start(); h.start(); h.page.start();
  assert.equal(h.state.starts.length, 1);
  assert.deepEqual(Object.keys(h.state.starts[0].options), ['requestId', 'locale']);
  assert.equal(h.page.opening, true);
  assert.equal(h.events('bpLiveBusy')[0].value, true);
  assert.equal(h.events('bpLiveStarted').length, 0);
  assert.equal(/createLivePusher|snapshot\(|bp-live-stability/.test(source), false);
});

test('Arabic and Spanish locales reach the native scanner without changing recognized readings', () => {
  for (const locale of ['ar', 'ar-SA', 'ar_EG', 'es', 'es-ES', 'es-MX']) {
    const h = setup();
    h.page.$i18n = { locale };
    h.start();
    assert.equal(h.state.starts[0].options.locale, locale);
    h.complete();
    assert.equal(h.state.starts.length, 1);
    const result = h.events('bpLiveCandidate')[0];
    assert.ok(result, 'recognized result reaches the existing page');
    assert.deepEqual(JSON.parse(JSON.stringify(result.value.result.readings)), { systolic: 134, diastolic: 89, pulse: 86 });
    assert.equal(result.value.result.unit, 'mmHg');
  }
});

test('native onHide does not cancel; recognized result waits for visibility and returns exactly once on unload', () => {
  const h = setup(); h.start();
  h.component.onHide.call(h.page);
  assert.equal(h.state.cancels.length, 0);
  h.complete();
  assert.equal(h.state.backs, 0);
  assert.equal(h.events('bpLiveCandidate').length, 0);
  h.component.onShow.call(h.page);
  assert.equal(h.state.backs, 1);
  assert.equal(h.events('bpLiveCandidate').length, 1);
  assert.equal(h.events('bpLiveCandidate')[0].value.imagePath, '');
  assert.equal(h.events('bpLiveCandidate')[0].value.result.readings.systolic, 134);
  assert.equal(h.events('bpLiveStarted').length, 1);
  assert.equal(h.events('bpLiveClosed').length, 1);
  assert.equal(h.state.events.at(-1).name, 'bpLiveClosed');
  h.complete(); h.component.beforeDestroy.call(h.page);
  assert.equal(h.events('bpLiveCandidate').length, 1);
  assert.equal(h.events('bpLiveClosed').length, 1);
});

test('result can arrive after onShow and still returns once', () => {
  const h = setup(); h.start();
  h.component.onHide.call(h.page); h.component.onShow.call(h.page);
  assert.equal(h.state.starts.length, 1);
  h.complete();
  assert.equal(h.state.backs, 1);
  assert.equal(h.events('bpLiveCandidate').length, 1);
});

test('unknown live units stay unknown despite the App kPa setting', () => {
  const h = setup(); h.start(); h.complete(recognized({ unit: null, unitStatus: 'unknown', unitSource: null }));
  const result = h.events('bpLiveCandidate')[0].value.result;
  assert.equal(result.unit, null);
  assert.equal(result.unitStatus, 'unknown');
  assert.equal(result.requiresConfirmation, true);
  assert.equal(result.photoPath, null);
});

for (const beforeShow of [true, false]) {
  test(`native cancellation returns to BPReader once when callback arrives ${beforeShow ? 'before' : 'after'} onShow`, () => {
    const h = setup(); h.start(); h.component.onHide.call(h.page);
    if (!beforeShow) h.component.onShow.call(h.page);
    h.complete({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
    assert.equal(h.page.opening, false);
    assert.equal(h.page.errorMessage, '');
    if (beforeShow) {
      assert.equal(h.state.backs, 0);
      h.page.start();
      h.component.onShow.call(h.page);
    }
    assert.equal(h.state.backs, 1);
    assert.equal(h.events('bpLiveClosed').length, 1);
    assert.equal(h.events('bpLiveBusy').at(-1).value, false);
    assert.equal(h.events('bpLiveStarted').length, 0);
    assert.equal(h.events('bpLiveCandidate').length, 0);
    h.complete(); h.component.beforeDestroy.call(h.page); h.page.start();
    assert.equal(h.state.starts.length, 1);
    assert.equal(h.state.backs, 1);
    assert.equal(h.events('bpLiveClosed').length, 1);
    assert.equal(h.events('bpLiveCandidate').length, 0);
  });
}

test('failed cancellation return can be retried without restarting the scanner', () => {
  const h = setup(); h.state.backFailure = true; h.start();
  h.complete({ recognitionStatus: 'error', errorCode: 'E_CANCELLED' });
  assert.equal(h.page.returning, false);
  assert.match(h.page.errorMessage, /返回失败/);
  h.page.start();
  assert.equal(h.state.starts.length, 1);
  h.state.backFailure = false; h.page.close();
  assert.equal(h.state.backs, 2);
  assert.equal(h.events('bpLiveClosed').length, 1);
  assert.equal(h.events('bpLiveCandidate').length, 0);
});

test('camera error permits manual rescan and ignores late callbacks from the previous session', () => {
  const h = setup(); h.start();
  h.complete({ recognitionStatus: 'error', errorCode: 'E_CAMERA' });
  assert.equal(h.page.opening, false);
  assert.equal(h.state.backs, 0);
  assert.equal(h.events('bpLiveStarted').length, 0);
  assert.ok(h.page.errorMessage);
  h.page.start();
  assert.equal(h.state.starts.length, 2);
  assert.notEqual(h.state.starts[0].options.requestId, h.state.starts[1].options.requestId);
  h.complete(recognized(), 0);
  assert.equal(h.state.backs, 0);
  h.complete(recognized({ readings: { systolic: 125, diastolic: 80, pulse: 70 } }));
  assert.equal(h.events('bpLiveCandidate')[0].value.result.readings.systolic, 125);
});

test('unload cancels the owned native session and synchronous cancellation cannot restore a closed page', () => {
  const h = setup(); h.start();
  const requestId = h.state.starts[0].options.requestId;
  h.component.onUnload.call(h.page); h.component.beforeDestroy.call(h.page);
  assert.deepEqual(h.state.cancels, [requestId]);
  h.complete(); h.page.start();
  assert.equal(h.state.starts.length, 1);
  assert.equal(h.state.backs, 0);
  assert.equal(h.events('bpLiveCandidate').length, 0);
  assert.equal(h.events('bpLiveClosed').length, 1);
  assert.equal(h.events('bpLiveBusy').at(-1).value, false);
});

test('closing a running scanner cancels it before returning without a candidate', () => {
  const h = setup(); h.start(); h.page.close();
  assert.equal(h.state.cancels.length, 1);
  assert.equal(h.state.backs, 1);
  assert.equal(h.events('bpLiveCandidate').length, 0);
});

for (const change of ['userid', 'token', 'host']) {
  test(`account/environment change discards pending results: ${change}`, () => {
    const h = setup(); h.start(); h.component.onHide.call(h.page);
    if (change === 'host') h.page.$url_APP_IP = 'https://other.invalid';
    else h.storage.set(change, 'other');
    h.complete(); h.component.onShow.call(h.page);
    assert.equal(h.events('bpLiveCandidate').length, 0);
    assert.equal(h.events('bpLiveStarted').length, 0);
  });
}

test('returning after an account switch cancels native work even before its result arrives', () => {
  const h = setup(); h.start(); h.component.onHide.call(h.page);
  h.storage.set('token', 'new-token'); h.component.onShow.call(h.page);
  assert.equal(h.state.cancels.length, 1);
  assert.equal(h.events('bpLiveCandidate').length, 0);
});

test('camera and busy errors remain retryable without returning data or starting scan expiry', () => {
  for (const errorCode of ['E_CAMERA', 'E_BUSY', 'E_CONTEXT', 'E_RESULT']) {
    const h = setup(); h.start(); h.complete({ recognitionStatus: 'error', errorCode });
    assert.equal(h.page.opening, false);
    assert.ok(h.page.errorMessage);
    assert.equal(h.events('bpLiveCandidate').length, 0);
    assert.equal(h.events('bpLiveStarted').length, 0);
    h.page.start(); assert.equal(h.state.starts.length, 2);
  }
});

test('startup exceptions and unsupported old plugins release the opening state', () => {
  for (const missing of [false, true]) {
    const h = setup();
    if (missing) delete h.plugin.startLiveScan;
    else h.state.startFailure = true;
    h.start();
    assert.equal(h.page.opening, false);
    assert.ok(h.page.errorMessage);
    assert.equal(h.events('bpLiveCandidate').length, 0);
  }
});

test('malformed native JSON releases the session; valid JSON strings are normalized', () => {
  const h = setup(); h.start(); h.state.starts[0].callback('not-json');
  assert.equal(h.page.opening, false);
  assert.equal(h.events('bpLiveCandidate').length, 0);
  h.page.start(); h.state.starts[1].callback(JSON.stringify(recognized()));
  assert.equal(h.events('bpLiveCandidate').length, 1);
});

test('wrong request IDs and interim results cannot complete a session', () => {
  const h = setup(); h.start();
  h.complete(recognized({ requestId: 'stale-request' }));
  h.complete(recognized({ phase: 'recognized' }));
  assert.equal(h.page.opening, true);
  assert.equal(h.events('bpLiveCandidate').length, 0);
  h.complete(); assert.equal(h.events('bpLiveCandidate').length, 1);
});

test('failed page return preserves candidate for retry without restarting native scanning', () => {
  const h = setup(); h.state.backFailure = true; h.start(); h.complete();
  assert.equal(h.events('bpLiveCandidate').length, 0);
  assert.equal(h.page.returning, false);
  h.state.backFailure = false; h.page.close();
  assert.equal(h.events('bpLiveCandidate').length, 1);
  assert.equal(h.state.starts.length, 1);
});
