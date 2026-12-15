const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const compiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const parsed=compiler.parseComponent(read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue'));
assert.deepEqual(compiler.compile(parsed.template.content).errors,[]);
const template=parsed.template.content.replace(/(<\/?)view(?=[\s>])/g,'$1div').replace(/(<\/?)text(?=[\s>])/g,'$1span');
const css=parsed.styles.map(s=>s.content.replace(/>view/g,'>div').replace(/ text(?=[\s.{])/g,' span')).join('\n');
const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
 .map(name=>read('pages/tabBar/main/Reminders/api/'+name+'.js').replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')).join('\n');
const output=path.join(root,'.tmp/medication-document-rules-preview');fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900},deviceScaleFactor:2,timezoneId:'Asia/Shanghai'});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<html><head><meta charset="utf-8"><style>body{padding:16px;margin:0;background:#f1f7fd;font-family:"Microsoft YaHei",Arial,sans-serif}*{box-sizing:border-box}'+css+'</style></head><body><div id="app"></div></body></html>');
  await page.addScriptTag({content:fs.readFileSync('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js','utf8')});
  await page.addScriptTag({content:source});
  await page.evaluate(({script,template,messages})=>{
   window.getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
   Vue.config.productionTip=false;Vue.component('picker',{template:'<div><slot/></div>'});
   Vue.mixin({methods:{$t(key,args={}){return (messages[this.$root.locale][key]||key).replace(/\{([^}]+)\}/g,(_,name)=>String(args[name]));}}});
   const component=new Function(script.replace('export default','return'))();component.template=template;
   const at=Date.parse('2026-11-27T10:15:00+08:00'),item={id:'med',name:'test',enabled:true,times:['10:15'],weekdays:[1,2,3,4,5,6,7]};
   const event={date:'2026-11-27',time:'10:15',at,scheduledAt:at,action:'completed',recordedOffsetMinutes:480,itemIds:['med']};
   window.fixture={now:Date.parse('2026-11-27T12:30:00+08:00'),days:7,calendarWeek:true,
    plan:{medicationStatus:'taking',reminders:[item],target:null,versions:[{id:'v',medicationStatus:'taking',timezone:'Asia/Shanghai',startedAt:'2026-11-01T00:00:00+08:00',items:[item]}]},
    history:[{...event,kind:'medication'}],bpHistory:[{...event,kind:'bp',itemIds:['bp']}],rows:[]};
   window.setScenario=mode=>{
    const row=(time,sbp,dbp)=>({measuredAt:'2026-11-27T'+time+'+08:00',timezone:'Asia/Shanghai',device_id:'cuff',source:'cuff',sbp,dbp});
    fixture.rows=mode==='paired'?[row('09:45:00',151,94),row('12:15:00',125,75)]:mode==='unpaired'?[row('10:16:00',118,79)]:[];
    if(mode==='paired')fixture.rows=[25,26,27].flatMap(day=>fixture.rows.map(value=>({...value,measuredAt:value.measuredAt.replace('11-27','11-'+day)})));
    preview.assessment=buildMedicationReportV5(fixture).observation_assessment;
   };
   window.preview=new Vue({el:'#app',components:{Report:component},data:{locale:'zh-CN',assessment:buildMedicationReportV5(fixture).observation_assessment},
    template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><Report ref="report" :assessment="assessment" /></div>'});
  },{script:parsed.script.content,template,messages});
  for(const days of [1,3,7])for(const mode of ['paired','unpaired','confirmation-only'])for(const locale of ['zh-CN','en-US','ar','es']){
   await page.evaluate(({mode,locale,days})=>{preview.locale=locale;fixture.days=days;setScenario(mode);},{mode,locale,days});await page.evaluate(()=>Vue.nextTick());
   assert.equal(await page.evaluate(()=>preview.assessment.today),'2026-11-27');
   const day=page.locator('.matrix-day').nth(days===7?4:days-1);assert.equal(await day.locator('.day-date').innerText(),'11-27');
   assert.ok(!(await day.getAttribute('class')).includes('day-upcoming'));
   assert.equal(await page.locator('.day-upcoming').count(),days===7?2:0);
   assert.equal(await page.evaluate(()=>preview.assessment.bpConfirmedCount),1);
   if(mode==='paired')assert.ok((await day.getAttribute('class')).includes('day-target'));
   else assert.equal(await day.locator('.day-status-dot').count(),3);
   assert.equal(await page.evaluate(()=>preview.assessment.target.source),'reference');
   assert.equal(await page.evaluate(()=>preview.assessment.groups[0]?.postTargetRate??null),mode==='paired'?1:null);
   if(mode==='unpaired'&&locale==='zh-CN')assert.ok((await page.locator('.matrix-overview').innerText()).includes('没有符合当前设置的用药时间配对血压'));
   if(mode==='paired'&&locale==='zh-CN')assert.ok((await page.locator('.matrix-verdict-title').innerText()).includes('降压反应良好'));
   await day.click();assert.match(await page.locator('.matrix-day-detail .matrix-title').innerText(),/^2026-11-27/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:path.join(output,days+'-'+mode+'-'+locale+'.png'),fullPage:true});
  }
  assert.deepEqual(errors,[]);console.log('Document rules: 1/3/7 days, default reference attainment, matrix conclusions, unmatched message, confirmation counts and four-language layouts passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
