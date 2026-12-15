const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../pages/tabBar/main/Main.vue'),'utf8');
const tick=()=>new Promise(setImmediate);
function method(name,c){const start=source.search(new RegExp('^\\t{3}(?:async )?'+name+'\\(','m'));assert(start>=0);const end=source.indexOf('\n\t\t\t},',start)+6;return vm.runInContext('({'+source.slice(start,end)+'})',c)[name]}
test('continuous successful uploads refresh within one second and stop at account changes',async()=>{
 let now=0,id=0,user='u';const timers=new Map(),refresh=[];
 const c=vm.createContext({uni:{getStorageSync:()=>user},setTimeout(fn,ms){timers.set(++id,{fn,at:now+ms});return id},clearTimeout(n){timers.delete(n)}});
 const p={$url_APP_IP:'api',get_device_info:sn=>refresh.push([now,sn])},schedule=method('scheduleHomeRefreshAfterHistoryUpload',c);
 async function advance(to){for(;;){const e=[...timers.entries()].sort((a,b)=>a[1].at-b[1].at)[0];if(!e||e[1].at>to)break;timers.delete(e[0]);now=e[1].at;e[1].fn();await tick()}now=to}
 for(let i=0;i<50;i++){await advance(i*500);schedule.call(p,'sn')}
 assert.equal(refresh[0][0],1000);assert.ok(refresh.length>=24);
 user='other';const before=refresh.length;await advance(26000);assert.equal(refresh.length,before);
});
test('BP and HR share an in-flight dedup query; completed results and other accounts are not reused',async()=>{
 let user='u',calls=0,release;const c=vm.createContext({console,uni:{getStorageSync:()=>user}});
 const p={$url_APP_IP:'api',queryBloodPressureData:()=>{calls++;return new Promise(r=>release=r)}};
 const ensure=method('ensureBpw6ServerHistoryLoaded',c),a=ensure.call(p,'sn'),b=ensure.call(p,'sn');
 assert.equal(a,b);assert.equal(calls,1);release({code:200});await a;
 const next=ensure.call(p,'sn');assert.equal(calls,2);release({code:200});await next;
 const old=ensure.call(p,'sn'),releaseOld=release;user='other';const other=ensure.call(p,'sn');assert.equal(calls,4);
 releaseOld({code:200});release({code:200});await Promise.all([old,other]);
});
test('live HR takes the next serial request and replaces a queued older value in the same slot',async()=>{
 let release;const sent=[];const c=vm.createContext({console:{log(){},warn(){}},setTimeout:f=>f(),uni:{getStorageSync:()=>''},createMeasurementTimeBatch:()=>({parse:Number,format:String})});
 const p={bpw6HrBuffer:[{dateTimeKey:'1',timestamp:1,heartRate:70},{dateTimeKey:'2',timestamp:2,heartRate:71},{dateTimeKey:'3',timestamp:3,heartRate:72}],
 ensureBpw6ServerHistoryLoaded:async()=>true,buildHistoryDedupLookup:async()=>new Map(),hydrateBpw6UploadedHrSlots(){},normalizeDateTimeKey:x=>x,
 datatime:Number,getBpw6HrSlotKey:x=>x,findExistingBpw6HrAtSlot:()=>undefined,getBpw6SlotMatchKeys:x=>[x],persistBpw6UploadedHrSlots(){},
 Watch_Historical_data:async(id,sys,dia,hr)=>{sent.push(hr);if(sent.length===1)await new Promise(r=>release=r);return {code:200}}};
 const upload=method('uploadBPW6HrHistoryWithDeduplication',c),job=upload.call(p,'mac','sn');await tick();
 await upload.call(p,'mac','sn',[{dateTimeKey:'3',timestamp:3,heartRate:85,liveMeasurement:{time:3}}]);
 assert.deepEqual(sent,[70]);release();await job;
 assert.deepEqual(sent,[70,85,71]);assert.equal(p.bpw6HrHistoryUploadBusy,false);
});
test('home loads layout and device info concurrently, then reuses layout on later uploads',async()=>{
 const calls=[],pending=[];const storage=new Map([['userid','u'],['token','t']]);
 const c=vm.createContext({console,isBPReaderDeviceSn:()=>false,uni:{getStorageSync:k=>storage.get(k)||'',setStorageSync:(k,v)=>storage.set(k,v)}});
 const p={$url_APP_IP:'api',$url_get_device_info:'/info',currentIndex:0,list:[],
 $get:url=>{calls.push(url);return new Promise(r=>pending.push(r))},$post:async url=>{calls.push(url);return {code:200,data:{deviceTypeId:'13'}}},list_recipe(){calls.push('values')}};
 p.cardlist1=method('cardlist1',c);const refresh=method('get_device_info',c);refresh.call(p,'sn');await tick();
 assert.deepEqual(calls,['api/prod-api/device/data/list','api/info']);pending.shift()({code:200,total:0});await tick();
 assert.equal(calls.at(-1),'values');refresh.call(p,'sn',{reuseLayout:true});await tick();
 assert.equal(calls.filter(x=>x.endsWith('/list')).length,1);assert.equal(calls.filter(x=>x==='values').length,2);
 refresh.call(p,'sn');await tick();assert.equal(calls.filter(x=>x.endsWith('/list')).length,2);pending.shift()({code:200,total:0});await tick();
});


test('slow home refreshes coalesce pending uploads without overlapping requests',async()=>{
 const timers=[],requests=[];const c=vm.createContext({console,uni:{getStorageSync:()=> 'u'},setTimeout:f=>{timers.push(f);return timers.length},clearTimeout(){}});
 const p={$url_APP_IP:'api',get_device_info:()=>new Promise(resolve=>requests.push(resolve))};
 p.scheduleHomeRefreshAfterHistoryUpload=method('scheduleHomeRefreshAfterHistoryUpload',c);
 p.scheduleHomeRefreshAfterHistoryUpload('sn');timers.shift()();await tick();
 for(let i=0;i<100;i++)p.scheduleHomeRefreshAfterHistoryUpload('sn');
 assert.equal(requests.length,1);assert.equal(timers.length,0);
 requests.shift()();await tick();assert.equal(timers.length,1);timers.shift()();await tick();
 assert.equal(requests.length,1);requests.shift()();await tick();assert.equal(timers.length,0);
});
