const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
function setup(storage = new Map()) {
  let now = Date.parse('2026-11-27T17:05:02-08:00');
  const c = vm.createContext({ Date: class extends Date { constructor(...args){super(...(args.length ? args : [now]));} static now(){return now;} }, Intl, console,
    uni:{getStorageSync:k=>storage.get(k)||'',setStorageSync:(k,v)=>storage.set(k,v)} });
  for(const f of ['timezone.js','measurementTime.js','measurementProvenance.js','measurementTimezoneConfirmation.js','reportClock.js'])
    vm.runInContext(read('pages/api/unitls/'+f).replace(/^import .*$/gm,'').replace(/\bexport /g,''),c);
  return {c,storage,advance:ms=>{now+=ms;},setTime:ms=>{now=ms;},now:()=>now};
}
function mainMethod(c,name,file='Main.vue') {
  const source=read('pages/tabBar/main/'+file),match=new RegExp('\\n\\t\\t\\t'+name+'\\(').exec(source);
  const end=source.indexOf('\n\t\t\t}',match.index)+'\n\t\t\t}'.length;
  return vm.runInContext('({'+source.slice(match.index,end)+'})',c)[name];
}
test('the real history upload uses original wall time and defers records with no provenance',async()=>{
  process.env.TZ='Asia/Shanghai';const h=setup();h.storage.set('userid','a');h.storage.set('token','token');h.c.isBPReaderDeviceSn=()=>false;
  h.c.rememberDeviceTimezone('America/Los_Angeles');
  const requests=[],page={isValidBpw1HeartRate:()=>true,$url_APP_IP:'',$url_jakoblife_fat_scale:'/upload',$post:async(url,data)=>{requests.push(data);return {code:400};}};
  page.$refs={measurementTimezoneConfirm:{request:async()=> null}};
  const upload=mainMethod(h.c,'Watch_Historical_data');
  const pending=await upload.call(page,'mac',120,80,70,'sn',1795770302,'2026-11-27 17:05:02');
  assert.equal(pending.measurementTimezonePending,true);assert.equal(requests.length,0);
  assert.equal(h.storage.get('pendingMeasurementTimezone:a')[0].rawTime,'2026-11-27 17:05:02');
  h.c.recordDeviceClock('mac',Date.parse('2026-11-25T00:00:00-08:00'),'America/Los_Angeles');
  page.$refs.measurementTimezoneConfirm.request=async()=> 'America/Los_Angeles';
  await upload.call(page,'mac',120,80,70,'sn',1795770302,'2026-11-27 17:05:02');
  assert.equal(requests[0].time,1795827902);assert.equal(requests[0].measurementTs,1795827902);
  assert.equal(requests[0].measurementTimezone,'America/Los_Angeles');
  assert.equal(requests[0].slaveData.highPressure,120);
});
test('PPG polling accepts the submitted timestamp and rejects another measurement',async()=>{
  process.env.TZ='America/Los_Angeles';
  const h=setup(),timers=[],results=[],requests=[];h.c.setTimeout=fn=>{timers.push(fn);return 1;};h.c.uni.hideLoading=()=>{};
  const at=1795827902-90;
  let rows=[{deviceSn:'watch',measurementTs:at,processingStatus:'ANALYZED'}];
  const page={isBpw6EmotionImmediateUi:()=>false,bpw1CloudWaitActive:true,bpw1CloudWaitStartedAt:1795827902000,
    getTimeAllJSON:()=>({YMD:'2026-11-28'}),$url_APP_IP:'', $get:async(url,data)=>{requests.push(data);return {code:200,rows};},
    isAfterBpAiTrainSessionActive:()=>true,finishAfterBpAiTrainResult:result=>results.push(result),
    restoreEmotionPageButtons(){},ppgdatalist(){},markAfterBpAiTrainCloudPhase(){},QX_HIDE:false,
    parsePpgRowTimeMs:mainMethod(h.c,'parsePpgRowTimeMs')};
  const poll=mainMethod(h.c,'deviceppgdatalist');
  poll.call(page,'watch','mac',{bpw1Poll:true,afterBpTrain:true,measurementTs:at});
  await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(results,['success']);assert.equal(timers.length,0);
  assert.equal(requests[0].startTime,'2026-11-27 00:00:00');assert.equal(requests[0].endTime,'2026-11-28 23:59:59');
  results.length=0;rows=[{deviceSn:'watch',startTime:h.c.formatMeasurementTime(at),processingStatus:'ANALYZED'}];
  poll.call(page,'watch','mac',{bpw1Poll:true,afterBpTrain:true,measurementTs:at});
  await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(results,['success']);assert.equal(timers.length,0);
  results.length=0;rows=[{deviceSn:'watch',measurementTs:at+10,processingStatus:'ANALYZED'}];
  poll.call(page,'watch','mac',{bpw1Poll:true,afterBpTrain:true,measurementTs:at});
  await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(results,[]);assert.equal(timers.length,1);
});
test('home calendar and instant labels use the phone zone without shifting daily labels',()=>{
  process.env.TZ='Asia/Shanghai';const {c}=setup();
  c.getDeviceTimezoneOffsetMinutes=()=>-480;c.getDeviceTimeZone=()=> 'America/Los_Angeles';
  const file='Health_Summary_Panel.vue',page={};
  for(const name of ['localYmd','shiftYmd','timestampToDateStr','registerUpdateTimeSec'])page[name]=mainMethod(c,name,file);
  assert.equal(page.localYmd(),'2026-11-27');assert.equal(page.shiftYmd(6),'2026-11-21');
  assert.equal(page.timestampToDateStr('2026-11-27'),'2026-11-27');
  assert.equal(page.timestampToDateStr(1795827902),'2026-11-27');
  assert.equal(page.timestampToDateStr('2026-11-28T01:05:02Z'),'2026-11-27');
  assert.equal(page.registerUpdateTimeSec('2026-11-28T01:05:02Z'),1795827902);
});
test('a trend response from the old timezone cannot overwrite the refreshed view',async()=>{
  process.env.TZ='America/Los_Angeles';const {c}=setup();let finish;const applied=[];
  const page={localYmd:()=> '2026-11-27',shiftYmd:()=> '2026-11-21',buildWeekDates:()=>[],trendHeader:()=>({}),
    $post:()=>new Promise(resolve=>{finish=resolve;}),$url_APP_IP:'',$url_get_trend_data:'',
    applyBpWeekChart:()=>applied.push('applied'),fillBpSparkFromLogs:()=>applied.push('fallback')};
  c.uni.setStorageSync('userid','user');
  mainMethod(c,'loadWeekTrendChart','Health_Summary_Panel.vue').call(page);
  process.env.TZ='Asia/Shanghai';finish({code:200,data:{}});await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(applied,[]);
});
test('a reading keeps its original zone across travel and an app restart',()=>{
  process.env.TZ='America/Los_Angeles';
  const h=setup();
  const first=h.c.measurementUploadFields(1795827902,undefined,'watch');
  process.env.TZ='Asia/Shanghai';
  const restarted=setup(h.storage);
  assert.deepEqual(JSON.parse(JSON.stringify(restarted.c.measurementUploadFields(first.time,undefined,'watch'))),JSON.parse(JSON.stringify(first)));
  assert.equal(restarted.c.measurementUploadFields(first.time,undefined,'another-watch').measurementTimezone,'Asia/Shanghai');
});
test('offline wall clocks use the device calibration interval before travel, including DST',()=>{
  const {c}=setup();
  process.env.TZ='America/Los_Angeles';
  c.recordDeviceClock('mac',Date.parse('2026-10-25T00:00:00-07:00'),'America/Los_Angeles');
  process.env.TZ='Asia/Shanghai';
  c.recordDeviceClock('mac',Date.parse('2026-11-29T09:00:00+08:00'),'Asia/Shanghai');
  for(const [wall,expected]of [['2026-11-27 17:05:02',1795827902],['2026-11-01 03:00:00',Date.parse('2026-11-01T11:00:00Z')/1000]]){
    const fields=c.resolveHistoricalMeasurement(wall,['sn','mac']);
    assert.equal(fields.time,expected); assert.equal(fields.measurementTs,expected);
    assert.equal(fields.measurementTimezone,'America/Los_Angeles');
  }
  assert.equal(c.resolveHistoricalMeasurement('2026-11-29 10:00:00',['sn','mac']).measurementTimezone,'Asia/Shanghai');
});
test('unknown old wall clocks are retained by account without inventing upload time',()=>{
  const {c,storage}=setup();
  storage.set('userid','a');
  const record={deviceSn:'watch',rawTime:'2026-11-27 17:05:02',slaveData:{highPressure:120}};
  assert.equal(c.resolveHistoricalMeasurement(record.rawTime,'watch'),null);
  assert.equal(c.retainPendingMeasurement(record),true);c.retainPendingMeasurement(record);
  assert.equal(storage.get('pendingMeasurementTimezone:a').length,1);
  storage.set('userid','b');c.retainPendingMeasurement(record);
  assert.equal(storage.get('pendingMeasurementTimezone:a').length,1);
  assert.equal(storage.get('pendingMeasurementTimezone:b').length,1);
  const absolute=c.resolveHistoricalMeasurement('2026-11-27T17:05:02+08:00','watch');
  assert.equal(absolute.time,1795770302); assert.equal(absolute.measurementTimezone,'');
});

function watchUploader(h) {
  const requests = [];
  h.storage.set('userid','watch-user');h.storage.set('token','token');
  h.c.isBPReaderDeviceSn = () => false;
  h.c.console = {log(){}, warn(){}, error(){}};
  const page = { isValidBpw1HeartRate: () => true, isBpw1HistorySyncing: () => false,
    resolveUploadTime: mainMethod(h.c, 'resolveUploadTime'), $url_APP_IP: '', $url_jakoblife_fat_scale: '/upload',
    Watch_Historical_data: mainMethod(h.c, 'Watch_Historical_data'),
    $post: async (url, data) => { requests.push(data); return {code:400}; } };
  return { requests, send: time => mainMethod(h.c, 'jakoblife_fat_scale22').call(page, 'mac', 120, 80, 70, 'sn', time, {rawTime:time}) };
}

for (const [from, to, iso] of [
  ['America/Los_Angeles', 'Asia/Shanghai', '2026-11-27T17:05:02-08:00'],
  ['Asia/Shanghai', 'America/Los_Angeles', '2026-11-27T17:05:02+08:00']
]) test('generic watch upload uses the measurement calibration zone after travel: '+from+' -> '+to, async()=>{
  process.env.TZ = to;
  const h = setup(), at = Date.parse(iso)/1000, upload = watchUploader(h);
  h.c.recordDeviceClock('mac', at - 86400, from);
  h.c.recordDeviceClock('mac', at + 86400, to);
  for (const value of [at, at*1000, iso]) {
    await upload.send(value);
    const sent = upload.requests.at(-1);
    assert.equal(sent.time, at); assert.equal(sent.measurementTs, at);
    assert.equal(sent.measurementTimezone, from);
    assert.deepEqual(JSON.parse(JSON.stringify(sent.slaveData)), {heartrate:70, lowPressure:80, highPressure:120});
    assert.equal(h.storage.get('xueyadata').measurementTimezone, from, 'retry cache keeps original zone too');
  }
  await upload.send(at + 86460);
  assert.equal(upload.requests.at(-1).measurementTimezone, to, 'new live readings use the new calibration interval');
  assert.equal(upload.requests.at(-1).time, at + 86460);
});

test('generic watch upload retains saved per-reading provenance without calibration history',async()=>{
  process.env.TZ='Asia/Shanghai'; const h=setup(), upload=watchUploader(h), at=1795827902;
  h.c.measurementUploadFields(at, 'America/Los_Angeles', 'sn');
  await upload.send(at);
  assert.equal(upload.requests[0].measurementTimezone, 'America/Los_Angeles');
  assert.equal(upload.requests[0].time, at);
});

test('generic watch upload retains a known instant pending confirmation of an unknown original zone',async()=>{
  process.env.TZ='Asia/Shanghai'; const h=setup(), upload=watchUploader(h), at=1795827902;
  h.c.rememberDeviceTimezone('America/Los_Angeles');
  h.c.recordDeviceClock('mac', at+86400, 'Asia/Shanghai');
  const result=await upload.send(at);
  assert.equal(result.measurementTimezonePending, true);
  assert.equal(upload.requests.length, 0);
  const retained=[...h.storage.entries()].find(([key])=>key.startsWith('pendingMeasurementTimezone:'))[1];
  assert.equal(retained[0].rawTime, at);
  assert.equal(h.storage.has('xueyadata'), false);
});

function uploadWaveform(h, kind) {
  let sent;
  h.c.console={log(){},warn(){},error(){}};
  const pending={then(){return this;},catch(){return this;},finally(){return this;}};
  const send=(url,data)=>{sent=data;return pending;};
  const page={isBpw6EmotionImmediateUi:()=>false,isAfterBpAiTrainSessionActive:()=>false,
    markAfterBpAiTrainCloudPhase(){},postWatchPpgRawData:data=>send('',data),$post:send,$url_APP_IP:'',
    deviceId:'device',fullDataCount:2,getWaveRef:()=>({getsampleRate:()=>200}),
    packInt16ECG:()=>({buffer:new ArrayBuffer(4),voltageRange:5}),ab2hex:()=> '01000200'};
  if(kind==='ECG') mainMethod(h.c,'saveFinalData').call(page,[1,2]);
  else mainMethod(h.c,kind==='BPW6'?'bpw6PpgRawData':'ppgdata').call(page,'01000200','sn','device');
  assert.equal(sent.patientId,'a');assert.equal(sent.rawData,'01000200');
  assert.equal(sent.samplingRate,kind==='BPW1'?100:200);
  return sent;
}
for(const kind of ['BPW1','BPW6','ECG']) {
  for(const [from,to] of [['America/Los_Angeles','Asia/Shanghai'],['Asia/Shanghai','America/Los_Angeles']]) {
    test(kind+' uploads at send time in the current phone zone after travel: '+from+' -> '+to,()=>{
      process.env.TZ=from;const h=setup();h.storage.set('userid','a');
      const start=h.c.captureMeasurementStart();
      // Simulate a start record left by the previous version; it must not supply upload time.
      h.storage.set('waveformMeasurement:'+JSON.stringify(['a',kind,'device']),start);
      h.advance(90000);process.env.TZ=to;
      const sent=uploadWaveform(h,kind);
      assert.equal(sent.measurementTs,Math.floor(h.now()/1000));
      assert.equal(sent.measurementTs,start.measurementTs+90);
      assert.equal(sent.measurementTimezone,to);
      assert.equal(sent.startTime,to==='Asia/Shanghai'?'2026-11-28 09:06:32':'2026-11-27 17:06:32');
    });
  }
}
for(const [zone,iso,wall] of [
  ['Asia/Shanghai','2026-11-28T01:05:02Z','2026-11-28 09:05:02'],
  ['America/Los_Angeles','2026-11-28T01:05:02Z','2026-11-27 17:05:02'],
  ['America/Los_Angeles','2026-07-28T01:05:02Z','2026-07-27 18:05:02'],
  ['America/Los_Angeles','2026-11-01T08:30:00Z','2026-11-01 01:30:00'],
  ['America/Los_Angeles','2026-11-01T09:30:00Z','2026-11-01 01:30:00'],
  ['Asia/Kathmandu','2026-11-28T01:05:02Z','2026-11-28 06:50:02']
]) test('waveform upload keeps the absolute instant and local clock consistent: '+zone+' '+iso,()=>{
  process.env.TZ=zone;const h=setup();h.setTime(Date.parse(iso));
  const sent=h.c.captureWaveformUploadTime();
  assert.equal(sent.measurementTs,Date.parse(iso)/1000);
  assert.equal(sent.startTime,wall);
  assert.equal(h.c.measurementClock(sent.measurementTimezone).offset(sent.measurementTs*1000),-new Date(iso).getTimezoneOffset());
});
for(const os of ['Android','iOS']) test('waveform upload reads the current native '+os+' zone despite a stale WebView zone',()=>{
  process.env.TZ='Asia/Shanghai';const h=setup();
  h.c.plus={os:{name:os},android:{importClass:()=>({getDefault:()=>({getID:()=> 'America/Los_Angeles'})})},
    ios:{importClass:()=>({localTimeZone:()=>({})}),invoke:()=> 'America/Los_Angeles',deleteObject(){}}};
  const sent=h.c.captureWaveformUploadTime();
  assert.equal(sent.measurementTs,Math.floor(h.now()/1000));
  assert.equal(sent.measurementTimezone,'America/Los_Angeles');
  assert.equal(sent.startTime,'2026-11-27 17:05:02');
});
test('already-localized report strings are preserved while absolute values are converted',()=>{
  process.env.TZ='America/Los_Angeles';const {c}=setup();
  assert.equal(c.reportClockTime('2026-11-27 23:59:58',5),'2026-11-28 00:00:03');
  assert.equal(c.reportClockTime('2026-11-28T01:05:02Z'),'2026-11-27 17:05:02');
  process.env.TZ='Asia/Shanghai';
  assert.equal(c.reportClockTime('2026-11-27 23:59:58',5),'2026-11-28 00:00:03');
  assert.equal(c.reportClockTime('2026-11-28T01:05:02Z'),'2026-11-28 09:05:02');
  assert.equal(c.reportClockTime('',5),'');
});
for(const zone of ['Asia/Shanghai','America/Los_Angeles','Pacific/Kiritimati'])test('share history calendar range stays 14 local days: '+zone,()=>{
  process.env.TZ=zone;const {c}=setup();
  for(const [file,name]of [['share_history.vue','share_query_log2'],['share_history_BOOL.vue','queryBloodPressureData2']]){
    const source=read('pages/tabBar/share/'+file),match=new RegExp('\\n\\t\\t\\t'+name+'\\(').exec(source);
    const end=source.indexOf('\n\t\t\t}',match.index)+'\n\t\t\t}'.length;
    const method=vm.runInContext('({'+source.slice(match.index,end)+'})',c)[name];let sent;
    const page={getCurrentTimePPG:()=> '2026-11-27',$url_APP_IP:'',$url_query_log_v2:'/history',$post:(url,data)=>{sent=data;return {then:()=>({catch(){}})};}};
    method.call(page,0,'share');
    assert.equal(sent.startTime,'2026-11-14 00:00:00');assert.equal(sent.endTime,'2026-11-27 23:59:59');
  }
});
