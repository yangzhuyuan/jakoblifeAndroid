const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const strip=source=>source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
function setup(){
  let zone='Asia/Shanghai',zoneReads=0,frames=0,storageReads=0,storageWrites=0,onFrame=()=>{};
  const saved=new Map([['userid','user'],['token','token'],['BPW6deviceSn','watch']]),sent=[];
  const c=vm.createContext({Date,Intl,console:{log(){},warn(){}},
    getDeviceTimeZone:()=>{zoneReads++;return zone},getDeviceTimezoneOffsetMinutes:()=>480,
    setTimeout:fn=>setTimeout(()=>{frames++;onFrame();fn()},0),
    uni:{getStorageSync:key=>{storageReads++;return saved.get(key)||''},setStorageSync:(key,value)=>{storageWrites++;saved.set(key,JSON.parse(JSON.stringify(value)))}}});
  for(const file of ['measurementTime','measurementTimezoneConfirmation'])vm.runInContext(strip(read('pages/api/unitls/'+file+'.js')),c);
  const main=read('pages/tabBar/main/Main.vue'),page={$url_APP_IP:'api',shoubiaosn:'watch',shoubiaomac:'mac',hrResult:[],bpResult:[],bpw6HrBuffer:[],bpw6BpBuffer:[],
    ensureBpw6ServerHistoryLoaded:async()=>true,isBpw6LiveBpUploadWindow:()=>false,noteOfflineHistoryBpNeedUpload(){},
    Watch_Historical_data:async(mac,sys,dia,hr,sn,time,raw)=>{sent.push({sys,dia,hr,time,raw});return {code:200}}};
  for(const name of ['normalizeDateTimeKey','normalizeUnixTimestamp','datatime','formatTimestampKey','formatPhoneLocalTimestampKey','parseLocalDateTimeToUnix',
    'getExistingBloodPressureTimeSet','getExistingHeartRateMap','buildHistoryDedupLookup','getBpw6SlotMatchKeys','findExistingBpw6HrAtSlot','getBpw6HrSlotKey',
    'uploadBPW6HrHistoryWithDeduplication','uploadBPW6BpHistoryWithDeduplication','markBpw6BpSlotUploaded','markBpw6HrSlotUploaded',
    'bpw6UploadedHrSlotsStorageKey','hydrateBpw6UploadedHrSlots','persistBpw6UploadedHrSlots',
    'mergeAndUploadWithDeduplication','mergeBpw1HistoryRecordsSerial','uploadBpw1HeartRateMissingInDb','isValidBpw1HeartRate',
    'isBpw1HrCoveredByBpPair','isBpw1HrConsumedByBp','isBpw1HrAlreadyKnown','rememberBpw1HrUploadKey']){
    const start=main.search(new RegExp('^\\t{3}(?:async )?'+name+'\\(','m'));assert.ok(start>=0,name);
    const end=main.indexOf('\n\t\t\t},',start)+6;page[name]=vm.runInContext('({'+main.slice(start,end)+'})',c)[name];
  }
  const rows=count=>Array.from({length:count},(_,i)=>{const timestamp=1795996800+i*300,dateTimeKey=new Date((timestamp+28800)*1000).toISOString().slice(0,19).replace('T',' ');
    return {timestamp,dateTimeKey,date:dateTimeKey.slice(0,10),time:dateTimeKey.slice(11),heartRate:70,highPressure:120,lowPressure:80};});
  const server=records=>{page.boolserverData=c.prepareMeasurementHistory({code:200,data:[{deviceSn:'watch',dateTime:'2026-11-30',object:{details:records.map(row=>({
    timestamp:row.timestamp,heartrate:row.heartRate,highPressure:row.highPressure,lowPressure:row.lowPressure}))}}]});};
  return {c,page,saved,sent,rows,server,counts:()=>({zoneReads,frames,storageReads,storageWrites}),onFrame:fn=>{onFrame=fn},zone:value=>{zone=value}};
}

test('BPW6 one day of existing HR history yields to page clicks and uses one native zone snapshot',async()=>{
  const h=setup(),rows=h.rows(288);h.server(rows);
  await h.page.uploadBPW6HrHistoryWithDeduplication('mac','watch',rows);
  assert.equal(h.sent.length,0);assert.equal(h.counts().zoneReads,1);assert.ok(h.counts().frames>=20);
  assert.equal(h.counts().storageWrites,1);assert.equal(h.page.bpw6UploadedHrSlotValue.size,288);
});

test('BPW6 50 existing BP readings persist dedup slots once, and an identical batch does not write again',async()=>{
  const h=setup(),rows=h.rows(50);h.server(rows);h.page.bpw6BpBuffer=rows;
  await h.page.uploadBPW6BpHistoryWithDeduplication('mac','watch');
  assert.equal(h.sent.length,0);assert.equal(h.counts().zoneReads,1);assert.equal(h.counts().storageWrites,1);assert.ok(h.counts().frames>=4);
  h.page.bpw6BpBuffer=rows;await h.page.uploadBPW6BpHistoryWithDeduplication('mac','watch');
  assert.equal(h.counts().storageWrites,1);assert.equal(h.page.bpw6UploadedHrSlotValue.size,50);
});

test('BPW6 changed HR values still upload serially while identical values stay deduplicated',async()=>{
  const h=setup(),rows=h.rows(50);h.server(rows);
  rows[25]={...rows[25],heartRate:85};await h.page.uploadBPW6HrHistoryWithDeduplication('mac','watch',rows);
  assert.deepEqual(h.sent.map(row=>[row.hr,row.time]),[[85,rows[25].timestamp]]);
  assert.equal(h.page.bpw6UploadedHrSlotValue.get(String(rows[25].timestamp)),85);
});

test('BPW6 stops a yielding history batch if the signed-in account changes',async()=>{
  const h=setup();h.server([]);h.onFrame(()=>h.saved.set('userid','other'));
  await h.page.uploadBPW6HrHistoryWithDeduplication('mac','watch',h.rows(100));
  assert.equal(h.sent.length,0);assert.equal(h.counts().storageWrites,0);assert.equal(h.page.bpw6HrHistoryUploadBusy,false);
});

test('chunked month-long lookup retains all synchronous keys and values in both timezones',async()=>{
  for(const zone of ['Asia/Shanghai','America/Los_Angeles']){
    const h=setup();h.zone(zone);h.server(h.rows(5000));
    for(const kind of ['bp','hr']){
      const expected=kind==='bp'?h.page.getExistingBloodPressureTimeSet():h.page.getExistingHeartRateMap();
      const actual=await h.page.buildHistoryDedupLookup(kind,()=>true);
      assert.deepEqual([...actual],[...expected]);
    }
    assert.ok(h.counts().frames>=156);
  }
});

test('BPW1 sync completion reuses its query and keeps HR work inside the serial merge',async()=>{
  const h=setup(),row=h.rows(1)[0];let queries=0,finish;
  h.server([]);h.page.queryBloodPressureData=async()=>{queries++};
  h.page.pairBpw1HistoryBpWithHr=()=>({pairs:[],leftoverHr:[row],unmatchedBp:[]});
  h.page.Watch_Historical_data=async()=>new Promise(resolve=>finish=resolve);
  const task=h.page.mergeBpw1HistoryRecordsSerial([row],[]);
  for(let i=0;i<20&&!finish;i++)await new Promise(setImmediate);
  assert.equal(queries,1);assert.equal(h.page.bpw1HistoryMergeBusy,true);assert.equal(typeof finish,'function');
  finish({code:200});await task;
  assert.equal(h.page.bpw1HistoryMergeBusy,false);assert.ok(h.page.bpw1UploadedHrKeys.has(String(row.timestamp)));
});
