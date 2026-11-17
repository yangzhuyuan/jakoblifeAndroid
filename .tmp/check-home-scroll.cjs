const fs = require('node:fs');
const assert = require('node:assert/strict');
const root = 'D:/HBuilderX.4.74.2025063012-alpha/HBuilderX/plugins/uniapp-cli/node_modules/';
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1105-1297-0_26.1105.1297.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const compiler = require(root + 'vue-template-compiler');
const source = fs.readFileSync('pages/tabBar/main/Main.vue', 'utf8');
const sfc = compiler.parseComponent(source);
const compiled = compiler.compile(sfc.template.content);
assert.deepEqual(compiled.errors, []);
require(root + '@babel/parser').parse(sfc.script.content, { sourceType: 'module' });
const runtime = fs.readFileSync(root + '@dcloudio/uni-app-plus/dist/view.umd.js', 'utf8');
const renderStart = runtime.indexOf('var render = function()', runtime.indexOf('/* 178 */'));
const renderEnd = runtime.indexOf('// CONCATENATED MODULE:', renderStart);
const componentStart = runtime.indexOf('var scroll_viewvue_type_script_lang_js_ =');
const componentEnd = runtime.indexOf('// CONCATENATED MODULE:', componentStart);
const methods = ['onHomePullScroll', 'onHomePullTouchStart', 'onHomePullTouchMove', 'onHomePullTouchEnd'].map(name => {
  const start = source.indexOf('\t\t\t' + name + '(');
  const end = source.indexOf('\n\t\t\t}', start);
  return source.slice(start, end + '\n\t\t\t}'.length);
}).join(',');
const tag = sfc.template.content.match(/<scroll-view[^>]*home-pull-scroll[^>]*>/)[0];
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await page.setContent('<div id="app"></div>');
    await page.addStyleTag({ path: root + '@dcloudio/uni-app-plus/dist/view.css' });
    await page.addStyleTag({ content: '.scroll-view { display:block; height:600px !important; }' });
    await page.addScriptTag({ path: root + 'vue/dist/vue.js' });
    await page.addScriptTag({ content: `
      var shared = { k:true }, passiveOptions = { passive:true };
      var helpers_scroll = { a() {}, b() {} };
      var scroller = { a: { methods: { $trigger(name, event, detail) {
        this.$el.dispatchEvent(new CustomEvent(name, { detail }));
      } } } };
      ${runtime.slice(renderStart, renderEnd)}
      ${runtime.slice(componentStart, componentEnd)}
      scroll_viewvue_type_script_lang_js_.render = render;
      scroll_viewvue_type_script_lang_js_.staticRenderFns = staticRenderFns;
      Vue.component('native-scroll-view', scroll_viewvue_type_script_lang_js_);
      window.app = new Vue({ el:'#app', data: { screenHeight:660, currentIndex:1,
        homePullAllowed:{1:true,2:true}, homePullScrollTop:{1:0,2:0}, emotionRefreshing:false,
        disabletouch:false, requests:0 }, methods: { ${methods},
        onHomePullRefresh() { this.requests++; this.emotionRefreshing = true; },
        stopHomePullRefresh() { this.emotionRefreshing = false; }
      }, template: ${JSON.stringify(tag.replace('<scroll-view', '<native-scroll-view ref="scroll"') + '<div style="height:1800px;background:linear-gradient(white,lightblue)">Content</div></native-scroll-view>')} });
    ` });
    const result = await page.evaluate(async () => {
      const cmp = app.$refs.scroll, main = cmp.$refs.main;
      async function touch(type, x, y) {
        const point = new Touch({ identifier:1, target:main, pageX:x, pageY:y, clientX:x, clientY:y });
        main.dispatchEvent(new TouchEvent(type, { bubbles:true, cancelable:true,
          touches:type==='touchend'?[]:[point], changedTouches:[point] }));
        await Vue.nextTick();
      }
      async function scroll(top) { main.scrollTop = top; main.dispatchEvent(new Event('scroll')); await Vue.nextTick(); }
      const checks = [];
      await scroll(200);
      await touch('touchstart',100,200);
      await scroll(0);
      await touch('touchmove',100,220);
      await touch('touchmove',100,360);
      checks.push({ name:'returning to top leaves no refresh panel', pass:!cmp.$refs.refresherinner });
      await touch('touchend',100,360);
      checks.push({ name:'returning to top sends no refresh', pass:app.requests===0 });
      await touch('touchstart',100,200);
      await touch('touchmove',100,220);
      await touch('touchmove',100,260);
      await touch('touchend',100,260);
      checks.push({ name:'short pull does not refresh', pass:app.requests===0 && cmp.refresherHeight===0 });
      await touch('touchstart',100,200);
      await touch('touchmove',180,220);
      await touch('touchmove',180,380);
      await touch('touchend',180,380);
      checks.push({ name:'horizontal gesture cannot become refresh', pass:app.requests===0 });
      await touch('touchstart',100,200);
      await touch('touchmove',100,220);
      await touch('touchmove',100,340);
      await touch('touchend',100,340);
      checks.push({ name:'deliberate top pull refreshes once', pass:app.requests===1 && app.emotionRefreshing });
      app.emotionRefreshing = false;
      await Vue.nextTick();
      checks.push({ name:'completion removes refresh space', pass:cmp.refresherHeight===0 });
      return checks;
    });
    console.log(JSON.stringify(result, null, 2));
    assert.ok(result.every(r => r.pass));
    console.log('Main.vue template/script parse passed; installed app scroll-view interaction checks passed.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
