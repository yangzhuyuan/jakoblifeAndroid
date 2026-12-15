const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8'),plain=value=>JSON.parse(JSON.stringify(value));
const apiRoot='pages/tabBar/main/Reminders/api/';
const storeApi=vm.runInNewContext(read(apiRoot+'medicationReminder.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')+';({createMedicationReminderStore,normalizeMedicationTarget})',{Date,getDeviceTimeZone:()=> 'Asia/Shanghai'});
const reportApi=vm.runInNewContext(['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'].map(name=>read(apiRoot+name+'.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n')+';({buildMedicationReportV5})',{Date,Intl,getDeviceTimeZone:()=>Intl.DateTimeFormat().resolvedOptions().timeZone});
const item={id:'one',name:'test',dose:'1',note:'',enabled:true,sound:'system',times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
const advice={sbp:'135',dbp:'85',confirmed:true};
function setup(){
 const memory=new Map([['token','t'],['userid','u'],['URL_APP_IP','test']]),state={plan:null,posts:0};
 const store=storeApi.createMedicationReminderStore({baseUrl:'test',storage:{getStorageSync:key=>memory.get(key)},
  get:async()=>{if(state.waitRead)await state.waitRead;if(state.failRead)throw Error('offline');return {code:200,rows:state.plan?[{data:JSON.stringify(state.plan)}]:[]};},
  post:async(_,body)=>{state.posts++;if(state.failWrite)throw Error('offline');state.plan=JSON.parse(body.data);return {code:200};}});
 return {state,store,memory};
}
test('target save normalizes numeric input and records user confirmation without granting clinician review',async()=>{
 const h=setup();await h.store.savePlan([item],{medicationStatus:'taking',target:{...advice,source:'doctor',reviewStatus:'verified',confirmedBy:'doctor',confirmedAt:'1990-01-01'}});
 const target=(await h.store.loadPlan()).target;
 assert.deepEqual(plain({...target,confirmedAt:null}),{source:'doctor_advice',confirmedBy:'user',confirmed:true,sbp:135,dbp:85,confirmedAt:null});
 assert.ok(Date.now()-Date.parse(target.confirmedAt)<10000);assert.equal(target.reviewStatus,undefined);
});
test('updating or clearing a target preserves medication reminders and their historical version snapshots',async()=>{
 const h=setup();await h.store.savePlan([item],{medicationStatus:'taking',target:advice});
 const versions=plain(h.state.plan.versions),reminders=plain(h.state.plan.reminders),firstTime=h.state.plan.target.confirmedAt;
 await h.store.savePlan([item],{medicationStatus:'taking',target:advice});assert.equal(h.state.plan.target.confirmedAt,firstTime);
 await h.store.savePlan([item],{medicationStatus:'taking',target:{...advice,sbp:130,dbp:80}});
 assert.equal(h.state.plan.target.sbp,130);assert.deepEqual(h.state.plan.versions,versions);assert.deepEqual(h.state.plan.reminders,reminders);
 const target=plain(h.state.plan.target);await h.store.savePlan([item],{medicationStatus:'taking'});assert.deepEqual(h.state.plan.target,target);
 await h.store.savePlan([item],{medicationStatus:'taking',target:null});assert.equal((await h.store.loadPlan()).target,null);
 assert.deepEqual(h.state.plan.versions,versions);assert.deepEqual(h.state.plan.reminders,reminders);
});
test('an existing target from another source is preserved when only reminder settings are saved',async()=>{
 const h=setup();await h.store.savePlan([item],{medicationStatus:'taking'});
 const legacy={source:'doctor',confirmed:true,sbp:130,dbp:80,reference:'existing'};h.state.plan.target=legacy;
 await h.store.savePlan([{...item,note:'notification note'}],{medicationStatus:'taking'});assert.deepEqual(h.state.plan.target,legacy);
});
test('invalid values and an unconfirmed target fail before any write',async()=>{
 const h=setup();await h.store.savePlan([item],{medicationStatus:'taking',target:advice});const original=plain(h.state.plan),posts=h.state.posts;
 const invalid=[{},[],{...advice,sbp:''},{...advice,dbp:0},{...advice,sbp:-1},{...advice,sbp:301},{...advice,sbp:85},
  {...advice,sbp:134.5},{...advice,sbp:'1e2'},{...advice,dbp:true},{...advice,sbp:Infinity},{...advice,confirmed:false},{...advice,confirmed:'true'}];
 for(const target of invalid)await assert.rejects(h.store.savePlan([item],{medicationStatus:'taking',target}),error=>['target','targetConfirmation'].includes(error.field));
 assert.equal(h.state.posts,posts);assert.deepEqual(h.state.plan,original);
});
test('target save failures and account changes cannot replace a saved plan',async()=>{
 for(const reason of ['read','write','account']){
  const h=setup();await h.store.savePlan([item],{medicationStatus:'taking',target:advice});const original=plain(h.state.plan);
  let release;if(reason==='read')h.state.failRead=true;if(reason==='write')h.state.failWrite=true;
  if(reason==='account')h.state.waitRead=new Promise(resolve=>release=resolve);
  const pending=h.store.savePlan([item],{medicationStatus:'taking',target:{...advice,sbp:130,dbp:80}});
  if(release){h.memory.set('userid','other');release();}
  await assert.rejects(pending);assert.deepEqual(h.state.plan,original);
 }
});
function input(days,target,after=[130,80]){
 const stamp=(hour,minute=0)=>new Date(2026,10,27,hour,minute).getTime(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
 return {days,now:stamp(16),calendarWeek:true,plan:{medicationStatus:'taking',reminders:[item],target,
  versions:[{id:'v',medicationStatus:'taking',timezone:zone,startedAt:new Date(2026,10,1).toISOString(),items:[item]}]},
  history:[{kind:'medication',date:'2026-11-27',time:'12:00',scheduledAt:stamp(12),at:stamp(12),confirmedAt:stamp(12),action:'completed',itemIds:['one']}],
  rows:[{measuredAt:new Date(stamp(11,30)).toISOString(),timezone:zone,sbp:151,dbp:94,source:'cuff',device_id:'cuff'},
   {measuredAt:new Date(stamp(14)).toISOString(),timezone:zone,sbp:after[0],dbp:after[1],source:'cuff',device_id:'cuff'}]};
}
for(const days of [1,3,7])test(days+'-day reports use the saved user-entered clinician advice and only paired days in the rate',()=>{
 const target=storeApi.normalizeMedicationTarget(advice);
 const report=reportApi.buildMedicationReportV5(input(days,target)),a=report.observation_assessment,g=a.groups[0];
 assert.equal(a.target.source,'doctor_advice');assert.equal(a.target.confirmedBy,'user');assert.equal(g.pairedDays,1);
 assert.equal(g.daily.find(d=>d.date==='2026-11-27').status,'TARGET');assert.equal(g.postTargetRate,1);
 assert.equal(g.change.sbp,21);assert.equal(g.change.dbp,14);
 const high=reportApi.buildMedicationReportV5(input(days,{...target,sbp:125,dbp:75})).observation_assessment.groups[0];
 assert.equal(high.daily.find(d=>d.date==='2026-11-27').status,'HIGH');assert.equal(high.postTargetRate,0);assert.deepEqual(plain(high.change),plain(g.change));
 for(const invalid of [null,{...target,confirmed:false},{...target,confirmedBy:'doctor'},{...target,source:'default'}]){
  const pending=reportApi.buildMedicationReportV5(input(days,invalid)).observation_assessment.groups[0];
  assert.equal(pending.postTargetRate,0);assert.equal(pending.pairedDays,1);assert.deepEqual(plain(pending.change),plain(g.change));
 }
});
test('without a personal target low and severe BP remain nonattaining under the reference range',()=>{
 for(const after of [[85,55],[185,125],[95,62]]){
  const result=reportApi.buildMedicationReportV5(input(3,null,after)).observation_assessment.groups[0];
  assert.equal(result.postTargetRate,0);assert.equal(result.targetDays,0);assert.equal(result.pairedDays,1);
  assert.ok(['LOW','SEVERE_HIGH','NEAR_LOW'].includes(result.daily.find(d=>d.date==='2026-11-27').status));
 }
});
test('target fields start blank, invalidate confirmation on edit, clear explicitly and respect saving state',()=>{
 const source=read('pages/tabBar/main/Reminders/components/MedicationTargetFields.vue');
 const component=vm.runInNewContext(source.split('<script>')[1].split('</script>')[0].replace('export default','component='));
 const page={value:null,disabled:false,$emit:(event,value)=>{assert.equal(event,'input');page.value=value;}};
 for(const [key,fn]of Object.entries(component.methods))page[key]=fn.bind(page);
 page.toggle(true);assert.deepEqual(plain(page.value),{sbp:'',dbp:'',confirmed:false});
 page.set('sbp','135');page.set('dbp','85');page.set('confirmed',true);assert.equal(page.value.confirmed,true);
 page.set('sbp','130');assert.equal(page.value.confirmed,false);
 page.disabled=true;page.set('confirmed',true);page.toggle(false);assert.equal(page.value.confirmed,false);assert.equal(page.value.sbp,'130');
 page.disabled=false;page.toggle(false);assert.equal(page.value,null);
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
 const keys=[...new Set([...source.matchAll(/['"](个人目标[^'"]+)['"]/g)].map(m=>m[1])),'个人目标报告来源','个人目标检查数值','个人目标请确认'];
 for(const locale of ['zh-CN','en-US','ar','es'])for(const key of keys)assert.ok(messages[locale][key],locale+': '+key);
});
