const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const strip=source=>source.replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*;?\r?\n/gm,'').replace(/\bexport /g,'');
const plain=value=>JSON.parse(JSON.stringify(value));
function setup(){
  const c=vm.createContext({Date,Intl,console});
  vm.runInContext(strip(read('pages/api/unitls/measurementTime.js')),c);
  vm.runInContext(strip(read('pages/api/unitls/measurementTimezoneConfirmation.js')),c);
  let calls=0;const original=c.measurementTimestamp;c.measurementTimestamp=value=>{calls++;return original(value)};
  return {c,calls:()=>calls};
}
const row=(details,deviceSn='watch')=>({deviceSn,dateTime:'2026-12-01',object:{details}});
const record=(slaveData={highPressure:120,lowPressure:80,heartrate:70},deviceSn='watch')=>({deviceSn,slaveData});

test('indexed history retains device, instant, timestamp priority and all-value matching without changing the response',()=>{
  const h=setup(),base=1796094000;
  const data=[row([{timestamp:base,highPressure:'120.00',lowPressure:80,heartrate:70},
    {timestamp:base,highPressure:125,lowPressure:80,heartrate:72},
    {displayMeasuredAt:base+60,timestamp:base+120,heartrate:75}]),
    {...row([],'second'),object:JSON.stringify({details:[{timestamp:base,oxygen:'97.00'}]})},
    {deviceSn:'bad',object:'invalid'},null];
  const response={code:200,data},copy=JSON.stringify(response),snapshot=h.c.prepareMeasurementHistory(response);
  assert.equal(JSON.stringify(response),copy);assert.deepEqual(plain(snapshot),plain(response));
  assert.ok(Object.isFrozen(snapshot));assert.ok(Object.isFrozen(snapshot.data[0].object.details[0]));
  const cases=[[record(),base,true],[record({highPressure:125,lowPressure:80,heartrate:72}),base,true],
    [record({highPressure:120,lowPressure:80,heartrate:72}),base,false],
    [record({heartrate:75}),base+60,true],[record({heartrate:75}),base+120,false],
    [record({oxygen:97},'second'),base,true],[record({oxygen:97},'watch'),base,false],[record(),base+1,false]];
  for(const [item,time,expected] of cases){
    assert.equal(h.c.historyMeasurementExists(item,{time},data),expected);
    assert.equal(h.c.historyMeasurementExists(item,{time},snapshot.data),expected);
  }
});

test('500 lookups over 5000 server measurements parse timestamps once per snapshot, including combined BP/oxygen arrays',()=>{
  const h=setup(),base=1796000000,details=Array.from({length:5000},(_,i)=>({timestamp:base+i*60,heartrate:70}));
  const prepared=h.c.prepareMeasurementHistory({code:200,data:[row(details)]}),calls=h.calls();
  for(let i=0;i<500;i++)assert.equal(h.c.historyMeasurementExists(record({heartrate:70}),{time:base+i*60},[...prepared.data]),true);
  assert.equal(h.calls(),calls,'lookups must not rescan or reparse the month');
});

test('fresh responses and ordinary mutable callers never reuse stale dedup results',()=>{
  const h=setup(),time=1796000000,raw={code:200,data:[row([{timestamp:time,heartrate:70}])]};
  const first=h.c.prepareMeasurementHistory(raw);
  raw.data[0].object.details[0].heartrate=85;
  assert.equal(h.c.historyMeasurementExists(record({heartrate:85}),{time},raw.data),true);
  assert.equal(h.c.historyMeasurementExists(record({heartrate:85}),{time},first.data),false);
  const next=h.c.prepareMeasurementHistory(raw);
  assert.equal(h.c.historyMeasurementExists(record({heartrate:85}),{time},next.data),true);
  assert.equal(h.c.historyMeasurementExists(record({heartrate:70}),{time},next.data),false);
});

test('home query stores a read-only dedup snapshot and still returns the original API response',async()=>{
  const h=setup(),source=read('pages/tabBar/main/Main.vue'),name='queryBloodPressureData';
  const start=source.indexOf('\t\t\t'+name+'('),end=source.indexOf('\n\t\t\t},',start)+6;
  h.c.uni={getStorageSync:()=> 'token'};
  const query=vm.runInContext('({'+source.slice(start,end)+'})',h.c)[name];
  const response={code:200,data:[row([{timestamp:1796000000,heartrate:70}])]},page={getTimeAllJSON:()=>({YMD:'2026-12-01'}),$post:async()=>response};
  assert.equal(await query.call(page,['watch']),response);
  assert.ok(Object.isFrozen(page.boolserverData));assert.deepEqual(plain(page.boolserverData),response);
});

function scheduleSetup(){
  let offset=480,reads=0;
  const c=vm.createContext({Date,APP_IP_CN:'',console:{log(){},warn(){}},uni:{$on(){}},keepAliveManager:{},
    getDeviceTimezoneOffsetMinutes:()=>{reads++;return offset},
    getLocalTimeAllJSON:date=>{const value=new Date(date.getTime()+offset*60000).toISOString();return {YMD:value.slice(0,10),YMDHMS:value.slice(0,19).replace('T',' ')}}});
  vm.runInContext(strip(read('pages/api/qxBleAlignedSchedule.js')),c);
  return {c,reads:()=>reads,zone:minutes=>{offset=minutes;reads=0}};
}
test('schedule restoration reads the reference offset once, retains next-slot boundaries and sees subsequent travel',()=>{
  const h=scheduleSetup();
  assert.equal(h.c.getNextAlignedSlotDate(new Date('2026-12-01T14:59:00Z'),'08:00','23:00',10).toISOString(),'2026-12-01T15:00:00.000Z');
  assert.equal(h.reads(),1);
  h.zone(-480);
  assert.equal(h.c.getNextAlignedSlotDate(new Date('2026-12-01T14:59:00Z'),'08:00','23:00',10).toISOString(),'2026-12-01T16:00:00.000Z');
  assert.equal(h.reads(),1);
  h.zone(480);
  assert.equal(h.c.getNextAlignedSlotDate(new Date('2026-12-01T15:01:00Z'),'08:00','23:00',10).toISOString(),'2026-12-02T00:00:00.000Z');
  assert.equal(h.c.getNextAlignedSlotDate(new Date('2026-12-01T16:02:00Z'),'21:30','06:00',30).toISOString(),'2026-12-01T16:30:00.000Z');
});
