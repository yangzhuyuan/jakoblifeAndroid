const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const api=vm.runInNewContext(['healthReminders','medicationObservationAssessment'].map(name=>read('pages/tabBar/main/Reminders/api/'+name+'.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/export /g,'')).join('\n')+';({observationBPState,observationBPChange,observationPair,observationMultiDay,buildMedicationObservationAssessment})',{Date});
const plain=value=>JSON.parse(JSON.stringify(value)),bp=(sbp,dbp)=>({sbp,dbp});
const at=(day,hour,minute=0)=>new Date(2026,10,day,hour,minute).getTime();
const target={source:'doctor',confirmed:true,sbp:135,dbp:85};
function fixture(days=7){
 const input={days,now:at(26,23,59),startedAt:at(1,0),target,readings:[],doses:[],medicationStatus:'taking'};
 for(let day=27-days;day<=26;day++) addDay(input,day,[151,94],[130,80]);
 return input;
}
function addDay(input,day,before,after,extra={}){
 const date='2026-11-'+day;
 input.doses.push({id:'med',date,time:'12:00',actualAt:at(day,12),state:'confirmed'});
 for(const [hour,minute,values]of[[11,30,before],[14,0,after]]) input.readings.push({id:date+'-'+hour,date,time:hour+':'+minute,at:at(day,hour,minute),...bp(...values),
  observationEligible:true,device:'cuff-device',source:'cuff',mode:'manual',...extra});
}
function matrixDay(before,after){
 const day=api.observationPair(bp(...before),bp(...after),target);
 return {...day,low:day.post.low,severe:day.pre.severe||day.post.severe,excessive:day.conclusion==='EXCESSIVE_DROP'};
}
test('BP confirmations are deduplicated, undo-aware and never create BP readings or medication pairs',()=>{
 const input=fixture(3),event={kind:'bp',date:'2026-11-26',time:'10:00',at:at(26,10,16),itemIds:['bp1','bp2'],action:'completed'};
 input.readings=[];input.bpHistory=[event,{...event,id:'check-bp1',itemIds:['bp1']},
  {...event,kind:'medication'}, {...event,action:'reminded'}, {...event,date:'2026-11-23',at:at(23,10)},
  {...event,date:'2026-11-27',at:at(27,10)}];
 let result=api.buildMedicationObservationAssessment(input);
 assert.equal(result.bpConfirmedCount,1);assert.equal(result.groups.length,0);assert.equal(result.confirmedCount,0);
 assert.equal(result.confirmationDays[2].bpConfirmedCount,1);assert.equal(result.risks.length,0);
 input.bpHistory.push({...event,action:'undone',at:event.at+1});
 result=api.buildMedicationObservationAssessment(input);assert.equal(result.bpConfirmedCount,0);
 input.bpHistory.push({kind:'bp',action:'measured',id:'legacy-measurement',itemIds:[],date:event.date,time:'',at:event.at+2});
 result=api.buildMedicationObservationAssessment(input);assert.equal(result.bpConfirmedCount,1);assert.equal(result.groups.length,0);
});
test('existing valid pairs and source requirements do not change when BP reminder confirmations are supplied',()=>{
 const input=fixture(1),before=plain(api.buildMedicationObservationAssessment(input));
 input.bpHistory=[{kind:'bp',date:'2026-11-26',time:'10:00',at:at(26,10,16),itemIds:['bp'],action:'completed'}];
 let result=api.buildMedicationObservationAssessment(input),group=result.groups[0];
 assert.equal(result.bpConfirmedCount,1);assert.deepEqual(plain(group.change),before.groups[0].change);
 assert.equal(group.pairedDays,before.groups[0].pairedDays);assert.equal(group.postTargetRate,before.groups[0].postTargetRate);
 assert.equal(group.daily[0].bpConfirmedCount,1);assert.equal(group.daily[0].measurementCount,2);
 input.readings.forEach(row=>row.source='unknown');group=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(group.pairedDays,0);assert.equal(group.conclusion,'SOURCE_UNKNOWN');
});

for (const days of [1,3,7]) test(`${days}-day report counts same-time medication and BP confirmations once despite separate clicks`,()=>{
 const input=fixture(days),before=plain(api.buildMedicationObservationAssessment(input));
 const event=(kind,time,index)=>({kind,date:'2026-11-26',time,itemIds:[kind+index],action:'completed',
  at:at(26,15)+index*1000,confirmedAt:at(26,15)+index*1000});
 input.history=Array.from({length:5},(_,index)=>event('medication','12:00',index));
 input.bpHistory=['11:30','14:00'].flatMap(time=>Array.from({length:5},(_,index)=>event('bp',time,index)));
 const original=JSON.stringify(input),result=api.buildMedicationObservationAssessment(input);
 assert.equal(result.confirmedCount,1);assert.equal(result.bpConfirmedCount,2);
 const daily=result.confirmationDays.find(day=>day.date==='2026-11-26');
 assert.equal(daily.confirmedCount,1);assert.equal(daily.bpConfirmedCount,2);
 assert.equal(result.groups[0].daily.find(day=>day.date==='2026-11-26').confirmedCount,1);
 assert.equal(result.groups[0].daily.find(day=>day.date==='2026-11-26').bpConfirmedCount,2);
 assert.equal(result.confirmationDays.reduce((sum,day)=>sum+day.confirmedCount,0),result.confirmedCount);
 assert.equal(result.confirmationDays.reduce((sum,day)=>sum+day.bpConfirmedCount,0),result.bpConfirmedCount);
 assert.deepEqual(plain(result.groups[0].change),before.groups[0].change);
 assert.equal(result.groups[0].pairedDays,before.groups[0].pairedDays);
 assert.equal(JSON.stringify(input),original);
});

for (const kind of ['medication','bp']) test(`${kind} counts retain distinct dates/times, normalize equivalent clocks and respect per-item undo`,()=>{
 const input={...fixture(3),readings:[],doses:[]},history=kind==='bp'?'bpHistory':'history',count=kind==='bp'?'bpConfirmedCount':'confirmedCount';
 const event=(date,time,id,when,action='completed')=>({kind,date,time,itemIds:[id],at:when,action});
 input[history]=[
  event('2026-11-25','12:00','yesterday',at(25,12)),
  event('2026-11-26','12:00','one',at(26,12)),
  event('2026-11-26','12:00:00','two',at(26,12,1)),
  event('2026-11-26','18:00','evening',at(26,18)),
  event('2026-11-26','19:00','skipped',at(26,19),'snoozed'),
  event('2026-11-27','12:00','future',at(27,12))
 ];
 let result=api.buildMedicationObservationAssessment(input);
 assert.equal(result[count],3);assert.equal(result.confirmationDays[1][count],1);assert.equal(result.confirmationDays[2][count],2);
 input[history].push(event('2026-11-26','12:00','one',at(26,12,2),'undone'));
 assert.equal(api.buildMedicationObservationAssessment(input)[count],3,'another item in the same time slot is still confirmed');
 input[history].push(event('2026-11-26','12:00:00','two',at(26,12,3),'undone'));
 assert.equal(api.buildMedicationObservationAssessment(input)[count],2,'all items in the time slot have been undone');
 input[history].push(event('2026-11-26','12:00','one',at(26,12,4)));
 assert.equal(api.buildMedicationObservationAssessment(input)[count],3,'reconfirming restores one occurrence');
});
test('confirmation-only report and daily detail acknowledge BP completion without claiming numeric data',()=>{
 const source=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
 const mod=vm.runInNewContext(source.split('<script>')[1].split('</script>')[0].replace('export default','component='));
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')')['zh-CN'];
 const event={date:'2026-11-26',time:'10:00',at:at(26,10,16),itemIds:['one'],action:'completed'};
 const input={...fixture(3),readings:[],history:[{...event,kind:'medication'}],bpHistory:[{...event,kind:'bp'}]};
 const page={...mod.data(),assessment:api.buildMedicationObservationAssessment(input),$t:(key,args={})=>messages[key].replace(/\{([^}]+)\}/g,(_,name)=>args[name])};
 for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
 for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
 assert.equal(page.verdictTitle,'服药、测量均已确认');assert.match(page.summaryDetail,/测量操作已确认/);
 assert.equal(page.group.measurementCount,0);assert.equal(page.group.before,null);assert.equal(page.group.pairedDays,0);
 page.selectedDate='2026-11-26';assert.equal(page.selectedDay.status,'CONFIRMED');assert.equal(page.selectedDay.bpConfirmedCount,1);
 assert.equal(page.dayTone(page.selectedDay),'missing');assert.equal(page.dayPending(page.selectedDay),true);
 assert.equal(page.dayPending({...page.selectedDay,status:'TARGET'}),false);
});
test('V2 prioritizes a confirmed doctor target and otherwise uses the document reference range',()=>{
 assert.equal(api.observationBPState(bp(120,75)).controlled,true);
 assert.equal(api.observationBPState(bp(134,84),target).controlled,true);
 assert.equal(api.observationBPState(bp(135,85),target).controlled,false);
 assert.equal(api.observationBPState(bp(134,84),{...target,confirmed:false}).controlled,false);
 assert.equal(api.observationBPState(bp(89,65),target).low,true);
 assert.equal(api.observationBPState(bp(100,64),target).nearLow,true);
 assert.equal(api.observationBPState(bp(185,55),target).severe,true);
 assert.equal(api.observationBPState(bp(185,55),target).low,true);
});
test('decrease is pre minus post with exact thresholds and opposite-direction handling',()=>{
 for(const [s,d,state]of[[10,0,'CLEAR_DROP'],[0,5,'CLEAR_DROP'],[9.9,0,'MILD_DROP'],[5,0,'MILD_DROP'],[0,3,'MILD_DROP'],[4.9,-2.9,'STABLE'],
  [-10,0,'CLEAR_RISE'],[0,-5,'CLEAR_RISE'],[-5,0,'MILD_RISE'],[10,-5,'INCONSISTENT']]){
  const result=api.observationBPChange(bp(150,90),bp(150-s,90-d));assert.equal(result.state,state);assert.ok(Math.abs(result.sbp-s)<1e-10);
 }
});
test('daily matrix covers all ten specified cases without inventing scores',()=>{
 for(const [before,after,conclusion]of[
  [[151,94],[130,80],'GOOD_RESPONSE'],[[160,95],[145,88],'INSUFFICIENT_CONTROL'],[[150,95],[149,94],'NO_CLEAR_RESPONSE'],
  [[150,95],[160,100],'POOR_CONTROL'],[[120,75],[120,75],'MAINTAINED'],[[125,78],[118,74],'MAINTAINED'],
  [[120,75],[95,62],'EXCESSIVE_DROP'],[[120,75],[88,58],'LOW_RISK'],[[120,75],[140,90],'ABNORMAL_RISE'],[[88,58],[85,55],'PERSISTENT_LOW']]){
  const result=api.observationPair(bp(...before),bp(...after),target);assert.equal(result.conclusion,conclusion);assert.equal(result.responseScore,undefined);
 }
 assert.equal(api.observationPair(bp(150,80),bp(135,90),target).conclusion,'INCONSISTENT');
 assert.equal(api.observationPair(bp(140,88),bp(135,85),target).conclusion,'PARTIAL_RESPONSE');
});
test('V2 seven-day example is computed from actual fixtures: 151/94, 133/83, 18/11, 4/7',()=>{
 const input=fixture();input.readings=[];input.doses=[];
 const after=[[124,76],[128,78],[139,88],[130,80],[139,88],[132,82],[139,89]];
 after.forEach((value,index)=>addDay(input,20+index,[151,94],value));
 const original=JSON.stringify(input),result=api.buildMedicationObservationAssessment(input),group=result.groups[0];
 assert.deepEqual(plain(group.before),bp(151,94));assert.deepEqual(plain(group.after),bp(133,83));
 assert.equal(group.change.sbp,18);assert.equal(group.change.dbp,11);assert.equal(group.targetDays,4);
 assert.equal((group.postTargetRate*100).toFixed(1),'57.1');assert.equal(group.pairedDays,7);
 assert.equal(group.conclusion,'PARTIAL_CONTROL');assert.equal(group.responseRate,1);assert.equal(group.lowRate,0);
 assert.equal(group.score,undefined);assert.equal(group.dimensions,undefined);assert.equal(JSON.stringify(input),original);
 assert.deepEqual(plain(group.daily.map(day=>day.status)),['TARGET','TARGET','HIGH','TARGET','HIGH','TARGET','HIGH']);
});
test('3- and 7-day 80%/50%/60% boundaries use the actual denominator',()=>{
 for(const [days,targetDays,expected]of[[3,3,'GOOD_RESPONSE_CONTROL'],[3,2,'PARTIAL_CONTROL'],[3,1,'INSUFFICIENT_CONTROL'],
  [7,7,'GOOD_RESPONSE_CONTROL'],[7,6,'GOOD_RESPONSE_CONTROL'],[7,5,'PARTIAL_CONTROL'],[7,4,'PARTIAL_CONTROL'],[7,3,'INSUFFICIENT_CONTROL']]){
  const daily=Array.from({length:days},(_,i)=>matrixDay([155,98],i<targetDays?[130,80]:[140,88]));
  assert.equal(api.observationMultiDay(daily).conclusion,expected);
 }
 for(const [days,dropDays,expected]of[[3,2,'PARTIAL_CONTROL'],[3,1,'UNCLASSIFIED'],[7,5,'PARTIAL_CONTROL'],[7,4,'UNCLASSIFIED']]){
  const daily=Array.from({length:days},(_,i)=>i<dropDays?matrixDay([155,98],[130,80]):matrixDay([132,82],[132,82]));
  // Keep the target count in the partial-control band without changing response directions.
  daily.slice(days===3?2:4).forEach(day=>{day.post.controlled=false;day.post.high=true;});
  assert.equal(api.observationMultiDay(daily).conclusion,expected);
 }
});
test('stable control, absent response, persistent rise and direction changes have separate conclusions',()=>{
 assert.equal(api.observationMultiDay(Array.from({length:3},()=>matrixDay([120,75],[120,75]))).conclusion,'SUSTAINED_CONTROL');
 assert.equal(api.observationMultiDay(Array.from({length:3},()=>matrixDay([150,95],[149,94]))).conclusion,'NO_CLEAR_RESPONSE');
 assert.equal(api.observationMultiDay(Array.from({length:3},()=>matrixDay([140,88],[155,98]))).conclusion,'SUSTAINED_POOR');
 assert.equal(api.observationMultiDay([matrixDay([155,98],[130,80]),matrixDay([130,80],[150,95]),matrixDay([155,98],[130,80])]).conclusion,'UNSTABLE');
});
test('risk priority overrides good average values and repeated low BP is counted by day',()=>{
 const input=fixture(3);input.readings.forEach(row=>Object.assign(row,bp(120,75)));
 input.readings.filter(row=>row.at===at(25,14)||row.at===at(26,14)).forEach(row=>Object.assign(row,bp(85,55)));
 let report=api.buildMedicationObservationAssessment(input);assert.equal(report.groups[0].conclusion,'RECURRENT_LOW');
 assert.equal(report.groups[0].lowDays,2);assert.equal(report.groups[0].lowRate,2/3);
 input.readings.push({...input.readings[0],id:'alert',date:'2026-11-26',at:at(26,14,15),time:'14:15',sbp:185,dbp:55});
 report=api.buildMedicationObservationAssessment(input);assert.equal(report.groups[0].conclusion,'SEVERE_HIGH');
 assert.deepEqual(plain(report.risks.find(r=>r.id==='alert').codes),['SEVERE_HIGH','LOW','MIXED']);
});
test('days without measurements are missing and excluded from rates, and one day is not called a multiday trend',()=>{
 const input=fixture(7);input.readings=input.readings.filter(row=>row.date>='2026-11-23');
 let group=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(group.pairedDays,4);assert.equal(group.postTargetRate,1);assert.equal(group.daily.length,7);
 assert.equal(group.daily.filter(day=>day.status==='MISSING').length,3);
 input.readings=input.readings.filter(row=>row.date==='2026-11-26');group=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(group.pairedDays,1);assert.equal(group.conclusion,'SINGLE_DAY_OBSERVATION');
});
test('unknown dose time, source, regimen or medication status cannot fabricate valid assessment days',()=>{
 for(const mutate of [input=>{input.doses[0].actualAt=null;},input=>{input.readings.forEach(row=>row.source='unknown');},
  input=>{input.startedAt=null;},input=>{input.medicationStatus='unknown';}]){
  const input=fixture(1);mutate(input);const group=api.buildMedicationObservationAssessment(input).groups[0];
  assert.equal(group.pairedDays,0);assert.equal(group.postTargetRate,null);assert.notEqual(group.daily[0].status,'TARGET');
  const included=input.doses[0].actualAt!=null&&input.medicationStatus==='taking';
  assert.equal(group.measurementCount,included?2:0);assert.equal(group.measuredDays,included?1:0);assert.equal(group.daily[0].measurementCount,included?2:0);
  assert.deepEqual(plain(group.measurementMean),included?bp(140.5,87):null);assert.deepEqual(plain(group.daily[0].measurementMean),included?bp(140.5,87):null);
  assert.equal(group.before,null);assert.equal(group.after,null);assert.equal(group.change,null);
 }
 const input=fixture(1);input.target=null;const group=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(group.pairedDays,1);assert.equal(group.postTargetRate,0);assert.equal(group.conclusion,'INSUFFICIENT_CONTROL');
 assert.equal(group.daily[0].post.state,'NEAR_TARGET','130/80 is near the reference target, not the high BP band');
});
test('AI and separate devices are not pooled; invalid and out-of-window readings do not affect statistics',()=>{
 const input=fixture(1);input.readings.push(...input.readings.map(row=>({...row,id:row.id+'ai',source:'AI_PPG',sbp:110,dbp:70})),
  ...input.readings.slice(0,2).map(row=>({...row,id:row.id+'device2',device:'other'})),
  {...input.readings[0],id:'invalid',sbp:70,dbp:80},{...input.readings[0],id:'quality',observationEligible:false},
  {...input.readings[0],id:'old',date:'2026-11-25',at:at(25,12)},{...input.readings[0],id:'future',at:at(27,12)});
 const groups=api.buildMedicationObservationAssessment(input).groups;assert.equal(groups.length,3);
 assert.ok(groups.every(group=>group.validReadings===2));
 assert.ok(groups.every(group=>group.measurementCount===2&&group.daily[0].measurementCount===2));
 const ai=groups.find(group=>group.kind==='AI');assert.equal(ai.overallTargetRate,null);assert.equal(ai.pairedDays,0);
 assert.deepEqual(plain(ai.measurementMean),bp(110,70));
 assert.deepEqual(plain(groups.find(group=>group.kind==='CUFF').measurementMean),bp(140.5,87));
});
test('an unpaired measurement day has a daily summary while only paired days contribute to medication metrics',()=>{
 const input=fixture(3);input.readings=input.readings.filter(row=>row.date!=='2026-11-24'&&row.at!==at(25,14));
 const original=JSON.stringify(input),group=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(group.measurementCount,3);assert.equal(group.measuredDays,2);assert.equal(group.pairedDays,1);
 assert.deepEqual(plain(group.daily.map(day=>day.status)),['MISSING','MEASURED','TARGET']);
 assert.deepEqual(plain(group.daily.map(day=>day.measurementCount)),[0,1,2]);
 assert.deepEqual(plain(group.daily[1].measurementMean),bp(151,94));
 assert.equal(group.daily[1].valid,false);assert.equal(group.postTargetRate,1);
 assert.deepEqual(plain(group.before),bp(151,94));assert.deepEqual(plain(group.after),bp(130,80));
 assert.equal(JSON.stringify(input),original);
});
test('measurements before a regimen change contribute only to all-period BP statistics, never dose assessment',()=>{
 const input=fixture(3);input.startedAt=at(26,0);
 input.readings.filter(row=>row.date<'2026-11-26').forEach(row=>Object.assign(row,bp(110,70)));
 const group=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(group.measurementCount,2);assert.equal(group.measuredDays,1);assert.equal(group.validReadings,2);
 assert.equal(group.pairedDays,1);assert.equal(group.overallTargetRate,5/6);assert.equal(group.overallMeasurementCount,6);
 assert.deepEqual(plain(group.daily.map(day=>day.status)),['MISSING','MISSING','TARGET']);
 assert.equal(group.daily[0].measurementMean,null);
 assert.deepEqual(plain(group.before),bp(151,94));assert.deepEqual(plain(group.after),bp(130,80));
 input.startedAt=at(26,23);const old=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(old.measurementCount,0);assert.equal(old.pairedDays,0);assert.equal(old.overallTargetRate,5/6);
 assert.equal(old.before,null);assert.equal(old.after,null);assert.equal(old.change,null);
});
test('assessment component distinguishes measured days, missing days and paired days in its existing report',()=>{
 const source=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
 const mod=vm.runInNewContext(source.split('<script>')[1].split('</script>')[0].replace('export default','component='));
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')')['zh-CN'];
 const input=fixture(3);input.readings=input.readings.filter(row=>row.date==='2026-11-25');input.readings.forEach(row=>row.source='unknown');
 const page={...mod.data(),assessment:api.buildMedicationObservationAssessment(input),$t:(key,args={})=>messages[key].replace(/\{([^}]+)\}/g,(_,name)=>args[name])};
 for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
 for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
 assert.equal(page.measurementOverview,true);assert.match(page.summaryDetail,/1 \/ 3 天共 2 次测量/);
 assert.deepEqual(plain(page.group.daily.map(day=>page.dayTone(day))),['missing','missing','missing']);
 page.selectedDate='2026-11-25';assert.deepEqual(plain(page.selectedDay.measurementMean),bp(140.5,87));
 page.assessment=api.buildMedicationObservationAssessment(fixture(3));assert.equal(page.measurementOverview,false);
 assert.deepEqual(plain(page.group.daily.map(day=>page.dayTone(day))),['target','target','target']);
 page.assessment=api.buildMedicationObservationAssessment({...input,readings:[]});assert.equal(page.measurementOverview,false);
 assert.equal(page.group.measurementCount,0);assert.equal(page.group.daily[0].measurementMean,null);
});
test('calendar labels follow translated weekdays and device wording never upgrades unknown or AI sources',()=>{
 const source=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
 const mod=vm.runInNewContext(source.split('<script>')[1].split('</script>')[0].replace('export default','component='),{Date});
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
 const input=fixture(7);input.readings.forEach(row=>row.source='unknown');
 input.window={start:'2026-11-23',end:'2026-11-29'};
 const page={...mod.data(),assessment:api.buildMedicationObservationAssessment(input),$t:key=>messages['zh-CN'][key]};
 for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
 for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
 const weekdays=['周一','周二','周三','周四','周五','周六','周日'];
 for(const locale of ['zh-CN','en-US','ar','es']){
  page.$t=key=>messages[locale][key];
  assert.deepEqual(plain(page.group.daily.map(day=>page.dayLabel(day))),weekdays.map(key=>messages[locale][key]));
  assert.equal(page.verdictTitle,messages[locale]['矩阵设备来源说明']);
  assert.match(page.sourceLabels[0],new RegExp(messages[locale]['矩阵来源DEVICE']));
 }
 assert.equal(page.group.kind,'UNKNOWN');assert.equal(page.group.pairedDays,0);assert.equal(page.group.postTargetRate,null);
 assert.equal(page.group.daily[4].status,'UPCOMING');assert.equal(page.dayTone(page.group.daily[4]),'upcoming');
 input.readings.forEach(row=>row.source='AI_PPG');page.assessment=api.buildMedicationObservationAssessment(input);
 assert.equal(page.verdictTitle,messages.es['矩阵结论SOURCE_UNKNOWN']);assert.equal(page.group.pairedDays,0);
 assert.ok(page.sourceLabels[0].startsWith(messages.es['用药评估来源AI']));
 input.readings.forEach(row=>{row.source='unknown';row.device='';});page.assessment=api.buildMedicationObservationAssessment(input);
 assert.equal(page.verdictTitle,messages.es['矩阵结论SOURCE_UNKNOWN']);
 page.assessment=api.buildMedicationObservationAssessment({...input,readings:[]});
 assert.equal(page.group.daily[6].status,'UPCOMING');assert.equal(page.group.daily[0].status,'MISSING');
});
test('unconfirmed observations are excluded without comparing daily means',()=>{
 const input=fixture(3);input.doses=[];input.medicationStatus='unknown';
 input.readings.forEach(row=>{row.source='unknown';Object.assign(row,row.date==='2026-11-24'?bp(140,90):row.date==='2026-11-25'?bp(160,100):bp(125,80));});
 input.readings.push({...input.readings[0],id:'extra',at:at(24,17),time:'17:00',sbp:155,dbp:90});
 const original=JSON.stringify(input),group=api.buildMedicationObservationAssessment(input).groups[0];
 assert.equal(group.recordedTrend,null);assert.ok(group.daily.every(day=>day.recordedTrend===null));
 assert.equal(group.daily[0].measurementMean,null);assert.equal(group.daily[2].measurementMean,null);
 assert.equal(group.change,null);assert.equal(group.pairedDays,0);assert.equal(group.responseRate,null);assert.equal(group.postTargetRate,null);
 assert.equal(JSON.stringify(input),original);
});
test('unpaired readings never produce a rise, drop, stability or inconsistency comparison',()=>{
 for(const [before,after]of[
   [[130,80],[120,75]],[[115,73],[118,79]],[[120,75],[120,75]],[[130,75],[120,80]]]){
  const input=fixture(1);input.doses=[];Object.assign(input.readings[0],bp(...before));Object.assign(input.readings[1],bp(...after));
  const group=api.buildMedicationObservationAssessment(input).groups[0];
  assert.equal(group.recordedTrend,null);assert.equal(group.daily[0].recordedTrend,null);assert.equal(group.change,null);
  assert.equal(group.measurementCount,0);
  assert.equal(group.daily[0].valid,false);assert.equal(group.pairedDays,0);assert.equal(group.postTargetRate,null);
 }
});
test('a single reading, simultaneous values, invalid quality and separate sources do not fabricate record changes',()=>{
 const input=fixture(1);input.readings=input.readings.slice(0,1);
 let group=api.buildMedicationObservationAssessment(input).groups[0];assert.equal(group.recordedTrend,null);assert.equal(group.daily[0].recordedTrend,null);
 input.readings.push({...input.readings[0],id:'same-time',sbp:140});
 assert.equal(api.buildMedicationObservationAssessment(input).groups[0].recordedTrend,null);
 input.readings.push({...input.readings[0],id:'bad-quality',at:at(26,17),sbp:80,observationEligible:false},
  {...input.readings[0],id:'conflict',at:at(26,18),reason:'CONFLICTING_DUPLICATE'},
  {...input.readings[0],id:'other-source',at:at(26,19),source:'AI_PPG'});
 const groups=api.buildMedicationObservationAssessment(input).groups;
 assert.equal(groups.length,2);assert.ok(groups.every(value=>value.recordedTrend===null));
});
test('daily results use document 1; one paired day in a multiday report is explicitly a single-day observation',()=>{
 const source=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
 const mod=vm.runInNewContext(source.split('<script>')[1].split('</script>')[0].replace('export default','component='),{Date});
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')')['zh-CN'];
 const input=fixture(1);input.target=null;
 const page={...mod.data(),assessment:api.buildMedicationObservationAssessment(input),$t:(key,args={})=>messages[key].replace(/\{([^}]+)\}/g,(_,name)=>args[name])};
 for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
 for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
 assert.equal(page.verdictTitle,'有反应，但控制不足');assert.equal(page.group.postTargetRate,0);
 assert.equal(page.changeDescription(page.group.change),'收缩压下降21 mmHg；舒张压下降14 mmHg。');
 for(const [before,after,expected]of[
  [[140,90],[134,86],'部分降压反应'],[[140,90],[138,89],'未观察到明显反应'],
  [[120,75],[130,80],'血压异常升高'],[[120,75],[126,78],'血压轻度上升'],
  [[140,75],[130,80],'反应不一致'],[[120,75],[85,55],'低血压风险'],[[180,120],[130,80],'发现严重升高血压，请关注']]){
  Object.assign(input.readings[0],bp(...before));Object.assign(input.readings[1],bp(...after));page.assessment=api.buildMedicationObservationAssessment(input);
  assert.equal(page.pairedResult(page.group),expected);assert.equal(page.pairedResult(page.group.daily[0]),expected);
 }
 input.target=target;input.readings.forEach(row=>Object.assign(row,bp(120,75)));page.assessment=api.buildMedicationObservationAssessment(input);
 assert.equal(page.verdictTitle,'血压维持良好');assert.equal(page.pairedResult(page.group),'血压维持良好');
 assert.ok(page.advice.some(line=>line.includes('维持稳定也是良好表现')));
 const multi=fixture(3);multi.readings=multi.readings.filter(row=>row.date==='2026-11-26');multi.target=null;
 page.assessment=api.buildMedicationObservationAssessment(multi);assert.equal(page.verdictTitle,'单日观察：有反应，但控制不足');
 assert.equal(page.group.pairedDays,1);assert.equal(page.group.postTargetRate,0);
});
test('coadministered drugs share one pair, boundary crossings and equal-distance ambiguities are excluded',()=>{
 const input=fixture(1);input.doses.push({...input.doses[0],id:'second'});
 let group=api.buildMedicationObservationAssessment(input).groups[0];assert.equal(group.pairs.length,1);assert.equal(group.pairedDays,1);
 input.readings[0].at=at(26,12,1);group=api.buildMedicationObservationAssessment(input).groups[0];assert.equal(group.pairedDays,0);
});
test('component translations resolve for all static and dynamic states in four languages without 100-point UI',()=>{
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
 const component=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
 const keys=Object.keys(messages['zh-CN']).filter(key=>key.startsWith('矩阵'));
 for(const key of keys)for(const locale of ['zh-CN','en-US','ar','es']){
  assert.ok(messages[locale][key],locale+':'+key);
  assert.deepEqual((messages[locale][key].match(/\{[^}]+\}/g)||[]).sort(),(messages['en-US'][key].match(/\{[^}]+\}/g)||[]).sort());
 }
 assert.ok(!/group\.score|dimensions|100\s*分/.test(component));
 assert.ok(component.includes('matrix-days'));assert.ok(component.includes('matrix-metrics'));assert.ok(component.includes('matrix-advice'));
});
