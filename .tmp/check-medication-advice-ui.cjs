const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1110-778-0_26.1110.778.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
(async () => {
  const server=spawn(process.execPath,['.tmp/health-reminder-preview.cjs'],{windowsHide:true});let browser;
  try {
    await new Promise((resolve,reject)=>{server.stdout.on('data',chunk=>{if(String(chunk).includes('Reminder preview:'))resolve()});server.stderr.on('data',chunk=>reject(Error(String(chunk))));server.on('error',reject)});
    browser=await chromium.launch({channel:'chrome',headless:true});
    const tab=await browser.newPage();const errors=[];tab.on('pageerror',error=>errors.push(error.message));
    for(const lang of ['zh-CN','en-US'])for(const state of ['report','both','empty']){
      await tab.goto(`http://127.0.0.1:4182/preview?mode=medication&state=${state}&lang=${lang}`);
      await tab.waitForFunction(()=>globalThis.page.loaded&&globalThis.page.analysisLoaded);
      await tab.evaluate(()=>{globalThis.advice=[];uni.showModal=options=>advice.push(options)});
      await tab.locator('.save-button').click();
      await tab.waitForFunction(()=>!globalThis.page.saving&&!globalThis.page._healthSaving);
      const result=await tab.evaluate(()=>({advice,expected:page.hrt('medicationBPAdvice')}));
      assert.equal(result.advice.length,state==='report'?1:0);
      if(state==='report'){assert.equal(result.advice[0].content,result.expected);assert.equal(result.advice[0].showCancel,false);}
      console.log(lang,state,'save/advice verified');
    }
    assert.deepEqual(errors,[]);
  }finally{if(browser)await browser.close();server.kill();}
})().catch(error=>{console.error(error);process.exitCode=1});
