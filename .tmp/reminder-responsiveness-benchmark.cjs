const fs=require('fs'),vm=require('vm'),path=require('path'),assert=require('node:assert/strict'),{performance}=require('perf_hooks');
const backup=fs.readFileSync('.tmp/reminder-responsiveness-backup.txt','utf8');
const read=(file,old)=>fs.readFileSync(old&&fs.existsSync(path.join(backup,path.basename(file)))?path.join(backup,path.basename(file)):file,'utf8');
const strip=s=>s.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
function measurements(old){
 let nativeReads=0;const c=vm.createContext({Date,Intl,getDeviceTimeZone:()=>{nativeReads++;return 'Asia/Shanghai';},getDeviceTimezoneOffsetMinutes:()=>480});
 vm.runInContext(strip(read('pages/api/unitls/measurementTime.js',old)),c);
 const source=read('pages/tabBar/main/Main.vue',old),page={};
 for(const name of ['normalizeDateTimeKey','normalizeUnixTimestamp','datatime','formatTimestampKey','formatPhoneLocalTimestampKey','parseLocalDateTimeToUnix','getExistingBloodPressureTimeSet','getExistingHeartRateMap']){
   const start=source.search(new RegExp('^\\t{3}(?:async )?'+name+'\\(','m')),end=source.indexOf('\n\t\t\t},',start)+6;
   page[name]=vm.runInContext('({'+source.slice(start,end)+'})',c)[name];
 }
 const details=Array.from({length:500},(_,i)=>({timestamp:1795996800+i*60,time:new Date((1795996800+i*60+8*3600)*1000).toISOString().slice(11,19),highPressure:120,lowPressure:80,heartrate:70+i%10}));
 page.boolserverData={data:[{dateTime:'2026-11-30',object:{details}}]};
 const begin=performance.now(),bp=page.getExistingBloodPressureTimeSet(),hr=page.getExistingHeartRateMap();
 return {nativeReads,elapsedMs:Math.round(performance.now()-begin),bp:[...bp],hr:JSON.parse(JSON.stringify([...hr]))};
}
const before=measurements(true),after=measurements(false);assert.deepEqual(after.bp,before.bp);assert.deepEqual(after.hr,before.hr);
console.log(JSON.stringify({case:'500 server readings: BP+HR dedup maps',before:{nativeReads:before.nativeReads,elapsedMs:before.elapsedMs},after:{nativeReads:after.nativeReads,elapsedMs:after.elapsedMs},sameKeysAndValues:true}));
function reports(old,input){
 let conversions=0;function Format(...args){const fmt=new Intl.DateTimeFormat(...args);return {formatToParts:(...values)=>{conversions++;return fmt.formatToParts(...values);},resolvedOptions:()=>fmt.resolvedOptions()};}
 const c=vm.createContext({Date,Intl:{DateTimeFormat:Format},getDeviceTimeZone:()=> 'Asia/Shanghai',getDeviceTimezoneOffsetMinutes:()=>480});
 for(const name of ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'])vm.runInContext(strip(read('pages/tabBar/main/Reminders/api/'+name+'.js',old)),c);
 const start=performance.now(),output=c.buildMedicationReportV5(input);return {elapsedMs:Math.round(performance.now()-start),conversions,output:JSON.parse(JSON.stringify(output))};
}
const base=Date.parse('2026-12-01T04:00:00Z'),item={id:'med',enabled:true,times:['13:20'],weekdays:[1,2,3,4,5,6,7]};
const input={now:base+8*3600000,days:7,calendarWeek:true,displayTimezone:'Asia/Shanghai',
 plan:{medicationStatus:'taking',reminders:[item],versions:[{id:'v',startedAt:'2026-11-01T00:00:00Z',timezone:'Asia/Shanghai',medicationStatus:'taking',items:[item]}]},
 history:Array.from({length:200},(_,i)=>({id:String(i),kind:'medication',at:base+i*60000,recordedAt:base+i*60000,recordedTimeZone:'Asia/Shanghai',recordedOffsetMinutes:480,date:'2026-12-01',time:'13:20',action:'completed',itemIds:['med']})),
 rows:Array.from({length:200},(_,i)=>({deviceSn:'cuff',source:'cuff',timestamp:(base+i*60000)/1000,sbp:120,dbp:75}))};
const reportBefore=reports(true,input),reportAfter=reports(false,input);assert.deepEqual(reportAfter.output,reportBefore.output);
console.log(JSON.stringify({case:'200 readings + 200 history events: full report',before:{elapsedMs:reportBefore.elapsedMs,conversions:reportBefore.conversions},after:{elapsedMs:reportAfter.elapsedMs,conversions:reportAfter.conversions},sameFullReport:true}));
for(const zone of ['Asia/Shanghai','America/Los_Angeles','Asia/Kathmandu'])for(const days of [1,3,7]){
 const fixture={...input,days,displayTimezone:zone,history:input.history.slice(0,12)};assert.deepEqual(reports(false,fixture).output,reports(true,fixture).output);
}
console.log('Full-report differential check: 9 day/timezone combinations identical.');
