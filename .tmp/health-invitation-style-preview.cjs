const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const compiler = require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1209-1414-0_26.1209.1414.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const part = compiler.parseComponent(read('components/sharevue/HealthInvitation.vue'));
const compiled = compiler.compile(part.template.content);
assert.deepEqual(compiled.errors, []);
const template = part.template.content.replace(/<(\/?)(view|text)(?=[\s/>])/g,
  (_, slash, tag) => '<' + slash + (tag === 'view' ? 'div' : 'span'));
const script = part.script.content.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '')
  .replace('export default', 'return');
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'result ='), {});
const output = path.join(__dirname, 'health-invitation-style-preview');
fs.mkdirSync(output, { recursive: true });

(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  try {
    for (const [locale, width, long] of [['zh-CN', 390, false], ['zh-CN', 320, true], ['en-US', 320, true], ['ar', 320, true]]) {
      const page = await browser.newPage({ viewport: { width, height: 660 }, deviceScaleFactor: 1 });
      await page.setContent('<!doctype html><meta charset="utf-8"><style>' +
        '*{box-sizing:border-box}body{margin:0;font-family:Arial,"Microsoft YaHei",sans-serif}' +
        'button{display:block;font-family:inherit;border:0;cursor:pointer}.nav{height:44px;display:flex;align-items:center;justify-content:center;background:#f7f7f7;font-size:18px}' +
        part.styles[0].content + '</style><div class="nav">' + messages[locale]['邀请'] + '</div><div id="app"></div>');
      await page.addScriptTag({ path: 'D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js' });
      await page.evaluate(({ script, template, dictionary, locale, long }) => {
        const fixture = { inviteeId: 'preview-owner', status: 0, expired: false, metrics: ['heartrate'],
          inviterName: long ? 'LongMemberNameForSmallScreenLayout' : '杨',
          inviterAccount: long ? 'long-account-name@example-health-sharing.com' : '13800138000' };
        window.uni = { getStorageSync: () => 'preview-owner', $emit() {}, showToast() {}, navigateBack() {} };
        Vue.prototype.$i18n = { locale };
        Vue.prototype.$url_APP_IP = 'preview';
        const component = new Function('getHealthInvitation', 'respondHealthInvitation', 'invitationText', script)(
          async () => fixture, async () => fixture, (_, key) => dictionary[key]);
        component.template = template;
        window.preview = new Vue({ render: h => h(component, { props: { invitationId: 'preview' } }) }).$mount('#app');
      }, { script, template, dictionary: messages[locale], locale, long });
      await page.waitForSelector('.health-details');
      const layout = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        accept: getComputedStyle(document.querySelector('.health-accept')).backgroundColor,
        reject: getComputedStyle(document.querySelector('.health-reject')).backgroundColor,
        align: Array.from(document.querySelectorAll('.health-title,.health-name,.health-account,.health-description'), el => getComputedStyle(el).textAlign)
      }));
      assert.equal(layout.overflow, false);
      assert.equal(layout.accept, 'rgb(50, 152, 247)');
      assert.equal(layout.reject, 'rgb(233, 67, 75)');
      assert.ok(layout.align.every(value => value === 'center'));
      await page.screenshot({ path: path.join(output, locale + '-' + width + '.png'), fullPage: true });
      await page.evaluate(() => { window.preview.$children[0].busy = true; });
      assert.equal(await page.locator('.health-actions button:disabled').count(), 2);
      console.log(locale + ' ' + width + 'px: centered, no overflow, correct button colors');
      await page.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
