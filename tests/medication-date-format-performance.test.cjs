const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function setup(){
  const constructed=[];
  function Format(...args){constructed.push(args[1].timeZone);return new Intl.DateTimeFormat(...args);}
  const c=vm.createContext({Date,Intl:{DateTimeFormat:Format}});
  for(const name of ['medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']){
    const source=fs.readFileSync(path.join(__dirname,'../pages/tabBar/main/Reminders/api',name+'.js'),'utf8');
    vm.runInContext(source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,''),c);
  }
  return {c,constructed};
}

test('report date and scheduled-dose conversions reuse one formatter per timezone across rebuilds',()=>{
  const {c,constructed}=setup();
  for(let rebuild=0;rebuild<3;rebuild++)for(const zone of ['Asia/Shanghai','Asia/Kathmandu'])for(let day=1;day<=7;day++){
    const date='2026-12-'+String(day).padStart(2,'0'),offset=zone==='Asia/Shanghai'?8*60:5*60+45;
    const wall=Date.parse(date+'T11:20:00Z'),at=wall-offset*60000;
    assert.equal(c.v5LocalDate(at,zone),date);
    assert.equal(c.observationScheduledInstant(wall,{date,time:'11:20:00',at,timezone:zone},new Map()),at);
  }
  assert.deepEqual(constructed,['Asia/Shanghai','Asia/Kathmandu']);
});

test('shared formatters preserve repeated and missing DST dose clocks and invalid-zone offset fallback',()=>{
  const {c}=setup(),zone='America/New_York';
  const resolve=(date,time,at,timezone=zone)=>c.observationScheduledInstant(Date.parse(date+'T'+time+'Z'),{date,time,at:Date.parse(at),timezone},new Map());
  assert.equal(resolve('2026-11-01','01:30:00','2026-11-01T06:30:00Z'),Date.parse('2026-11-01T05:30:00Z'));
  assert.equal(resolve('2026-03-08','02:30:00','2026-03-08T07:30:00Z'),Date.parse('2026-03-08T07:30:00Z'));
  assert.equal(resolve('2026-12-07','11:20:00','2026-12-07T03:20:00Z','Invalid/Timezone'),Date.parse('2026-12-07T03:20:00Z'));
  assert.equal(c.v5LocalDate(Date.parse('2026-12-07T03:20:00Z'),'Invalid/Timezone'),null);
});

test('repeated historical plans resolve each phone slot once per report and keep recorded dose instants',()=>{
  const {c}=setup();let resolutions=0;
  c.reminderPhoneInstant=(date,time)=>{resolutions++;return Date.parse(date+'T'+time+':00Z');};
  c.localReminderDate=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  const now=Date.parse('2026-12-07T20:00:00Z'),item={id:'med',times:['08:00'],weekdays:[1,2,3,4,5,6,7]};
  const versions=Array.from({length:25},(_,i)=>({medicationStatus:'taking',startedAt:'2026-11-01T00:00:00Z',endedAt:i<24?'2026-12-01T00:00:00Z':null,items:[item]}));
  const history=[{kind:'medication',itemIds:['med'],date:'2026-12-07',time:'08:00',action:'completed',scheduledAt:Date.parse('2026-12-07T07:00:00Z'),at:Date.parse('2026-12-07T08:05:00Z')}];
  const first=c.doseSummary({versions},history,'2026-12-01','2026-12-07',now);
  assert.equal(first.planned,7);assert.equal(first.confirmed,1);assert.equal(resolutions,6);
  const second=c.doseSummary({versions},history,'2026-12-01','2026-12-07',now);
  assert.equal(resolutions,12);assert.deepEqual(first,second);
});
