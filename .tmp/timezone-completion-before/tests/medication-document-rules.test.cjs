const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..'), read = file => fs.readFileSync(path.join(root, file), 'utf8');
const source = ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name => read('pages/tabBar/main/Reminders/api/' + name + '.js').replace(/^import[^\n]*\n/gm,'').replace(/\bexport /g,'')).join('\n');
const api = vm.runInNewContext(source + ';({buildMedicationReportV5,observationBPState,observationPair})', { Date });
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
    rows:[reading('11:30:00',150,95),reading('14:00:00')],history:[]};
}
const assessment = input => api.buildMedicationReportV5(input).observation_assessment;
const group = input => assessment(input).groups[0];

test('without a personal target the document ideal reference range has exact boundaries and independent risk checks', () => {
  for (const [sbp,dbp,controlled] of [[100,65,true],[129,79,true],[130,79,false],[129,80,false],[99,70,false],[110,64,false],[89,55,false],[180,120,false]]) {
    assert.equal(api.observationBPState({sbp,dbp}).controlled, controlled, `${sbp}/${dbp}`);
  }
  const input = fixture(), a = assessment(input);
  assert.deepEqual(plain(a.target), {source:'reference',sbp:130,dbp:80});
  assert.equal(a.groups[0].conclusion,'GOOD_RESPONSE');assert.equal(a.groups[0].postTargetRate,1);
  assert.equal(a.groups[0].daily[0].status,'TARGET');assert.equal(a.confirmedCount,0);
  assert.equal(input.plan.target,undefined,'default range is never persisted as a personal target');
  input.plan.target={source:'doctor_advice',confirmedBy:'user',confirmed:true,sbp:120,dbp:70};
  assert.equal(group(input).postTargetRate,0);assert.equal(assessment(input).target.source,'doctor_advice');
});

test('current reminder time anchors matching even if confirmation or explicit intake differs; records remain unchanged', () => {
  const input=fixture(),at=stamp('2026-11-27','15:00:00');
  input.history=[{kind:'medication',date:'2026-11-27',time:'12:00',itemIds:['one'],at,confirmedAt:at,actualAt:at,action:'completed'}];
  const before=JSON.stringify(input),a=assessment(input);
  assert.equal(a.timeBasis,'current_schedule');assert.equal(a.confirmedCount,1);assert.equal(a.groups[0].pairedDays,1);
  assert.equal(a.groups[0].pairs[0].timeBasis,'current_schedule');assert.equal(a.groups[0].pairs[0].confirmed,false);
  assert.equal(a.groups[0].confirmationBased,false);assert.equal(JSON.stringify(input),before);
  input.plan.reminders=[{...input.plan.reminders[0],times:['15:00']}];
  assert.equal(group(input).pairedDays,0);assert.equal(assessment(input).confirmedCount,1);
  assert.equal(group(input).measurementCount,2);
});

test('each phase selects exactly the closest reading, including deterministic equal-distance ties', () => {
  const input=fixture();
  input.rows=[reading('11:05:00',170,105),reading('11:29:00',150,95),reading('11:31:00',110,70),
    reading('13:35:00',160,95),reading('13:59:00',125,75),reading('14:01:00',100,65)];
  const before=JSON.stringify(input),g=group(input);
  assert.deepEqual(plain(g.before),{sbp:150,dbp:95});assert.deepEqual(plain(g.after),{sbp:125,dbp:75});
  assert.deepEqual(plain(g.pairs[0].readingIds),['cuff|2026-11-27 11:29:00','cuff|2026-11-27 13:59:00']);
  input.rows.reverse();assert.deepEqual(plain(group(input).pairs[0].readingIds),plain(g.pairs[0].readingIds));
  input.rows.reverse();assert.equal(JSON.stringify(input),before);
});

test('window boundaries include -60/+90/+150 minutes, exclude dose time and readings one second outside', () => {
  for (const [pre,post,paired] of [['11:00:00','13:30:00',1],['11:59:59','14:30:00',1],
    ['10:59:59','14:00:00',0],['12:00:00','14:00:00',0],['11:30:00','13:29:59',0],['11:30:00','14:30:01',0]]) {
    const input=fixture();input.rows=[reading(pre,150,95),reading(post)];
    const g=group(input);assert.equal(g.pairedDays,paired,pre+'/'+post);
    assert.equal(g.postTargetRate,paired?1:null);assert.equal(g.measurementCount,2);
  }
});

test('same-time medications share one pair; disabled times, weekdays, other devices and AI cannot supply a pair', () => {
  const input=fixture();input.plan.reminders.push({...input.plan.reminders[0],id:'two'});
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
  input.rows=[reading('11:30:00',150,95),reading('12:30:00',145,90),reading('14:30:00')];
  assert.equal(group(input).pairedDays,0);assert.equal(group(input).pairs.length,0);
});

test('midnight pair can include a pre-dose reading from the preceding recorded calendar date', () => {
  const input=fixture();input.plan.reminders[0].times=['00:15'];
  input.rows=[reading('23:45:00',150,95,'2026-11-26'),reading('02:15:00')];
  const g=group(input);assert.equal(g.pairedDays,1);assert.equal(g.daily[0].date,'2026-11-27');
  assert.deepEqual(plain(g.before),{sbp:150,dbp:95});assert.equal(g.measurementCount,1);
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
  [[145,92],[144,91],'NO_CLEAR_RESPONSE','未观察到明显反应','high'],
  [[145,92],[155,100],'POOR_CONTROL','血压控制不佳','high'],
  [[120,75],[121,76],'MAINTAINED','血压维持良好','target'],
  [[120,75],[95,62],'EXCESSIVE_DROP','注意下降过多','risk'],
  [[120,75],[88,58],'LOW_RISK','低血压风险','risk'],
  [[120,75],[140,90],'ABNORMAL_RISE','血压异常升高','high'],
  [[88,58],[85,55],'PERSISTENT_LOW','持续低血压风险','risk']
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
  input.rows.push(reading('17:00:00',185,55));g=group(input);assert.equal(g.conclusion,'SEVERE_HIGH');
});
