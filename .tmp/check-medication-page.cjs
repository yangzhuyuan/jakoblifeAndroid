const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = 'D:/HBuilderX.4.74.2025063012-alpha/HBuilderX/plugins/uniapp-cli/node_modules/';
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1105-1297-0_26.1105.1297.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const compiler = require(root + 'vue-template-compiler');
const parser = require(root + '@babel/parser');
const read = file => fs.readFileSync(file, 'utf8');
for (const file of ['pages/tabBar/my/My.vue', 'pages/tabBar/main/Reminders/MedicationReminder.vue']) {
  const sfc = compiler.parseComponent(read(file));
  assert.deepEqual(compiler.compile(sfc.template.content).errors, []);
  parser.parse(sfc.script.content, { sourceType: 'module' });
}
const routes = require(root + 'json5').parse(read('pages.json'));
assert.equal(routes.pages.filter(p => p.path === 'pages/tabBar/main/Reminders/MedicationReminder').length, 1);
const before = JSON.parse(read('.tmp/medication-reminder-before/scan-hashes.json').replace(/^\uFEFF/, ''));
for (const file of before) assert.equal(require('node:crypto').createHash('sha256').update(fs.readFileSync(file.Path)).digest('hex').toUpperCase(), file.Hash);
const sfc = compiler.parseComponent(read('pages/tabBar/main/Reminders/MedicationReminder.vue'));
const template = sfc.template.content.replace(/<(\/?)(view|text)(?=[\s>])/g, (_, slash, tag) => '<' + slash + (tag === 'view' ? 'div' : 'span'))
  .replace(/<(\/?)switch(?=[\s>])/g, '<$1preview-switch');
const api = read('pages/tabBar/main/Reminders/api/medicationReminder.js').replace(/\bexport /g, '');
const lang = read('pages/api/language.js').replace('export default', 'window.messages =');
const script = sfc.script.content.replace(/import\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];?/g, '').replace('export default', 'window.component =');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const locale of ['zh-CN', 'en-US']) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      page.on('pageerror', error => console.log('Browser error:', error.message));
      page.on('console', event => { if (event.type() === 'error') console.log('Vue error:', event.text()); });
      await page.setContent('<div id="app"></div>');
      await page.addStyleTag({ content: 'body{margin:0;font-family:Arial,"Microsoft YaHei",sans-serif}button,input,textarea{font-family:inherit;border:0}button{cursor:pointer}button:disabled{opacity:.5}button{box-sizing:border-box}textarea{resize:none}input{min-width:0}' + sfc.styles[0].content });
      await page.addScriptTag({ path: root + 'vue/dist/vue.js' });
      await page.addScriptTag({ content: `
        window.uni = { getStorageSync:key => key==='token'?'test-token':'test-user', setNavigationBarTitle(){},
          showToast(options){ window.lastToast = options.title; }, showModal(options){ options.success({confirm:true}); } };
        ${api}\n${lang}\n${script}
        window.medicationNotificationAccount = page => ({scope:page.$url_APP_IP+':test-user',token:'test-token'});
        window.applyMedicationNotifications = async (page, reminders) => {window.scheduled=reminders;};
        window.medicationNotificationStatus = async () => ({available:true,notifications:true,exact:true});
        window.openMedicationNotificationSettings = async () => {};
        window.previewMedicationSound = async () => {};
        Vue.component('uni-icons', { props:['size','color'], template:${JSON.stringify('<span :style="{fontSize:size+\'px\',color:color}">◷</span>')} });
        Vue.component('picker', { props:['value','disabled','range','mode'], data(){return {open:false,draft:[]};},
          methods:{choose(){if(this.disabled)return;if(this.mode==='multiSelector'){this.draft=this.value.slice();this.open=true;}else this.$emit('change',{detail:{value:1}});},
            done(){this.open=false;this.$emit('change',{detail:{value:this.draft.map(Number)}});}},
          template:${JSON.stringify('<div><div @click="choose"><slot/></div><div v-if="open" class="time-test-panel"><select v-for="(items,column) in range" :key="column" v-model.number="draft[column]"><option v-for="(label,index) in items" :value="index">{{label}}</option></select><button class="time-test-done" @click="done">完成</button><button class="time-test-cancel" @click="open=false">取消</button></div></div>')}
        });
        Vue.component('preview-switch', { props:['checked','disabled'], template:${JSON.stringify('<input type="checkbox" :checked="checked" :disabled="disabled" @change="$emit(\'change\',{detail:{value:$event.target.checked}})" />')} });
        Vue.prototype.$url_APP_IP = 'https://test.invalid';
        Vue.prototype.$t = key => messages[${JSON.stringify(locale)}][key] || key;
        window.rows = []; window.writes = 0;
        Vue.prototype.$get = async () => ({code:200,rows:window.rows});
        Vue.prototype.$post = async (url, data) => { window.rows=[{dataType:data.dataType,data:data.data}]; window.writes++; return {code:200}; };
        component.template = ${JSON.stringify(template)};
        window.app = new Vue(component).$mount('#app');
        component.onLoad.call(app);
      ` });
      await page.waitForFunction(() => app.loaded, null, { timeout: 5000 });
      await page.locator('.add-button').click();
      await page.locator('.field input').nth(0).fill(locale==='zh-CN'?'我的日常药品':'My daily medicine');
      await page.locator('.field input').nth(1).fill(locale==='zh-CN'?'按个人处方填写':'As prescribed');
      await page.locator('.add-time').click();
      await page.locator('.time-value').nth(1).click();
      await page.locator('.time-test-panel select').nth(0).selectOption('20');
      await page.locator('.time-test-panel select').nth(1).selectOption('30');
      await page.locator('.time-test-done').click();
      await page.locator('.time-value').nth(0).click();
      assert.equal(await page.locator('.time-test-panel select').nth(0).inputValue(),'8');
      await page.locator('.time-test-panel select').nth(0).selectOption('0');
      await page.locator('.time-test-cancel').click();
      assert.equal(await page.locator('.time-value').first().textContent(),'08:00');
      await page.locator('.time-value').nth(0).click();
      await page.locator('.time-test-panel select').nth(0).selectOption('0');
      await page.locator('.time-test-panel select').nth(1).selectOption('0');
      await page.locator('.time-test-done').click();
      assert.equal(await page.locator('.time-value').first().textContent(),'00:00');
      await page.locator('.time-value').nth(0).click();
      assert.deepEqual(await page.locator('.time-test-panel select').evaluateAll(selects=>selects.map(select=>select.value)),['0','0']);
      await page.locator('.time-test-cancel').click();
      await page.locator('.weekday-button').last().click();
      await page.locator('.enable-control input').uncheck();
      await page.locator('.sound-picker').click();
      await page.locator('.save-button').click();
      await page.waitForFunction(() => window.writes===1 && !app.saving);
      const saved = await page.evaluate(() => JSON.parse(window.rows[0].data));
      assert.deepEqual(saved.reminders[0].times, ['00:00','20:30']);
      assert.deepEqual(saved.reminders[0].weekdays, [1,2,3,4,5,6]);
      assert.equal(saved.reminders[0].enabled, false);
      assert.equal(saved.reminders[0].sound, 'alarm');
      for (const width of [390, 320]) {
        await page.setViewportSize({width,height:844});
        await page.waitForFunction(() => document.querySelector('.time-value').textContent==='00:00');
        const timeFits = await page.locator('.time-value').first().evaluate(el => el.scrollWidth <= el.clientWidth);
        assert.equal(timeFits,true,'complete HH:mm must fit at '+width);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow, false, locale + ' overflow at ' + width);
        await page.screenshot({ path: '.tmp/medication-' + locale + '-' + width + '.png', fullPage: true });
      }
      await page.locator('.delete-button').click();
      await page.locator('.save-button').click();
      await page.waitForFunction(() => window.writes===2);
      assert.equal(await page.evaluate(() => JSON.parse(window.rows[0].data).reminders.length), 0);
      await page.close();
    }
    console.log('Chinese/English page interactions passed at 390px and 320px; template, script and routes valid; scan files unchanged.');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode=1; });
