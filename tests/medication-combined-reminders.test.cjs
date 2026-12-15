const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const originalTZ=process.env.TZ;process.env.TZ='Asia/Shanghai';
test.after(()=>{if(originalTZ===undefined)delete process.env.TZ;else process.env.TZ=originalTZ;});
const root=path.join(__dirname,'../pages/tabBar/main/Reminders/api');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name=>fs.readFileSync(path.join(root,name+'.js'),'utf8').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n');
const build=vm.runInNewContext(source+';buildMedicationReportV5',{Date,Intl});
const copy=value=>JSON.parse(JSON.stringify(value));
const at=(date,time)=>Date.parse(date+'T'+time+'+08:00');
const item=(id,times)=>({id,name:id,dose:'1 mg',enabled:true,times,weekdays:[1,2,3,4,5,6,7]});
const event=(date,time,id='A')=>({kind:'medication',date,time,itemIds:[id],action:'completed',
  at:at(date,time+':00'),confirmedAt:at(date,time+':00'),scheduledAt:at(date,time+':00'),recordedTimeZone:'Asia/Shanghai'});
const row=(date,values)=>({dateTime:date,deviceSn:'account-test',object:{details:values.map(([time,highPressure,lowPressure])=>({time,highPressure,lowPressure,timestamp:String(at(date,time)/1000)}))}});
function fixture(days=1,mode='new-reminder') {
  const morning=item('A',['08:00']),afternoon=item('B',['14:00']),changed='2026-12-01T11:00:00+08:00';
  const current=mode==='extra-time'?[{...morning,times:['08:00','14:00']}]:[copy(morning),afternoon];
  return {days,now:at('2026-12-01','17:00:00'),calendarWeek:days===7,displayTimezone:'Asia/Shanghai',queryAccountId:'account-test',
    plan:{medicationStatus:'taking',reminders:current,versions:[
      {id:'old',startedAt:'2026-11-01T00:00:00+08:00',endedAt:changed,timezone:'Asia/Shanghai',medicationStatus:'taking',items:[morning]},
      {id:'new',startedAt:changed,endedAt:null,timezone:'Asia/Shanghai',medicationStatus:'taking',items:current}]},
    history:[event('2026-11-30','08:00'),event('2026-12-01','08:00'),event('2026-12-01','14:00',mode==='extra-time'?'A':'B')],
    rows:[row('2026-11-30',[['07:30:00',160,100],['10:00:00',140,85]]),
      row('2026-12-01',[['07:30:00',150,95],['10:00:00',124,74],['13:30:00',140,85],['16:00:00',126,76]])]};
}
function report(input) {
  const before=JSON.stringify(input),result=build(input);assert.equal(JSON.stringify(input),before,'reporting cannot mutate input');return result;
}
const group=result=>result.observation_assessment.groups[0];

for(const mode of ['new-reminder','extra-time'])for(const days of [1,3,7])test(`${days} days: ${mode} at 11:00 combines the completed 08:00 pair and the new 14:00 pair`,()=>{
  const result=report(fixture(days,mode)),g=group(result),today=g.daily.find(day=>day.date==='2026-12-01');
  assert.equal(result.historical_observation_assessments.length,0);
  assert.equal(g.pairs.length,days===1?2:3);assert.equal(g.pairedDays,days===1?1:2);
  assert.equal(g.measurementCount,days===1?4:6);assert.equal(new Set(g.pairs.flatMap(pair=>pair.readingIds)).size,g.measurementCount);
  assert.deepEqual(copy(today.before),{sbp:145,dbp:90});assert.deepEqual(copy(today.after),{sbp:125,dbp:75});
  assert.equal(today.conclusion,'GOOD_RESPONSE');assert.equal(today.matrix,'single-day-v1');
  assert.equal(g.targetDays,1);assert.equal(g.postTargetRate,days===1?1:0.5);
  assert.equal(g.matrix,days===1?'single-day-v1':'multi-day-v2');
  assert.deepEqual(copy(g.before),days===1?{sbp:145,dbp:90}:{sbp:152.5,dbp:95});
  assert.deepEqual(copy(g.after),days===1?{sbp:125,dbp:75}:{sbp:132.5,dbp:80});
  assert.equal(result.observation_assessment.scheduleChanges.length,1);
  assert.equal(result.observation_assessment.scheduleChanges[0].at,'2026-12-01T11:00:00+08:00');
  assert.equal(result.readings.length,g.measurementCount);
});

test('the old morning pair stays byte-for-byte equivalent after adding the afternoon reminder',()=>{
  const input=fixture(),before=copy(input);before.now=at('2026-12-01','10:30:00');
  before.plan.reminders=before.plan.versions[0].items;before.plan.versions=[{...before.plan.versions[0],endedAt:null}];
  const oldPair=copy(group(report(before)).pairs[0]),combinedPair=copy(group(report(input)).pairs.find(pair=>pair.doseAt===at('2026-12-01','08:00:00')));
  assert.deepEqual(combinedPair,oldPair);
});

for(const state of ['unconfirmed','undone','missing-before','missing-after','outside-window'])test(state+' afternoon cannot change the completed morning assessment',()=>{
  const input=fixture();
  if(state==='unconfirmed')input.history.pop();
  if(state==='undone')input.history.push({...event('2026-12-01','14:00','B'),action:'undone',at:at('2026-12-01','16:30:00')});
  if(state==='missing-before')input.rows[1].object.details.splice(2,1);
  if(state==='missing-after')input.rows[1].object.details.pop();
  if(state==='outside-window')input.rows[1].object.details[3]={time:'16:30:01',timestamp:String(at('2026-12-01','16:30:01')/1000),highPressure:190,lowPressure:125};
  const r=report(input),g=group(r);assert.equal(g.pairs.length,1);assert.equal(g.pairedDays,1);
  assert.deepEqual(copy(g.before),{sbp:150,dbp:95});assert.deepEqual(copy(g.after),{sbp:124,dbp:74});
  assert.equal(g.postTargetRate,1);assert.equal(r.observation_assessment.risks.length,0);
});

test('new reminders cannot generate past-day doses or retroactively capture earlier same-day slots',()=>{
  const input=fixture(3);input.plan.reminders[1].times=['09:00','14:00'];
  input.history.push(event('2026-11-30','14:00','B'),event('2026-12-01','09:00','B'));
  input.rows.push(row('2026-11-30',[['13:30:00',150,95],['16:00:00',120,70]]),row('2026-12-01',[['08:30:00',150,95],['11:00:00',120,70]]));
  const g=group(report(input));assert.equal(g.pairs.length,3);
  assert.deepEqual(copy(g.pairs.filter(pair=>pair.itemIds.includes('B')).map(pair=>pair.doseAt)),[at('2026-12-01','14:00:00')]);
});

test('closing and reopening the afternoon reminder preserves both completed pairs without duplication',()=>{
  const input=fixture(),second=input.plan.versions[1];second.endedAt='2026-12-01T16:10:00+08:00';
  const off={...copy(second),id:'off',startedAt:second.endedAt,endedAt:'2026-12-01T16:20:00+08:00'};off.items[1].enabled=false;
  const on={...copy(second),id:'on',startedAt:off.endedAt,endedAt:null};input.plan.versions.push(off,on);input.plan.reminders=on.items;
  const g=group(report(input));assert.equal(g.pairs.length,2);assert.equal(g.pairedDays,1);assert.equal(new Set(g.pairs.flatMap(pair=>pair.readingIds)).size,4);
});

test('adding a reminder during a post-dose window retains that dose and its later reading',()=>{
  const input=fixture();input.plan.versions[0].endedAt=input.plan.versions[1].startedAt='2026-12-01T09:00:00+08:00';
  const g=group(report(input));assert.equal(g.pairs.length,2);assert.equal(g.pairs[0].afterTime,'2026-12-01 10:00:00');
});

test('overlapping old/new windows use one assignment per reading, including ambiguous ties',()=>{
  const input=fixture();input.plan.versions[0].endedAt=input.plan.versions[1].startedAt='2026-12-01T09:00:00+08:00';
  input.plan.reminders[1].times=['10:30'];input.history[2]=event('2026-12-01','10:30','B');
  input.rows=[row('2026-12-01',[['07:30:00',150,95],['10:00:00',124,74],['12:30:00',126,76]])];
  const g=group(report(input));assert.equal(g.pairs.length,0);assert.equal(g.measurementCount,2);
  assert.ok(!report(input).readings.some(reading=>reading.time==='10:00:00'),'equidistant old-post/new-pre reading is not counted twice');
});

for(const change of ['dose','drug','replacement','gap','status','timezone'])test(change+' still keeps independent regimen assessments',()=>{
  const input=fixture(3),[old,current]=input.plan.versions;
  if(change==='dose')current.items[0].dose='2 mg';
  if(change==='drug')current.items[0].clinical={drugName:'Different'};
  if(change==='replacement')current.items=current.items.filter(item=>item.id==='B');
  if(change==='gap')old.endedAt='2026-12-01T10:00:00+08:00';
  if(change==='status')old.medicationStatus='not_taking';
  if(change==='timezone')current.timezone='America/Los_Angeles';
  input.plan.reminders=current.items;
  const g=group(report(input));assert.equal(g.pairs.length,1);assert.equal(g.pairs[0].doseAt,at('2026-12-01','14:00:00'));
});

test('a removed and re-added medicine with a changed dose cannot bridge its earlier readings through another reminder',()=>{
  const input=fixture(3),a=input.plan.versions[0].items[0],b=copy(input.plan.versions[1].items[1]);
  input.plan.versions[0].items.push(copy(b));
  input.plan.versions[1].items=[copy(b)];input.plan.versions[1].endedAt='2026-12-01T12:00:00+08:00';
  const latest={...copy(input.plan.versions[1]),id:'readded',startedAt:input.plan.versions[1].endedAt,endedAt:null,items:[{...copy(a),dose:'2 mg'},copy(b)]};
  input.plan.versions.push(latest);input.plan.reminders=latest.items;
  assert.equal(group(report(input)).pairs.length,1,'old A dose cannot enter the new A-dose assessment');
});

test('localized UI marks combined reminders without changing the pairing or matrix components',()=>{
  const component=fs.readFileSync(path.join(root,'../components/MedicationObservationAssessment.vue'),'utf8');
  assert.match(component,/assessment\.scheduleChanges && assessment\.scheduleChanges\.length/);
  const language=vm.runInNewContext(fs.readFileSync(path.join(root,'../../../../api/language.js'),'utf8').replace('export default','module.exports='),{module:{exports:{}}});
  for(const locale of ['zh-CN','en-US','ar','es'])for(const key of ['用药报告提醒合并说明','用药报告合并汇总'])assert.ok(language[locale][key]);
});
