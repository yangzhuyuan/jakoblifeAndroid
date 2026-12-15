const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base='pages/tabBar/main/Reminders/',read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const strip=source=>source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name=>strip(read(base+'api/'+name+'.js'))).join('\n');
const api=vm.runInNewContext(source+';({buildMedicationReportV5})',{Date,Intl});
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
const at=(date,time)=>new Date(date+'T'+time).getTime(),plain=value=>JSON.parse(JSON.stringify(value));
const day='2026-11-27';
function fixture(days=1){
  const item={id:'med',enabled:true,times:['17:00'],weekdays:[1,2,3,4,5,6,7]};
  return {days,now:at(day,'23:00:00'),rows:[],history:[],plan:{medicationStatus:'taking',reminders:[item],versions:[
    {id:'v',startedAt:new Date(at('2026-11-01','00:00:00')).toISOString(),timezone:zone,medicationStatus:'taking',items:[item]}]}};
}
const confirmation=(date=day,time='17:00',extra={})=>({kind:'medication',action:'completed',date,time,itemIds:['med'],
  at:at(date,time+':00'),confirmedAt:at(date,time+':00'),...extra});
const reading=(time,sbp=125,dbp=75,date=day)=>({reading_id:date+' '+time,device_id:'cuff',source:'cuff',
  measuredAt:new Date(at(date,time)).toISOString(),local_time:date+' '+time,timezone:zone,sbp,dbp});
function report(input){const before=JSON.stringify(input),result=api.buildMedicationReportV5(input);assert.equal(JSON.stringify(input),before);return result;}
const group=result=>result.observation_assessment.groups[0];

for(const days of [1,3,7])test(days+' day report keeps dose statistics separate from all-period measurements and alerts',()=>{
  const input=fixture(days);input.rows=[reading('14:10:00',185,125),reading('16:45:00',145,90),reading('19:00:00'),reading('21:00:00',85,55)];
  let result=report(input);assert.equal(result.readings.length,0);assert.equal(group(result).measurementCount,0);
  assert.equal(group(result).measurementMean,null);assert.equal(group(result).pairedDays,0);assert.equal(group(result).overallTargetRate,days===1?null:0.25);
  assert.equal(result.observation_assessment.risks.length,days===1?0:2);assert.equal(result.additional_measurements.length,0);
  input.history=[confirmation()];result=report(input);
  assert.deepEqual(plain(result.readings.map(row=>row.time)),['16:45:00','19:00:00']);
  assert.equal(group(result).measurementCount,2);assert.deepEqual(plain(group(result).measurementMean),{sbp:135,dbp:82.5});
  assert.equal(group(result).pairedDays,1);assert.equal(group(result).overallTargetRate,days===1?0.5:0.25);
  assert.equal(group(result).postTargetRate,1);assert.equal(result.observation_assessment.risks.length,days===1?0:2);
  assert.equal(result.additional_measurements.length,2);assert.equal(group(result).pairs[0].confirmed,true);
});

for(const action of ['undone','snoozed','explicitly_missed','reminded'])test(action+' never supplies a confirmed dose',()=>{
  const input=fixture();input.rows=[reading('16:30:00',150,95),reading('19:00:00')];
  input.history=[confirmation(day,'17:00',{action})];assert.equal(report(input).readings.length,0);
  if(action!=='reminded'){
    input.history=[confirmation(),confirmation(day,'17:00',{action,at:at(day,'20:00:00')})];
    assert.equal(report(input).readings.length,0,'latest status overrides earlier confirmation');
  }
});

test('confirmation must match dose date, time and every medication ID; BP acknowledgements cannot substitute',()=>{
  const input=fixture();input.rows=[reading('16:30:00',150,95),reading('19:00:00')];
  for(const event of [confirmation('2026-11-26'),confirmation(day,'16:00'),confirmation(day,'17:00',{itemIds:['other']}),
    confirmation(day,'17:00',{kind:'bp'}),confirmation(day,'17:00',{confirmedAt:null}),confirmation(day,'17:00',{at:input.now+1})]){
    input.history=[event];assert.equal(report(input).readings.length,0);
  }
  input.plan.reminders.push({...input.plan.reminders[0],id:'second'});
  input.plan.versions[0].items=input.plan.reminders;
  input.history=[confirmation()];assert.equal(report(input).readings.length,0);
  input.history=[confirmation(day,'17:00',{itemIds:['med','second']})];assert.equal(report(input).readings.length,2);
  input.history.push(confirmation(day,'17:00',{itemIds:['med'],action:'undone',at:at(day,'20:00:00')}));
  assert.equal(report(input).readings.length,0,'undoing one item cannot reuse the other item’s confirmation');
});

test('window boundaries and incomplete pairs do not admit unrelated readings',()=>{
  const input=fixture();input.history=[confirmation()];
  input.rows=['15:59:59','16:00:00','16:29:59','16:30:00','16:59:59','17:00:00','17:00:01','18:29:59','18:30:00','19:30:00','19:30:01'].map(time=>reading(time));
  let result=report(input);assert.deepEqual(plain(result.readings.map(row=>row.time)),['16:30:00','19:30:00']);
  input.rows=[reading('14:10:00',185,125),reading('19:00:00')];result=report(input);
  assert.equal(group(result).measurementCount,1);assert.equal(group(result).pairedDays,0);
  assert.equal(group(result).before,null);assert.equal(group(result).after,null);assert.equal(group(result).postTargetRate,null);
});

test('an in-window nonselected risk remains visible, while out-of-window risk does not affect the medication report',()=>{
  const input=fixture();input.history=[confirmation()];input.rows=[reading('16:30:00',150,95),reading('19:00:00'),reading('19:15:00',185,125)];
  const result=report(input);assert.equal(group(result).after.sbp,125);assert.equal(group(result).conclusion,'SEVERE_HIGH');
  assert.equal(result.observation_assessment.risks.length,1);assert.equal(group(result).measurementCount,2);assert.equal(group(result).measurementMean.sbp,137.5);assert.equal(group(result).overallTargetRate,0.5);
});

test('multi-day denominators include only confirmed paired days',()=>{
  const input=fixture(3);
  for(const date of ['2026-11-25','2026-11-26','2026-11-27'])input.rows.push(reading('16:30:00',150,95,date),reading('19:00:00',125,75,date));
  input.history=[confirmation('2026-11-25'),confirmation('2026-11-27')];
  const result=report(input);assert.equal(group(result).pairedDays,2);assert.equal(group(result).targetDays,2);
  assert.equal(group(result).measurementCount,4);assert.equal(group(result).daily[1].measurementCount,0);assert.equal(group(result).postTargetRate,1);
});

test('a midnight confirmed window includes its previous-day pre-dose reading in the same report day',()=>{
  const input=fixture();input.plan.reminders[0].times=['00:15'];input.history=[confirmation(day,'00:15')];
  input.rows=[reading('23:45:00',150,95,'2026-11-26'),reading('02:15:00')];
  const result=report(input);assert.equal(result.readings.length,2);assert.equal(group(result).daily[0].measurementCount,2);
  assert.equal(group(result).pairedDays,1);assert.equal(group(result).pairs[0].doseAt,at(day,'00:15:00'));
});


test('17:00 dose prefers the later half-hour around 16:30 and 19:00 even when an earlier reading is closer',()=>{
 const input=fixture();input.history=[confirmation()];
 input.rows=[reading('14:10:00',180,120),reading('16:05:00',160,95),reading('16:20:00',150,95),
   reading('16:45:00',110,70),reading('18:55:00',145,90),reading('19:04:00',125,75),reading('19:25:00',100,65)];
 let result=report(input),g=group(result);assert.equal(g.measurementCount,2);assert.deepEqual(plain(result.readings.map(row=>row.time)),['16:45:00','19:04:00']);assert.equal(g.measurementMean.sbp,117.5);assert.equal(g.overallTargetRate,1);assert.equal(result.additional_measurements.length,2);assert.equal(g.pairedDays,1);assert.deepEqual(plain(g.before),{sbp:110,dbp:70});
 assert.deepEqual(plain(g.after),{sbp:125,dbp:75});assert.equal(g.conclusion,'UNCLASSIFIED');assert.equal(g.postTargetRate,1);
 assert.deepEqual(plain(g.pairs[0].readingIds),['cuff|2026-11-27 16:45:00','cuff|2026-11-27 19:04:00']);
 input.rows.reverse();assert.deepEqual(plain(group(report(input)).pairs[0].readingIds),plain(g.pairs[0].readingIds));
 input.history.push(confirmation(day,'17:00',{action:'undone',at:at(day,'20:00:00')}));
 assert.equal(report(input).readings.length,0);assert.equal(group(report(input)).postTargetRate,null);
});

test('IANA measurementTimezone supplies the original clock for matching after the phone travels',()=>{
 const input=fixture();input.days=3;input.now=Date.parse('2026-11-28T05:00:00Z');input.displayTimezone='Asia/Shanghai';
 input.plan.versions[0].timezone='Asia/Shanghai';
 input.history=[{...confirmation(),at:Date.parse('2026-11-28T01:00:00Z'),confirmedAt:Date.parse('2026-11-28T01:00:00Z')}];
 input.rows=[{reading_id:'before',device_id:'cuff',source:'cuff',measuredAt:'2026-11-28T00:20:00Z',measurementTimezone:'America/Los_Angeles',sbp:150,dbp:95},
   {reading_id:'after',device_id:'cuff',source:'cuff',measuredAt:'2026-11-28T03:04:00Z',measurementTimezone:'America/Los_Angeles',sbp:125,dbp:75}];
 const g=group(report(input));assert.equal(g.pairedDays,1);assert.equal(g.conclusion,'SINGLE_DAY_OBSERVATION');
 assert.equal(g.pairs[0].doseAt,Date.parse('2026-11-28T01:00:00Z'));assert.equal(g.pairs[0].beforeAt,Date.parse('2026-11-28T00:20:00Z'));
 assert.equal(g.postTargetRate,1);assert.equal(g.daily.find(d=>d.valid).conclusion,'GOOD_RESPONSE');
});


for(const [label,values,expected,targetDays] of [
 ['sustained clear reduction',[[150,95,125,75],[150,95,125,75],[150,95,125,75]],'GOOD_RESPONSE_CONTROL',3],
 ['before and after controlled',[[120,75,122,76],[120,75,122,76],[120,75,122,76]],'SUSTAINED_CONTROL',3],
 ['partially controlled',[[160,95,125,75],[160,95,125,75],[160,95,140,88]],'PARTIAL_CONTROL',2],
 ['response with insufficient control',[[160,95,125,75],[160,95,140,88],[160,95,140,88]],'INSUFFICIENT_CONTROL',1],
 ['no clear response',[[150,95,149,94],[150,95,149,94],[150,95,149,94]],'NO_CLEAR_RESPONSE',0],
 ['persistent rise',[[145,90,160,100],[145,90,160,100],[145,90,160,100]],'SUSTAINED_POOR',0],
 ['inconsistent days',[[150,95,125,75],[120,75,140,90],[150,95,125,75]],'UNSTABLE',2],
 ['excessive drop',[[130,80,95,62],[120,75,122,76],[120,75,122,76]],'EXCESSIVE_DROP',2],
 ['one low day',[[130,80,85,55],[120,75,122,76],[120,75,122,76]],'LOW_RISK',2],
 ['repeated low days',[[130,80,85,55],[130,80,85,55],[120,75,122,76]],'RECURRENT_LOW',1]
])test('document multiday matrix: '+label+' reaches the actual report and displayed assessment',()=>{
 const input=fixture(3);values.forEach(([bs,bd,as,ad],i)=>{
   const date='2026-11-'+(25+i);input.history.push(confirmation(date));
   input.rows.push(reading('16:20:00',bs,bd,date),reading('19:04:00',as,ad,date));
 });
 const result=report(input),g=group(result);assert.equal(g.conclusion,expected);assert.equal(g.targetDays,targetDays);
 assert.equal(g.pairedDays,3);assert.equal(g.postTargetRate,targetDays/3);
 const text=read(base+'components/MedicationObservationAssessment.vue');
 const component=vm.runInNewContext(text.split('<script>')[1].split('</script>')[0].replace('export default','component='));
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
 for(const locale of ['zh-CN','en-US','ar','es']){
   const page={...component.data(),assessment:result.observation_assessment,$t:(key,args={})=>messages[locale][key].replace(/\{([^}]+)\}/g,(_,name)=>args[name])};
   for(const [key,fn] of Object.entries(component.methods))page[key]=fn.bind(page);
   for(const [key,fn] of Object.entries(component.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
   assert.equal(page.verdictTitle,messages[locale]['矩阵结论'+expected]);
   assert.equal(page.percent(g.postTargetRate),(targetDays/3*100).toFixed(1)+'%');
 }
});
