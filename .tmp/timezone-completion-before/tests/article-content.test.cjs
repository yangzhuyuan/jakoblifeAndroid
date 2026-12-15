const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const localeSource = read('pages/api/appLocale.js').replace(/export /g, '');
const contentSource = read('pages/api/articleContent.js').replace(/^import .*\r?\n/gm, '').replace(/export /g, '');
const format = vm.runInNewContext(localeSource + contentSource + ';formatLocalizedArticleContent');
const html = '<h2 class="ql-align-right ql-direction-rtl">أولاً: التعريفات</h2>' +
  '<p>1.1. البرنامج المرخص: JakobLife</p>' +
  '<p>3–5 أيام <a href="https://example.com/policy">https://example.com/policy</a></p>' +
  '<img src="https://example.com/device.png">';

function assertArabicContent(actual, original) {
  const wrapper = actual.match(/^<div style="([^"]+)">([\s\S]*)<\/div>$/);
  assert.ok(wrapper, 'direction must be inside the nodes passed to rich-text');
  assert.match(wrapper[1], /(?:^|;)direction:rtl(?:;|$)/);
  assert.match(wrapper[1], /(?:^|;)text-align:right(?:;|$)/);
  assert.equal(wrapper[2], original, 'text, numbering, links, images and original markup must not change');
}

test('Arabic rich-text has inline direction without relying on page or CMS classes', () => {
  for (const locale of ['ar', 'ar-SA', 'ar_EG', 'ar-CN-u-nu-arab']) {
    assertArabicContent(format(html, locale), html);
  }
});

test('Chinese, English, Spanish, other languages and empty content keep their exact input', () => {
  for (const locale of ['zh-Hans', 'zh-Hant', 'zh-CN', 'en', 'en-US', 'es', 'es-MX', 'fr', '']) {
    assert.equal(format(html, locale), html);
  }
  const nodes = [{ type: 'text', text: 'unchanged' }];
  for (const value of ['', null, undefined, nodes]) assert.equal(format(value, 'ar'), value);
});

for (const file of ['pages/service/Usage_agreement.vue', 'pages/service/Service_Agreement.vue', 'pages/tabBar/my/Text_content.vue',
  'pages/tabBar/my/Watch_Guide.vue', 'pages/tabBar/my/APP_update_his.vue', 'pages/Bind/Bing_page/helpcenterss.vue']) {
  test(file + ' renders Arabic response content even when the global RTL mixin is absent', () => {
    for (const locale of ['ar', 'ar-SA', 'zh-Hans', 'en', 'es']) {
      const context = {
        uni: { getLocale: () => locale }, console,
        getLocalizedArticleId: id => id,
        formatLocalizedArticleContent: value => format(value, locale)
      };
      const script = read(file).match(/<script>([\s\S]*?)<\/script>/)[1]
        .replace(/^\s*import .*\r?\n/gm, '').replace('export default', 'component =');
      vm.runInNewContext(script, context);
      const page = { ...context.component.data.call({ $t: key => key }), $url_APP_IP: 'https://example.com', $url_article: '/article' };
      Object.assign(page, context.component.methods);
      const data = { title: 'Title', content: html };
      let rendered;
      if (file.includes('Text_content') || file.includes('APP_update_his')) {
        context.uni.request = options => options.success({ data: { data } });
        if (page.fetchArticle) page.fetchArticle(1130);
        else page.article(1166);
        rendered = page.content;
        // This page already normalizes image URLs/styles; retain that existing behavior.
        const normalized = html.replace('<img src="https://example.com/device.png">',
          '<img src="https://example.com/device.png" style="max-width: 100%; height: auto; display: block;" />');
        if (locale.startsWith('ar')) assertArabicContent(rendered, normalized);
        else assert.equal(rendered, normalized);
      } else if (file.includes('Watch_Guide') || file.includes('helpcenterss')) {
        context.uni.request = options => options.success({ data: { data } });
        page.article(1152);
        assert.equal(page.title, data.title);
        if (locale.startsWith('ar')) assertArabicContent(page.content, html);
        else assert.equal(page.content, html);
      } else {
        page.handleArticleSuccess(file.includes('Service_Agreement') ? { data: { data } } : { data });
        rendered = page.articleContent;
        assert.equal(page.articleTitle, data.title);
        if (locale.startsWith('ar')) assertArabicContent(rendered, html);
        else assert.equal(rendered, html);
      }
    }
  });
}
