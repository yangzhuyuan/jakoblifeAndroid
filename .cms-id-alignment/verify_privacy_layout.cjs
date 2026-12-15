const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const project = path.resolve(__dirname, '..');
const files = ['androidPrivacy_ar.html', 'androidPrivacy_es.html', 'androidPrivacy1_ar.html', 'androidPrivacy1_es.html'];
const beforeDir = path.join(__dirname, 'privacy-reader-before');
const outputDir = path.join(__dirname, 'privacy-layout-check');
fs.mkdirSync(outputDir, { recursive: true });
const protectedHashes = JSON.parse(fs.readFileSync(path.join(beforeDir, 'protected-hashes.json')));
for (const [file, expected] of Object.entries(protectedHashes)) {
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(project, file))).digest('hex'), expected, file);
}
for (const file of files) {
  const old = fs.readFileSync(path.join(beforeDir, file), 'utf8');
  const current = fs.readFileSync(path.join(project, 'static/htmls', file), 'utf8');
  assert.equal(current.match(/<script[^>]*>[\s\S]*?<\/script>/)[0], old.match(/<script[^>]*>[\s\S]*?<\/script>/)[0], 'request code unchanged: ' + file);
  assert.equal(current.match(/<body>[\s\S]*?<\/body>/)[0], old.match(/<body>[\s\S]*?<\/body>/)[0], 'body unchanged: ' + file);
}

const articles = Object.fromEntries([1174, 1175, 1176, 1177].map(id => [id,
  JSON.parse(fs.readFileSync(path.join(__dirname, 'after', 'production-' + id + '.json'), 'utf8'))]));
// Replay the actual CMS responses locally so rendering checks do not depend on network/CORS.
const fixtureScript = `(function() {
  var articles = ${JSON.stringify(articles)};
  window.XMLHttpRequest = function() {};
  XMLHttpRequest.prototype.open = function(method, url) { this.url = url; };
  XMLHttpRequest.prototype.setRequestHeader = function() {};
  XMLHttpRequest.prototype.send = function() {
    var id = this.url.match(/articleId=(\\d+)/)[1];
    this.status = 200;
    this.readyState = 4;
    this.responseText = JSON.stringify({ code: 200, data: articles[id] });
    this.onreadystatechange();
  };
})();`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'jakob-privacy-layout-'));
const browser = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
  '--disable-background-networking', '--disable-extensions', '--disable-component-update',
  '--user-data-dir=' + profile, 'about:blank'
], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let ws;
const stop = setTimeout(() => { browser.kill(); process.exitCode = 1; }, 55000);

(async () => {
  const endpoint = await new Promise((resolve, reject) => {
    let stderr = '';
    browser.stderr.on('data', chunk => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) resolve(match[1]);
    });
    browser.on('error', reject);
    browser.on('exit', code => reject(new Error('Headless browser exited: ' + code)));
  });
  ws = new WebSocket(endpoint);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    const task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    if (message.error) task.reject(new Error(JSON.stringify(message.error)));
    else task.resolve(message.result);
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
  await page('Page.addScriptToEvaluateOnNewDocument', { source: fixtureScript });

  async function measure(filePath, width, screenshotName) {
    await page('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: true });
    await page('Page.navigate', { url: pathToFileURL(filePath).href });
    for (let i = 0; i < 100; i++) {
      const loaded = await page('Runtime.evaluate', { expression: "document.readyState === 'complete' && !!document.getElementById('content') && document.getElementById('content').textContent.length > 1000", returnByValue: true });
      if (loaded.result.value) break;
      await new Promise(resolve => setTimeout(resolve, 30));
      if (i === 99) throw new Error('Page content did not render: ' + filePath);
    }
    // The reported native WebView opens at full scale instead of zooming a desktop-width page out.
    await page('Emulation.setPageScaleFactor', { pageScaleFactor: 1 });
    const measured = await page('Runtime.evaluate', {
      expression: `(() => {
        const title = document.querySelector('h1').getBoundingClientRect();
        const content = document.getElementById('content').getBoundingClientRect();
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node, min = Infinity, max = -Infinity;
        while ((node = walker.nextNode())) {
          if (!node.textContent.trim() || node.parentElement.closest('script, style')) continue;
          const range = document.createRange(); range.selectNodeContents(node);
          for (const rect of range.getClientRects()) { min = Math.min(min, rect.left); max = Math.max(max, rect.right); }
        }
        return { clientWidth: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth,
          visualWidth: visualViewport.width, scale: visualViewport.scale, scrollX,
          title: { left: title.left, right: title.right, top: title.top }, content: { left: content.left, right: content.right, top: content.top },
          textLeft: min, textRight: max, direction: getComputedStyle(document.documentElement).direction,
          characters: document.getElementById('content').textContent.length };
      })()`, returnByValue: true
    });
    if (screenshotName) {
      const shot = await page('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      fs.writeFileSync(path.join(outputDir, screenshotName), Buffer.from(shot.data, 'base64'));
    }
    return measured.result.value;
  }

  const before = await measure(path.join(beforeDir, files[0]), 360, 'ar-privacy-before.png');
  assert.ok(before.clientWidth > 360 || before.textRight > 361 || before.textLeft < -1, 'Old page should reproduce an oversized mobile layout');
  const rows = [];
  for (const file of files) for (const width of [320, 360, 393, 430]) {
    const result = await measure(path.join(project, 'static/htmls', file), width, width === 360 ? file.replace('.html', '.png') : null);
    assert.equal(result.clientWidth, width, file + ' viewport');
    assert.ok(result.scrollWidth <= width + 1, file + ' document width');
    assert.ok(result.textLeft >= -1 && result.textRight <= width + 1, file + ' all text fits');
    assert.ok(result.title.top >= 0 && result.title.top < 100, file + ' title visible immediately');
    assert.ok(result.content.top < 300, file + ' body starts on first screen');
    assert.equal(result.scrollX, 0, file + ' no initial horizontal scroll');
    assert.equal(result.direction, file.endsWith('_ar.html') ? 'rtl' : 'ltr');
    rows.push({ file, width, ...result });
  }
  fs.writeFileSync(path.join(outputDir, 'results.json'), JSON.stringify({ before, checks: rows, protectedFilesUnchanged: Object.keys(protectedHashes) }, null, 2));
  console.log(JSON.stringify({ before, mobileLayoutChecksPassed: rows.length, protectedFilesUnchanged: Object.keys(protectedHashes).length, requestAndBodyUnchanged: files.length }, null, 2));
  await call('Browser.close');
})().catch(error => { console.error(error.message); process.exitCode = 1; }).finally(() => {
  clearTimeout(stop);
  if (ws) ws.close();
  browser.kill();
});
