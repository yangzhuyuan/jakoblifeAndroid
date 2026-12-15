const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const strip = source => source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const plain = value => JSON.parse(JSON.stringify(value)), tick = () => new Promise(setImmediate);
function clockAt(at, zone, offset) {
  if (!zone) return Number.isFinite(offset) ? {date:new Date(at+offset*60000).toISOString().slice(0,10),time:new Date(at+offset*60000).toISOString().slice(11,19),timezone:''} : null;
  const parts = new Intl.DateTimeFormat('en-GB', {timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at));
  const p = key => parts.find(x => x.type === key).value;
  return {date:['year','month','day'].map(p).join('-'),time:['hour','minute','second'].map(p).join(':'),timezone:zone};
}
function measurementSetup() {
  let zone = 'Asia/Shanghai', nativeReads = 0, user = 'one';
  const c = vm.createContext({Date,Intl,console:{log(){},warn(){}},setTimeout,clearTimeout,
    getDeviceTimeZone:()=>{nativeReads++;return zone;},getDeviceTimezoneOffsetMinutes:()=>480,
    uni:{getStorageSync:key=>key==='token'?'token':user}});
  vm.runInContext(strip(read('pages/api/unitls/measurementTime.js')),c);
  const source = read('pages/tabBar/main/Main.vue');
  const method = name => {
    const start=source.search(new RegExp('^\\t{3}(?:async )?'+name+'\\(','m'));
    assert.ok(start>=0,name);const end=source.indexOf('\n\t\t\t},',start)+6;
    return vm.runInContext('({'+source.slice(start,end)+'})',c)[name];
  };
  const page={};
  for(const name of ['normalizeDateTimeKey','normalizeUnixTimestamp','datatime','formatTimestampKey','formatPhoneLocalTimestampKey','parseLocalDateTimeToUnix',
    'getExistingBloodPressureTimeSet','getExistingHeartRateMap','buildHistoryDedupLookup','isBpw1HrConsumedByBp','isBpw1HrCoveredByBpPair','isBpw1HrAlreadyKnown','rememberBpw1HrUploadKey'])page[name]=method(name);
  return {c,page,method,reads:()=>nativeReads,zone:value=>{zone=value;},user:value=>{user=value;}};
}
test('history timestamp batches reuse native zone reads but the next batch sees travel and retains DST ambiguity',()=>{
  const h=measurementSetup(),first=h.c.createMeasurementTimeBatch();
  for(let i=0;i<1000;i++) {
    assert.equal(first.parse('2026-11-29 22:33:55'),1795962835);
    assert.equal(first.format(1795962835),'2026-11-29 22:33:55');
  }
  assert.equal(h.reads(),1);
  h.zone('America/Los_Angeles');const second=h.c.createMeasurementTimeBatch();
  assert.equal(second.parse('2026-11-29 22:33:55'),1796020435);assert.equal(h.reads(),2);
  for(const wall of ['2026-03-08 02:30:00','2026-11-01 01:30:00'])assert.equal(second.parse(wall),h.c.parsePhoneMeasurementTime(wall));
});
test('large server dedup maps keep wall, absolute and minute keys without per-row native calls',()=>{
  const h=measurementSetup(),base=1795962835;
  const details=Array.from({length:500},(_,i)=>({timestamp:base+i*60,time:clockAt((base+i*60)*1000,'Asia/Shanghai').time,highPressure:120,lowPressure:80,heartrate:70+i%10}));
  h.page.boolserverData={data:[{dateTime:'2026-11-29',object:{details}}]};
  const bp=h.page.getExistingBloodPressureTimeSet(),hr=h.page.getExistingHeartRateMap();
  assert.equal(h.reads(),2);
  for(const row of details) {
    assert.ok(bp.has(String(row.timestamp)));assert.ok(bp.has(String(Math.floor(row.timestamp/60)*60)));
    assert.equal(hr.get(String(row.timestamp)),row.heartrate);
    assert.equal(hr.get('2026-11-29 '+row.time),row.heartrate);
  }
});
test('BPW1 historical pairing still prefers exact times and consumes each HR once within 30 seconds',()=>{
  const h=measurementSetup();h.page.isValidBpw1HeartRate=value=>Number(value)>0;
  const bp=(time,id)=>({date:'2026-12-01',time,highPressure:120,lowPressure:80,id});
  const hr=(time,heartRate)=>({date:'2026-12-01',time,heartRate});
  const result=h.method('pairBpw1HistoryBpWithHr').call(h.page,
    [bp('13:15:00','first'),bp('13:15:00','duplicate'),bp('13:16:00','near'),bp('13:17:00','unmatched')],
    [hr('13:14:59',72),hr('13:15:00',75),hr('13:16:29',76),hr('13:17:31',77),hr('13:17:00',0)]);
  assert.deepEqual(plain(result.pairs.map(p=>[p.bp.id,p.hr.heartRate,p.skew])),[['first',75,0],['near',76,29]]);
  assert.deepEqual(plain(result.leftoverHr.map(r=>r.heartRate)),[72,77]);
  assert.deepEqual(plain(result.unmatchedBp.map(r=>r.bp.id)),['unmatched']);
  assert.equal(h.reads(),1);
});

test('BPW1 large HR backfill yields to clicks, stays chronological, and skips successful duplicates',async()=>{
  const h=measurementSetup(),sent=[],base=1796000000;let frames=0;
  h.c.setTimeout=(fn,ms)=>setTimeout(()=>{frames++;fn();},0);
  const records=Array.from({length:60},(_,i)=>({...clockAt((base+i*60)*1000,'Asia/Shanghai'),heartRate:70+i%10})).reverse();
  records.push({...records[4]});
  Object.assign(h.page,{$url_APP_IP:'api',queryBloodPressureData:async()=>{},isValidBpw1HeartRate:n=>n>0,
    Watch_Historical_data:async(mac,sys,dia,hr,sn,ts,raw,options)=>{sent.push({ts,raw,hr,frames,batch:options.historyRecords.length});return {code:200};}});
  await h.method('uploadBpw1HeartRateMissingInDb').call(h.page,'mac','watch',records);
  assert.equal(sent.length,60);assert.ok(frames>=6);assert.ok(sent[0].frames>=4);
  assert.deepEqual(sent.map(r=>r.ts),Array.from({length:60},(_,i)=>base+i*60));
  assert.ok(sent.every(row=>row.batch===61),'the original full selection list is retained for timezone review');
  await h.method('uploadBpw1HeartRateMissingInDb').call(h.page,'mac','watch',records);
  assert.equal(sent.length,60,'already-sent records stay deduplicated on the next batch');
});
test('a user change while a BPW1 history batch yields never posts the old account records',async()=>{
  const h=measurementSetup();let sent=0;
  h.c.setTimeout=fn=>setTimeout(()=>{h.user('two');fn();},0);
  Object.assign(h.page,{$url_APP_IP:'api',queryBloodPressureData:async()=>{},isValidBpw1HeartRate:()=>true,Watch_Historical_data:async()=>{sent++;return {code:200};}});
  const rows=Array.from({length:60},(_,i)=>({...clockAt((1796000000+i*60)*1000,'Asia/Shanghai'),heartRate:75}));
  await h.method('uploadBpw1HeartRateMissingInDb').call(h.page,'mac','watch',rows);assert.equal(sent,0);
});
test('reminder occurrence calculation reads the current native zone once and formats each distinct slot once',()=>{
  let nativeReads=0,constructors=0,zone='Asia/Shanghai';
  const c=vm.createContext({Date,Intl:{DateTimeFormat:function(...args){constructors++;return new Intl.DateTimeFormat(...args);}},
    getDeviceTimeZone:()=>{nativeReads++;return zone;},getDeviceTimezoneOffsetMinutes:()=>480});
  vm.runInContext(strip(read('pages/tabBar/main/Reminders/api/healthReminders.js')),c);
  const reminders=Array.from({length:10},(_,i)=>({id:String(i),enabled:true,weekdays:[1,2,3,4,5,6,7],times:['08:00','13:20','20:00']}));
  const now=Date.parse('2026-12-01T03:00:00Z'),rows=c.reminderOccurrences(reminders,'medication',now);
  assert.equal(rows.length,24);assert.equal(nativeReads,1);assert.equal(constructors,2);
  assert.ok(rows.every(row=>row.items.length===10));assert.equal(rows[0].at,Date.parse('2026-12-01T00:00:00Z'));
  zone='America/Los_Angeles';const next=c.reminderOccurrences(reminders,'medication',now);
  assert.equal(nativeReads,2);assert.equal(next[0].date,'2026-11-30');assert.equal(next[0].at,Date.parse('2026-11-30T16:00:00Z'));
});
test('report timezone evidence is converted per zone, not for every reading/history combination',()=>{
  let conversions=0;const c=vm.createContext({Date,Intl,analysisClockAt:(...args)=>{conversions++;return clockAt(...args);}});
  vm.runInContext(strip(read('pages/tabBar/main/Reminders/api/medicationReportV5.js')),c);
  const base=Date.parse('2026-12-01T04:00:00Z'),now=base+10*3600000;
  const readings=Array.from({length:200},(_,i)=>({id:String(i),at:base+i*1000,displayTimezone:'America/Los_Angeles'}));
  const history=Array.from({length:200},(_,i)=>({kind:'medication',at:base+i*5000,recordedTimeZone:'Asia/Shanghai',recordedOffsetMinutes:480}));
  const output=c.v5ObservationClocks(readings,[],history,now);
  assert.equal(conversions,400);assert.ok(output.every(row=>row.scheduleClock.date==='2026-12-01'));
  conversions=0;const recorded=readings.map(row=>({...row,recordedClock:clockAt(row.at,'America/Los_Angeles')}));
  const kept=c.v5ObservationClocks(recorded,[],history,now);
  assert.equal(conversions,0);assert.ok(kept.every((row,i)=>row.scheduleClock===recorded[i].recordedClock));
});
test('13:15 measurement stays the pre-dose reading for 13:20 medication when measured confirmation is tapped at 13:25',()=>{
  const c=vm.createContext({Date,Intl});
  for(const name of ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'])
    vm.runInContext(strip(read('pages/tabBar/main/Reminders/api/'+name+'.js')),c);
  const date='2026-12-01',zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const at=time=>new Date(date+'T'+time).getTime();
  const item={id:'med',enabled:true,times:['13:20'],weekdays:[1,2,3,4,5,6,7]};
  const dose={kind:'medication',action:'completed',date,time:'13:20',itemIds:['med'],at:at('13:20:00'),confirmedAt:at('13:20:00')};
  const acknowledged={kind:'bp',action:'completed',date,time:'12:50',at:at('13:25:00'),confirmedAt:at('13:25:00')};
  const row=(time,sbp,dbp,source)=>({reading_id:time,device_id:'monitor',source,measuredAt:new Date(at(time)).toISOString(),local_time:date+' '+time,timezone:zone,sbp,dbp});
  for(const source of ['cuff','manual']) {
    const input={days:1,now:at('13:26:00'),plan:{medicationStatus:'taking',reminders:[item],versions:[
      {id:'v',startedAt:'2026-11-01T00:00:00Z',timezone:zone,medicationStatus:'taking',items:[item]}]},
      history:[dose,acknowledged],rows:[row('12:19:59',155,90,source),row('13:15:00',119,85,source),row('13:25:00',125,80,source)]};
    const result=c.buildMedicationReportV5(input),group=result.observation_assessment.groups[0];
    assert.deepEqual(plain(result.readings.map(r=>r.time)),['13:15:00']);
    assert.equal(group.measurementCount,1);assert.equal(group.pairedDays,0);assert.equal(group.postTargetRate,null);
    if(source==='cuff') {
      input.now=at('16:00:00');input.rows.push(row('15:20:00',118,75,source));
      const complete=c.buildMedicationReportV5(input).observation_assessment.groups[0];
      assert.equal(complete.pairs[0].beforeAt,at('13:15:00'));assert.equal(complete.pairs[0].afterAt,at('15:20:00'));
      assert.equal(complete.pairedDays,1);
    }
  }
});

test('slow reminder background polling coalesces pending work and preserves each explicit confirmation/undo',async()=>{
  let release;const wait=new Promise(r=>{release=r;}),calls=[],records=[];
  const owner={userId:'one',token:'token',baseUrl:'api'};
  const saved={isCurrent:()=>true,loadBloodPressure:async()=>({}),dashboard:async()=>({checks:{}}),recordEvent:async event=>records.push(event)};
  const c=vm.createContext({Date,Promise,console,createHealthReminderStore:()=>saved,medicationNotificationAccount:()=>owner,
    reminderEventTime:at=>({recordedAt:at}),medicationNotificationStatus:async()=>{await wait;return {healthActions:false};},
    createBPReminderPrompts:()=>({}),uni:{$emit(){}},healthReminderText:()=>'',HEALTH_REMINDERS_CHANGED:'changed'});
  vm.runInContext(strip(read('pages/tabBar/main/Reminders/api/healthReminderRuntime.js')),c);
  const runtime=c.createHealthReminderRuntime({});
  const first=runtime.refresh(),flush=runtime.flush();
  for(let i=0;i<100;i++){assert.equal(runtime.refresh(),first);assert.equal(runtime.flush(),flush);}
  const slot={kind:'medication',date:'2026-12-01',time:'13:20',at:1,items:[{id:'med'}]};
  const completed=runtime.perform(slot,'completed'),undone=runtime.perform(slot,'undone');
  release();await Promise.all([first,flush,completed,undone]);
  assert.deepEqual(records.map(row=>row.action),['completed','undone']);
  assert.notEqual(runtime.refresh(),first,'completed or failed jobs must not remain a permanent lock');
});
test('refresh requests during a running refresh keep one follow-up for newly saved settings',async()=>{
  let release,calls=0;const wait=new Promise(r=>{release=r;});
  const c=vm.createContext({Date,Promise,console,medicationNotificationAccount:()=>({userId:'one',token:'token',baseUrl:'api'}),
    createBPReminderPrompts:()=>({}),medicationNotificationStatus:async()=>{calls++;if(calls===1)await wait;return {healthActions:false};}});
  vm.runInContext(strip(read('pages/tabBar/main/Reminders/api/healthReminderRuntime.js')),c);
  const runtime=c.createHealthReminderRuntime({}),running=runtime.refresh();
  await tick();const next=runtime.refresh();assert.notEqual(next,running);
  for(let i=0;i<100;i++)assert.equal(runtime.refresh(),next);
  release();await Promise.all([running,next]);assert.equal(calls,2);
});

test('only reminder writes receive the short network deadline; failure is not reported as a successful save',async()=>{
  const requests=[],c=vm.createContext({measurementRequestOptions:options=>options,healthPressureRequestScope:()=>null,observeHealthPressureSuccess(){},uni:{request:options=>requests.push(options)}});
  vm.runInContext(strip(read('pages/api/request.js'))+';globalThis.post=postRequest;',c);
  for(const type of ['MedicationReminder','BloodPressureReminder','MedicationEffectAnalysis','MedicationReminderChecks','BloodPressureReminderChecks','MedicationReminderHistory','BloodPressureReminderHistory']) {
    const promise=c.post('api/prod-api/device/data/editData',{dataType:type});const request=requests.pop();
    assert.equal(request.timeout,15000);request.fail({errMsg:'request:fail timeout'});await assert.rejects(promise);
  }
  for(const [url,data,options,expected]of[
    ['api/prod-api/device/data/editData',{dataType:'QX_DATA'},{},1200000],
    ['api/prod-api/device/ppgdata',{}, {},1200000],
    ['api/prod-api/device/data/editData',{dataType:'MedicationReminder'},{timeout:5000},5000],
    ['api/prod-api/device/data/editData',null,{},1200000]]) {
    const promise=c.post(url,data,{},options),request=requests.pop();assert.equal(request.timeout,expected);
    request.success({statusCode:200,data:{code:200}});await promise;
  }
});
