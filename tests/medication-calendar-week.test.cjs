const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const root=path.join(__dirname,'../pages/tabBar/main/Reminders/api');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name=>fs.readFileSync(path.join(root,name+'.js'),'utf8').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'')).join('\n');
const localReminderDate=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
const api=vm.runInNewContext(source+';({buildMedicationReportV5,normalizeAnalysisReadings})',{Date,Intl,localReminderDate,getDeviceTimeZone:()=>Intl.DateTimeFormat().resolvedOptions().timeZone});
if(process.argv[2]==='calendar-fixture'){
  const cases=JSON.parse(process.argv[3]);
  process.stdout.write(JSON.stringify(cases.map(value=>{
    const now=Date.parse(value.now),plan={medicationStatus:'taking',versions:[{id:'v',startedAt:'2025-01-01T00:00:00Z',
      medicationStatus:'taking',items:[{id:'med',times:['12:00'],weekdays:[1,2,3,4,5,6,7]}]}]};
    const rows=(value.times||[]).map((time,index)=>({measuredAt:time,source:'cuff',device_id:'device',sbp:120+index,dbp:80,timezone:'UTC'}));
    const original=JSON.stringify(rows),report=api.buildMedicationReportV5({now,rows,plan,days:value.days||7,calendarWeek:value.calendarWeek!==false,reportDate:value.reportDate});
    return {window:report.window,today:report.observation_assessment.today,dates:report.observation_assessment.dates,
      measurements:api.normalizeAnalysisReadings(rows,now).readings.map(row=>({at:row.at,date:row.date,time:row.time,timezone:row.timezone})),
      states:report.observation_assessment.groups[0]?.daily.map(day=>day.status),planned:report.regimen.doses.planned,unchanged:original===JSON.stringify(rows)};
  })));
}else{
  const test=require('node:test'),assert=require('node:assert/strict');
  function run(zone,cases){
    const child=spawnSync(process.execPath,[__filename,'calendar-fixture',JSON.stringify(cases)],{encoding:'utf8',env:{...process.env,TZ:zone}});
    assert.equal(child.status,0,child.stderr);return JSON.parse(child.stdout);
  }
  for(const [zone,cases]of[
    ['Asia/Shanghai',[{now:'2026-11-27T08:00:00Z',start:'2026-11-23',end:'2026-11-29',today:'2026-11-27'},
      {now:'2026-11-22T16:30:00Z',start:'2026-11-23',end:'2026-11-29',today:'2026-11-23'}]],
    ['America/Los_Angeles',[{now:'2026-11-23T01:00:00Z',start:'2026-11-16',end:'2026-11-22',today:'2026-11-22'},
      {now:'2026-11-23T08:30:00Z',start:'2026-11-23',end:'2026-11-29',today:'2026-11-23'}]],
    ['Europe/Madrid',[{now:'2026-01-01T12:00:00Z',start:'2025-12-29',end:'2026-01-04',today:'2026-01-01'},
      {now:'2026-10-25T12:00:00Z',start:'2026-10-19',end:'2026-10-25',today:'2026-10-25'}]],
    ['America/New_York',[{now:'2026-03-08T12:00:00Z',start:'2026-03-02',end:'2026-03-08',today:'2026-03-08'},
      {now:'2026-11-01T12:00:00Z',start:'2026-10-26',end:'2026-11-01',today:'2026-11-01'}]],
    ['Asia/Riyadh',[{now:'2026-11-27T08:00:00Z',start:'2026-11-23',end:'2026-11-29',today:'2026-11-27'}]]
  ])test('Monday-to-Sunday calendar follows local dates in '+zone,()=>{
    const reports=run(zone,cases);
    reports.forEach((report,index)=>{
      const expected=cases[index];assert.deepEqual(report.window,{start:expected.start,end:expected.end,days:7});
      assert.equal(report.today,expected.today);assert.equal(report.dates.length,7);
      assert.equal(report.dates[0],expected.start);assert.equal(report.dates[6],expected.end);
      assert.equal(new Set(report.dates).size,7);assert.ok(report.unchanged);
    });
  });
  test('readings retain their recorded UTC dates while the calendar and future-instant checks follow the phone',()=>{
    const [report]=run('America/Los_Angeles',[{now:'2026-11-24T20:00:00Z',times:[
      '2026-11-23T07:30:00Z', // Sunday 23:30 local: previous week
      '2026-11-23T08:30:00Z', // Monday 00:30 local
      '2026-11-24T07:30:00Z', // Monday 23:30 local
      '2026-11-25T08:30:00Z'  // Future: excluded
    ]}]);
    assert.deepEqual(report.measurements.map(row=>row.date),['2026-11-23','2026-11-23','2026-11-24']);
    assert.deepEqual(report.measurements.map(row=>row.time),['07:30:00','08:30:00','07:30:00']);
    assert.ok(report.measurements.every(row=>row.timezone==='UTC'),'preserve original source timezone metadata');
    assert.deepEqual(report.states,['MISSING','MISSING','UPCOMING','UPCOMING','UPCOMING','UPCOMING','UPCOMING']);
    assert.equal(report.planned,2);assert.ok(report.unchanged);
  });
  test('calendar mode changes only the seven-day range; one and three days retain their date windows',()=>{
    const now=new Date(2026,10,27,16).getTime();
    for(const days of [1,3]){
      const before=api.buildMedicationReportV5({now,days}),after=api.buildMedicationReportV5({now,days,calendarWeek:true});
      assert.deepEqual(after,before);
    }
  });
  for(const [zone,now,date]of[
    ['Asia/Shanghai','2026-12-03T00:30:00+08:00','2026-12-02'],
    ['America/Los_Angeles','2026-12-02T18:13:00-08:00','2026-12-01'],
    ['America/New_York','2026-11-02T12:00:00-05:00','2026-11-01'],
    ['America/New_York','2026-03-09T12:00:00-04:00','2026-03-08'],
    ['Europe/Madrid','2026-01-01T12:00:00+01:00','2025-12-31']
  ])test('selected single-day report preserves its date across month, year and DST boundaries in '+zone+' '+date,()=>{
    const report=run(zone,[{now,days:1,calendarWeek:false,reportDate:date}])[0];
    assert.deepEqual(report.window,{start:date,end:date,days:1});assert.deepEqual(report.dates,[date]);
    assert.equal(report.unchanged,true);
  });
  test('invalid or future report dates fall back to today and cannot change other report ranges',()=>{
    const now=new Date(2026,10,27,16).getTime();
    for(const reportDate of ['2026-02-30','invalid','2026-11-28','2026-11-26T12:00:00Z']) {
      const report=api.buildMedicationReportV5({now,days:1,reportDate});
      assert.deepEqual(JSON.parse(JSON.stringify(report.window)),{start:'2026-11-27',end:'2026-11-27',days:1});
    }
    for(const days of [3,7])assert.deepEqual(api.buildMedicationReportV5({now,days,reportDate:'2026-11-20'}),api.buildMedicationReportV5({now,days}));
  });
}
