const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1110-778-0_26.1110.778.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');

(async () => {
  const server = spawn(process.execPath, ['.tmp/health-reminder-preview.cjs'], { windowsHide: true });
  let browser;
  try {
    await new Promise((resolve, reject) => {
      server.stdout.on('data', chunk => { if (String(chunk).includes('Reminder preview:')) resolve(); });
      server.stderr.on('data', chunk => reject(new Error(String(chunk))));
      server.on('error', reject);
      server.on('exit', code => reject(new Error('Preview exited: ' + code)));
    });
    browser = await chromium.launch({ channel: 'chrome', headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const mode of ['bp', 'overview', 'medication', 'card']) {
      await page.goto(`http://127.0.0.1:4182/preview?mode=${mode}&state=both&lang=zh-CN`);
      await page.waitForFunction(() => [...document.images].length > 0 && [...document.images].every(img => img.complete && img.naturalWidth > 0));
      const images = await page.locator('img').evaluateAll(list => list.map(img => ({ src: img.getAttribute('src'), width: img.naturalWidth, height: img.naturalHeight })));
      assert.ok(images.every(img => img.src.endsWith('.jpg')));
      console.log(mode, JSON.stringify(images));
      await page.screenshot({ path: `.tmp/reminder-jpg-${mode}.jpg`, fullPage: true });
    }
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
