const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'result ='), {});
const api = vm.runInNewContext(read('pages/api/appLocale.js').replace(/export /g, '') +
  ';({resolveAppLocale, localizedBanner})');
const presentation = vm.runInNewContext(read('pages/api/localePresentation.js').replace('export default', 'result ='), {});

test('literal translation keys used by app pages/components exist in both added languages', () => {
  const walk = dir => fs.readdirSync(path.join(root, dir), {withFileTypes:true}).flatMap(entry => {
    const file = dir + '/' + entry.name;
    return entry.isDirectory() ? walk(file) : /\.(vue|js)$/.test(file) ? [file] : [];
  });
  for (const file of ['App.vue', ...walk('pages'), ...walk('components')]) {
    if (file === 'pages/api/language.js') continue;
    const source = read(file).replace(/<!--[\s\S]*?-->/g, '');
    for (const call of source.matchAll(/(?:\$t|\$localeText)\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g)) {
      const key = call[2];
      if (!key || /^\s*\+/.test(source.slice(call.index + call[0].length))) continue;
      for (const locale of ['ar', 'es']) assert.ok(messages[locale][key], `${file}: ${locale}: ${key}`);
    }
  }
});

test('system language variants map to all four supported dictionaries', () => {
  for (const locale of ['ar', 'ar-SA', 'ar_EG', 'AR-AE', 'ar-CN-u-nu-arab']) assert.equal(api.resolveAppLocale(locale), 'ar');
  for (const locale of ['es', 'es-ES', 'es-MX', 'es_MX', 'ES-US']) assert.equal(api.resolveAppLocale(locale), 'es');
  for (const locale of ['zh-Hans', 'zh-Hant', 'zh-CN', 'zh-TW']) assert.equal(api.resolveAppLocale(locale), 'zh-CN');
  for (const locale of ['en', 'en-US', 'en-GB', 'fr', '', null]) assert.equal(api.resolveAppLocale(locale), 'en-US');
});

for (const lang of ['ar', 'es']) {
  test(lang + ' covers every existing key and preserves interpolation arguments', () => {
    for (const [key, english] of Object.entries(messages['en-US'])) {
      const value = messages[lang][key];
      assert.equal(typeof value, 'string', key);
      if (english.trim()) assert.ok(value.trim(), key);
      const placeholders = value => (value.match(/\{[^{}]+\}/g) || []).sort().join('|');
      assert.equal(placeholders(value), placeholders(english), key);
      assert.ok(!/⁇|�/.test(value), key);
    }
  });
  test(lang + ' has both packaged banners and framework registration', () => {
    for (const kind of ['shop', 'bp']) {
      const file = api.localizedBanner(kind, lang + '-XX');
      assert.ok(fs.existsSync(path.join(root, file)), file);
      const bytes = fs.readFileSync(path.join(root, file));
      assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
    }
    assert.ok(fs.existsSync(path.join(root, 'locale', lang + '.json')));
  });
}

test('Chinese and English keep the original banner paths', () => {
  assert.equal(api.localizedBanner('shop', 'zh-CN'), '/static/image/jakoblife-shop-banner-zh.jpg');
  assert.equal(api.localizedBanner('shop', 'en-US'), '/static/image/jakoblife-shop-banner-en.jpg');
  assert.equal(api.localizedBanner('bp', 'zh-CN'), '/static/image/bp-monitor-compatibility-zh-hd.png');
  assert.equal(api.localizedBanner('bp', 'en-US'), '/static/image/bp-monitor-compatibility-en-hd.png');
});

test('Arabic direction preserves root handlers/styles and restores cached roots for other languages', () => {
  const data = { staticClass: 'existing-page', on: { click() {} }, style: { height: '100%' } };
  const vnode = { data };
  const page = { mpType: 'page', $i18n: { locale: 'en-US' }, $options: { render() { return vnode; } } };
  presentation.beforeCreate.call(page);
  page.$options.render.call(page);
  assert.equal(vnode.data, data);
  page.$i18n.locale = 'ar';
  page.$options.render.call(page);
  assert.equal(vnode.data.staticClass, 'existing-page app-locale-ar');
  assert.equal(vnode.data.on, data.on);
  assert.equal(vnode.data.style, data.style);
  page.$options.render.call(page);
  assert.equal(vnode.data.staticClass, 'existing-page app-locale-ar');
  page.$i18n.locale = 'zh-CN';
  page.$options.render.call(page);
  assert.equal(vnode.data, data);
});

test('standalone charts/components keep their existing renderer', () => {
  const render = () => ({ data: {} });
  const component = { $options: { render }, $i18n: { locale: 'ar' } };
  presentation.beforeCreate.call(component);
  assert.equal(component.$options.render, render);
});

test('legacy bilingual branches keep their exact supplied text', () => {
  const page = { $isAddedLocale: false, $t() { throw new Error('Must preserve original text'); } };
  assert.equal(presentation.methods.$localeText.call(page, '更新', 'Updates'), 'Updates');
  assert.equal(presentation.methods.$localeText.call(page, '更新', '更新'), '更新');
  page.$isAddedLocale = true;
  page.$t = key => messages.ar[key];
  assert.equal(presentation.methods.$localeText.call(page, '更新', 'Updates'), messages.ar['更新']);
});
