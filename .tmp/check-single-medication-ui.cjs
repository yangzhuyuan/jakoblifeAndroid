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
    const tab = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const errors = [];
    tab.on('pageerror', error => errors.push(error.message));
    for (const lang of ['zh-CN', 'en-US']) {
      await tab.goto(`http://127.0.0.1:4182/preview?mode=medication&state=both&lang=${lang}`);
      await tab.locator('.medicine-fields').first().waitFor();
      assert.equal(await tab.locator('.medication-group').count(), 1);
      assert.equal(await tab.locator('.medicine-row').count(), 3);
      assert.equal(await tab.locator('.medicine-row input').count(), 1);
      assert.equal(await tab.locator('.add-button,.delete-button').count(), 0);
      await tab.locator('.medicine-row').first().click();
      assert.equal(await tab.locator('.time-chip').count(), 1);
      assert.equal(await tab.locator('.add-time,.remove-time').count(), 0);
      await tab.locator('.medicine-row').first().click();
      await tab.screenshot({ path: `.tmp/single-medication-${lang}.jpg`, fullPage: true });
      await tab.goto(`http://127.0.0.1:4182/preview?mode=overview&state=both&lang=${lang}`);
      await tab.locator('.plan-row').first().waitFor();
      const setClock = (hour, minute) => tab.evaluate(([h,m]) => {
        clearTimeout(globalThis.page._healthClock);
        const date = new Date(); date.setHours(h,m,0,0); globalThis.page.healthNow=date.getTime();
        return globalThis.page.$nextTick();
      }, [hour,minute]);
      const labels = () => tab.locator('.plan-label').allTextContents();
      await setClock(7,0);
      assert.deepEqual((await labels()).map(x=>x.trim()), lang==='zh-CN'?['测量血压','服用降压药','测量血压']:['Measure BP','Take BP medication','Measure BP']);
      await setClock(9,1);
      assert.deepEqual((await labels()).map(x=>x.trim()), lang==='zh-CN'?['未测量','未服药','测量血压']:['Not measured','Not taken','Measure BP']);
      await tab.locator('.plan-row').nth(1).locator('.check-hit').click();
      await tab.waitForFunction(() => globalThis.page.healthIsChecked(globalThis.page.healthUpcoming[1]));
      await setClock(9,1);
      assert.equal((await labels())[1].trim(), lang==='zh-CN'?'已服药':'Taken');
      await tab.locator('.plan-row').first().locator('.check-hit').click();
      await tab.waitForFunction(() => globalThis.page.healthIsChecked(globalThis.page.healthUpcoming[0]));
      await setClock(9,1);
      assert.equal((await labels())[0].trim(), lang==='zh-CN'?'已测量':'Measured');
      await tab.screenshot({ path: `.tmp/single-reminder-plan-${lang}.jpg`, fullPage: true });
      console.log(lang + ': one medication/time; no name/add fields; pending, overdue and checked labels verified');
    }
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
