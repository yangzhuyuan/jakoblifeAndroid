const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../pages/tabBar/main/Reminders/api');
const context = vm.createContext({ Date, Intl, getDeviceTimeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone });
for (const name of ['bloodPressureReminder','medicationBloodPressure','healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationReminderObservation']) {
  vm.runInContext(fs.readFileSync(path.join(root,name+'.js'),'utf8').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,''),context);
}
const api = vm.runInContext('({buildReminderObservation,normalizeAnalysisReadings,buildMedicationReport,createMedicationBPSettings})',context);
const plain = value => JSON.parse(JSON.stringify(value));
const allDays = [1,2,3,4,5,6,7];
const now = new Date(2026,10,18,16,26).getTime();
const bp = (time, extra={}) => ({id:'bp-'+time,times:[time],weekdays:allDays,enabled:true,sound:'system',...extra});
const med = (time, extra={}) => ({id:'med-'+time,times:[time],weekdays:allDays,enabled:true,...extra});
const row = (time,high=120,low=80,extra={}) => ({dateTime:'2026-11-18',deviceSn:'test-device',object:{details:[{time,highPressure:high,lowPressure:low,...extra}]}});
function observe(rows, reminders, options={}) {
  const time=options.now===undefined?now:options.now;
  const readings=api.normalizeAnalysisReadings(rows,time).readings;
  return api.buildReminderObservation({readings,settings:{enabled:true,reminders},now:time,...options});
}

test('generated medication BP slots and ordinary BP slots count uploaded legacy readings without changing clinical statistics',()=>{
  const medication=[med('12:00')];
  const settings=api.createMedicationBPSettings(medication,{enabled:true,reminders:[bp('16:15')]});
  const rows=[row('11:37:00',126,82),row('13:41:00',108,78),row('16:13:00',129,86)];
  const before=plain({settings,medication,rows});
  const clinical=api.buildMedicationReport({rows,now,days:1,plan:{medicationStatus:'unknown',reminders:medication}});
  const result=api.buildReminderObservation({readings:clinical.readings,settings,medication,now});
  assert.equal(result.scheduledSlots,3);assert.equal(result.matchedSlots,3);assert.equal(result.readingCount,3);
  assert.deepEqual(plain(result.points.map(p=>p.phase)),['before','after','other']);
  assert.deepEqual(plain(result.phases.before.mean),{sbp:126,dbp:82});
  assert.deepEqual(plain(result.phases.after.mean),{sbp:108,dbp:78});
  assert.deepEqual(plain(result.phases.other.mean),{sbp:129,dbp:86});
  assert.equal(clinical.metrics.morning,null);assert.equal(clinical.metrics.evening,null);assert.equal(clinical.tier,'L0');
  assert.ok(clinical.readings.every(r=>!r.qualified&&r.observationEligible));
  assert.deepEqual(plain(api.buildMedicationReport({rows,now,days:1,plan:{medicationStatus:'unknown',reminders:medication}})),plain(clinical));
  assert.deepEqual(plain({settings,medication,rows}),before);
});

test('reused manual reminders, including exact previously unchecked times, participate like generated slots',()=>{
  const medication=[med('12:00')];
  for(const times of [['11:45','13:30'],['11:30','14:00']]){
    const settings=api.createMedicationBPSettings(medication,{enabled:true,reminders:times.map(time=>bp(time,{enabled:times[0]==='11:45'}))});
    assert.equal(settings.reminders.length,2);assert.ok(settings.reminders.every(r=>r.source!=='medication'));
    const result=observe(times.map(time=>row(time)),settings.reminders,{settings,medication});
    assert.equal(result.matchedSlots,2);assert.equal(result.phases.before.readings,1);assert.equal(result.phases.after.readings,1);
  }
});

test('overlapping windows use the nearest slot once; exact ties choose the earlier slot',()=>{
  const rows=[row('11:44'),row('11:45',130),row('11:46',140),row('11:45',130)];
  const result=observe(rows,[bp('11:30'),bp('12:00')]);
  assert.equal(result.matchedSlots,2);assert.equal(result.readingCount,3);
  assert.deepEqual(plain(result.points.map(p=>p.count)),[2,1]);
});

test('both matching-window edges are included while out-of-window, invalid, future and other-date readings are omitted',()=>{
  const rows=[row('10:59:59'),row('11:00:00'),row('12:00:00',130),row('12:00:01'),row('11:30',0),row('11:30',120,0),row('bad'),row('18:00'),
    {...row('11:30'),dateTime:'2026-11-17'}];
  const result=observe(rows,[bp('11:30')]);
  assert.equal(result.readingCount,2);assert.equal(result.matchedSlots,1);
});

test('missing quality metadata is eligible for observation, but explicit errors and unconfirmed OCR are not',()=>{
  const extras=[{}, {mode:'auto'}, {quality_flag:'valid'}, {quality_flag:'bad'}, {device_error:true}, {motion_error:true}, {posture:'invalid'}, {source:'ocr'}, {source:'ocr',confirmed:true}];
  const rows=extras.map((extra,index)=>row('11:'+String(20+index),120+index,80,extra));
  const result=observe(rows,[bp('11:30')]);assert.equal(result.readingCount,4);
});

test('conflicting native measurement IDs cannot enter reminder statistics',()=>{
  const result=observe([row('11:30',120,80,{measurementId:'same'}),row('11:30',160,90,{measurementId:'same'})],[bp('11:30')]);
  assert.equal(result.readingCount,0);
});

test('disabled master, unchecked rows and nonmatching weekdays do not create observation slots',()=>{
  assert.equal(observe([row('11:30')],[bp('11:30')],{settings:{enabled:false,reminders:[bp('11:30')]}}).readingCount,0);
  const result=observe([row('11:30')],[bp('11:30',{enabled:false}),bp('11:30',{id:'wrong-day',weekdays:[4]})]);
  assert.equal(result.scheduledSlots,0);assert.equal(result.readingCount,0);
});

test('future unmeasured slots are not counted, but an early matched reading is counted',()=>{
  const settings=[bp('13:00'),bp('14:00'),bp('15:00')];
  const time=new Date(2026,10,18,13,50).getTime();
  const result=observe([row('13:45')],settings,{now:time});
  assert.equal(result.scheduledSlots,2);assert.equal(result.matchedSlots,1);assert.equal(result.points[0].time,'14:00');
});

test('medication relationships cross midnight and respect weekday schedules',()=>{
  const after=observe([row('00:50')],[bp('01:00',{weekdays:[3]})],{medication:[med('23:00',{weekdays:[2]})]});
  assert.equal(after.phases.after.readings,1);
  const before=observe([row('23:49')],[bp('23:45',{weekdays:[3]})],{medication:[med('00:15',{weekdays:[4]})],now:new Date(2026,10,18,23,59).getTime()});
  assert.equal(before.phases.before.readings,1);
});

test('a before/after observation cannot cross the medication reminder itself',()=>{
  const medication=[med('12:00')];
  assert.equal(observe([row('12:05')],[bp('11:45')],{medication}).readingCount,0);
  assert.equal(observe([row('11:55')],[bp('12:15')],{medication}).readingCount,0);
  const ambiguous=observe([row('11:30')],[bp('11:30')],{medication:[med('10:00'),med('12:00')]});
  assert.equal(ambiguous.phases.other.readings,1);
});

test('repeated readings count once each and slot means have equal weight',()=>{
  const result=observe([row('08:00',100),row('08:01',100),row('08:02',100),row('11:30',160)],[bp('08:00'),bp('11:30')]);
  assert.equal(result.readingCount,4);assert.equal(result.phases.other.mean.sbp,130);
});

test('phase means round only after averaging the unrounded slot means',()=>{
  const result=observe([row('08:00',100),row('08:01',100),row('08:02',100),row('08:03',101),row('11:30',100)],[bp('08:00'),bp('11:30')]);
  assert.equal(result.points[0].sbp,100.3);assert.equal(result.phases.other.mean.sbp,100.1);
});

for(const days of [1,3,7,30])test(days+'-day observations include only measurements within the report range',()=>{
  const first=new Date(2026,10,18);first.setDate(first.getDate()-days+1);
  const date=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const earlier=new Date(first);earlier.setDate(earlier.getDate()-1);
  const result=observe([{...row('11:30'),dateTime:date(first)},{...row('11:30'),dateTime:date(earlier)}],[bp('11:30')],{days});
  assert.equal(result.readingCount,1);assert.equal(result.scheduledSlots,days);
});
