const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const compiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const c=compiler.parseComponent(fs.readFileSync('pages/tabBar/main/MeasurementTimezoneConfirm.vue','utf8'));
const messages=vm.runInNewContext(fs.readFileSync('pages/api/language.js','utf8').replace('export default','(')+')');
const template=c.template.content.replace(/(<\/?)view(?=[\s>])/g,'$1div').replace(/(<\/?)text(?=[\s>])/g,'$1span').replace(/(<\/?)scroll-view(?=[\s>])/g,'$1div').replace(/@tap/g,'@click');
const out=path.resolve('.tmp/history-dialog-style-preview');fs.mkdirSync(out,{recursive:true});
(async()=>{const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
try{for(const [width,height] of [[390,850],[320,850],[320,640]]){
const page=await browser.newPage({viewport:{width,height},timezoneId:'Asia/Shanghai'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
const css=c.styles[0].content.replace(/([\d.]+)rpx/g,(_,v)=>(Number(v)*width/750)+'px');
await page.setContent('<meta charset="utf-8"><style>*{box-sizing:border-box}body{margin:0;font-family:Arial,"Microsoft YaHei",sans-serif}button{border:0;cursor:pointer}button[disabled]{opacity:.4}button[size=mini]{padding:7px 9px}span{display:inline-block}.zone-content{overflow:auto}.zone-record input{flex-shrink:0;width:20px;height:20px;margin:0}.zone-range select{max-width:100px}'+css+'</style><div id="app"></div>');
await page.addScriptTag({content:fs.readFileSync('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js','utf8')});
await page.evaluate(({script,template,messages})=>{
window.getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;window.measurementClock=zone=>({offset:()=>zone==='Asia/Shanghai'?480:-480});
window.uni={getStorageSync:k=>k==='userid'?'user':'token',$on(){},$off(){}};
Vue.config.productionTip=false;
Vue.component('picker',{props:['range','value'],template:'<div><slot/><select :value="value" @change="$emit(\'change\',{detail:{value:$event.target.value}})"><option v-for="(label,i) in range" :value="i">{{label}}</option></select></div>'});
Vue.component('checkbox',{props:['checked'],template:'<input type="checkbox" :checked="checked" style="pointer-events:none" />'});
Vue.mixin({methods:{$t(k,a={}){return (messages[this.$root.locale][k]||k).replace(/\{([^}]+)\}/g,(_,n)=>String(a[n]));}}});
const component=new Function(script.replace(/^import .*$/gm,'').replace('export default','return'))();component.template=template;
window.preview=new Vue({el:'#app',components:{Zone:component},data:{locale:'zh-CN'},template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><Zone ref="zone" :active="true" base-url="api" /></div>'});
window.openFixture=locale=>{preview.locale=locale;const p=preview.$refs.zone;p.cancelAll();const rows=Array.from({length:10},(_,i)=>({selectionId:'row'+i,deviceSn:'300001CABF514F1468',rawTime:'2026-11-27 '+String(i+8).padStart(2,'0')+':05:02',slaveData:{highPressure:120+i,lowPressure:80,heartrate:70},timezoneTimes:{'Asia/Shanghai':{time:1},'America/Los_Angeles':{time:2}}}));p.request(rows,[{kind:'current',zone:'Asia/Shanghai'},{kind:'previous',zone:'America/Los_Angeles'}]).then(a=>window.assignments=a);};
},{script:c.script.content,template,messages});
for(const locale of ['zh-CN','en-US','ar','es']){
await page.evaluate(l=>openFixture(l),locale);await page.evaluate(()=>Vue.nextTick());
await page.locator('.zone-option').nth(1).click();
await page.locator('.zone-tools button').nth(1).click();assert.equal(await page.locator('.zone-range').count(),1);await page.evaluate(()=>{const p=preview.$refs.zone;p.rangeStart=0;p.rangeEnd=4;p.checkRange();});assert.equal(await page.locator('.zone-range').count(),0);await page.evaluate(()=>Vue.nextTick());
assert.equal(await page.evaluate(()=>preview.$refs.zone.checkedIds.length),5);
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.ok(await page.locator('.zone-dialog').evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),'dialog exceeds viewport');
await page.screenshot({path:path.join(out,locale+'-'+width+'-top.png')});
await page.locator('.zone-record').nth(4).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(out,locale+'-'+width+'-records.png')});
await page.locator('.zone-submit').click();await page.evaluate(()=>Vue.nextTick());
assert.deepEqual(await page.evaluate(()=>Object.values(assignments)),Array.from({length:10},(_,i)=>i<5?'America/Los_Angeles':'Asia/Shanghai'));
await page.evaluate(l=>openFixture(l),locale);await page.evaluate(()=>Vue.nextTick());
await page.locator('.zone-cancel').click();await page.evaluate(()=>Vue.nextTick());
assert.deepEqual(await page.evaluate(()=>Object.values(assignments)),Array(10).fill('Asia/Shanghai'));
}
await page.evaluate(()=>{preview.locale='zh-CN';const p=preview.$refs.zone;p.cancelAll();p.request([
{selectionId:'a',rawTime:'2026-11-29 22:33:55',slaveData:{highPressure:124,lowPressure:81,heartrate:70}},
{selectionId:'b',rawTime:'2026-11-29 22:42:37',slaveData:{highPressure:119,lowPressure:72,heartrate:83}}],
[{kind:'current',zone:'Asia/Shanghai'},{kind:'previous',zone:'America/Los_Angeles'}]);p.select('Asia/Shanghai');});
await page.evaluate(()=>Vue.nextTick());await page.screenshot({path:path.join(out,'reference-'+width+'.png')});
assert.deepEqual(errors,[]);await page.close();}

console.log('12 layouts passed: 320/390px and compact height, Chinese/English/Arabic/Spanish, range 5+5, submit and cancel-to-current. Screenshots: '+out);
}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
