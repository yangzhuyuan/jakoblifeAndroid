const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const compilerRoot = 'D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/';
const compiler = require(compilerRoot + 'vue-template-compiler');
const sass = require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/compile-dart-sass/node_modules/sass');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const source = fs.readFileSync('pages/tabBar/main/globalweather/hour_monitoring_report_24.vue', 'utf8');
const parsed = compiler.parseComponent(source);
assert.deepEqual(compiler.compile(parsed.template.content).errors, []);
const template = source.slice(source.indexOf('\t\t<!-- 极值记录 -->'), source.indexOf('\t\t<!-- 监测设置说明 -->'))
  .replace(/(<\/?)view(?=[\s>])/g, '$1div').replace(/(<\/?)text(?=[\s>])/g, '$1span');
const scss = parsed.styles.find(style => style.lang === 'scss' && style.content.includes('.extreme-section {')).content;
assert.ok(scss.indexOf('.extreme-section {') >= 0);
assert.ok(scss.indexOf('/* 监测设置 */') > scss.indexOf('.extreme-section {'));
const css = sass.renderSync({ data: scss.slice(scss.indexOf('.extreme-section {'), scss.indexOf('/* 监测设置 */')) }).css.toString()
  .replace(/\btext(?=:)/g, 'span').replace(/([\d.]+)rpx/g, (_, n) => (Number(n) / 7.5) + 'vw');
const messages = vm.runInNewContext(fs.readFileSync('pages/api/language.js', 'utf8').replace('export default', '(') + ')');
const output = path.resolve('.tmp/hour24-extreme-layout-preview'); fs.mkdirSync(output, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 350 } });
    await page.setContent('<meta charset="utf-8"><style>body{margin:0;background:#f5f7fa;font-family:Arial,"Microsoft YaHei",sans-serif}' + css + '</style><div id="app"></div>');
    await page.addScriptTag({ content: fs.readFileSync(compilerRoot + 'vue/dist/vue.js', 'utf8') });
    await page.evaluate(({ template, messages }) => {
      Vue.config.productionTip = false;
      window.preview = new Vue({ el: '#app', template, data: { locale: 'zh-CN', stats: {
        max: { systolic: '142.00', diastolic: '84.00', time: '2026-11-30 21:42:02' },
        min: { systolic: '105.00', diastolic: '73.00', time: '2026-11-30 22:02:46' }
      } }, methods: { $t(key) { return messages[this.locale][key] || key; } } });
    }, { template, messages });
    let layouts = 0;
    for (const width of [320, 360, 390, 430]) for (const locale of ['zh-CN', 'en-US', 'ar', 'es']) {
      await page.setViewportSize({ width, height: 350 });
      await page.evaluate(locale => { preview.locale = locale; }, locale);
      await page.evaluate(() => Vue.nextTick());
      const geometry = await page.evaluate(() => {
        const section = document.querySelector('.extreme-content').getBoundingClientRect();
        if (getComputedStyle(document.querySelector('.extreme-content')).display !== 'flex') throw new Error('Missing production layout CSS');
        return [...document.querySelectorAll('.extreme-item')].map(el => {
          const rect = el.getBoundingClientRect();
          return { inside: rect.left >= section.left - 1 && rect.right <= section.right + 1,
            overflow: [el, ...el.querySelectorAll('.extreme-label, .bp-value, .bp-time')].some(node => node.scrollWidth > node.clientWidth + 1) };
        });
      });
      assert.ok(geometry.every(g => g.inside && !g.overflow), JSON.stringify({ width, locale, geometry }));
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      if (width === 360 && ['zh-CN', 'en-US'].includes(locale)) await page.screenshot({ path: path.join(output, locale + '-360.png') });
      layouts++;
    }
    await page.evaluate(() => { preview.stats.max.systolic = '200.00'; preview.stats.max.diastolic = '120.00'; });
    await page.evaluate(() => Vue.nextTick());
    assert.equal(await page.locator('.bp-value').first().evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    console.log('Vue template and SCSS compiled; ' + layouts + ' layouts passed (320/360/390/430px, four languages), including full decimal BP and timestamps.');
    console.log(output);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
