const fs=require('fs'),assert=require('node:assert/strict'),{spawn}=require('child_process');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1112-611-0_26.1112.611.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
(async()=>{const server=spawn(process.execPath,['.tmp/v3-health-preview.cjs'],{windowsHide:true});let browser;try {
 await new Promise((resolve,reject)=>{server.stdout.on('data',d=>{if(String(d).includes('Reminder preview:'))resolve()});server.stderr.on('data',d=>reject(Error(String(d))));server.on('error',reject)});
 browser=await chromium.launch({channel:'chrome',headless:true});const errors=[];
 for(const lang of ['zh-CN','en-US'])for(const width of [320,390]){
  const tab=await browser.newPage({viewport:{width,height:844}});tab.on('pageerror',e=>{errors.push(e.message);console.log('BROWSER ERROR',e.message)});
  await tab.goto(`http://127.0.0.1:4186/preview?mode=medication&state=report&lang=${lang}`);
  await tab.waitForFunction(()=>globalThis.page && page.loaded && page.$children.some(c=>c.report));
  assert.equal(await tab.locator('.drug-fields').count(),1);assert.equal(await tab.locator('.v3-reading').count(),1);await tab.evaluate(()=>page.analysisSettings.days=7);await tab.waitForFunction(()=>page.$children.some(c=>c.report&&c.report.window.days===7));assert.equal(await tab.locator('.v3-reading').count(),7);
  const overflow=await tab.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,missing:[...document.querySelectorAll('input')].filter(el=>el.offsetWidth<30).length}));
  assert.ok(overflow.scroll<=width+1,JSON.stringify(overflow));
  await tab.screenshot({path:`.tmp/v3-medication-${lang}-${width}.png`,fullPage:true});
  await tab.goto(`http://127.0.0.1:4186/preview?mode=overview&state=both&lang=${lang}`);await tab.locator('.profile-entry').click();await tab.locator('.profile-dialog').waitFor();
  assert.equal(await tab.locator('.profile-dialog input').count(),4);await tab.screenshot({path:`.tmp/v3-profile-${lang}-${width}.png`});
  await tab.locator('.profile-dialog input').first().fill('Edited name');await tab.locator('.profile-save').click();await tab.waitForFunction(()=>globalThis.profileSaved);
  assert.equal(await tab.evaluate(()=>profileSaved.nickName),'Edited name');await tab.close();console.log('UI',lang,width,'passed');
 }
 const tab=await browser.newPage({viewport:{width:390,height:844}});tab.on('pageerror',e=>errors.push(e.message));
 await tab.goto('http://127.0.0.1:4186/preview?mode=card&state=empty');await tab.locator('.today-heading').click();await tab.locator('.profile-dialog').waitFor();
 const inputs=tab.locator('.profile-dialog input');for(const [i,v]of ['Test','36','170','65'].entries())await inputs.nth(i).fill(v);
 await tab.locator('.profile-save').click();await tab.waitForURL(/mode=overview/);console.log('Home required profile save/navigation passed');
 assert.deepEqual(errors,[]);
}finally{if(browser)await browser.close();server.kill();}})().catch(e=>{console.error(e);process.exitCode=1});
