const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const imports = /^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm;
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
function setup(zone = 'America/Los_Angeles', nativeZone) {
 process.env.TZ = zone;
 const calls = [], storage = new Map([['userid','user'],['token','token']]);
 const c = vm.createContext({ Date, Intl, setTimeout, console:{log(){},warn(){},error(){}}, isBPReaderDeviceSn:()=>false,
  uni:{getStorageSync:k=>storage.get(k)||'',setStorageSync:(k,v)=>storage.set(k,v),request:o=>{calls.push(o);return o;},getNetworkType:o=>o.success({networkType:'wifi'})} });
 if (nativeZone) c.plus = {os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>nativeZone,getOffset:()=>0})})}};
 for (const file of ['pages/api/unitls/timezone.js','pages/api/unitls/measurementTime.js','pages/api/unitls/measurementProvenance.js','pages/api/unitls/measurementTimezoneConfirmation.js']) vm.runInContext(read(file).replace(imports,'').replace(/\bexport /g,''),c);
 const source = read('pages/tabBar/main/Main.vue');
 function method(name) {
  const match = new RegExp('\\n\\t\\t\\t(?:async )?'+name+'\\(').exec(source);
  assert.ok(match,'Missing '+name);
  const end = source.indexOf('\n\t\t\t},',match.index)+'\n\t\t\t}'.length;
  return vm.runInContext('({'+source.slice(match.index,end)+'})',c)[name];
 }
 const main={};
 for(const n of ['datatime','formatTimestampKey','formatPhoneLocalTimestampKey','parseLocalDateTimeToUnix','normalizeUnixTimestamp','resolveUploadTime','formatDate','normalizeDateTimeKey','getBpw6SlotMatchKeys','getExistingBloodPressureTimeSet','getExistingHeartRateMap','buildHistoryDedupLookup']) main[n]=method(n);
 return {c,main,method,calls,storage};
}
const sample = '2026-11-27 17:05:02', expected = 1795827902;
for(const [zone,text,iso] of [
 ['Asia/Shanghai',sample,'2026-11-27T17:05:02+08:00'],
 ['America/Los_Angeles',sample,'2026-11-27T17:05:02-08:00'],
 ['America/Los_Angeles','2026-07-27 17:05:02','2026-07-27T17:05:02-07:00'],
 ['America/New_York',sample,'2026-11-27T17:05:02-05:00'],
 ['Asia/Kathmandu',sample,'2026-11-27T17:05:02+05:45'],
 ['Pacific/Kiritimati',sample,'2026-11-27T17:05:02+14:00'],
 ['America/Los_Angeles','2026-11-01 01:30:00','2026-11-01T01:30:00-07:00'],
 ['America/Los_Angeles','2026-03-08 02:30:00','2026-03-08T03:30:00-07:00'],
 ['America/Los_Angeles','2026-11-01 03:00:00','2026-11-01T03:00:00-08:00'],
 ['America/Los_Angeles','2026-03-08 03:00:00','2026-03-08T03:00:00-07:00']]) {
 test('device local clock to absolute time: '+zone+' '+text,()=>{
  const {main}=setup(zone), ts=Date.parse(iso)/1000;
  assert.equal(main.datatime(text),ts); assert.equal(main.resolveUploadTime(text),ts);
  assert.equal(main.resolveUploadTime(ts),ts); assert.equal(main.resolveUploadTime(ts*1000),ts);
  assert.equal(main.resolveUploadTime(iso),ts);
  if(!text.includes('03-08 02:30')) assert.equal(main.formatTimestampKey(ts),text);
 });
}
test('native zone is honored even when WebView Date retains its old timezone',()=>{
 const h=setup('Asia/Shanghai','America/Los_Angeles');
 assert.equal(h.main.datatime(sample),expected);
 assert.equal(h.c.formatMeasurementTime(expected,h.c.measurementClock()),sample);
});
test('invalid dates do not silently overflow; missing measurement time uses current absolute clock',()=>{
 const {main}=setup();
 assert.ok(Number.isNaN(main.datatime('2026-02-30 10:00:00')));
 assert.ok(Number.isNaN(main.datatime('nonsense')));
 const before=Math.floor(Date.now()/1000); assert.ok(main.resolveUploadTime('')>=before);
});
test('card dates use local day for seconds, milliseconds, ISO, and server Beijing strings',()=>{
 const {main}=setup(); const ts=Date.parse('2026-11-28T01:05:02Z')/1000;
 for(const value of [ts,ts*1000,'2026-11-28T01:05:02Z','2026-11-28 09:05:02']) assert.equal(main.formatDate(value),'11/27');
 assert.equal(main.formatDate('2026-11-28'),'11/28'); assert.equal(main.formatDate(''),'-/-');
});
test('Chinese card dates are unchanged',()=>{
 const {main}=setup('Asia/Shanghai');
 for(const value of [expected,expected*1000,'2026-11-28 09:05:02']) assert.equal(main.formatDate(value),'11/28');
});
const row=(date,details,sn='watch')=>({dateTime:date,deviceSn:sn,modelName:'BPW6',object:{summary:{highPressureAvg:999,lowPressureAvg:999,heartrateAvg:999},details}});
const point=(iso,high=120)=>({timestamp:String(Date.parse(iso)/1000),time:iso.slice(11,19),highPressure:high,lowPressure:80,heartrate:70});
test('query range is translated to server zone; midnight split and same-device day merge follow phone time',()=>{
 const {c}=setup(); let result;
 const original={url:'/prod-api/device_app/query_log_v2',data:{startTime:'2026-11-27 00:00:00',endTime:'2026-11-27 23:59:59',deviceSn:['watch'],slaveList:[{register:'highPressure'}]},success:r=>result=r};
 const options=c.measurementRequestOptions(original);
 assert.equal(options.data.startTime,'2026-11-27 16:00:00');assert.equal(options.data.endTime,'2026-11-28 15:59:59');
 assert.equal(original.data.startTime,'2026-11-27 00:00:00');assert.equal(options.data.slaveList,original.data.slaveList);
 const rows=[row('2026-11-27',[point('2026-11-27T17:00:00+08:00',110)]),row('2026-11-28',[point('2026-11-28T09:05:02+08:00',130)])];
 const untouched=JSON.stringify(rows);
 options.success({statusCode:200,data:{code:200,data:rows}});
 assert.equal(result.data.data.length,1);
 const group=result.data.data[0]; assert.equal(group.dateTime,'2026-11-27');assert.equal(group.object.details.length,2);
 assert.equal(group.object.details[0].time,'17:05:02');assert.equal(group.object.summary.highPressureAvg,120);
 assert.equal(group.object.details[0].timestamp,rows[1].object.details[0].timestamp,'delete key unchanged');
 assert.equal(JSON.stringify(rows),untouched,'server response not mutated');
});
test('report POST preserves API range and response while ordinary history still follows phone time',async()=>{
 const {c,calls}=setup();
 c.healthPressureRequestScope=()=>null;c.observeHealthPressureSuccess=()=>{};
 vm.runInContext(read('pages/api/request.js').replace(imports,'').replace(/\bexport /g,'')+'\nglobalThis.post=postRequest;',c);
 const data={startTime:'2026-11-27 00:00:00',endTime:'2026-11-27 23:59:59'},header={Authorization:'test'};
 const report=c.post('/prod-api/device_app/query_log_v2',data,header,{preserveServerTime:true});
 const history=c.post('/prod-api/device_app/query_log_v2',data,header);
 assert.equal(calls[0].data,data);assert.equal(calls[0].header,header);
 assert.equal(calls[0].preserveServerTime,undefined,'local option must not be sent to the API');
 assert.equal(calls[1].data.startTime,'2026-11-27 16:00:00');
 assert.equal(calls[1].data.endTime,'2026-11-28 15:59:59');
 const body={code:200,data:[row('2026-11-28',[point('2026-11-28T09:05:02+08:00')])]};
 calls.forEach(call=>call.success({statusCode:200,data:body}));
 assert.equal(await report,body,'report response, summaries and dates remain untouched');
 assert.equal((await history).data[0].dateTime,'2026-11-27','history retains its local-day behavior');
});

test('different devices stay separate, and one Beijing day can become two local days',()=>{
 const {c}=setup(); const a=point('2026-11-28T01:00:00+08:00'),b=point('2026-11-28T20:00:00+08:00');
 const rows=c.localizeMeasurementHistory([row('2026-11-28',[a,b]),row('2026-11-28',[a],'other')]);
 assert.equal(rows.length,3);assert.equal(rows.filter(r=>r.dateTime==='2026-11-27').length,2);
 assert.equal(rows.reduce((n,r)=>n+r.object.details.length,0),3);
});
test('same range covers 23-hour and 25-hour DST days, including fractional-hour zones',()=>{
 const {c}=setup(); const convert=(start,end)=>c.measurementRequestOptions({url:'/prod-api/device_app/query_log_v2',data:{startTime:start+' 00:00:00',endTime:end+' 23:59:59'}}).data;
 let d=convert('2026-03-08','2026-03-08'); assert.equal(d.startTime,'2026-03-08 16:00:00'); assert.equal(d.endTime,'2026-03-09 14:59:59');
 d=convert('2026-11-01','2026-11-01'); assert.equal(d.startTime,'2026-11-01 15:00:00');assert.equal(d.endTime,'2026-11-02 15:59:59');
});
test('domestic history and unrelated endpoints keep original options and responses',()=>{
 let h=setup('Asia/Shanghai');const options={url:'/prod-api/device_app/query_log_v2',data:{startTime:sample}};
 assert.equal(h.c.measurementRequestOptions(options),options);
 h=setup();for(const path of ['/prod-api/jakoblife/fat_scale','/prod-api/device_app/batch_del_data_log','/prod-api/device_app/get_retVarList']) {
  const o={url:path,data:{time:expected,startTime:sample}};assert.equal(h.c.measurementRequestOptions(o),o);
 }
});
test('query errors are forwarded unchanged',()=>{
 const {c}=setup();let result;const r={statusCode:500,data:{code:500,msg:'failed'}};
 c.measurementRequestOptions({url:'/prod-api/device_app/query_log_v2',data:{},success:x=>result=x}).success(r);assert.equal(result,r);
});
test('converted history preserves time for upload deduplication and does not match unrelated Beijing clock',()=>{
 const {c,main}=setup();
 main.boolserverData={data:c.localizeMeasurementHistory([row('2026-11-28',[point('2026-11-28T09:05:02+08:00')])])};
 const times=main.getExistingBloodPressureTimeSet();assert.ok(times.has(String(expected)));assert.ok(times.has(sample));
 assert.ok(!times.has(String(expected-16*3600)));
 assert.equal(main.getExistingHeartRateMap().get(String(expected)),70);
 const keys=main.getBpw6SlotMatchKeys(main.formatTimestampKey(expected),expected);assert.ok(keys.includes(String(expected)));
});
test('medication report consumes converted day and absolute instant together',()=>{
 const {c}=setup();
 vm.runInContext(read('pages/tabBar/main/Reminders/api/medicationEffectTrend.js').replace(imports,'').split('// 按提醒时间')[0].replace(/\bexport /g,''),c);
 vm.runInContext(read('pages/tabBar/main/Reminders/api/medicationAnalysisV3.js').replace(imports,'').split('function statistics(')[0].replace(/\bexport /g,''),c);
 const rows=c.localizeMeasurementHistory([row('2026-11-28',[point('2026-11-28T09:05:02+08:00')])]);
 const result=c.normalizeAnalysisReadings(rows,expected*1000+1000);
 assert.equal(result.readings[0].at,expected*1000);assert.equal(result.readings[0].date,'2026-11-27');assert.equal(result.readings[0].time,'17:05:02');assert.equal(result.readings[0].timezone,'America/Los_Angeles');
});
for(const name of ['Watch_Historical_data','jakoblife_fat_scale22'])for(const zone of ['America/Los_Angeles','Asia/Shanghai'])test(name+' preserves the measured instant when replayed in '+zone,async()=>{
 const {main,method,c}=setup(zone); const requests=[];
 main.$refs={measurementTimezoneConfirm:{request:async()=> 'America/Los_Angeles'}};
 c.recordDeviceClock('mac',expected-86400,'America/Los_Angeles');
 Object.assign(main,{isValidBpw1HeartRate:n=>n>0,isBpw1HistorySyncing:()=>false,UTCdatatime:()=>({timestampSec:expected+86400}),getTimeAllJSON:()=>({YMDHMS:'2026-11-28 17:05:02'}),$url_APP_IP:'',$url_jakoblife_fat_scale:'/prod-api/jakoblife/fat_scale',$post:(url,data)=>{requests.push(data);return Promise.resolve({code:400});}});
 await method(name).call(main,'mac',120,80,70,'sn',expected);
 assert.equal(requests[0].time,expected);assert.equal(requests[0].measurementTs,expected);assert.equal(requests[0].measurementTimezone,'America/Los_Angeles');assert.equal(requests[0].slaveData.highPressure,120);assert.equal(requests[0].slaveData.heartrate,70);
});
test('history export callback wrappers are connected and normal requests use the same adapter',()=>{
 for(const file of ['pages/tabBar/tendency/Historical_record.vue','pages/tabBar/tendency/yulan.vue']) {
  const source=read(file);assert.ok(!/uni\.request\(\{\s*url: that\.\$url_APP_IP \+ that\.\$url_query_log_v2/.test(source));assert.ok(source.includes('requestMeasurementHistory({'));
 }
 assert.ok(read('pages/api/request.js').includes('uni.request(measurementRequestOptions({'));
});

for(const kind of ['Bp','Hr'])for(const hasTimestamp of [true,false])test('BPW6 '+kind+' history pipeline keeps original measurement instant and dedup: '+hasTimestamp,async()=>{
 const {main,method,c}=setup(),sent=[],requests=[];
 c.recordDeviceClock('sn',expected-86400,'America/Los_Angeles');
 Object.assign(main,{ensureBpw6ServerHistoryLoaded:async()=>{},hydrateBpw6UploadedHrSlots(){},persistBpw6UploadedHrSlots(){},isBpw6LiveBpUploadWindow:()=>true,noteOfflineHistoryBpNeedUpload(){},isBpw6BpSlotUploaded:()=>false,isBpw6SlotInServerSet:(set,key)=>set.has(key),markBpw6BpSlotUploaded(){},markBpw6HrSlotUploaded(){},
  isValidBpw1HeartRate:n=>n>0,scheduleHomeRefreshAfterHistoryUpload(){},$url_APP_IP:'api',$url_jakoblife_fat_scale:'/upload',
  $post:async(url,data)=>{requests.push(data);return {code:200};},
  Watch_Historical_data:async(...args)=>{sent.push(args);return method('Watch_Historical_data').apply(main,args);}});
 for(const name of ['getBpw6HrSlotKey','findExistingBpw6HrAtSlot'])main[name]=method(name);
 const make=()=>({dateTimeKey:sample,timestamp:hasTimestamp?expected:null,heartRate:70,highPressure:120,lowPressure:80});
 main['bpw6'+kind+'Buffer']=[make()];
 await method('uploadBPW6'+kind+'HistoryWithDeduplication').call(main,'mac','sn');
 assert.equal(sent.length,1);assert.equal(sent[0][5],hasTimestamp?expected:sample);assert.equal(sent[0][3],70);
 main.boolserverData={data:c.localizeMeasurementHistory([row('2026-11-28',[point('2026-11-28T09:05:02+08:00')],'sn')])};
 main['bpw6'+kind+'Buffer']=[make()];
 await method('uploadBPW6'+kind+'HistoryWithDeduplication').call(main,'mac','sn');assert.equal(requests.length,1);
 assert.equal(requests[0].time,expected);assert.equal(requests[0].measurementTs,expected);
 assert.equal(requests[0].measurementTimezone,'America/Los_Angeles');
});
test('the shared request module converts history without changing headers, failure behavior or other request data',async()=>{
 const {c,calls}=setup();c.healthPressureRequestScope=()=>null;c.observeHealthPressureSuccess=()=>{};
 vm.runInContext(read('pages/api/request.js').replace(imports,'').replace(/\bexport /g,''),c);
 const headers={Authorization:'test'},data={startTime:'2026-11-27 00:00:00',endTime:'2026-11-27 23:59:59'};
 const promise=vm.runInContext('postRequest',c)('/prod-api/device_app/query_log_v2',data,headers);
 assert.equal(calls[0].header,headers);assert.equal(calls[0].data.startTime,'2026-11-27 16:00:00');
 calls[0].success({statusCode:200,data:{code:200,data:[row('2026-11-28',[point('2026-11-28T09:05:02+08:00'),point('2026-11-28T17:00:00+08:00')])]}});
 const result=await promise;assert.equal(result.data.length,1);assert.equal(result.data[0].dateTime,'2026-11-27');assert.equal(result.data[0].object.details.length,1,'exclude readings outside requested local day');
});
test('a request retains its timezone if the phone changes zones before the response arrives',()=>{
 const {c}=setup();let result;
 const options=c.measurementRequestOptions({url:'/prod-api/device_app/query_log_v2',data:{},success:r=>result=r});
 process.env.TZ='Asia/Shanghai';options.success({data:{code:200,data:[row('2026-11-28',[point('2026-11-28T09:05:02+08:00')])]}});
 assert.equal(result.data.data[0].dateTime,'2026-11-27');assert.equal(result.data.data[0].object.details[0].time,'17:05:02');
});

for (const [zone,day,start,end] of [
 ['America/Los_Angeles','2026-11-27','2026-11-27 16:00:00','2026-11-28 15:59:59'],
 ['America/Los_Angeles','2026-03-08','2026-03-08 16:00:00','2026-03-09 14:59:59'],
 ['America/Los_Angeles','2026-11-01','2026-11-01 15:00:00','2026-11-02 15:59:59'],
 ['Asia/Kathmandu','2026-11-27','2026-11-27 02:15:00','2026-11-28 02:14:59'],
 ['Pacific/Kiritimati','2026-11-27','2026-11-26 18:00:00','2026-11-27 17:59:59']
]) test('date-only history export includes the whole local day: '+zone+' '+day,()=>{
 const {c}=setup(zone);let result;
 const original={url:'/prod-api/device_app/query_log_v2',data:{startTime:day,endTime:day},success:r=>result=r};
 const options=c.measurementRequestOptions(original);
 assert.equal(options.data.startTime,start);assert.equal(options.data.endTime,end);
 const a=Date.parse(start.replace(' ','T')+'+08:00'),b=Date.parse(end.replace(' ','T')+'+08:00');
 options.success({data:{code:200,data:[row(day,[point(new Date(a-1000).toISOString()),point(new Date(a).toISOString()),point(new Date(b).toISOString()),point(new Date(b+1000).toISOString())])]}});
 assert.equal(result.data.data.length,1);assert.equal(result.data.data[0].dateTime,day);
 assert.deepEqual(Array.from(result.data.data[0].object.details,d=>d.time),['23:59:59','00:00:00']);
 assert.equal(original.data.startTime,day);assert.equal(original.data.endTime,day);
});
test('domestic date-only exports keep their original date parameters',()=>{
 const {c}=setup('Asia/Shanghai');const options={url:'/prod-api/device_app/query_log_v2',data:{startTime:'2026-11-27',endTime:'2026-11-27'}};
 assert.equal(c.measurementRequestOptions(options),options);
});

test('an explicit ISO offset is retained even when the phone is in another zone',()=>{
 const {main}=setup('America/Los_Angeles');
 assert.equal(main.resolveUploadTime('2026-11-27T17:05:02+08:00'),1795770302);
});
