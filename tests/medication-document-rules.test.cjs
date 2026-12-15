const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name => read('pages/tabBar/main/Reminders/api/' + name + '.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n');
const api = vm.runInNewContext(source + ';({buildMedicationReportV5,observationBPState,observationBPChange,observationPair,observationMultiDay})', { Date });
const plain = value => JSON.parse(JSON.stringify(value));
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const stamp = (date, time) => new Date(date + 'T' + time).getTime();
function reading(time, sbp = 125, dbp = 75, date = '2026-11-27', id = date + ' ' + time) {
  return {reading_id:id, measuredAt:new Date(stamp(date,time)).toISOString(), local_time:date+' '+time, timezone:zone,
    source:'cuff',device_id:'cuff',sbp,dbp};
}
function fixture(days = 1) {
  const item = {id:'one',name:'test',enabled:true,times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
  return {days,now:stamp('2026-11-27','23:00:00'),plan:{medicationStatus:'taking',reminders:[item],versions:[
    {id:'v',medicationStatus:'taking',timezone:zone,startedAt:new Date(stamp('2026-11-01','00:00:00')).toISOString(),items:[item]}]},
    rows:[reading('11:30:00',150,95),reading('14:00:00')],history:Array.from({length:days},(_,i)=>{
      const date=`2026-11-${28-days+i}`,at=stamp(date,'12:00:00');
      return {kind:'medication',date,time:'12:00',itemIds:['one'],at,confirmedAt:at,action:'completed'};
    })};
}
const assessment = input => api.buildMedicationReportV5(input).observation_assessment;
const group = input => assessment(input).groups[0];

function enteredFixture() {
  const date='2026-12-01', at=stamp(date,'13:20:00'), input=fixture();
  input.now=stamp(date,'14:52:00');
  input.plan.reminders[0].times=['13:20'];
  input.history=[{kind:'medication',date,time:'13:20',itemIds:['one'],at,confirmedAt:at,action:'completed'}];
  // The manual/photo upload API stores a virtual BP reader SN but no source metadata.
  input.rows=[{dateTime:date,deviceSn:'1000512345678901CARM',object:{details:[
    {time:'13:15:00',timestamp:String(stamp(date,'13:15:00')/1000),highPressure:150,lowPressure:90},
    {time:'14:51:00',timestamp:String(stamp(date,'14:51:00')/1000),highPressure:128,lowPressure:78}
  ]}}];
  return input;
}

test('uploaded app entries at 13:15 and 14:51 produce an assessment before the 15:20 target',()=>{
  const input=enteredFixture(), before=JSON.stringify(input), g=group(input);
  assert.equal(g.kind,'ENTERED');assert.equal(g.pairedDays,1);assert.equal(g.postTargetRate,1);
  assert.equal(g.conclusion,'GOOD_RESPONSE');assert.equal(g.matrix,'single-day-v1');
  assert.equal(g.pairs[0].beforeTime,'2026-12-01 13:15:00');
  assert.equal(g.pairs[0].afterTime,'2026-12-01 14:51:00');
  assert.equal(g.measurementCount,2);assert.equal(g.overallTargetRate,0.5);
  assert.ok(!g.reasons.includes('SOURCE_UNKNOWN'));assert.equal(JSON.stringify(input),before);
});

test('app entries still require a confirmed dose, valid window, and valid readings from the same source',()=>{
  for(const cause of ['unconfirmed','early','missing','quality','ocr','ai','unknown','different-device']) {
    const input=enteredFixture(), rows=input.rows[0], details=rows.object.details;
    if(cause==='unconfirmed')input.history=[];
    if(cause==='early'){details[1].time='14:49:59';details[1].timestamp=String(stamp(rows.dateTime,details[1].time)/1000);}
    if(cause==='missing')details.pop();
    if(cause==='quality')details[1].quality_flag='invalid';
    if(cause==='ocr'){rows.source='photo';rows.confirmed=false;}
    if(cause==='ai')rows.source='AI_PPG';
    if(cause==='unknown'){rows.deviceSn='unknown-watch';rows.mode='manual';}
    if(cause==='different-device')details[1].deviceSn='1000598765432109CARM';
    const a=assessment(input);
    assert.equal(a.groups.reduce((sum,g)=>sum+g.pairedDays,0),0,cause);
    assert.ok(a.groups.every(g=>g.postTargetRate===null),cause);
  }
});

test('entered records prefer the target or later half-hour, never alter uploads',()=>{
  const input=enteredFixture(), rows=input.rows[0], details=rows.object.details;
  input.now=stamp(rows.dateTime,'16:00:00');
  for(const [time,highPressure,lowPressure] of [['12:49:00',145,88],['12:51:00',146,89],['15:19:00',125,75],['15:21:00',126,76],['11:00:00',160,95]])
    details.push({time,timestamp:String(stamp(rows.dateTime,time)/1000),highPressure,lowPressure});
  const before=JSON.stringify(input), g=group(input);
  assert.equal(g.measurementCount,2);assert.equal(g.before.sbp,146);assert.equal(g.after.sbp,126);
  assert.equal(g.pairs[0].beforeTime,'2026-12-01 12:51:00');assert.equal(g.pairs[0].afterTime,'2026-12-01 15:21:00');
  assert.equal(JSON.stringify(input),before);
});

test('entered measurements retain separate single-day and multiday document matrices',()=>{
  for(const days of [1,3,7]) {
    const input=fixture(days);input.rows=[];
    for(let day=28-days;day<=27;day++)for(const [time,sbp,dbp]of [['11:30:00',150,95],['14:00:00',125,75]])
      input.rows.push({...reading(time,sbp,dbp,`2026-11-${day}`),source:'unknown',device_id:'1000512345678901CARM'});
    const g=group(input);assert.equal(g.kind,'ENTERED');assert.equal(g.pairedDays,days);assert.equal(g.postTargetRate,1);
    assert.equal(g.conclusion,days===1?'GOOD_RESPONSE':'GOOD_RESPONSE_CONTROL');
    assert.equal(g.matrix,days===1?'single-day-v1':'multi-day-v2');
    assert.ok(g.daily.every(day=>day.valid&&day.matrix==='single-day-v1'));
  }
});

function accountPressureFixture() {
  const input=enteredFixture();
  input.queryAccountId='1000000000000000001';input.displayTimezone='Asia/Shanghai';
  input.now=Date.parse('2026-12-01T15:07:00+08:00');
  input.plan.versions[0].timezone='Asia/Shanghai';
  input.history[0].at=input.history[0].confirmedAt=Date.parse('2026-12-01T13:20:00+08:00');
  input.history[0].recordedTimeZone='Asia/Shanghai';
  input.rows=[{dateTime:'2026-12-01',modelName:'',deviceSn:input.queryAccountId,object:{
    summary:{highPressureAvg:128,heartrateAvg:106,lowPressureAvg:85},details:[
      {lowPressure:82,heartrate:90,time:'14:56:00',highPressure:133,timestamp:'1796108160'},
      {lowPressure:82,heartrate:90,time:'14:51:39',highPressure:132,timestamp:'1796107899'},
      {lowPressure:85,heartrate:80,time:'13:15:52',highPressure:119,timestamp:'1796102152'},
      {lowPressure:80,heartrate:101,time:'05:07:07',highPressure:117,timestamp:'1796072827'},
      {lowPressure:95,heartrate:169,time:'03:32:13',highPressure:139,timestamp:'1796067133'},
      {heartrate:106,time:'05:07:56',timestamp:'1796072876'},
      {heartrate:106,time:'03:32:44',timestamp:'1796067164'}
    ]}}];
  return input;
}

test('account pressure API response selects 13:15:52 and the nearer 14:56, excluding summary and other records',()=>{
  const input=accountPressureFixture(),before=JSON.stringify(input),g=group(input);
  assert.equal(g.kind,'ACCOUNT');assert.equal(g.pairedDays,1);assert.equal(g.measurementCount,2);
  assert.deepEqual(plain(g.before),{sbp:119,dbp:85});assert.deepEqual(plain(g.after),{sbp:133,dbp:82});
  assert.equal(g.pairs[0].beforeTime,'2026-12-01 13:15:52');assert.equal(g.pairs[0].afterTime,'2026-12-01 14:56:00');
  assert.equal(g.postTargetRate,0);assert.equal(g.conclusion,'INCONSISTENT');
  assert.equal(g.daily[0].post.state,'NEAR_TARGET');assert.equal(g.daily[0].matrix,'single-day-v1');
  assert.ok(!g.reasons.includes('SOURCE_UNKNOWN'));assert.equal(JSON.stringify(input),before);
});

test('account fallback requires matching query context and never upgrades other devices or explicit AI sources',()=>{
  for(const cause of ['missing-context','other-account','other-device','ai','ppg','unconfirmed','invalid']) {
    const input=accountPressureFixture();
    if(cause==='missing-context')delete input.queryAccountId;
    if(cause==='other-account')input.queryAccountId='another-account';
    if(cause==='other-device')input.rows[0].deviceSn='other-device';
    if(cause==='ai')input.rows[0].source='AI';
    if(cause==='ppg')input.rows[0].mode='ppg';
    if(cause==='unconfirmed')input.history=[];
    if(cause==='invalid')input.rows[0].quality_flag='invalid';
    const a=assessment(input);
    assert.ok(a.groups.every(g=>g.pairedDays===0&&g.postTargetRate===null),cause);
  }
});

test('explicit measurement device identity still separates account API details into distinct groups',()=>{
  const input=accountPressureFixture(),details=input.rows[0].object.details;
  details.forEach(row=>{row.deviceSn='cuff-b';row.source='cuff';});
  details.find(row=>row.time==='13:15:52').deviceSn='cuff-a';
  assert.ok(assessment(input).groups.every(g=>g.pairedDays===0));
  details.find(row=>row.time==='13:15:52').deviceSn='cuff-b';
  assert.equal(group(input).kind,'CUFF');assert.equal(group(input).pairedDays,1);
});

test('document 1 daily conclusions never become document 2 multiday response categories',()=>{
  for(const [before,after,dailyConclusion,multiConclusion] of [
    [[140,90],[134,86],'PARTIAL_RESPONSE','NO_CLEAR_RESPONSE'],
    [[125,78],[118,74],'MAINTAINED','SUSTAINED_CONTROL'],
    [[135,82],[129,78],'GOOD_RESPONSE','UNCLASSIFIED']]){
    const input=fixture(3);input.rows=[];
    for(const day of [25,26,27])input.rows.push(reading('11:30:00',...before,'2026-11-'+day),reading('14:00:00',...after,'2026-11-'+day));
    const g=group(input);
    assert.equal(g.matrix,'multi-day-v2');assert.equal(g.conclusion,multiConclusion);
    assert.ok(g.daily.every(day=>day.matrix==='single-day-v1'&&day.conclusion===dailyConclusion));
    assert.equal(g.dropDays,0,'a mild decrease is not a clear multiday response');
    input.days=1;const single=group(input);
    assert.equal(single.matrix,'single-day-v1');assert.equal(single.conclusion,dailyConclusion);
  }
});

test('without a personal target the document ideal reference range has exact boundaries and independent risk checks', () => {
  for (const [sbp,dbp,controlled] of [[100,65,true],[129,79,true],[130,79,false],[129,80,false],[99,70,false],[110,64,false],[89,55,false],[180,120,false]]) {
    assert.equal(api.observationBPState({sbp,dbp}).controlled, controlled, `${sbp}/${dbp}`);
  }
  const input = fixture(), a = assessment(input);
  assert.deepEqual(plain(a.target), {source:'reference',sbp:130,dbp:80});
  assert.equal(a.groups[0].conclusion,'GOOD_RESPONSE');assert.equal(a.groups[0].postTargetRate,1);
  assert.equal(a.groups[0].daily[0].status,'TARGET');assert.equal(a.confirmedCount,1);
  assert.equal(input.plan.target,undefined,'default range is never persisted as a personal target');
  input.plan.target={source:'doctor_advice',confirmedBy:'user',confirmed:true,sbp:120,dbp:70};
  assert.equal(group(input).postTargetRate,0);assert.equal(assessment(input).target.source,'doctor_advice');
});

test('current reminder time anchors matching even if confirmation or explicit intake differs; records remain unchanged', () => {
  const input=fixture(),at=stamp('2026-11-27','15:00:00');
  input.history=[{kind:'medication',date:'2026-11-27',time:'12:00',itemIds:['one'],at,confirmedAt:at,actualAt:at,action:'completed'}];
  const before=JSON.stringify(input),a=assessment(input);
  assert.equal(a.timeBasis,'effective_schedule');assert.equal(a.confirmedCount,1);assert.equal(a.groups[0].pairedDays,1);
  assert.equal(a.groups[0].pairs[0].timeBasis,'effective_schedule');assert.equal(a.groups[0].pairs[0].confirmed,true);
  assert.equal(a.groups[0].confirmationBased,false);assert.equal(JSON.stringify(input),before);
  input.plan.reminders=[{...input.plan.reminders[0],times:['15:00']}];
  // Model a saved change made before this report's dose, not an unsaved draft.
  const previous=input.plan.versions[0];previous.endedAt=new Date(stamp('2026-11-26','20:00:00')).toISOString();
  input.plan.versions.push({...previous,id:'changed',startedAt:previous.endedAt,endedAt:null,items:input.plan.reminders});
  assert.equal(group(input).pairedDays,0);assert.equal(assessment(input).confirmedCount,1);
  assert.equal(group(input).measurementCount,0);
});

test('each phase prefers after-target readings even in equal-distance ties and regardless of input order', () => {
  const input=fixture();
  input.rows=[reading('11:29:00',170,105),reading('11:31:00',150,95),reading('11:35:00',110,70),
    reading('13:35:00',160,95),reading('13:59:00',125,75),reading('14:01:00',100,65)];
  const before=JSON.stringify(input),g=group(input);
  assert.deepEqual(plain(g.before),{sbp:150,dbp:95});assert.deepEqual(plain(g.after),{sbp:100,dbp:65});
  assert.deepEqual(plain(g.pairs[0].readingIds),['cuff|2026-11-27 11:31:00','cuff|2026-11-27 14:01:00']);
  input.rows.reverse();assert.deepEqual(plain(group(input).pairs[0].readingIds),plain(g.pairs[0].readingIds));
  input.rows.reverse();assert.equal(JSON.stringify(input),before);
});

test('1/3/7-day reports prefer each target through +30 minutes, otherwise use the closest preceding half-hour',()=>{
  for(const days of [1,3,7])for(const [times,expected]of [
    [['12:49:00','13:15:00','15:19:00','15:45:00'],['13:15:00','15:45:00']],
    [['12:51:00','13:15:00','15:21:00','15:45:00'],['12:51:00','15:21:00']],
    [['12:20:00','12:49:00','14:50:00','15:19:00'],['12:49:00','15:19:00']],
    [['12:49:59','13:20:00','15:19:59','15:50:00'],['13:20:00','15:50:00']],
    [['12:49:59','13:20:01','15:19:59','15:50:01'],['12:49:59','15:19:59']],
    [['12:49:59','12:50:00','12:50:01','15:19:59','15:20:00','15:20:01'],['12:50:00','15:20:00']]
  ]) {
    const input=enteredFixture(),date='2026-12-01';input.days=days;input.now=stamp(date,'16:00:00');
    input.rows[0].object.details=times.map((time,i)=>({time,timestamp:String(stamp(date,time)/1000),highPressure:140+i,lowPressure:85}));
    const original=JSON.stringify(input),g=group(input);
    assert.equal(g.pairedDays,1);assert.equal(g.measurementCount,2);
    assert.deepEqual(plain(g.pairs.map(p=>[p.beforeTime,p.afterTime])),[expected.map(time=>date+' '+time)],times.join(','));
    input.rows[0].object.details.reverse();assert.deepEqual(plain(group(input).pairs[0].readingIds),plain(g.pairs[0].readingIds));
    input.rows[0].object.details.reverse();assert.equal(JSON.stringify(input),original);
  }
});

test('future preferred readings cannot replace the available earlier reading until they have occurred',()=>{
  const input=enteredFixture(),date='2026-12-01';input.now=stamp(date,'15:10:00');
  input.rows[0].object.details.push({time:'15:21:00',timestamp:String(stamp(date,'15:21:00')/1000),highPressure:125,lowPressure:75});
  assert.equal(group(input).pairs[0].afterTime,date+' 14:51:00');
  input.now=stamp(date,'15:22:00');assert.equal(group(input).pairs[0].afterTime,date+' 15:21:00');
  assert.equal(group(input).measurementCount,2);
});

test('confirmed window includes -60/0/+90/+150 minutes and excludes readings one second outside', () => {
  for (const [pre,post,paired] of [['11:30:00','13:30:00',1],['11:59:59','14:30:00',1],
    ['11:00:00','14:00:00',1],['12:00:00','14:00:00',1],['10:59:59','14:00:00',0],['12:00:01','14:00:00',0],['11:30:00','13:29:59',0],['11:30:00','14:30:01',0]]) {
    const input=fixture();input.rows=[reading(pre,150,95),reading(post)];
    const g=group(input);assert.equal(g.pairedDays,paired,pre+'/'+post);
    assert.equal(g.postTargetRate,paired?1:null);assert.equal(g.measurementCount,paired?2:1);
  }
});

test('same-time medications share one pair; disabled times, weekdays, other devices and AI cannot supply a pair', () => {
  const input=fixture();input.plan.reminders.push({...input.plan.reminders[0],id:'two'});
  input.plan.versions[0].items=input.plan.reminders;
  input.history[0].itemIds.push('two');
  input.history.push({...input.history[0],itemIds:['two'],at:input.history[0].at+1000,confirmedAt:input.history[0].at+1000});
  assert.equal(assessment(input).confirmedCount,1,'separate clicks for the same medication time count once');
  assert.equal(group(input).pairs.length,1);assert.equal(group(input).pairs[0].itemIds.length,2);
  for (const change of ['disabled','weekday','device','ai','quality']) {
    const value=fixture();
    if(change==='disabled')value.plan.reminders[0].enabled=false;
    if(change==='weekday')value.plan.reminders[0].weekdays=[1];
    if(change==='device')value.rows[1].device_id='another';
    if(change==='ai')value.rows.forEach(row=>row.source='AI_PPG');
    if(change==='quality')value.rows[1].quality_flag='invalid';
    assert.equal(assessment(value).groups.reduce((sum,g)=>sum+g.pairedDays,0),0,change);
  }
});

test('a reading equidistant between two different medication slots is not reused or assigned arbitrarily', () => {
  const input=fixture();input.plan.reminders[0].times=['12:00','13:00'];
  input.history.push({...input.history[0],time:'13:00',at:stamp('2026-11-27','13:00:00'),confirmedAt:stamp('2026-11-27','13:00:00')});
  input.rows=[reading('11:30:00',150,95),reading('12:30:00',145,90),reading('14:30:00')];
  assert.equal(group(input).pairedDays,0);assert.equal(group(input).pairs.length,0);
});

test('midnight pair can include a pre-dose reading from the preceding recorded calendar date', () => {
  const input=fixture();input.plan.reminders[0].times=['00:15'];
  input.history[0]={...input.history[0],time:'00:15',at:stamp('2026-11-27','00:15:00'),confirmedAt:stamp('2026-11-27','00:15:00')};
  input.rows=[reading('23:45:00',150,95,'2026-11-26'),reading('02:15:00')];
  const g=group(input);assert.equal(g.pairedDays,1);assert.equal(g.daily[0].date,'2026-11-27');
  assert.deepEqual(plain(g.before),{sbp:150,dbp:95});assert.equal(g.measurementCount,2);
  input.rows[0].sbp=85;input.rows[0].dbp=55;
  const low=assessment(input);assert.equal(low.risks[0].date,'2026-11-26');assert.equal(low.groups[0].conclusion,'RECORDED_LOW');
});

test('document multiday matrix uses only paired days and reference attainment without a personal target', () => {
  for(const days of [3,7]) {
    const input=fixture(days);input.rows=[];
    for(let day=28-days;day<=27;day++) input.rows.push(reading('11:30:00',150,95,`2026-11-${day}`),reading('14:00:00',125,75,`2026-11-${day}`));
    let g=group(input);assert.equal(g.pairedDays,days);assert.equal(g.postTargetRate,1);assert.equal(g.conclusion,'GOOD_RESPONSE_CONTROL');
    input.rows.pop();g=group(input);assert.equal(g.pairedDays,days-1);assert.equal(g.postTargetRate,1);assert.equal(g.daily[days-1].valid,false);
  }
});

test('document 2 sustained control uses 80% of valid paired days, rather than requiring 100%',()=>{
  for(const [days,inRange,expected]of [[3,3,'SUSTAINED_CONTROL'],[3,2,'UNCLASSIFIED'],
    [7,7,'SUSTAINED_CONTROL'],[7,6,'SUSTAINED_CONTROL'],[7,5,'UNCLASSIFIED']]) {
    const input=fixture(days);input.rows=[];
    for(let i=0;i<days;i++) {
      const date=`2026-11-${28-days+i}`,before=i<inRange?[120,75]:[145,90],after=i<inRange?[122,76]:[146,91];
      input.rows.push(reading('11:31:00',...before,date),reading('14:04:00',...after,date));
    }
    const g=group(input);assert.equal(g.targetDays,inRange);assert.equal(g.postTargetRate,inRange/days);
    assert.equal(g.conclusion,expected,days+' days, '+inRange+' controlled');
    assert.equal(g.matrix,'multi-day-v2');
    assert.ok(g.daily.every(day=>day.matrix==='single-day-v1'));
    if(days===7&&inRange===6){
      input.rows.splice(-4,2);const missing=group(input);
      assert.equal(missing.pairedDays,6);assert.equal(missing.targetDays,5);assert.equal(missing.conclusion,'SUSTAINED_CONTROL');
      assert.equal(missing.postTargetRate,5/6);
    }
  }
  const exact=Array.from({length:5},(_,i)=>api.observationPair({sbp:i<4?120:145,dbp:i<4?75:90},
    {sbp:i<4?122:146,dbp:i<4?76:91}));
  assert.equal(api.observationMultiDay(exact).postTargetRate,0.8);
  assert.equal(api.observationMultiDay(exact).conclusion,'SUSTAINED_CONTROL');
});

test('document 2 partial and insufficient control require the specified 60% clear-response days',()=>{
  for(const [days,targetDays,dropDays,expected]of [[3,2,2,'PARTIAL_CONTROL'],[3,1,2,'INSUFFICIENT_CONTROL'],
    [7,4,5,'PARTIAL_CONTROL'],[7,5,5,'PARTIAL_CONTROL'],[7,3,5,'INSUFFICIENT_CONTROL'],[7,4,4,'UNCLASSIFIED']]) {
    const input=fixture(days);input.rows=[];
    for(let i=0;i<days;i++) {
      const date=`2026-11-${28-days+i}`,before=i<dropDays?[160,95]:[145,90],
        after=i<targetDays?[125,75]:i<dropDays?[140,88]:[146,91];
      input.rows.push(reading('11:31:00',...before,date),reading('14:04:00',...after,date));
    }
    const g=group(input);assert.equal(g.pairedDays,days);assert.equal(g.targetDays,targetDays);assert.equal(g.dropDays,dropDays);
    assert.equal(g.conclusion,expected,[days,targetDays,dropDays].join('/'));
    assert.equal(g.postTargetRate,targetDays/days);assert.equal(g.responseRate,dropDays/days);
  }
});

test('a nonselected severe reading still raises an independent warning instead of disappearing in nearest-only matching', () => {
  const input=fixture();input.rows.push(reading('14:15:00',185,125));
  const a=assessment(input),g=a.groups[0];assert.equal(g.after.sbp,125);assert.equal(g.conclusion,'SEVERE_HIGH');
  assert.equal(a.risks.length,1);assert.equal(a.risks[0].sbp,185);
});

test('report shows document conclusion, reference-range basis and a clear no-matching-pair message in all languages', () => {
  const text=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
  const mod=vm.runInNewContext(text.split('<script>')[1].split('</script>')[0].replace('export default','component='));
  const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
  for(const locale of ['zh-CN','en-US','ar','es']) {
    const page={...mod.data(),assessment:assessment(fixture()),$t:(key,args={})=>messages[locale][key].replace(/\{([^}]+)\}/g,(_,k)=>args[k])};
    for(const [key,fn] of Object.entries(mod.methods))page[key]=fn.bind(page);
    for(const [key,fn] of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
    assert.equal(page.verdictTitle,messages[locale]['矩阵结论GOOD_RESPONSE']);
    assert.equal(page.pairedResult(page.group.daily[0]),messages[locale]['矩阵结论GOOD_RESPONSE']);assert.equal(page.scheduledObservation,true);
    for(const key of ['矩阵方案参考范围','矩阵无符合设置配对','矩阵按设置时间观察'])assert.ok(messages[locale][key]);
    const input=fixture();input.plan.reminders[0].times=['18:00'];page.assessment=assessment(input);
    assert.equal(page.group.pairs.length,0);assert.equal(page.group.change,null);assert.equal(page.group.postTargetRate,null);
  }
  assert.ok(text.includes("$t('矩阵无符合设置配对')"));assert.ok(text.includes("source==='reference'"));
});

const documentConclusions = [
  [[150,95],[125,75],'GOOD_RESPONSE','降压反应良好','target'],
  [[160,100],[145,90],'INSUFFICIENT_CONTROL','有反应，但控制不足','high'],
  [[145,92],[138,88],'PARTIAL_RESPONSE','部分降压反应','high'],
  [[142,88],[121,81],'INSUFFICIENT_CONTROL','有反应，但控制不足','high'],
  [[139,87],[132,83],'PARTIAL_RESPONSE','部分降压反应','high'],
  [[145,92],[144,91],'NO_CLEAR_RESPONSE','未观察到明显反应','risk'],
  [[145,92],[155,100],'POOR_CONTROL','血压控制不佳','risk'],
  [[120,75],[121,76],'MAINTAINED','血压维持良好','target'],
  [[120,75],[95,62],'EXCESSIVE_DROP','注意下降过多','high'],
  [[120,75],[88,58],'LOW_RISK','低血压风险','risk'],
  [[120,75],[140,90],'ABNORMAL_RISE','血压异常升高','risk'],
  [[88,58],[85,55],'PERSISTENT_LOW','持续低血压风险','high']
];
for (const days of [1,3,7]) for (const [before,after,code,title,color] of documentConclusions)
test(`${days}-day report: ${title} reaches the daily card without a personal target and has the correct color`, () => {
  const input=fixture(days);input.rows=[reading('11:30:00',...before),reading('14:00:00',...after)];
  const a=assessment(input),g=a.groups[0],day=g.daily.find(value=>value.date==='2026-11-27');
  assert.equal(a.target.source,'reference');assert.equal(day.valid,true);assert.equal(day.conclusion,code);
  assert.equal(day.post.controlled,color==='target');assert.equal(g.postTargetRate,color==='target'?1:0);
  const text=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
  const mod=vm.runInNewContext(text.split('<script>')[1].split('</script>')[0].replace('export default','component='));
  const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
  const page={...mod.data(),assessment:a,$t:key=>messages['zh-CN'][key]};
  for(const [key,fn] of Object.entries(mod.methods))page[key]=fn.bind(page);
  for(const [key,fn] of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
  assert.equal(page.pairedResult(day),title);assert.equal(page.dayTone(day),color);assert.equal(page.dayPending(day),false);
  if(days===1){assert.equal(g.conclusion,code);assert.equal(page.verdictTitle,title);}
  for(const locale of ['en-US','ar','es']) {
    page.$t=key=>messages[locale][key];assert.ok(page.pairedResult(day));assert.ok(!page.pairedResult(day).startsWith('矩阵'));
  }
});

test('persistent low on multiple paired days stays the multiday recurrent-low conclusion, with severe BP taking priority', () => {
  const input=fixture(3);input.rows=[];
  for(const date of ['2026-11-25','2026-11-26','2026-11-27'])input.rows.push(reading('11:30:00',88,58,date),reading('14:00:00',85,55,date));
  let g=group(input);assert.equal(g.conclusion,'RECURRENT_LOW');assert.ok(g.daily.every(day=>day.conclusion==='PERSISTENT_LOW'));
  assert.equal(g.lowDays,3);assert.equal(g.postTargetRate,0);
  input.rows.push(reading('14:15:00',185,55));g=group(input);assert.equal(g.conclusion,'SEVERE_HIGH');
});

for(const days of [1,3,7])test(`${days}-day report never compares a 14:10 reading with a 17:00 dose`,()=>{
  const input=fixture(days);input.plan.reminders[0].times=['17:00'];input.rows=[];
  input.history=input.history.map(event=>({...event,time:'17:00',at:stamp(event.date,'17:00:00'),confirmedAt:stamp(event.date,'17:00:00')}));
  for(let d=28-days;d<=27;d++){
    const date=`2026-11-${d}`;
    input.rows.push(reading(d===27?'14:10:00':'16:30:00',150,95,date),reading('19:00:00',125,75,date));
  }
  let g=group(input),last=g.daily.at(-1);
  assert.equal(g.pairedDays,days-1);assert.equal(g.pairs.length,days-1);assert.equal(last.valid,false);
  assert.equal(last.recordedTrend,null);assert.equal(g.recordedTrend,null);assert.equal(last.change,undefined);
  assert.equal(g.responseRate,days===1?null:1);assert.equal(g.postTargetRate,days===1?null:1);
  assert.equal(g.change===null,days===1);assert.equal(g.measurementCount,days*2-1);
  input.rows.push(reading('16:45:00',140,90));g=group(input);last=g.daily.at(-1);
  assert.equal(g.pairedDays,days);assert.deepEqual(plain(last.before),{sbp:140,dbp:90});
  const pair=g.pairs.find(p=>p.date==='2026-11-27');
  assert.deepEqual(plain(pair.readingIds),['cuff|2026-11-27 16:45:00','cuff|2026-11-27 19:00:00']);
  assert.equal(pair.beforeTime,'2026-11-27 16:45:00');assert.equal(pair.afterTime,'2026-11-27 19:00:00');
  assert.equal(pair.doseAt,stamp('2026-11-27','17:00:00'));assert.equal(pair.afterAt-pair.doseAt,120*60000);
});

test('document change thresholds include large drops and post-minus-pre deltas',()=>{
  for(const [s,d,state]of [[25,0,'LARGE_DROP'],[0,15,'LARGE_DROP'],[24.9,14.9,'CLEAR_DROP'],[10,0,'CLEAR_DROP'],[0,5,'CLEAR_DROP'],
    [9.9,4.9,'MILD_DROP'],[5,0,'MILD_DROP'],[0,3,'MILD_DROP'],[4.9,2.9,'STABLE'],[-5,0,'MILD_RISE'],[0,-3,'MILD_RISE'],
    [-10,0,'CLEAR_RISE'],[0,-5,'CLEAR_RISE'],[25,-5,'INCONSISTENT'],[-10,15,'INCONSISTENT']]){
    const change=api.observationBPChange({sbp:150,dbp:90},{sbp:150-s,dbp:90-d});assert.equal(change.state,state,`${s}/${d}`);
    assert.ok(Math.abs(change.delta.sbp+s)<1e-9);assert.ok(Math.abs(change.delta.dbp+d)<1e-9);
  }
  const daily=Array.from({length:3},()=>{const pair=api.observationPair({sbp:155,dbp:95},{sbp:125,dbp:75});return {...pair,low:false,severe:false,excessive:false};});
  const result=api.observationMultiDay(daily);assert.equal(result.dropDays,3);assert.equal(result.responseRate,1);assert.equal(result.conclusion,'GOOD_RESPONSE_CONTROL');
  assert.equal(api.observationPair({sbp:125,dbp:77},{sbp:95,dbp:62}).conclusion,'EXCESSIVE_DROP');
});

test('reference bands remain distinct from personal targets and uncovered matrix combinations stay unclassified',()=>{
  for(const[s,d,band]of[[89,70,'LOW'],[110,59,'LOW'],[90,65,'NEAR_LOW'],[100,64,'NEAR_LOW'],[100,65,'TARGET'],[129,79,'TARGET'],
    [130,79,'NEAR_TARGET'],[129,80,'NEAR_TARGET'],[134,84,'NEAR_TARGET'],[135,84,'HIGH'],[130,85,'HIGH'],[159,99,'HIGH'],
    [160,99,'MARKED_HIGH'],[150,100,'MARKED_HIGH'],[180,119,'SEVERE_HIGH'],[170,120,'SEVERE_HIGH']])assert.equal(api.observationBPState({sbp:s,dbp:d}).band,band);
  assert.equal(api.observationPair({sbp:150,dbp:95},{sbp:132,dbp:82}).conclusion,'INSUFFICIENT_CONTROL');
  assert.equal(api.observationPair({sbp:135,dbp:82},{sbp:134,dbp:82}).conclusion,'UNCLASSIFIED');
  const personal={source:'doctor',confirmed:true,sbp:135,dbp:85};
  assert.equal(api.observationPair({sbp:150,dbp:95},{sbp:132,dbp:82},personal).conclusion,'GOOD_RESPONSE');
  assert.equal(api.observationPair({sbp:135,dbp:82},{sbp:129,dbp:78}).conclusion,'GOOD_RESPONSE');
  assert.equal(api.observationPair({sbp:140,dbp:90},{sbp:146,dbp:94}).conclusion,'POOR_CONTROL');
  assert.equal(api.observationPair({sbp:128,dbp:79},{sbp:135,dbp:82}).conclusion,'ABNORMAL_RISE');
});

test('revised near-target response rows preserve BP bands, target attainment and risk priority',()=>{
  for(const [before,after,change,conclusion]of[
    [[142,88],[121,81],'CLEAR_DROP','INSUFFICIENT_CONTROL'],
    [[139,87],[132,83],'MILD_DROP','PARTIAL_RESPONSE'],
    [[135,82],[130,79],'MILD_DROP','PARTIAL_RESPONSE'],
    [[128,86],[126,81],'CLEAR_DROP','INSUFFICIENT_CONTROL'],
    [[160,95],[132,82],'LARGE_DROP','INSUFFICIENT_CONTROL']]){
    const result=api.observationPair({sbp:before[0],dbp:before[1]},{sbp:after[0],dbp:after[1]});
    assert.equal(result.pre.high,true);assert.equal(result.post.state,'NEAR_TARGET');
    assert.equal(result.post.controlled,false);assert.equal(result.post.high,false);
    assert.equal(result.change.state,change);assert.equal(result.conclusion,conclusion);
  }
  assert.equal(api.observationPair({sbp:142,dbp:88},{sbp:121,dbp:79}).conclusion,'GOOD_RESPONSE');
  assert.equal(api.observationPair({sbp:142,dbp:88},{sbp:132,dbp:83},
    {source:'doctor_advice',confirmedBy:'user',confirmed:true,sbp:135,dbp:85}).conclusion,'GOOD_RESPONSE');
  for(const [before,after,expected]of[
    [[142,88],[95,62],'EXCESSIVE_DROP'],[[142,88],[88,58],'LOW_RISK'],
    [[185,100],[132,82],'SEVERE_HIGH'],[[140,75],[130,80],'INCONSISTENT']]){
    assert.equal(api.observationPair({sbp:before[0],dbp:before[1]},{sbp:after[0],dbp:after[1]}).conclusion,expected);
  }
});

test('report UI exposes only paired changes and shows the matched post-dose mean on paired days',()=>{
  const template=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue').split('<script>')[0].replace(/<!--[\s\S]*?-->/g,'');
  assert.ok(!template.includes('recordedTrend'));assert.ok(template.includes('v-if="group.change"'));
  assert.ok(!template.includes('class="matrix-effect"'));
  assert.ok(template.includes('matrix-assessment-details'));
  assert.ok(template.includes('day.valid?day.after:day.measurementMean'));assert.ok(template.includes('v-for="pair in group.pairs"'));
  const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
  for(const locale of ['zh-CN','en-US','ar','es']){
    for(const key of ['矩阵变化LARGE_DROP','矩阵状态NEAR_TARGET','矩阵配对测量时间'])assert.ok(messages[locale][key]);
    assert.match(messages[locale]['矩阵缺药前测量'],/30/);assert.ok(!messages[locale]['矩阵缺药前测量'].includes('60'));
  }
});

test('assessment card summarizes the supplied pre/post states, personal targets and valid days without changing conclusions',()=>{
  const text=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
  const mod=vm.runInNewContext(text.split('<script>')[1].split('</script>')[0].replace('export default','component='));
  const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
  for(const locale of ['zh-CN','en-US','ar','es']){
    const input=fixture(); input.rows=[reading('11:30:00',121,79),reading('14:00:00',137,89)];
    const page={...mod.data(),assessment:assessment(input),$t:(key,args={})=>messages[locale][key].replace(/\{([^}]+)\}/g,(_,k)=>args[k])};
    for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
    for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
    assert.equal(page.phaseSummary('pre'),messages[locale]['用药评估状态CONTROLLED']);
    assert.equal(page.phaseSummary('post'),messages[locale]['用药评估状态HIGH']);
    assert.equal(page.verdictTitle,messages[locale]['矩阵结论ABNORMAL_RISE']);
    assert.equal(page.changeDirection,'up');assert.equal(page.changeText,'↑16/10');
    input.plan.target={source:'doctor',confirmed:true,sbp:140,dbp:90};page.assessment=assessment(input);
    assert.equal(page.phaseSummary('post'),messages[locale]['用药评估状态CONTROLLED']);
    const multi=fixture(3);multi.rows=[reading('11:30:00',121,79,'2026-11-25'),reading('14:00:00',137,89,'2026-11-25'),
      reading('11:30:00',150,95,'2026-11-26'),reading('14:00:00',125,75,'2026-11-26')];
    page.assessment=assessment(multi);
    assert.equal(page.phaseSummary('pre'),[page.$t('矩阵状态天数',{status:messages[locale]['用药评估状态CONTROLLED'],count:1}),
      page.$t('矩阵状态天数',{status:messages[locale]['用药评估状态HIGH'],count:1})].join(' · '));
    assert.equal(page.group.pairedDays,2);
    input.rows=[reading('14:00:00',137,89)];page.assessment=assessment(input);
    assert.equal(page.phaseSummary('pre'),'—');assert.equal(page.phaseSummary('post'),'—');
    assert.equal(page.group.change,null);
  }
});

test('post-dose attainment and separate daily/multiday conclusions are explicit for paired, incomplete and unclassified reports',()=>{
 const text=read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue');
 const mod=vm.runInNewContext(text.split('<script>')[1].split('</script>')[0].replace('export default','component='));
 const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
 for(const locale of ['zh-CN','en-US','ar','es']){
  const input=fixture(),page={...mod.data(),assessment:assessment(input),$t:(key,args={})=>messages[locale][key].replace(/\{([^}]+)\}/g,(_,k)=>args[k])};
  for(const [key,fn]of Object.entries(mod.methods))page[key]=fn.bind(page);
  for(const [key,fn]of Object.entries(mod.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
  assert.equal(page.postTargetSummary,messages[locale]['矩阵药后已达标']);
  input.rows[1].sbp=140;input.rows[1].dbp=88;page.assessment=assessment(input);
  assert.equal(page.postTargetSummary,messages[locale]['矩阵药后未达标']);assert.equal(page.group.postTargetRate,0);
  assert.equal(page.verdictTitle,messages[locale]['矩阵当日结论INSUFFICIENT_CONTROL']);
  input.rows=[reading('11:30:00',125,78),reading('14:00:00',118,74)];page.assessment=assessment(input);
  assert.equal(page.verdictTitle,messages[locale]['矩阵结论MAINTAINED']);
  input.rows=[reading('14:00:00')];page.assessment=assessment(input);
  assert.equal(page.postTargetSummary,messages[locale]['矩阵药后达标待评估']);assert.equal(page.group.postTargetRate,null);
  const multi=fixture(3);multi.rows=[];
  for(const day of [25,26,27])multi.rows.push(reading('11:30:00',150,95,'2026-11-'+day),reading('14:00:00',day===27?140:125,day===27?88:75,'2026-11-'+day));
  page.assessment=assessment(multi);assert.equal(page.group.postTargetRate,2/3);assert.equal(page.verdictTitle,messages[locale]['矩阵结论PARTIAL_CONTROL']);
  assert.equal(page.postTargetSummary,page.$t('矩阵药后有效天数',{count:2,total:3}));
  multi.rows=multi.rows.filter(row=>!row.local_time.endsWith('27 14:00:00'));page.assessment=assessment(multi);
  assert.equal(page.group.postTargetRate,1);assert.equal(page.postTargetSummary,page.$t('矩阵药后有效天数',{count:2,total:2}));
 }
});

test('pre-dose severe readings remain independent warnings without changing actual post-dose attainment',()=>{
 const input=fixture();input.rows=[reading('11:30:00',185,110),reading('14:00:00',125,75)];
 let a=assessment(input),g=a.groups[0];assert.equal(a.risks.length,1);assert.equal(g.conclusion,'SEVERE_HIGH');
 assert.equal(g.postTargetRate,1);assert.equal(g.targetDays,1);assert.equal(g.daily[0].post.controlled,true);
 input.rows=[reading('11:30:00',150,95),reading('14:00:00',185,110)];a=assessment(input);g=a.groups[0];
 assert.equal(g.postTargetRate,0);assert.equal(g.conclusion,'SEVERE_HIGH');
});
