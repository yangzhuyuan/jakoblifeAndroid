const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const originalTZ = process.env.TZ;
process.env.TZ = 'America/Los_Angeles';
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const root = path.join(__dirname, '../pages/tabBar/main/Reminders');
const strip = value => value.replace(/^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const read = name => fs.readFileSync(path.join(root, 'api', name + '.js'), 'utf8');
const build = vm.runInNewContext(['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name => strip(read(name))).join('\n') + ';buildMedicationReportV5', {Date, Intl});
const copy = value => JSON.parse(JSON.stringify(value));
const zone = 'America/Los_Angeles', date = '2026-12-02';
const at = time => Date.parse(date + 'T' + time + '-08:00');
const stamp = time => new Date(at(time)).toISOString();
const item = (id, time, extra = {}) => ({id, name:'Saved medicine', dose:'1 mg', note:'', sound:'system', enabled:true,
  times:[time], weekdays:[1,2,3,4,5,6,7], ...extra});
const first = () => item('reminder-a','11:06'), second = () => item('reminder-b','15:48');
const event = (id, time) => ({kind:'medication', date, time, itemIds:[id], action:'completed',
  at:at(time+':06'), confirmedAt:at(time+':06'), scheduledAt:at(time+':00'),
  recordedAt:at(time+':06'), recordedTimeZone:zone, recordedOffsetMinutes:-480});
const version = (id, start, end, items, status = 'unknown', extra = {}) => ({id,
  startedAt:start ? stamp(start) : null, endedAt:end ? stamp(end) : null,
  timezone:zone, medicationStatus:status, confirmedAllDrugs:false, items, ...extra});
// De-identified production shape: old snapshots were unknown; status/drug edits
// after the measurements must not become a new lower bound for these pairs.
function fixture() {
  const edited = [first(), second()].map(med => ({...med, name:'Edited name', dose:'2 mg',
    clinical:{startAt:'2026-12-30', endAt:'', confirmed:false, market:'US'}}));
  return {reminderBased:true, days:1, now:at('18:13:00'), displayTimezone:zone, queryAccountId:'test-account',
    plan:{version:1, medicationStatus:'taking', confirmedAllDrugs:true, reminders:edited,
      versions:[version('first','10:35:23','15:17:10',[first()]),
        version('second','15:17:10','18:03:32',[first(),second()]),
        version('status','18:03:32','18:06:37',[first(),second()],'taking'),
        version('metadata','18:06:37',null,edited,'taking',{confirmedAllDrugs:true})]},
    history:[event('reminder-a','11:06'),event('reminder-b','15:48')],
    rows:[{dateTime:date,deviceSn:'test-account',object:{details:[
      ['17:49:14',116,77],['15:20:07',118,76],['13:06:20',150,90],['10:36:43',123,80]
    ].map(([time,highPressure,lowPressure])=>({dateTime:date,time,highPressure,lowPressure,
      timestamp:String(at(time)/1000),displayMeasuredAt:at(time),displayTimezone:zone}))}}]};
}
const assessments = report => [report.observation_assessment,...report.historical_observation_assessments.map(value=>value.assessment)];
const pairs = report => assessments(report).flatMap(value=>value.groups.flatMap(group=>group.pairs));
const selected = report => copy(pairs(report).map(pair=>({doseAt:pair.doseAt,readingIds:pair.readingIds,conclusion:pair.conclusion}))).sort((a,b)=>a.doseAt-b.doseAt);
function report(input) {const before=JSON.stringify(input), result=build(input);assert.equal(JSON.stringify(input),before);return result;}
function change(input, time, reminders) {
  input.plan.versions.at(-1).endedAt=stamp(time);
  input.plan.versions.push(version('edit-'+time,time,null,copy(reminders),'unknown'));
  input.plan.reminders=copy(reminders);
}

test('Los Angeles four readings pair with two confirmations despite late status and drug metadata edits',()=>{
  const result=report(fixture()), group=result.observation_assessment.groups[0];
  assert.equal(result.medication_status,'taking');assert.equal(pairs(result).length,2);
  assert.equal(result.readings.length,4);assert.equal(group.pairedDays,1);assert.equal(group.measurementCount,4);
  assert.deepEqual(copy(pairs(result).map(pair=>pair.doseAt)),[at('11:06:00'),at('15:48:00')]);
  assert.equal(group.before.sbp,120.5);assert.equal(group.after.sbp,133);
  assert.ok(!group.reasons.includes('REGIMEN_UNKNOWN'));assert.equal(result.historical_observation_assessments.length,0);
  assert.ok(!result.reason_codes.some(code=>/DRUG|REGIMEN/.test(code)));
});

test('enabled reminders override old manual statuses; disabled reminders keep the saved historical results',()=>{
  for(const status of ['unknown','not_taking','taking']) {
    const input=fixture();input.plan.medicationStatus=status;
    assert.equal(pairs(report(input)).length,2);
  }
  const input=fixture(), before=selected(report(input));
  change(input,'18:08:00',input.plan.reminders.map(med=>({...med,enabled:false})));
  const closed=report(input);assert.equal(closed.medication_status,'not_taking');assert.deepEqual(selected(closed),before);
  assert.equal(closed.historical_observation_assessments.length,1);
  change(input,'18:10:00',input.plan.reminders.map(med=>({...med,enabled:true})));
  assert.deepEqual(selected(report(input)),before);
});

for (const days of [3,7]) test(days+'-day statistics survive late metadata edits, disabling and reenabling reminders',()=>{
  const input={...fixture(),days,calendarWeek:false}, initial=report(input);
  const before=selected(initial), initialGroup=initial.observation_assessment.groups[0];
  const statistics=g=>copy({before:g.before,after:g.after,change:g.change,pairedDays:g.pairedDays,
    postTargetRate:g.postTargetRate,responseRate:g.responseRate,lowRate:g.lowRate,riseRate:g.riseRate,
    overallTargetRate:g.overallTargetRate,overallMeasurementCount:g.overallMeasurementCount});
  assert.equal(initialGroup.conclusion,'SINGLE_DAY_OBSERVATION');assert.equal(initialGroup.pairedDays,1);
  change(input,'18:08:00',input.plan.reminders.map(med=>({...med,enabled:false})));
  const closed=report(input), historical=closed.historical_observation_assessments[0].assessment.groups[0];
  assert.deepEqual(selected(closed),before);assert.deepEqual(statistics(historical),statistics(initialGroup));
  change(input,'18:10:00',input.plan.reminders.map(med=>({...med,enabled:true})));
  const reopened=report(input);assert.deepEqual(selected(reopened),before);
  const retained=assessments(reopened).flatMap(value=>value.groups).filter(g=>g.pairedDays>0);
  assert.equal(retained.length,1,'reopening keeps the earlier report in its saved history without duplicating it');
  assert.deepEqual(statistics(retained[0]),statistics(initialGroup));
});

test('each occurrence still needs confirmation; an undo removes only that occurrence',()=>{
  const input=fixture();input.history=[];assert.equal(pairs(report(input)).length,0);
  input.history=[event('reminder-b','15:48')];assert.equal(pairs(report(input)).length,1);
  input.history.push(event('reminder-a','11:06'),{...event('reminder-b','15:48'),at:at('18:09:00'),action:'undone'});
  const result=report(input);assert.equal(pairs(result).length,1);assert.equal(pairs(result)[0].doseAt,at('11:06:00'));
});

test('editing a time after confirmation keeps the earlier scheduled anchor and does not duplicate the pair',()=>{
  const input=fixture(), before=selected(report(input));
  change(input,'18:08:00',[item('reminder-a','09:00'),item('reminder-b','19:00')]);
  assert.deepEqual(selected(report(input)),before);
});

test('disabled intervals and reminders added after their scheduled time cannot acquire a pair',()=>{
  const input=fixture();
  input.plan.versions[1].items[1].enabled=false;
  assert.equal(pairs(report(input)).length,1);
  input.plan.versions[1].items[1].enabled=true;
  input.plan.versions[0].endedAt=stamp('16:00:00');input.plan.versions[1].startedAt=stamp('16:00:00');
  assert.equal(pairs(report(input)).length,1);
});

test('pre-dose BP may precede the reminder save if the confirmed dose belongs to the enabled snapshot',()=>{
  const input=fixture();input.plan.versions[0].startedAt=stamp('10:50:00');
  assert.equal(pairs(report(input)).length,2);
});

test('enabled legacy reminders need no manual regimen start to match confirmed dose windows',()=>{
  const input=fixture();input.plan.versions=[];input.plan.medicationStatus='unknown';
  assert.equal(pairs(report(input)).length,2);
});

test('closing a legacy plan preserves confirmed pairs from its saved pre-close snapshot',()=>{
  const input=fixture();input.plan.versions=[];
  const before=selected(report(input)), enabled=copy(input.plan.reminders);
  input.plan.reminders.forEach(med=>med.enabled=false);
  input.plan.versions=[version('legacy',null,'18:08:00',enabled,'unknown',{legacy:true}),
    version('closed','18:08:00',null,input.plan.reminders)];
  assert.deepEqual(selected(report(input)),before);
});

test('saved reminder mode derives status from switches and retains drug data and earlier snapshots',async()=>{
  let saved=fixture().plan, clock=at('18:08:00');
  class Clock extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}
  const create=vm.runInNewContext(strip(read('medicationReminder'))+';createMedicationReminderStore',
    {Date:Clock,getDeviceTimeZone:()=>zone,console:{log(){}}});
  const store=create({baseUrl:'memory-only',storage:{getStorageSync:key=>({token:'t',userid:'test-account',URL_APP_IP:'memory-only'}[key])},
    get:async()=>({code:200,rows:[{dataType:'MedicationReminder',data:copy(saved)}]}),
    post:async(url,body)=>{saved=JSON.parse(body.data);return {code:200};}});
  const before=copy(saved), active=await store.savePlan(saved.reminders,{reminderBased:true,medicationStatus:'unknown'});
  assert.equal(active.medicationStatus,'taking');assert.equal(active.reportBasis,'reminders');
  for(const [index,med] of active.reminders.entries()) {
    assert.equal(med.name,before.reminders[index].name);assert.equal(med.dose,before.reminders[index].dose);
    assert.equal(med.clinical.startAt,'2026-12-30');assert.equal(med.clinical.market,'US');assert.equal(med.clinical.confirmed,false);
  }
  assert.deepEqual(copy(active.versions.slice(0,3)),before.versions.slice(0,3));
  clock=at('18:10:00');const closed=await store.savePlan(active.reminders.map(med=>({...med,enabled:false})),{});
  assert.equal(closed.medicationStatus,'not_taking');assert.equal(closed.versions.at(-2).items[0].enabled,true);
  assert.deepEqual(selected(report({...fixture(),plan:closed})),selected(report(fixture())));
});

test('boxed manual status and drug fields are commented out of the active template',()=>{
  const source=fs.readFileSync(path.join(root,'MedicationReminder.vue'),'utf8').split('<script>')[0];
  assert.match(source,/<!--[^]*?<MedicationDrugFields[^]*?-->/);
  const active=source.replace(/<!--[^]*?-->/g,'');
  assert.doesNotMatch(active,/MedicationDrugFields|regimen-status|regimen-confirm/);
  assert.match(active,/hrt\('time'\)/);
});
