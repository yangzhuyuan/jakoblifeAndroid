const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '../pages/tabBar/main/Reminders/api');
const context = vm.createContext({});
for (const file of ['bloodPressureReminder.js', 'medicationBloodPressure.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, ''), context);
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

test('a disabled master reuses exact checked rows, suppresses unrelated rows and restores all original switches', () => {
  const original = {enabled:false,reminders:[bp('07:30'),bp('21:00',[7],true,'old')]};
  const before = plain(original), result = plain(build([medication(['08:00'])],original));
  assert.deepEqual(original,before);
  assert.deepEqual(result.reminders.find(row=>row.id==='bp1'),original.reminders[0]);
  assert.deepEqual(result.reminders.find(row=>row.id==='old'),bp('21:00',[7],false,'old'));
  assert.equal(result.reminders.length,3);
  const cleaned=plain(disable([],result));
  assert.deepEqual(cleaned.reminders,original.reminders);
  assert.equal(cleaned.enabled,false);assert.equal(cleaned.medicationRestore,undefined);
});

for(const master of [true,false]) for(const checked of [true,false]) test('exact inactive times reuse existing rows and restore master='+master+', checked='+checked,()=>{
  const original={enabled:master,reminders:[bp('07:30',[1,3,7],checked),bp('10:00',[1,3,7],checked,'post'),bp('18:00',[2],true,'other')]};
  const med=medication(['08:00'],[1,3,7]),before=plain(original);
  const result=plain(build([med],original));
  assert.deepEqual(original,before);assert.equal(result.enabled,true);assert.equal(result.reminders.length,3);
  assert.deepEqual(result.reminders.map(row=>[row.id,row.enabled]),[['bp1',true],['post',true],['other',master]]);
  assert.ok(result.reminders.every(row=>row.source===undefined));
  assert.deepEqual(plain(build([med],result)),result);
  assert.equal(disable([med],result),null,'unchanged medication needs no cleanup write');
  for(const remaining of [[],[{...med,enabled:false}]]){
    const restored=plain(disable(remaining,result)||result);
    assert.deepEqual(restored.reminders,original.reminders);assert.equal(restored.enabled,master);
    assert.equal(restored.medicationRestore,undefined);assert.equal(disable(remaining,restored),null);
  }
});

test('only exact inactive times are activated; nearby inactive times remain unchanged',()=>{
  const original={enabled:true,reminders:[bp('07:45',[1],false),bp('09:00',[1],false,'post'),bp('18:00',[1],true,'other')]};
  const result=plain(build([medication(['08:00'],[1])],original));
  assert.deepEqual(result.reminders.slice(0,3),original.reminders);
  assert.deepEqual(result.reminders.slice(3).map(row=>row.times[0]),['07:30','10:00']);
});

for(const legacy of [true,false]) test('previously generated duplicate times require reconciliation even with complete BP coverage, legacy='+legacy,()=>{
  const meds=[medication(['09:00'])];
  const original=[bp('08:30',undefined,false),bp('12:00',undefined,false,'manual-noon')];
  const generated=plain(build(meds,empty())).reminders;
  if(legacy) generated.forEach(row=>{delete row.source;delete row.medicationLinks;});
  const settings={enabled:true,reminders:[...original,...generated]};
  const before=plain(settings);
  assert.equal(mismatch(meds,settings),true,'complete automatic coverage must not bypass reuse of the original 08:30 row');
  assert.equal(mismatch(meds,settings,120),false);
  const result=plain(build(meds,settings));
  assert.deepEqual(settings,before);
  assert.deepEqual(result.reminders.map(row=>[row.id,row.times[0],row.enabled]),[['bp1','08:30',true],['manual-noon','12:00',false],['bp-med-1100','11:00',true]]);
  assert.equal(mismatch(meds,result),false);assert.equal(mismatch(meds,result,120),false);
  assert.deepEqual(plain(disable([],result)).reminders,original);
});

test('an inactive duplicate with conflicting active manual weekdays does not trigger endless reconciliation',()=>{
  const meds=[medication(['09:00'],[1,3])];
  const generated=plain(build([medication(['09:00'],[3])],empty())).reminders;
  const settings={enabled:true,reminders:[bp('08:30',[1],true),bp('08:30',[1,3],false,'inactive'),bp('11:00',[1],true,'manual-post'),...generated]};
  assert.equal(mismatch(meds,settings),false);assert.equal(mismatch(meds,settings,120),false);
  assert.deepEqual(plain(build(meds,settings)).reminders,settings.reminders);
});

test('shared reused rows stay enabled until the last matching medication is disabled or deleted',()=>{
  const original={enabled:true,reminders:[bp('07:30',[1,3],false),bp('10:00',[1,3],false,'post'),bp('18:00',[1],true,'other')]};
  const first=medication(['08:00'],[1,3],true,'a'),second=medication(['08:00'],[3],true,'b');
  const result=plain(build([first],original));
  assert.equal(disable([first,second],result),null);
  assert.equal(disable([second],result),null,'08:00 generated slots are also in the second medication windows');
  const restored=plain(disable([],result));
  assert.deepEqual(restored.reminders,original.reminders);
});

test('reuse follows repeat weekdays and midnight without extending existing schedules',()=>{
  const original={enabled:false,reminders:[bp('23:40',[7],false),bp('02:10',[1],false,'post')]};
  const result=plain(build([medication(['00:10'],[1,2])],original));
  assert.deepEqual(result.reminders.slice(0,2),original.reminders.map(row=>({...row,enabled:true})));
  assert.deepEqual(result.reminders.slice(2).map(row=>[row.times[0],row.weekdays]),[['02:10',[2]],['23:40',[1]]]);
  assert.deepEqual(plain(disable([],result)).reminders,original.reminders);
});

test('reusing existing rows works at capacity and does not enable overlapping disabled rows',()=>{
  const rows=[bp('07:30',[1],false),bp('10:00',[1],false,'post'),...Array.from({length:6},(_,i)=>bp((12+i)+':00',[1],false,'other-'+i))];
  const result=plain(build([medication(['08:00'],[1])],{enabled:false,reminders:rows}));
  assert.equal(result.reminders.length,8);assert.equal(result.reminders.filter(row=>row.enabled).length,2);
  const overlapping={enabled:true,reminders:[bp('07:30',[1]),bp('07:30',[1,3],false,'disabled')]};
  const separate=plain(build([medication(['08:00'],[1,3])],overlapping));
  assert.deepEqual(separate.reminders[1],overlapping.reminders[1]);
  assert.deepEqual(separate.reminders.filter(row=>row.source==='medication').map(row=>[row.times[0],row.weekdays]),[['07:30',[3]],['10:00',[1,3]]]);
});

test('capacity failure is explicit and cannot truncate or alter an existing plan', () => {
  const settings = {enabled:false,reminders:Array.from({length:8},(_,i)=>bp(String(i).padStart(2,'0')+':00',[1],false,'bp'+i))};
  const before = plain(settings);
  assert.throws(()=>build([medication(['12:00'])],settings),/Invalid BP reminder list/);
  assert.deepEqual(settings,before);
  assert.throws(()=>build([medication(['02:00','05:00','08:00','11:00','14:00'])],empty()),/Invalid BP reminder list/);
});

test('08:30 medication accepts the preceding 30-minute window, excluding same-time, wrong-side and inactive rows', () => {
  const meds = [medication(['08:30'],[1])];
  for (const time of ['07:59','08:30','09:00','10:30']) assert.equal(mismatch(meds,{enabled:true,reminders:[bp(time)]}),true,time);
  for (const time of ['08:00','08:01','08:20','08:29']) assert.equal(mismatch(meds,{enabled:true,reminders:[bp(time)]}),false,time);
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

test('rebuilding preserves manual rows and moves automatic times to the new medication offsets',()=>{
  const manual=bp('08:20',[1,3,7]);
  const settings={...plain(build([medication(['07:00'],[1,3,7])],empty())),reminders:[]};
  settings.reminders=[manual,...plain(build([medication(['07:00'],[1,3,7])],empty())).reminders];
  const result=plain(build([medication(['08:30'],[1,3,7])],settings));
  assert.deepEqual(result.reminders[0],manual);
  assert.deepEqual(result.reminders.map(row=>row.times[0]),['08:20','10:30']);
  assert.deepEqual(plain(disable([],result)).reminders,[manual]);
});

test('post-dose coverage accepts only the following two hours, including the boundary',()=>{
  const meds=[medication(['08:30'],[1])];
  for(const time of ['08:31','09:00','10:29','10:30']) assert.equal(mismatch(meds,{enabled:true,reminders:[bp(time)]},120),false,time);
  for(const time of ['08:00','08:30','10:31']) assert.equal(mismatch(meds,{enabled:true,reminders:[bp(time)]},120),true,time);
  for(const settings of [{enabled:false,reminders:[bp('09:00')]},{enabled:true,reminders:[bp('09:00',[1],false)]},{enabled:true,reminders:[bp('09:00',[2])]}]) assert.equal(mismatch(meds,settings,120),true);
});

test('each missing side is filled independently and disabling or deleting medication retains all manual rows',()=>{
  const med=medication(['08:30'],[1,3,7]);
  for(const [times,added] of [[['08:20'],['10:30']],[['09:00'],['08:00']],[['08:20','09:00'],[]],[['07:59','10:31'],['08:00','10:30']]]){
    const manual=times.map((time,i)=>bp(time,[1,3,7],true,'manual-'+i));
    const result=plain(build([med],{enabled:true,reminders:manual}));
    assert.deepEqual(result.reminders.slice(0,manual.length),manual);
    assert.deepEqual(result.reminders.slice(manual.length).map(row=>row.times[0]),added);
    assert.deepEqual(plain(build([med],result)),result,'repeated build is stable');
    for(const meds of [[],[{...med,enabled:false}]]) assert.deepEqual(plain(disable(meds,result)||result).reminders,manual);
  }
});

test('nearby manual times cover only their own weekdays and missing days keep automatic ownership',()=>{
  const manual=[bp('08:20',[1,3]),bp('09:00',[3,5],true,'post')];
  const result=plain(build([medication(['08:30'],[1,3,5])],{enabled:true,reminders:manual}));
  assert.deepEqual(result.reminders.slice(0,2),manual);
  assert.deepEqual(result.reminders.slice(2).map(row=>[row.times[0],row.weekdays]),[['08:00',[5]],['10:30',[1]]]);
  assert.deepEqual(plain(disable([],result)).reminders,manual);
});

test('nearby coverage crosses midnight and the weekly boundary in both directions',()=>{
  for(const [med,manual] of [
    [medication(['00:10'],[1]),[bp('23:55',[7]),bp('01:00',[1],true,'post')]],
    [medication(['23:30'],[7]),[bp('23:15',[7]),bp('00:30',[1],true,'post')]]
  ]){
    const settings={enabled:true,reminders:manual};
    assert.equal(mismatch([med],settings),false);assert.equal(mismatch([med],settings,120),false);
    assert.deepEqual(plain(build([med],settings)).reminders,manual);
  }
  const result=plain(build([medication(['00:10'],[1])],{enabled:true,reminders:[bp('00:30',[1])]}));
  assert.deepEqual(result.reminders.map(row=>[row.times[0],row.weekdays]),[['00:30',[1]],['23:40',[7]]]);
});

test('unchanged automatic times preserve IDs, sounds and shared ownership when weekdays are added',()=>{
  const first=medication(['08:00'],[1,3],true,'a'),second=medication(['08:00'],[3,5],true,'b');
  const original=plain(build([first],empty()));original.reminders[1].sound='alarm';
  const result=plain(build([first,second],original));
  const post=result.reminders.find(row=>row.times[0]==='10:00');
  assert.equal(post.id,original.reminders[1].id);assert.equal(post.sound,'alarm');
  assert.deepEqual(post.medicationLinks,[{id:'a',weekdays:[1,3]},{id:'b',weekdays:[3,5]}]);
  const remaining=plain(disable([second],result));
  assert.deepEqual(remaining.reminders.find(row=>row.times[0]==='10:00').weekdays,[3,5]);
  assert.deepEqual(plain(disable([],remaining)).reminders,[]);
});

for(const legacy of [false,true]) for(const time of ['08:03','07:57']) test('automatic BP follows medication time '+time+', legacy='+legacy,()=>{
  const original=plain(build([medication(['08:00'],[1,3,7])],empty()));
  if(legacy) original.reminders.forEach(row=>{delete row.source;delete row.medicationLinks;});
  const meds=[medication([time],[1,3,7])],before=plain(original);
  assert.equal(mismatch(meds,original),true);
  assert.equal(mismatch(meds,original,120),true);
  const result=plain(build(meds,original));
  const expected=time==='08:03'?['07:33','10:03']:['07:27','09:57'];
  assert.deepEqual(result.reminders.map(row=>row.times[0]),expected);
  assert.ok(result.reminders.every(row=>row.source==='medication'));
  assert.deepEqual(original,before);
  assert.equal(mismatch(meds,result),false);assert.equal(mismatch(meds,result,120),false);
  assert.deepEqual(plain(build(meds,result)),result);
});

test('moving medication into another medication time removes obsolete automatic reminders',()=>{
  const first=medication(['08:00'],[1],true,'a'),second=medication(['08:03'],[1],true,'b');
  const original=plain(build([first,second],empty())),meds=[{...first,times:['08:03']},second];
  assert.equal(mismatch(meds,original),true);
  const result=plain(build(meds,original));
  assert.deepEqual(result.reminders.map(row=>row.times[0]),['07:33','10:03']);
  assert.ok(result.reminders.every(row=>row.medicationLinks.length===2));
  assert.equal(disable([second],result).reminders.length,2);
});

test('moving one medication separates shared automatic times and preserves the unchanged medication',()=>{
  const first=medication(['08:00'],[1],true,'a'),second=medication(['08:00'],[1],true,'b');
  const original=plain(build([first,second],empty()));
  const result=plain(build([{...first,times:['08:03']},second],original));
  assert.deepEqual(result.reminders.map(row=>row.times[0]),['07:30','07:33','10:00','10:03']);
  assert.deepEqual(plain(disable([second],result)).reminders,plain(build([second],empty())).reminders);
});

test('swapping medication times updates automatic ownership even when all times remain covered',()=>{
  const first=medication(['08:00'],[1],true,'a'),second=medication(['08:03'],[1],true,'b');
  const original=plain(build([first,second],empty()));
  const meds=[{...first,times:second.times},{...second,times:first.times}];
  assert.equal(mismatch(meds,original),true);
  const result=plain(build(meds,original));
  assert.equal(mismatch(meds,result),false);assert.equal(mismatch(meds,result,120),false);
  assert.deepEqual(plain(disable([meds[0]],result)).reminders.map(row=>row.times[0]),['07:33','10:03']);
});

test('nearby manual reminders including manually adopted generated IDs keep their original times',()=>{
  for(const manual of [bp('07:30',[1]),{...bp('07:30',[1],true,'bp-med-0730'),source:'manual'}]){
    const original=plain(build([medication(['08:00'],[1])],{enabled:true,reminders:[manual]}));
    const meds=[medication(['07:57'],[1])],result=plain(build(meds,original));
    assert.deepEqual(result.reminders[0],manual);
    assert.deepEqual(result.reminders.map(row=>row.times[0]),['07:30','09:57']);
    assert.equal(mismatch(meds,result),false);assert.equal(mismatch(meds,result,120),false);
    assert.deepEqual(plain(disable([],result)).reminders,[manual]);
  }
});

test('time edits across midnight move automatic weekdays across the Sunday/Monday boundary',()=>{
  const original=plain(build([medication(['00:29'],[1])],empty())),meds=[medication(['00:32'],[1])];
  assert.equal(mismatch(meds,original),true);
  const result=plain(build(meds,original));
  assert.deepEqual(result.reminders.map(row=>[row.times[0],row.weekdays]),[['00:02',[1]],['02:32',[1]]]);
});

test('manual slots covering part or all of an automatic time keep ownership and prevent duplicates',()=>{
  const manual=bp('07:30',[1,3]),settings={enabled:true,reminders:[manual]};
  const result=plain(build([medication(['08:00'],[1,3,5])],settings));
  assert.deepEqual(result.reminders[0],manual);
  assert.deepEqual(result.reminders.filter(row=>row.source==='medication').map(row=>[row.times[0],row.weekdays]),[['07:30',[5]],['10:00',[1,3,5]]]);
  assert.deepEqual(plain(disable([],result)).reminders,[manual]);
  assert.deepEqual(plain(build([medication(['08:00'],[1,3])],settings)).reminders.map(row=>row.times[0]),['07:30','10:00']);
});
