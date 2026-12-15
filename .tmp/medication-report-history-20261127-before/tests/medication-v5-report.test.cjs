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

test('V5 fixture A computes descriptive paired-day means without inventing a signed assessment',()=>{
  const morning=[[128,78],[130,80],[126,76],[132,82],[129,79]],evening=[[131,81],[134,83],[130,80],[133,82],[132,81]];
  const rows=morning.flatMap(([s,d],i)=>[...pair(20+i,'morning',s,d),...pair(20+i,'evening',...evening[i])]);
  // Extra morning-only date must not bias the paired-day mean.
  rows.push(...pair(19,'morning',200,100));
  const report=build({now,rows,plan:plan(),days:7,rules:{approved:true}});
  assert.deepEqual(plain(report.metrics.morning),{sbp:129,dbp:79,count:5,unit:'mmHg'});
  assert.deepEqual(plain(report.metrics.evening),{sbp:132,dbp:81.4,count:5,unit:'mmHg'});
  assert.equal(report.quality.validDays,5);assert.equal(report.quality.morningDays,6);
  assert.equal(report.effect_status,'unassessable');assert.equal(report.comparison,null);assert.equal(report.quality.enough,false);
  assert.equal(report.single_drug_contribution,null);assert.equal(report.clinical_assessment_available,false);
});

test('old or clinic-only targets cannot generate a target-attainment conclusion locally',()=>{
  for(const target of [undefined,{source:'doctor',confirmed:true,sbp:135,dbp:85},{measurement_mode:'clinic',source:'doctor',confirmed:true,sbp:140,dbp:90}]){
    const report=build({now,rows:week(),plan:{...plan(),target}});
    assert.equal(report.target,null);assert.equal(report.metrics.target,null);assert.equal(report.effect_status,'unassessable');
  }
});

test('current regimen statistics exclude earlier versions and retain the full raw curve',()=>{
  const current=version(23),previous=version(1,{endedAt:current.startedAt});
  const report=build({now,rows:[...week(20),...pair(22,'morning',180,100,{session_id:'old-extra'})],plan:plan([previous,current])});
  assert.equal(report.current_regimen.day,2);assert.equal(report.quality.validDays,2);
  assert.equal(report.readings.length,22);assert.equal(report.sessions.length,4);
  assert.equal(report.comparison,null);
});

test('unknown regimen start cannot borrow historical readings',()=>{
  const report=build({now,rows:week(),plan:plan([version(1,{startedAt:null})])});
  assert.equal(report.current_regimen,null);assert.equal(report.metrics.morning,null);assert.equal(report.readings.length,20);
  assert.ok(report.reason_codes.includes('REGIMEN_START_UNKNOWN'));
});

test('wrist and upper-arm devices remain separate with no pooled means',()=>{
  const report=build({now,rows:[...week(),...week().map(row=>({...row,device_id:'wrist',source:'wrist-cuff',sbp:150}))],plan:plan()});
  assert.equal(report.metrics.morning,null);assert.equal(report.device_statistics.length,2);
  assert.deepEqual(plain(report.device_statistics.map(s=>s.morning.sbp)),[130,150]);
  assert.ok(report.reason_codes.includes('DEVICE_NOT_COMPARABLE'));assert.equal(report.comparison,null);
});

test('sampling uses first three readings, never the most favourable extra session',()=>{
  const rows=[...pair(24,'morning',140,90),...pair(24,'evening')];
  rows.push({...rows[0],measuredAt:new Date(2026,10,24,8,2).toISOString(),sbp:110});
  rows.push({...rows[0],measuredAt:new Date(2026,10,24,8,3).toISOString(),sbp:100});
  rows.push(...pair(24,'morning',90,60,{session_id:'extra',measuredAt:new Date(2026,10,24,9).toISOString()}));
  const report=build({now,rows,plan:plan(),days:1});
  assert.equal(report.metrics.morning.sbp,130);assert.equal(report.sessions[0].readingIds.length,3);
});

test('V5 invalid pressure ordering remains auditable and is excluded from descriptive means',()=>{
  const report=build({now,rows:[...pair(24,'morning',70,80),...pair(24,'evening')],plan:plan(),days:1});
  assert.equal(report.readings.length,4);assert.equal(report.metrics.morning,null);
  assert.equal(report.readings[0].reason,'INVALID_BP_VALUES');assert.equal(report.readings[0].qualified,false);
  assert.equal(report.quality.excluded,2);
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
  const dose=new Date(2026,10,24,9).toISOString();
  const additional=pair(24,'morning',100,60,{period:'POST_DOSE',session_id:'post',confirmed_dose_actual_at:dose,symptoms:'dizzy'});
  const rows=[...pair(24,'morning'),...pair(24,'evening'),...additional,{...additional[0],session_id:'unknown',measurementId:'unknown',confirmed_dose_actual_at:null}];
  const report=build({now,rows,plan:plan(),days:1});
  assert.equal(report.metrics.morning.sbp,130);assert.equal(report.additional_measurements.length,3);
  assert.equal(report.additional_measurements[0].timing_relation,'before_dose'); // actual timestamp wins over task name
  assert.equal(report.additional_measurements[0].minutes_from_confirmed_dose,-60);
  const unknown=report.additional_measurements.find(row=>row.id.endsWith('|unknown'));
  assert.equal(unknown.timing_relation,'unknown');
  assert.equal(unknown.minutes_from_confirmed_dose,null);
});

test('report is deterministic, never mutates persisted input, and preserves raw export data',()=>{
  const input={now,rows:week(),plan:plan(),history:[event(20,'completed')]},before=JSON.stringify(input);
  assert.deepEqual(plain(build(input)),plain(build(input)));assert.equal(JSON.stringify(input),before);
});

test('regimen day uses the saved timezone, including the date after a UTC evening start',()=>{
  const current=version(1,{startedAt:'2026-11-23T18:00:00Z',timezone:'Asia/Shanghai'});
  assert.equal(build({now:Date.parse('2026-11-24T12:00:00Z'),plan:plan([current])}).current_regimen.day,1);
});
