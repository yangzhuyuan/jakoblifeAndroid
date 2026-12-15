const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'../pages/tabBar/main/Reminders/api');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name=>fs.readFileSync(path.join(root,name+'.js'),'utf8').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n');
const at=Date.parse('2026-11-27T10:15:00+08:00'),now=Date.parse('2026-11-27T12:00:00Z');
function run(zone,inputs){
 const script=`const getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;${source}
 const inputs=${JSON.stringify(inputs)};
 process.stdout.write(JSON.stringify(inputs.map(input=>{
   const original=JSON.stringify(input),report=buildMedicationReportV5(input),a=report.observation_assessment,g=a.groups[0];
   return {window:report.window,today:a.today,readings:report.readings.map(r=>({date:r.date,time:r.time,at:r.at})),
     confirmed:a.confirmedCount,bpConfirmed:a.bpConfirmedCount,confirmationDays:a.confirmationDays,
     daily:g&&g.daily.map(d=>({date:d.date,status:d.status,count:d.measurementCount,bpConfirmed:d.bpConfirmedCount})),
     pairedDays:g&&g.pairedDays,change:g&&g.change,doseConfirmed:report.regimen&&report.regimen.doses.confirmed,
     historyClocks:(input.history||[]).map(reminderEventClock),unchanged:original===JSON.stringify(input)};
 })));`;
 return JSON.parse(execFileSync(process.execPath,['-'],{input:script,env:{...process.env,TZ:zone},encoding:'utf8'}));
}
function readingFormats(){
 const base={sbp:118,dbp:79,device_id:'cuff',source:'cuff'};
 return [
  {...base,measuredAt:new Date(at).toISOString(),timezone:'Asia/Shanghai'},
  {...base,measuredAt:new Date(at).toISOString(),local_time:'2026-11-27 10:15:00'},
  {...base,measuredAt:new Date(at).toISOString(),measurementTimezone:'2026-11-27 10:15:00'},
  {...base,time:at,recordedOffsetMinutes:480},
  {...base,measuredAt:'2026-11-27T10:15:00+08:00'},
  {dateTime:'2026-11-27',deviceSn:'cuff',source:'cuff',object:{details:[{time:'10:15:00',timestamp:String(at/1000),highPressure:118,lowPressure:79}]}},
  {...base,dateTime:'2026-11-27',time:'10:15:00',timezone:'Asia/Shanghai'},
  {...base,dateTime:'2026-11-27',time:'10:15:00',recordedOffsetMinutes:480}
 ];
}
for(const zone of ['Asia/Shanghai','America/Los_Angeles','America/New_York','Europe/Berlin','Asia/Kathmandu'])
test('China November 27 readings keep the same date and instant in every report range: '+zone,()=>{
 const inputs=[1,3,7].flatMap(days=>readingFormats().map(row=>({now,days,calendarWeek:true,rows:[row]})));
 for(const result of run(zone,inputs)){
  assert.deepEqual(result.readings,[{date:'2026-11-27',time:'10:15:00',at}]);
  assert.equal(result.daily.find(d=>d.date==='2026-11-27').count,0);
  assert.ok(!result.daily.some(d=>d.date==='2026-11-26'&&d.count));assert.ok(result.unchanged);
 }
});

test('confirmed BP and medication stay on the original day with offsets, saved zones, and legacy occurrence timestamps',()=>{
 const event={date:'2026-11-27',time:'10:15',scheduledAt:at,at,action:'completed',itemIds:['one']};
 const variants=[{...event,recordedAt:at,recordedOffsetMinutes:480,recordedTimeZone:'Asia/Shanghai'},
  {...event,recordedTimeZone:'Asia/Shanghai'},event];
 const inputs=variants.map(e=>({now,days:7,calendarWeek:true,history:[{...e,kind:'medication'}],bpHistory:[{...e,kind:'bp'}]}));
 for(const result of run('America/Los_Angeles',inputs)){
  assert.equal(result.confirmed,1);assert.equal(result.bpConfirmed,1);
  const day=result.confirmationDays.find(d=>d.date==='2026-11-27');assert.equal(day.confirmedCount,1);assert.equal(day.bpConfirmedCount,1);
  assert.equal(result.confirmationDays.find(d=>d.date==='2026-11-26').bpConfirmedCount,0);
  assert.deepEqual(result.historyClocks,[{date:'2026-11-27',time:'10:15'}]);assert.ok(result.unchanged);
 }
});

test('new overseas measurements keep their own local date instead of being forced into the original China date',()=>{
 const input={now:Date.parse('2026-11-27T04:00:00Z'),days:7,calendarWeek:true,rows:[
  {sbp:118,dbp:79,device_id:'cuff',source:'cuff',measuredAt:'2026-11-27T10:15:00+08:00',timezone:'Asia/Shanghai'},
  {sbp:120,dbp:80,device_id:'cuff',source:'cuff',measuredAt:'2026-11-26T18:30:00-08:00',timezone:'America/Los_Angeles'}]};
 const [result]=run('America/Los_Angeles',[input]);assert.equal(result.today,'2026-11-26');
 assert.deepEqual(result.readings.map(row=>row.date),['2026-11-27','2026-11-26']);
 assert.equal(result.daily.find(day=>day.date==='2026-11-26').count,0);
 assert.equal(result.daily.find(day=>day.date==='2026-11-27').status,'UPCOMING');
 assert.equal(result.daily.find(day=>day.date==='2026-11-28').status,'UPCOMING');
});

test('already-measured November 27 stays assessed when the viewing phone is still on November 26',()=>{
 const item={id:'med',name:'test',dose:'1 tablet',enabled:true,times:['10:15'],weekdays:[1,2,3,4,5,6,7]};
 const changed='2026-11-27T11:00:00+08:00',edited={...item,times:['13:00']};
 const input={now:Date.parse('2026-11-27T12:30:00+08:00'),days:7,calendarWeek:true,
  plan:{medicationStatus:'taking',reminders:[edited],target:{source:'doctor',confirmed:true,sbp:135,dbp:85},versions:[
   {id:'old',medicationStatus:'taking',startedAt:'2026-11-01T00:00:00+08:00',endedAt:changed,timezone:'Asia/Shanghai',items:[item]},
   {id:'new',medicationStatus:'taking',startedAt:changed,timezone:'Asia/Shanghai',items:[edited]}]},
  history:[{kind:'medication',date:'2026-11-27',time:'10:15',scheduledAt:at,at,confirmedAt:at,action:'completed',itemIds:['med'],recordedOffsetMinutes:480}],
  bpHistory:[{kind:'bp',date:'2026-11-27',time:'10:16',scheduledAt:at+60000,at:at+60000,action:'completed',itemIds:['bp'],recordedOffsetMinutes:480}],
  rows:[{measuredAt:'2026-11-27T09:45:00+08:00',timezone:'Asia/Shanghai',sbp:151,dbp:94,device_id:'cuff',source:'cuff'},
   {measuredAt:'2026-11-27T12:15:00+08:00',timezone:'Asia/Shanghai',sbp:130,dbp:80,device_id:'cuff',source:'cuff'}]};
 const [home]=run('Asia/Shanghai',[input]),[abroad]=run('America/Los_Angeles',[input]);
 assert.equal(home.today,'2026-11-27');assert.equal(abroad.today,'2026-11-26');
 assert.deepEqual(home.readings,abroad.readings);assert.deepEqual(home.change,abroad.change);
 assert.equal(abroad.pairedDays,1);assert.equal(abroad.doseConfirmed,1);
 const day=abroad.daily.find(d=>d.date==='2026-11-27');assert.equal(day.status,'TARGET');assert.equal(day.count,2);assert.equal(day.bpConfirmed,1);
 input.plan.reminders=[item];
 for(const zone of ['Asia/Shanghai','America/Los_Angeles']) { const [matched]=run(zone,[input]);assert.equal(matched.pairedDays,1);assert.equal(matched.daily.find(d=>d.date==='2026-11-27').status,'TARGET'); }
 input.rows=[{...input.rows[1],measuredAt:'2026-11-28T12:15:00+08:00'}];
 assert.equal(run('America/Los_Angeles',[input])[0].readings.length,0,'future instants remain excluded');
});

test('overseas November 26 readings keep their recorded date after switching to China on November 27',()=>{
 const measured=Date.parse('2026-11-26T18:15:00-08:00'),viewed=Date.parse('2026-11-26T20:30:00-08:00');
 const base={sbp:118,dbp:79,device_id:'cuff',source:'cuff'};
 const formats=[
  {...base,measuredAt:new Date(measured).toISOString(),timezone:'America/Los_Angeles'},
  {...base,measuredAt:new Date(measured).toISOString(),local_time:'2026-11-26 18:15:00'},
  {...base,measuredAt:new Date(measured).toISOString(),measurementTimezone:'2026-11-26 18:15:00'},
  {...base,time:measured,recordedOffsetMinutes:-480},
  {...base,measuredAt:'2026-11-26T18:15:00-08:00'},
  {dateTime:'2026-11-26',deviceSn:'cuff',source:'cuff',object:{details:[{time:'18:15:00',timestamp:String(measured/1000),highPressure:118,lowPressure:79}]}},
  {...base,dateTime:'2026-11-26',time:'18:15:00',timezone:'America/Los_Angeles'},
  {...base,dateTime:'2026-11-26',time:'18:15:00',recordedOffsetMinutes:-480}
 ];
 const inputs=[3,7].flatMap(days=>formats.map(row=>({now:viewed,days,calendarWeek:true,rows:[row]})));
 const abroad=run('America/Los_Angeles',inputs),china=run('Asia/Shanghai',inputs);
 china.forEach((result,index)=>{
  assert.equal(abroad[index].today,'2026-11-26');assert.equal(result.today,'2026-11-27');
  assert.deepEqual(result.readings,[{date:'2026-11-26',time:'18:15:00',at:measured}]);
  assert.deepEqual(result.readings,abroad[index].readings);
  assert.equal(result.daily.find(day=>day.date==='2026-11-26').count,0);
  assert.equal(result.daily.find(day=>day.date==='2026-11-27').count,0);assert.ok(result.unchanged);
 });
 const [today]=run('Asia/Shanghai',[{now:viewed,days:1,rows:[formats[0]]}]);
 assert.equal(today.readings.length,0,'current-day view must not relabel an overseas previous-day reading as today');
});

test('overseas confirmed pair and target result remain on November 26 after switching to China',()=>{
 const confirmed=Date.parse('2026-11-26T18:15:00-08:00');
 const item={id:'med',name:'test',dose:'1 tablet',enabled:true,times:['18:15'],weekdays:[1,2,3,4,5,6,7]};
 const input={now:Date.parse('2026-11-26T20:30:00-08:00'),calendarWeek:true,
  plan:{medicationStatus:'taking',reminders:[item],target:{source:'doctor',confirmed:true,sbp:135,dbp:85},versions:[
   {id:'overseas',medicationStatus:'taking',startedAt:'2026-11-01T00:00:00-08:00',timezone:'America/Los_Angeles',items:[item]}]},
  history:[{kind:'medication',date:'2026-11-26',time:'18:15',scheduledAt:confirmed,at:confirmed,confirmedAt:confirmed,action:'completed',itemIds:['med'],recordedOffsetMinutes:-480}],
  bpHistory:[{kind:'bp',date:'2026-11-26',time:'18:16',scheduledAt:confirmed+60000,at:confirmed+60000,action:'completed',itemIds:['bp'],recordedOffsetMinutes:-480}],
  rows:[{measuredAt:'2026-11-26T17:45:00-08:00',timezone:'America/Los_Angeles',sbp:151,dbp:94,device_id:'cuff',source:'cuff'},
   {measuredAt:'2026-11-26T20:15:00-08:00',timezone:'America/Los_Angeles',sbp:130,dbp:80,device_id:'cuff',source:'cuff'}]};
 const scenarios=[{sbp:130,dbp:80,status:'TARGET'},{sbp:145,dbp:90,status:'HIGH'},{sbp:85,dbp:55,status:'LOW'},
  {sbp:130,dbp:80,status:'NEAR_TARGET',noTarget:true},{sbp:130,dbp:80,status:'MEASURED',unpaired:true}];
 const inputs=[3,7].flatMap(days=>scenarios.map(s=>({...input,days,plan:{...input.plan,target:s.noTarget?null:input.plan.target},
  rows:s.unpaired?[input.rows[0]]:[input.rows[0],{...input.rows[1],sbp:s.sbp,dbp:s.dbp}]})));
 const abroad=run('America/Los_Angeles',inputs),china=run('Asia/Shanghai',inputs);
 china.forEach((result,index)=>{
  const scenario=scenarios[index%scenarios.length],day=result.daily.find(d=>d.date==='2026-11-26');
  assert.deepEqual(result.readings,abroad[index].readings);assert.deepEqual(result.change,abroad[index].change);
  assert.equal(result.pairedDays,scenario.unpaired?0:1);assert.equal(result.doseConfirmed,1);
  assert.equal(result.confirmed,1);assert.equal(result.bpConfirmed,1);assert.equal(day.bpConfirmed,1);
  assert.equal(day.status,scenario.status);assert.deepEqual(day,abroad[index].daily.find(d=>d.date==='2026-11-26'));
  assert.deepEqual(result.historyClocks,[{date:'2026-11-26',time:'18:15'}]);assert.ok(result.unchanged);
 });
});
