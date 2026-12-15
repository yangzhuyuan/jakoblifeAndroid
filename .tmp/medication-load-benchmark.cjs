const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
process.env.TZ='Asia/Shanghai';
const base='pages/tabBar/main/Reminders/api/',backup='.tmp/medication-load-speed-before/';
const input=JSON.parse(fs.readFileSync('.tmp/medication-no-data-20261207-repro.json','utf8'));
const strip=s=>s.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
function setup(old){
  let constructors=0;
  function Format(...args){constructors++;return new Intl.DateTimeFormat(...args);}
  const c=vm.createContext({Date,Intl:{DateTimeFormat:Format},getDeviceTimeZone:()=> 'Asia/Shanghai'});
  for(const name of ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5','medicationSevenDayReport']){
    const file=base+name+'.js',source=old&&fs.existsSync(backup+file)?backup+file:file;
    vm.runInContext(strip(fs.readFileSync(source,'utf8')),c);
  }
  return {run(value){
    const before=constructors,start=performance.now();
    const report=c.buildMedicationReportV5(value);
    const days=c.buildMedicationSevenDayAssessments(value,report.window.end);
    const groups=[...new Set(days.flatMap(day=>day.assessment.groups.map(group=>group.id)))];
    const weekly=groups.map(id=>c.buildMedicationSevenDayReport(days,id));
    const elapsedMs=Number((performance.now()-start).toFixed(2));
    return {elapsedMs,constructors:constructors-before,result:JSON.parse(JSON.stringify({report,days,weekly}))};
  }};
}
const before=setup(true),after=setup(false),timings=[];
for(let i=0;i<5;i++){
  const a=before.run(input),b=after.run(input);assert.deepEqual(b.result,a.result);
  timings.push({before:{ms:a.elapsedMs,formatters:a.constructors},after:{ms:b.elapsedMs,formatters:b.constructors}});
}
let combinations=0;
for(const zone of ['Asia/Shanghai','America/Los_Angeles','Asia/Kathmandu','Pacific/Auckland'])for(const days of [1,3,7]){
  const value={...input,days,displayTimezone:zone};
  assert.deepEqual(after.run(value).result,before.run(value).result);combinations++;
}
console.log(JSON.stringify({case:'sanitized actual report and 7 daily assessments',timings,identicalFullReportCombinations:combinations},null,2));
