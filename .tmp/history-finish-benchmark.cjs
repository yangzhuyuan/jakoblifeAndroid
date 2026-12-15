const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('node:assert/strict'),{performance}=require('perf_hooks');
const backup=fs.readFileSync('.tmp/history-finish-latency-backup.txt','utf8');
const strip=s=>s.replace(/^import[\s\S]*?from\s+['"][^'"]+['"]\s*;?\r?\n/gm,'').replace(/\bexport /g,'');
const read=(file,old)=>fs.readFileSync(old?path.join(backup,path.basename(file)):file,'utf8');
function history(old){
 const c=vm.createContext({Date,Intl,console});
 vm.runInContext(strip(fs.readFileSync('pages/api/unitls/measurementTime.js','utf8')),c);
 vm.runInContext(strip(read('pages/api/unitls/measurementTimezoneConfirmation.js',old)),c);
 let parses=0;const parse=c.measurementTimestamp;c.measurementTimestamp=x=>{parses++;return parse(x)};
 const base=1796000000,response={code:200,data:[{deviceSn:'watch',object:{details:Array.from({length:5000},(_,i)=>({timestamp:base+i*60,heartrate:70}))}}]};
 const start=performance.now(),server=old?response:c.prepareMeasurementHistory(response);
 const results=Array.from({length:500},(_,i)=>c.historyMeasurementExists({deviceSn:'watch',slaveData:{heartrate:70}},{time:base+(4500+i)*60},server.data));
 const elapsedMs=Math.round(performance.now()-start);
 const Vue=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.runtime.common.js');
 const renderStart=performance.now(),page=new Vue({data:{server}}),observeMs=Math.round(performance.now()-renderStart);
 assert.equal(!!page.server.__ob__,old);
 return {parses,elapsedMs,observeMs,results};
}
const before=history(true),after=history(false);assert.deepEqual(before.results,after.results);
console.log(JSON.stringify({case:'500 dedup checks against 5000 measurements, including index preparation',before:{parseCalls:before.parses,elapsedMs:before.elapsedMs,vueObserveMs:before.observeMs},after:{parseCalls:after.parses,elapsedMs:after.elapsedMs,vueObserveMs:after.observeMs},sameResults:true}));
function schedule(old,offset){
 let reads=0;const c=vm.createContext({Date,APP_IP_CN:'',uni:{$on(){}},keepAliveManager:{},console:{log(){},warn(){}},
 getDeviceTimezoneOffsetMinutes:()=>{reads++;return offset},getLocalTimeAllJSON:date=>({YMD:new Date(date.getTime()+offset*60000).toISOString().slice(0,10)})});
 vm.runInContext(strip(read('pages/api/qxBleAlignedSchedule.js',old)),c);
 return {c,reads:()=>reads};
}
let combinations=0;
for(const offset of [480,-480,-420,345]) {
 const old=schedule(true,offset),next=schedule(false,offset);
 for(const time of ['00:00:00','05:59:59','07:59:59','08:00:00','13:11:00','22:59:00','23:01:00'])
 for(const [start,end]of [['08:00','23:00'],['08:34','18:52'],['21:30','06:00']])for(const interval of [10,30,60,120]) {
   const now=new Date(Date.parse('2026-12-01T'+time+'Z')-offset*60000);
   assert.equal(next.c.getNextAlignedSlotDate(now,start,end,interval)?.getTime(),old.c.getNextAlignedSlotDate(now,start,end,interval)?.getTime());combinations++;
 }
}
const old=schedule(true,480),next=schedule(false,480),now=new Date('2026-12-01T14:59:00Z');
assert.equal(old.c.getNextAlignedSlotDate(now,'08:00','23:00',10).getTime(),next.c.getNextAlignedSlotDate(now,'08:00','23:00',10).getTime());
console.log(JSON.stringify({case:'restore 10-minute schedule at local 22:59',nativeOffsetReadsBefore:old.reads(),nativeOffsetReadsAfter:next.reads(),sameNextSlot:true,differentialCases:combinations}));
