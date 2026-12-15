const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const compiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const report=compiler.parseComponent(read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue'));
const parent=compiler.parseComponent(read('pages/tabBar/main/Reminders/MedicationReminder.vue'));
for(const value of [report,parent])assert.deepEqual(compiler.compile(value.template.content).errors,[]);
const targetTag=parent.template.content.match(/<MedicationTargetFields\b[^>]*\/>/)[0];
const template=report.template.content.replace(/(<\/?)view(?=[\s>])/g,'$1div').replace(/(<\/?)text(?=[\s>])/g,'$1span');
const css=report.styles.map(s=>s.content.replace(/>view/g,'>div').replace(/ text(?=[\s.{])/g,' span')).join('\n');
const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
 .map(name=>read('pages/tabBar/main/Reminders/api/'+name+'.js').replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')).join('\n');
const cases=[
 [[150,95],[125,75],'降压反应良好','target'],[[160,100],[145,90],'有反应，但控制不足','high'],
 [[145,92],[138,88],'部分降压反应','high'],[[145,92],[144,91],'未观察到明显反应','high'],
 [[145,92],[155,100],'血压控制不佳','high'],[[120,75],[121,76],'血压维持良好','target'],
 [[120,75],[95,62],'注意下降过多','risk'],[[120,75],[88,58],'低血压风险','risk'],
 [[120,75],[140,90],'血压异常升高','high'],[[88,58],[85,55],'持续低血压风险','risk']];
const out=path.join(root,'.tmp/medication-ten-conclusions-preview');fs.mkdirSync(out,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900},deviceScaleFactor:2,timezoneId:'Asia/Shanghai'}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<html><head><meta charset="utf-8"><style>body{padding:16px;margin:0;background:#f1f7fd;font-family:"Microsoft YaHei",Arial,sans-serif}*{box-sizing:border-box}'+css+'</style></head><body><div id="app"></div></body></html>');
  await page.addScriptTag({content:fs.readFileSync('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js','utf8')});
  await page.addScriptTag({content:source});
  await page.evaluate(({script,template,messages,targetTag,cases})=>{
   window.getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
   Vue.config.productionTip=false;Vue.component('picker',{template:'<div><slot/></div>'});
   Vue.mixin({methods:{$t(key,args={}){return (messages[this.$root.locale][key]||key).replace(/\{([^}]+)\}/g,(_,k)=>String(args[k]));}}});
   const component=new Function(script.replace('export default','return'))();component.template=template;
   const item={id:'one',name:'test',enabled:true,times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
   window.setCase=(index,days=1)=>{
    const [pre,post]=cases[index],input={now:Date.parse('2026-11-27T23:00:00+08:00'),days,calendarWeek:true,
     plan:{medicationStatus:'taking',reminders:[item],versions:[{id:'v',medicationStatus:'taking',timezone:'Asia/Shanghai',startedAt:'2026-11-01T00:00:00+08:00',items:[item]}]},
     rows:[['11:30:00',pre],['14:00:00',post]].map(([time,[sbp,dbp]])=>({measuredAt:'2026-11-27T'+time+'+08:00',timezone:'Asia/Shanghai',source:'cuff',device_id:'cuff',sbp,dbp}))};
    preview.assessment=buildMedicationReportV5(input).observation_assessment;
   };
   const TargetProbe={template:'<div class="unexpected-target">Personal target</div>'};
   const EditorProbe={components:{MedicationTargetFields:TargetProbe},data:()=>({personalTarget:{sbp:130,dbp:80},saving:false,targetEdited:false}),
    template:'<div>'+targetTag+'<button class="save-probe">Save</button></div>'};
   window.preview=new Vue({el:'#app',components:{Report:component,EditorProbe},data:{locale:'zh-CN',assessment:null},
    template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><EditorProbe/><Report v-if="assessment" ref="report" :assessment="assessment"/></div>'});
  },{script:report.script.content,template,messages,targetTag,cases});
  assert.equal(await page.locator('.unexpected-target').count(),0);assert.equal(await page.locator('.save-probe').count(),1);
  for(const locale of ['zh-CN','en-US','ar','es'])for(let index=0;index<cases.length;index++){
   await page.evaluate(({index,locale})=>{preview.locale=locale;setCase(index);},{index,locale});await page.evaluate(()=>Vue.nextTick());
   const day=page.locator('.matrix-day');assert.ok((await day.getAttribute('class')).includes('day-'+cases[index][3]));
   assert.equal(await day.locator('.day-status-dot').count(),0);
   if(locale==='zh-CN')assert.equal(await page.locator('.matrix-verdict-title').innerText(),cases[index][2]);
   await day.click();assert.ok((await page.locator('.matrix-day-detail .effect-result').innerText()).length>0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   if(locale==='zh-CN'&&[0,1,6,9].includes(index))await page.screenshot({path:path.join(out,index+'-'+locale+'.png'),fullPage:true});
  }
  for(const days of [3,7]){
   await page.evaluate(days=>{preview.locale='zh-CN';setCase(9,days);},days);await page.evaluate(()=>Vue.nextTick());
   const day=page.locator('.matrix-day').nth(days===7?4:2);
   assert.equal(await day.locator('.day-effect').innerText(),'持续低血压风险');
   assert.ok((await day.getAttribute('class')).includes('day-risk'));
  }
  assert.deepEqual(errors,[]);console.log('Hidden target entry and retained Save verified; all ten conclusion labels/colors rendered in four locales, with persistent-low daily cards in 3/7-day reports.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
