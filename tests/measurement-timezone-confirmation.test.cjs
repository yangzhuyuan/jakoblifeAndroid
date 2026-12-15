const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8'),flush=()=>new Promise(setImmediate);
function setup(saved=new Map([['userid','user'],['token','token']])){
  let zone='America/Los_Angeles',failWrite=false;const requests=[],prompts=[];
  const storage={getStorageSync:key=>saved.has(key)?JSON.parse(JSON.stringify(saved.get(key))):'',
    setStorageSync:(key,value)=>{if(failWrite)throw Error('quota');saved.set(key,JSON.parse(JSON.stringify(value)));},$on(){},$off(){}};
  const c=vm.createContext({Date,Intl,console:{log(){},warn(){},error(){}},uni:storage,setTimeout,clearTimeout,
    plus:{os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>zone})})}}});
  for(const name of ['timezone','measurementTime','measurementProvenance','measurementTimezoneConfirmation'])
    vm.runInContext(read('pages/api/unitls/'+name+'.js').replace(/^import .*$/gm,'').replace(/\bexport /g,''),c);
  const options={baseUrl:'api',endpoint:'/upload',storage,
    post:(url,data,headers)=>new Promise((resolve,reject)=>requests.push({url,data,headers,resolve,reject})),
    chooseTimezone:(record,choices,records)=>new Promise(resolve=>prompts.push({record,choices,records,resolve}))};
  const record=(rawTime='2026-11-27 17:05:02',extra={})=>({deviceSn:'watch',mac:'mac',deviceTypeId:'2',rawTime,slaveData:{heartrate:70,lowPressure:80,highPressure:120},...extra});
  return {c,saved,storage,requests,prompts,options,record,setZone:value=>zone=value,failWrites:value=>failWrite=value,
    travel(){c.rememberDeviceTimezone('America/Los_Angeles');zone='Asia/Shanghai';},
    upload:(row,extra={})=>c.uploadHistoricalMeasurement(row,{...options,...extra})};
}
const plain=value=>JSON.parse(JSON.stringify(value));

test('fat_scale keeps the existing device-ingestion headers while other endpoints keep bearer authentication',async()=>{
  for(const endpoint of ['/prod-api/jakoblife/fat_scale','/prod-api/device_app/pressure_data']) {
    const h=setup(),row=h.record(1795827902),fields={time:1795827902,measurementTs:1795827902,measurementTimezone:'America/Los_Angeles'};
    const pending=h.upload(row,{endpoint,liveMeasurement:fields});await flush();
    const request=h.requests[0];assert.equal(request.url,'api'+endpoint);
    assert.equal(request.headers['content-type'],'application/json;charset=UTF-8');
    assert.equal(request.headers.Authorization,endpoint.endsWith('/fat_scale')?undefined:'Bearer token');
    assert.equal(request.data.measurementTs,fields.time);assert.equal(request.data.measurementTimezone,fields.measurementTimezone);
    request.resolve({code:200});await pending;
    assert.equal((await h.upload(row,{endpoint,liveMeasurement:fields})).duplicateSkipped,true);
    assert.equal(h.requests.length,1);
  }
});

test('fat_scale still guards account changes even though its original request contract omits bearer auth',async()=>{
  const h=setup();h.travel();const upload=h.upload(h.record(),{endpoint:'/prod-api/jakoblife/fat_scale'});
  await flush();h.saved.set('userid','another-user');h.prompts[0].resolve('America/Los_Angeles');
  assert.equal((await upload).code,-2);assert.equal(h.requests.length,0);
});

test('HTTP failure diagnostics remain readable when the console truncates objects',async()=>{
  const h=setup(),logs=[];h.c.console.warn=(...args)=>logs.push(args);
  const upload=h.upload(h.record(1795827902),{liveMeasurement:{time:1795827902,measurementTs:1795827902,measurementTimezone:'America/Los_Angeles'}});
  await flush();h.requests[0].reject({statusCode:403,msg:'HTTP 403'});const failure=await upload;
  assert.equal(failure.statusCode,403);assert.equal(failure.retained,true);
  assert.ok(logs.some(args=>args.length===1&&typeof args[0]==='string'&&args[0].includes('HTTP=403')));
  assert.ok(logs.some(args=>args[0]==='[measurement-upload] message: HTTP 403'));
});

test('upload failures keep the original network/HTTP cause and confirmed retry fields',async()=>{
  for(const error of [{errMsg:'request:fail timeout'},{statusCode:503,code:500,msg:'Service unavailable'},new TypeError('request failed')]) {
    const h=setup(),row=h.record(1795827902);
    const request=h.upload(row,{liveMeasurement:{time:1795827902,measurementTs:1795827902,measurementTimezone:'America/Los_Angeles'}});
    await flush();h.requests[0].reject(error);const result=await request;
    assert.equal(result.code,-3);assert.equal(result.stage,'request');assert.equal(result.retained,true);
    assert.equal(result.message,error.errMsg||error.msg||error.message);assert.ok(result.elapsedMs>=0);
    if(error.statusCode)assert.equal(result.statusCode,503);
    assert.equal(h.c.pendingHistoricalMeasurements('api')[0].confirmedMeasurement.time,1795827902);
  }
});

test('pre-request exceptions report the actual stage instead of looking like a network failure',async()=>{
  const h=setup(),row=h.record(1795827902);
  const result=await h.upload(row,{serverRows:()=>{throw new TypeError('invalid cached history');}});
  assert.equal(result.stage,'deduplication');assert.equal(result.message,'invalid cached history');assert.equal(h.requests.length,0);
});
function component(h){
  const src=read('pages/tabBar/main/MeasurementTimezoneConfirm.vue').split('<script>')[1].split('</script>')[0];
  h.c.module={exports:{}};vm.runInContext(src.replace(/^import .*$/gm,'').replace('export default','module.exports ='),h.c);
  const def=h.c.module.exports,page={...def.data(),active:true,baseUrl:'api',$t:key=>key};
  for(const[k,v]of Object.entries(def.methods))page[k]=v.bind(page);
  for(const[k,v]of Object.entries(def.computed||{}))Object.defineProperty(page,k,{get:()=>v.call(page)});
  return {def,page};
}
function mainMethod(h,name){const source=read('pages/tabBar/main/Main.vue'),start=source.search(new RegExp('^\\t{3}(?:async )?'+name+'\\(','m')),end=source.indexOf('\n\t\t\t},',start)+6;assert.ok(start>=0,name);return vm.runInContext('({'+source.slice(start,end)+'})',h.c)[name];}
function mainPage(h){h.c.isBPReaderDeviceSn=()=>false;const p={isValidBpw1HeartRate:()=>true,$url_APP_IP:'api',$url_jakoblife_fat_scale:'/upload',$post:h.options.post,
  $refs:{measurementTimezoneConfirm:{request:h.options.chooseTimezone}},scheduleHomeRefreshAfterHistoryUpload(){},hydrateBpw6UploadedHrSlots(){},persistBpw6UploadedHrSlots(){}};
  for(const name of ['Watch_Historical_data','buildHistoryDedupLookup'])p[name]=mainMethod(h,name).bind(p);return p;}

test('legacy cached watch payload waits for a zone and shares deduplication with backfill',async()=>{
  const h=setup();h.travel();const page=mainPage(h),at=1795827902,row=h.record(at);
  const retry=mainMethod(h,'retryCachedWatchMeasurement').bind(page);
  const cached={deviceSn:row.deviceSn,mac:row.mac,deviceTypeId:'2',slaveData:row.slaveData,time:at,measurementTs:at,measurementTimezone:''};
  const first=retry(cached),duplicate=h.upload(row);await flush();
  assert.equal(h.requests.length,0);assert.equal(h.prompts.length,1);
  h.prompts[0].resolve('America/Los_Angeles');await flush();assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].data.time,at);assert.equal(h.requests[0].data.measurementTs,at);
  assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');
  h.requests[0].resolve({code:200});await Promise.all([first,duplicate]);
  assert.equal((await retry(cached)).duplicateSkipped,true);assert.equal(h.requests.length,1);
});

test('cached watch payload with a known zone retains its exact fields after travel',async()=>{
  const h=setup();h.travel();const page=mainPage(h),row=h.record(1795827902);
  const cached={deviceSn:row.deviceSn,mac:row.mac,deviceTypeId:'2',slaveData:row.slaveData,time:row.rawTime,
    measurementTs:row.rawTime,measurementTimezone:'America/Los_Angeles'};
  const pending=mainMethod(h,'retryCachedWatchMeasurement').call(page,cached);await flush();
  assert.equal(h.prompts.length,0);assert.deepEqual(plain(h.requests[0].data),plain(cached));
  h.requests[0].resolve({code:200});await pending;
});

test('entering home, returning to home and timezone changes never open an old saved queue',()=>{
  const h=setup();h.travel();h.c.retainPendingMeasurement({...h.record(),uploadKind:'watch-history',baseUrl:'api'});
  const {def,page}=component(h);def.mounted.call(page);def.watch.active.call(page,true);page.zoneChanged();def.watch.baseUrl.call(page);
  assert.equal(page.opened,false);assert.equal(h.requests.length,0);assert.equal(h.prompts.length,0);assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
});
test('same timezone does not prompt and known measurements use the original history uploader',async()=>{
  const h=setup();h.c.recordDeviceClock('watch',1700000000,'America/Los_Angeles');
  const promise=h.upload(h.record());await flush();assert.equal(h.prompts.length,0);assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].data.time,1795827902);h.requests[0].resolve({code:200});await promise;
});

for(const [zone,at]of [['Asia/Shanghai',1795770302],['America/Los_Angeles',1795827902]])
for(const slaveData of [{highPressure:120,lowPressure:80,heartrate:70},{heartrate:70},{oxygen:98}])
test('same saved/current zone skips selection and retains seconds/deduplication: '+zone+' '+Object.keys(slaveData),async()=>{
  const h=setup();h.setZone(zone);h.c.rememberDeviceTimezone(zone);
  const row=h.record('2026-11-27 17:05:02',{slaveData}),a=h.upload(row),b=h.upload(row);await flush();
  assert.equal(h.prompts.length,0);assert.equal(h.requests.length,1);
  const fields=h.requests[0].data;assert.equal(fields.time,at);assert.equal(fields.measurementTs,at);assert.equal(fields.measurementTimezone,zone);
  h.requests[0].resolve({code:200});await Promise.all([a,b]);assert.equal((await h.upload(row)).duplicateSkipped,true);
  assert.equal(h.requests.length,1);assert.equal(h.c.getDeviceTimeZone(),zone);
});

test('same saved/current zone preserves absolute instants and previously confirmed retries',async()=>{
  const h=setup();h.c.rememberDeviceTimezone('America/Los_Angeles');const row=h.record(1795827902);
  const first=h.upload(row);await flush();assert.equal(h.prompts.length,0);assert.equal(h.requests[0].data.time,1795827902);
  h.requests[0].reject(Error('offline'));await first;h.setZone('Asia/Shanghai');
  const retry=h.upload(row);await flush();assert.equal(h.prompts.length,0);
  assert.equal(h.requests[1].data.time,1795827902);assert.equal(h.requests[1].data.measurementTimezone,'America/Los_Angeles');
  h.requests[1].resolve({code:200});await retry;
});

test('same zone cannot auto-upload an ambiguous or nonexistent device clock',async()=>{
  const h=setup();h.c.rememberDeviceTimezone('America/Los_Angeles');
  for(const raw of ['2026-03-08 02:30:00','2026-11-01 01:30:00'])
    assert.equal((await h.upload(h.record(raw))).measurementTimezonePending,true);
  assert.equal(h.prompts.length,0);assert.equal(h.requests.length,0);
});

test('a timezone change observed before backfill still prompts even when the watcher saved the new current zone',async()=>{
  const h=setup();h.travel();h.c.rememberDeviceTimezone('Asia/Shanghai');
  const pending=h.upload(h.record());await flush();assert.equal(h.requests.length,0);assert.equal(h.prompts.length,1);
  h.prompts[0].resolve('America/Los_Angeles');await flush();h.requests[0].resolve({code:200});await pending;
  assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');
});

for(const [zone,previous,at] of [['Asia/Shanghai','America/Los_Angeles',1795770302],['America/Los_Angeles','Asia/Shanghai',1795827902]])
for(const watcher of [false,true]) test('latest saved zone matches after restart despite an older previous zone: '+zone+' watcher='+watcher,async()=>{
  const saved=new Map([['userid','user'],['token','token'],['measurementPhoneTimezoneHistory',{current:zone,previous}]]);
  const h=setup(saved);h.setZone(zone);
  // An old device clock must not override the user's current-zone rule either.
  h.c.recordDeviceClock('watch',1700000000,previous);
  if(watcher){h.c.refreshTimezoneWatch();h.c.refreshTimezoneWatch();}
  const rows=[h.record(),h.record('2026-11-27 17:05:03'),h.record('2026-11-27 17:05:04')];
  const jobs=rows.map(row=>h.upload(row)),duplicate=h.upload(rows[0]);await flush();
  assert.equal(h.prompts.length,0);assert.equal(h.requests.length,3);
  assert.deepEqual(h.requests.map(r=>[r.data.time,r.data.measurementTs,r.data.measurementTimezone]),
    [0,1,2].map(i=>[at+i,at+i,zone]));
  h.requests.forEach(r=>r.resolve({code:200}));await Promise.all([...jobs,duplicate]);
  assert.equal((await h.upload(rows[0])).duplicateSkipped,true);assert.equal(h.requests.length,3);
  assert.deepEqual(saved.get('measurementPhoneTimezoneHistory'),{current:zone,previous});
});

test('reopening in the saved zone uploads unconfirmed history in the current zone without resurrecting old alternatives',async()=>{
  const old=setup();old.travel();old.c.refreshTimezoneWatch();old.c.refreshTimezoneWatch();
  const change=old.upload(old.record());await flush();assert.equal(old.prompts.length,1);
  old.prompts[0].resolve(null);await change;
  const reopened=setup(old.saved);reopened.setZone('Asia/Shanghai');reopened.c.refreshTimezoneWatch();
  const job=reopened.upload(reopened.record());await flush();
  assert.equal(reopened.prompts.length,0);assert.equal(reopened.requests.length,1);
  assert.equal(reopened.requests[0].data.measurementTimezone,'Asia/Shanghai');
  assert.equal(reopened.requests[0].data.time,1795770302);
  reopened.requests[0].resolve({code:200});await job;
  const next=reopened.upload(reopened.record('2026-11-27 17:06:02'));await flush();
  assert.equal(reopened.prompts.length,0);assert.equal(reopened.requests[1].data.time,1795770362);
  assert.equal(reopened.requests[1].data.measurementTimezone,'Asia/Shanghai');
  reopened.requests[1].resolve({code:200});await next;
});

test('same saved zone keeps an explicitly confirmed retry in its original zone',async()=>{
  const h=setup();h.travel();const row=h.record(),first=h.upload(row);await flush();
  h.prompts[0].resolve('America/Los_Angeles');await flush();h.requests[0].reject(Error('offline'));await first;
  const reopened=setup(h.saved);reopened.setZone('Asia/Shanghai');reopened.c.refreshTimezoneWatch();
  const retry=reopened.upload(row);await flush();assert.equal(reopened.prompts.length,0);
  assert.deepEqual(plain(reopened.requests[0].data),plain(h.requests[0].data));
  reopened.requests[0].resolve({code:200});await retry;
});

test('same saved zone with old alternatives preserves absolute timestamps and retains ambiguous wall clocks',async()=>{
  const saved=new Map([['userid','user'],['token','token'],['measurementPhoneTimezoneHistory',{current:'America/Los_Angeles',previous:'Asia/Shanghai'}]]);
  const h=setup(saved);
  for(const value of ['2026-03-08 02:30:00','2026-11-01 01:30:00']) {
    const result=await h.upload(h.record(value));assert.equal(result.measurementTimezonePending,true);
  }
  assert.equal(h.prompts.length,0);assert.equal(h.requests.length,0);
  const row=h.record('2026-11-01T01:30:00-08:00'),job=h.upload(row);await flush();
  assert.equal(h.prompts.length,0);assert.equal(h.requests[0].data.time,Date.parse(row.rawTime)/1000);
  h.requests[0].resolve({code:200});await job;assert.equal(h.c.pendingHistoricalMeasurements('api').length,2);
});

test('a real change to a different zone with the same offset still requires confirmation',async()=>{
  const h=setup();h.c.rememberDeviceTimezone('America/Los_Angeles');h.setZone('America/Vancouver');
  h.c.refreshTimezoneWatch();h.c.refreshTimezoneWatch();
  const job=h.upload(h.record());await flush();assert.equal(h.requests.length,0);assert.equal(h.prompts.length,1);
  assert.deepEqual(plain(h.prompts[0].choices),[{kind:'current',zone:'America/Vancouver'},{kind:'previous',zone:'America/Los_Angeles'}]);
  h.prompts[0].resolve(null);await job;
});

test('first install without a timezone change uploads valid history in the current zone',async()=>{
  const h=setup();h.c.historicalTimezoneChoices(h.record());
  assert.equal(h.saved.get('measurementPhoneTimezoneHistory').current,'America/Los_Angeles');
  const a=h.upload(h.record()),b=h.upload(h.record('2026-11-27 17:05:03'));await flush();
  assert.equal(h.prompts.length,0);assert.equal(h.requests.length,2);
  assert.deepEqual(h.requests.map(r=>r.data.time),[1795827902,1795827903]);
  h.requests.forEach(r=>r.resolve({code:200}));await Promise.all([a,b]);
});
for(const [zone,at]of[['America/Los_Angeles',1795827902],['Asia/Shanghai',1795770302]])
test('a real backfill waits for the chosen timezone and retains seconds: '+zone,async()=>{
  const h=setup();h.travel();const row=h.record(),promise=h.upload(row);await flush();
  assert.equal(h.requests.length,0);assert.deepEqual(plain(h.prompts[0].choices),[{kind:'current',zone:'Asia/Shanghai'},{kind:'previous',zone:'America/Los_Angeles'}]);
  h.prompts[0].resolve(zone);await flush();assert.equal(h.requests.length,1);
  assert.deepEqual(plain(h.requests[0].data),{deviceSn:'watch',mac:'mac',deviceTypeId:'2',slaveData:plain(row.slaveData),time:at,measurementTs:at,measurementTimezone:zone});
  h.requests[0].resolve({code:200});await promise;
});
test('concurrent records share one dialog and confirmation lets later new records use the current zone',async()=>{
  const h=setup();h.travel();const {page}=component(h),options={chooseTimezone:(r,c,rows)=>page.request(rows,c)};
  const first=h.upload(h.record(),options),duplicate=h.upload(h.record(),options),next=h.upload(h.record('2026-11-27 17:05:03'),options);
  await flush();assert.equal(page.opened,true);assert.equal(page.records.length,2);assert.equal(h.requests.length,0);
  page.checkAll(true);page.select('America/Los_Angeles');page.submit();await flush();assert.equal(h.requests.length,2);
  h.requests.forEach(r=>r.resolve({code:200}));await Promise.all([first,duplicate,next]);
  assert.equal((await h.upload(h.record(),options)).duplicateSkipped,true);assert.equal(h.requests.length,2);
  const later=h.upload(h.record('2026-11-28 08:00:00'),options);await flush();assert.equal(page.opened,false);
  h.requests.at(-1).resolve({code:200});await later;
  assert.equal(h.requests.at(-1).data.measurementTimezone,'Asia/Shanghai');
});

for(const selected of ['Asia/Shanghai','America/Los_Angeles'])test('confirming with no checks uses current zone for the entire batch and handles this change: '+selected,async()=>{
  const h=setup();h.travel();const page=component(h).page,rows=tenRecords(h);
  const options={historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)};
  const job=h.upload(rows[0],options);await flush();
  assert.equal(page.selected,'Asia/Shanghai');assert.equal(page.checkedIds.length,0);assert.equal(page.canSubmit,true);
  page.select(selected);assert.equal(page.checkedIds.length,0);page.submit();await flush();
  h.requests[0].reject(Error('offline'));await job;
  for(const row of rows){const retry=h.upload(row,options);await flush();assert.equal(page.opened,false);
    const data=h.requests.at(-1).data;assert.equal(data.measurementTimezone,'Asia/Shanghai');
    assert.equal(data.time,Date.parse(row.rawTime.replace(' ','T')+'+08:00')/1000);h.requests.at(-1).resolve({code:200});await retry;}
  const newRow=h.upload(h.record('2026-11-28 09:30:00'),options);await flush();assert.equal(page.opened,false);
  assert.equal(h.requests.at(-1).data.measurementTimezone,'Asia/Shanghai');h.requests.at(-1).resolve({code:200});await newRow;
});

test('range selection uses tapped endpoint identities; all/none covers records beyond the visible page',async()=>{
  const h=setup();h.travel();const page=component(h).page;
  const rows=Array.from({length:120},(_,i)=>({...h.record(1795827902+i),selectionId:String(i)}));
  const choice=page.request(rows,h.c.historicalTimezoneChoices(rows[0]));
  assert.equal(page.checkedIds.length,0);assert.equal(page.visibleRecords.length,50);
  page.select('America/Los_Angeles');assert.equal(page.checkedIds.length,0);
  page.displayLimit=120;page.startRange();page.toggleRecord(rows[80]);assert.equal(page.checkedIds.length,0);
  // A concurrently arriving earlier row must not shift the chosen anchor.
  page.records.unshift({...h.record(1795827800),selectionId:'earlier'});
  page.toggleRecord(rows[60]);assert.equal(page.rangeOpen,false);
  assert.deepEqual(plain(page.checkedIds),rows.slice(60,81).map(row=>row.selectionId));
  page.toggleRecord(rows[70]);assert.equal(page.checkedIds.length,20);
  page.startRange();page.toggleRecord(rows[90]);page.startRange();assert.equal(page.checkedIds.length,20);
  page.checkAll(true);assert.equal(page.checkedIds.length,121);page.checkAll(false);assert.equal(page.checkedIds.length,0);
  page.cancelAll();assert.equal(await choice,null);
});

for(const isolated of ['account','server','device'])test('acknowledging a change does not suppress another '+isolated+' history review',async()=>{
  const h=setup();h.travel();const first=h.upload(h.record());await flush();h.prompts[0].resolve('Asia/Shanghai');await flush();
  h.requests[0].resolve({code:200});await first;
  if(isolated==='account')h.saved.set('userid','another-user');
  const row=h.record('2026-11-28 10:00:00',isolated==='device'?{deviceSn:'other-watch'}:{});
  const next=h.upload(row,isolated==='server'?{baseUrl:'other-api'}:{});await flush();assert.equal(h.prompts.length,2);
  h.prompts[1].resolve('Asia/Shanghai');await flush();h.requests[1].resolve({code:200});await next;
});

test('an old dialog cannot acknowledge a later round trip between the same two regions',async()=>{
  const h=setup();h.travel();const row=h.record(),first=h.upload(row);await flush();
  h.setZone('America/Los_Angeles');h.c.refreshTimezoneWatch();h.setZone('Asia/Shanghai');h.c.refreshTimezoneWatch();
  h.prompts[0].resolve('Asia/Shanghai');assert.equal((await first).measurementTimezonePending,true);assert.equal(h.requests.length,0);
  const next=h.upload(row);await flush();assert.equal(h.prompts.length,2);
  h.prompts[1].resolve('America/Los_Angeles');await flush();h.requests[0].resolve({code:200});await next;
});

test('invalid choices cannot mark the current timezone change as handled',async()=>{
  const h=setup();h.travel();const row=h.record(),first=h.upload(row);await flush();h.prompts[0].resolve('Europe/London');
  assert.equal((await first).measurementTimezonePending,true);assert.equal(h.requests.length,0);
  const next=h.upload(row);await flush();assert.equal(h.prompts.length,2);h.prompts[1].resolve(null);await next;
});

test('historical timezone choice never becomes the timezone for subsequent normal measurements',async()=>{
  const h=setup();h.travel();const at=Date.parse('2026-11-30T12:14:24+08:00')/1000;
  h.c.recordDeviceClock('watch',at-86400,'Asia/Shanghai');
  const clocks=JSON.stringify(h.saved.get('deviceMeasurementClocks:watch'));
  const history=h.upload(h.record());await flush();h.prompts[0].resolve('America/Los_Angeles');await flush();
  assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');h.requests[0].resolve({code:200});await history;
  assert.equal(h.c.getDeviceTimeZone(),'Asia/Shanghai');assert.equal(JSON.stringify(h.saved.get('deviceMeasurementClocks:watch')),clocks);
  assert.ok(![...h.saved.keys()].some(key=>key.startsWith('measurementOrigin:')),'history choice must not replace live measurement provenance');
  const page=mainPage(h);page.resolveUploadTime=mainMethod(h,'resolveUploadTime').bind(page);page.isBpw1HistorySyncing=()=>false;
  const live=mainMethod(h,'jakoblife_fat_scale22').bind(page);
  for(const [zone,wall,instant]of [['Asia/Shanghai','2026-11-30 12:14:24',at],['Europe/London','2026-11-30 04:16:24',at+120]]){
    h.setZone(zone);h.c.recordDeviceClock('watch',instant-1,zone);
    live('mac',121,81,71,'watch',wall,{rawTime:wall,live:true});await flush();
    assert.equal(h.requests.at(-1).data.time,instant);assert.equal(h.requests.at(-1).data.measurementTs,instant);
    assert.equal(h.requests.at(-1).data.measurementTimezone,zone);assert.equal(h.prompts.length,1);
    h.requests.at(-1).resolve({code:400});await flush();
    assert.equal(h.c.captureMeasurementStart(instant).measurementTimezone,zone);
    assert.equal(h.c.measurementUploadFields(h.c.manualMeasurementTimestamp('',instant)).measurementTimezone,zone);
    assert.equal(h.c.captureWaveformUploadTime().measurementTimezone,zone);
  }
});
test('success survives restart and scalar representation changes without reposting',async()=>{
  const h=setup();h.travel();const promise=h.upload(h.record());await flush();h.prompts[0].resolve('America/Los_Angeles');await flush();h.requests[0].resolve({code:200});await promise;
  const restarted=setup(h.saved);restarted.setZone('Asia/Shanghai');
  const res=await restarted.upload(restarted.record('2026/11/27 17:05:02',{slaveData:{highPressure:'120.00',lowPressure:'80',heartrate:'70'}}));
  assert.equal(res.duplicateSkipped,true);assert.equal(restarted.prompts.length,0);assert.equal(restarted.requests.length,0);
});
test('absolute and wall-clock forms of the same selected instant share the upload lock',async()=>{
  const h=setup();h.travel();const a=h.upload(h.record()),b=h.upload(h.record('2026-11-27T17:05:02-08:00'));
  await flush();h.prompts.forEach(p=>p.resolve('America/Los_Angeles'));await flush();assert.equal(h.requests.length,1);
  h.requests[0].resolve({code:200});await Promise.all([a,b]);assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});
for(const companionRawTime of ['2026-11-27 17:05:02','2026-11-27 17:05:12'])
test('BP backfill consumes its paired HR once, including after restart: '+companionRawTime,async()=>{
  const h=setup();h.travel();const bp=h.record(undefined,{companionRawTime}),hr=h.record(companionRawTime,{slaveData:{heartrate:70}});
  const bloodPressure=h.upload(bp),heartRate=h.upload(hr);await flush();assert.equal(h.prompts.length,1);
  h.prompts[0].resolve('America/Los_Angeles');await flush();assert.equal(h.requests.length,1);assert.equal(h.requests[0].data.slaveData.highPressure,120);
  h.requests[0].resolve({code:200});await bloodPressure;assert.equal((await heartRate).duplicateSkipped,true);
  const restarted=setup(h.saved);assert.equal((await restarted.upload(hr)).duplicateSkipped,true);assert.equal(restarted.requests.length,0);assert.equal(restarted.prompts.length,0);
  const independent=h.upload(h.record(companionRawTime,{slaveData:{heartrate:71}}));await flush();h.prompts.at(-1).resolve('America/Los_Angeles');await flush();assert.equal(h.requests.length,2);
  h.requests[1].resolve({code:200});await independent;
});
test('failed BP does not consume paired HR or prevent later BP retry',async()=>{
  const h=setup();h.travel();const row=h.record(),bp=h.upload(row),hr=h.upload(h.record(undefined,{slaveData:{heartrate:70}}));
  await flush();h.prompts[0].resolve('America/Los_Angeles');await flush();assert.equal(h.requests.length,1);
  h.requests[0].resolve({code:500});await bp;await flush();assert.equal(h.requests.length,2);assert.deepEqual(plain(h.requests[1].data.slaveData),{heartrate:70});
  h.requests[1].resolve({code:200});await hr;assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
  const retry=h.upload(row);await flush();assert.equal(h.requests.length,3);h.requests[2].resolve({code:200});await retry;assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});
test('HR with an absolute time waits for the paired BP wall-clock upload',async()=>{
  const h=setup();h.travel();const bp=h.upload(h.record()),hr=h.upload(h.record(1795827902,{slaveData:{heartrate:70}}));
  await flush();h.prompts.forEach(p=>p.resolve('America/Los_Angeles'));await flush();assert.equal(h.requests.length,1);
  h.requests[0].resolve({code:200});await bp;assert.equal((await hr).duplicateSkipped,true);
});
test('network and business failures retain exact fields for retry without another popup',async()=>{
  const h=setup();h.travel();const row=h.record(),first=h.upload(row);await flush();h.prompts[0].resolve('America/Los_Angeles');await flush();h.requests[0].reject(Error('timeout'));assert.equal((await first).code,-3);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);h.setZone('Europe/London');
  const retry=h.upload(row);await flush();assert.deepEqual(plain(h.requests[1].data),plain(h.requests[0].data));assert.equal(h.prompts.length,1);
  h.requests[1].resolve({code:500});await retry;assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
  const success=h.upload(row);await flush();h.requests[2].resolve({code:200});await success;assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});
test('cancelling or changing context during a prompt never uploads or records success',async()=>{
  for(const action of ['cancel','account','zone']){
    const h=setup();h.travel();const promise=h.upload(h.record());await flush();
    if(action==='account')h.saved.set('userid','other');if(action==='zone')h.setZone('Europe/London');
    h.prompts[0].resolve(action==='cancel'?null:'America/Los_Angeles');assert.equal((await promise).code,-2);assert.equal(h.requests.length,0);
    assert.equal([...h.saved.keys()].filter(k=>k.startsWith('confirmedMeasurementTimezone:')).length,0);
  }
});
for(const raw of ['2026-03-08 02:30:00','2026-11-01 01:30:00','bad clock'])
test('selection does not invent a DST or invalid instant: '+raw,async()=>{
  const h=setup();h.travel();const promise=h.upload(h.record(raw));await flush();h.prompts[0].resolve('America/Los_Angeles');assert.equal((await promise).code,-2);assert.equal(h.requests.length,0);
});
test('absolute time is never shifted by the chosen timezone',async()=>{
  const h=setup();h.travel();const promise=h.upload(h.record('2026-11-01T01:30:00-08:00'));await flush();h.prompts[0].resolve('Asia/Shanghai');await flush();
  assert.equal(h.requests[0].data.time,Date.parse('2026-11-01T01:30:00-08:00')/1000);h.requests[0].resolve({code:200});await promise;
});
test('old Android can resolve the saved region natively; unknown zones do not become GMT',async()=>{
  for(const available of [true,false]){
    const h=setup();h.travel();h.c.Intl=undefined;h.c.plus.android.importClass=()=>({getDefault:()=>({getID:()=> 'Asia/Shanghai',getOffset:()=>480*60000}),getTimeZone:zone=>({getID:()=>available?zone:'GMT',getOffset:()=>-480*60000})});
    const promise=h.upload(h.record());await flush();h.prompts[0].resolve('America/Los_Angeles');await flush();
    if(available){assert.equal(h.requests[0].data.time,1795827902);h.requests[0].resolve({code:200});}else assert.equal(h.requests.length,0);await promise;
  }
});
test('same device and exact server timestamp are rechecked after timezone selection',async()=>{
  const h=setup();h.travel();const row=h.record();const serverRows=()=>[{deviceSn:'watch',object:{details:[{timestamp:1795827902,...row.slaveData}]}}];
  const promise=h.upload(row,{serverRows});assert.equal((await promise).duplicateSkipped,true);assert.equal(h.prompts.length,0);assert.equal(h.requests.length,0);
  assert.equal(h.c.historyMeasurementExists({...row,deviceSn:'other'},{time:1795827902},serverRows()),false);assert.equal(h.c.historyMeasurementExists(row,{time:1795827903},serverRows()),false);
});
test('known server absolute readings skip both prompt and upload',async()=>{
  const h=setup();h.travel();const row=h.record(1795827902);
  const result=await h.upload(row,{serverRows:()=>[{deviceSn:'watch',object:{details:[{timestamp:1795827902000,...row.slaveData}]}}]});
  assert.equal(result.duplicateSkipped,true);assert.equal(h.prompts.length,0);assert.equal(h.requests.length,0);
});
test('dialog returns only a timezone; showing it never posts independently',async()=>{
  const h=setup();h.travel();const {page,def}=component(h),row=h.record();const decision=page.request(row,h.c.historicalTimezoneChoices(row));
  assert.equal(page.opened,true);assert.equal(page.selected,'Asia/Shanghai');assert.equal(page.checkedIds.length,0);
  page.select('America/Los_Angeles');page.toggleRecord(row);page.submit();assert.equal(await decision,'America/Los_Angeles');assert.equal(page.opened,false);assert.equal(h.requests.length,0);
  def.watch.active.call(page,true);assert.equal(page.opened,false);
  page.active=false;const background=page.request(row,h.c.historicalTimezoneChoices(row));assert.equal(page.opened,false);
  page.active=true;def.watch.active.call(page,true);assert.equal(page.opened,true);page.cancelToCurrent();assert.equal(await background,'Asia/Shanghai');
  def.watch.active.call(page,true);assert.equal(page.opened,false);
});
test('Cancel uploads the shown record and later records use the current zone without a new prompt',async()=>{
  const h=setup();h.travel();const {page,def}=component(h),options={chooseTimezone:(record,choices)=>page.request(record,choices)};
  const first=h.upload(h.record(),options);await flush();assert.equal(page.opened,true);page.cancelToCurrent();await flush();
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].data.measurementTimezone,'Asia/Shanghai');
  h.requests[0].resolve({code:200});await first;
  const second=h.upload(h.record('2026-11-27 17:05:03'),options);await flush();assert.equal(page.opened,false);
  assert.equal(h.requests.length,2);assert.equal(h.requests[1].data.time,1795770303);
  h.requests[1].resolve({code:200});await second;
  assert.equal(page.opened,false);assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
  page.active=false;def.watch.active.call(page,false);page.active=true;def.watch.active.call(page,true);assert.equal(page.opened,false);
  assert.equal((await h.upload(h.record(),options)).duplicateSkipped,true);assert.equal(h.requests.length,2);
});
test('actual history entry waits for selection and never reposts a successful reading',async()=>{
  const h=setup();h.travel();const page=mainPage(h),upload=()=>page.Watch_Historical_data('mac',120,80,70,'watch',1795770302,'2026-11-27 17:05:02');
  const a=upload(),b=upload();await flush();assert.equal(h.requests.length,0);assert.equal(h.prompts.length,1);h.prompts[0].resolve('America/Los_Angeles');await flush();assert.equal(h.requests.length,1);
  h.requests[0].resolve({code:200});await Promise.all([a,b]);assert.equal((await upload()).duplicateSkipped,true);assert.equal(h.requests.length,1);
});
test('empty and all-server-existing BPW6 batches do not invoke the dialog',async()=>{
  for(const allPresent of [false,true]){
    const h=setup();h.travel();const page=mainPage(h);Object.assign(page,{bpw6BpBuffer:allPresent?[{timestamp:1795827902,dateTimeKey:'2026-11-27 17:05:02',highPressure:120,lowPressure:80,heartRate:70}]:[],
      boolserverData:{data:[{deviceSn:'watch',object:{details:[{timestamp:1795827902,highPressure:120,lowPressure:80,heartrate:70}]}}]},
      ensureBpw6ServerHistoryLoaded:async()=>true,getExistingBloodPressureTimeSet:()=>new Set(),isBpw6LiveBpUploadWindow:()=>false,
      normalizeDateTimeKey:x=>x,datatime:()=>1795827902,isBpw6BpSlotUploaded:()=>false,isBpw6SlotInServerSet:()=>true,markBpw6BpSlotUploaded(){},markBpw6HrSlotUploaded(){}});
    await mainMethod(h,'uploadBPW6BpHistoryWithDeduplication').call(page,'mac','watch');assert.equal(h.prompts.length,0);assert.equal(h.requests.length,0);
  }
});
test('BPW6 does not mark deferred or failed backfills as uploaded',async()=>{
  for(const code of [-2,500,200]){
    const h=setup();let bpMarks=0,hrMarks=0;const page={bpw6BpBuffer:[{dateTimeKey:'2026-11-27 17:05:02',highPressure:120,lowPressure:80,heartRate:70}],
      ensureBpw6ServerHistoryLoaded:async()=>true,getExistingBloodPressureTimeSet:()=>new Set(),isBpw6LiveBpUploadWindow:()=>false,
      normalizeDateTimeKey:x=>x,datatime:()=>1795827902,isBpw6BpSlotUploaded:()=>false,isBpw6SlotInServerSet:()=>false,
      noteOfflineHistoryBpNeedUpload(){},normalizeUnixTimestamp:()=>null,Watch_Historical_data:async()=>({code}),getBpw6SlotMatchKeys:()=>[],
      hydrateBpw6UploadedHrSlots(){},persistBpw6UploadedHrSlots(){},markBpw6BpSlotUploaded:()=>bpMarks++,markBpw6HrSlotUploaded:()=>hrMarks++};
    await mainMethod(h,'uploadBPW6BpHistoryWithDeduplication').call(page,'mac','watch');assert.deepEqual([bpMarks,hrMarks],code===200?[1,1]:[0,0]);
  }
});

for(const outcome of ['closed',500,200]) test('BPW6 unknown old packet waits for confirmation before marking its live slots: '+outcome,async()=>{
  const h=setup();h.travel();const page=mainPage(h),at=1795827902;let marks=0,backfill;
  Object.assign(page,{bpw6BpBuffer:[],bpw6BpSyncing:false,normalizeUnixTimestamp:x=>x,formatTimestampKey:()=> '2026-11-27 17:05:02',
    isBpw6LiveBpUploadWindow:()=>false,runHomeVitalRefreshIfAllowed(){},
    ensureBpw6ServerHistoryLoaded:async()=>true,getExistingBloodPressureTimeSet:()=>new Set(),normalizeDateTimeKey:x=>x,
    isBpw6BpSlotUploaded:()=>false,isBpw6SlotInServerSet:()=>false,noteOfflineHistoryBpNeedUpload(){},getBpw6SlotMatchKeys:()=>[],
    markBpw6BpSlotUploaded:()=>marks++,markBpw6HrSlotUploaded:()=>marks++,
    jakoblife_fat_scale22:()=>assert.fail('unknown history must not use the direct live uploader')});
  page.uploadBPW6BpHistoryWithDeduplication=(...args)=>(backfill=mainMethod(h,'uploadBPW6BpHistoryWithDeduplication').apply(page,args));
  h.c.uni.getNetworkType=({success})=>success({networkType:'wifi'});
  const source=read('pages/tabBar/main/Main.vue'),start=source.indexOf("case 'BPdata': {"),end=source.indexOf("case 'BP_history_empty': {",start);
  const packet=vm.runInContext('(function(data,that,deviceId,deviceSn){switch(data.type){'+source.slice(start,end)+'}})',h.c);
  packet({type:'BPdata',timestamp:at,systolic:120,diastolic:80,pulse:70},page,'mac','watch');await flush();
  assert.equal(h.prompts.length,1);assert.equal(h.requests.length,0);assert.equal(marks,0);
  h.prompts[0].resolve(outcome==='closed'?null:'America/Los_Angeles');await flush();
  if(outcome!=='closed'){
    assert.equal(h.requests.length,1);assert.equal(marks,0);assert.equal(h.requests[0].data.time,at);
    assert.equal(h.requests[0].data.measurementTs,at);assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');
    h.requests[0].resolve({code:outcome});
  }
  await backfill;assert.equal(marks,outcome===200?2:0);
});
test('storage failures prevent sending; receipts are isolated by account and environment',async()=>{
  const h=setup();const row=h.record(1795827902);h.c.recordDeviceClock('watch',1700000000,'America/Los_Angeles');
  h.failWrites(true);assert.equal((await h.upload(row)).code,-3);assert.equal(h.requests.length,0);
  h.failWrites(false);const first=h.upload(row);await flush();h.requests[0].resolve({code:200});await first;
  const other=h.upload(row,{baseUrl:'other'});await flush();assert.equal(h.requests.length,2);h.requests[1].resolve({code:200});await other;
  h.saved.set('userid','other');const user=h.upload(row);await flush();assert.equal(h.requests.length,3);h.requests[2].resolve({code:200});await user;
});

test('absolute history without a timezone change uploads once without moving the instant',async()=>{
  const h=setup(),row=h.record(1795827902),first=h.upload(row),duplicate=h.upload(row);await flush();
  assert.equal(h.requests.length,1);assert.equal(h.prompts.length,0);
  assert.equal(h.requests[0].data.time,1795827902);assert.equal(h.requests[0].data.measurementTs,1795827902);
  assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');
  h.requests[0].resolve({code:200});await Promise.all([first,duplicate]);
  assert.equal((await h.upload(row)).duplicateSkipped,true);assert.equal(h.requests.length,1);
});

test('one-row dialog defaults to no checks and current zone; confirming without checks uploads in the current zone',async()=>{
  const h=setup();h.travel();const {page}=component(h);const first=h.upload(h.record(1795827902),{chooseTimezone:(r,c)=>page.request(r,c)});
  await flush();assert.equal(page.opened,true);assert.equal(page.choices.length,2);assert.equal(page.selected,'Asia/Shanghai');assert.equal(page.checkedIds.length,0);
  page.submit();await flush();assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].data.time,1795827902);assert.equal(h.requests[0].data.measurementTimezone,'Asia/Shanghai');
  h.requests[0].resolve({code:200});assert.equal((await first).code,200);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('legacy pending payload with an empty timezone is confirmed again before any POST',async()=>{
  const h=setup();h.travel();const row=h.record(1795827902);
  h.c.retainPendingMeasurement({...row,baseUrl:'api',uploadKind:'watch-history',confirmedMeasurement:{time:1795827902,measurementTs:1795827902,measurementTimezone:''}});
  const promise=h.upload(row);await flush();assert.equal(h.prompts.length,1);assert.equal(h.requests.length,0);
  h.prompts[0].resolve('America/Los_Angeles');await flush();
  assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');h.requests[0].resolve({code:200});await promise;
});

test('unavailable system timezone retains unknown history without sending an empty region',async()=>{
  const h=setup();h.setZone('');h.c.Intl=undefined;
  const result=await h.upload(h.record(1795827902));
  assert.equal(result.measurementTimezonePending,true);assert.equal(h.requests.length,0);assert.equal(h.prompts.length,0);
});

test('a successful legacy receipt with no zone still suppresses re-upload',async()=>{
  const h=setup(),row=h.record(1795827902);
  h.saved.set('confirmedMeasurementTimezone:'+JSON.stringify(['user','api']),{[h.c.historicalMeasurementIdentity(row)]:{time:1795827902,measurementTs:1795827902,measurementTimezone:''}});
  assert.equal((await h.upload(row)).duplicateSkipped,true);assert.equal(h.requests.length,0);assert.equal(h.prompts.length,0);
});

test('live BPW1/BPW6 without calibration history uses current phone zone without opening history confirmation',async()=>{
  const h=setup();h.travel();const page=mainPage(h),at=Date.parse('2026-11-30T12:14:24+08:00')/1000;
  page.resolveUploadTime=mainMethod(h,'resolveUploadTime').bind(page);page.isBpw1HistorySyncing=()=>false;
  for(const zone of ['Asia/Shanghai','Europe/London']) {
    h.setZone(zone);const upload=mainMethod(h,'jakoblife_fat_scale22').call(page,'mac',120,80,70,'watch',at,{live:true});
    await flush();assert.equal(h.prompts.length,0);assert.equal(h.requests.at(-1).data.measurementTimezone,zone);
    assert.equal(h.requests.at(-1).data.time,at);assert.equal(h.requests.at(-1).data.measurementTs,at);
    h.requests.at(-1).resolve({code:400});await upload;
  }
});

test('old numeric records through the shared watch entry wait for a zone instead of uploading empty metadata',async()=>{
  const h=setup();h.travel();const page=mainPage(h);
  page.resolveUploadTime=mainMethod(h,'resolveUploadTime').bind(page);page.isBpw1HistorySyncing=()=>false;
  const upload=()=>mainMethod(h,'jakoblife_fat_scale22').call(page,'mac',120,80,70,'watch',1795827902);
  const a=upload(),b=upload();await flush();assert.equal(h.requests.length,0);assert.equal(h.prompts.length,1);
  h.prompts[0].resolve('America/Los_Angeles');await flush();assert.equal(h.requests.length,1);
  h.requests[0].resolve({code:200});await Promise.all([a,b]);assert.equal((await upload()).duplicateSkipped,true);
  assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');assert.equal(h.requests.length,1);
});
test('batch choice text is present in all app languages',()=>{
  const languages=vm.runInNewContext(read('pages/api/language.js').replace('export default','module.exports ='),{module:{exports:{}}});
  for(const messages of Object.values(languages))for(const key of ['确认历史测量时区','测量时区确认说明','测量时区当前','测量时区上次','测量时区确认上报'])assert.ok(messages[key]);
  assert.ok(languages['zh-CN']['测量时区确认说明'].includes('当前手机时区'));assert.ok(!languages['zh-CN']['测量时区确认说明'].includes('后续补报沿用'));
  for(const messages of Object.values(languages))for(const key of ['历史时区待分配数量','历史时区分配摘要','历史时区全选','历史时区清空勾选','历史时区起始记录','历史时区结束记录','历史时区勾选这段','历史时区显示更多'])assert.ok(messages[key]);
});

function tenRecords(h) { return Array.from({length:10},(_,i)=>h.record('2026-11-27 '+String(8+i).padStart(2,'0')+':05:02')); }
for(const action of ['submit','cancelToCurrent']) test('unconfirmed records received after a new change use its two zones, then retain choices across retries: '+action,async()=>{
  const old=setup();old.travel();const rows=tenRecords(old),dialog=component(old).page;
  const initial=old.upload(rows[0],{historyRecords:rows,chooseTimezone:(r,c,b)=>dialog.request(b,c)});await flush();
  dialog.cancelAll();await initial;
  assert.equal(old.requests.length,0);assert.equal(old.c.pendingHistoricalMeasurements('api').length,10);
  const h=setup(old.saved);h.c.refreshTimezoneWatch();const page=component(h).page;
  const job=h.upload(rows[0],{historyRecords:rows,chooseTimezone:(r,c,b)=>page.request(b,c)});await flush();
  assert.equal(page.records.length,10);assert.equal(h.requests.length,0);
  assert.deepEqual(plain(page.choices),[{kind:'current',zone:'America/Los_Angeles'},{kind:'previous',zone:'Asia/Shanghai'}]);
  page.select('Asia/Shanghai');page.checkAll(true);page[action]();await flush();
  h.requests[0].reject(Error('offline'));await job;
  const expectedZone=action==='submit'?'Asia/Shanghai':'America/Los_Angeles';
  const restarted=setup(h.saved);restarted.setZone('Asia/Shanghai');restarted.c.refreshTimezoneWatch();
  for(const row of rows){
    const send=restarted.upload(row);await flush();assert.equal(restarted.prompts.length,0);
    const data=restarted.requests.at(-1).data,at=Date.parse(row.rawTime.replace(' ','T')+(expectedZone==='Asia/Shanghai'?'+08:00':'-08:00'))/1000;
    assert.equal(data.measurementTimezone,expectedZone);assert.equal(data.time,at);assert.equal(data.measurementTs,at);
    restarted.requests.at(-1).resolve({code:200});await send;
  }
  for(const row of rows)assert.equal((await restarted.upload(row)).duplicateSkipped,true);
  assert.equal(restarted.requests.length,10);assert.equal(restarted.c.pendingHistoricalMeasurements('api').length,0);
});

test('only the received batch is listed; old queued rows and other devices or servers are not pulled into it',async()=>{
  const h=setup();h.travel();const rows=tenRecords(h),initial=h.upload(rows[0],{historyRecords:rows});await flush();
  h.prompts[0].resolve(null);await initial;
  const fresh=h.record('2026-11-28 09:00:00'),batch=[rows[0],fresh,
    {...h.record('2026-11-28 07:00:00'),deviceSn:'another-watch',baseUrl:'api'},
    {...h.record('2026-11-28 08:00:00'),baseUrl:'other-api'}];
  const job=h.upload(rows[0],{historyRecords:batch});await flush();
  assert.equal(h.prompts[1].records.length,2);
  h.prompts[1].resolve('America/Los_Angeles');await flush();h.requests[0].resolve({code:200});await job;
  const untouched=h.saved.get('pendingMeasurementTimezone:user').filter(row=>rows.slice(1).some(old=>old.rawTime===row.rawTime));
  assert.equal(untouched.length,9);assert.ok(untouched.every(row=>!row.confirmedMeasurement));
  h.saved.set('userid','other-user');const own=h.upload(fresh);await flush();assert.equal(h.prompts.length,3);
  h.prompts[2].resolve('Asia/Shanghai');await flush();h.requests[1].resolve({code:200});await own;
});

test('an unresolved record received after a new change still skips existing server measurements',async()=>{
  const old=setup();old.travel();const row=old.record(),first=old.upload(row);await flush();old.prompts[0].resolve(null);await first;
  const h=setup(old.saved);h.c.refreshTimezoneWatch();
  const result=await h.upload(row,{serverRows:()=>[{deviceSn:'watch',object:{details:[{time:1795827902,...row.slaveData}]}}]});
  assert.equal(result.duplicateSkipped,true);assert.equal(h.prompts.length,0);assert.equal(h.requests.length,0);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
});

test('another trip between the same regions is a new review rather than a permanently accepted timezone pair',async()=>{
  const h=setup();h.travel();const first=h.upload(h.record());await flush();
  h.prompts[0].resolve('Asia/Shanghai');await flush();h.requests[0].resolve({code:200});await first;
  for(const zone of ['America/Los_Angeles','Asia/Shanghai']){
    h.setZone(zone);h.c.refreshTimezoneWatch();
    const row=h.record(zone==='America/Los_Angeles'?'2026-11-28 08:00:00':'2026-11-29 08:00:00'),job=h.upload(row);await flush();
    const count=h.prompts.length;assert.ok(count>1);assert.equal(h.requests.length,count-1);
    h.prompts.at(-1).resolve(zone);await flush();h.requests.at(-1).resolve({code:200});await job;
  }
  assert.equal(h.prompts.length,3);assert.equal(h.requests.length,3);
});

for (const selectedZone of ['America/Los_Angeles','Asia/Shanghai']) test('ten unuploaded rows split 5 + 5 by range; each timestamp and retry zone stay independent: '+selectedZone,async()=>{
  const h=setup();h.travel();const {page}=component(h),rows=tenRecords(h),options={historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)};
  const first=h.upload(rows[0],options);await flush();
  assert.equal(page.records.length,10);assert.equal(h.requests.length,0);assert.equal(page.checkedIds.length,0);
  page.startRange();page.toggleRecord(page.records[0]);page.toggleRecord(page.records[4]);page.select(selectedZone);
  assert.equal(page.checkedIds.length,5);assert.equal(page.canSubmit,true);
  page.submit();await flush();assert.equal(h.requests.length,1);
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,10);
  h.requests[0].resolve({code:200});await first;
  for(const row of rows.slice(1)) { const job=h.upload(row,options);await flush();assert.equal(page.opened,false);h.requests.at(-1).resolve({code:200});await job; }
  assert.equal(h.requests.length,10);
  for(let i=0;i<10;i++){
    const zone=i<5?selectedZone:'Asia/Shanghai';
    const expected=Date.parse(rows[i].rawTime.replace(' ','T')+(zone==='Asia/Shanghai'?'+08:00':'-08:00'))/1000;
    assert.equal(h.requests[i].data.time,expected);assert.equal(h.requests[i].data.measurementTs,expected);assert.equal(h.requests[i].data.measurementTimezone,zone);
  }
  assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
  const restarted=setup(h.saved);restarted.setZone('Europe/London');
  for(const row of rows)assert.equal((await restarted.upload(row)).duplicateSkipped,true);
  assert.equal(restarted.requests.length,0);assert.equal(restarted.prompts.length,0);
});

test('batch choice persists all remaining rows across restart and never affects a later new reading',async()=>{
  const h=setup();h.travel();const {page}=component(h),rows=tenRecords(h);
  const first=h.upload(rows[0],{historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)});await flush();
  page.startRange();page.toggleRecord(page.records[0]);page.toggleRecord(page.records[4]);page.select('America/Los_Angeles');page.submit();await flush();
  h.requests[0].reject(Error('offline'));await first;
  const restarted=setup(h.saved);restarted.setZone('Europe/London');
  for(const [i,row]of rows.entries()){
    const send=restarted.upload(row);await flush();assert.equal(restarted.prompts.length,0);
    assert.equal(restarted.requests.at(-1).data.measurementTimezone,i<5?'America/Los_Angeles':'Asia/Shanghai');
    restarted.requests.at(-1).resolve({code:200});await send;
  }
  const next=restarted.upload(h.record('2026-11-28 12:00:00'));await flush();assert.equal(restarted.prompts.length,1);
  restarted.prompts[0].resolve(null);await next;
});

test('batch list excludes saved successes, server matches in either zone, duplicate rows, and captured live readings',async()=>{
  const h=setup();h.travel();const rows=tenRecords(h),firstFields={time:1795827902,measurementTs:1795827902,measurementTimezone:'America/Los_Angeles'};
  const prior=h.upload(rows[0],{liveMeasurement:firstFields});await flush();h.requests[0].resolve({code:200});await prior;
  const serverTime=Date.parse(rows[1].rawTime.replace(' ','T')+'-08:00')/1000;
  const serverRows=()=>[{deviceSn:'watch',object:{details:[{time:serverTime,...rows[1].slaveData}]}}];
  const {page}=component(h),job=h.upload(rows[2],{historyRecords:[...rows,rows[2],h.record('2026-11-28 12:00:00',{liveMeasurement:firstFields})],serverRows,chooseTimezone:(r,c,batch)=>page.request(batch,c)});
  await flush();assert.equal(page.records.length,8);assert.ok(!page.records.some(row=>row.rawTime===rows[0].rawTime||row.rawTime===rows[1].rawTime));
  page.select('Asia/Shanghai');page.checkAll(true);page.submit();await flush();h.requests.at(-1).resolve({code:200});await job;
  assert.equal((await h.upload(rows[1],{serverRows})).duplicateSkipped,true);assert.equal(h.requests.length,2);
});

for(const action of ['closed','account','zone','environment'])test('batch '+action+' before confirmation retains rows and sends nothing',async()=>{
  const h=setup();h.travel();const {page}=component(h),rows=tenRecords(h);
  const job=h.upload(rows[0],{historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)});await flush();
  page.select('America/Los_Angeles');page.checkAll(true);
  if(action==='closed')page.cancelAll();
  if(action==='account'){h.saved.set('userid','other');page.submit();}
  if(action==='zone'){h.setZone('Europe/London');page.zoneChanged();}
  if(action==='environment'){page.baseUrl='other';page.submit();}
  assert.equal((await job).measurementTimezonePending,true);assert.equal(h.requests.length,0);
  const pending=h.saved.get('pendingMeasurementTimezone:user');assert.equal(pending.length,10);assert.ok(pending.every(row=>!row.confirmedMeasurement));
});

test('per-row selection rejects DST ambiguity and supports all/none/individual/range without moving absolute instants',async()=>{
  const h=setup();h.travel();const {page}=component(h),rows=[h.record('2026-03-08 02:30:00'),h.record('2026-11-01T01:30:00-08:00')];
  const job=h.upload(rows[0],{historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)});await flush();
  page.select('America/Los_Angeles');page.checkAll(true);assert.equal(page.canSubmit,false);page.submit();assert.equal(h.requests.length,0);
  page.checkAll(false);assert.equal(page.canSubmit,true);page.toggleRecord(page.records[1]);assert.equal(page.checkedIds.length,1);
  page.submit();await flush();assert.equal(h.requests[0].data.measurementTimezone,'Asia/Shanghai');h.requests[0].resolve({code:200});await job;
  const second=h.upload(rows[1]);await flush();assert.equal(h.requests[1].data.time,Date.parse(rows[1].rawTime)/1000);assert.equal(h.requests[1].data.measurementTimezone,'America/Los_Angeles');h.requests[1].resolve({code:200});await second;
});

test('BPW6 serial history uploader shows all 10 pending readings before posting and preserves per-row success marks',async()=>{
  const h=setup();h.travel();const dialog=component(h).page,page=mainPage(h),rows=tenRecords(h);let marks=0;
  page.$refs.measurementTimezoneConfirm=dialog;
  Object.assign(page,{bpw6BpBuffer:rows.map(row=>({rawTime:row.rawTime,dateTimeKey:row.rawTime,highPressure:120,lowPressure:80,heartRate:70})),
    ensureBpw6ServerHistoryLoaded:async()=>true,isBpw6LiveBpUploadWindow:()=>false,normalizeDateTimeKey:x=>x,
    datatime:x=>h.c.parsePhoneMeasurementTime(x),normalizeUnixTimestamp:()=>null,noteOfflineHistoryBpNeedUpload(){},
    formatTimestampKey:x=>h.c.formatMeasurementTime(x),markBpw6BpSlotUploaded:()=>marks++,markBpw6HrSlotUploaded(){}});
  const job=mainMethod(h,'uploadBPW6BpHistoryWithDeduplication').call(page,'mac','watch');await flush();
  assert.equal(dialog.records.length,10);assert.equal(h.requests.length,0);
  dialog.select('America/Los_Angeles');dialog.startRange();dialog.toggleRecord(dialog.records[0]);dialog.toggleRecord(dialog.records[4]);dialog.submit();
  for(let i=0;i<10;i++){
    for(let pass=0;pass<100&&h.requests.length<=i;pass++)await new Promise(r=>setTimeout(r,2));
    assert.equal(h.requests.length,i+1);assert.equal(h.requests[i].data.measurementTimezone,i<5?'America/Los_Angeles':'Asia/Shanghai');
    h.requests[i].resolve({code:200});
  }
  await job;assert.equal(marks,10);assert.equal(dialog.opened,false);
});


test('BPW1 serial HR history lists only missing records and applies the chosen range before upload',async()=>{
  const h=setup();h.travel();const dialog=component(h).page,page=mainPage(h),rows=tenRecords(h);let marks=0;
  page.$refs.measurementTimezoneConfirm=dialog;
  Object.assign(page,{queryBloodPressureData:async()=>true,getExistingHeartRateMap:()=>new Map(),normalizeDateTimeKey:x=>x,
    datatime:x=>h.c.parsePhoneMeasurementTime(x),isBpw1HrCoveredByBpPair:()=>false,isBpw1HrConsumedByBp:()=>false,
    isBpw1HrAlreadyKnown:key=>key===rows[0].rawTime,rememberBpw1HrUploadKey:()=>marks++});
  const records=rows.map(row=>({date:row.rawTime.slice(0,10),time:row.rawTime.slice(11),heartRate:70}));
  const job=mainMethod(h,'uploadBpw1HeartRateMissingInDb').call(page,'mac','watch',records);await flush();
  assert.equal(dialog.records.length,9);assert.ok(dialog.records.every(row=>row.rawTime!==rows[0].rawTime));assert.equal(h.requests.length,0);
  dialog.select('America/Los_Angeles');dialog.startRange();dialog.toggleRecord(dialog.records[0]);dialog.toggleRecord(dialog.records[3]);dialog.submit();
  for(let i=0;i<9;i++){
    for(let pass=0;pass<100&&h.requests.length<=i;pass++)await new Promise(r=>setTimeout(r,2));
    assert.equal(h.requests.length,i+1);assert.equal(h.requests[i].data.measurementTimezone,i<4?'America/Los_Angeles':'Asia/Shanghai');
    h.requests[i].resolve({code:200});
  }
  await job;assert.equal(marks,9);assert.equal(dialog.opened,false);
});

test('an already-uploaded reading discovered while the dialog is open is not sent again',async()=>{
  const h=setup();h.travel();const {page}=component(h),row=h.record();let server=[];
  const job=h.upload(row,{serverRows:()=>server,chooseTimezone:(r,c,rows)=>page.request(rows,c)});await flush();
  page.select('America/Los_Angeles');server=[{deviceSn:'watch',object:{details:[{time:1795827902,...row.slaveData}]}}];
  page.submit();assert.equal((await job).duplicateSkipped,true);assert.equal(h.requests.length,0);
});

for(const phase of ['listing','confirmation'])test('batch persistence failure at '+phase+' sends no record',async()=>{
  const h=setup();h.travel();const {page}=component(h),rows=tenRecords(h);
  if(phase==='listing')h.failWrites(true);
  const job=h.upload(rows[0],{historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)});await flush();
  if(phase==='confirmation'){page.select('America/Los_Angeles');page.checkAll(true);h.failWrites(true);page.submit();}
  assert.equal((await job).measurementUploadFailed,true);assert.equal(h.requests.length,0);
});


test('an explicitly revalidated HR with an old empty-zone receipt can still select its zone and repair the server',async()=>{
  const h=setup();h.travel();const row=h.record(1795827902,{slaveData:{heartrate:70}});
  h.saved.set('confirmedMeasurementTimezone:'+JSON.stringify(['user','api']),{[h.c.historicalMeasurementIdentity(row)]:{time:1795827902,measurementTs:1795827902,measurementTimezone:''}});
  const job=h.upload(row,{revalidateReceipt:true});await flush();assert.equal(h.prompts.length,1);
  h.prompts[0].resolve('America/Los_Angeles');await flush();assert.equal(h.requests.length,1);assert.equal(h.requests[0].data.measurementTimezone,'America/Los_Angeles');h.requests[0].resolve({code:200});await job;
});

for(const zone of ['Asia/Shanghai','America/Los_Angeles'])test('Cancel assigns every listed history row to the current phone zone, once: '+zone,async()=>{
 const h=setup();h.setZone(zone==='Asia/Shanghai'?'America/Los_Angeles':'Asia/Shanghai');h.c.rememberDeviceTimezone(h.c.getDeviceTimeZone());h.setZone(zone);
 const page=component(h).page,rows=tenRecords(h),options={historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)};
 const jobs=rows.map(row=>h.upload(row,options)),duplicate=h.upload(rows[0],options);await flush();
 assert.equal(page.records.length,10);assert.equal(h.requests.length,0);
 page.select(zone==='Asia/Shanghai'?'America/Los_Angeles':'Asia/Shanghai');page.startRange();page.toggleRecord(page.records[0]);page.toggleRecord(page.records[4]);
 page.cancelToCurrent();page.cancelToCurrent();await flush();assert.equal(h.requests.length,10);
 for(const request of h.requests){assert.equal(request.data.measurementTimezone,zone);assert.equal(request.data.time,request.data.measurementTs);request.resolve({code:200});}
 await Promise.all([...jobs,duplicate]);
 for(let i=0;i<rows.length;i++)assert.equal(h.requests[i].data.time,Date.parse(rows[i].rawTime.replace(' ','T')+(zone==='Asia/Shanghai'?'+08:00':'-08:00'))/1000);
 assert.equal(h.c.pendingHistoricalMeasurements('api').length,0);
 const restarted=setup(h.saved);restarted.setZone('Europe/London');
 for(const row of rows)assert.equal((await restarted.upload(row)).duplicateSkipped,true);
 assert.equal(restarted.requests.length,0);assert.equal(restarted.prompts.length,0);
});

test('Cancel only assigns the shown batch; failed sends retain their exact time and zone after travel',async()=>{
 const h=setup();h.travel();const page=component(h).page,rows=tenRecords(h),options={historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)};
 const first=h.upload(rows[0],options);await flush();page.cancelToCurrent();await flush();
 const before=plain(h.requests[0].data);h.requests[0].reject(Error('timeout'));await first;h.setZone('Europe/London');
 for(const row of rows){const job=h.upload(row);await flush();assert.equal(h.requests.at(-1).data.measurementTimezone,'Asia/Shanghai');
  if(row===rows[0])assert.deepEqual(plain(h.requests.at(-1).data),before);h.requests.at(-1).resolve({code:200});await job;}
 assert.equal(h.prompts.length,0);assert.equal((await h.upload(rows[0])).duplicateSkipped,true);
 const next=h.upload(h.record('2026-11-28 09:00:00'));await flush();assert.equal(h.prompts.length,1);h.prompts[0].resolve(null);await next;
 const liveFields=h.c.measurementUploadFields(1796020435);assert.equal(liveFields.measurementTimezone,'Europe/London');
});

for(const action of ['confirm','cancel'])test('a server success in the other candidate zone while the dialog is open is not reposted: '+action,async()=>{
 const h=setup();h.travel();const page=component(h).page,row=h.record('2026-11-29 22:33:55');let server=[];
 const job=h.upload(row,{serverRows:()=>server,chooseTimezone:(r,c,batch)=>page.request(batch,c)});await flush();
 server=[{deviceSn:row.deviceSn,object:{details:[{timestamp:1796020435,...row.slaveData}]}}];
 if(action==='cancel')page.cancelToCurrent();else{page.select('Asia/Shanghai');page.checkAll(true);page.submit();}
 const response=await job;assert.equal(response.duplicateSkipped,true);assert.equal(h.requests.length,0);
 assert.equal(response.measurement.time,1796020435);assert.equal(response.measurement.measurementTimezone,'America/Los_Angeles');
 assert.equal((await h.upload(row)).duplicateSkipped,true);assert.equal(h.requests.length,0);
});

for(const action of ['account','token','environment','zone','inactive'])test('Cancel does not post from a stale or hidden dialog: '+action,async()=>{
 const h=setup();h.travel();const page=component(h).page;
 const job=h.upload(h.record(),{chooseTimezone:(r,c,rows)=>page.request(rows,c)});await flush();
 if(action==='account')h.saved.set('userid','other');if(action==='token')h.saved.set('token','other');if(action==='environment')page.baseUrl='other';
 if(action==='zone')h.setZone('Europe/London');if(action==='inactive')page.active=false;
 page.cancelToCurrent();if(action==='inactive'){assert.equal(page.opened,true);page.cancelAll();}
 await job;assert.equal(h.requests.length,0);
});

test('Cancel preserves absolute instants and retains a device clock that is ambiguous in the current zone',async()=>{
 const h=setup();h.c.rememberDeviceTimezone('Asia/Shanghai');const page=component(h).page;
 const rows=[h.record('2026-11-01 01:30:00'),h.record('2026-11-01T01:30:00-08:00')];
 const first=h.upload(rows[0],{historyRecords:rows,chooseTimezone:(r,c,batch)=>page.request(batch,c)});await flush();page.cancelToCurrent();
 assert.equal((await first).measurementTimezonePending,true);assert.equal(h.requests.length,0);
 const second=h.upload(rows[1]);await flush();assert.equal(h.requests[0].data.time,Date.parse(rows[1].rawTime)/1000);h.requests[0].resolve({code:200});await second;
 assert.equal(h.c.pendingHistoricalMeasurements('api').length,1);
});

test('zone card labels include offsets and the new cancellation explanation is localized',()=>{
 const h=setup(),page=component(h).page;page.choices=[{zone:'Asia/Shanghai'},{zone:'Asia/Kathmandu'}];
 assert.equal(page.displayChoices[0].label,'Asia/Shanghai GMT+8');assert.equal(page.displayChoices[1].label,'Asia/Kathmandu GMT+5:45');
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
 for(const locale of ['zh-CN','en-US','ar','es'])for(const key of ['历史时区选一段','历史时区取消说明','取消'])assert.ok(messages[locale][key]);
});
