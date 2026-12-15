const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = read('pages/api/androidLocale.js');

function nativeAndroid(language, legacy = false) {
  const resources = {}, configuration = {}, locales = {}, locale = {};
  return {
    os: { name: 'Android', language: 'en-US' },
    android: {
      calls: 0,
      invoke(target, method, index) {
        this.calls++;
        if (target === 'android.content.res.Resources' && method === 'getSystem') return resources;
        if (target === resources && method === 'getConfiguration') return configuration;
        if (!legacy && target === configuration && method === 'getLocales') return locales;
        if (target === locales && method === 'get' && index === 0) return locale;
        if (target === locale && method === 'getLanguage') return language;
        throw new Error('Unavailable native method: ' + method);
      },
      getAttribute(target, name) {
        assert.equal(target, configuration);
        assert.equal(name, 'locale');
        return locale;
      }
    }
  };
}

function boot({ appLocale = 'en', info = { platform: 'android', osLanguage: 'en-US' }, plus } = {}) {
  const uni = {
    getLocale() { assert.equal(this, uni); return appLocale; },
    getSystemInfoSync: () => info,
    setLocale() { throw new Error('Must not change persisted language or restart the app'); }
  };
  const context = vm.createContext({ uni, plus });
  vm.runInContext(source, context);
  vm.runInContext(read('pages/api/appLocale.js').replace(/export /g, ''), context);
  return { context, uni, getAppLocale: () => vm.runInContext('getAppLocale()', context) };
}

test('Android Arabic overrides framework English, even when legacy system APIs also report English', () => {
  const plus = nativeAndroid('ar');
  const app = boot({ plus });
  assert.equal(app.uni.getLocale(), 'ar');
  assert.equal(app.getAppLocale(), 'ar');
  const calls = plus.android.calls;
  assert.equal(app.uni.getLocale(), 'ar');
  assert.equal(plus.android.calls, calls, 'cache successful native reads');
});

test('Spanish and pre-Android-7 system locales use the same fallback', () => {
  for (const legacy of [false, true]) for (const language of ['ar', 'es']) {
    const app = boot({ appLocale: 'en-US', plus: nativeAndroid(language, legacy) });
    assert.equal(app.uni.getLocale(), language);
    assert.equal(app.getAppLocale(), language);
  }
});

test('system info supports regional tags before the native bridge is ready', () => {
  for (const [tag, expected] of [['ar-SA', 'ar'], ['ar_EG', 'ar'], ['AR-AE', 'ar'], ['ar-CN-u-nu-arab', 'ar'], ['es', 'es'], ['es-ES', 'es'], ['es-MX', 'es'], ['es_ES', 'es']]) {
    const app = boot({ info: { osName: 'android', osLanguage: tag } });
    assert.equal(app.uni.getLocale(), expected);
  }
});

test('early English is not cached while waiting for the native bridge', () => {
  const app = boot();
  assert.equal(app.uni.getLocale(), 'en');
  app.context.plus = nativeAndroid('ar');
  assert.equal(app.uni.getLocale(), 'ar');
  assert.equal(app.getAppLocale(), 'ar');
});

test('a missing native bridge falls back without throwing', () => {
  assert.equal(boot({ plus: { os: { name: 'Android', language: 'ar-SA' } }, info: {} }).uni.getLocale(), 'ar');
  assert.equal(boot({ plus: { os: { name: 'Android', language: 'en-US' } }, info: { osLanguage: 'es-MX' } }).uni.getLocale(), 'es');
  assert.equal(boot({ info: {} }).uni.getLocale(), 'en');
});

test('Chinese, existing non-English app locales, and other system languages stay unchanged', () => {
  for (const locale of ['zh-Hans', 'zh-Hant', 'zh-CN', 'ar', 'es', 'fr', '']) {
    const plus = nativeAndroid('ar');
    assert.equal(boot({ appLocale: locale, plus }).uni.getLocale(), locale);
    assert.equal(plus.android.calls, 0);
  }
  for (const language of ['en', 'zh', 'fr', 'arn']) for (const locale of ['en', 'en-US']) {
    assert.equal(boot({ appLocale: locale, plus: nativeAndroid(language) }).uni.getLocale(), locale);
  }
});

test('iOS and non-Android platforms keep their original locale', () => {
  assert.equal(boot({ plus: { os: { name: 'iOS', language: 'ar-SA' } } }).uni.getLocale(), 'en');
  assert.equal(boot({ info: { platform: 'ios', osLanguage: 'ar-SA' } }).uni.getLocale(), 'en');
});

test('Android fallback reaches images and translated articles on the configured host', () => {
  for (const host of ['https://jakoblife-qa.jakob-techs.com', 'https://jakoblife.jakob-techs.com']) {
    const app = boot({ plus: nativeAndroid('ar') });
    Object.assign(app.context, { APP_IP_CN: host, APP_IP_US: host });
    vm.runInContext(read('pages/api/articleLocale.js').replace(/^import .*\r?\n/gm, '').replace(/export /g, ''), app.context);
    assert.equal(vm.runInContext("localizedBanner('shop', uni.getLocale())", app.context), '/static/image/jakoblife-shop-banner-ar.png');
    assert.equal(app.context.getLocalizedArticleId(1, host), 1177);
    assert.equal(app.context.getLocalizedArticleId(1152, host), 1195);
  }
});
