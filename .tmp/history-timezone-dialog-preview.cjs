const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = 'D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/';
const compiler = require(root + 'vue-template-compiler');
const {chromium} = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const source = fs.readFileSync('pages/tabBar/main/MeasurementTimezoneConfirm.vue','utf8'), parsed = compiler.parseComponent(source);
const template = parsed.template.content.replace(/(<\/?)(view|scroll-view)(?=[\s>])/g,'$1div').replace(/<checkbox/g,'<input type="checkbox"').replace(/@tap/g,'@click');
const script = parsed.script.content.replace(/^import .*$/gm,'').replace('export default','return');
const css = parsed.styles[0].content.replace(/([\d.]+)rpx/g,(_,n)=>Number(n)/7.5+'vw');
const messages = vm.runInNewContext(fs.readFileSync('pages/api/language.js','utf8').replace('export default','(')+')');
const out=path.resolve('.tmp/history-timezone-dialog-preview');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try {
  for(const locale of ['zh-CN','en-US','ar','es']) for(const width of [320,390]) {
   const page=await browser.newPage({viewport:{width,height:width===320?640:844}});
   await page.setContent('<meta charset="utf-8"><style>body{margin:0;font-family:Arial,"Microsoft YaHei",sans-serif;background:#f7f9fc}button{cursor:pointer}'+css+'.zone-content{overflow-y:auto}.zone-record input{margin:0}</style><div id="app"></div>');
   await page.addScriptTag({content:fs.readFileSync(root+'vue/dist/vue.js','utf8')});
   await page.evaluate(({template,script,messages})=>{
    window.uni={getStorageSync:k=>k==='userid'?'user':'token',$on(){},$off(){}};
    window.getDeviceTimeZone=()=>'Asia/Shanghai';window.measurementClock=zone=>({offset:()=>zone==='Asia/Shanghai'?480:-480});
    const def=new Function(script)();
    def.methods.$t=function(key,args={}){return (messages[key]||key).replace(/\{(\w+)\}/g,(_,name)=>args[name]??'');};
    window.dialog=new Vue({...def,propsData:{active:true,baseUrl:'api'},template}).$mount('#app');
    const rows=Array.from({length:10},(_,i)=>({selectionId:String(i),deviceSn:'watch',rawTime:'2026-12-01 '+String(8+i).padStart(2,'0')+':15:30',slaveData:{highPressure:120+i,lowPressure:80,heartrate:70},timezoneTimes:{'Asia/Shanghai':{time:1},'America/Los_Angeles':{time:2}}}));
    dialog.request(rows,[{kind:'current',zone:'Asia/Shanghai'},{kind:'previous',zone:'America/Los_Angeles'}]).then(result=>window.answer=result);
   },{template,script,messages:messages[locale]});
   await page.waitForSelector('.zone-dialog');
   assert.deepEqual(await page.evaluate(()=>[dialog.selected,dialog.checkedIds.length]),['Asia/Shanghai',0]);
   await page.mouse.click(1,1);assert.equal(await page.evaluate(()=>dialog.opened),true);
   assert.equal(await page.locator('.zone-later').count(),0);
   await page.locator('.zone-option').nth(1).click();
   await page.locator('.zone-tools button').nth(1).click();
   await page.locator('.zone-record').nth(0).click();
   assert.equal(await page.evaluate(()=>dialog.checkedIds.length),0);
   await page.locator('.zone-record').nth(4).click();
   assert.equal(await page.evaluate(()=>dialog.checkedIds.length),5);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(locale==='zh-CN'&&width===390){await page.evaluate(()=>document.querySelector('.zone-content').scrollTop=0);await page.screenshot({path:path.join(out,'zh-CN-390.png')});}
   await page.locator('.zone-submit').click();
   await page.waitForFunction(()=>!!window.answer);
   const answer=await page.evaluate(()=>window.answer);
   for(let i=0;i<10;i++)assert.equal(answer[String(i)],i<5?'America/Los_Angeles':'Asia/Shanghai');
   await page.close();
  }
  console.log('8 viewport/language previews passed: default current zone, empty checks, endpoint range selection, outside clicks, and per-row assignments.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
