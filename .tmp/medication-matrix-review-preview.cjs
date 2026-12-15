const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(f,'utf8');
const compiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const parsed=compiler.parseComponent(read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue'));
assert.deepEqual(compiler.compile(parsed.template.content).errors,[]);
const template=parsed.template.content.replace(/(<\/?)view(?=[\s>])/g,'$1div').replace(/(<\/?)text(?=[\s>])/g,'$1span');
const css=parsed.styles.map(s=>s.content.replace(/>view/g,'>div').replace(/ text(?=[\s.{])/g,' span')).join('\n');
const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
 .map(n=>read('pages/tabBar/main/Reminders/api/'+n+'.js').replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')).join('\n');
const output=path.resolve('.tmp/medication-matrix-review-preview');fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900},deviceScaleFactor:1,timezoneId:'Asia/Shanghai'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html><head><meta charset="utf-8"><style>body{padding:12px;margin:0;background:#f1f7fd;font-family:"Microsoft YaHei",Arial,sans-serif}*{box-sizing:border-box}'+css+'</style></head><body><div id="app"></div></body></html>');
  await page.addScriptTag({content:read('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js')});
  await page.addScriptTag({content:source});
  await page.evaluate(({script,template,messages})=>{
   window.getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
   Vue.component('picker',{template:'<div><slot/></div>'});
   Vue.mixin({methods:{$t(k,a={}){if(!messages[this.$root.locale][k])throw Error('Missing translation '+k);return messages[this.$root.locale][k].replace(/\{([^}]+)\}/g,(_,n)=>a[n]);}}});
   const component=new Function(script.replace('export default','return'))();component.template=template;
   window.scenario=(days,mode)=>{
    const item={id:'med',enabled:true,times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
    const input={days,now:Date.parse('2026-11-27T23:30:00+08:00'),plan:{medicationStatus:'taking',reminders:[item],target:{source:'doctor',confirmed:true,sbp:135,dbp:85},versions:[{id:'v',medicationStatus:'taking',timezone:'Asia/Shanghai',startedAt:'2026-11-01T00:00:00+08:00',items:[item]}]},history:[],rows:[]};
    const after=[[124,76],[128,78],[139,88],[130,80],[139,88],[132,82],[139,89]];
    for(let i=0;i<days;i++){
     const date='2026-11-'+(28-days+i),at=Date.parse(date+'T12:00:00+08:00');
     input.history.push({kind:'medication',date,time:'12:00',itemIds:['med'],action:mode==='unconfirmed'?'undone':'completed',at,confirmedAt:at});
     for(const [time,sbp,dbp]of[['11:30:00',151,94],['14:00:00',...after[i]],['11:45:00',122,77],['14:20:00',141,88],['05:00:00',195,125]]){
      if(mode==='incomplete'&&time==='11:30:00'||mode==='incomplete'&&time==='11:45:00')continue;
      input.rows.push({reading_id:date+time,measuredAt:date+'T'+time+'+08:00',timezone:'Asia/Shanghai',device_id:'cuff',source:'cuff',sbp,dbp});
     }
    }
    return buildMedicationReportV5(input).observation_assessment;
   };
   window.preview=new Vue({el:'#app',components:{Report:component},data:{locale:'zh-CN',assessment:scenario(1,'paired')},template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><Report ref="report" :assessment="assessment"/></div>'});
  },{script:parsed.script.content,template,messages});
  let count=0;
  for(const width of [320,390])for(const days of [1,3,7])for(const mode of ['paired','incomplete','unconfirmed'])for(const locale of ['zh-CN','en-US','ar','es']){
   await page.setViewportSize({width,height:900});
   await page.evaluate(({days,mode,locale})=>{preview.locale=locale;preview.assessment=scenario(days,mode);},{days,mode,locale});await page.evaluate(()=>Vue.nextTick());
   const state=await page.evaluate(()=>({rate:preview.$refs.report.group.postTargetRate,count:preview.$refs.report.group.measurementCount,paired:preview.$refs.report.group.pairedDays,summary:preview.$refs.report.postTargetSummary,risks:preview.assessment.risks.length}));
   assert.equal(state.count,mode==='paired'?days*2:mode==='incomplete'?days:0);assert.equal(state.paired,mode==='paired'?days:0);assert.equal(state.risks,0);
   const rate=days===7?4/7:days===3?2/3:1;
   assert.equal(await page.locator('.matrix-rate-summary .metric-value').innerText(),mode==='paired'?(rate*100).toFixed(1)+'%':'—');
   assert.ok((await page.locator('.matrix-rate-summary').innerText()).includes(state.summary));
   if(mode==='paired'){
    await page.locator('.matrix-day').first().click();
    assert.ok((await page.locator('.matrix-day-detail').innerText()).includes('11:30:00'));
    assert.ok((await page.locator('.matrix-day-detail').innerText()).includes('14:00:00'));
    assert.equal(await page.locator('.matrix-day .day-effect').count(),0);
   }
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+[width,days,mode,locale]);
   if(width===390&&locale==='zh-CN'||width===320&&locale==='ar'&&days===7&&mode==='paired')await page.screenshot({path:path.join(output,[width,days,mode,locale].join('-')+'.png'),fullPage:true});
   count++;
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({layouts:count,vueErrors:errors,output}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
