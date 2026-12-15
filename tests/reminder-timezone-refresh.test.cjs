const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const source=[read('pages/api/unitls/timezone.js'),...['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'].map(name=>read('pages/tabBar/main/Reminders/api/'+name+'.js'))]
 .map(text=>text.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n');
function run(jsZone,script){
 const setup=`const assert=require('node:assert/strict');
 let nativeZone=${JSON.stringify(jsZone)};const nativeIntl=Intl;
 const offsetAt=(at)=>{
   const f=new nativeIntl.DateTimeFormat('en-GB',{timeZone:nativeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
   const parts=f.formatToParts(new Date(at)),p=k=>parts.find(v=>v.type===k).value;
   return (Date.parse(['year','month','day'].map(p).join('-')+'T'+['hour','minute','second'].map(p).join(':')+'Z')-Math.floor(at/1000)*1000)/60000;
 };
 const plus={os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>nativeZone,getOffset:at=>offsetAt(at)*60000})})}};
 ${source}
 ${script}`;
 return execFileSync(process.execPath,['-'],{input:setup,env:{...process.env,TZ:jsZone},encoding:'utf8'}).trim();
}
for(const jsZone of ['Asia/Shanghai','America/Los_Angeles'])test('current reminder dates change both ways without restarting a WebView cached in '+jsZone,()=>{
 const output=run(jsZone,`
 const now=Date.parse('2026-11-27T04:30:00Z'),item={id:'one',enabled:true,times:['08:00'],weekdays:[1,2,3,4,5,6,7]},before=JSON.stringify(item);
 for(const zone of ['Asia/Shanghai','America/Los_Angeles','Asia/Kathmandu','Asia/Shanghai']){
   nativeZone=zone;
   const expectedDate=zone==='America/Los_Angeles'?'2026-11-26':'2026-11-27';
   assert.equal(reminderPhoneDate(now),expectedDate);assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone,${JSON.stringify(jsZone)});
   const slots=reminderOccurrences([item],'medication',now);
   assert.equal(slots[0].date,expectedDate);assert.equal(slots[0].time,'08:00');assert.equal(currentReminderOccurrence(slots,now).date,expectedDate);
   const local=new Date(slots[0].at+offsetAt(slots[0].at)*60000).toISOString();assert.equal(local.slice(0,16),expectedDate+'T08:00');
   for(const days of [1,3,7]){
     const report=buildMedicationReportV5({now,days,calendarWeek:true});assert.equal(report.observation_assessment.today,expectedDate);
     if(days===7){assert.equal(report.window.start,'2026-11-23');assert.equal(report.window.end,'2026-11-29');}
     else assert.equal(report.window.end,expectedDate);
   }
 }
 assert.equal(JSON.stringify(item),before);console.log('ok');`);assert.equal(output,'ok');
});
test('original measurements, confirmations and attainment stay unchanged while the live viewing timezone changes',()=>{
 assert.equal(run('Asia/Shanghai',`
 const now=Date.parse('2026-11-27T04:30:00Z'),at=Date.parse('2026-11-27T10:00:00+08:00');
 const item={id:'one',name:'test',times:['10:00'],enabled:true,weekdays:[1,2,3,4,5,6,7]};
 const input={now,days:7,calendarWeek:true,plan:{medicationStatus:'taking',reminders:[item],target:{source:'doctor_advice',confirmedBy:'user',confirmed:true,sbp:135,dbp:85},versions:[{id:'v',startedAt:'2026-11-01T00:00:00+08:00',medicationStatus:'taking',timezone:'Asia/Shanghai',items:[item]}]},
 history:[{kind:'medication',date:'2026-11-27',time:'10:00',scheduledAt:at,at,confirmedAt:at,recordedOffsetMinutes:480,action:'completed',itemIds:['one']}],
 bpHistory:[{kind:'bp',date:'2026-11-27',time:'12:00',scheduledAt:at+7200000,at:at+7200000,recordedOffsetMinutes:480,action:'completed',itemIds:['bp']}],
 rows:[{measuredAt:'2026-11-27T09:30:00+08:00',timezone:'Asia/Shanghai',sbp:151,dbp:94,source:'cuff',device_id:'one'},
 {measuredAt:'2026-11-27T12:00:00+08:00',timezone:'Asia/Shanghai',sbp:130,dbp:80,source:'cuff',device_id:'one'}]};
 const original=JSON.stringify(input),home=buildMedicationReportV5(input);
 for(const zone of ['America/Los_Angeles','Asia/Kathmandu','Asia/Shanghai']){
  nativeZone=zone;const report=buildMedicationReportV5(input),a=report.observation_assessment,g=a.groups[0];
  assert.deepEqual(report.readings,home.readings);assert.equal(a.confirmedCount,1);assert.equal(a.bpConfirmedCount,1);
  assert.equal(g.pairedDays,1);assert.equal(g.postTargetRate,1);assert.equal(g.daily.find(d=>d.date==='2026-11-27').status,'TARGET');
  assert.deepEqual(g.change,home.observation_assessment.groups[0].change);assert.equal(JSON.stringify(input),original);
 }
 console.log('ok');`),'ok');
});
test('live timezone changes update the Monday week boundary and year boundary without changing the selected range',()=>{
 assert.equal(run('Asia/Shanghai',`
 for(const [stamp,zone,today,first,last]of[
  ['2026-11-23T04:30:00Z','Asia/Shanghai','2026-11-23','2026-11-23','2026-11-29'],
  ['2026-11-23T04:30:00Z','America/Los_Angeles','2026-11-22','2026-11-16','2026-11-22'],
  ['2027-01-01T00:30:00Z','America/Los_Angeles','2026-12-31','2026-12-28','2027-01-03']]){
  nativeZone=zone;const report=buildMedicationReportV5({now:Date.parse(stamp),days:7,calendarWeek:true});
  assert.equal(report.observation_assessment.today,today);assert.deepEqual(report.window,{start:first,end:last,days:7});
 }
 console.log('ok');`),'ok');
});
test('native-zone conversion retains DST gap/fold rules and non-integer-hour offsets despite a cached JS zone',()=>{
 assert.equal(run('Asia/Shanghai',`
 for(const [zone,date,time,expected]of[
  ['America/New_York','2026-03-08','02:30','2026-03-08T07:30:00Z'],
  ['America/New_York','2026-11-01','01:30','2026-11-01T05:30:00Z'],
  ['Asia/Kathmandu','2026-11-27','08:00','2026-11-27T02:15:00Z'],
  ['Australia/Adelaide','2026-11-27','08:00','2026-11-26T21:30:00Z']]){
  nativeZone=zone;assert.equal(reminderPhoneInstant(date,time),Date.parse(expected));
 }
 nativeZone='America/Los_Angeles';globalThis.Intl=undefined;
 assert.equal(reminderPhoneInstant('2026-11-26','08:00'),Date.parse('2026-11-26T08:00:00-08:00'));
 console.log('ok');`),'ok');
});
test('same current offset does not hide different future DST rules',()=>{
 assert.equal(run('UTC',`
 nativeZone='Europe/London';getDeviceTimezoneOffsetMinutes=()=>0; // iOS current offset while the JS zone is still UTC.
 assert.equal(reminderPhoneInstant('2026-03-30','08:00'),Date.parse('2026-03-30T07:00:00Z'));
 console.log('ok');`),'ok');
});
