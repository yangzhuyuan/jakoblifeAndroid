const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8'),flush=()=>new Promise(setImmediate);
const strip=s=>s.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
const wire=1795965542, actual=1796023142; // User: LA 2026-11-29 23:19:02; firmware encoded it as China time.
function setup(initialZone='America/Los_Angeles') {
  let zone=initialZone,now=(actual+58)*1000,answer='America/Los_Angeles',response=200;
  const saved=new Map([['userid','u'],['token','token']]),requests=[],prompts=[];
  class Clock extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
  const c=vm.createContext({Date:Clock,Intl,Map,Set,console:{log(){},warn(){},error(){}},isBPReaderDeviceSn:()=>false,
    setTimeout:(fn,ms)=>ms===10?setImmediate(fn):1,clearTimeout(){},
    plus:{os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>zone})})}},
    uni:{getStorageSync:k=>saved.get(k)||'',setStorageSync:(k,v)=>saved.set(k,v),removeStorageSync:k=>saved.delete(k),
      getNetworkType:({success})=>success({networkType:'wifi'}),showToast(){}}});
  for(const file of ['timezone','measurementTime','measurementProvenance','measurementTimezoneConfirmation','bpw6MeasurementTime'])
    vm.runInContext(strip(read('pages/api/unitls/'+file+'.js')),c);
  vm.runInContext(strip(read('pages/api/protocol/u16pro-constants.js')),c);
  vm.runInContext(strip(read('pages/api/protocol/u16pro-protocol.js'))+'\nglobalThis.protocol=U16ProProtocol;',c);
  function method(name,file='pages/tabBar/main/Main.vue',indent=3){const src=read(file),start=src.search(new RegExp('^\\t{'+indent+'}(?:async )?'+name+'\\(','m'));assert.ok(start>=0,name);const end=src.indexOf('\n'+'\t'.repeat(indent)+'}',start)+indent+2;return vm.runInContext('({'+src.slice(start,end)+'})',c)[name];}
  const page={$url_APP_IP:'api',$url_jakoblife_fat_scale:'/upload',$t:s=>s,
    $post:async(url,data)=>{requests.push(data);return {code:response};},
    $refs:{measurementTimezoneConfirm:{request:async(row,choices)=>{prompts.push({row,choices});return answer;}}},
    bpw6BpBuffer:[],bpw6HrBuffer:[],bpw6SpO2Buffer:[],bpw6BpSyncing:false,bpw6HrSyncing:false,bpw6SpO2Syncing:false,
    persistBpw6LocalMac(){},isBpw6LiveBpUploadWindow:()=>true,isValidBpw1HeartRate:n=>n>0,isBpw1HistorySyncing:()=>false,
    isPlaceholderBpw1Id:()=>false,normalizeUnixTimestamp:v=>Number.isFinite(c.measurementTimestamp(v))?c.measurementTimestamp(v):null,
    normalizeHomeVitalTs:v=>v,formatTimestampKey:v=>Number.isFinite(c.measurementTimestamp(v))?c.formatMeasurementTime(v):'',
    formatDate:v=>c.formatMeasurementTime(v).slice(5,10),getTimeAllJSON:()=>c.getLocalTimeAllJSON(),
    datatime:v=>c.parsePhoneMeasurementTime(v),normalizeDateTimeKey:v=>v,buildOxygenTimeKey:v=>c.formatMeasurementTime(v),
    confirmBpw6AfterBpMeasureOk(){},runHomeVitalRefreshIfAllowed(){},updateLocalBloodOxygenCard(){},applyBpw6HrHomeUi(){},
    ensureBpw6ServerHistoryLoaded:async()=>true,queryBloodPressureData:async()=>true,queryOxygenData:async()=>true,
    saveDailySteps(){},timeStrToMinutes:v=>{const m=/(\d+)H(\d+)M/.exec(v);return m?+m[1]*60+ +m[2]:0;},overallSleepScore:()=>0,
    getExistingBloodPressureTimeSet:()=>new Set(),getExistingHeartRateMap:()=>new Map(),findExistingBpw6HrAtSlot:()=>undefined,
    getBpw6HrSlotKey:(key,ts)=>ts!=null?String(ts):key,getBpw6SlotMatchKeys:(key,ts)=>[key,String(ts)],hydrateBpw6UploadedHrSlots(){},persistBpw6UploadedHrSlots(){},
    isBpw6BpSlotUploaded:()=>false,isBpw6SlotInServerSet:()=>false,markBpw6BpSlotUploaded(){},markBpw6HrSlotUploaded(){},
    noteOfflineHistoryBpNeedUpload(){},scheduleHomeRefreshAfterHistoryUpload(){},setbanhua(){},get_device_info(){},
    isBpw1HrCoveredByBpPair:()=>false,isBpw1HrConsumedByBp:()=>false,isBpw1HrAlreadyKnown:()=>false,rememberBpw1HrUploadKey(){}};
  for(const name of ['BPW6paredata','Watch_Historical_data','jakoblife_fat_scale22','jakoblife_fat_scale3','resolveUploadTime','buildReportData',
    'buildHistoryDedupLookup','syncBpw6HeartRateHomeUi','uploadBPW6HrHistoryWithDeduplication','uploadBPW6BpHistoryWithDeduplication','uploadBPW6RealtimeSpO2','uploadBpw1HeartRateMissingInDb',
    'uploadBpw6Record','uploadBpw6LiveBloodPressure','uploadBpw6DailySummary','queueBpw6DailyRecord','retryBpw6PendingMeasurements','uploadBPW6SpO2WithSlotDedup'])page[name]=method(name).bind(page);
  return {c,page,saved,requests,prompts,method,setZone:v=>zone=v,setAnswer:v=>answer=v,setResponse:v=>response=v,advance:ms=>now+=ms,
    travel(){c.rememberDeviceTimezone('America/Los_Angeles');zone='Asia/Shanghai';}};
}
const packet=type=>type==='BPdata'?{type,timestamp:wire,systolic:119,diastolic:78,pulse:96}:
  type==='heartRate'?{type,allList:[{timestamp:wire,value:96}],latestRealtime:{timestamp:wire,value:96},realtime:true}:
  {type,dataarray:[{timestamp:wire,spO2:98}],realtime:true,realtimeSeq:1};
function checkFields(row,time=actual,zone='America/Los_Angeles'){
  assert.equal(row.time,time);assert.equal(row.measurementTs,time);assert.equal(row.measurementTimezone,zone);
}

for(const type of ['BPdata','heartRate','oxygen'])test(type+' BPW6 entry uses the correct time source exactly once',async()=>{
  const h=setup(),raw=packet(type);h.page.BPW6paredata(raw,'mac','sn');await flush();await flush();
  const expected=type==='oxygen'?actual+58:actual;
  assert.equal(h.requests.length,1);checkFields(h.requests[0],expected);assert.equal(h.prompts.length,0);
  assert.equal((raw.timestamp||raw.allList?.[0].timestamp||raw.dataarray?.[0].timestamp),wire,'BLE packet remains unchanged');
  const normalized=h.c.normalizeBpw6MeasurementPacket(raw,['sn','mac'],{bpLive:true});
  const again=h.c.normalizeBpw6MeasurementPacket(normalized,['sn','mac'],{bpLive:true});
  const entry=type==='BPdata'?again:type==='heartRate'?again.allList[0]:again.dataarray[0];assert.equal(entry.timestamp,expected);
});

for(const [zone,wall,offset]of [
  ['Asia/Shanghai','2026-11-29 23:19:02','+08:00'],['America/Los_Angeles','2026-11-29 23:19:02','-08:00'],
  ['America/Los_Angeles','2026-07-29 23:19:02','-07:00'],['Asia/Kathmandu','2026-11-29 23:19:02','+05:45']
])test('BPW6 live wall time uses the measurement-date offset: '+zone+' '+wall,()=>{
  const h=setup(zone),wireTime=Date.parse(wall.replace(' ','T')+'+08:00')/1000;
  const row=h.c.normalizeBpw6MeasurementPacket({...packet('BPdata'),timestamp:wireTime},['sn','mac'],{bpLive:true});
  checkFields(row.liveMeasurement,Date.parse(wall.replace(' ','T')+offset)/1000,zone);assert.equal(row.rawTime,wall);
});

for(const type of ['BPdata','heartRate','oxygen'])test(type+' unresolved historical wire time stays a wall clock for confirmation after travel',async()=>{
  const h=setup();h.travel();const raw=packet(type);raw.realtime=false;
  const norm=h.c.normalizeBpw6MeasurementPacket(raw,['sn','mac'],{hrHistory:true,oxygenHistory:true});
  const row=type==='BPdata'?norm:type==='heartRate'?norm.allList[0]:norm.dataarray[0];
  assert.equal(row.timestamp,null);assert.equal(row.rawTime,'2026-11-29 23:19:02');
  const send=()=>type==='oxygen'?h.page.jakoblife_fat_scale3('mac',98,'sn','血氧',row.rawTime,undefined,{historical:true}):
    h.page.Watch_Historical_data('mac',type==='BPdata'?119:'',type==='BPdata'?78:'',96,'sn',row.rawTime);
  await Promise.all([send(),send()]);await send();assert.equal(h.requests.length,1);checkFields(h.requests[0]);assert.equal(h.prompts.length,1);
});

test('BPW6 known historical calibration keeps LA time when the phone has moved to China',()=>{
  const h=setup('Asia/Shanghai');h.c.recordDeviceClock('mac',actual-86400,'America/Los_Angeles');h.c.recordDeviceClock('mac',actual+1,'Asia/Shanghai');
  const row=h.c.normalizeBpw6MeasurementPacket(packet('BPdata'),['sn','mac']);
  assert.equal(row.timestamp,actual);assert.equal(row.liveMeasurement,null);
});

for(const wall of ['2026-03-08 02:30:00','2026-11-01 01:30:00'])test('BPW6 ambiguous/nonexistent device clock is retained: '+wall,async()=>{
  const h=setup(),value=Date.parse(wall.replace(' ','T')+'+08:00')/1000;
  const row=h.c.normalizeBpw6MeasurementPacket({...packet('BPdata'),timestamp:value},['sn','mac'],{bpLive:true});
  assert.equal(row.timestamp,null);const res=await h.page.Watch_Historical_data('mac',119,78,96,'sn',row.rawTime);
  assert.equal(res.measurementTimezonePending,true);assert.equal(h.requests.length,0);
});

test('BPW6 HR live fields are frozen before a delayed lookup and preserve deduplication',async()=>{
  const h=setup();let release,queries=0;h.page.ensureBpw6ServerHistoryLoaded=()=>{queries++;return new Promise(r=>release=r);};
  h.page.BPW6paredata(packet('heartRate'),'mac','sn');await flush();h.setZone('Asia/Shanghai');
  release(true);await flush();await flush();
  assert.equal(queries,1,'one reading needs only one server lookup');
  assert.equal(h.requests.length,1);checkFields(h.requests[0]);assert.equal(h.prompts.length,0);
  h.page.ensureBpw6ServerHistoryLoaded=async()=>true;
  h.page.bpw6HrBuffer=[{timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',rawTime:'2026-11-29 23:19:02',heartRate:96}];
  await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');assert.equal(h.requests.length,1);
});

test('BPW6 uses the BLE-confirmed HR change instead of a later stale slot',async()=>{
  const h=setup(),raw=packet('heartRate');
  raw.allList.push({timestamp:wire+300,value:52});
  h.page.BPW6paredata(raw,'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].slaveData.heartrate,96);checkFields(h.requests[0]);
});

test('BPW6 HR seed/retry packets do not replace the live reading or upload an old slot',async()=>{
  const h=setup();h.c.recordDeviceClock('sn',actual-3600,'America/Los_Angeles');
  const raw={...packet('heartRate'),realtime:false,skipUpload:true};
  h.page.BPW6paredata(raw,'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,0);assert.equal(h.page.bpw6PendingHrUi,undefined);
});

test('BPW6 same-slot server 52 cannot be suppressed by a stale local 85 receipt',async()=>{
  const h=setup(),fields=h.c.measurementUploadFields(actual);
  await h.page.Watch_Historical_data('mac','','',85,'sn',actual,'2026-11-29 23:19:02',{liveMeasurement:fields});
  h.page.bpw6UploadedHrSlotValue=new Map([[String(actual),85]]);
  h.page.findExistingBpw6HrAtSlot=()=>52;
  const queue=()=>h.page.bpw6HrBuffer.push({timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',rawTime:'2026-11-29 23:19:02',heartRate:85,liveMeasurement:fields});
  queue();await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');
  assert.equal(h.requests.length,2);checkFields(h.requests[1]);assert.equal(h.requests[1].slaveData.heartrate,85);
  queue();await Promise.all([h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn'),h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn')]);
  assert.equal(h.requests.length,2,'an acknowledged upload is not repeated while the server view catches up');
  h.advance(91000);queue();h.setResponse(500);await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');
  assert.equal(h.requests.length,3,'a later device read may repair an unresolved server mismatch');
  h.setResponse(200);queue();await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');
  assert.equal(h.requests.length,4,'failure must remain retryable');
});

test('BPW6 HR missing from a successful server query is not blocked by a legacy local flag',async()=>{
  const h=setup(),fields=h.c.measurementUploadFields(actual);
  await h.page.Watch_Historical_data('mac','','',85,'sn',actual,undefined,{liveMeasurement:fields});
  h.page.bpw6UploadedHrSlotValue=new Map([[String(actual),85]]);
  h.page.bpw6HrBuffer=[{timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',heartRate:85,liveMeasurement:fields}];
  await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');assert.equal(h.requests.length,2);
});

test('BPW6 HR can return to 85 after an intervening same-slot value of 52',async()=>{
  const h=setup();let serverHr=52;
  h.page.findExistingBpw6HrAtSlot=()=>serverHr;
  const send=async value=>{
    h.page.bpw6HrBuffer=[{timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',heartRate:value,liveMeasurement:h.c.measurementUploadFields(actual)}];
    await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');
  };
  await send(85);serverHr=85;await send(52);serverHr=52;await send(85);
  assert.deepEqual(h.requests.map(row=>row.slaveData.heartrate),[85,52,85]);
  await send(85);assert.equal(h.requests.length,3);
});

test('a failed BPW6 receipt repair stays pending and retries without a second zone choice',async()=>{
  const h=setup(),fields=h.c.measurementUploadFields(actual);
  const send=opts=>h.page.Watch_Historical_data('mac','','',85,'sn',actual,'2026-11-29 23:19:02',opts);
  await send({liveMeasurement:fields});h.setResponse(500);
  assert.equal((await send({liveMeasurement:fields,revalidateReceipt:true})).code,500);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
  h.setResponse(200);h.setZone('Asia/Shanghai');await send({});
  assert.equal(h.requests.length,3);checkFields(h.requests[2]);assert.equal(h.prompts.length,0);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('BPW6 old history outside the server query remains deduplicated',async()=>{
  const h=setup();h.page.bpw6UploadedHrSlotValue=new Map([[String(actual),85]]);
  h.page.bpw6HrBuffer=[{timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',heartRate:85}];
  await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');assert.equal(h.requests.length,0);
});

test('BPW6 connection history still uploads even when the manager marks the packet non-live',async()=>{
  const h=setup();h.c.recordDeviceClock('sn',actual-3600,'America/Los_Angeles');h.page.bpw6HrSyncing=true;
  h.page.BPW6paredata({...packet('heartRate'),realtime:false,skipUpload:true},'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,1);checkFields(h.requests[0]);assert.equal(h.page.bpw6PendingHrUi,undefined);
});

test('BPW6 confirmed same server slot/value and failed queries preserve deduplication',async()=>{
  const h=setup(),fields=h.c.measurementUploadFields(actual);
  const queue=()=>h.page.bpw6HrBuffer.push({timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',heartRate:85,liveMeasurement:fields});
  h.page.findExistingBpw6HrAtSlot=()=>85;queue();await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');
  assert.equal(h.requests.length,0);
  h.page.ensureBpw6ServerHistoryLoaded=async()=>false;h.page.findExistingBpw6HrAtSlot=()=>undefined;
  queue();await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');assert.equal(h.requests.length,0);
});

test('BPW6 live HR survives a shared buffer being cleared while its query is pending',async()=>{
  const h=setup();let release,first=true;
  h.page.ensureBpw6ServerHistoryLoaded=()=>first?(first=false,new Promise(r=>release=r)):Promise.resolve(true);
  h.page.BPW6paredata(packet('heartRate'),'mac','sn');await flush();h.page.bpw6HrBuffer=[];
  release(true);await flush();await flush();assert.equal(h.requests.length,1);checkFields(h.requests[0]);
});

test('BPW6 uploader snapshots its batch before a delayed server query',async()=>{
  const h=setup();let release;
  h.page.bpw6HrBuffer=[{timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',heartRate:85,liveMeasurement:h.c.measurementUploadFields(actual)}];
  h.page.ensureBpw6ServerHistoryLoaded=()=>new Promise(r=>release=r);
  const upload=h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn');await flush();h.page.bpw6HrBuffer=[];
  release(true);await upload;assert.equal(h.requests.length,1);assert.equal(h.requests[0].slaveData.heartrate,85);checkFields(h.requests[0]);
});

for(const type of ['BPdata','oxygen'])test(type+' captures the measurement zone before an asynchronous upload',async()=>{
  const h=setup();let release;h.page.$post=(url,data)=>{h.requests.push(data);return new Promise(r=>release=r);};
  h.page.BPW6paredata(packet(type),'mac','sn');await flush();h.setZone('Asia/Shanghai');
  release({code:200});await flush();await flush();
  assert.equal(h.requests.length,1);checkFields(h.requests[0],type==='oxygen'?actual+58:actual);assert.equal(h.prompts.length,0);
});

for(const type of ['BPdata','oxygen'])test(type+' failed and concurrent readings retry once without pre-marking or duplicate uploads',async()=>{
  const h=setup();for(const name of ['markBpw6BpSlotUploaded','markBpw6HrSlotUploaded','isBpw6BpSlotUploaded'])h.page[name]=h.method(name).bind(h.page);
  h.setResponse(500);h.page.BPW6paredata(packet(type),'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,1);assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
  if(type==='BPdata')assert.equal(h.page.bpw6UploadedBpSlotKeys,undefined);
  h.setResponse(200);h.page.BPW6paredata(packet(type),'mac','sn');h.page.BPW6paredata(packet(type),'mac','sn');await flush();await flush();
  h.page.BPW6paredata(packet(type),'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,2);checkFields(h.requests[1],type==='oxygen'?actual+58:actual);assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('BPW6 two BP measurements within the same minute retain distinct seconds',async()=>{
  const h=setup();for(const name of ['markBpw6BpSlotUploaded','markBpw6HrSlotUploaded','isBpw6BpSlotUploaded'])h.page[name]=h.method(name).bind(h.page);
  h.page.BPW6paredata(packet('BPdata'),'mac','sn');await flush();
  h.page.BPW6paredata({...packet('BPdata'),timestamp:wire+1},'mac','sn');await flush();await flush();
  assert.deepEqual(h.requests.map(r=>r.time),[actual,actual+1]);
});

for(const realtime of [false,undefined])for(const syncing of [false,true])
test('BPW6 oxygen history is ignored without prompting or changing live UI: '+realtime+'/'+syncing,async()=>{
  const h=setup();h.travel();h.page.queryOxygenData=async()=>{throw Error('history query must not run');};
  const raw={type:'oxygen',realtime,dataarray:[{timestamp:wire,spO2:98},{timestamp:wire-300,spO2:97}]};
  h.page.bpw6SpO2Syncing=syncing;h.page.bpw6SpO2Buffer=[{spO2:97}];
  h.page.BPW6paredata(raw,'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,0);assert.equal(h.page.xueyang,undefined);assert.equal(h.prompts.length,0);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
  assert.equal(h.page.bpw6SpO2Buffer.length,0);assert.equal(h.page.bpw6SpO2Syncing,false);
});

test('both legacy BPW6 oxygen history upload names and the generic history route are disabled',async()=>{
  const h=setup();let queries=0;h.page.queryOxygenData=async()=>queries++;
  h.page.bpw6SpO2Buffer=[{timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',spO2:98}];
  const first=await h.page.uploadBPW6SpO2WithSlotDedup('mac','sn');
  const second=await h.method('uploadBPW6SpO2HistoryWithDeduplication').call(h.page,'mac','sn');
  const third=await h.page.jakoblife_fat_scale3('mac',98,'sn','血氧',actual,undefined,{bpw6:true,historical:true});
  for(const result of [first,second,third])assert.equal(result.uploadSkipped,true);
  assert.equal(queries,0);assert.equal(h.requests.length,0);assert.equal(h.prompts.length,0);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

for(const zone of ['America/Los_Angeles','Asia/Shanghai'])test('live oxygen keeps phone seconds instead of hourly slots: '+zone,async()=>{
  const h=setup(zone);h.advance(23000);
  const row={type:'oxygen',realtime:true,realtimeSeq:10,dataarray:[{timestamp:wire-1142,spO2:98}]};
  h.page.BPW6paredata(row,'mac','sn');await flush();await flush();
  checkFields(h.requests[0],actual+81,zone);
  assert.equal(h.c.formatMeasurementTime(h.requests[0].time),zone==='America/Los_Angeles'?'2026-11-29 23:20:23':'2026-11-30 15:20:23');
  assert.equal(h.saved.get('oxygenDatatime'),actual+81);
  h.advance(9000);h.setZone(zone==='Asia/Shanghai'?'America/Los_Angeles':'Asia/Shanghai');
  h.page.BPW6paredata(row,'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,1,'a repeated callback must not acquire a new upload time');
  h.page.BPW6paredata({...row,realtimeSeq:11},'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,2,'a new live measurement in the same hour must still upload');
  checkFields(h.requests[1],actual+90,zone==='Asia/Shanghai'?'America/Los_Angeles':'Asia/Shanghai');
});

for(const firstCode of [200,500])test('oxygen history never uploads, but failed live oxygen can still retry: '+firstCode,async()=>{
  const h=setup();h.setResponse(firstCode);h.advance(23000);
  const row={type:'oxygen',realtime:true,realtimeSeq:10,dataarray:[{timestamp:wire-1142,spO2:98}]};
  h.page.BPW6paredata(row,'mac','sn');await flush();await flush();
  h.setResponse(200);h.advance(3600000);h.travel();
  h.page.BPW6paredata({...row,realtime:false},'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,1);
  for(const request of h.requests)checkFields(request,actual+81);
  await h.page.retryBpw6PendingMeasurements('mac','sn');
  assert.equal(h.requests.length,firstCode===200?1:2);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);assert.equal(h.prompts.length,0);
});

test('concurrent oxygen history does not add an upload beside the live result',async()=>{
  const h=setup();let release;h.page.$post=(url,data)=>{h.requests.push(data);return new Promise(r=>release=r);};
  const row={type:'oxygen',realtime:true,realtimeSeq:10,dataarray:[{timestamp:wire-1142,spO2:98}]};
  h.page.BPW6paredata(row,'mac','sn');await flush();
  h.page.BPW6paredata({...row,realtime:false},'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,1);release({code:200});await flush();await flush();
  assert.equal(h.requests.length,1);assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

for(const type of ['BPdata','heartRate','oxygen'])test(type+' offline failure is retained and backfilled in the original zone after travel',async()=>{
  const h=setup();h.c.uni.getNetworkType=({success})=>success({networkType:'none'});
  h.page.$post=async(url,data)=>{h.requests.push(data);throw Error('offline');};
  h.page.BPW6paredata(packet(type),'mac','sn');await flush();await flush();assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
  h.setZone('Asia/Shanghai');h.page.$post=async(url,data)=>{h.requests.push(data);return {code:200};};
  await h.page.retryBpw6PendingMeasurements('mac','sn');assert.equal(h.requests.length,2);checkFields(h.requests[1],type==='oxygen'?actual+58:actual);
  await h.page.retryBpw6PendingMeasurements('mac','sn');assert.equal(h.requests.length,2);assert.equal(h.prompts.length,0);
});

for(const type of ['BPdata','heartRate'])test(type+' received history is retained even when the network reports offline',async()=>{
  const h=setup();h.c.uni.getNetworkType=({success})=>success({networkType:'none'});
  h.c.recordDeviceClock('sn',actual-86400,'America/Los_Angeles');
  h.page.isBpw6LiveBpUploadWindow=()=>false;h.page.tryStartBpw6PpgAfterBp=()=>{};
  h.page.bpw6BpSyncing=true;h.page.bpw6HrSyncing=true;
  h.page.ensureBpw6ServerHistoryLoaded=async()=>{throw Error('offline query');};
  h.page.$post=async()=>{throw Error('offline upload');};
  h.page.BPW6paredata({...packet(type),realtime:false},'mac','sn');
  if(type==='BPdata')h.page.BPW6paredata({type:'BP_history_empty'},'mac','sn');
  await flush();await flush();
  const pending=h.c.pendingHistoricalMeasurements('api');assert.equal(pending.length,1);assert.equal(pending[0].bpw6,true);
  checkFields(pending[0].confirmedMeasurement);
});

test('BPW6 sleep protocol retains the full device date including year',()=>{
  const h=setup(),row=h.c.protocol.parseDailyInfo([7,1,2,0x26,0x11,0x27,1,164,0,120,1,44,0,0,0]);
  assert.equal(row.date,'11/27');assert.equal(row.dateYmd,'2026-11-27');assert.equal(h.c.bpw6DailyDate(row),'2026-11-27');
  assert.equal(h.c.bpw6DailyDate({...row,dateYmd:'2026-02-30'}),'');
});

for(const type of ['sleep','activity'])test(type+' daily uploads use sync time and current zone without a historical zone prompt',async()=>{
  const h=setup();h.travel();const record={type,dateYmd:'2026-11-27',date:'11/27',daysAgo:3,sleepTotal:420,steps:123};
  h.page.BPW6paredata(record,'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,1);checkFields(h.requests[0],actual+58,'Asia/Shanghai');
  h.advance(23000);
  h.page.BPW6paredata({...record,dateYmd:'2026-11-30',daysAgo:0},'mac','sn');await flush();await flush();
  assert.equal(h.requests.length,2);checkFields(h.requests[1],actual+81,'Asia/Shanghai');
  assert.equal(h.prompts.length,0);
});

test('daily totals are ordered, retryable, and distinguish same values on different dates',async()=>{
  const h=setup();h.c.recordDeviceClock('sn',actual-10*86400,'America/Los_Angeles');
  const row={type:'activity',date:'2026-11-29',steps:100};h.setResponse(500);
  await h.page.uploadBpw6DailySummary(row,'mac','sn');h.setResponse(200);
  await Promise.all([h.page.uploadBpw6DailySummary(row,'mac','sn'),h.page.uploadBpw6DailySummary(row,'mac','sn')]);
  assert.equal(h.requests.length,2);
  await Promise.all([h.page.uploadBpw6DailySummary({...row,steps:200},'mac','sn'),h.page.uploadBpw6DailySummary(row,'mac','sn')]);
  assert.deepEqual(h.requests.map(r=>r.slaveData.steps),[100,100,200,100]);
  await h.page.uploadBpw6DailySummary({...row,date:'2026-11-28'},'mac','sn');assert.equal(h.requests.length,5);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

for(const type of ['activity','sleep'])test(type+' repeat totals deduplicate after time/zone changes and changed totals capture current seconds',async()=>{
  const h=setup(),row={type,dateYmd:'2026-11-29',steps:100,sleepTotal:420};h.advance(23000);
  await h.page.uploadBpw6DailySummary(row,'mac','sn');checkFields(h.requests[0],actual+81);
  h.advance(3600000);h.travel();await h.page.uploadBpw6DailySummary(row,'mac','sn');
  assert.equal(h.requests.length,1);
  await h.page.uploadBpw6DailySummary({...row,steps:200,sleepTotal:430},'mac','sn');
  assert.equal(h.requests.length,2);checkFields(h.requests[1],actual+3681,'Asia/Shanghai');
  assert.equal(h.prompts.length,0);
});

for(const retryViaPacket of [false,true])test('failed current daily summary retains its captured time and zone: packet='+retryViaPacket,async()=>{
  const h=setup(),row={type:'activity',dateYmd:'2026-11-29',steps:100};h.advance(23000);h.setResponse(500);
  await h.page.uploadBpw6DailySummary(row,'mac','sn');h.advance(3600000);h.travel();h.setResponse(200);
  if(retryViaPacket)await h.page.uploadBpw6DailySummary(row,'mac','sn');else await h.page.retryBpw6PendingMeasurements('mac','sn');
  assert.equal(h.requests.length,2);checkFields(h.requests[1],actual+81);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);assert.equal(h.prompts.length,0);
});

for(const retryViaPacket of [false,true])test('legacy failed midnight daily summary moves to current sync time only once: packet='+retryViaPacket,async()=>{
  const h=setup(),midnight=Date.parse('2026-11-29T00:00:00-08:00')/1000;h.setResponse(500);
  await h.page.uploadBpw6Record('mac','sn',{steps:100},'2026-11-29 00:00:00',{
    summaryDay:'2026-11-29',liveMeasurement:h.c.measurementUploadFields(midnight)});
  h.advance(23000);h.travel();
  if(retryViaPacket)await h.page.uploadBpw6DailySummary({type:'activity',dateYmd:'2026-11-29',steps:100},'mac','sn');
  else await h.page.retryBpw6PendingMeasurements('mac','sn');
  checkFields(h.requests[1],actual+81,'Asia/Shanghai');
  h.advance(3600000);h.setResponse(200);await h.page.retryBpw6PendingMeasurements('mac','sn');
  assert.equal(h.requests.length,3);checkFields(h.requests[2],actual+81,'Asia/Shanghai');
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);assert.equal(h.prompts.length,0);
});

test('a successful legacy midnight daily summary is not uploaded again after the time policy changes',async()=>{
  const h=setup(),midnight=Date.parse('2026-11-29T00:00:00-08:00')/1000;
  await h.page.uploadBpw6Record('mac','sn',{steps:100},'2026-11-29 00:00:00',{
    summaryDay:'2026-11-29',liveMeasurement:h.c.measurementUploadFields(midnight)});
  h.advance(23000);h.travel();await h.page.uploadBpw6DailySummary({type:'activity',dateYmd:'2026-11-29',steps:100},'mac','sn');
  assert.equal(h.requests.length,1);
});

test('only the latest failed total for a device day is retained for later synchronization',async()=>{
  const h=setup();h.setResponse(500);const row={type:'activity',date:'2026-11-29',steps:100};
  await h.page.uploadBpw6DailySummary(row,'mac','sn');await h.page.uploadBpw6DailySummary({...row,steps:200},'mac','sn');
  const pending=h.c.pendingHistoricalMeasurements('api');assert.equal(pending.length,1);assert.equal(pending[0].slaveData.steps,200);
  h.setResponse(200);await h.page.retryBpw6PendingMeasurements('mac','sn');assert.equal(h.requests.at(-1).slaveData.steps,200);
});

test('daily updates wait for the previous response and keep only the latest receipt',async()=>{
  const h=setup(),replies=[];h.page.$post=(url,data)=>{h.requests.push(data);return new Promise(r=>replies.push(r));};
  const row={type:'activity',date:'2026-11-29',steps:100};
  const first=h.page.uploadBpw6DailySummary(row,'mac','sn');
  const next=h.page.uploadBpw6DailySummary({...row,steps:200},'mac','sn');
  await flush();assert.equal(h.requests.length,1);
  replies.shift()({code:200});await first;await flush();assert.equal(h.requests.length,2);
  replies.shift()({code:200});await next;
  const receipts=h.saved.get('confirmedMeasurementTimezone:'+JSON.stringify(['u','api']));
  assert.equal(Object.keys(receipts).length,1);assert.equal(h.page._bpw6DailyUploads.size,0);
});

for(const type of ['activity','sleep'])test('identical '+type+' packets share a failed in-flight attempt and remain retryable later',async()=>{
  const h=setup(),row={type,dateYmd:h.page.getTimeAllJSON().YMD,steps:90,sleepTotal:0};let release;
  h.page.$post=(url,data)=>{h.requests.push(data);return new Promise((resolve,reject)=>release=()=>reject({statusCode:403,msg:'HTTP 403'}));};
  const first=h.page.uploadBpw6DailySummary(row,'mac','sn');await flush();
  const duplicate=h.page.uploadBpw6DailySummary(row,'mac','sn');release();
  const results=await Promise.all([first,duplicate]);
  assert.equal(h.requests.length,1);assert.equal(results[0].statusCode,403);assert.equal(results[1].statusCode,403);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
  h.page.$post=async(url,data)=>{h.requests.push(data);return {code:200};};
  await h.page.uploadBpw6DailySummary(row,'mac','sn');assert.equal(h.requests.length,2);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('actual BPW6 live, historical and daily uploads use the same fat_scale headers as iOS',async()=>{
  const h=setup(),sent=[];h.page.$url_jakoblife_fat_scale='/prod-api/jakoblife/fat_scale';
  h.page.$post=async(url,data,headers)=>{sent.push({url,data,headers});return {code:200};};
  h.page.BPW6paredata(packet('BPdata'),'mac','sn');await flush();await flush();
  h.page.BPW6paredata(packet('oxygen'),'mac','sn');await flush();await flush();
  await h.page.uploadBpw6DailySummary({type:'activity',date:'2026-11-29',steps:90},'mac','sn');
  await h.page.uploadBpw6DailySummary({type:'sleep',dateYmd:'2026-11-29',sleepTotal:420},'mac','sn');
  h.c.rememberDeviceTimezone('America/Los_Angeles');
  await h.page.Watch_Historical_data('mac',133,90,100,'sn','2026-11-29 20:59:32',undefined,{bpw6:true});
  assert.equal(sent.length,5);
  for(const row of sent){
    assert.equal(row.url,'api/prod-api/jakoblife/fat_scale');
    assert.equal(row.headers.Authorization,undefined);assert.equal(row.headers['content-type'],'application/json;charset=UTF-8');
    assert.equal(row.data.time,row.data.measurementTs);assert.equal(row.data.measurementTimezone,'America/Los_Angeles');
  }
});

test('a failed intermediate daily total cannot be replayed over the newest correction',async()=>{
  const h=setup(),row={type:'activity',date:'2026-11-29',steps:100};
  await h.page.uploadBpw6DailySummary(row,'mac','sn');h.setResponse(500);
  await h.page.uploadBpw6DailySummary({...row,steps:200},'mac','sn');h.setResponse(200);
  await h.page.uploadBpw6DailySummary(row,'mac','sn');
  await h.page.retryBpw6PendingMeasurements('mac','sn');
  assert.deepEqual(h.requests.map(r=>r.slaveData.steps),[100,200,100]);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('queued daily totals cannot cross an account change',async()=>{
  const h=setup();let reply;h.page.$post=(url,data)=>{h.requests.push(data);return new Promise(r=>reply=r);};
  const row={type:'activity',date:'2026-11-29',steps:100};
  const first=h.page.uploadBpw6DailySummary(row,'mac','sn');
  const next=h.page.uploadBpw6DailySummary({...row,steps:200},'mac','sn');
  await flush();h.saved.set('userid','other-user');reply({code:200});await Promise.all([first,next]);
  assert.equal(h.requests.length,1);assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('daily backfill retains its year and rejects an incomplete date instead of guessing',async()=>{
  const h=setup();h.c.recordDeviceClock('sn',Date.parse('2025-12-01T00:00:00Z')/1000,'America/Los_Angeles');
  await h.page.uploadBpw6DailySummary({type:'sleep',date:'12/31',dateYmd:'2025-12-31',sleepTotal:420},'mac','sn');
  await h.page.uploadBpw6DailySummary({type:'sleep',date:'12/31',sleepTotal:420},'mac','sn');
  assert.equal(h.requests.length,1);checkFields(h.requests[0],actual+58);
});

test('BPW6 measurement completion still reads oxygen as live and uploads only the latest value',async()=>{
  const h=setup(),calls=[];h.c.setTimeout=fn=>setImmediate(fn);
  const manager={readingState:{},readLatestSpO2History:async(id,options)=>calls.push([id,options.realtime])};
  h.method('_scheduleSpO2HistoryRead','pages/api/protocol/u16pro-ble-manager.js',1).call(manager,'mac');
  await flush();assert.deepEqual(calls,[['mac',true]]);
  h.c.setTimeout=(fn,ms)=>ms===10?setImmediate(fn):1;
  h.page.BPW6paredata({type:'oxygen',realtime:true,realtimeSeq:30,
    dataarray:[{timestamp:wire-3600,spO2:95},{timestamp:wire,spO2:98}]},'mac','sn');
  await flush();await flush();assert.equal(h.requests.length,1);assert.equal(h.requests[0].slaveData.oxygen,98);
  checkFields(h.requests[0],actual+58);assert.equal(h.prompts.length,0);
});

test('BPW6 synchronization retries saved data and only uses the known daily read command',async()=>{
  const h=setup(),calls=[];
  h.c.u16proBLE={readingState:{},readDailyInfo:async(...args)=>calls.push(['daily',...args]),
    readLatestBPHistory:async()=>{},readLatestHRHistory:async()=>{},readLatestSpO2History:async(id,options)=>calls.push(['oxygen',id,options.realtime])};
  h.page._bpw6HistSyncGen=1;h.page.beginOfflineHistoryBpTipSession=()=>{};
  h.page.retryBpw6PendingMeasurements=async(...args)=>calls.push(['retry',...args]);
  await h.method('_runSyncHistoricalData6').call(h.page,'mac','sn',1);
  assert.deepEqual(calls,[['retry','mac','sn'],['daily',0,'mac']]);
  assert.equal(h.page.bpw6SpO2Syncing,false);
});

for(const slaveData of [{steps:0},{sleep:'0H0M'},{heartrate:100,lowPressure:90,highPressure:133}])
for(const rows of [{},[{deviceSn:'sn',object:{details:[null,false]}}]])
test('BPW6 malformed/empty history cannot stop upload before POST: '+Object.keys(slaveData)+' '+Array.isArray(rows),async()=>{
  const h=setup();h.page.boolserverData={code:200,data:rows};h.page.boolserverOxygenData={code:200,data:{}};
  const res=await h.page.uploadBpw6Record('mac','sn',slaveData,'2026-11-29 23:19:02',{liveMeasurement:h.c.measurementUploadFields(actual)});
  assert.equal(res.code,200);assert.equal(h.requests.length,1);checkFields(h.requests[0]);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('BPW6 saved retries cannot delay Bluetooth reads while the network is stalled',async()=>{
  const h=setup(),reads=[];let release;h.page.retryBpw6PendingMeasurements=()=>new Promise(r=>release=r);
  h.page.ensureBpw6ServerHistoryLoaded=()=>{throw Error('must not block BLE on an extra preload');};
  h.c.u16proBLE={readingState:{},readDailyInfo:async()=>reads.push('daily'),readLatestBPHistory:async()=>reads.push('BP'),
    readLatestHRHistory:async()=>reads.push('HR'),readLatestSpO2History:async()=>reads.push('oxygen')};
  h.page._bpw6HistSyncGen=1;h.page.beginOfflineHistoryBpTipSession=()=>{};
  await h.method('_runSyncHistoricalData6').call(h.page,'mac','sn',1);
  assert.deepEqual(reads,['daily','BP','HR']);release();
});

test('BPW6 overlapping synchronization attempts share one saved retry queue',async()=>{
  const h=setup();h.setResponse(500);
  await h.page.uploadBpw6Record('mac','sn',{oxygen:98},'2026-11-29 23:19:02',{liveMeasurement:h.c.measurementUploadFields(actual),realtimeOxygen:true});
  let release;h.page.$post=(url,data)=>{h.requests.push(data);return new Promise(r=>release=r);};
  const first=h.page.retryBpw6PendingMeasurements('mac','sn'),second=h.page.retryBpw6PendingMeasurements('mac','sn');
  await flush();assert.equal(h.requests.length,2);release({code:200});await Promise.all([first,second]);
  await h.page.retryBpw6PendingMeasurements('mac','sn');assert.equal(h.requests.length,2);
});

for(const liveMarker of [{realtimeOxygen:true},{historyRawTime:'2026-11-29 23:00:00'}])
test('pending BPW6 oxygen history is skipped while known live failures and other metrics retry: '+Object.keys(liveMarker),async()=>{
  const h=setup(),fields=h.c.measurementUploadFields(actual);h.setResponse(500);
  // Simulate records retained by the old version, including one without a source marker.
  await h.page.uploadBpw6Record('mac','sn',{oxygen:98},'2026-11-29 22:00:00',{liveMeasurement:fields});
  await h.page.uploadBpw6Record('mac','sn',{oxygen:97},actual,{liveMeasurement:fields,...liveMarker});
  await h.page.uploadBpw6Record('mac','sn',{heartrate:85},actual,{liveMeasurement:fields});
  await h.page.uploadBpw6DailySummary({type:'activity',dateYmd:'2026-11-29',steps:100},'mac','sn');
  h.travel();h.advance(3600000);h.setResponse(200);
  await h.page.retryBpw6PendingMeasurements('mac','sn');
  assert.deepEqual(JSON.parse(JSON.stringify(h.requests.slice(4).map(row=>row.slaveData))),[{oxygen:97},{heartrate:85},{steps:100}]);
  checkFields(h.requests[4],actual);
  const remaining=h.c.pendingHistoricalMeasurements('api');
  assert.equal(remaining.length,1);assert.equal(remaining[0].slaveData.oxygen,98);
  await h.page.retryBpw6PendingMeasurements('mac','sn');
  assert.equal(h.requests.length,7);assert.equal(h.prompts.length,0);
});

test('background retry cannot resurrect an old daily total after a fresh device total succeeds',async()=>{
  const h=setup();h.setResponse(500);const fields=h.c.measurementUploadFields(actual);
  await h.page.uploadBpw6Record('mac','sn',{oxygen:98},actual,{liveMeasurement:fields,realtimeOxygen:true});
  await h.page.uploadBpw6DailySummary({type:'activity',date:'2026-11-29',steps:100},'mac','sn');
  let release;h.page.$post=(url,data)=>{h.requests.push(data);return data.slaveData.oxygen?new Promise(r=>release=r):Promise.resolve({code:200});};
  const retry=h.page.retryBpw6PendingMeasurements('mac','sn');await flush();
  await h.page.uploadBpw6DailySummary({type:'activity',date:'2026-11-29',steps:200},'mac','sn');
  release({code:200});await retry;
  assert.deepEqual(h.requests.filter(r=>r.slaveData.steps!=null).map(r=>r.slaveData.steps),[100,200]);
});

test('a queued daily retry rechecks whether a newer total already superseded it',async()=>{
  const h=setup(),replies=[];h.page.$post=(url,data)=>{h.requests.push(data);return new Promise(r=>replies.push(r));};
  const first=h.page.uploadBpw6DailySummary({type:'activity',date:'2026-11-29',steps:100},'mac','sn');await flush();
  const fresh=h.page.uploadBpw6DailySummary({type:'activity',date:'2026-11-29',steps:200},'mac','sn');
  const retry=h.page.retryBpw6PendingMeasurements('mac','sn');await flush();
  replies.shift()({code:200});await first;await flush();
  replies.shift()({code:200});await fresh;await retry;
  assert.deepEqual(h.requests.map(r=>r.slaveData.steps),[100,200]);
});

test('BPW6 successful saved HR retry shares the server-lag grace period with newly received history',async()=>{
  const h=setup();h.page.markBpw6HrSlotUploaded=h.method('markBpw6HrSlotUploaded').bind(h.page);
  h.setResponse(500);const fields=h.c.measurementUploadFields(actual);
  await h.page.uploadBpw6Record('mac','sn',{heartrate:85},'2026-11-29 23:19:02',{liveMeasurement:fields});
  h.setResponse(200);await h.page.retryBpw6PendingMeasurements('mac','sn');
  h.page.findExistingBpw6HrAtSlot=()=>52;
  await h.page.uploadBPW6HrHistoryWithDeduplication('mac','sn',[{timestamp:actual,dateTimeKey:'2026-11-29 23:19:02',heartRate:85,liveMeasurement:fields}]);
  assert.equal(h.requests.length,2);
});

test('BPW6 upload and query requests opt into bounded network waits without changing BPW1',async()=>{
  const h=setup(),options=[];h.page.$post=async(url,data,headers,opts)=>{options.push(opts);return {code:200,data:[]};};
  const fields=h.c.measurementUploadFields(actual);
  await h.page.uploadBpw6Record('mac','sn',{oxygen:98},actual,{liveMeasurement:fields});
  await h.page.Watch_Historical_data('mac',119,78,96,'sn',actual,undefined,{liveMeasurement:fields,bpw6:true});
  await h.page.Watch_Historical_data('mac',120,80,70,'bpw1',actual,undefined,{liveMeasurement:fields});
  h.page.queryBloodPressureData=h.method('queryBloodPressureData').bind(h.page);
  await h.method('ensureBpw6ServerHistoryLoaded').call(h.page,'sn');
  await h.method('queryBloodPressureData').call(h.page,['bpw1']);
  assert.deepEqual(options.map(o=>o&&o.timeout),[15000,15000,undefined,15000,undefined]);
});

test('standalone HR live metadata does not reuse the previously selected historical zone',async()=>{
  const h=setup();h.travel();await h.page.Watch_Historical_data('mac','','',70,'sn','2026-11-28 23:19:02');
  const live=h.c.measurementUploadFields(actual+1);const record={date:'2026-11-30',time:'15:19:03',heartRate:96,liveMeasurement:live};
  await h.page.uploadBpw1HeartRateMissingInDb('mac','sn',[record]);
  checkFields(h.requests[1],actual+1,'Asia/Shanghai');assert.equal(h.prompts.length,1);
  assert.deepEqual(Object.keys(h.requests[1].slaveData),['heartrate']);
});

test('standalone oxygen live fields retain seconds and failed uploads do not mark a successful slot',async()=>{
  const h=setup();h.travel();h.setResponse(500);
  h.page.bpw6SpO2Buffer=[{timestamp:actual,dateTimeKey:'2026-11-30 15:19:02',spO2:98,liveMeasurement:h.c.measurementUploadFields(actual)}];
  await h.page.uploadBPW6RealtimeSpO2('mac','sn');checkFields(h.requests[0],actual,'Asia/Shanghai');
  assert.equal(h.page.bpw6UploadedSpO2SlotValue,undefined);assert.equal(h.prompts.length,0);
});

test('server/other-device Unix timestamps never enter the BPW6 wire conversion',()=>{
  const h=setup();checkFields(h.c.measurementUploadFields(actual));
  const other={type:'other-device',timestamp:actual};assert.equal(h.c.normalizeBpw6MeasurementPacket(other,['sn']),other);
});

for(const type of ['heartRate','oxygen'])test('BPW1 '+type+' parser marks only the fresh individual measurement as live',async()=>{
  const h=setup();h.travel();const wall='2026-11-30 15:19:02',old={date:'2026-11-27',time:'23:19:02',heartRate:70};
  h.c.Healthparser={parseProtocolData:()=>({data:{records:[old,{date:'2026-11-30',time:'15:19:02',heartRate:96}]}})};
  Object.assign(h.page,{shoubiaomac:'mac',shoubiaosn:'sn',dataBuffer:[],formatData:()=>'',
    parseProtocolData:()=>({Protocolsubcommand:type==='oxygen'?'02':'00',Covmamlueand:'0000000000000000'}),
    parseBinaryTime:()=>({year:2026,month:11,day:30,datealltime:'2026-11-30'}),
    parseHeartRateData:()=>({time:'15:19:02',diastolic:type==='oxygen'?98:96}),
    isBpw1LikelyLiveVitalTs:t=>Math.abs(t-(actual+58))<180,isDeviceNewerThanApiBaseline:()=>true,
    shouldHoldBpw1HrForBpPair:()=>false,sendack2(){},resetDataState(){}});
  h.method(type==='oxygen'?'handleXueyangBufferData':'handleXinlvBufferData').call(h.page,'mac','svc','write');
  await flush();await flush();await flush();
  const fresh=h.requests.find(row=>row.time===actual);assert.ok(fresh);checkFields(fresh,actual,'Asia/Shanghai');
  if(type==='heartRate'){
    assert.equal(h.requests.length,2);assert.equal(h.prompts.length,1);
    assert.equal(h.requests.find(row=>row.time!==actual).measurementTimezone,'America/Los_Angeles');
  }else{assert.equal(h.requests.length,1);assert.equal(h.prompts.length,0);}
});

for(const [mode,seed,skip,realtime]of [[true,false,false,true],[false,false,false,false],[true,true,false,false],[true,false,true,false]])
test('BPW6 HR manager tags only a usable live result: '+[mode,seed,skip],()=>{
  const h=setup(),item={timestamp:wire,value:96};let callback;
  const manager={readingState:{hrBuffer:[item],hrRealtimeMode:mode,hrSeedOnly:seed,hrInterval:5},state:{},
    callbacks:{onHRHistory:r=>callback=r},_findRealtimeChangedHr:()=>({item,skipUpload:skip}),
    _resetHRReadingState(){},_flushPendingHRHistoryReadSoon(){}};
  const result=h.method('_finalizeHRHistoryRead','pages/api/protocol/u16pro-ble-manager.js',1).call(manager);
  assert.equal(result.realtime,realtime);assert.equal(callback.realtime,realtime);assert.equal(result.allList[0].timestamp,wire);
});
