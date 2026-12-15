const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '../pages/tabBar/main/Reminders/api');
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Shanghai';
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const strip = text => text.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const build = vm.runInNewContext(['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name => strip(fs.readFileSync(path.join(root, name + '.js'), 'utf8'))).join('\n') + ';buildMedicationReportV5', {Date, Intl});
const copy = value => JSON.parse(JSON.stringify(value));
const at = (date, time) => Date.parse(date + 'T' + time + '+08:00');
const med = (id = 'A', times = ['14:00']) => ({id, name:id, dose:'1 mg', note:'', sound:'system', enabled:true, times, weekdays:[1,2,3,4,5,6,7]});
const event = (date, time, itemIds = ['A']) => ({kind:'medication',date,time,itemIds,action:'completed',
  at:at(date,time+':00'),confirmedAt:at(date,time+':00'),scheduledAt:at(date,time+':00'),recordedTimeZone:'Asia/Shanghai'});
const rows = (date, times = ['13:30:00','16:00:00']) => ({dateTime:date,deviceSn:'account-test',object:{details:times.map((time, i) => ({
  time,highPressure:i%2 ? 125 : 145,lowPressure:i%2 ? 75 : 90,timestamp:String(at(date,time)/1000)
}))}});
function harness() {
  let saved, clock = at('2026-11-01','00:00:00'), writes = 0;
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [clock])); } static now() { return clock; } }
  const create = vm.runInNewContext(strip(fs.readFileSync(path.join(root,'medicationReminder.js'),'utf8'))+';createMedicationReminderStore',
    {Date:Clock,getDeviceTimeZone:()=> 'Asia/Shanghai'});
  const store = create({baseUrl:'memory-only',storage:{getStorageSync:key=>({token:'test',userid:'account-test',URL_APP_IP:'memory-only'}[key])},
    get:async()=>({code:200,rows:saved ? [{dataType:'MedicationReminder',data:copy(saved)}] : []}),
    post:async(url,data)=>{assert.equal(url,'memory-only/prod-api/device/data/editData');writes++;saved=JSON.parse(data.data);return {code:200};}});
  return {save:async(items,time,details={})=>{if(time)clock=at('2026-12-01',time);return store.savePlan(items,{medicationStatus:'taking',confirmedAllDrugs:true,...details});},
    get:()=>copy(saved), writes:()=>writes};
}
const defaults = {days:3,now:at('2026-12-01','21:00:00'),displayTimezone:'Asia/Shanghai',queryAccountId:'account-test'};
function report(plan, extra={}) {
  const input={...defaults,plan,rows:[rows('2026-11-30'),rows('2026-12-01')],history:[event('2026-11-30','14:00'),event('2026-12-01','14:00')],...extra};
  const original=JSON.stringify(input),result=build(input);assert.equal(JSON.stringify(input),original);
  return result;
}
const pairs = assessment => assessment.groups.flatMap(group=>group.pairs);
const allPairs = result => [result.observation_assessment,...result.historical_observation_assessments.map(entry=>entry.assessment)].flatMap(pairs);
const selected = result => allPairs(result).map(pair=>({date:pair.date,doseAt:pair.doseAt,readingIds:copy(pair.readingIds),conclusion:pair.conclusion}));

test('closing and reopening preserve completed pairs and cannot recreate doses in the disabled interval',async()=>{
  const h=harness(),items=[med()];const initial=await h.save(items),before=report(initial);
  items[0].enabled=false;const closed=await h.save(items,'17:00:00');
  assert.equal(closed.versions.length,2);assert.equal(closed.versions[0].items[0].enabled,true);assert.equal(closed.versions[1].items[0].enabled,false);
  assert.deepEqual(selected(report(closed)),selected(before));
  items[0].enabled=true;const reopened=await h.save(items,'18:00:00');
  assert.equal(reopened.versions.length,3);assert.deepEqual(selected(report(reopened)),selected(before));
  const current=report(reopened).observation_assessment.groups[0];assert.equal(current.pairedDays,2);assert.equal(current.postTargetRate,1);
  assert.equal(new Set(allPairs(report(reopened)).flatMap(pair=>pair.readingIds)).size,4);
});

test('closing before today dose excludes it even if a completion was recorded, without removing yesterday',async()=>{
  const h=harness(),items=[med()];await h.save(items);items[0].enabled=false;
  const closed=await h.save(items,'13:00:00');items[0].enabled=true;
  const reopened=await h.save(items,'17:00:00');
  for(const plan of [closed,reopened]) {
    const found=allPairs(report(plan));assert.equal(found.length,1);assert.equal(found[0].date,'2026-11-30');
  }
});

test('closing after a dose preserves a post measurement taken after the switch',async()=>{
  const h=harness(),items=[med()];await h.save(items);items[0].enabled=false;
  const result=report(await h.save(items,'14:30:00'));
  assert.equal(allPairs(result).length,2);assert.equal(allPairs(result)[1].afterTime,'2026-12-01 16:00:00');
});

test('same-value, sound and note saves do not create extra schedule snapshots',async()=>{
  const h=harness(),items=[med()];await h.save(items);await h.save(items,'12:00:00');
  items[0].sound='silent';items[0].note='note';await h.save(items,'12:05:00');
  assert.equal(h.get().versions.length,1);
});

for(const action of ['add-reminder','remove-reminder','add-time','remove-time','dose']) test(action+' retains old results and separates only actual dose changes',async()=>{
  const h=harness(),items=[med('A',action==='remove-time'?['09:00','14:00']:['14:00'])];
  if(action==='remove-reminder')items.push(med('B',['19:00']));
  const before=report(await h.save(items));
  if(action==='add-reminder')items.push(med('B',['19:00']));
  if(action==='remove-reminder')items.pop();
  if(action==='add-time')items[0].times.push('19:00');
  if(action==='remove-time')items[0].times=['14:00'];
  if(action==='dose')items[0].dose='2 mg';
  const result=report(await h.save(items,'17:00:00'));
  assert.equal(pairs(result.observation_assessment).length,action==='dose'?0:2);
  assert.equal(result.historical_observation_assessments.length,action==='dose'?1:0);
  assert.deepEqual(selected(result),selected(before));
  const assessment=action==='dose'?result.historical_observation_assessments[0].assessment:result.observation_assessment;
  assert.equal(assessment.groups[0].postTargetRate,1);
});

test('deleting all reminders retains results; adding the same reminder back never duplicates them',async()=>{
  const h=harness(),items=[med()];const before=report(await h.save(items));
  assert.deepEqual(selected(report(await h.save([],'17:00:00'))),selected(before));
  assert.deepEqual(selected(report(await h.save(items,'18:00:00'))),selected(before));
  assert.equal(h.get().versions.length,3);
});

test('completed pairs stay available after recording that medication has stopped',async()=>{
  const h=harness(),items=[med()];const before=report(await h.save(items));
  const result=report(await h.save(items,'17:00:00',{medicationStatus:'not_taking'}));
  assert.equal(result.tier,'L0');assert.deepEqual(selected(result),selected(before));
});

test('multiple reminders and a same-day time change keep each effective occurrence once',async()=>{
  const h=harness(),items=[med('A',['09:00']),med('B',['14:00'])];await h.save(items);
  items[1].times=['13:20'];await h.save(items,'12:00:00');
  items[1].enabled=false;await h.save(items,'16:00:00');items[1].enabled=true;const plan=await h.save(items,'17:00:00');
  const result=report(plan,{rows:[rows('2026-11-30',['08:30:00','11:00:00','13:30:00','16:00:00']),rows('2026-12-01',['08:30:00','11:00:00','12:50:00','15:20:00'])],
    history:[event('2026-11-30','09:00',['A']),event('2026-11-30','14:00',['B']),event('2026-12-01','09:00',['A']),event('2026-12-01','13:20',['B'])]});
  assert.equal(allPairs(result).length,4);assert.equal(new Set(allPairs(result).flatMap(pair=>pair.readingIds)).size,8);
  assert.equal(result.historical_observation_assessments.length,0);
});

test('changing a time back does not overwrite the interim schedule or backfill a passed dose',async()=>{
  const h=harness(),items=[med()];await h.save(items);items[0].times=['13:20'];await h.save(items,'12:00:00');
  items[0].times=['14:00'];const plan=await h.save(items,'17:00:00');
  const result=report(plan,{rows:[rows('2026-11-30'),rows('2026-12-01',['12:50:00','15:20:00'])],history:[event('2026-11-30','14:00'),event('2026-12-01','13:20'),event('2026-12-01','14:00')]});
  assert.equal(allPairs(result).length,2);assert.equal(allPairs(result)[1].doseAt,at('2026-12-01','13:20:00'));
});

test('undo still removes an archived confirmation and its measurements',async()=>{
  const h=harness(),items=[med()];await h.save(items);const plan=await h.save([],'17:00:00');
  const result=report(plan,{history:[event('2026-11-30','14:00'),event('2026-12-01','14:00'),{...event('2026-12-01','14:00'),action:'undone',at:at('2026-12-01','18:00:00')}]});
  assert.equal(allPairs(result).length,1);assert.equal(allPairs(result)[0].date,'2026-11-30');
});

test('history respects the selected report date window and does not borrow earlier-day pairs into today',async()=>{
  const h=harness(),items=[med()];await h.save(items);const plan=await h.save([],'08:00:00');
  assert.equal(allPairs(report(plan,{days:1})).length,0);assert.equal(allPairs(report(plan,{days:3})).length,1);
});

test('legacy disabled plans retain their saved enabled snapshot without a data migration or writes',async()=>{
  const h=harness(),items=[med()];const plan=copy(await h.save(items));plan.reminders[0].enabled=false;
  const before=h.writes();assert.equal(allPairs(report(plan)).length,2);assert.equal(h.writes(),before);
});

test('adding a simultaneous reminder requires both confirmations only during the new regimen',async()=>{
  const h=harness(),items=[med()];await h.save(items);items.push(med('B'));
  const plan=await h.save(items,'12:00:00');let result=report(plan);
  assert.equal(pairs(result.observation_assessment).length,1);
  assert.equal(allPairs(result).length,1);assert.equal(allPairs(result)[0].date,'2026-11-30');
  result=report(plan,{history:[event('2026-11-30','14:00'),event('2026-12-01','14:00',['A','B'])]});
  assert.equal(pairs(result.observation_assessment).length,2);assert.equal(allPairs(result).length,2);
  assert.deepEqual(copy(pairs(result.observation_assessment).find(pair=>pair.date==='2026-12-01').itemIds),['A','B']);
});

test('time edits made before a due dose apply immediately, including a change back to the original time',async()=>{
  const h=harness(),items=[med()];await h.save(items);items[0].times=['18:00'];await h.save(items,'10:00:00');
  items[0].times=['14:00'];const result=report(await h.save(items,'12:00:00'));
  assert.equal(allPairs(result).length,2);assert.equal(allPairs(result)[1].doseAt,at('2026-12-01','14:00:00'));
  assert.equal(result.historical_observation_assessments.length,0);
});
