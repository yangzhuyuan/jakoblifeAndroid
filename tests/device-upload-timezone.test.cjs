const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const instant = Date.parse('2026-11-30T04:18:37Z'); // LA 29th, Shanghai 30th
const strip = s => s.replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
function setup(initialZone = 'America/Los_Angeles') {
  process.env.TZ = 'Asia/Shanghai'; // Simulate an Android WebView retaining its old zone.
  let zone = initialZone;
  const storage = new Map([['userid','user'],['token','token']]), requests = [];
  class Clock extends Date { constructor(...args) { super(...(args.length ? args : [instant])); } static now() { return instant; } }
  const offset = ms => {
    const parts = new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));
    const n = k => +parts.find(p=>p.type===k).value;
    return Date.UTC(n('year'),n('month')-1,n('day'),n('hour')%24,n('minute'),n('second')) - Math.floor(ms/1000)*1000;
  };
  const c = vm.createContext({Date:Clock,Intl,Map,Set,setTimeout:()=>1,clearTimeout(){},console:{log(){},warn(){},error(){}},
    isBPReaderDeviceSn:()=>false,
    plus:{os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>zone,getOffset:offset})})}},
    uni:{getStorageSync:k=>storage.get(k)||'',setStorageSync:(k,v)=>storage.set(k,v),removeStorageSync:k=>storage.delete(k),
      showToast(){},request:o=>requests.push(o.data)}});
  for(const f of ['timezone.js','measurementTime.js','measurementProvenance.js','measurementTimezoneConfirmation.js','bpw6MeasurementTime.js'])
    vm.runInContext(strip(read('pages/api/unitls/'+f)),c);
  vm.runInContext(strip(read('pages/api/protocol/u16pro-constants.js')),c);
  vm.runInContext(strip(read('pages/api/protocol/u16pro-protocol.js'))+'\nglobalThis.protocol=U16ProProtocol;',c);
  function method(name,file='pages/tabBar/main/Main.vue',indent=3) {
    const src=read(file), match=new RegExp('^\\t{'+indent+'}(?:async )?'+name+'\\(', 'm').exec(src);
    assert.ok(match, file+':'+name);
    const end=src.indexOf('\n'+'\t'.repeat(indent)+'}',match.index)+indent+2;
    return vm.runInContext('({'+src.slice(match.index,end)+'})',c)[name];
  }
  const page={sn:'sn',$t:s=>s,$url_APP_IP:'/api',$url_jakoblife_fat_scale:'/upload',$url_fat_scale:'/weight',
    $post:async(url,data)=>{requests.push(data);return {code:400};},isPlaceholderBpw1Id:()=>false,
    isBpw1HistorySyncing:()=>false,isValidBpw1HeartRate:n=>n>0,encryptIMEI:()=>'',getTimeAllJSON:()=>c.getLocalTimeAllJSON(),
    isKgWeightUnit:()=>true,circumferenceToCm:v=>v,setbanhua(){},get_device_info(){}};
  for(const n of ['resolveUploadTime','buildReportData','jakoblife_fat_scale3'])page[n]=method(n);
  return {c,storage,requests,page,method,setZone:v=>{zone=v;},manager:n=>method(n,'pages/api/protocol/u16pro-ble-manager.js',1)};
}

test('all absolute input formats produce matching second-precision time fields',()=>{
  const h=setup();
  for(const value of [instant,instant/1000,String(instant),'2026-11-29T20:18:37-08:00']) {
    const fields=h.c.measurementUploadFields(value);
    assert.equal(fields.time,instant/1000);assert.equal(fields.measurementTs,fields.time);
    assert.equal(fields.measurementTimezone,'America/Los_Angeles');
  }
});

test('BPW6 wire clock stays UTC+8 encoded; calendar requests and BCD clock sync follow the native local date',async()=>{
  const h=setup(), p=h.c.protocol;
  const wire=instant/1000-16*3600, bytes=[0x14,...p.uint32ToLittleEndian(wire),80,120,70];
  assert.equal(p.parseBPHistory(bytes).timestamp,wire);
  assert.equal(p.parseBPHistory(bytes).date.formatted,'2026-11-29 20:18:37');
  assert.equal(p.dateToTimestamp(new Date(instant)),Date.parse('2026-11-29T00:00:00+08:00')/1000);
  assert.deepEqual(Array.from(p.buildSetTime(new Date(instant))).slice(1,7),[0x26,0x11,0x29,0x20,0x18,0x37]);
  const captured=[];
  const manager={readingState:{},state:{},readHRHistory:async ts=>captured.push(ts)};
  await h.manager('readLatestHRHistory').call(manager,'mac');
  assert.equal(captured[0],Date.parse('2026-11-29T00:00:00+08:00')/1000);
  assert.equal(p.littleEndianToUint32(p.buildReadSpO2History(),1),captured[0]);
  h.setZone('Asia/Shanghai');
  await h.manager('readLatestHRHistory').call(manager,'mac');
  assert.equal(captured[1],Date.parse('2026-11-30T00:00:00+08:00')/1000);
  assert.equal(p.parseBPHistory(bytes).timestamp,wire);
  assert.equal(p.parseBPHistory(bytes).date.formatted,'2026-11-29 20:18:37');
});

test('BPW6 wire day boundaries stay 24 hours even when the real local day has a DST change',()=>{
  const p=setup().c.protocol;
  assert.equal(p.dateToTimestamp('2026-03-09')-p.dateToTimestamp('2026-03-08'),24*3600);
  assert.equal(p.dateToTimestamp('2026-11-02')-p.dateToTimestamp('2026-11-01'),24*3600);
});

test('BPW6 ideal HR slot uses native LA clock instead of stale Shanghai clock',()=>{
  const h=setup(), start=Date.parse('2026-11-29T00:00:00+08:00')/1000;
  const slot=h.manager('_getIdealHrSlotTs').call({readingState:{hrInterval:5,hrDayStartTimestamp:start}});
  assert.equal(slot.idealTs,Date.parse('2026-11-29T20:15:00+08:00')/1000);
});

test('BPW6 HR packets preserve each wire slot while decoding device wall time',()=>{
  const h=setup(), start=Date.parse('2026-11-29T00:00:00+08:00')/1000;
  const manager={readingState:{hrInterval:5,hrBuffer:[],hrReceivedPackets:0,hrTotalPackets:5},
    _armHRReadTimeout(){},_buildProgressiveHRResult:()=>null};
  h.manager('_handleHRHistoryResponse').call(manager,{packetIndex:1,timestamp:start,hrData:[70,71]});
  assert.deepEqual(Array.from(manager.readingState.hrBuffer,row=>row.timestamp),[start,start+300]);
  assert.deepEqual(Array.from(manager.readingState.hrBuffer,row=>row.timeStr),['00:00','00:05']);
  assert.equal(manager.readingState.hrBuffer[1].updateTimeStr,'2026-11-29 20:18:37');
});

test('BPW6 calibration retains the original region of old numeric BP and HR records after travel',async()=>{
  const h=setup(), measured=instant/1000-3600;
  const manager={deviceId:'mac',sendCommand:async()=>({ok:true})};
  await h.manager('setTime').call(manager,new h.c.Date((measured-60)*1000),0,'mac');
  h.setZone('Asia/Shanghai');
  await h.manager('setTime').call(manager,new h.c.Date(instant),0,'mac');
  for(const name of ['jakoblife_fat_scale22','Watch_Historical_data']) {
    await h.method(name).call(h.page,'mac',120,80,70,'sn',measured);
    assert.equal(h.requests.at(-1).time,measured);
    assert.equal(h.requests.at(-1).measurementTs,measured);
    assert.equal(h.requests.at(-1).measurementTimezone,'America/Los_Angeles');
  }
});

test('generic watch data retains original zone and does not stamp the travel destination',async()=>{
  const h=setup('Asia/Shanghai'), measured=instant/1000-86400;
  h.c.recordDeviceClock('mac',measured-60,'America/Los_Angeles');
  h.c.recordDeviceClock('mac',instant/1000-60,'Asia/Shanghai');
  for(const type of ['血氧','睡眠']) {
    await h.page.jakoblife_fat_scale3('mac',98,'sn',type,measured);
    const data=h.requests.at(-1);assert.equal(data.time,measured);assert.equal(data.measurementTs,measured);
    assert.equal(data.measurementTimezone,'America/Los_Angeles');
  }
  await h.page.jakoblife_fat_scale3('mac',97,'sn','血氧','');
  assert.equal(h.requests.at(-1).time,instant/1000);
  assert.equal(h.requests.at(-1).measurementTimezone,'Asia/Shanghai');
});

test('unknown watch wall clocks are retained instead of being interpreted at the sync destination',async()=>{
  const h=setup('Asia/Shanghai');h.c.rememberDeviceTimezone('America/Los_Angeles');
  const result=await h.page.jakoblife_fat_scale3('mac',98,'sn','血氧','2026-11-27 17:05:02');
  assert.equal(result.measurementTimezonePending,true);assert.equal(h.requests.length,0);
  assert.equal(h.storage.get('pendingMeasurementTimezone:user')[0].rawTime,'2026-11-27 17:05:02');
});

test('BPW6 historical oxygen does not query or upload and does not mark successful slots',async()=>{
  const h=setup(), measured=instant/1000-86400, sent=[];
  Object.assign(h.page,{bpw6SpO2Buffer:[{timestamp:measured,dateTimeKey:'2026-11-28 20:18:37',spO2:98}],
    queryOxygenData:async()=>{throw Error('history query must not run');},getExistingOxygenMap:()=>new Map(),getBpw6HrSlotKey:(key,ts)=>String(ts),
    getBpw6SlotMatchKeys:(key,ts)=>[String(ts)],shouldSkipBpw6SpO2BySlot:()=>false,
    jakoblife_fat_scale3:async(...args)=>{sent.push(args);return {code:500};}});
  const result=await h.method('uploadBPW6SpO2WithSlotDedup').call(h.page,'mac','sn');
  assert.equal(sent.length,0);assert.equal(result.uploadSkipped,true);assert.equal(h.page.bpw6SpO2Buffer.length,0);
  assert.equal(h.page.bpw6UploadedSpO2SlotValue?.size || 0,0);
});

test('historical oxygen confirmation is deduplicated and never changes the next live reading zone',async()=>{
  const h=setup('Asia/Shanghai');let prompts=0;
  h.c.rememberDeviceTimezone('America/Los_Angeles');h.c.rememberDeviceTimezone('Asia/Shanghai');
  h.page.$refs={measurementTimezoneConfirm:{request:async()=>{prompts++;return 'America/Los_Angeles';}}};
  h.page.$post=async(url,data)=>{h.requests.push(data);return {code:200};};
  const send=()=>h.page.jakoblife_fat_scale3('mac',98,'sn','血氧','2026-11-27 17:05:02',undefined,{historical:true});
  await Promise.all([send(),send()]);await send();
  assert.equal(h.requests.length,1);assert.equal(prompts,1);
  assert.equal(h.requests[0].time,Date.parse('2026-11-27T17:05:02-08:00')/1000);
  assert.equal(h.requests[0].measurementTimezone,'America/Los_Angeles');
  // A normal measurement still uses today's native phone zone.
  h.page.$post=async(url,data)=>{h.requests.push(data);return {code:400};};
  await h.page.jakoblife_fat_scale3('mac',99,'sn','血氧','');
  assert.equal(h.requests[1].time,instant/1000);assert.equal(h.requests[1].measurementTimezone,'Asia/Shanghai');
});

for(const [name,file,args] of [
  ['cuff','pages/tabBar/main/Main.vue',['mac',{time:'2026-11-29 20:18:37',sys:'120',dia:'80',pul:'70'},'sn']],
  ['home scale','pages/tabBar/main/Main.vue',['sn','mac',{createTime:'2026-11-29 20:18:37',weight:70,adc:12}]],
  ['trend scale','pages/tabBar/tendency/Tendency.vue',['sn','mac',{createTime:'2026-11-29 20:18:37',weight:70,adc:12}]],
  ['binding scale','pages/Bind/Bing_xueya/lanyashebe.vue',['mac',{createTime:'2026-11-29 20:18:37',weight:70,adc:12}]]
]) {
 test(name+' includes all three fields using native time with a stale WebView',async()=>{
  const h=setup();h.c.recordDeviceClock('mac',instant/1000-60,'America/Los_Angeles');
  await h.method(name==='cuff'?'jakoblife_fat_scale':'jakoblife_fat_scale1',file).apply(h.page,args);
  const data=h.requests[0];assert.equal(data.time,instant/1000);assert.equal(data.measurementTs,data.time);
  assert.equal(data.measurementTimezone,'America/Los_Angeles');
});
 test(name+' preserves old absolute time but waits instead of uploading an empty zone',async()=>{
  const h=setup('Asia/Shanghai'), measured=instant/1000-86400;
  h.c.rememberDeviceTimezone('America/Los_Angeles');
  const next=args.map(v=>typeof v==='object'?{...v,time:measured*1000,createTime:measured*1000}:v);
  const upload=h.method(name==='cuff'?'jakoblife_fat_scale':'jakoblife_fat_scale1',file);
  await upload.apply(h.page,next);
  assert.equal(h.requests.length,0);
  assert.equal(h.storage.get('pendingMeasurementTimezone:user')[0].rawTime,measured*1000);
  h.c.recordDeviceClock('mac',measured-60,'America/Los_Angeles');
  h.c.recordDeviceClock('mac',instant/1000-60,'Asia/Shanghai');
  await upload.apply(h.page,next);
  assert.equal(h.requests[0].time,measured);assert.equal(h.requests[0].measurementTimezone,'America/Los_Angeles');
 });
 test(name+' unknown LA wall clock is confirmed before Shanghai backfill; retries do not duplicate',async()=>{
  const h=setup('Asia/Shanghai'),wall='2026-11-27 17:05:02',expected=Date.parse('2026-11-27T17:05:02-08:00')/1000;
  h.c.rememberDeviceTimezone('America/Los_Angeles');h.c.refreshTimezoneWatch();
  const next=args.map(v=>typeof v==='object'?{...v,time:wall,createTime:wall}:v);
  const upload=h.method(name==='cuff'?'jakoblife_fat_scale':'jakoblife_fat_scale1',file);
  await upload.apply(h.page,next);assert.equal(h.requests.length,0);
  let prompts=0;h.page.$refs={measurementTimezoneConfirm:{request:async()=>{prompts++;return 'America/Los_Angeles'}}};
  h.page.$post=async(url,data)=>{h.requests.push(data);return {code:200}};
  await upload.apply(h.page,next);await upload.apply(h.page,next);
  assert.equal(h.requests.length,1);assert.equal(prompts,1);
  assert.equal(h.requests[0].time,expected);assert.equal(h.requests[0].measurementTs,expected);
  assert.equal(h.requests[0].measurementTimezone,'America/Los_Angeles');
  const live=args.map(v=>typeof v==='object'?{...v,time:'',createTime:''}:v);
  await upload.apply(h.page,live);
  assert.equal(prompts,1);assert.equal(h.requests[1].time,instant/1000);
  assert.equal(h.requests[1].measurementTimezone,'Asia/Shanghai');
 });
 for(const [zone,previous,offset] of [['Asia/Shanghai','America/Los_Angeles','+08:00'],['America/Los_Angeles','Asia/Shanghai','-08:00']])
 test(name+' same latest saved zone uploads history without prompting after restart: '+zone,async()=>{
  const h=setup(zone),wall='2026-11-27 17:05:02',expected=Date.parse('2026-11-27T17:05:02'+offset)/1000;
  h.storage.set('measurementPhoneTimezoneHistory',{current:zone,previous});
  h.c.refreshTimezoneWatch();h.c.refreshTimezoneWatch();
  let prompts=0;h.page.$refs={measurementTimezoneConfirm:{request:async()=>{prompts++;return null}}};
  h.page.$post=async(url,data)=>{h.requests.push(data);return {code:200}};
  const next=args.map(v=>typeof v==='object'?{...v,time:wall,createTime:wall}:v);
  const upload=h.method(name==='cuff'?'jakoblife_fat_scale':'jakoblife_fat_scale1',file);
  await upload.apply(h.page,next);await upload.apply(h.page,next);
  assert.equal(prompts,0);assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].time,expected);assert.equal(h.requests[0].measurementTs,expected);
  assert.equal(h.requests[0].measurementTimezone,zone);
 });
}

for(const file of ['pages/tabBar/main/Main.vue','pages/tabBar/tendency/Tendency.vue'])
  for(const name of ['fat_scale_tz','fat_scale','fat_scale_1'])
    test(file+' '+name+' includes native date metadata without changing values',async()=>{
      const h=setup();Object.assign(h.page,{birthday2:'今天',birthday:'今天',birthday1:'今天',birthday111:'今天',tizhong:70});
      await h.method(name,file).call(h.page);
      const data=h.requests[0], expected=name==='fat_scale_tz'?instant/1000:Date.parse('2026-11-29T00:00:00-08:00')/1000;
      assert.equal(data.time,expected);assert.equal(data.measurementTs,data.time);
      assert.equal(data.measurementTimezone,'America/Los_Angeles');
      if(name==='fat_scale_tz')assert.equal(data.slaveData.weight,70);
    });


test('peripheral failed upload retains captured instant/zone and retries once after travel',async()=>{
  const h=setup('Asia/Shanghai'), measured=instant/1000-86400;
  const record={deviceSn:'sn',mac:'mac',deviceTypeId:'1',slaveData:{weight:70},time:measured,measurementTs:measured,measurementTimezone:'America/Los_Angeles'};
  let refresh=0;h.page.scheduleHomeRefreshAfterHistoryUpload=()=>refresh++;
  h.page.$refs={measurementTimezoneConfirm:{request:()=>{throw Error('confirmed retry must not prompt')}}};
  h.page.$post=async()=>{throw Error('offline')};
  const first=await h.c.uploadPeripheralMeasurement(h.page,record,measured);
  assert.equal(first.measurementUploadFailed,true);assert.equal(first.retained,true);
  h.page.$post=async(url,payload)=>{h.requests.push(payload);return {code:200}};
  await Promise.all([h.c.retryPendingPeripheralMeasurements(h.page),h.c.retryPendingPeripheralMeasurements(h.page)]);
  await h.c.retryPendingPeripheralMeasurements(h.page);
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].time,measured);assert.equal(h.requests[0].measurementTs,measured);
  assert.equal(h.requests[0].measurementTimezone,'America/Los_Angeles');assert.ok(refresh>0);
  assert.equal(h.c.pendingHistoricalMeasurements(h.page.$url_APP_IP).length,0);
});

test('foreground peripheral retries do not prompt for an unresolved historical clock',async()=>{
  const h=setup('Asia/Shanghai');h.c.rememberDeviceTimezone('America/Los_Angeles');
  await h.c.uploadPeripheralMeasurement(h.page,{deviceSn:'sn',mac:'mac',deviceTypeId:'1',slaveData:{weight:70}},'2026-11-27 17:05:02');
  assert.equal(h.requests.length,0);
  h.page.$refs={measurementTimezoneConfirm:{request:()=>{throw Error('foreground must not prompt')}}};
  await h.c.retryPendingPeripheralMeasurements(h.page);
  assert.equal(h.requests.length,0);assert.equal(h.c.pendingHistoricalMeasurements(h.page.$url_APP_IP).length,1);
});


test('a peripheral historical choice stays per record; subsequent new history and live clocks use their current zone',async()=>{
 const h=setup('Asia/Shanghai');h.c.rememberDeviceTimezone('America/Los_Angeles');h.c.refreshTimezoneWatch();
 const data={deviceSn:'sn',mac:'mac',deviceTypeId:'1',slaveData:{highPressure:120,lowPressure:80,heartrate:70}};
 let prompts=0;h.page.$refs={measurementTimezoneConfirm:{request:async()=>{prompts++;return prompts===1?'America/Los_Angeles':null}}};
 h.page.$post=async(url,payload)=>{h.requests.push(payload);return {code:200}};
 await h.c.uploadPeripheralMeasurement(h.page,data,'2026-11-27 17:05:02');
 const next=await h.c.uploadPeripheralMeasurement(h.page,data,'2026-11-28 17:05:02');
 assert.equal(next.code,200);assert.equal(h.requests.length,2);assert.equal(prompts,1);
 assert.equal(h.requests[1].time,Date.parse('2026-11-28T17:05:02+08:00')/1000);assert.equal(h.requests[1].measurementTimezone,'Asia/Shanghai');
 h.c.recordDeviceClock('mac',instant/1000-60,'Asia/Shanghai');
 await h.c.uploadPeripheralMeasurement(h.page,data,'2026-11-30 12:18:37');
 assert.equal(prompts,1);assert.equal(h.requests[2].time,instant/1000);assert.equal(h.requests[2].measurementTimezone,'Asia/Shanghai');
});
