const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../pages/tabBar/main/Reminders');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function api(file, extra = {}) {
  const source = read('api/' + file + '.js');
  const timezoneSource = ['medicationReminder','medicationAnalysisV3'].includes(file) ? fs.readFileSync(path.join(root,'../../../api/unitls/timezone.js'),'utf8').replace(/export /g,'') : '';
  const names = [...source.matchAll(/export (?:const|function) (\w+)/g)].map(m => m[1]);
  return vm.runInNewContext(timezoneSource+'\n'+source.replace(/import[\s\S]*?from ['"][^'"]+['"]/g, '').replace(/export \{[^}]*\}/g, '').replace(/export /g, '') + '\n;({' + names.join(',') + '})', {console, Date, ...extra});
}
const localReminderDate = date => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
const {reminderPhoneDate,reminderPhoneInstant}=api('healthReminders');
const {measurementTime} = api('medicationEffectTrend', {localReminderDate});
const {buildMedicationReport: report, normalizeAnalysisReadings: normalize} = api('medicationAnalysisV3', {localReminderDate, reminderPhoneDate, reminderPhoneInstant, measurementTime});
const now = new Date(2026,10,16,23,59,59,999).getTime();
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function reading(day, period = 'morning', second = 0, overrides = {}) {
  return {measuredAt:new Date(2026,10,day,period === 'morning' ? 8 : 20,second).toISOString(), sbp:130, dbp:80,
    mode:'manual', quality_flag:'valid', device_id:'cuff-a', source:'upper_arm', timezone:zone,
    period, session_id:day+'-'+period, ...overrides};
}
function pair(day, period, overrides) {return [reading(day,period,0,overrides),reading(day,period,1,overrides)];}
function week(first = 10, last = 16, overrides) {return Array.from({length:last-first+1},(_,i)=>['morning','evening'].flatMap(period=>pair(first+i,period,overrides))).flat();}
function item(overrides = {}) {return {id:'m',name:'Prescription',dose:'1 tablet',note:'',enabled:true,sound:'system',times:['09:00'],weekdays:[1,2,3,4,5,6,7],
  clinical:{drugName:'Verified test product',classCode:'ARB',market:'CN',formulation:'tablet',strength:'5 mg',doseValue:'1',doseUnit:'tablet',startAt:'2026-11-01',endAt:'',confirmed:true,reviewStatus:'verified',ingredients:[{name:'test ingredient',amount:'5',unit:'mg'}]},...overrides};}
function version(start, end, items = [item()]) {return {id:start,startedAt:new Date(2026,10,start).toISOString(),endedAt:end?new Date(2026,10,end).toISOString():null,timezone:zone,medicationStatus:'taking',confirmedAllDrugs:true,items};}
function plan(versions = [version(1)]) {return {medicationStatus:'taking',confirmedAllDrugs:true,reminders:versions.at(-1).items,versions};}
function history(first, last, actual = false) {return Array.from({length:last-first+1},(_,i)=>{const day=first+i;return {kind:'medication',itemIds:['m'],date:'2026-11-'+String(day).padStart(2,'0'),time:'09:00',action:'completed',at:new Date(2026,10,day,9,5).getTime(),...(actual?{actualAt:new Date(2026,10,day,9).toISOString()}: {})};});}

test('legacy BP detail timestamps remain visible without invented quality or medication status',()=>{
  const rows=[{dateTime:'2026-11-16',object:JSON.stringify({details:[{time:'08:00:00',highPressure:125,lowPressure:78}]})}];
  const r=report({rows,now,days:1});
  assert.equal(r.readings.length,1);assert.equal(r.tier,'L0');assert.equal(r.regimen,null);assert.equal(r.metrics.morning,null);
  assert.ok(r.reason_codes.includes('MEDICATION_STATUS_UNKNOWN'));assert.ok(r.reason_codes.includes('QUALITY_EXCLUDED'));
});
test('native measurement IDs deduplicate and conflicting duplicates cannot enter means',()=>{
  const rows=pair(16,'morning');rows[0].measurementId='a';rows.push({...rows[0]});
  assert.equal(normalize(rows,now).readings.length,2);
  rows.push({...rows[0],sbp:190});const r=report({rows,now});
  assert.equal(r.readings.length,2);assert.equal(r.metrics.morning,null);assert.ok(r.reason_codes.includes('QUALITY_EXCLUDED'));
});
test('automatic nighttime, motion, unconfirmed OCR and invalid values do not enter fixed means',()=>{
  const rows=[...pair(16,'morning'),...pair(16,'evening',{mode:'auto'}),...pair(15,'morning',{motion_error:true}),...pair(14,'morning',{source:'ocr'}),reading(13,'morning',0,{sbp:0})];
  const r=report({rows,now});assert.equal(r.readings.length,8);assert.equal(r.quality.morningDays,1);assert.equal(r.quality.eveningDays,0);
  assert.equal(r.quality.excluded,7);assert.equal(r.metrics.morning.sbp,130);
});
test('one reading is not a paired session and extra readings do not inflate day weighting',()=>{
  const rows=[...pair(14,'morning',{sbp:100}),...pair(15,'morning',{sbp:160}),...pair(15,'morning',{sbp:160,session_id:'extra'}),reading(16)];
  const r=report({rows,now,days:3});assert.equal(r.metrics.morning.sbp,130);assert.equal(r.quality.morningDays,2);assert.equal(r.quality.enough,false);
  assert.ok(r.reason_codes.includes('SESSION_METADATA_MISSING'));
});
test('3-day preliminary and 7-day main thresholds use matching sessions and paired days',()=>{
  assert.equal(report({rows:[...pair(14,'morning'),...pair(15,'morning'),...pair(16,'morning')],days:3,now}).quality.enough,true);
  assert.equal(report({rows:week(12,16),days:7,now}).quality.enough,true);
  assert.equal(report({rows:week(13,16),days:7,now}).quality.enough,false);
  assert.equal(report({rows:week(1,7),days:30,now}).quality.enough,false);
});
test('L0/L1/L2 follow explicit medication status, verified complete regimen and measurement quality',()=>{
  const rows=week();assert.equal(report({rows,now,plan:{...plan(),medicationStatus:'unknown'}}).tier,'L0');
  const incomplete=plan();incomplete.reminders=[item({clinical:{drugName:''}})];
  const r=report({rows,now,plan:incomplete});assert.equal(r.tier,'L1');assert.ok(r.reason_codes.includes('DRUG_NAME_UNKNOWN'));
  assert.equal(report({rows,now,plan:plan()}).tier,'L2');
  const unverified=plan();unverified.reminders[0].clinical.reviewStatus='unverified';assert.equal(report({rows,now,plan:unverified}).tier,'L1');
  assert.equal(report({rows,now,plan:plan([version(15)])}).tier,'L1');
});
test('all ingredients, doses and all-drug confirmation are required for complete regimens',()=>{
  const base=plan();base.reminders[0].clinical.classCode='COMBINATION';
  assert.ok(report({rows:week(),now,plan:base}).reason_codes.includes('REGIMEN_INCOMPLETE'));
  base.reminders[0].clinical.ingredients.push({name:'second',amount:'2',unit:'mg'});
  assert.equal(report({rows:week(),now,plan:base}).tier,'L2');
  base.confirmedAllDrugs=false;assert.equal(report({rows:week(),now,plan:base}).tier,'L1');
});
test('future starts and recent dated regimen changes cannot use pre-treatment readings for L2',()=>{
  const p=plan();p.reminders[0].clinical.startAt='2026-12-01';assert.equal(report({rows:week(),now,plan:p}).tier,'L1');
  p.reminders[0].clinical.startAt='2026-11-15';assert.equal(report({rows:week(),now,plan:p}).tier,'L1');
  p.reminders.push(item({id:'ended',clinical:{...item().clinical,endAt:'2026-11-15'}}));assert.equal(report({rows:week(),now,plan:p}).tier,'L1');
});
test('invalid timezones are retained as source metadata but never treated as valid original zones',()=>{
  const r=report({rows:week(10,16,{timezone:'invalid-zone',local_time:'2026-11-16 08:00:00'}),now});
  assert.ok(r.reason_codes.includes('TIMEZONE_UNKNOWN'));assert.equal(r.readings[0].originalTimezone,'invalid-zone');
});
test('no response is unknown; checkbox time never substitutes for actual medication time',()=>{
  const r=report({rows:week(),days:7,now,plan:plan(),history:history(11,12)});
  assert.equal(r.regimen.doses.planned,7);assert.equal(r.regimen.doses.confirmed,2);assert.equal(r.regimen.doses.unknown,5);assert.equal(r.regimen.doses.explicitlyMissed,0);
  assert.equal(r.regimen.doses.actualTimeConfirmed,0);assert.ok(r.regimen.doses.events.every(e=>e.actualAt===null));
});
test('undo, BP events and future actual times cannot confirm medication intake',()=>{
  const events=[...history(16,16),{...history(16,16)[0],action:'undone',at:now-10},{...history(16,16)[0],kind:'bp',at:now}];
  assert.equal(report({days:1,now,plan:plan(),history:events}).regimen.doses.confirmed,0);
  const r=report({days:1,now,plan:plan(),history:[{...history(16,16)[0],actualAt:now+60000}]});
  assert.equal(r.regimen.doses.confirmed,1);assert.equal(r.regimen.doses.actualTimeConfirmed,0);
});
test('same-day regimen changes count both prior and new schedule times only while effective',()=>{
  const noon=new Date(2026,10,16,12).toISOString(),before=version(1),after=version(16);
  before.endedAt=noon;after.startedAt=noon;after.items=[item({times:['10:00','20:00']})];
  const r=report({days:1,now,plan:plan([before,after]),history:history(16,16)});
  assert.deepEqual(plain(r.regimen.doses.events.map(e=>e.time)),['09:00','20:00']);assert.equal(r.regimen.doses.confirmed,1);
});
test('legacy plans with unknown effective start cannot invent historical planned doses',()=>{
  const p=plan();p.versions[0].startedAt=null;
  assert.equal(report({days:7,now,plan:p,history:history(10,16)}).regimen.doses.planned,0);
});
test('comparison requires two complete stages, approved coverage and actual dose records',()=>{
  const input={rows:week(3,16),days:30,now,plan:plan([version(1,10),version(10)]),history:history(3,16,true),rules:{approved:true,minDoseConfirmCoverage:0.8,version:'test-only'}};
  assert.equal(report(input).tier,'L2');assert.equal(report(input).comparison.morning.sbp,0);
  assert.equal(report({...input,rules:{}}).comparison,null);
  assert.equal(report({...input,history:history(3,16)}).comparison,null);
  assert.equal(report({...input,rows:week(10,16)}).comparison,null);
  assert.equal(report({...input,plan:plan([version(5,10),version(10)])}).comparison,null);
  assert.equal(report({...input,now:new Date(2026,10,16,21).getTime()}).comparison,null);
});
test('different devices and missing original timezones block before/after comparison',()=>{
  const base={days:30,now,plan:plan([version(1,10),version(10)]),history:history(3,16,true),rules:{approved:true,minDoseConfirmCoverage:1}};
  for(const rows of [[...week(3,9),...week(10,16,{device_id:'other'})],week(3,16,{timezone:''})]){
    const r=report({...base,rows});assert.equal(r.comparison,null);assert.ok(r.reason_codes.includes('DEVICE_NOT_COMPARABLE'));
  }
});
test('an APP runtime without Intl can render the saved report without inventing timezone comparability',()=>{
  const compatible=api('medicationAnalysisV3',{localReminderDate,reminderPhoneDate,reminderPhoneInstant,measurementTime,Intl:undefined});
  const result=compatible.buildMedicationReport({rows:week(3,16),days:30,now,plan:plan([version(1,10),version(10)]),history:history(3,16,true),rules:{approved:true,minDoseConfirmCoverage:1}});
  assert.equal(result.readings.length,56);assert.equal(result.comparison,null);assert.ok(result.reason_codes.includes('TIMEZONE_UNKNOWN'));
});
test('only confirmed doctor targets are retained; inputs and history remain unchanged',()=>{
  const p=plan();p.target={source:'doctor',confirmed:true,sbp:135,dbp:85};const rows=week(),events=history(10,16);const before=JSON.stringify({p,rows,events});
  assert.equal(report({rows,now,plan:p,history:events}).metrics.target.sbp,135);assert.equal(JSON.stringify({p,rows,events}),before);
  p.target.source='default';assert.equal(report({rows,now,plan:p}).metrics.target,null);
});

const seeds=api('medicationCatalogSeeds');
const catalog=api('medicationCatalog',seeds);
test('document vocabulary keeps market/formulation variants separate and never recommends a dose',()=>{
  assert.equal(seeds.MEDICATION_SEEDS.length,135);
  for(const row of seeds.MEDICATION_SEEDS){assert.equal(row.reviewStatus,'unverified');assert.equal(row.doseValue,undefined);assert.equal(row.product_id,undefined);}
  const rows=catalog.suggestMedicationTerms('硝苯地平');assert.ok(rows.length>=3);assert.equal(rows[0].name,'硝苯地平');assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  assert.ok(catalog.suggestMedicationTerms('xbdp').some(r=>r.name==='硝苯地平'));
  assert.ok(catalog.suggestMedicationTerms('aml','US').every(r=>r.market==='US'));
  assert.ok(catalog.suggestMedicationTerms('a','US','',100).length<=10);
  assert.equal(catalog.suggestMedicationTerms('硝苯地平','CN','ARB').length,0);assert.equal(catalog.suggestMedicationTerms('unlisted medication').length,0);
  assert.equal(catalog.suggestMedicationTerms('Olmesartan/amlodipine/HCTZ','US','COMBINATION')[0].classCode,'COMBINATION');
});

function storeHarness() {
  const data=new Map([['token','t'],['userid','u'],['URL_APP_IP','test']]);
  const state={value:null,posts:0,requests:[]},storage={getStorageSync:key=>data.get(key)};
  const mod=api('medicationReminder');
  const store=mod.createMedicationReminderStore({baseUrl:'test',storage,get:async(url,args)=>{state.requests.push(args.dataType);if(state.waitGet)await state.waitGet;if(state.failRead)throw Error('offline');return {code:200,rows:state.value?[{data:JSON.stringify(state.value)}]:[]};},post:async(url,body)=>{state.posts++;if(state.failWrite)return {code:500};state.value=JSON.parse(body.data);return {code:200};}});
  return {state,data,store,...mod};
}
test('extended plans use existing MedicationReminder dataType and preserve immutable previous snapshots',async()=>{
  const h=storeHarness();await h.store.savePlan([item()],{medicationStatus:'taking',confirmedAllDrugs:true});
  assert.equal(h.state.value.versions.length,1);assert.equal(h.state.value.reminders[0].clinical.reviewStatus,'unverified');
  const old=plain(h.state.value.versions[0]);const changed=item({times:['10:00','20:00']});
  await h.store.savePlan([changed],{medicationStatus:'taking',confirmedAllDrugs:true});
  assert.equal(h.state.value.versions.length,2);assert.deepEqual(h.state.value.versions[0].items,old.items);assert.equal(h.state.value.versions[0].startedAt,old.startedAt);
  await h.store.savePlan([{...changed,enabled:false,sound:'silent',note:'only notification changed'}],{medicationStatus:'taking',confirmedAllDrugs:true});
  assert.equal(h.state.value.versions.length,3);assert.ok(h.state.requests.every(type=>type==='MedicationReminder'));
  assert.equal(h.state.value.versions[1].items[0].enabled,true);
  assert.equal(h.state.value.versions[2].items[0].enabled,false);
});
test('legacy unknown-drug plans migrate without guessing status or overwriting the prior snapshot',async()=>{
  const h=storeHarness(),old=item();delete old.clinical;h.state.value={version:1,reminders:[old]};
  const loaded=await h.store.loadPlan();assert.equal(loaded.medicationStatus,'unknown');
  await h.store.savePlan([old],{medicationStatus:'unknown'});assert.equal(h.state.value.versions[0].startedAt,null);assert.deepEqual(h.state.value.versions[0].items,[old]);
});
test('failed read/write and account/server changes cannot replace regimen history',async()=>{
  for(const cause of ['read','write','account','server']){
    const h=storeHarness();await h.store.savePlan([item()],{medicationStatus:'taking'});const old=plain(h.state.value);
    if(cause==='read')h.state.failRead=true;if(cause==='write')h.state.failWrite=true;
    let release;if(['account','server'].includes(cause))h.state.waitGet=new Promise(resolve=>release=resolve);
    const pending=h.store.savePlan([item({times:['22:00']})],{medicationStatus:'taking'});
    if(release){h.data.set(cause==='account'?'userid':'URL_APP_IP','changed');release();}
    await assert.rejects(pending);assert.deepEqual(h.state.value,old);
  }
});
test('invalid dates and numeric doses are rejected but an unknown medication remains saveable',()=>{
  const h=storeHarness();assert.equal(h.normalizeMedicationClinical({}).drugName,'');
  for(const bad of [{startAt:'2026-02-30'},{endAt:'invalid'},{startAt:'2026-11-16',endAt:'2026-11-15'},{doseValue:'-1'},{doseValue:'NaN'}])assert.throws(()=>h.normalizeMedicationClinical(bad));
});
