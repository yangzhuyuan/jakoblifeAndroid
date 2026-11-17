const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../pages/tabBar/main/Reminders/api');
const context = vm.createContext({});
for (const file of ['bloodPressureReminder.js', 'medicationBloodPressure.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8').replace(/^import[^\n]+\n/gm, '').replace(/\bexport /g, ''), context);
}
const { createMedicationBPSettings: build, medicationBPNeedsAdjustment: mismatch, removeInactiveMedicationBP: disable } = vm.runInContext('({createMedicationBPSettings,medicationBPNeedsAdjustment,removeInactiveMedicationBP})', context);
const plain = value => JSON.parse(JSON.stringify(value));
const medication = (times, weekdays = [1,2,3,4,5,6,7], enabled = true, id = 'med-1') => ({id,times,weekdays,enabled});
const empty = () => ({enabled:false,reminders:[]});
const bp = (time, weekdays = [1,2,3,4,5,6,7], enabled = true, id = 'bp1') => ({id,times:[time],weekdays,enabled,sound:'alarm'});

test('08:00 medication generates 07:30 and 10:00, inheriting weekdays and without mutating input', () => {
  const meds = [medication(['08:00'], [1,3,7])], settings = empty();
  const result = plain(build(meds, settings));
  assert.equal(result.enabled,true);
  assert.deepEqual(result.reminders.map(row=>[row.times[0],row.weekdays]), [['07:30',[1,3,7]],['10:00',[1,3,7]]]);
  assert.deepEqual(settings,empty());assert.deepEqual(meds,[medication(['08:00'],[1,3,7])]);
  assert.equal(mismatch(meds,result),false);
});

test('multiple medications merge shared times/days and ignore disabled medication', () => {
  const result = plain(build([medication(['08:00','10:30'],[1]),medication(['08:00'],[3]),medication(['12:00'],[7],false)],empty()));
  assert.deepEqual(result.reminders.map(row=>[row.times[0],row.weekdays]),[['07:30',[1,3]],['10:00',[1,3]],['12:30',[1]]]);
});

test('midnight offsets rotate weekdays across the week boundary', () => {
  const meds = [medication(['00:10'],[1]),medication(['23:30'],[7])];
  const result = plain(build(meds,empty()));
  assert.deepEqual(result.reminders.map(row=>[row.times[0],row.weekdays]),[['01:30',[1]],['02:10',[1]],['23:00',[7]],['23:40',[7]]]);
  assert.equal(mismatch(meds,result),false);
});

test('manual inactive rows retain their identities and are never converted into automatic reminders', () => {
  const original = {enabled:false,reminders:[bp('07:30'),bp('21:00',[7],true,'old')]};
  const before = plain(original), result = plain(build([medication(['08:00'])],original));
  assert.deepEqual(original,before);
  assert.deepEqual(result.reminders.find(row=>row.id==='bp1'),bp('07:30',[1,2,3,4,5,6,7],false));
  assert.deepEqual(result.reminders.find(row=>row.id==='old'),bp('21:00',[7],false,'old'));
  assert.equal(result.reminders.length,4);
  const cleaned=plain(disable([],result));
  assert.deepEqual(cleaned.reminders,result.reminders.slice(0,2));
});

test('capacity failure is explicit and cannot truncate or alter an existing plan', () => {
  const settings = {enabled:false,reminders:Array.from({length:8},(_,i)=>bp(String(i).padStart(2,'0')+':00',[1],false,'bp'+i))};
  const before = plain(settings);
  assert.throws(()=>build([medication(['12:00'])],settings),/Invalid BP reminder list/);
  assert.deepEqual(settings,before);
  assert.throws(()=>build([medication(['02:00','05:00','08:00','11:00','14:00'])],empty()),/Invalid BP reminder list/);
});

test('08:30 medication accepts 08:00 but rejects 08:20, earlier/later slots, and disabled/wrong-day rows', () => {
  const meds = [medication(['08:30'],[1])];
  for (const time of ['08:20','07:59','08:01','09:00','10:30']) assert.equal(mismatch(meds,{enabled:true,reminders:[bp(time)]}),true,time);
  assert.equal(mismatch(meds,{enabled:true,reminders:[bp('08:00')]}),false);
  for (const settings of [{enabled:false,reminders:[bp('08:00')]},{enabled:true,reminders:[bp('08:00',[1],false)]},{enabled:true,reminders:[bp('08:00',[2])]}]) assert.equal(mismatch(meds,settings),true);
});

test('every medication slot needs its pre-dose match; post-dose and other BP times do not cause false warnings', () => {
  const meds = [medication(['08:30','20:30'],[1,3])];
  const settings = {enabled:true,reminders:[bp('08:00',[1,3]),bp('20:00',[1,3],true,'bp2'),bp('10:30',[1,3],true,'bp3')]};
  assert.equal(mismatch(meds,settings),false);
  settings.reminders[1].weekdays=[1];assert.equal(mismatch(meds,settings),true);
  assert.equal(mismatch([medication(['00:10'],[1])],{enabled:true,reminders:[bp('23:40',[7])]}),false);
});

test('turning off or deleting medication removes both generated slots and disables the empty BP plan',()=>{
  const med=medication(['08:00'],[1,3,7]),original=plain(build([med],empty()));
  for(const meds of [[{...med,enabled:false}],[]]){
    const result=plain(disable(meds,original));
    assert.equal(result.enabled,false);assert.deepEqual(result.reminders,[]);
    assert.equal(result.medicationConfigured,true);
    assert.equal(disable(meds,result),null,'repeat save requires no second write');
  }
  assert.ok(original.reminders.every(row=>row.enabled));
});

test('manual rows, including manually re-enabled generated IDs, remain enabled',()=>{
  const auto=plain(build([medication(['08:00'])],empty()));
  auto.reminders.push(bp('18:00'));
  auto.reminders[0].source='manual';
  const result=plain(disable([],auto));
  assert.equal(result.enabled,true);
  assert.deepEqual(result.reminders.map(row=>row.times[0]),['07:30','18:00']);
  assert.ok(result.reminders.every(row=>row.enabled));
  assert.equal(disable([],{enabled:true,reminders:[bp('08:00')]}),null);
});

test('shared automatic times retain only weekdays required by enabled medications',()=>{
  const first=medication(['08:00'],[1,3],true,'a'),second=medication(['08:00'],[3,5],true,'b');
  const original=plain(build([first,second],empty()));
  assert.equal(original.reminders[0].medicationLinks.length,2);
  const result=plain(disable([{...first,enabled:false},second],original));
  assert.equal(result.enabled,true);assert.deepEqual(result.reminders.map(row=>row.weekdays),[[3,5],[3,5]]);
  assert.ok(result.reminders.every(row=>row.enabled));
  assert.equal(disable([first,second],original),null);
});

test('partial disable handles independent medicines and preserves a manually disabled BP master',()=>{
  const first=medication(['08:00'],[1],true,'a'),second=medication(['20:00'],[2],true,'b');
  const original=plain(build([first,second],empty()));original.enabled=false;
  const result=plain(disable([second],original));
  assert.equal(result.enabled,false);
  assert.deepEqual(result.reminders.map(row=>row.times[0]),['19:30','22:00']);
});

test('legacy generated IDs are removed only when all medication is off; explicit manual ownership always wins',()=>{
  const original={enabled:true,reminders:[bp('07:30',[1],true,'bp-med-0730'),{...bp('10:00',[1],true,'bp-med-1000'),source:'manual'},bp('18:00')]};
  assert.equal(disable([medication(['08:00'])],original),null);
  const result=plain(disable([],original));
  assert.deepEqual(result.reminders.map(row=>row.times[0]),['10:00','18:00']);
});

test('previously disabled automatic rows are deleted too, without deleting disabled manual rows',()=>{
  const generated=plain(build([medication(['08:00'])],empty()));
  generated.enabled=false;generated.reminders.forEach(row=>row.enabled=false);
  generated.reminders.push(bp('17:00',[7],false));
  assert.deepEqual(plain(disable([],generated)).reminders,[bp('17:00',[7],false)]);
});

test('rebuilding for navigation preserves active manual rows and replaces obsolete automatic times',()=>{
  const manual=bp('08:20',[1,3,7]);
  const settings={...plain(build([medication(['07:00'],[1,3,7])],empty())),reminders:[]};
  settings.reminders=[manual,...plain(build([medication(['07:00'],[1,3,7])],empty())).reminders];
  const result=plain(build([medication(['08:30'],[1,3,7])],settings));
  assert.deepEqual(result.reminders[0],manual);
  assert.deepEqual(result.reminders.map(row=>row.times[0]),['08:20','08:00','10:30']);
  assert.deepEqual(plain(disable([],result)).reminders,[manual]);
});

test('manual slots covering part or all of an automatic time keep ownership and prevent duplicates',()=>{
  const manual=bp('07:30',[1,3]),settings={enabled:true,reminders:[manual]};
  const result=plain(build([medication(['08:00'],[1,3,5])],settings));
  assert.deepEqual(result.reminders[0],manual);
  assert.deepEqual(result.reminders.filter(row=>row.source==='medication').map(row=>[row.times[0],row.weekdays]),[['07:30',[5]],['10:00',[1,3,5]]]);
  assert.deepEqual(plain(disable([],result)).reminders,[manual]);
  assert.deepEqual(plain(build([medication(['08:00'],[1,3])],settings)).reminders.map(row=>row.times[0]),['07:30','10:00']);
});
