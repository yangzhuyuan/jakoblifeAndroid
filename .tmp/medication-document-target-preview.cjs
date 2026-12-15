const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const compiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const apiRoot='pages/tabBar/main/Reminders/api/',componentRoot='pages/tabBar/main/Reminders/components/';
const parsed=['MedicationTargetFields','MedicationObservationAssessment'].map(name=>compiler.parseComponent(read(componentRoot+name+'.vue')));
for(const value of [...parsed,compiler.parseComponent(read('pages/tabBar/main/Reminders/MedicationReminder.vue'))])assert.deepEqual(compiler.compile(value.template.content).errors,[]);
const template=value=>value.template.content.replace(/(<\/?)view(?=[\s>])/g,'$1div').replace(/(<\/?)text(?=[\s>])/g,'$1span').replace(/<input\b/g,'<uni-input').replace(/<switch\b/g,'<uni-switch');
const css=parsed.flatMap(value=>value.styles.map(s=>s.content.replace(/>view/g,'>div').replace(/ text(?=[\s.{:#])/g,' span').replace(/ input(?=[\s.{:])/g,' input'))).join('\n');
const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'].map(name=>read(apiRoot+name+'.js').replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')).join('\n');
const storeSource=read(apiRoot+'medicationReminder.js').replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'');
const output=path.join(root,'.tmp/medication-document-target-preview');fs.mkdirSync(output,{recursive:true});
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:900},deviceScaleFactor:2,timezoneId:'Asia/Shanghai'}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.setContent('<html><head><meta charset="utf-8"><style>body{padding:16px;margin:0;background:#f1f7fd;font-family:"Microsoft YaHei",Arial,sans-serif}*{box-sizing:border-box}button.save{width:100%;border:0;border-radius:20px;padding:14px;background:#008cff;color:white;font-size:20px}.target-heading input{width:42px;height:26px}.target-confirm input{width:20px;height:20px}uni-input{display:contents}.error{color:#aa3333}'+css+'</style></head><body><div id="app"></div></body></html>');
  await page.addScriptTag({content:fs.readFileSync('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js','utf8')});
  await page.addScriptTag({content:source});
  await page.evaluate(({scripts,templates,messages,storeSource})=>{
   window.getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
   Vue.config.productionTip=false;
   Vue.component('picker',{template:'<div><slot/></div>'});
   Vue.component('uni-switch',{props:['checked','disabled'],template:'<input type="checkbox" role="switch" :checked="checked" :disabled="disabled" @change="$emit(\'change\',{detail:{value:$event.target.checked}})" />'});
   Vue.component('checkbox',{props:['checked','disabled','value'],template:'<input type="checkbox" :checked="checked" :disabled="disabled" :value="value" />'});
   Vue.component('checkbox-group',{template:'<div @change="$emit(\'change\',{detail:{value:$event.target.checked?[\'confirmed\']:[]}})"><slot/></div>'});
   Vue.component('uni-input',{props:['value','disabled','placeholder','ariaLabel','maxlength'],template:'<input type="text" :value="value" :disabled="disabled" :placeholder="placeholder" :maxlength="maxlength" :aria-label="ariaLabel" @input="$emit(\'input\',{detail:{value:$event.target.value}})" />'});
   Vue.mixin({methods:{$t(key,args={}){return (messages[this.$root.locale][key]||key).replace(/\{([^}]+)\}/g,(_,name)=>String(args[name]));}}});
   const components=scripts.map((script,i)=>{const value=new Function(script.replace('export default','return'))();value.template=templates[i];return value;});
   const at=Date.parse('2026-11-27T12:00:00+08:00'),item={id:'one',name:'test',dose:'1',note:'',enabled:true,sound:'system',times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
   const signature=JSON.stringify({medicationStatus:'taking',confirmedAllDrugs:false,items:[{id:item.id,name:item.name,dose:item.dose,times:item.times,weekdays:item.weekdays}]});
   window.fixture={now:Date.parse('2026-11-27T16:00:00+08:00'),days:3,plan:{version:1,medicationStatus:'taking',confirmedAllDrugs:false,reminders:[item],versions:[{id:'v',signature,medicationStatus:'taking',timezone:'Asia/Shanghai',startedAt:'2026-11-01T00:00:00+08:00',items:[item]}]},
    history:[{kind:'medication',date:'2026-11-27',time:'12:00',at,scheduledAt:at,confirmedAt:at,action:'completed',recordedOffsetMinutes:480,itemIds:['one']}],
    rows:[{measuredAt:'2026-11-27T11:30:00+08:00',timezone:'Asia/Shanghai',device_id:'cuff',source:'cuff',sbp:151,dbp:94},{measuredAt:'2026-11-27T14:00:00+08:00',timezone:'Asia/Shanghai',device_id:'cuff',source:'cuff',sbp:130,dbp:80}]};
   window.serverPlan=JSON.parse(JSON.stringify(fixture.plan));
   const makeStore=new Function(storeSource+';return createMedicationReminderStore')();
   window.store=makeStore({baseUrl:'test',storage:{getStorageSync:key=>({token:'t',userid:'u',URL_APP_IP:'test'})[key]},get:async()=>({code:200,rows:[{data:JSON.stringify(serverPlan)}]}),post:async(_,body)=>{serverPlan=JSON.parse(body.data);return {code:200};}});
   window.preview=new Vue({el:'#app',components:{Target:components[0],Report:components[1]},data:{locale:'zh-CN',draft:null,dirty:false,saving:false,error:'',assessment:buildMedicationReportV5(fixture).observation_assessment},methods:{
    async save(){this.error='';this.saving=true;try{fixture.plan=await store.savePlan(fixture.plan.reminders,{medicationStatus:'taking',target:this.draft});this.draft=fixture.plan.target;this.dirty=false;this.assessment=buildMedicationReportV5(fixture).observation_assessment;}catch(error){this.error=this.$t(error.field==='targetConfirmation'?'个人目标请确认':'个人目标检查数值');}finally{this.saving=false;}}
   },template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><Target :value="draft" :disabled="saving" :dirty="dirty" @input="draft=$event;dirty=true"/><button class="save" @click="save">{{ $t(\'保存\') }}</button><div class="error">{{error}}</div><Report :assessment="assessment"/></div>'});
  },{scripts:parsed.map(p=>p.script.content),templates:parsed.map(template),messages,storeSource});
  for(const locale of ['zh-CN','en-US','ar','es']){
   await page.evaluate(locale=>{preview.locale=locale;preview.draft=null;preview.dirty=false;},locale);await page.evaluate(()=>Vue.nextTick());
   if(!await page.getByRole('switch').count())throw Error(JSON.stringify({errors,html:await page.locator('body').innerHTML()}));
   await page.getByRole('switch').check();
   const fields=page.locator('.target-input input');assert.equal(await fields.nth(0).inputValue(),'');
   await fields.nth(0).fill('135');await fields.nth(1).fill('85');await page.locator('button.save').click();
   assert.ok(await page.locator('.error').innerText());
   await page.locator('.target-confirm input').check();await page.locator('button.save').click();
   await page.waitForFunction(()=>preview.assessment.target&&preview.assessment.target.source==='doctor_advice');
   assert.equal(await page.evaluate(()=>preview.assessment.groups[0].postTargetRate),1);
   assert.equal(await page.locator('.day-target').count(),1);assert.equal(await page.locator('.error').innerText(),'');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:path.join(output,'saved-'+locale+'.png'),fullPage:true});
   await fields.nth(0).fill('125');assert.equal(await page.locator('.target-confirm input').isChecked(),false);
   await page.locator('button.save').click();assert.ok(await page.locator('.error').innerText());
   assert.equal(await page.evaluate(()=>preview.assessment.target.sbp),135,'unsaved draft must not change the report');
   await page.locator('.target-confirm input').check();await page.locator('button.save').click();
   await page.waitForFunction(()=>preview.assessment.target.sbp===125);assert.equal(await page.evaluate(()=>preview.assessment.groups[0].postTargetRate),0);
   await page.getByRole('switch').uncheck();await page.locator('button.save').click();
   await page.waitForFunction(()=>preview.assessment.target.source==='reference');assert.equal(await page.evaluate(()=>preview.assessment.groups[0].postTargetRate),0);
   assert.equal(await page.evaluate(()=>preview.assessment.groups[0].change.sbp),21);
  }
  assert.deepEqual(errors,[]);console.log('Four-language target entry, validation, confirmation, save, report results, reconfirmation and clear passed.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
