const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'../pages/tabBar/main/Reminders');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const messages=vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../pages/api/language.js'),'utf8').replace('export default','(')+')');
const plain=value=>JSON.parse(JSON.stringify(value));
function component(name,extra={}){return vm.runInNewContext(read('components/'+name+'.vue').split('<script>')[1].split('</script>')[0].replace(/import[\s\S]*?from ['"][^'"]+['"]/g,'').replace('export default','component='),{console,Date,...extra});}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setupReport(){
  const memory=new Map([['token','t'],['userid','u']]);const state={requests:[],clipboard:[],builds:[],plan:{medicationStatus:'unknown',reminders:[],versions:[]},history:[]};
  const uni={getStorageSync:k=>memory.get(k),setClipboardData:o=>state.clipboard.push(o.data)};
  const mod=component('MedicationReportV3',{uni,
    localReminderDate:date=>date.toISOString().slice(0,10),
    createMedicationReminderStore:()=>({loadPlan:async()=>{if(state.waitPlan)await state.waitPlan;return state.plan;}}),
    createHealthReminderStore:()=>({loadMedicationReportHistory:async()=>state.history}),
    buildMedicationReport:input=>{state.builds.push(input);return {window:{days:input.days},readings:input.rows};}});
  const page={enabled:true,days:7,$url_APP_IP:'test',$url_query_log_v2:'/query',$t:key=>messages['en-US'][key]||key,$get:async()=>{},$post:async(url,data)=>{state.requests.push({url,data});if(state.waitPressure)await state.waitPressure;return {code:state.fail?500:200,data:state.rows||[{dateTime:'2026-11-16',object:{details:[{time:'08:00',highPressure:130,lowPressure:80}]}}]};}};
  Object.assign(page,mod.data());for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
  return {page,mod,state,memory};
}
test('V3 report exposes 1/3/7/30-day views and queries existing pressure API without writes',async()=>{
  const h=setupReport();assert.deepEqual(plain(h.page.ranges),[1,3,7,30]);
  for(const days of h.page.ranges){h.page.days=days;await h.page.loadReport();assert.equal(h.page.report.window.days,days);}
  assert.ok(h.state.requests.every(r=>r.url==='test/query'&&r.data.dataType==='pressure'));
  assert.ok(h.state.builds.every(input=>input.history===h.state.history&&input.plan===h.state.plan));
  h.page.exportReport();const exported=JSON.parse(h.state.clipboard[0]);assert.equal(exported.input.rows.length,1);assert.equal(exported.input.plan.medicationStatus,'unknown');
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
  h.page.exportReport();assert.equal(h.state.clipboard.length,0);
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
