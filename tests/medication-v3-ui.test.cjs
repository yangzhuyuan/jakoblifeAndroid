const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'../pages/tabBar/main/Reminders');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const messages=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../pages/api/language.js'),'utf8').replace('export default','(')+')');
const plain=value=>JSON.parse(JSON.stringify(value));
const reportNow=new Date(2026,10,18,16,26,29,470).getTime();
class ReportDate extends Date {constructor(...args){super(...(args.length?args:[reportNow]));}static now(){return reportNow;}}
const localReminderDate=date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
const analysis=vm.runInNewContext(['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5','medicationReminderObservation','medicationSevenDayReport'].map(name=>read('api/'+name+'.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n')+';({buildMedicationReportV5,buildMedicationObservationAssessment,normalizeAnalysisReadings,buildReminderObservation,reminderPhoneDate,buildMedicationSevenDayAssessments,buildMedicationSevenDayReport})',
  {Date:ReportDate,Intl,localReminderDate,getDeviceTimeZone:()=>Intl.DateTimeFormat().resolvedOptions().timeZone});
function component(name,extra={}){return vm.runInNewContext(read('components/'+name+'.vue').split('<script>')[1].split('</script>')[0].replace(/import[\s\S]*?from ['"][^'"]+['"]/g,'').replace('export default','component='),{console,Date,...extra});}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setupReport(){
  const memory=new Map([['token','t'],['userid','u']]);const state={requests:[],clipboard:[],builds:[],events:[],bpReads:0,bpSettings:{enabled:false,reminders:[]},plan:{medicationStatus:'unknown',reminders:[],versions:[]},history:[],bpHistory:[]};
  const listeners=new Map();const uni={getStorageSync:k=>memory.get(k),setClipboardData:o=>state.clipboard.push(o.data),$on:(key,fn)=>listeners.set(key,fn),$off:(key,fn)=>{if(listeners.get(key)===fn)listeners.delete(key);}};
  const mod=component('MedicationReportV3',{uni,Date:ReportDate,MedicationObservationAssessment:{},MedicationSevenDayReport:{},buildMedicationSevenDayAssessments:analysis.buildMedicationSevenDayAssessments,buildMedicationObservationAssessment:analysis.buildMedicationObservationAssessment,
    getDeviceTimeZone:()=>state.phoneZone||Intl.DateTimeFormat().resolvedOptions().timeZone,
    HEALTH_REMINDERS_CHANGED:'HEALTH_REMINDERS_CHANGED',HEALTH_REMINDER_TIMEZONE_CHANGED:'HEALTH_REMINDER_TIMEZONE_CHANGED',reminderPhoneDate:at=>state.phoneDate||analysis.reminderPhoneDate(at),localReminderDate,normalizeAnalysisReadings:analysis.normalizeAnalysisReadings,buildReminderObservation:analysis.buildReminderObservation,
    createMedicationReminderStore:()=>({loadPlan:async()=>{state.planReads=(state.planReads||0)+1;if(state.waitPlan)await state.waitPlan;return state.plan;}}),
    createHealthReminderStore:()=>({loadMedicationReportHistory:async()=>{state.historyReads=(state.historyReads||0)+1;if(state.waitHistory)await state.waitHistory;return state.history;},
      loadBloodPressureReportHistory:async()=>{state.bpHistoryReads=(state.bpHistoryReads||0)+1;if(state.waitBPHistory)await state.waitBPHistory;if(state.failBPHistory)throw Error('BP confirmation read failed');return state.bpHistory;},
      loadBloodPressure:async()=>{state.bpReads++;if(state.waitBP)await state.waitBP;if(state.failBP)throw Error('reminder read failed');return state.bpSettings;}}),
    buildMedicationReportV5:input=>{state.builds.push(input);return analysis.buildMedicationReportV5(input);}});
  const page={enabled:true,days:7,$emit:(...args)=>state.events.push(args),$url_APP_IP:'test',$url_query_log_v2:'/query',$t:key=>messages['en-US'][key]||key,$get:async()=>{},$post:async(url,data)=>{state.requests.push({url,data});if(state.waitPressure)await state.waitPressure;return {code:state.fail?500:200,data:state.rows||[{dateTime:'2026-11-16',object:{details:[{time:'08:00',highPressure:130,lowPressure:80}]}}]};}};
  Object.assign(page,mod.data());for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
  for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page),configurable:true});
  return {page,mod,state,memory,listeners};
}

test('report reads independent histories while the plan loads and starts BP before medication history completes',async()=>{
  const h=setupReport();let releasePlan,releaseHistory;
  h.state.waitPlan=new Promise(resolve=>releasePlan=resolve);
  h.state.waitHistory=new Promise(resolve=>releaseHistory=resolve);
  const pending=h.page.loadReport();await flush();
  assert.equal(h.state.planReads,1);assert.equal(h.state.historyReads,1);
  assert.equal(h.state.bpHistoryReads,1);assert.equal(h.state.bpReads,1);
  assert.equal(h.state.requests.length,0);
  releasePlan();await flush();
  assert.equal(h.state.requests.length,1);assert.equal(h.page.report,null);
  releaseHistory();await pending;assert.ok(h.page.report);assert.equal(h.page.failed,false);
});

test('the first report reuses its saved parent plan but subsequent refreshes read the current plan',async()=>{
  const h=setupReport(),saved=plain(h.state.plan);let snapshot=saved;
  h.page.takeSavedPlan=()=>{const value=snapshot;snapshot=null;return value;};
  await h.page.loadReport();assert.equal(h.state.planReads||0,0);
  assert.equal(h.state.builds[0].plan,saved);
  h.state.plan={...h.state.plan,target:{sbp:130,dbp:80}};
  await h.page.loadReport();assert.equal(h.state.planReads,1);
  assert.equal(h.state.builds.at(-1).plan,h.state.plan);
});

test('a disabled report discards its initial snapshot before a later enable',async()=>{
  const h=setupReport();let snapshot=plain(h.state.plan);
  h.page.takeSavedPlan=()=>{const value=snapshot;snapshot=null;return value;};
  h.page.enabled=false;await h.page.loadReport();
  assert.equal(snapshot,null);assert.equal(h.state.historyReads||0,0);
  h.page.enabled=true;await h.page.loadReport();assert.equal(h.state.planReads,1);
});

test('BP confirmations ready before pressure produce one report build with confirmation data',async()=>{
  const h=setupReport();let release;
  h.state.bpHistory=[{kind:'bp',date:'2026-11-18',time:'10:00',at:reportNow-1000,itemIds:['bp'],action:'completed'}];
  h.state.waitPressure=new Promise(resolve=>release=resolve);
  const pending=h.page.loadReport();await flush();release();await pending;
  assert.equal(h.state.builds.length,1);
  assert.equal(h.page.report.observation_assessment.bpHistoryStatus,'ready');
  assert.equal(h.page.report.observation_assessment.bpConfirmedCount,1);
  h.page.exportReport();assert.deepEqual(JSON.parse(h.state.clipboard[0]).input.bpHistory,h.state.bpHistory);
});

test('optional history and settings failures are handled even while the required plan is pending',async()=>{
  const h=setupReport();let release;
  h.state.failBPHistory=true;h.state.failBP=true;
  h.state.waitPlan=new Promise(resolve=>release=resolve);
  const pending=h.page.loadReport();await flush();release();await pending;
  assert.equal(h.page.failed,false);assert.equal(h.page.observationFailed,true);
  assert.equal(h.page.report.observation_assessment.bpHistoryStatus,'failed');
});

function historicalReportFixture(h) {
  const item={id:'med',name:'A',dose:'1 mg',enabled:true,times:['13:20'],weekdays:[1,2,3,4,5,6,7]};
  const local=time=>new Date('2026-11-18T'+time).getTime(),changed=new Date(local('16:00:00')).toISOString();
  h.page.days=1;
  h.state.plan={medicationStatus:'taking',reminders:[],versions:[
    {id:'before-removal',startedAt:new Date(2026,10,1).toISOString(),endedAt:changed,medicationStatus:'taking',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,items:[item]},
    {id:'after-removal',startedAt:changed,endedAt:null,medicationStatus:'taking',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,items:[]}
  ]};
  h.state.history=[{kind:'medication',date:'2026-11-18',time:'13:20',itemIds:['med'],action:'completed',at:local('13:20:00'),confirmedAt:local('13:20:00'),scheduledAt:local('13:20:00')}];
  h.state.rows=[{dateTime:'2026-11-18',deviceSn:'u',object:{details:[
    {time:'12:50:00',timestamp:String(local('12:50:00')/1000),highPressure:145,lowPressure:90},
    {time:'15:20:00',timestamp:String(local('15:20:00')/1000),highPressure:125,lowPressure:75}
  ]}}];
}

test('disabled tracking keeps an explicit read-only history entry without re-enabling reminders',async()=>{
  const h=setupReport();historicalReportFixture(h);h.page.enabled=false;
  const plan=plain(h.state.plan),history=plain(h.state.history);
  await h.page.loadReport();assert.equal(h.state.requests.length,0);
  await h.page.showHistory();assert.equal(h.page.enabled,false);assert.equal(h.page.historyVisible,true);
  assert.equal(h.page.selectedAssessment.groups[0].pairedDays,1);assert.equal(h.page.selectedAssessment.groups[0].postTargetRate,1);
  assert.deepEqual(plain(h.state.plan),plan);assert.deepEqual(plain(h.state.history),history);
  assert.ok(h.state.requests.every(request=>request.url==='test/query'));
  h.page.exportReport();assert.equal(JSON.parse(h.state.clipboard[0]).report.historical_observation_assessments.length,1);
});

test('deleting a reminder automatically shows its previous result and allows selecting the current empty plan',async()=>{
  const h=setupReport();historicalReportFixture(h);await h.page.loadReport();
  assert.equal(h.page.assessmentOptions.length,2);assert.equal(h.page.assessmentIndex,1);
  assert.equal(h.page.selectedAssessment.groups[0].postTargetRate,1);
  const requests=h.state.requests.length;
  h.page.selectAssessment({detail:{value:0}});assert.equal(h.page.assessmentIndex,0);assert.equal(h.page.selectedAssessment.groups[0].pairedDays,0);
  h.page.selectAssessment({detail:{value:1}});assert.equal(h.page.assessmentIndex,1);assert.equal(h.state.requests.length,requests);
});

for(const days of [1,3,7])test(days+'-day page combines a completed morning and a later-added afternoon reminder in one assessment',async()=>{
  const h=setupReport();h.page.days=days;
  const local=time=>new Date('2026-11-18T'+time).getTime(),changed=new Date(local('11:00:00')).toISOString();
  const morning={id:'morning',name:'A',dose:'1 mg',enabled:true,times:['08:00'],weekdays:[1,2,3,4,5,6,7]};
  const afternoon={...morning,id:'afternoon',name:'B',times:['14:00']};
  h.state.plan={medicationStatus:'taking',reminders:[morning,afternoon],versions:[
    {id:'morning-only',startedAt:new Date(2026,10,1).toISOString(),endedAt:changed,medicationStatus:'taking',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,items:[morning]},
    {id:'both',startedAt:changed,endedAt:null,medicationStatus:'taking',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,items:[morning,afternoon]}
  ]};
  h.state.history=[['08:00','morning'],['14:00','afternoon']].map(([time,id])=>({kind:'medication',date:'2026-11-18',time,itemIds:[id],action:'completed',at:local(time+':00'),scheduledAt:local(time+':00')}));
  h.state.rows=[{dateTime:'2026-11-18',deviceSn:'u',object:{details:[
    ['07:30:00',150,95],['10:00:00',124,74],['13:30:00',140,85],['16:00:00',126,76]
  ].map(([time,highPressure,lowPressure])=>({time,highPressure,lowPressure,timestamp:String(local(time)/1000)}))}}];
  const original=plain({plan:h.state.plan,history:h.state.history,rows:h.state.rows});
  await h.page.loadReport();
  assert.equal(h.page.assessmentOptions.length,1);assert.equal(h.page.assessmentIndex,0);
  assert.equal(h.page.assessmentOptions[0].label,messages['en-US']['用药报告合并汇总']);
  const assessment=h.page.selectedAssessment,g=assessment.groups[0];
  assert.equal(g.pairs.length,2);assert.equal(g.pairedDays,1);assert.equal(g.postTargetRate,1);
  assert.deepEqual(plain(g.before),{sbp:145,dbp:90});assert.deepEqual(plain(g.after),{sbp:125,dbp:75});
  assert.equal(g.matrix,days===1?'single-day-v1':'multi-day-v2');assert.equal(assessment.bpHistoryStatus,'ready');
  assert.equal(h.state.requests.length,1);assert.equal(h.state.requests[0].url,'test/query');
  assert.equal(h.page.report.readings.length,4);assert.equal(assessment.scheduleChanges.length,1);
  h.page.exportReport();
  assert.deepEqual(JSON.parse(h.state.clipboard[0]).report.observation_assessment,plain(assessment));
  assert.deepEqual(plain({plan:h.state.plan,history:h.state.history,rows:h.state.rows}),original);
});

for(const fail of [false,true])test('historical reports receive BP confirmation '+(fail?'failure':'completion')+' status',async()=>{
  const h=setupReport();historicalReportFixture(h);h.state.failBPHistory=fail;await h.page.loadReport();
  assert.equal(h.page.selectedAssessment.bpHistoryStatus,fail?'failed':'ready');
  assert.equal(h.page.selectedAssessment.groups[0].pairedDays,1);
});

test('late historical results are rejected after the account changes',async()=>{
  const h=setupReport();historicalReportFixture(h);h.page.enabled=false;let release;
  h.state.waitPressure=new Promise(resolve=>release=resolve);const pending=h.page.showHistory();await flush();
  h.memory.set('userid','another');release();await pending;
  assert.equal(h.page.report,null);assert.equal(h.page.selectedAssessment,undefined);
});

test('historical report controls have labels in every supported locale',()=>{
  for(const locale of ['zh-CN','en-US','ar','es'])for(const key of ['用药报告关闭保留说明','查看历史用药报告','用药报告当前方案','用药报告分方案说明'])
    assert.equal(typeof messages[locale][key],'string',locale+' '+key);
});
test('a saved measurement confirmation refreshes an open report and detaches on leaving',async()=>{
  const h=setupReport();h.mod.mounted.call(h.page);await flush();
  h.state.bpHistory=[{kind:'bp',date:'2026-11-18',time:'10:00',at:reportNow-1000,itemIds:['bp'],action:'completed'}];
  await h.listeners.get('HEALTH_REMINDERS_CHANGED')();
  assert.equal(h.page.report.observation_assessment.bpConfirmedCount,1);
  h.mod.beforeDestroy.call(h.page);assert.equal(h.listeners.size,0);
});
test('timezone notifications reload the open report without resetting the range and detach on destroy',async()=>{
  const h=setupReport();h.page.days=3;h.mod.mounted.call(h.page);await flush();
  const count=h.state.requests.length;await h.listeners.get('HEALTH_REMINDER_TIMEZONE_CHANGED')();
  assert.equal(h.state.requests.length,count+1);assert.equal(h.page.days,3);assert.equal(h.page.report.window.days,3);
  h.mod.beforeDestroy.call(h.page);assert.equal(h.listeners.size,0);
});

test('a report request from before a timezone refresh cannot overwrite the newer result',async()=>{
  const h=setupReport();let release;h.state.waitPressure=new Promise(resolve=>release=resolve);
  h.mod.mounted.call(h.page);await flush();h.state.waitPressure=null;
  await h.listeners.get('HEALTH_REMINDER_TIMEZONE_CHANGED')();const fresh=h.page.report;
  release();await flush();assert.equal(h.page.report,fresh);assert.equal(h.state.builds.length,1);
});

test('after a timezone notification BP queries use the native current date rather than the cached JavaScript date',async()=>{
  const h=setupReport();h.mod.mounted.call(h.page);await flush();
  h.state.phoneDate='2026-11-17';await h.listeners.get('HEALTH_REMINDER_TIMEZONE_CHANGED')();
  const query=h.state.requests.at(-1).data;assert.equal(query.startTime,'2026-11-04 00:00:00');assert.equal(query.endTime,'2026-11-19 23:59:59');
});

test('matrix report exposes 1/3/7-day tabs and queries existing pressure API without writes',async()=>{
  const h=setupReport();assert.deepEqual(plain(h.page.ranges),[1,3,7]);
  for(const days of h.page.ranges){h.page.days=days;await h.page.loadReport();assert.equal(h.page.report.window.days,days);}
  assert.ok(h.state.requests.every(r=>r.url==='test/query'&&r.data.dataType==='pressure'));
	assert.ok(h.state.requests.every(r=>r.data.endTime==='2026-11-20 23:59:59'),'include saved dates ahead of the current phone date after travel');
  assert.ok(h.state.builds.every(input=>input.history===h.state.history&&input.plan===h.state.plan));
  h.page.exportReport();const exported=JSON.parse(h.state.clipboard[0]);assert.equal(exported.input.rows.length,1);assert.equal(exported.input.plan.medicationStatus,'unknown');
});
test('BP confirmation history updates the existing report independently, including a day with no numeric readings',async()=>{
  const h=setupReport();h.page.days=1;h.state.rows=[];
  h.state.bpHistory=[{kind:'bp',date:'2026-11-18',time:'10:00',at:reportNow-1000,itemIds:['bp'],action:'completed'}];
  let release;h.state.waitBPHistory=new Promise(resolve=>release=resolve);
  const pending=h.page.loadReport();await flush();assert.equal(h.page.loading,false);
  assert.equal(h.page.report.observation_assessment.bpHistoryStatus,'loading');assert.equal(h.page.failed,false);
  release();await pending;assert.equal(h.page.report.observation_assessment.bpConfirmedCount,1);
  assert.equal(h.page.report.observation_assessment.groups.length,0);assert.equal(h.page.report.observation_assessment.bpHistoryStatus,'ready');
  h.page.exportReport();assert.deepEqual(JSON.parse(h.state.clipboard[0]).input.bpHistory,h.state.bpHistory);
});
test('BP confirmation failure leaves pressure data visible and reports a retryable status',async()=>{
  const h=setupReport();h.state.failBPHistory=true;await h.page.loadReport();
  assert.equal(h.page.failed,false);assert.equal(h.page.report.readings.length,1);
  assert.equal(h.page.report.observation_assessment.bpHistoryStatus,'failed');
  h.state.failBPHistory=false;await h.page.loadReport();assert.equal(h.page.report.observation_assessment.bpHistoryStatus,'ready');
});
for(const cause of ['account','range'])test('late BP confirmations cannot overwrite the '+cause+' report',async()=>{
  const h=setupReport();let release;h.state.waitBPHistory=new Promise(resolve=>release=resolve);
  const pending=h.page.loadReport();await flush();
  h.state.bpHistory=[{kind:'bp',date:'2026-11-18',time:'10:00',at:reportNow-1000,itemIds:['bp'],action:'completed'}];
  if(cause==='account')h.memory.set('userid','other');else{h.state.waitBPHistory=null;h.page.days=1;await h.page.loadReport();}
  const report=h.page.report;release();await pending;
  assert.equal(h.page.report,report);
  assert.equal(h.page.report.observation_assessment.bpConfirmedCount,cause==='account'?0:1);
  if(cause==='range')assert.equal(h.page.report.window.days,1);
});
test('disabled analysis issues no request and stale range results cannot replace the current report',async()=>{
  const h=setupReport();h.page.enabled=false;await h.page.loadReport();assert.equal(h.state.requests.length,0);
  h.page.enabled=true;let release;h.state.waitPressure=new Promise(resolve=>release=resolve);const first=h.page.loadReport();await flush();
  h.page.days=3;h.state.waitPressure=null;await h.page.loadReport();release();await first;assert.equal(h.page.report.window.days,3);assert.equal(h.state.builds.length,1);
});
for(const cause of ['account','server','destroy'])test(cause+' changes suppress pending report results',async()=>{
  const h=setupReport();let release;h.state.waitPressure=new Promise(resolve=>release=resolve);const pending=h.page.loadReport();await flush();
  if(cause==='account')h.memory.set('userid','other');else if(cause==='server')h.page.$url_APP_IP='other';else h.mod.beforeDestroy.call(h.page);
  release();await pending;assert.equal(h.page.report,null);assert.equal(h.state.builds.length,0);
});
test('pressure failure clears an old report and cannot export stale data',async()=>{
  const h=setupReport();await h.page.loadReport();h.state.fail=true;await h.page.loadReport();assert.equal(h.page.failed,true);assert.equal(h.page.report,null);
  assert.equal(h.page.latestReading,null);assert.equal(h.page.historyRange,0);
  h.page.exportReport();assert.equal(h.state.clipboard.length,0);
});

// De-identified measurements from the reported case: the response contains no November 18 reading.
const exportedRows=()=>[
  {dateTime:'2026-11-14',deviceSn:'test-device',object:{details:[{time:'17:15:34',timestamp:'1794647734',highPressure:126,lowPressure:86}]}},
  {dateTime:'2026-11-17',deviceSn:'test-device',object:{details:[{time:'16:56:58',timestamp:'1794905818',highPressure:120,lowPressure:78}]}}
];
test('today excludes earlier readings and the range tabs can select their date range',async()=>{
  const h=setupReport();h.state.rows=exportedRows();h.page.days=1;
  const before=plain(h.state.rows);await h.page.loadReport();
  assert.equal(h.page.report.window.start,'2026-11-18');assert.equal(h.page.report.readings.length,0);
  assert.equal(h.page.latestReading.date,'2026-11-17');assert.equal(h.page.latestReading.time,'16:56:58');assert.equal(h.page.historyRange,3);
  assert.equal(h.state.events.length,0,'an empty day must not silently change the selected range');
  assert.equal(h.page.report.medication_status,'not_taking');
  assert.ok(!h.page.reportReasons.includes(messages['en-US']['报告原因MEDICATION_STATUS_UNKNOWN']));
  assert.ok(!h.page.reportReasons.includes(messages['en-US']['报告暂无分析数据']));
  const click=read('components/MedicationReportV3.vue').match(/class="matrix-tab"[^>]*@click="([^"]+)"/)[1];
  vm.runInNewContext(click,{$emit:h.page.$emit,range:3});assert.deepEqual(h.state.events,[['days-change',3]]);
  h.page.days=h.state.events[0][1];await h.page.loadReport();
  assert.equal(h.page.report.readings.length,1);assert.equal(h.page.historyRange,0);
  assert.deepEqual(plain(h.page.chartData.series.map(s=>s.data)),[[120],[78]]);
  h.page.days=7;await h.page.loadReport();assert.equal(h.page.report.readings.length,2);
  assert.deepEqual(plain(h.page.report.window),{start:'2026-11-12',end:'2026-11-18',days:7});
  assert.deepEqual(plain(h.page.report.readings.map(row=>row.date)),['2026-11-14','2026-11-17'],'last seven days include the preceding week');
  assert.deepEqual(plain(h.page.report.observation_assessment.groups[0].daily.map(day=>day.status)),
    ['MISSING','MISSING','MISSING','MISSING','MISSING','MISSING','MISSING']);
  assert.deepEqual(h.state.rows,before);assert.equal(h.state.plan.medicationStatus,'unknown');
  assert.ok(h.state.requests.every(r=>r.url==='test/query'&&r.data.dataType==='pressure'));
});
for(const lang of ['zh-CN','en-US'])test('legacy readings retain their chart and explain missing analysis information in '+lang,async()=>{
  const h=setupReport();h.state.rows=exportedRows();h.page.days=3;h.page.$t=key=>messages[lang][key]||key;
  await h.page.loadReport();
  assert.equal(h.page.report.readings.length,1);assert.equal(h.page.report.metrics.morning,null);assert.equal(h.page.report.metrics.evening,null);
  assert.equal(h.page.reportReasons[0],messages[lang]['报告暂无分析数据']);
  for(const reason of ['QUALITY_EXCLUDED','SESSION_METADATA_MISSING'])assert.ok(h.page.reportReasons.includes(messages[lang]['报告原因'+reason]));
  assert.equal(h.page.report.medication_status,'not_taking');
  assert.ok(!h.page.reportReasons.includes(messages[lang]['报告原因NO_BP']));
  assert.equal(h.page.report.tier,'L0');assert.equal(h.page.report.regimen,null);assert.equal(h.page.report.readings[0].qualified,false);
  h.page.exportReport();assert.equal(JSON.parse(h.state.clipboard[0]).report.readings.length,1);
});
test('a genuinely empty response clears the latest-reading hint and exposes no history shortcut',async()=>{
  const h=setupReport();h.state.rows=exportedRows();h.page.days=1;await h.page.loadReport();
  h.state.rows=[];await h.page.loadReport();
  assert.equal(h.page.report.readings.length,0);assert.equal(h.page.latestReading,null);assert.equal(h.page.historyRange,0);
  assert.ok(!h.page.reportReasons.includes(messages['en-US']['报告暂无分析数据']));
});

test('legacy measurements populate the assessment summary and daily cards without inventing medication pairs',async()=>{
  for(const status of ['unknown','not_taking','taking']){
    const h=setupReport();h.state.rows=exportedRows();h.page.days=3;h.state.plan.medicationStatus=status;
    const input=plain(h.state.rows);await h.page.loadReport();
    const group=h.page.report.observation_assessment.groups[0];
    assert.equal(group.measurementCount,0);assert.equal(group.measuredDays,0);
    assert.equal(group.measurementMean,null);assert.equal(group.kind,'ALL');
    assert.equal(group.pairedDays,0);assert.equal(group.before,null);assert.equal(group.after,null);assert.equal(group.postTargetRate,null);
    assert.deepEqual(plain(group.daily.map(day=>day.status)),['MISSING','MISSING','MISSING']);
    assert.equal(group.daily[1].measurementMean,null);
    assert.deepEqual(h.state.rows,input);assert.equal(h.state.plan.medicationStatus,status);
  }
});

test('measurement summaries reset on range changes and disappear for an empty response',async()=>{
  const h=setupReport();h.state.rows=[{dateTime:'2026-11-18',deviceSn:'test-device',object:{details:
    Array.from({length:8},(_,i)=>({time:'08:0'+i+':00',highPressure:120+i,lowPressure:80}))}}];
  await h.page.loadReport();let group=h.page.report.observation_assessment.groups[0];
  assert.equal(group.measurementCount,0);assert.equal(group.measuredDays,0);
  assert.equal(group.measurementMean,null);assert.equal(group.daily.length,7);
  h.page.days=1;await h.page.loadReport();group=h.page.report.observation_assessment.groups[0];
  assert.equal(group.measurementCount,0);assert.equal(group.daily.length,1);assert.equal(group.daily[0].measurementCount,0);
  h.state.rows=[];await h.page.loadReport();assert.equal(h.page.report.observation_assessment.groups.length,0);
  assert.ok(!read('components/MedicationReportV3.vue').split('</template>')[0].includes('report-readings'));
});
for(const [date,expected] of [['2026-11-18',0],['2026-11-14',7],['2026-11-05',0],['2026-10-01',0],['2026-11-19',0]])test('history shortcut for '+date+' selects only an available range',async()=>{
  const h=setupReport();h.state.rows=[{dateTime:date,object:{details:[{time:'08:00:00',highPressure:125,lowPressure:80}]}}];h.page.days=1;
  await h.page.loadReport();assert.equal(h.page.historyRange,expected);
});
test('qualified paired readings keep their means and omit the incomplete-means message',async()=>{
  const h=setupReport();h.page.days=1;h.state.rows=[0,1].map(minute=>({measuredAt:new Date(2026,10,18,8,minute).toISOString(),sbp:120,dbp:80,
    device_id:'cuff-test',mode:'manual',quality_flag:'valid',period:'morning',session_id:'morning-session'}));
  await h.page.loadReport();assert.equal(h.page.report.metrics.morning.sbp,120);assert.equal(h.page.report.quality.morningDays,1);
  assert.ok(!h.page.reportReasons.includes(messages['en-US']['报告暂无分析数据']));assert.equal(h.page.historyRange,0);
});

function enableObservation(h){
  const weekdays=[1,2,3,4,5,6,7];
  h.page.days=1;h.state.plan.reminders=[{id:'med',enabled:true,times:['12:00'],weekdays}];
  h.state.bpSettings={enabled:true,reminders:[
    {id:'manual-before',enabled:true,times:['11:30'],weekdays},
    {id:'bp-med-after',enabled:true,times:['14:00'],weekdays,source:'medication',medicationLinks:[{id:'med',weekdays}]}
  ]};
  h.state.rows=[{dateTime:'2026-11-18',deviceSn:'test-device',object:{details:[
    {time:'11:37:00',highPressure:126,lowPressure:82},{time:'13:41:00',highPressure:108,lowPressure:78}
  ]}}];
}

test('V5 taking report displays record coverage and exports a descriptive report using only existing endpoints',async()=>{
  const h=setupReport();enableObservation(h);
  h.state.plan.medicationStatus='taking';
  h.state.plan.versions=[{id:'current',startedAt:new Date(2026,10,18).toISOString(),endedAt:null,
    timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,medicationStatus:'taking',items:h.state.plan.reminders}];
  h.state.history=[{kind:'medication',itemIds:['med'],date:'2026-11-18',time:'12:00',action:'completed',at:reportNow-60000}];
  await h.page.loadReport();
  assert.equal(h.page.report.tier,'L1');assert.equal(h.page.report.effect_status,'unassessable');
  assert.equal(h.page.report.dose_record_coverage.planned,1);assert.equal(h.page.report.dose_record_coverage.confirmed_fraction,1);
  assert.equal(h.page.report.current_regimen.day,1);assert.equal(h.page.report.comparison,null);
  assert.equal(h.page.formatFraction(1),'100.0%');assert.equal(h.page.formatFraction(null),'—');
  assert.equal(h.page.formatMean({sbp:129,dbp:81.4}),'129.0/81.4 mmHg');
  h.page.exportReport();const exported=JSON.parse(h.state.clipboard[0]);
  assert.equal(exported.report.clinical_assessment_available,false);assert.equal(exported.report.dose_record_coverage.confirmed,1);
  assert.deepEqual(exported.input.history,h.state.history);assert.deepEqual(exported.input.rows,h.state.rows);
  assert.ok(h.state.requests.every(r=>r.url==='test/query'));
});
test('report displays and exports reminder observations without altering clinical means, plan or checks',async()=>{
  const h=setupReport();enableObservation(h);
  h.state.history=[{kind:'medication',itemIds:['med'],date:'2026-11-18',time:'12:00',action:'completed',at:reportNow-60000,
    recordedTimeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}];
  const original=plain({rows:h.state.rows,plan:h.state.plan,settings:h.state.bpSettings,history:h.state.history});
  await h.page.loadReport();
  assert.equal(h.state.bpReads,1);assert.equal(h.page.reminderObservation.matchedSlots,2);assert.equal(h.page.reminderObservation.readingCount,2);
  assert.equal(h.page.reminderObservation.phases.before.mean.sbp,126);assert.equal(h.page.reminderObservation.phases.after.mean.sbp,108);
  assert.deepEqual(plain(h.page.observationChartData.series.map(s=>s.data)),[[126,108],[82,78]]);
  assert.equal(h.page.report.metrics.morning,null);assert.equal(h.page.report.metrics.evening,null);assert.equal(h.page.report.tier,'L1');
  assert.equal(h.page.report.readings.length,2);assert.equal(h.page.observationFailed,false);
  assert.deepEqual(plain({rows:h.state.rows,plan:h.state.plan,settings:h.state.bpSettings,history:h.state.history}),original);
  h.page.exportReport();const exported=JSON.parse(h.state.clipboard[0]);
  assert.equal(exported.report.reminder_observation.readingCount,2);assert.deepEqual(exported.input.bpSettings,original.settings);
  assert.ok(h.state.requests.every(r=>r.url==='test/query'&&r.data.dataType==='pressure'));
});

test('the assessment is displayed and exported without new writes or changes to raw readings',async()=>{
  const h=setupReport();enableObservation(h);h.state.plan.medicationStatus='taking';
  h.state.plan.target={source:'doctor',confirmed:true,sbp:135,dbp:85};
  h.state.plan.versions=[{id:'current',startedAt:new Date(2026,10,18).toISOString(),endedAt:null,
    timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,medicationStatus:'taking',items:h.state.plan.reminders}];
  h.state.history=[{kind:'medication',itemIds:['med'],date:'2026-11-18',time:'12:00',action:'completed',
    at:new Date(2026,10,18,12).getTime(),actualAt:new Date(2026,10,18,12).toISOString()}];
  h.state.rows=[{measuredAt:new Date(2026,10,18,11,30).toISOString(),sbp:148,dbp:92,device_id:'cuff',source:'cuff'},
    {measuredAt:new Date(2026,10,18,14).toISOString(),sbp:124,dbp:77,device_id:'cuff',source:'cuff'}];
  const original=plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history});
  await h.page.loadReport();
  assert.equal(h.page.report.observation_assessment.groups[0].conclusion,'GOOD_RESPONSE');
  assert.equal(h.page.report.observation_assessment.groups[0].change.sbp,24);
  assert.equal(h.page.report.metrics.morning,null);assert.equal(h.page.report.readings.length,2);
  assert.ok(!h.page.reportReasons.includes(messages['en-US']['报告原因CLINICAL_REPORT_PENDING']));
  h.page.exportReport();assert.equal(JSON.parse(h.state.clipboard[0]).report.observation_assessment.groups[0].postTargetRate,1);
  assert.deepEqual(plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history}),original);
  assert.ok(h.state.requests.every(r=>r.url==='test/query'));
  h.page.days=30;await h.page.loadReport();assert.equal(h.page.report.window.days,1);
});
test('manual upload API rows show an assessment and attainment in every locale, and export the same pair',async()=>{
  const h=setupReport();h.page.days=1;h.state.plan.medicationStatus='taking';
  const item={id:'med',enabled:true,times:['13:20'],weekdays:[1,2,3,4,5,6,7]};
  h.state.plan.reminders=[item];
  h.state.plan.versions=[{id:'v',startedAt:new Date(2026,10,1).toISOString(),medicationStatus:'taking',
    timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,items:[item]}];
  h.state.history=[{kind:'medication',itemIds:['med'],date:'2026-11-18',time:'13:20',action:'completed',
    at:new Date(2026,10,18,13,20).getTime()}];
  h.state.rows=[{dateTime:'2026-11-18',deviceSn:'1000512345678901CARM',object:{details:[
    {time:'13:15:00',timestamp:String(new Date(2026,10,18,13,15).getTime()/1000),highPressure:150,lowPressure:90},
    {time:'14:51:00',timestamp:String(new Date(2026,10,18,14,51).getTime()/1000),highPressure:128,lowPressure:78}
  ]}}];
  const original=plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history});
  await h.page.loadReport();const assessment=h.page.report.observation_assessment;
  const mod=component('MedicationObservationAssessment');
  for(const locale of ['zh-CN','en-US','ar','es']) {
    const page={...mod.data(),assessment,$t:(key,args={})=>Object.entries(args).reduce((text,[k,v])=>text.replace('{'+k+'}',v),messages[locale][key]||key)};
    for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
    for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
    assert.ok(messages[locale]['用药评估来源ENTERED']);
    assert.equal(page.verdictTitle,messages[locale]['矩阵结论GOOD_RESPONSE']);
    assert.equal(page.postTargetSummary,messages[locale]['矩阵药后已达标']);
    assert.equal(page.percent(page.group.postTargetRate),'100.0%');
    assert.equal(page.sourceLabels[0],messages[locale]['用药评估来源ALL']);
    assert.equal(page.deviceSource,false);assert.equal(page.measurementOverview,false);
  }
  h.page.exportReport();const exported=JSON.parse(h.state.clipboard[0]).report.observation_assessment.groups[0];
  assert.equal(exported.pairedDays,1);assert.equal(exported.pairs[0].beforeTime,'2026-11-18 13:15:00');
  assert.equal(exported.pairs[0].afterTime,'2026-11-18 14:51:00');assert.equal(exported.postTargetRate,1);
  assert.deepEqual(plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history}),original);
  assert.ok(h.state.requests.every(r=>r.url==='test/query'));
});

test('account pressure buckets reach the page assessment after BP confirmations load and preserve export query context',async()=>{
  const h=setupReport(),account='1000000000000000001';h.memory.set('userid',account);h.page.days=1;
  const item={id:'med',enabled:true,times:['13:20'],weekdays:[1,2,3,4,5,6,7]};
  h.state.plan={medicationStatus:'taking',reminders:[item],versions:[{id:'v',startedAt:new Date(2026,10,1).toISOString(),
    medicationStatus:'taking',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,items:[item]}]};
  h.state.history=[{kind:'medication',itemIds:['med'],date:'2026-11-18',time:'13:20',action:'completed',at:new Date(2026,10,18,13,20).getTime()}];
  h.state.bpHistory=[{kind:'bp',itemIds:['bp'],date:'2026-11-18',time:'13:15',action:'completed',at:new Date(2026,10,18,13,25).getTime()}];
  h.state.rows=[{dateTime:'2026-11-18',modelName:'',deviceSn:account,object:{summary:{highPressureAvg:128,lowPressureAvg:85},details:
    [[14,56,0,133,82],[14,51,39,132,82],[13,15,52,119,85],[5,7,7,117,80],[3,32,13,139,95]].map(([hour,minute,second,highPressure,lowPressure])=>({
      time:[hour,minute,second].map(n=>String(n).padStart(2,'0')).join(':'),timestamp:String(new Date(2026,10,18,hour,minute,second).getTime()/1000),highPressure,lowPressure
    }))}}];
  const original=plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history});
  await h.page.loadReport();const a=h.page.report.observation_assessment,g=a.groups[0];
  assert.equal(a.bpConfirmedCount,1);assert.equal(g.kind,'ALL');assert.equal(g.pairedDays,1);
  assert.equal(g.measurementCount,2);assert.equal(g.postTargetRate,0);assert.equal(g.conclusion,'INCONSISTENT');
  assert.equal(g.pairs[0].beforeTime,'2026-11-18 13:15:52');assert.equal(g.pairs[0].afterTime,'2026-11-18 14:56:00');
  const mod=component('MedicationObservationAssessment');
  for(const locale of ['zh-CN','en-US','ar','es']) {
    const page={...mod.data(),assessment:a,$t:(key,args={})=>Object.entries(args).reduce((text,[k,v])=>text.replace('{'+k+'}',v),messages[locale][key]||key)};
    for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
    for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
    assert.equal(page.verdictTitle,messages[locale]['矩阵结论INCONSISTENT']);assert.equal(page.percent(g.postTargetRate),'0.0%');
    assert.equal(page.postTargetSummary,messages[locale]['矩阵药后未达标']);assert.equal(page.deviceSource,false);
    assert.ok(messages[locale]['用药评估来源ALL']);assert.equal(page.sourceLabels[0],messages[locale]['用药评估来源ALL']);
  }
  h.page.exportReport();const exported=JSON.parse(h.state.clipboard[0]);assert.equal(exported.input.queryAccountId,account);
  assert.equal(analysis.buildMedicationReportV5({...exported.input,days:1,now:reportNow}).observation_assessment.groups[0].pairedDays,1);
  for(const days of [3,7]){h.page.days=days;await h.page.loadReport();const multi=h.page.report.observation_assessment.groups[0];
    assert.equal(multi.kind,'ALL');assert.equal(multi.pairedDays,1);assert.equal(multi.postTargetRate,0);assert.equal(multi.matrix,'multi-day-v2');}
  assert.deepEqual(plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history}),original);
  assert.ok(h.state.requests.every(r=>r.url==='test/query'&&r.data.deviceSn[0]===account));
});

test('slow or failed BP-settings reads do not delay or remove the original BP report',async()=>{
  const h=setupReport();enableObservation(h);let release;h.state.waitBP=new Promise(resolve=>release=resolve);
  h.state.history=[{kind:'medication',itemIds:['med'],date:'2026-11-18',time:'12:00',action:'completed',at:reportNow-60000,
    recordedTimeZone:Intl.DateTimeFormat().resolvedOptions().timeZone}];
  const pending=h.page.loadReport();await flush();
  assert.equal(h.page.loading,false);assert.equal(h.page.report.readings.length,2);assert.equal(h.page.observationLoading,true);
  assert.equal(h.page.reminderObservation,null);h.state.failBP=true;release();await pending;
  assert.equal(h.page.failed,false);assert.equal(h.page.observationFailed,true);assert.equal(h.page.observationLoading,false);
  assert.equal(h.page.report.readings.length,2);h.page.exportReport();assert.equal(JSON.parse(h.state.clipboard[0]).report.readings.length,2);
});
for(const cause of ['account','token','server','destroy','range','disabled'])test(cause+' changes suppress pending reminder observation results',async()=>{
  const h=setupReport();enableObservation(h);let release;h.state.waitBP=new Promise(resolve=>release=resolve);
  const pending=h.page.loadReport();await flush();
  if(cause==='account')h.memory.set('userid','other');
  if(cause==='token')h.memory.set('token','other');
  if(cause==='server')h.page.$url_APP_IP='other';
  if(cause==='destroy')h.mod.beforeDestroy.call(h.page);
  if(cause==='range'){h.page.days=3;h.state.waitBP=null;await h.page.loadReport();}
  if(cause==='disabled'){h.page.enabled=false;await h.page.loadReport();}
  const before=plain(h.page.report);release();await pending;
  assert.deepEqual(plain(h.page.report),before);
  if(cause==='range')assert.equal(h.page.reminderObservation.window.days,3);
  else assert.ok(!h.page.reminderObservation);
});
test('drug text/search debounce keeps free text and product choice never fills dose or frequency',()=>{
  let timer,latest;const queries=[];const classes=[{code:'ARB'},{code:'CCB_DHP'}];
  const mod=component('MedicationDrugFields',{MEDICATION_CLASSES:classes,suggestMedicationTerms:(...args)=>{queries.push(args);return [{name:'candidate'}]},setTimeout:(fn,ms)=>{assert.equal(ms,300);timer=fn;return 1},clearTimeout:()=>{timer=null}});
  const page={...mod.data(),value:{drugName:'',doseValue:'2',doseUnit:'tablets',confirmed:true},disabled:false,$emit:(event,value)=>{latest=value;page.value=value}};
  Object.assign(page,Object.fromEntries(Object.entries(mod.methods).map(([key,fn])=>[key,fn.bind(page)])));
  page.nameChanged('Unlisted text');assert.equal(queries.length,0);assert.equal(latest.drugName,'Unlisted text');assert.equal(latest.confirmed,false);timer();assert.equal(queries.length,1);
  page.select({name:'New medication',classCode:'ARB',market:'CN'});assert.equal(latest.doseValue,'2');assert.equal(latest.times,undefined);assert.equal(latest.reviewStatus,'unverified');
  page.disabled=true;const before=latest;page.set('doseValue','3');assert.equal(latest,before);
});
test('new profile, drug and report labels resolve in both languages and class labels follow live $t changes',()=>{
  const seeds=vm.runInNewContext(read('api/medicationCatalogSeeds.js').replace(/export /g,'')+';MEDICATION_CLASSES');
  const mod=component('MedicationDrugFields',{MEDICATION_CLASSES:seeds});let locale='zh-CN';const page={classes:seeds,$t:key=>messages[locale][key]||key};
  const zh=mod.computed.classLabels.call(page);locale='en-US';const en=mod.computed.classLabels.call(page);assert.notEqual(zh[1],en[1]);
  const keys=new Set();for(const name of ['HealthProfileDialog','MedicationDrugFields','MedicationReportV3'])for(const match of read('components/'+name+'.vue').matchAll(/['"]((?:药单|健康档案|报告|健康提醒)[^'"\s]*?)['"]/g))keys.add(match[1]);
  for(const prefix of ['报告范围','报告等级','报告摘要','报告原因','药单类别'])keys.delete(prefix);
  for(const lang of ['zh-CN','en-US'])for(const key of keys)assert.ok(messages[lang][key],lang+': '+key);
  for(const day of [1,3,7,30])for(const lang of ['zh-CN','en-US'])assert.ok(messages[lang]['报告范围'+day]);
});

function drugStartDatePicker(startAt) {
  let today='2026-12-01';const changes=[];
  const mod=component('MedicationDrugFields',{MEDICATION_CLASSES:[],getLocalTimeAllJSON:()=>({YMD:today})});
  const page={...mod.data(),value:{startAt,endAt:'',doseValue:'1',confirmed:true},disabled:false,$t:key=>messages['zh-CN'][key]||key,
    $emit:(event,value)=>{changes.push({event,value});page.value=value}};
  for(const [name,method]of Object.entries(mod.methods))page[name]=method.bind(page);
  for(const [name,get]of Object.entries(mod.computed))Object.defineProperty(page,name,{get:()=>get.call(page)});
  return {page,changes,mod,setToday:value=>{today=value}};
}

test('start date columns handle month lengths and leap years without saving until confirmation',()=>{
  for(const [year,lastDay]of [[2026,28],[2028,29],[2100,28],[2000,29]]){
    const h=drugStartDatePicker(year+'-01-31'),p=h.page;p.prepareStartDatePicker();
    p.changeStartDateColumn({detail:{column:1,value:1}});
    assert.equal(h.changes.length,0);assert.equal(p.value.startAt,year+'-01-31');
    assert.equal(p.startDateRanges[2].length,lastDay);assert.equal(p.startDateIndexes[2],lastDay-1);
    p.confirmStartDate({detail:{value:p.startDateIndexes}});
    assert.equal(h.changes.length,1);assert.equal(p.value.startAt,year+'-02-'+lastDay);
    assert.equal(p.value.doseValue,'1');assert.equal(p.value.endAt,'');assert.equal(p.value.confirmed,false);
    assert.equal(p.value.reviewStatus,'unverified');
  }
});

test('start date picker retains saved dates on cancel or external changes and respects disabled state',()=>{
  const h=drugStartDatePicker('2026-11-18'),p=h.page;p.prepareStartDatePicker();
  p.changeStartDateColumn({detail:{column:1,value:0}});p.startDateDraft=null;
  assert.equal(h.changes.length,0);assert.deepEqual(plain(p.startDateParts),[2026,11,18]);
  p.changeStartDateColumn({detail:{column:1,value:2}});p.value={...p.value,startAt:'2028-02-29'};
  h.mod.watch['value.startAt'].call(p);assert.deepEqual(plain(p.startDateParts),[2028,2,29]);
  p.disabled=true;p.changeStartDateColumn({detail:{column:1,value:8}});p.confirmStartDate({detail:{value:[126,8,1]}});
  assert.equal(p.value.startAt,'2028-02-29');assert.equal(h.changes.length,0);
});

test('empty start date defaults to current phone date each opening without auto-filling the form',()=>{
  const h=drugStartDatePicker(''),p=h.page;p.prepareStartDatePicker();
  assert.deepEqual(plain(p.startDateParts),[2026,12,1]);assert.equal(p.value.startAt,'');assert.equal(h.changes.length,0);
  h.setToday('2026-11-30');p.prepareStartDatePicker();assert.deepEqual(plain(p.startDateParts),[2026,11,30]);
  for(const locale of ['zh-CN','en-US','ar','es']){
    p.$t=key=>messages[locale][key]||key;
    for(const [i,key]of ['年','月','日'].entries())assert.ok(p.startDateRanges[i][0].endsWith(p.$t(key)));
  }
});


test('confirmed-window details, assessment and export stay consistent after asynchronous confirmation history loads',async()=>{
 const h=setupReport();h.page.days=1;h.state.plan.medicationStatus='taking';
 const item={id:'med',enabled:true,times:['12:00'],weekdays:[1,2,3,4,5,6,7]};h.state.plan.reminders=[item];
 h.state.plan.versions=[{id:'v',startedAt:new Date(2026,10,1).toISOString(),medicationStatus:'taking',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,items:[item]}];
 h.state.history=[{kind:'medication',itemIds:['med'],date:'2026-11-18',time:'12:00',action:'completed',at:new Date(2026,10,18,12).getTime()}];
 h.state.rows=[[8,0,185,125],[11,20,150,95],[14,4,125,75],[16,0,85,55]].map(([hour,minute,sbp,dbp])=>({
   measuredAt:new Date(2026,10,18,hour,minute).toISOString(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,device_id:'cuff',source:'cuff',sbp,dbp}));
 h.state.bpHistory=[{kind:'bp',itemIds:['bp'],date:'2026-11-18',time:'14:00',action:'completed',at:new Date(2026,10,18,14).getTime()}];
 let release;h.state.waitBPHistory=new Promise(resolve=>release=resolve);
 const loading=h.page.loadReport();await flush();assert.equal(h.page.loading,false);assert.equal(h.page.report.readings.length,2);
 release();await loading;const g=h.page.report.observation_assessment.groups[0];
 assert.equal(g.pairedDays,1);assert.equal(g.postTargetRate,1);assert.equal(g.conclusion,'GOOD_RESPONSE');
 assert.equal(h.page.report.observation_assessment.risks.length,0);assert.equal(h.page.report.readings.length,2);
 h.page.exportReport();const exported=JSON.parse(h.state.clipboard.at(-1));
 assert.deepEqual(exported.report,plain(h.page.report));assert.equal(exported.input.rows.length,4);
 h.state.history.push({...h.state.history[0],action:'undone',at:reportNow-1});h.state.waitBPHistory=null;
 await h.page.loadReport();assert.equal(h.page.report.readings.length,0);assert.equal(h.page.latestReading,null);
 assert.equal(h.page.report.observation_assessment.groups[0].pairedDays,0);
});

function dailyNavigationFixture() {
  const h=setupReport();h.page.dailyNavigation=true;h.page.days=3;
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const item={id:'med',enabled:true,times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
  h.state.plan={medicationStatus:'taking',reminders:[item],versions:[{id:'v',startedAt:new Date(2026,10,1).toISOString(),
    medicationStatus:'taking',timezone:zone,items:[item]}]};
  const values=[[[150,95],[125,75]],[[160,100],[145,90]],[[88,58],[85,55]],[[145,92],[155,100]],[[150,95],[125,75]],[[160,100],[145,90]],[[120,75],[140,90]]];
  h.state.rows=[];h.state.history=[];h.state.bpHistory=[];
  values.forEach((pairs,i)=>{
    if(!pairs)return;
    const date='2026-11-'+(12+i),time='12:00',at=new Date(date+'T12:00:00').getTime();
    h.state.history.push({kind:'medication',date,time,at,scheduledAt:at,itemIds:['med'],action:'completed'});
    pairs.forEach(([sbp,dbp],j)=>{
      const clock=j?'14:00:00':'11:30:00',measuredAt=new Date(date+'T'+clock).toISOString();
      h.state.rows.push({reading_id:date+'-'+j,device_id:'cuff',source:'cuff',measuredAt,timezone:zone,sbp,dbp});
      h.state.bpHistory.push({kind:'bp',date,time:clock.slice(0,5),at:Date.parse(measuredAt),itemIds:['bp-'+j],action:'completed'});
    });
  });
  return h;
}
function dailyView(h,locale='zh-CN') {
  const mod=component('MedicationObservationAssessment');
  const page={...mod.data(),assessment:h.page.displayAssessment,trendAssessments:h.page.dailyAssessments,
    activeReportDate:h.page.displayDate,$t:(key,args={})=>{
      assert.equal(typeof messages[locale][key],'string',locale+': '+key);
      return messages[locale][key].replace(/\{([^}]+)\}/g,(_,name)=>args[name]);
    },$emit:(event,date)=>{
      assert.equal(event,'select-date');h.page.selectReportDate(date);
      page.assessment=h.page.displayAssessment;page.activeReportDate=h.page.displayDate;
      mod.watch.assessment.call(page);
    }};
  for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
  for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
  return page;
}

test('seven-day summary reuses daily results across weeks and refreshes when dose confirmations change',async()=>{
  const h=dailyNavigationFixture();await h.page.loadReport();
  const entries=h.page.sevenDayAssessments,source=entries[0].assessment.groups[0].id;
  assert.deepEqual(plain(entries.map(entry=>entry.date)),Array.from({length:7},(_,i)=>'2026-11-'+(12+i)));
  for(const entry of entries){
    assert.deepEqual(plain(entry.assessment.dates),[entry.date]);
    const daily=h.page.dailyAssessments.find(value=>value.date===entry.date);
    if(daily)assert.deepEqual(plain(entry.assessment),plain(daily.assessment));
  }
  const summary=analysis.buildMedicationSevenDayReport(entries,source);
  assert.equal(summary.validDays,7);assert.equal(summary.greenDays,2);assert.equal(summary.lowDays,1);assert.equal(summary.conclusion,'LOW');
  h.page.selectReportDate('2026-11-22');assert.deepEqual(plain(h.page.sevenDayAssessments),plain(entries));
  assert.equal(h.state.requests.length,1);
  h.state.history=h.state.history.filter(event=>!['2026-11-12','2026-11-13','2026-11-14'].includes(event.date));
  await h.page.loadReport();const updated=analysis.buildMedicationSevenDayReport(h.page.sevenDayAssessments,source);
  assert.equal(updated.validDays,4);assert.equal(updated.rate,null);assert.equal(updated.conclusion,'INSUFFICIENT');
});

test('seven-day summary retains daily results after reminder removal',async()=>{
  const h=setupReport();historicalReportFixture(h);h.page.dailyNavigation=true;await h.page.loadReport();
  const entries=h.page.sevenDayAssessments,source=entries.at(-1).assessment.groups[0].id;
  assert.equal(analysis.buildMedicationSevenDayReport(entries,source).validDays,1);
  assert.deepEqual(plain(entries.at(-1).assessment),plain(h.page.displayAssessment));
});

test('Monday-to-Sunday navigation opens independent daily reports below the trend',async()=>{
  const h=dailyNavigationFixture(),original=plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history});
  await h.page.loadReport();const page=dailyView(h);
  assert.equal(h.page.selectedDays,7);assert.equal(h.page.days,3,'do not overwrite the saved range setting');
  assert.deepEqual(plain(page.trendDays.map(day=>day.date)),Array.from({length:7},(_,i)=>'2026-11-'+(16+i)));
  assert.deepEqual(plain(page.trendDays.map(page.dayLabel)),['周一','周二','周三','周四','周五','周六','周日']);
  assert.deepEqual(plain(page.trendDays.map(page.dayTone)),['target','high','risk','upcoming','upcoming','upcoming','upcoming']);
  assert.equal(page.selectedDay,undefined,'details open only after a date is clicked');
  assert.equal(h.page.report.observation_assessment.groups[0].conclusion,'LOW_RISK');
  assert.equal(page.verdictTitle,'血压异常升高');assert.equal(page.assessment.days,1);
  for(const [date,title,before,after,tone]of[
    ['2026-11-16','降压反应良好',150,125,'good'],['2026-11-17','有反应，但控制不足',160,145,'warning'],
    ['2026-11-18','血压异常升高',120,140,'danger']]){
    page.selectDay(date);
    assert.equal(page.activeReportDate,date);assert.deepEqual(plain(page.assessment.dates),[date]);
    assert.equal(page.selectedDay.date,date,'the assessment watcher must not close the clicked day');
    assert.equal(page.pairedResult(page.selectedDay),title);assert.equal(page.selectedPairs.length,1);
    assert.equal(page.verdictTitle,title);assert.equal(page.tone,tone);
    assert.equal(page.group.before.sbp,before);assert.equal(page.group.after.sbp,after);
    assert.equal(page.group.pairedDays,1);assert.equal(page.assessment.confirmedCount,1);assert.equal(page.assessment.bpConfirmedCount,2);
    assert.ok(page.group.pairs.every(pair=>pair.date===date));
    assert.ok(page.assessment.risks.every(risk=>risk.date===date));
    assert.equal(page.trendDays.length,7);assert.doesNotMatch(page.verdictTitle,/达标|单日观察/);
  }
  for(const date of ['2026-11-19','2026-11-20','2026-11-21','2026-11-22']){
    page.selectDay(date);assert.equal(page.group.pairedDays,0);assert.equal(page.group.before,null);
    assert.equal(page.group.after,null);assert.equal(page.assessment.confirmedCount,0);assert.equal(page.assessment.bpConfirmedCount,0);
    assert.deepEqual(plain(page.assessment.risks),[]);assert.deepEqual(plain(page.selectedPairs),[]);
    assert.deepEqual(plain(page.assessment.dates),[date]);assert.equal(page.selectedDay.date,date);assert.equal(page.selectedDay.status,'UPCOMING');
    assert.equal(page.verdictTitle,'未到日期');assert.equal(page.summaryDetail,messages['zh-CN']['矩阵未来日说明']);
  }
  page.selectDay('2026-11-01');assert.equal(h.page.displayDate,'2026-11-22','outside the seven displayed dates is rejected');
  assert.equal(page.selectedDay.date,'2026-11-22');
  assert.equal(h.state.requests.length,1,'changing dates reuses fetched data without new requests');
  assert.deepEqual(plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history}),original);
});

test('revised near-target conclusions use only the selected day and preserve independent daily trends',async()=>{
  const h=dailyNavigationFixture();
  const cases=[
    ['2026-11-16',[150,95],[125,75],'GOOD_RESPONSE','矩阵结论GOOD_RESPONSE','good'],
    ['2026-11-17',[139,87],[132,83],'PARTIAL_RESPONSE','矩阵结论PARTIAL_RESPONSE','warning'],
    ['2026-11-18',[142,88],[121,81],'INSUFFICIENT_CONTROL','矩阵当日结论INSUFFICIENT_CONTROL','warning']
  ];
  for(const [date,before,after]of cases)for(const [index,values]of [before,after].entries()){
    Object.assign(h.state.rows.find(row=>row.reading_id===date+'-'+index),{sbp:values[0],dbp:values[1]});
  }
  const original=plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history});
  await h.page.loadReport();
  for(const locale of ['zh-CN','en-US','ar','es']){
    const page=dailyView(h,locale);
    for(const [date,before,after,code,title,tone]of [...cases,cases[0],cases[2]]){
      page.selectDay(date);
      assert.equal(page.assessment.days,1);assert.deepEqual(plain(page.assessment.dates),[date]);
      assert.equal(page.activeReportDate,date);assert.equal(page.selectedDay.date,date);
      assert.deepEqual(plain(page.group.before),{sbp:before[0],dbp:before[1]});
      assert.deepEqual(plain(page.group.after),{sbp:after[0],dbp:after[1]});
      assert.equal(page.group.conclusion,code);assert.equal(page.selectedDay.conclusion,code);
      assert.equal(page.verdictTitle,messages[locale][title]);assert.equal(page.pairedResult(page.selectedDay),page.verdictTitle);
      assert.equal(page.tone,tone);assert.equal(page.group.pairedDays,1);
      assert.equal(page.group.postTargetRate,code==='GOOD_RESPONSE'?1:0);
      assert.equal(page.selectedDay.post.state,code==='GOOD_RESPONSE'?'TARGET':'NEAR_TARGET');
      assert.ok(page.group.pairs.every(pair=>pair.date===date));
      assert.deepEqual(plain(page.trendDays.slice(0,3).map(page.dayTone)),['target','high','high']);
    }
  }
  assert.equal(h.state.requests.length,1);
  assert.deepEqual(plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history}),original);
});

test('a missing or incomplete past day opens its own empty detail without borrowing another day',async()=>{
  const h=dailyNavigationFixture();h.state.rows=h.state.rows.filter(row=>!row.reading_id.startsWith('2026-11-16')&&row.reading_id!=='2026-11-17-1');
  await h.page.loadReport();const page=dailyView(h);
  page.selectDay('2026-11-16');assert.equal(page.dayTone(page.selectedDay),'missing');assert.equal(page.group.pairedDays,0);
  assert.equal(page.group.before,null);assert.equal(page.group.after,null);assert.deepEqual(plain(page.selectedPairs),[]);
  page.selectDay('2026-11-17');assert.equal(page.dayTone(page.selectedDay),'missing');assert.equal(page.group.measurementCount,1);
  assert.equal(page.group.pairedDays,0);assert.equal(page.selectedDay.date,'2026-11-17');assert.deepEqual(plain(page.selectedPairs),[]);
});

test('calendar weeks remain Monday to Sunday at week, month and year boundaries',async()=>{
  const h=dailyNavigationFixture();await h.page.loadReport();
  for(const [end,first,last]of[['2026-11-16','2026-11-16','2026-11-22'],['2026-11-22','2026-11-16','2026-11-22'],
    ['2026-12-03','2026-11-30','2026-12-06'],['2027-01-01','2026-12-28','2027-01-03']]){
    h.page.report.window.end=end;
    const dates=plain(h.page.dailyAssessments.map(entry=>entry.date));
    assert.equal(dates.length,7);assert.equal(dates[0],first);assert.equal(dates[6],last);
    assert.deepEqual(dates.map(date=>new Date(date+'T12:00:00').getDay()),[1,2,3,4,5,6,0]);
  }
});

test('daily reports retain historical results after disabling a reminder and stay empty on unrelated dates',async()=>{
  const h=setupReport();historicalReportFixture(h);h.page.dailyNavigation=true;await h.page.loadReport();
  assert.equal(h.page.dailyAssessments.length,7);assert.equal(h.page.displayAssessment.days,1);
  assert.equal(h.page.displayAssessment.groups[0].pairedDays,1);
  h.page.selectReportDate('2026-11-17');assert.equal(h.page.displayAssessment.groups.every(g=>g.pairedDays===0),true);
  h.page.selectReportDate('2026-11-18');assert.equal(h.page.displayAssessment.groups[0].pairedDays,1);
});

for(const fail of [false,true])test('daily date selection survives asynchronous BP confirmation '+(fail?'failure':'completion'),async()=>{
  const h=dailyNavigationFixture();let release;h.state.waitBPHistory=new Promise(resolve=>release=resolve);h.state.failBPHistory=fail;
  const loading=h.page.loadReport();await flush();const page=dailyView(h);page.selectDay('2026-11-16');
  assert.equal(h.page.displayAssessment.bpHistoryStatus,'loading');
  const before=plain(h.page.displayAssessment.groups[0].change);
  release();await loading;
  assert.equal(h.page.displayDate,'2026-11-16');assert.equal(h.page.displayAssessment.bpHistoryStatus,fail?'failed':'ready');
  page.assessment=h.page.displayAssessment;page.trendAssessments=h.page.dailyAssessments;
  component('MedicationObservationAssessment').watch.assessment.call(page);
  assert.equal(page.selectedDay.date,'2026-11-16');assert.equal(page.selectedPairs.length,1);
  assert.deepEqual(plain(h.page.displayAssessment.groups[0].change),before);
  assert.equal(h.page.displayAssessment.bpConfirmedCount,fail?0:2);
});

test('daily navigation and seven-day summary pool sources without mixing report dates',async()=>{
  const h=dailyNavigationFixture();
  h.state.rows.forEach((row,index)=>Object.assign(row,index%2?{device_id:'watch',source:'AI_PPG'}:{device_id:'10005123456CARM',source:'manual'}));
  const original=plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history});
  await h.page.loadReport();const page=dailyView(h);
  assert.equal(page.availableGroups.length,1);assert.equal(page.group.kind,'ALL');
  assert.equal(page.sourceLabels[0],'全部血压记录');assert.equal(page.trendDays.filter(day=>day.valid).length,3);
  page.selectDay('2026-11-16');assert.equal(page.group.before.sbp,150);assert.equal(page.group.after.sbp,125);
  assert.equal(page.verdictTitle,'降压反应良好');
  page.selectDay('2026-11-18');assert.equal(page.group.pairedDays,1);assert.equal(page.group.after.sbp,140);
  page.selectDay('2026-11-19');assert.equal(page.group.pairedDays,0);assert.equal(page.group.after,null);
  const summary=analysis.buildMedicationSevenDayReport(h.page.sevenDayAssessments,page.availableGroups[0].id);
  assert.equal(summary.validDays,7);assert.equal(summary.greenDays,2);assert.equal(summary.lowDays,1);assert.equal(summary.conclusion,'LOW');
  assert.equal(h.state.requests.length,1);assert.deepEqual(plain(h.state.requests[0].data.deviceSn),['u']);
  assert.deepEqual(plain({rows:h.state.rows,plan:h.state.plan,history:h.state.history}),original);
});

test('all four locales show daily trend labels and complete single-day conclusions without target suffixes',async()=>{
  const h=dailyNavigationFixture();await h.page.loadReport();
  for(const locale of ['zh-CN','en-US','ar','es']){
    const page=dailyView(h,locale);
    for(const key of ['矩阵当日趋势','矩阵趋势良好','矩阵趋势不足或过量','矩阵趋势不佳','矩阵趋势药后血压','矩阵单日报告趋势说明'])assert.ok(page.$t(key));
    assert.deepEqual(plain(page.trendDays.map(day=>page.trendLabel(day))),
      ['矩阵趋势良好','矩阵趋势不足或过量','矩阵趋势不佳',...Array(4).fill('矩阵状态UPCOMING')].map(key=>messages[locale][key]));
    page.selectDay('2026-11-16');assert.equal(page.verdictTitle,messages[locale]['矩阵结论GOOD_RESPONSE']);
  }
});

test('temporarily hidden controls and blue pending colors remain commented; trend clicks select complete daily reports',()=>{
  const parent=read('components/MedicationReportV3.vue'),child=read('components/MedicationObservationAssessment.vue');
  const active=value=>value.replace(/<!--[\s\S]*?-->/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
  assert.match(parent,/<!--[^]*?class="matrix-tabs"[^]*?-->/);
  assert.doesNotMatch(active(parent).split('<script>')[0],/class="matrix-tabs"/);
  assert.match(child,/<!--[^]*?class="matrix-rate-summary"[^]*?-->/);
  const template=active(child).split('<script>')[0];
  assert.doesNotMatch(template,/matrix-rate-summary|matrix-rate-info|矩阵状态MEASURED|legend-dot measured|dayPending/);
  assert.match(template,/<view v-if="selectedDay" class="matrix-day-detail">/);
  assert.match(template.split('class="matrix-day-detail"')[1],/selectedDay\.post\.controlled\?'矩阵药后已达标':'矩阵药后未达标'/);
  assert.match(template,/矩阵趋势药后血压/);assert.match(template,/@click="selectDay\(day.date\)"/);
  assert.doesNotMatch(active(child).split('<style scoped>')[1],/\.day-measured|\.legend-dot\.measured/);
  assert.match(read('MedicationReminder.vue'),/<MedicationEffectReport daily-navigation/);
});

test('viewing a past date keeps the real clock so later confirmation and post-midnight measurements remain eligible',()=>{
  const h=dailyNavigationFixture(),date='2026-11-17',zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  h.state.plan.reminders[0].times=['23:00'];
  h.state.history=[{kind:'medication',date,time:'23:00',itemIds:['med'],action:'completed',
    scheduledAt:new Date(date+'T23:00:00').getTime(),at:reportNow-1000,confirmedAt:reportNow-1000}];
  h.state.rows=[['2026-11-17T22:30:00',150,95],['2026-11-18T01:00:00',125,75],['2026-11-18T18:00:00',185,125]]
    .map(([time,sbp,dbp])=>({device_id:'cuff',source:'cuff',measuredAt:new Date(time).toISOString(),timezone:zone,sbp,dbp}));
  const report=analysis.buildMedicationReportV5({rows:h.state.rows,plan:h.state.plan,history:h.state.history,days:1,reportDate:date,
    now:reportNow,displayTimezone:zone,reminderBased:true}),g=report.observation_assessment.groups[0];
  assert.equal(report.generated_at,new Date(reportNow).toISOString());assert.deepEqual(plain(report.window),{start:date,end:date,days:1});
  assert.equal(g.pairedDays,1);assert.equal(g.pairs.length,1);assert.equal(g.before.sbp,150);assert.equal(g.after.sbp,125);
  assert.equal(g.conclusion,'GOOD_RESPONSE');assert.deepEqual(plain(report.observation_assessment.risks),[]);
});
