const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),base='pages/tabBar/main/Reminders/';
const read=file=>fs.readFileSync(path.join(root,file),'utf8'),plain=value=>JSON.parse(JSON.stringify(value));
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name=>read(base+'api/'+name+'.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n');
const build=vm.runInNewContext(source+';buildMedicationReportV5',{Date,Intl});
const component=read(base+'components/MedicationObservationAssessment.vue');
const mod=vm.runInNewContext(component.split('<script>')[1].split('</script>')[0].replace('export default','component='));
const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
const at=(date,time)=>Date.parse(date+'T'+time+'+08:00');
const record=(date,time,highPressure,lowPressure)=>({time,highPressure,lowPressure,timestamp:String(at(date,time)/1000)});
function fixture(days=1){
  const date='2026-12-01',item={id:'med',enabled:true,name:'example',dose:'1 mg',times:['13:20'],weekdays:[1,2,3,4,5,6,7]};
  return {days,now:at(date,'17:52:00'),displayTimezone:'Asia/Shanghai',queryAccountId:'example-account',
    plan:{medicationStatus:'taking',reminders:[item],versions:[{id:'v',startedAt:'2026-11-18T00:00:00+08:00',endedAt:null,
      timezone:'Asia/Shanghai',medicationStatus:'taking',items:[item]}]},
    history:[{kind:'medication',date,time:'13:20',action:'completed',itemIds:['med'],at:at(date,'13:20:00'),scheduledAt:at(date,'13:20:00'),recordedTimeZone:'Asia/Shanghai'}],
    rows:[{dateTime:date,deviceSn:'example-account',object:{details:[
      ['13:15:52',119,85],['14:51:39',132,82],['14:56:00',133,82],['15:18:27',132,85],
      ['15:22:43',135,100],['15:23:41',132,82],['15:25:48',85,55],['15:27:05',100,76],['15:52:58',137,86]
    ].map(values=>record(date,...values))}}]};
}
function report(input){const before=JSON.stringify(input),result=build(input);assert.equal(JSON.stringify(input),before);return result;}
function pageFor(assessment,locale='zh-CN'){
  const page={...mod.data(),assessment,$t:(key,args={})=>{
    assert.equal(typeof messages[locale][key],'string',locale+': '+key);
    return messages[locale][key].replace(/\{([^}]+)\}/g,(_,name)=>args[name]);
  }};
  for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
  for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
  return page;
}
function stats(g){return plain({before:g.before,after:g.after,change:g.change,pairs:g.pairs,daily:g.daily,
  measurementCount:g.measurementCount,measurementMean:g.measurementMean,pairedDays:g.pairedDays,targetDays:g.targetDays,
  postTargetRate:g.postTargetRate,overallTargetRate:g.overallTargetRate,responseRate:g.responseRate,lowRate:g.lowRate,riseRate:g.riseRate});}

test('reported 119/85 to 135/100 case keeps the 85/55 alert without replacing its selected-pair verdict',()=>{
  const input=fixture(),result=report(input),assessment=result.observation_assessment,g=assessment.groups[0];
  assert.deepEqual(plain(result.readings.map(row=>[row.time,row.sbp,row.dbp])),[['13:15:52',119,85],['15:22:43',135,100]]);
  assert.equal(g.conclusion,'RECORDED_LOW');assert.equal(g.pairedConclusion,'POOR_CONTROL');
  assert.equal(g.change.state,'CLEAR_RISE');assert.deepEqual(plain(g.change.delta),{sbp:16,dbp:15});
  assert.equal(g.postTargetRate,0);assert.equal(g.measurementCount,2);assert.equal(g.pairedDays,1);
  assert.deepEqual(plain(assessment.risks.map(r=>[r.time,r.sbp,r.dbp,r.codes])),[['15:25:48',85,55,['LOW']]]);
  input.rows[0].object.details=input.rows[0].object.details.filter(row=>row.time!=='15:25:48');
  const clean=report(input);assert.equal(clean.observation_assessment.groups[0].conclusion,'POOR_CONTROL');
  assert.deepEqual(stats(g),stats(clean.observation_assessment.groups[0]),'an unselected alert cannot change pairs, averages, days or rates');
});

for(const locale of ['zh-CN','en-US','ar','es'])test(locale+' keeps the risk heading and shows the actual pair result and tone below it',()=>{
  const a=report(fixture()).observation_assessment,page=pageFor(a,locale);
  assert.equal(page.verdictTitle,messages[locale]['矩阵结论RECORDED_LOW']);assert.equal(page.tone,'danger');
  assert.equal(page.pairedResult(page.group),messages[locale]['矩阵结论POOR_CONTROL']);assert.equal(page.pairedTone,'danger');
  assert.equal(page.pairedConclusion,'POOR_CONTROL');assert.equal(page.changeDirection,'up');
  page.selectedDate='2026-12-01';assert.equal(page.pairedResult(page.selectedDay),messages[locale]['矩阵结论POOR_CONTROL']);
  assert.equal(page.percent(page.group.postTargetRate),'0.0%');
});

for(const [before,after,expected]of[
  [[119,85],[85,55],'LOW_RISK'],[[85,55],[119,85],'LOW_RISK'],[[85,55],[80,50],'PERSISTENT_LOW'],
  [[119,85],[185,125],'SEVERE_HIGH'],[[185,125],[119,85],'SEVERE_HIGH']
])test('selected '+before.join('/')+' to '+after.join('/')+' retains its own '+expected+' assessment',()=>{
  const input=fixture(),date='2026-12-01';input.rows[0].object.details=[record(date,'13:15:52',...before),record(date,'15:22:43',...after)];
  const assessment=report(input).observation_assessment,page=pageFor(assessment);
  assert.equal(page.group.pairedConclusion,expected);assert.equal(page.pairedTone,expected==='PERSISTENT_LOW'?'warning':'danger');
  assert.equal(page.pairedResult(page.group),messages['zh-CN']['矩阵结论'+expected]);
  assert.equal(page.group.daily[0].conclusion,expected);assert.ok(assessment.risks.length);
});

for(const days of [3,7])for(const [extra,overall]of[[[85,55],'RECORDED_LOW'],[[185,125],'SEVERE_HIGH']])
test(days+'-day selected pairs preserve document-2 results alongside '+overall,()=>{
  const input=fixture(days);input.history=[];input.rows=[];
  for(let i=0;i<days;i++){
    const date=new Date(at('2026-12-01','12:00:00')-i*86400000).toISOString().slice(0,10);
    input.history.push({kind:'medication',date,time:'13:20',action:'completed',itemIds:['med'],at:at(date,'13:20:00'),scheduledAt:at(date,'13:20:00')});
    input.rows.push({dateTime:date,deviceSn:'example-account',object:{details:[record(date,'12:50:00',150,95),record(date,'15:20:00',125,75)]}});
  }
  input.rows[0].object.details.push(record('2026-12-01','15:25:48',...extra));
  const result=report(input),page=pageFor(result.observation_assessment);
  assert.equal(page.group.conclusion,overall);assert.equal(page.group.pairedConclusion,'GOOD_RESPONSE_CONTROL');
  assert.equal(page.group.matrix,'multi-day-v2');assert.equal(page.group.pairedDays,days);assert.equal(page.group.targetDays,days);
  assert.equal(page.group.postTargetRate,1);assert.equal(page.group.measurementCount,days*2);assert.equal(page.group.lowRate,0);
  assert.equal(page.pairedTone,'good');assert.equal(page.tone,'danger');
  assert.equal(page.pairedResult(page.group),messages['zh-CN']['矩阵结论GOOD_RESPONSE_CONTROL']);
  input.rows[0].object.details.pop();
  const cleanGroup=report(input).observation_assessment.groups[0];
  assert.deepEqual({...stats(page.group),overallTargetRate:null},{...stats(cleanGroup),overallTargetRate:null},'record alerts do not change dose statistics');
  assert.equal(page.group.overallTargetRate,days/(days*2+1));assert.equal(page.group.overallMeasurementCount,days*2+1);
  assert.equal(cleanGroup.overallTargetRate,0.5);assert.equal(cleanGroup.overallMeasurementCount,days*2);
  for(const row of input.rows.slice(0,2)){row.object.details[1].highPressure=85;row.object.details[1].lowPressure=55;}
  const repeated=pageFor(report(input).observation_assessment);
  assert.equal(repeated.group.pairedConclusion,'RECURRENT_LOW');assert.equal(repeated.pairedTone,'danger');
});

test('an unselected alert cannot force a conclusion for a matrix combination the document does not cover',()=>{
  const input=fixture(),date='2026-12-01';input.rows[0].object.details=[record(date,'12:50:00',120,75),record(date,'15:20:00',126,78),record(date,'15:25:48',85,55)];
  const page=pageFor(report(input).observation_assessment);
  assert.equal(page.group.conclusion,'RECORDED_LOW');assert.equal(page.pairedConclusion,'UNCLASSIFIED');
  assert.equal(page.pairedResult(page.group),messages['zh-CN']['矩阵变化MILD_RISE']);assert.equal(page.pairedTone,'good');
});

test('missing or unconfirmed measurements still do not create an assessable pair',()=>{
  const input=fixture();input.rows[0].object.details=input.rows[0].object.details.filter(row=>row.time!=='13:15:52');
  let page=pageFor(report(input).observation_assessment);
  assert.equal(page.group.change,null);assert.equal(page.group.pairedConclusion,'INSUFFICIENT_DATA');
  assert.equal(page.group.postTargetRate,null);assert.equal(page.group.pairedDays,0);assert.equal(page.tone,'danger');
  input.history=[];page=pageFor(report(input).observation_assessment);
  assert.equal(page.group.change,null);assert.equal(page.assessment.risks.length,0);assert.equal(page.group.measurementCount,0);
});

test('risk-free results and component fallback remain compatible with reports lacking the new field',()=>{
  const input=fixture();input.rows[0].object.details=input.rows[0].object.details.filter(row=>row.time!=='15:25:48');
  const result=report(input).observation_assessment,page=pageFor(result);
  assert.equal(page.group.conclusion,page.group.pairedConclusion);assert.equal(page.pairedTone,page.tone);
  const title=page.pairedResult(page.group);delete result.groups[0].pairedConclusion;
  assert.equal(page.pairedResult(page.group),title);assert.equal(page.pairedTone,page.tone);
});
