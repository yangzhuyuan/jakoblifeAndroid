const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../pages/tabBar/main/Reminders/api');
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const localReminderDate = d => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');
const source = ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'].map(name =>
  fs.readFileSync(path.join(root, name+'.js'),'utf8').replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')).join('\n');
const api = vm.runInNewContext(source+';({buildMedicationReport,buildMedicationReportV5})', {Date, Intl, localReminderDate, getDeviceTimeZone:()=>zone});
const build = api.buildMedicationReportV5;
const plain = value => JSON.parse(JSON.stringify(value));
const now = new Date(2026,10,24,23,59,59).getTime();
const item = {id:'med',name:'test',times:['09:00'],weekdays:[1,2,3,4,5,6,7],enabled:true};
const version = (day, overrides={}) => ({id:'v'+day,startedAt:new Date(2026,10,day).toISOString(),endedAt:null,
  timezone:zone,medicationStatus:'taking',items:[item],confirmedAllDrugs:false,...overrides});
const plan = (versions=[version(1)]) => ({medicationStatus:'taking',reminders:[item],versions});
function pair(day, period, sbp=130, dbp=80, extra={}) {
  return [0,1].map(minute=>({measuredAt:new Date(2026,10,day,period==='morning'?8:20,minute).toISOString(),
    sbp,dbp,mode:'manual',quality_flag:'valid',device_id:'upper-arm',source:'cuff',timezone:zone,
    period,session_id:day+'-'+period,...extra}));
}
const week = (start=20) => Array.from({length:25-start},(_,i)=>['morning','evening'].flatMap(period=>pair(start+i,period))).flat();

// Descriptive fixtures have confirmed doses with windows covering their morning/evening sessions.
// Keep adherence-only and reminder-edit fixtures on their original schedules.
function buildConfirmedStats(input) {
  const schedule={...item,times:['08:30','18:00']};
  const history=Array.from({length:7},(_,i)=>18+i).flatMap(day=>schedule.times.map(time=>({
    kind:'medication',date:'2026-11-'+day,time,itemIds:['med'],action:'completed',
    at:new Date(2026,10,day,...time.split(':').map(Number)).getTime()
  })));
  return build({...input,history,plan:{...input.plan,reminders:[schedule],
    versions:input.plan.versions.map(v=>({...v,items:[{...schedule,dose:v.items[0].dose}]}))}});
}

const event = (day, action) => ({kind:'medication',date:'2026-11-'+day,time:'09:00',itemIds:['med'],action,at:new Date(2026,10,day,9).getTime()});

for(const status of ['unknown','not_taking']) test(status+' retains existing L0 trends without medication conclusions',()=>{
  const input={now,rows:week(),plan:{...plan(),medicationStatus:status}};
  const before=api.buildMedicationReport(input),report=build(input);
  assert.equal(report.tier,'L0');assert.equal(report.medication_status,status);assert.equal(report.regimen,null);
  assert.equal(report.effect_assessment,null);assert.equal(report.effect_status,null);
  assert.deepEqual(plain(report.readings),plain(before.readings));
  assert.deepEqual(plain(report.metrics.morning),plain(before.metrics.morning));
  assert.equal(report.dose_record_coverage,undefined);
});

test('V5 never uses unselected repeated readings to construct morning/evening sessions',()=>{
  const morning=[[128,78],[130,80],[126,76],[132,82],[129,79]],evening=[[131,81],[134,83],[130,80],[133,82],[132,81]];
  const rows=morning.flatMap(([s,d],i)=>[...pair(20+i,'morning',s,d),...pair(20+i,'evening',...evening[i])]);
  // Extra morning-only date must not bias the paired-day mean.
  rows.push(...pair(19,'morning',200,100));
  const report=buildConfirmedStats({now,rows,plan:plan(),days:7,rules:{approved:true}});
  assert.equal(report.metrics.morning,null);assert.equal(report.sessions.length,0);
  assert.equal(report.metrics.evening,null);assert.equal(report.readings.length,11);assert.ok(report.readings.every(row=>new Date(row.at).getMinutes()===0));
  assert.equal(report.quality.validDays,0);assert.equal(report.observation_assessment.groups[0].pairedDays,0,'morning and evening belong to different dose episodes');
  assert.equal(report.effect_status,'unassessable');assert.equal(report.comparison,null);assert.equal(report.quality.enough,false);
  assert.equal(report.single_drug_contribution,null);assert.equal(report.clinical_assessment_available,false);
});

test('old or clinic-only targets cannot generate a target-attainment conclusion locally',()=>{
  for(const target of [undefined,{source:'doctor',confirmed:true,sbp:135,dbp:85},{measurement_mode:'clinic',source:'doctor',confirmed:true,sbp:140,dbp:90}]){
    const report=build({now,rows:week(),plan:{...plan(),target}});
    assert.equal(report.target,null);assert.equal(report.metrics.target,null);assert.equal(report.effect_status,'unassessable');
  }
});

test('current regimen statistics exclude earlier versions from report details and means',()=>{
  const current=version(23,{items:[{...item,dose:'2 tablets'}]}),previous=version(1,{endedAt:current.startedAt});
  const report=buildConfirmedStats({now,rows:[...week(20),...pair(22,'morning',180,100,{session_id:'old-extra'})],plan:plan([previous,current])});
  assert.equal(report.current_regimen.day,2);assert.equal(report.quality.validDays,0);
  assert.equal(report.readings.length,4);assert.equal(report.sessions.length,0);assert.ok(report.readings.every(row=>row.date>='2026-11-23'));
  assert.equal(report.comparison,null);
});

test('unknown regimen start cannot borrow historical readings',()=>{
  const report=buildConfirmedStats({now,rows:week(),plan:plan([version(1,{startedAt:null})])});
  assert.equal(report.current_regimen,null);assert.equal(report.metrics.morning,null);assert.equal(report.readings.length,10);
  assert.ok(report.reason_codes.includes('REGIMEN_START_UNKNOWN'));
});

test('wrist and upper-arm devices remain separate with no pooled means',()=>{
  const report=buildConfirmedStats({now,rows:[...week(),...week().map(row=>({...row,device_id:'wrist',source:'wrist-cuff',sbp:150}))],plan:plan()});
  assert.equal(report.metrics.morning,null);assert.equal(report.observation_assessment.groups.length,2);
  assert.deepEqual(plain(report.observation_assessment.groups.map(s=>s.measurementMean.sbp)).sort(),[130,150]);
  assert.equal(report.readings.length,20);assert.equal(report.device_statistics.length,0);assert.equal(report.comparison,null);
});

test('sampling uses the nearest reading rather than the first three or a favourable extra session',()=>{
  const rows=[...pair(24,'morning',140,90),...pair(24,'evening')];
  rows.push({...rows[0],measuredAt:new Date(2026,10,24,8,2).toISOString(),sbp:110});
  rows.push({...rows[0],measuredAt:new Date(2026,10,24,8,3).toISOString(),sbp:100});
  rows.push(...pair(24,'morning',90,60,{session_id:'extra',measuredAt:new Date(2026,10,24,9).toISOString()}));
  const report=buildConfirmedStats({now,rows,plan:plan(),days:1});
  assert.equal(report.metrics.morning,null);assert.equal(report.sessions.length,0);assert.equal(report.readings.length,2);assert.equal(report.readings[0].sbp,140);assert.equal(new Date(report.readings[0].at).getMinutes(),0);
});

test('V5 invalid pressure ordering is excluded from medication details and descriptive means',()=>{
  const report=buildConfirmedStats({now,rows:[...pair(24,'morning',70,80),...pair(24,'evening')],plan:plan(),days:1});
  assert.equal(report.readings.length,1);assert.equal(report.metrics.morning,null);
  assert.ok(report.readings.every(row=>row.qualified));assert.equal(report.quality.excluded,0);
});

test('N equals C+M+U, snoozed remains unknown, and a combination is counted per scheduled event',()=>{
  const history=[event(18,'completed'),event(19,'completed'),event(20,'explicitly_missed'),event(21,'snoozed')];
  const report=build({now,plan:plan(),history,days:7});
  const c=report.dose_record_coverage;
  assert.equal(c.planned,7);assert.equal(c.confirmed,2);assert.equal(c.explicitly_missed,1);assert.equal(c.unknown,4);
  assert.equal(c.planned,c.confirmed+c.explicitly_missed+c.unknown);
  assert.equal(c.confirmed_fraction,2/7);assert.equal(c.verified_fraction,3/7);
  assert.equal(report.regimen.doses.actualTimeConfirmed,0);
  const empty=build({now,plan:plan([])}).dose_record_coverage;
  assert.equal(empty.confirmed_fraction,null);assert.equal(empty.verified_fraction,null);
});

test('additional readings use only actual confirmed intake and never enter morning/evening means',()=>{
  const dose=new Date(2026,10,24,8,30).toISOString();
  const additional=pair(24,'morning',100,60,{measuredAt:new Date(2026,10,24,8,0).toISOString(),period:'POST_DOSE',session_id:'post',confirmed_dose_actual_at:dose,symptoms:'dizzy'});
  const rows=[...pair(24,'morning',130,80,{measuredAt:new Date(2026,10,24,8,10).toISOString()}),...pair(24,'evening'),...additional,{...additional[0],measuredAt:new Date(2026,10,24,8,20).toISOString(),session_id:'unknown',measurementId:'unknown',confirmed_dose_actual_at:null}];
  const report=buildConfirmedStats({now,rows,plan:plan(),days:1});
  assert.equal(report.metrics.morning,null);assert.equal(report.additional_measurements.length,1);
  assert.equal(report.additional_measurements[0].timing_relation,'before_dose'); // actual timestamp wins over task name
  assert.equal(report.additional_measurements[0].minutes_from_confirmed_dose,-30);
  const unknown=report.additional_measurements.find(row=>row.id.endsWith('|unknown'));
  assert.equal(unknown,undefined,'a less-close reading does not leak into exported additional measurements');
  rows.splice(rows.indexOf(additional[0]),additional.length);const withoutActual=buildConfirmedStats({now,rows:rows.filter(row=>row.period!=='morning'),plan:plan(),days:1});assert.equal(withoutActual.additional_measurements[0].timing_relation,'unknown');assert.equal(withoutActual.additional_measurements[0].minutes_from_confirmed_dose,null);
});

test('report is deterministic, never mutates persisted input, and preserves raw export data',()=>{
  const input={now,rows:week(),plan:plan(),history:[event(20,'completed')]},before=JSON.stringify(input);
  assert.deepEqual(plain(build(input)),plain(build(input)));assert.equal(JSON.stringify(input),before);
});

test('regimen day uses the saved timezone, including the date after a UTC evening start',()=>{
  const current=version(1,{startedAt:'2026-11-23T18:00:00Z',timezone:'Asia/Shanghai'});
  assert.equal(build({now:Date.parse('2026-11-24T12:00:00Z'),plan:plan([current])}).current_regimen.day,1);
});

function timingEditFixture() {
  const oldItem={...item,dose:'1 tablet',times:['12:00']};
  const edited={...oldItem,times:['13:00']};
  const changedAt=new Date(2026,10,27,11).toISOString();
  const previous=version(25,{items:[oldItem],endedAt:changedAt});
  const current=version(27,{items:[edited],startedAt:changedAt});
  return {now:new Date(2026,10,27,16).getTime(),days:3,plan:{...plan([previous,current]),reminders:[edited]},
    rows:[{dateTime:'2026-11-26',deviceSn:'cuff',source:'cuff',object:{details:[
      {time:'11:30:00',highPressure:130,lowPressure:80},{time:'14:00:00',highPressure:120,lowPressure:75}]}}],
    history:[{kind:'medication',itemIds:['med'],date:'2026-11-26',time:'12:00',action:'completed',
      at:new Date(2026,10,26,12).getTime(),actualAt:new Date(2026,10,26,12).toISOString()}]};
}

test('changing reminder time rematches the report to current settings while preserving historical records',()=>{
  const input=timingEditFixture(),before=JSON.stringify(input),report=build(input);
  const group=report.observation_assessment.groups[0];
  assert.equal(group.pairedDays,0);assert.equal(group.daily.find(day=>day.date==='2026-11-26').valid,false);
  assert.equal(group.before,null);assert.equal(group.after,null);
  assert.ok(report.regimen.doses.events.some(d=>d.date==='2026-11-26'&&d.time==='12:00'));
  assert.ok(!report.regimen.doses.events.some(d=>d.date==='2026-11-26'&&d.time==='13:00'));
  assert.equal(group.postTargetRate,null,'a missing pair has no target rate');
  assert.equal(report.readings.length,0);assert.equal(JSON.stringify(input),before);
  input.plan.reminders=[{...input.plan.reminders[0],times:['12:00']}];
  const matching=build(input).observation_assessment.groups[0];
  assert.equal(matching.pairedDays,1);assert.equal(matching.postTargetRate,1);
});

test('time-only save rematches reports without changing stored measurements or historical plan versions',async()=>{
  let clock=new Date(2026,10,25).getTime(),saved=null;
  class Clock extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
  const create=vm.runInNewContext(fs.readFileSync(path.join(root,'medicationReminder.js'),'utf8')
    .replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')+';createMedicationReminderStore;',
    {Date:Clock,getDeviceTimeZone:()=>zone});
  const memory={token:'t',userid:'u',URL_APP_IP:'test'};
  const store=create({baseUrl:'test',storage:{getStorageSync:key=>memory[key]},
    get:async()=>({code:200,rows:saved?[{dataType:'MedicationReminder',data:saved}]:[]}),
    post:async(url,data)=>{saved=JSON.parse(data.data);return {code:200};}});
  const med={...item,times:['12:00'],dose:'1 tablet',note:'',sound:'system'};
  await store.savePlan([med],{medicationStatus:'taking'});
  const input=timingEditFixture();clock=new Date(2026,10,27,11).getTime();
  input.plan=await store.savePlan([{...med,times:['13:00']}],{medicationStatus:'taking'});
  const persisted=JSON.stringify(saved);
  assert.equal(input.plan.versions.length,2);
  assert.equal(build(input).observation_assessment.groups[0].pairedDays,0);
  assert.equal(build(input).readings.length,0);
  assert.equal(JSON.stringify(saved),persisted);
});

for(const change of ['dose','drug','frequency','weekdays','status','gap','unknown-start','timezone'])
test('historical pairing does not bridge '+change+' changes',()=>{
  const input=timingEditFixture(),[previous,current]=input.plan.versions;
  if(change==='dose')current.items[0].dose='2 tablets';
  if(change==='drug')current.items[0].clinical={drugName:'different medicine'};
  if(change==='frequency')current.items[0].times.push('20:00');
  if(change==='weekdays')current.items[0].weekdays=[1,3,5];
  if(change==='status')previous.medicationStatus='not_taking';
  if(change==='gap')previous.endedAt=new Date(2026,10,26,23).toISOString();
  if(change==='unknown-start')previous.startedAt=null;
  if(change==='timezone')previous.timezone='another-zone';
  const report=build(input);assert.equal(report.readings.length,0);
  assert.equal(report.observation_assessment.groups.reduce((n,g)=>n+g.pairedDays,0),0);
});

test('consecutive reminder-time edits preserve readings but only current-time pairs count',()=>{
  const input=timingEditFixture(),current=input.plan.versions[1];
  const next={...current,id:'third',items:[{...current.items[0],times:['18:00']}],startedAt:new Date(2026,10,27,15).toISOString()};
  current.endedAt=next.startedAt;input.plan.versions.push(next);input.plan.reminders=next.items;
  input.rows.push({dateTime:'2026-11-27',deviceSn:'cuff',source:'cuff',object:{details:[
    {time:'12:30:00',highPressure:128,lowPressure:78},{time:'15:00:00',highPressure:118,lowPressure:73}]}});
  input.history.push({kind:'medication',itemIds:['med'],date:'2026-11-27',time:'13:00',action:'completed',
    at:new Date(2026,10,27,13).getTime(),actualAt:new Date(2026,10,27,13).toISOString()});
  assert.equal(build(input).observation_assessment.groups[0].pairedDays,0);
  assert.equal(build(input).readings.length,0);
});

test('current-time pairing does not require an actual intake timestamp but still requires a known source',()=>{
  for(const missing of ['actualAt','source']){
    const input=timingEditFixture();
    input.plan.reminders=[{...input.plan.reminders[0],times:['12:00']}];
    if(missing==='actualAt')delete input.history[0].actualAt;else delete input.rows[0].source;
    const report=build(input),group=report.observation_assessment.groups[0];
    assert.equal(report.readings.length,2);assert.equal(group.pairedDays,missing==='actualAt'?1:0);
    assert.equal(group.conclusion,missing==='actualAt'?'INSUFFICIENT_DATA':'SOURCE_UNKNOWN');
    if(missing==='actualAt'){
      assert.equal(group.confirmationBased,false);assert.equal(group.daily.find(day=>day.valid).confirmationBased,false);
      assert.equal(report.regimen.doses.actualTimeConfirmed,0);assert.equal(report.observation_assessment.confirmedCount,1);
    }
  }
});

test('confirmation and actual times do not move current-schedule pairs; undo removes the confirmation and its measurements',()=>{
  const input=timingEditFixture(),event=input.history[0];delete event.actualAt;
  input.plan.reminders=[{...input.plan.reminders[0],times:['12:00']}];
  event.confirmedAt=new Date(2026,10,26,14).getTime();
  let assessment=build(input).observation_assessment;
  assert.equal(assessment.confirmedCount,1);assert.equal(assessment.groups[0].pairedDays,1);
  assert.equal(assessment.groups[0].missingAfter,0);
  event.actualAt=new Date(2026,10,26,12).toISOString();
  assessment=build(input).observation_assessment;assert.equal(assessment.groups[0].pairedDays,1);
  assert.equal(assessment.groups[0].confirmationBased,false);
  input.history.push({...event,at:event.at+1,action:'undone'});
  assessment=build(input).observation_assessment;assert.equal(assessment.confirmedCount,0);assert.equal(assessment.groups[0].pairedDays,0);assert.equal(assessment.groups[0].measurementCount,0);
});

test('the screenshot one-minute post-confirmation reading stays unpaired while completed doses remain visible',()=>{
  const input=timingEditFixture(),event=input.history[0];delete event.actualAt;
  event.confirmedAt=new Date(2026,10,26,10,15).getTime();event.at=event.confirmedAt;
  input.rows[0].object.details=[{time:'10:16:00',highPressure:118,lowPressure:79}];
  const assessment=build(input).observation_assessment,group=assessment.groups[0];
  assert.equal(assessment.confirmedCount,1);assert.equal(group.pairedDays,0);
  assert.equal(group.missingBefore,0);assert.equal(group.missingAfter,0);
  assert.equal(group.daily.find(day=>day.date==='2026-11-26').confirmedCount,1);
});

test('confirmation display survives missing plan or source metadata without upgrading either',()=>{
  const input=timingEditFixture();input.plan.medicationStatus='unknown';delete input.rows[0].source;
  input.history.push({...input.history[0],id:'duplicate-check'});
  let report=build(input),assessment=report.observation_assessment;
  assert.equal(assessment.confirmedCount,1);assert.equal(assessment.medicationStatus,'unknown');
  assert.equal(assessment.groups[0].pairedDays,0);assert.equal(assessment.groups[0].kind,'UNKNOWN');
  input.history.push({...input.history[0],at:input.history[0].at+1,action:'undone'});
  assert.equal(build(input).observation_assessment.confirmedCount,0);
});
