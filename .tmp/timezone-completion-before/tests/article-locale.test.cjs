const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const qa = 'https://jakoblife-qa.jakob-techs.com';
const production = 'https://jakoblife.jakob-techs.com';
const localeSource = read('pages/api/appLocale.js').replace(/export /g, '');
const articleSource = read('pages/api/articleLocale.js').replace(/^import .*\r?\n/gm, '').replace(/export /g, '');
const createResolver = (cn, us = cn) => vm.runInNewContext(localeSource + articleSource + ';getLocalizedArticleId', {
  APP_IP_CN: cn, APP_IP_US: us
});
const resolve = createResolver(qa, production);
const mappings = [
  [[1, 1149], 1176, 1177], [[1130, 1150], 1174, 1175],
  [[1111], 1180, 1181], [[1131], 1182, 1183], [[1134], 1184, 1185],
  [[1135], 1186, 1187], [[1136], 1188, 1189], [[1137], 1190, 1191],
  [[1138], 1192, 1193], [[1151, 1155], 1198, 1199], [[1152], 1194, 1195],
  [[1153, 1154], 1196, 1197], [[1156, 1157], 1172, 1173],
  [[1158, 1159], 1170, 1171], [[1160, 1161], 1168, 1169], [[1166, 1167], 1178, 1179]
];

test('QA articles use the actual Spanish and Arabic CMS IDs, including locale variants', () => {
  for (const [ids, es, ar] of mappings) for (const id of ids) {
    for (const locale of ['es', 'es-ES', 'es_MX']) assert.equal(resolve(id, qa, locale), es);
    for (const locale of ['ar', 'ar-SA', 'ar_EG']) assert.equal(resolve(String(id), qa + '/', locale), ar);
  }
});

test('Chinese, English and unsupported languages preserve every existing selection and ID type', () => {
  for (const [ids] of mappings) for (const id of ids) for (const host of [qa, production]) {
    for (const locale of ['zh-Hans', 'zh-Hant', 'zh-CN', 'en', 'en-US', 'fr', '']) {
      assert.equal(resolve(id, host, locale), id);
      assert.equal(resolve(String(id), host, locale), String(id));
    }
  }
});

test('production and QA use the same translated article IDs, including regional locale tags', () => {
  for (const [ids, es, ar] of mappings) {
    for (const id of ids) for (const host of [production, production + '/', production.toUpperCase()]) {
      for (const locale of ['es', 'es-ES', 'es_MX']) assert.equal(resolve(id, host, locale), es);
      for (const locale of ['ar', 'ar-SA', 'ar_EG']) assert.equal(resolve(String(id), host, locale), ar);
    }
  }
});

test('article mapping follows the configured CN/US hosts when switching environments', () => {
  for (const host of [qa, production, 'https://configured-cms.example']) {
    const configured = createResolver(host);
    for (const [ids, es, ar] of mappings) for (const id of ids) {
      assert.equal(configured(id, host, 'es-MX'), es);
      assert.equal(configured(id, host.toUpperCase() + '/', 'ar-SA'), ar);
      for (const other of [qa, production, 'https://unconfigured.example'].filter(url => url !== host)) {
        assert.equal(configured(id, other, 'es'), id);
        assert.equal(configured(id, other, 'ar'), id);
      }
      assert.equal(configured(String(id), host, 'zh-Hans'), String(id));
      assert.equal(configured(String(id), host, 'en'), String(id));
    }
  }
});

test('independently configured regional hosts share the same IDs without accepting other hosts', () => {
  const cn = 'https://cn-cms.example';
  const us = 'https://us-cms.example';
  const configured = createResolver(cn.toUpperCase() + '/', us + '/');
  for (const [ids, es, ar] of mappings) for (const id of ids) for (const host of [cn, us]) {
    assert.equal(configured(id, host, 'es'), es);
    assert.equal(configured(id, host, 'ar'), ar);
    assert.equal(configured(id, host + '.invalid', 'ar'), id);
  }
  assert.equal(createResolver('', '')(1130, '', 'ar'), 1130);
});

test('current appBaseHosts exports are used by the article resolver without storage side effects', () => {
  const hosts = read('pages/api/appBaseHosts.js').replace(/^export /gm, '');
  const configured = vm.runInNewContext(hosts + localeSource + articleSource + ';({ APP_IP_CN, APP_IP_US, getLocalizedArticleId })');
  for (const host of [configured.APP_IP_CN, configured.APP_IP_US]) {
    assert.equal(configured.getLocalizedArticleId(1130, host, 'ar'), 1175);
    assert.equal(configured.getLocalizedArticleId(1, host, 'es'), 1176);
  }
});

test('other servers and unknown articles preserve their existing IDs', () => {
  for (const [ids] of mappings) for (const id of ids) {
    for (const locale of ['es', 'ar']) for (const host of ['https://jakoblife.us.jakob-techs.com', qa + '.invalid', production + '.invalid', production + '/cms', '', undefined]) {
      assert.equal(resolve(id, host, locale), id);
    }
  }
  for (const host of [qa, production]) for (const id of [9999, 'unknown', null, undefined, 1176]) assert.equal(resolve(id, host, 'es'), id);
});

const callers = [
  ['pages/service/Usage_agreement.vue', 'loadArticle', 1, 1176],
  ['pages/service/Service_Agreement.vue', 'fetchArticle', 1, 1176],
  ['pages/tabBar/my/Text_content.vue', 'fetchArticle', 1130, 1174],
  ['pages/tabBar/my/Watch_Guide.vue', 'article', 1152, 1194],
  ['pages/tabBar/my/APP_update_his.vue', 'article', 1167, 1178],
  ['pages/Bind/Bing_page/helpcenterss.vue', 'article', 1154, 1196]
];
for (const [file, method, original, spanish] of callers) {
  test(file + ' changes only the article ID for the selected environment and language', () => {
    for (const host of [qa, production]) for (const locale of ['es', 'ar', 'en', 'zh-Hans']) {
      let request;
      const context = {
        uni: { getLocale: () => locale, request: options => { request = options; } },
        console,
        getLocalizedArticleId: (id, url) => resolve(id, url, locale)
      };
      const script = read(file).match(/<script>([\s\S]*?)<\/script>/)[1]
        .replace(/^\s*import .*\r?\n/gm, '').replace('export default', 'component =');
      vm.runInNewContext(script, context);
      const page = {
        $url_APP_IP: host, apiUrl: host, $url_article: '/prod-api/cms/article/get',
        $get: (url, data, header) => {
          request = { url, data, header, method: 'GET' };
          return { then: () => ({ catch() {} }) };
        }
      };
      context.component.methods[method].call(page, original);
      assert.equal(request.url, host + '/prod-api/cms/article/get');
      assert.equal(request.method, 'GET');
      assert.equal(request.header['content-type'], 'application/json');
      assert.deepEqual(Object.keys(request.data), ['articleId']);
      const translated = spanish;
      const expected = translated && locale === 'es' ? translated : translated && locale === 'ar' ? translated + 1 : original;
      assert.equal(request.data.articleId, expected);
    }
  });
}

test('native privacy strings match the full Arabic tag used by the Honor device', () => {
  const privacy = JSON.parse(read('androidPrivacy.json'));
  // The installed DCloud LanguageUtil only falls back to a base language for
  // two/three-part tags; this five-part tag needs an exact native config entry.
  for (const field of ['title', 'message', 'buttonAccept', 'buttonRefuse']) {
    const translations = privacy[field + 'Locales'];
    assert.equal(translations['ar-CN-u-nu-arab'], translations.ar, field);
    assert.notEqual(translations['ar-CN-u-nu-arab'], privacy[field], field);
  }
});

test('Android first-launch policy links request and render the matching production translations', () => {
  const privacy = JSON.parse(read('androidPrivacy.json'));
  for (const tag of ['ar', 'ar-CN-u-nu-arab', 'es']) {
    const locale = tag.startsWith('ar') ? 'ar' : 'es';
    const links = [...privacy.messageLocales[tag].matchAll(/href="([^"]+)"/g)].map(match => match[1]);
    assert.equal(links.length, 2);
    for (const [index, file] of links.entries()) {
      const html = read(file);
      assert.ok(html.includes('lang="' + locale + '"'));
      assert.ok(html.includes('dir="' + (locale === 'ar' ? 'rtl' : 'ltr') + '"'));
      const originalId = index === 0 ? 1 : 1130;
      const articleId = resolve(originalId, production, locale);
      const elements = { title: {}, content: {} };
      const data = { title: locale === 'ar' ? 'سياسة الخصوصية' : 'Política de privacidad', content: '<p>CMS ' + articleId + '</p>' };
      let request;
      class XMLHttpRequest {
        constructor() { request = this; }
        open(method, url, async) { Object.assign(this, { method, url, async }); }
        setRequestHeader() {}
        send() { this.readyState = 4; this.status = 200; this.responseText = JSON.stringify({ code: 200, data }); this.onreadystatechange(); }
      }
      vm.runInNewContext(html.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1], {
        XMLHttpRequest, console: { log() {} },
        document: { querySelector: () => elements.title, getElementById: () => elements.content }
      });
      assert.equal(request.method, 'GET');
      assert.equal(request.url, production + '/prod-api/cms/article/get?articleId=' + articleId);
      assert.equal(elements.title.textContent, data.title);
      assert.equal(elements.content.innerHTML, data.content);
    }
  }
  assert.ok(privacy.messageLocales.en.includes('static/htmls/androidPrivacy.html'));
  assert.ok(privacy.messageLocales['zh-Hans'].includes('static/htmls/androidPrivacy_zh.html'));
});
