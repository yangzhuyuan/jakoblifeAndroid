const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const strip = source => source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const source = ['pages/api/unitls/timezone.js', 'pages/api/unitls/measurementTime.js',
  ...['healthReminders', 'medicationEffectTrend', 'medicationAnalysisV3', 'medicationObservationAssessment', 'medicationReportV5']
    .map(name => 'pages/tabBar/main/Reminders/api/' + name + '.js')].map(name => strip(read(name))).join('\n');
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const plain = value => JSON.parse(JSON.stringify(value));
function runtime(zone, nativeZone) {
  process.env.TZ = zone;
  const context={Date,Intl};
  if (nativeZone) context.plus={os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>nativeZone,getOffset:at=>{
    const parts=new Intl.DateTimeFormat('en-GB',{timeZone:nativeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at));
    const p=key=>parts.find(value=>value.type===key).value;
    return Date.parse(['year','month','day'].map(p).join('-')+'T'+['hour','minute','second'].map(p).join(':')+'Z')-Math.floor(at/1000)*1000;
  }})})}};
  return vm.runInNewContext(source + ';({measurementRequestOptions,buildMedicationReportV5,reminderEventClock})', context);
}
function fixture(origin, offset, day = '2026-11-27', time = '12:00') {
  const dose = Date.parse(day + 'T' + time + ':00' + offset);
  const item = {id:'one', name:'test', enabled:true, times:[time], weekdays:[1,2,3,4,5,6,7]};
  const event = {kind:'medication', date:day, time, scheduledAt:dose, at:dose, confirmedAt:dose,
    recordedTimeZone:origin, recordedOffsetMinutes:Number(offset.slice(0,3)) * 60 + Math.sign(Number(offset.slice(0,3))) * Number(offset.slice(4)),
    itemIds:['one'], action:'completed'};
  return {now:dose + 3 * 3600000, days:3, calendarWeek:true,
    plan:{medicationStatus:'taking', reminders:[item], versions:[{id:'v', timezone:origin, medicationStatus:'taking',
      startedAt:'2026-01-01T00:00:00' + offset, items:[item]}]},
    history:[event], bpHistory:[{...event, kind:'bp', itemIds:['bp'], at:dose + 7200000, recordedAt:dose + 7200000}],
    rows:[[-30,150,95],[120,125,75]].map(([minutes,highPressure,lowPressure]) => {
      const at = dose + minutes * 60000, server = new Date(at + 8 * 3600000).toISOString();
      return {deviceSn:'cuff', source:'cuff', dateTime:server.slice(0,10), object:{details:[{
        timestamp:String(at / 1000), time:server.slice(11,19), highPressure, lowPressure
      }]}};
    })};
}
function report(input, zone, jsZone = zone) {
  const api = runtime(jsZone, zone), before = JSON.stringify(input);
  let response;
  const options = api.measurementRequestOptions({url:'/device_app/query_log_v2',
    data:{startTime:'2026-01-01 00:00:00',endTime:'2026-12-31 23:59:59'},success:value => response = value});
  options.success({data:{code:200,data:input.rows}});
  const result = api.buildMedicationReportV5({...input,rows:response.data.data,displayTimezone:zone});
  assert.equal(JSON.stringify(input), before, 'report never rewrites measurement/plan/confirmation records');
  assert.deepEqual(plain(response.data.data.flatMap(r => r.object.details.map(d => d.timestamp)).sort()),
    input.rows.flatMap(r => r.object.details.map(d => d.timestamp)).sort(), 'upload/delete timestamp keys stay intact');
  return {result, group:result.observation_assessment.groups[0], api};
}

for (const [origin,offset,view,day,expectedDate] of [
  ['Asia/Shanghai','+08:00','America/Los_Angeles','2026-11-27','2026-11-26'],
  ['America/Los_Angeles','-08:00','Asia/Shanghai','2026-11-27','2026-11-28'],
  ['America/Los_Angeles','-07:00','Asia/Shanghai','2026-07-27','2026-07-28'],
  ['Asia/Shanghai','+08:00','America/Los_Angeles','2026-11-23','2026-11-22'],
  ['Asia/Kathmandu','+05:45','Asia/Shanghai','2026-11-27','2026-11-27']
]) for (const days of [1,3,7]) test(`${days} day report preserves a pair from ${origin} ${day} in ${view}`, () => {
  const input = {...fixture(origin,offset,day),days};
  const home = report(input,origin), abroad = report(input,view), back = report(input,origin);
  for (const value of [home,abroad,back]) {
    assert.equal(value.group.pairedDays,1);
    assert.equal(value.group.postTargetRate,1);
    assert.deepEqual(plain(value.group.change),plain(home.group.change));
    assert.deepEqual(plain(value.group.pairs[0].readingIds),plain(home.group.pairs[0].readingIds));
  }
  const daily = abroad.group.daily.find(d => d.date === expectedDate);
  assert.equal(daily.status,'TARGET'); assert.equal(daily.conclusion,'GOOD_RESPONSE');
  assert.equal(daily.confirmedCount,1); assert.equal(daily.bpConfirmedCount,1);
  assert.equal(abroad.result.observation_assessment.confirmedCount,1);
  assert.deepEqual(plain(abroad.api.reminderEventClock(input.history[0])),{date:day,time:'12:00'}, 'reminder history retains its saved clock');
  assert.deepEqual(plain(abroad.result.readings.map(r => r.at)),plain(home.result.readings.map(r => r.at)));
});

test('unconfirmed pairs remain excluded in both timezone directions', () => {
  for (const [origin,offset,view] of [['Asia/Shanghai','+08:00','America/Los_Angeles'],['America/Los_Angeles','-08:00','Asia/Shanghai']]) {
    const input=fixture(origin,offset); input.history=[]; input.bpHistory=[];
    assert.equal(report(input,origin).group.pairedDays,0);
    assert.equal(report(input,view).group.pairedDays,0);
  }
});

test('saved measurement timezone wins over a plan saved in a different country', () => {
  const input=fixture('America/Los_Angeles','-08:00'); input.bpHistory=[];
  input.plan.versions[0].timezone='Asia/Shanghai';
  input.rows.forEach(r => r.object.details.forEach(d => d.timezone='America/Los_Angeles'));
  for (const zone of ['Asia/Shanghai','America/Los_Angeles']) assert.equal(report(input,zone).group.pairedDays,1);
});

test('new overseas reminder timezone wins over an older China plan without moving the dose to confirmation time', () => {
  const input=fixture('America/Los_Angeles','-08:00'); input.bpHistory=[];
  input.plan.versions[0].timezone='Asia/Shanghai';
  input.history[0].at += 3600000; input.history[0].confirmedAt += 3600000;
  for (const zone of ['Asia/Shanghai','America/Los_Angeles']) assert.equal(report(input,zone).group.pairedDays,1);
});

test('offset-only and legacy scheduled occurrence evidence still support cross-border matching', () => {
  for (const legacy of [false,true]) {
    const input=fixture('America/Los_Angeles','-08:00'); input.bpHistory=[]; delete input.plan.versions[0].timezone;
    delete input.history[0].recordedTimeZone;
    if (legacy) delete input.history[0].recordedOffsetMinutes;
    for (const zone of ['Asia/Shanghai','America/Los_Angeles']) assert.equal(report(input,zone).group.pairedDays,1);
  }
});

test('unknown historical timezone does not invent a pair in the viewing timezone', () => {
  const input=fixture('America/Los_Angeles','-08:00'); input.history=[]; input.bpHistory=[]; delete input.plan.versions[0].timezone;
  for (const zone of ['Asia/Shanghai','America/Los_Angeles']) assert.equal(report(input,zone).group.pairedDays,0);
});

test('current time edits, missing phases and out-of-window measurements remain unpaired after travel', () => {
  for (const variant of ['edited','missing','late','disabled','weekday']) {
    const input=fixture('America/Los_Angeles','-08:00');
    if (variant==='edited') input.plan.reminders[0].times=['15:00'];
    if (variant==='missing') input.rows.pop();
    if (variant==='late') input.rows[1].object.details[0].timestamp=String(Number(input.rows[1].object.details[0].timestamp) + 31*60);
    if (variant==='disabled') input.plan.reminders[0].enabled=false;
    if (variant==='weekday') input.plan.reminders[0].weekdays=[1];
    for (const zone of ['Asia/Shanghai','America/Los_Angeles']) assert.equal(report(input,zone).group.pairedDays,0,variant);
  }
});

test('a dose near midnight retains its pre-dose reading across the report date boundary', () => {
  const input=fixture('America/Los_Angeles','-08:00','2026-11-27','00:15');
  for (const zone of ['Asia/Shanghai','America/Los_Angeles']) assert.equal(report(input,zone).group.pairedDays,1);
});

test('DST transition matching uses elapsed minutes and the saved zone on both sides of the clock change', () => {
  for (const [day,time,offset] of [['2026-11-01','01:30','-07:00'],['2026-03-08','01:30','-08:00']]) {
    const input=fixture('America/Los_Angeles',offset,day,time);input.bpHistory=[];
    for (const zone of ['Asia/Shanghai','America/Los_Angeles']) {
      const value=report(input,zone);assert.equal(value.group.pairedDays,1);assert.equal(value.group.postTargetRate,1);
    }
  }
});

test('each historical day keeps its own timezone after travelling and saving a later plan', () => {
  const input=fixture('America/Los_Angeles','-08:00');
  const older=fixture('Asia/Shanghai','+08:00','2026-11-26');
  const changed='2026-11-27T00:00:00Z';
  input.plan.versions=[{...older.plan.versions[0],endedAt:changed}, {...input.plan.versions[0],id:'new',startedAt:changed}];
  input.rows.push(...older.rows);input.history.push(...older.history);input.bpHistory.push(...older.bpHistory);
  const home=report(input,'America/Los_Angeles'),china=report(input,'Asia/Shanghai');
  // A timezone-changing plan still retains the pre-existing regimen boundary rule.
  assert.equal(home.group.pairedDays,1);assert.equal(china.group.pairedDays,1);
  assert.deepEqual(plain(home.group.pairs[0].readingIds),plain(china.group.pairs[0].readingIds));
  assert.equal(home.group.measurementCount,2);assert.equal(china.group.measurementCount,2);
});

test('time-only version edits preserve both daily pairs when viewing from another timezone', () => {
  for (const [origin,offset,view] of [['Asia/Shanghai','+08:00','America/Los_Angeles'],
    ['America/Los_Angeles','-08:00','Asia/Shanghai']]) {
    const previous=fixture(origin,offset,'2026-11-30','14:00');
    const input=fixture(origin,offset,'2026-12-01','13:20');
    const changed='2026-12-01T09:00:00'+offset;
    input.plan.versions=[{...previous.plan.versions[0],endedAt:changed},
      {...input.plan.versions[0],id:'edited',startedAt:changed}];
    input.rows.push(...previous.rows);input.history.push(...previous.history);input.bpHistory.push(...previous.bpHistory);
    const home=report(input,origin),away=report(input,view);
    for(const value of [home,away]) {
      assert.equal(value.group.pairedDays,2);assert.equal(value.group.postTargetRate,1);
      assert.equal(value.group.measurementCount,4);
      assert.deepEqual(plain(value.group.pairs.map(p=>p.doseAt).sort()),
        [Date.parse('2026-11-30T14:00:00'+offset),Date.parse('2026-12-01T13:20:00'+offset)].sort());
    }
    assert.deepEqual(plain(home.group.pairs.flatMap(p=>p.readingIds).sort()),plain(away.group.pairs.flatMap(p=>p.readingIds).sort()));
  }
});

test('a WebView retaining its old timezone still pairs and displays according to the native phone zone', () => {
  for (const [origin,offset,view] of [['Asia/Shanghai','+08:00','America/Los_Angeles'],['America/Los_Angeles','-08:00','Asia/Shanghai']]) {
    const input=fixture(origin,offset),value=report(input,view,origin),fresh=report(input,view);
    assert.equal(value.group.pairedDays,1);
    assert.deepEqual(plain(value.group.daily),plain(fresh.group.daily));
    assert.deepEqual(plain(value.result.window),plain(fresh.result.window));
  }
});

test('target and risk colors are unchanged after a cross-border switch', () => {
  for (const [sbp,dbp,status] of [[125,75,'TARGET'],[145,90,'HIGH'],[85,55,'LOW'],[185,125,'SEVERE_HIGH']]) {
    const input=fixture('America/Los_Angeles','-08:00');
    Object.assign(input.rows[1].object.details[0],{highPressure:sbp,lowPressure:dbp});
    for (const zone of ['Asia/Shanghai','America/Los_Angeles']) {
      const value=report(input,zone), day=value.group.daily.find(d => d.valid);
      assert.equal(day.status,status); assert.equal(value.group.postTargetRate,status==='TARGET'?1:0);
    }
  }
});

test('the report component opts into the display clock for initial, BP-confirmation and exported input', () => {
  const ui=read('pages/tabBar/main/Reminders/components/MedicationReportV3.vue');
  assert.match(ui,/reportInput = \{[^\n]*displayTimezone/);
  assert.match(ui,/buildMedicationReportV5\(\{ \.\.\.reportInput, bpHistory/);
  assert.match(ui,/input: \{[\s\S]*?history,\s*displayTimezone/);
});
