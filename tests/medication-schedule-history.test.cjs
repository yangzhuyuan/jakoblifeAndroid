const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Shanghai';
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const root = path.join(__dirname, '../pages/tabBar/main/Reminders/api');
const source = ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name => fs.readFileSync(path.join(root, name + '.js'), 'utf8').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n');
const build = vm.runInNewContext(source + ';buildMedicationReportV5', {Date, Intl});
const copy = value => JSON.parse(JSON.stringify(value));
const at = (date, time) => Date.parse(date + 'T' + time + '+08:00');
const event = (date, time) => ({kind:'medication',date,time,itemIds:['one'],action:'completed',
  at:at(date,time+':00'),confirmedAt:at(date,time+':00'),scheduledAt:at(date,time+':00'),recordedTimeZone:'Asia/Shanghai'});
const rows = (date, before, after) => ({dateTime:date,deviceSn:'account-test',object:{details:
  [[before,145,90],[after,125,75]].map(([time,highPressure,lowPressure]) => ({time,highPressure,lowPressure,timestamp:String(at(date,time)/1000)}))}});
function fixture(days=3) {
  const old = {id:'one',name:'test',dose:'1 mg',enabled:true,times:['14:00'],weekdays:[1,2,3,4,5,6,7]};
  const current = {...old,times:['13:20']}, changed='2026-12-01T09:00:00+08:00';
  return {days,now:at('2026-12-01','17:00:00'),displayTimezone:'Asia/Shanghai',queryAccountId:'account-test',
    plan:{medicationStatus:'taking',reminders:[current],versions:[
      {id:'old',startedAt:'2026-11-01T00:00:00+08:00',endedAt:changed,timezone:'Asia/Shanghai',medicationStatus:'taking',items:[old]},
      {id:'new',startedAt:changed,endedAt:null,timezone:'Asia/Shanghai',medicationStatus:'taking',items:[current]}]},
    history:[event('2026-11-30','14:00'),event('2026-12-01','13:20')],
    rows:[rows('2026-11-30','13:30:00','16:00:00'),rows('2026-12-01','12:50:00','15:20:00')]};
}
function assess(input) {
  const original=JSON.stringify(input),report=build(input);
  assert.equal(JSON.stringify(input),original,'reports never rewrite measurements, confirmations or saved plans');
  return report.observation_assessment;
}

for (const days of [1,3,7]) test(`${days}-day report keeps Nov30 at 14:00 and Dec1 at 13:20`,()=>{
  const input=fixture(days),g=assess(input).groups[0];
  assert.equal(g.pairedDays,days===1?1:2);assert.equal(g.postTargetRate,1);
  assert.equal(g.measurementCount,days===1?2:4);
  const current=g.pairs.find(p=>p.date==='2026-12-01');
  assert.equal(current.doseAt,at('2026-12-01','13:20:00'));
  assert.equal(current.beforeTime,'2026-12-01 12:50:00');assert.equal(current.afterTime,'2026-12-01 15:20:00');
  if(days>1) {
    const previous=g.pairs.find(p=>p.date==='2026-11-30');
    assert.equal(previous.doseAt,at('2026-11-30','14:00:00'));
    assert.equal(previous.beforeTime,'2026-11-30 13:30:00');assert.equal(previous.afterTime,'2026-11-30 16:00:00');
    assert.equal(g.daily.find(d=>d.date==='2026-11-30').conclusion,'GOOD_RESPONSE');
    const beforeEdit=copy(input);beforeEdit.now=at('2026-11-30','17:00:00');
    beforeEdit.plan.reminders=copy(beforeEdit.plan.versions[0].items);beforeEdit.plan.versions=[{...beforeEdit.plan.versions[0],endedAt:null}];
    assert.deepEqual(copy(previous.readingIds),copy(assess(beforeEdit).groups[0].pairs[0].readingIds));
  }
});

test('old and new confirmation times cannot confirm the other schedule',()=>{
  for(const missing of ['old','new']) {
    const input=fixture();input.history.splice(missing==='old'?0:1,1);
    input.history.push(event(missing==='old'?'2026-11-30':'2026-12-01',missing==='old'?'13:20':'14:00'));
    const g=assess(input).groups[0];assert.equal(g.pairedDays,1);
    assert.equal(g.pairs[0].date,missing==='old'?'2026-12-01':'2026-11-30');
  }
});

test('undoing a historical dose removes just its old pair',()=>{
  const input=fixture();input.history.push({...input.history[0],action:'undone',at:at('2026-12-01','16:00:00')});
  const g=assess(input).groups[0];assert.equal(g.pairedDays,1);assert.equal(g.pairs[0].date,'2026-12-01');
});

test('a same-day edit after the old dose preserves its later post-dose reading',()=>{
  const input=fixture(),old=input.plan.versions[0],current=input.plan.versions[1];
  old.endedAt=current.startedAt='2026-12-01T14:30:00+08:00';
  input.plan.reminders[0].times=current.items[0].times=['18:00'];
  input.history=[event('2026-12-01','14:00')];input.rows=[rows('2026-12-01','13:30:00','16:00:00')];
  const g=assess(input).groups[0];assert.equal(g.pairedDays,1);
  assert.equal(g.pairs[0].doseAt,at('2026-12-01','14:00:00'));assert.equal(g.pairs[0].afterTime,'2026-12-01 16:00:00');
});

test('effective boundary is inclusive for the new schedule and exclusive for the old one',()=>{
  const input=fixture();input.plan.versions[0].endedAt=input.plan.versions[1].startedAt='2026-12-01T13:20:00+08:00';
  // Keeping the same clock across two snapshots must not duplicate the episode.
  input.plan.versions[0].items[0].times=['13:20'];
  input.history=[event('2026-12-01','13:20')];input.rows=[rows('2026-12-01','12:50:00','15:20:00')];
  const g=assess(input).groups[0];assert.equal(g.pairs.length,1);assert.equal(g.measurementCount,2);
});

test('cross-midnight old pair survives a time-only edit during its post-dose window',()=>{
  const input=fixture();input.plan.versions[0].items[0].times=['00:15'];
  input.plan.versions[0].endedAt=input.plan.versions[1].startedAt='2026-12-01T00:45:00+08:00';
  input.history=[event('2026-12-01','00:15')];
  input.rows=[rows('2026-11-30','23:45:00','23:46:00'),rows('2026-12-01','02:15:00','02:16:00')];
  const g=assess(input).groups[0];assert.equal(g.pairedDays,1);
  assert.equal(g.pairs[0].beforeTime,'2026-11-30 23:45:00');assert.equal(g.pairs[0].afterTime,'2026-12-01 02:15:00');
});

test('saving a new time repeatedly never replaces older valid pairs with the newest clock',()=>{
  const input=fixture(),current=input.plan.versions[1];
  current.endedAt='2026-12-01T16:00:00+08:00';
  const next={...copy(current),id:'third',startedAt:current.endedAt,endedAt:null};next.items[0].times=['18:00'];
  input.plan.versions.push(next);input.plan.reminders=copy(next.items);
  const g=assess(input).groups[0];assert.equal(g.pairedDays,2);assert.equal(g.measurementCount,4);
});

test('a genuine dose change still keeps the current-regimen boundary',()=>{
  const input=fixture();input.plan.versions[1].items[0].dose=input.plan.reminders[0].dose='2 mg';
  const g=assess(input).groups[0];assert.equal(g.pairedDays,1);assert.equal(g.pairs[0].date,'2026-12-01');
});

test('disabled current reminder cannot suppress historical confirmed doses',()=>{
  const input=fixture();input.plan.reminders[0].enabled=false;
  const g=assess(input).groups[0];assert.equal(g.pairedDays,1);assert.equal(g.pairs[0].date,'2026-11-30');
});

test('historical windows retain later-side priority, one reading per phase and range limits',()=>{
  const input=fixture(),details=input.rows[0].object.details;
  details.splice(0,details.length,...[['13:29:00',140,88],['13:45:00',145,90],['15:59:00',120,72],
    ['16:25:00',125,75],['16:30:01',119,71]].map(([time,highPressure,lowPressure])=>({time,highPressure,lowPressure,
      timestamp:String(at('2026-11-30',time)/1000)})));
  const g=assess(input).groups[0],p=g.pairs.find(p=>p.date==='2026-11-30');
  assert.equal(p.beforeTime,'2026-11-30 13:45:00');assert.equal(p.afterTime,'2026-11-30 16:25:00');
  assert.equal(g.measurementCount,4);assert.equal(g.postTargetRate,1);
});

test('historical schedule mode uses the same report UI and localized matching explanation',()=>{
  const ui=fs.readFileSync(path.join(root,'../components/MedicationObservationAssessment.vue'),'utf8');
  const component=vm.runInNewContext(ui.split('<script>')[1].split('</script>')[0].replace('export default','module.exports='),{module:{exports:{}}});
  const input=fixture(),assessment=assess(input);
  assert.equal(assessment.timeBasis,'effective_schedule');
  assert.equal(component.computed.scheduledObservation.call({assessment}),true);
  const langSource=fs.readFileSync(path.join(root,'../../../../api/language.js'),'utf8');
  const languages=vm.runInNewContext(langSource.replace('export default','module.exports='),{module:{exports:{}}});
  for(const locale of ['zh-CN','en-US','ar','es'])assert.ok(languages[locale]['矩阵按设置时间观察']);
  assert.match(languages['zh-CN']['矩阵按设置时间观察'],/历史时段仍按原设置匹配/);
});
