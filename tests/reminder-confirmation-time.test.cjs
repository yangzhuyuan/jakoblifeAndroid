const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const root=path.join(__dirname,'../pages/tabBar/main/Reminders/api');
const read=name=>fs.readFileSync(path.join(root,name+'.js'),'utf8').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');

for(const zone of ['Asia/Shanghai','America/New_York','Europe/Berlin','Asia/Kathmandu','Australia/Adelaide'])
test('original phone clock survives travel, with seasonal offsets: '+zone,()=>{
  const script=`const assert=require('node:assert/strict');
    const getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
    ${read('healthReminders')}
    const snapshots=['2026-01-15T10:15:00','2026-07-15T10:15:00'].map(value=>reminderEventTime(new Date(value).getTime()));
    const offsets=snapshots.map(row=>row.recordedOffsetMinutes);
    process.env.TZ='Asia/Shanghai';
    snapshots.forEach((row,i)=>{assert.equal(reminderEventClock(row).date,i?'2026-07-15':'2026-01-15');assert.equal(reminderEventClock(row).time,'10:15');});
    const legacy={at:snapshots[0].recordedAt},date=new Date(legacy.at);
    assert.equal(reminderEventClock(legacy).time,[date.getHours(),date.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':'));
    assert.equal(legacy.recordedTimeZone,undefined);
    process.stdout.write(JSON.stringify(offsets));`;
  const offsets=JSON.parse(execFileSync(process.execPath,['-'],{input:script,env:{...process.env,TZ:zone},encoding:'utf8'}));
  const expected={'Asia/Shanghai':[480,480],'America/New_York':[-300,-240],'Europe/Berlin':[60,120],'Asia/Kathmandu':[345,345],'Australia/Adelaide':[630,570]};
  assert.deepEqual(offsets,expected[zone]);
});

test('DST matching uses elapsed time: legacy confirmations stay supported and current settings use their scheduled occurrence',()=>{
  const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'].map(read).join('\n');
  const script=`const assert=require('node:assert/strict');const getDeviceTimeZone=()=> 'America/New_York';${source}
    const at=Date.parse('2026-11-01T01:15:00-05:00'),item={id:'med',enabled:true,times:['01:15'],weekdays:[1,2,3,4,5,6,7]};
    const input={now:Date.parse('2026-11-01T12:00:00-05:00'),days:1,
      plan:{medicationStatus:'taking',reminders:[item],versions:[{id:'v1',medicationStatus:'taking',startedAt:'2026-10-01T00:00:00-04:00',timezone:'America/New_York',items:[item]}]},
      history:[{kind:'medication',action:'completed',date:'2026-11-01',time:'01:15',itemIds:['med'],at}],
      rows:[{measuredAt:'2026-11-01T01:45:00-04:00',sbp:150,dbp:90,device_id:'cuff',source:'cuff'},
        {measuredAt:'2026-11-01T03:15:00-05:00',sbp:130,dbp:80,device_id:'cuff',source:'cuff'}]};
    assert.equal(buildMedicationReportV5(input).observation_assessment.groups[0].pairedDays,0);
    delete input.plan.reminders; // Legacy callers without a current schedule retain confirmation-based observation.
    const result=buildMedicationReportV5(input),group=result.observation_assessment.groups[0];
    assert.equal(group.pairedDays,1);assert.equal(group.confirmationBased,true);assert.equal(group.change.sbp,20);
    assert.equal(result.regimen.doses.actualTimeConfirmed,0);
    input.plan.reminders=[item];
    input.rows[0].measuredAt='2026-11-01T00:45:00-04:00';input.rows[1].measuredAt='2026-11-01T02:15:00-05:00';
    input.rows.forEach(row=>row.timezone='America/New_York');
    const scheduled=buildMedicationReportV5(input).observation_assessment.groups[0];
    assert.equal(scheduled.pairedDays,1);assert.equal(scheduled.confirmationBased,false);assert.equal(scheduled.change.sbp,20);
    input.rows[1].measuredAt='2026-11-01T03:15:00-05:00';
    assert.equal(buildMedicationReportV5(input).observation_assessment.groups[0].pairedDays,0,'three elapsed hours are outside the post-dose window');`;
  execFileSync(process.execPath,['-'],{input:script,env:{...process.env,TZ:'America/New_York'},stdio:'pipe'});
});

test('saved history UI formats the original clock with the active display locale',()=>{
  const api=vm.runInNewContext(read('healthReminders')+';({reminderEventClock})',{Date});
  const source=fs.readFileSync(path.join(__dirname,'../pages/tabBar/main/Reminders/components/HealthReminderHistory.vue'),'utf8');
  const script=source.split('<script>')[1].split('</script>')[0].replace(/\s*import[\s\S]*?from\s+['"][^'"]+['"]/g,'').replace('export default','component=');
  const component=vm.runInNewContext(script,{Date,...api,ReminderIcon:{},reminderDisplayTime:(page,time)=>page.locale+' '+time});
  const event={at:Date.parse('2026-11-27T15:15:00Z'),recordedOffsetMinutes:-300};
  assert.equal(component.methods.timestamp.call({locale:'en'},event),'2026-11-27 en 10:15');
  assert.equal(component.methods.timestamp.call({locale:'zh'},event),'2026-11-27 zh 10:15');
});
