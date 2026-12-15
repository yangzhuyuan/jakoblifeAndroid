const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
function setup(zone = 'America/Los_Angeles') {
  process.env.TZ = zone;
  const storage = new Map([['userid', 'user'], ['token', 'token']]), requests = [];
  const c = vm.createContext({ Date, Intl, setTimeout:()=>1, console:{log(){},warn(){},error(){}},
    isBPReaderDeviceSn:()=>false,
    uni:{getStorageSync:k=>storage.get(k)||'',setStorageSync:(k,v)=>storage.set(k,v)} });
  for (const file of ['timezone.js','measurementTime.js','measurementProvenance.js','measurementTimezoneConfirmation.js'])
    vm.runInContext(read('pages/api/unitls/'+file).replace(/^import .*$/gm,'').replace(/\bexport /g,''), c);
  const method = (name, file='pages/tabBar/main/Main.vue') => {
    const source=read(file), start=source.search(new RegExp('^\\t{3}(?:async )?'+name+'\\(', 'm'));
    assert.ok(start >= 0, name);
    const end=source.indexOf('\n\t\t\t},', start)+6;
    return vm.runInContext('({'+source.slice(start,end)+'})', c)[name];
  };
  const page={sn:'sn',SELECT_TYPE:'0',isBpw1HistorySyncing:()=>false,isValidBpw1HeartRate:()=>true,
    isPlaceholderBpw1Id:()=>false,encryptIMEI:()=>'',getTimeAllJSON:()=>({YMDHMSWIFI:''}),
    $url_APP_IP:'',$url_jakoblife_fat_scale:'/upload',
    $refs:{measurementTimezoneConfirm:{request:async()=> 'America/Los_Angeles'}},
    $post:async(url,data)=>{requests.push(data);return {code:400};},get_device_info(){},setbanhua(){}};
  page.resolveUploadTime=method('resolveUploadTime');page.buildReportData=method('buildReportData');
  page.Watch_Historical_data=method('Watch_Historical_data');
  page.jakoblife_fat_scale3=method('jakoblife_fat_scale3');
  return {c,storage,requests,page,method};
}
const boundaryCases = [
  ['America/Los_Angeles','2026-03-08 02:30:00','nonexistent',[]],
  ['America/Los_Angeles','2026-11-01 01:30:00','ambiguous',['2026-11-01T08:30:00Z','2026-11-01T09:30:00Z']],
  ['Europe/Berlin','2026-03-29 02:30:00','nonexistent',[]],
  ['Europe/Berlin','2026-10-25 02:30:00','ambiguous',['2026-10-25T00:30:00Z','2026-10-25T01:30:00Z']],
  ['Australia/Lord_Howe','2026-10-04 02:15:00','nonexistent',[]],
  ['Australia/Lord_Howe','2026-04-05 01:45:00','ambiguous',['2026-04-04T14:45:00Z','2026-04-04T15:15:00Z']]
];
for (const [zone,wall,status,instants] of boundaryCases) test(`${zone} ${wall}: reject ${status} upload clocks`,()=>{
  const {c,storage}=setup(zone), result=c.resolvePhoneMeasurementTime(wall);
  assert.equal(result.status,status);
  assert.deepEqual(Array.from(result.candidates),instants.map(iso=>Date.parse(iso)/1000));
  const pending=c.deferUncertainMeasurementTime(wall,{deviceSn:'sn',slaveData:{heartrate:70}});
  assert.equal(pending.timeStatus,status);assert.equal(pending.retained,true);
  const retained=storage.get('pendingMeasurementTimezone:user')[0];
  assert.equal(retained.rawTime,wall);assert.equal(retained.timezone,zone);
  assert.equal(retained.time,undefined);assert.equal(retained.measurementTs,undefined);
  // Calendar/report parsing deliberately retains its existing Date-compatible policy.
  assert.equal(c.parsePhoneMeasurementTime(wall),Math.floor(new Date(wall.replace(' ','T')).getTime()/1000));
});
for (const [wall,iso] of [
  ['2026-03-08 01:59:59','2026-03-08T09:59:59Z'],
  ['2026-03-08 03:00:00','2026-03-08T10:00:00Z'],
  ['2026-11-01 00:59:59','2026-11-01T07:59:59Z'],
  ['2026-11-01 02:00:00','2026-11-01T10:00:00Z']
]) test('ordinary instants next to a transition still upload: '+wall,()=>{
  const {c}=setup();const result=c.resolvePhoneMeasurementTime(wall);
  assert.equal(result.status,'exact');assert.equal(result.candidates[0],Date.parse(iso)/1000);
  assert.equal(c.deferUncertainMeasurementTime(wall,{}),null);
});
test('China clocks, absolute timestamps and both explicit offsets retain their exact instant',()=>{
  const {c}=setup('Asia/Shanghai');
  for(const wall of ['2026-03-08 02:30:00','2026-11-01 01:30:00']) {
    assert.equal(c.resolvePhoneMeasurementTime(wall).status,'exact');
    assert.equal(c.parsePhoneMeasurementTime(wall),Date.parse(wall.replace(' ','T')+'+08:00')/1000);
  }
  process.env.TZ='America/Los_Angeles';
  for(const iso of ['2026-11-01T01:30:00-07:00','2026-11-01T01:30:00-08:00','2026-03-08T02:30:00+08:00'])
    for(const value of [iso,Date.parse(iso),Date.parse(iso)/1000]) {
      assert.equal(c.resolvePhoneMeasurementTime(value).candidates[0],Date.parse(iso)/1000);
      assert.equal(c.deferUncertainMeasurementTime(value,{}),null);
    }
});
const uploads = [
  ['watch',(h,time)=>h.method('jakoblife_fat_scale22').call(h.page,'mac',120,80,70,'sn',time)],
  ['preconverted watch',(h,time)=>h.method('jakoblife_fat_scale22').call(h.page,'mac',120,80,70,'sn',h.c.parsePhoneMeasurementTime(time),{rawTime:time})],
  ['cuff',(h,time)=>h.method('jakoblife_fat_scale').call(h.page,'mac',{time,sys:'120',dia:'80',pul:'70'},'sn')],
  ['PC cuff',(h,time)=>h.method('PCjakoblife').call(h.page,{time,sys:'120',dia:'80',pul:'70'},'sn')],
  ['home scale',(h,time)=>h.method('jakoblife_fat_scale1').call(h.page,'sn','mac',{createTime:time,weight:65,adc:12})],
  ['binding scale',(h,time)=>h.method('jakoblife_fat_scale1','pages/Bind/Bing_xueya/lanyashebe.vue').call(h.page,'mac',{createTime:time,weight:65,adc:12})],
  ['trend scale',(h,time)=>h.method('jakoblife_fat_scale1','pages/tabBar/tendency/Tendency.vue').call(h.page,'sn','mac',{createTime:time,weight:65,adc:12})],
  ['emotion',(h,time)=>h.method('share_data_fat_scale').call(h.page,'sn','mac',time,{heartrate:70})],
  ['oxygen',(h,time)=>h.method('jakoblife_fat_scale3').call(h.page,'mac',98,'sn','血氧',time)]
];
for(const [name,upload] of uploads) for(const wall of ['2026-03-08 02:30:00','2026-11-01 01:30:00'])
  test(`${name} upload defers ${wall} before posting or writing retry caches`,async()=>{
    const h=setup(),result=await upload(h,wall);
    assert.equal(result.measurementTimezonePending,true);assert.equal(h.requests.length,0);
    assert.equal(h.storage.get('pendingMeasurementTimezone:user')[0].rawTime,wall);
    assert.equal(h.storage.has('xueyadata'),false);assert.equal(h.storage.has('tizhidata'),false);
    assert.ok(![...h.storage.keys()].some(key=>key.startsWith('measurementOrigin:')));
  });
for(const [name,upload] of uploads) test(`${name} upload preserves both absolute occurrences of a repeated hour`,async()=>{
  const h=setup();
  for(const iso of ['2026-11-01T01:30:00-07:00','2026-11-01T01:30:00-08:00']) {
    await upload(h,iso);await new Promise(resolve=>setImmediate(resolve));
    assert.equal(h.requests.at(-1).time,Date.parse(iso)/1000);
  }
  assert.equal(h.requests.length,2);
  // Failed requests may now retain a confirmed retry payload, never an ambiguous clock.
  for (const pending of h.storage.get('pendingMeasurementTimezone:user') || []) {
    assert.ok(pending.confirmedMeasurement);
    assert.equal(pending.confirmedMeasurement.measurementTimezone,'America/Los_Angeles');
    assert.equal(pending.confirmedMeasurement.time,Date.parse(pending.rawTime)/1000);
  }
});
test('historical sync after travel defers DST clocks but accepts explicit instants',async()=>{
  const h=setup('Asia/Shanghai');
  h.c.recordDeviceClock('mac',Date.parse('2026-01-01T00:00:00-08:00'),'America/Los_Angeles');
  h.c.recordDeviceClock('mac',Date.parse('2026-11-29T00:00:00+08:00'),'Asia/Shanghai');
  const upload=h.method('Watch_Historical_data');
  for(const wall of ['2026-03-08 02:30:00','2026-11-01 01:30:00']) {
    const result=await upload.call(h.page,'mac',120,80,70,'sn',h.c.parsePhoneMeasurementTime(wall),wall);
    assert.equal(result.measurementTimezonePending,true);
  }
  assert.equal(h.requests.length,0);assert.equal(h.storage.get('pendingMeasurementTimezone:user').length,2);
  for(const iso of ['2026-11-01T01:30:00-07:00','2026-11-01T01:30:00-08:00']) {
    await upload.call(h.page,'mac',120,80,70,'sn',iso);
    assert.equal(h.requests.at(-1).time,Date.parse(iso)/1000);
    assert.equal(h.requests.at(-1).measurementTs,Date.parse(iso)/1000);
    assert.equal(h.requests.at(-1).measurementTimezone,'America/Los_Angeles');
  }
});
test('known device-clock interval may uniquely resolve the second repeated occurrence',()=>{
  const {c}=setup();
  c.recordDeviceClock('mac',Date.parse('2026-11-01T09:00:00Z'),'America/Los_Angeles');
  assert.equal(c.resolveHistoricalMeasurement('2026-11-01 01:30:00','mac').time,Date.parse('2026-11-01T09:30:00Z')/1000);
  assert.equal(c.resolveHistoricalMeasurement('2026-03-08 02:30:00','mac'),null);
});
for(const iso of ['2026-11-01T01:30:00-07:00','2026-11-01T01:30:00-08:00'])
  test('PPG result upload keeps its known current instant during the repeated hour: '+iso,async()=>{
    const h=setup(),at=Date.parse(iso);
    h.c.Date=class extends Date { static now(){return at;} };
    h.c.uni.hideLoading=()=>{};
    Object.assign(h.page,{$get:async()=>({code:200,data:{moodIndex:60}}),
      ppgresultslist(){},ppgresultslist2(){},ppgresultslist3(){},ppgresultslist4(){},
      share_data_fat_scale:h.method('share_data_fat_scale')});
    h.method('ppgdatalist').call(h.page,'sn','mac');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(h.requests.length,1);assert.equal(h.requests[0].time,at/1000);
    assert.equal(h.requests[0].measurementTs,at/1000);
    assert.equal(h.storage.has('pendingMeasurementTimezone:user'),false);
  });
