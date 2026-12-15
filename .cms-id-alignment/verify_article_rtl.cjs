const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const sdk = 'D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules';
const runtime = fs.readFileSync(path.join(sdk, '@dcloudio/uni-app-plus/dist/view.umd.js'), 'utf8');
const parserModule = runtime.slice(runtime.indexOf('/* 73 */'), runtime.indexOf('/* 74 */'));
const htmlParser = parserModule.slice(parserModule.indexOf('var startTag ='), parserModule.lastIndexOf('/***/ })'));
const htmlNodes = runtime.slice(runtime.indexOf('function removeDOCTYPE(html)'), runtime.indexOf('// EXTERNAL MODULE: ./src/shared/index.js', runtime.indexOf('function removeDOCTYPE(html)')));
const nodesStart = runtime.indexOf('// CONCATENATED MODULE: ./src/core/view/components/rich-text/nodes-parser.js');
const nodesParser = runtime.slice(runtime.indexOf('var TAGS =', nodesStart), runtime.indexOf('// CONCATENATED MODULE:', nodesStart + 30));
assert.ok(htmlParser.length > 1000 && htmlNodes.length > 1000 && nodesParser.length > 1000);
const parserScript = htmlParser + '\nvar html_parser = {a: HTMLParser};\n' + htmlNodes +
  '\nvar shared = { g: (obj, key) => Object.prototype.hasOwnProperty.call(obj, key), i: obj => !!obj && Object.prototype.toString.call(obj) === "[object Object]" };\n' +
  'var get_real_path = { a: value => value };\n' + nodesParser;
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const format = vm.runInNewContext(read('pages/api/appLocale.js').replace(/export /g, '') +
  read('pages/api/articleContent.js').replace(/^import .*\r?\n/gm, '').replace(/export /g, '') + ';formatLocalizedArticleContent');
const compiler = require(path.join(sdk, 'vue-template-compiler'));
const pages = ['pages/service/Usage_agreement.vue', 'pages/service/Service_Agreement.vue', 'pages/tabBar/my/Text_content.vue'];
for (const file of pages) {
  const parsed = compiler.parseComponent(read(file));
  assert.deepEqual(compiler.compile(parsed.template.content).errors, [], file);
}
const article = JSON.parse(fs.readFileSync(path.join(__dirname, 'after/production-1177.json'), 'utf8'));
const output = path.join(__dirname, 'article-rtl-check');
fs.mkdirSync(output, { recursive: true });
const css = compiler.parseComponent(read(pages[0])).styles[0].content.replace(/:deep\(([^)]+)\)/g, '$1');
const documents = {};
for (const [name, content] of [['before', article.content], ['after', format(article.content, 'ar')]]) {
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<style>body{margin:0;font-family:sans-serif} uni-rich-text{display:block}' + css + '</style></head><body>' +
    '<div class="agreement-detail-page"><div class="article-title">' + article.title + '</div>' +
    '<div class="article-content"><uni-rich-text><div id="content"></div></uni-rich-text></div></div>' +
    '<script>' + parserScript + '\nparseNodes(parseHtml(' + JSON.stringify(content) + '), document.getElementById("content"), "", false);</script></body></html>';
  documents[name] = path.join(output, name + '.html');
  fs.writeFileSync(documents[name], html);
}
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-extensions', '--disable-component-update',
  '--user-data-dir=' + fs.mkdtempSync(path.join(os.tmpdir(), 'jakob-article-rtl-')), 'about:blank'
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let ws;
const stop = setTimeout(() => { browser.kill(); if (ws) ws.close(); console.error('Rendering timed out'); process.exit(1); }, 55000);
(async () => {
  const endpoint = await new Promise((resolve, reject) => {
    let stderr = '';
    browser.stderr.on('data', data => {
      stderr += data;
      const match = stderr.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    browser.on('error', reject);
    browser.on('exit', code => reject(new Error('Browser exited: ' + code)));
  });
  ws = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const message = JSON.parse(event.data), task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    message.error ? task.reject(new Error(JSON.stringify(message.error))) : task.resolve(message.result);
  };
  const call = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const target = await call('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await call('Target.attachToTarget', { targetId: target.targetId, flatten: true });
  const page = (method, params) => call(method, params, sessionId);
  await page('Page.enable');
  await page('Runtime.enable');
  const results = [];
  for (const name of ['before', 'after']) for (const width of name === 'before' ? [360] : [320, 360, 393, 430]) {
    await page('Emulation.setDeviceMetricsOverride', { width, height: 800, mobile: true, deviceScaleFactor: 1 });
    await page('Page.navigate', { url: pathToFileURL(documents[name]).href });
    for (let i = 0; i < 100; i++) {
      const ready = await page('Runtime.evaluate', { expression: 'document.readyState === "complete" && document.querySelectorAll("#content p").length > 5', returnByValue: true });
      if (ready.result.value) break;
      if (i === 99) throw new Error('SDK rich-text renderer did not finish');
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    const result = await page('Runtime.evaluate', { expression: `(() => {
      const content = document.getElementById('content');
      const blocks = [...content.querySelectorAll('p,h1,h2,h3')].filter(el => el.textContent.trim());
      const heading = content.querySelector('h2,h3');
      let min = Infinity, max = -Infinity;
      const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.textContent.trim()) continue;
        const range = document.createRange(); range.selectNodeContents(node);
        for (const rect of range.getClientRects()) { min = Math.min(min, rect.left); max = Math.max(max, rect.right); }
      }
      heading.scrollIntoView();
      return { blocks: blocks.length, rightAligned: blocks.filter(el => getComputedStyle(el).textAlign === 'right').length,
        rtl: blocks.filter(el => getComputedStyle(el).direction === 'rtl').length,
        titleAlign: getComputedStyle(document.querySelector('.article-title')).textAlign,
        width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth, textLeft: min, textRight: max,
        text: content.textContent };
    })()`, returnByValue: true });
    const value = result.result.value;
    if (name === 'before') assert.equal(value.rightAligned, 0);
    else {
      assert.equal(value.rightAligned, value.blocks);
      assert.equal(value.rtl, value.blocks);
      assert.equal(value.titleAlign, 'center');
      assert.equal(value.text, results[0].text);
      assert.equal(value.width, width);
      assert.ok(value.scrollWidth <= width && value.textLeft >= 0 && value.textRight <= width);
    }
    if (width === 360) {
      const shot = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(output, name + '.png'), Buffer.from(shot.data, 'base64'));
    }
    results.push({ name, ...value });
  }
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results.map(({ text, ...value }) => value), null, 2));
  console.log(JSON.stringify({ vueTemplatesCompiled: pages.length, sdkRichTextChecksPassed: 4, beforeRightAligned: results[0].rightAligned, afterRightAligned: results[1].rightAligned, blocks: results[1].blocks, textUnchanged: true }));
  await call('Browser.close');
})().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(() => {
  clearTimeout(stop); if (ws) ws.close(); browser.kill();
});
