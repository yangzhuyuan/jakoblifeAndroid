const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const strip=text=>text.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
const source=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5','medicationSevenDayReport']
  .map(name=>strip(read('pages/tabBar/main/Reminders/api/'+name+'.js'))).join('\n');
const api=vm.runInNewContext(source+';({buildMedicationReportV5,buildMedicationSevenDayReport,buildMedicationSevenDayAssessments,medicationDailyReportGreen})',{Date,Intl});
const dates=Array.from({length:7},(_,i)=>'2026-11-'+(21+i));
function entries(green,valid=7,low=0){return dates.map((date,i)=>{
  const conclusion=i>=valid?'INSUFFICIENT_DATA':i<green?'GOOD_RESPONSE':i<green+low?'LOW_RISK':'NO_CLEAR_RESPONSE';
  return {date,assessment:{groups:[{id:'cuff',conclusion,pairedConclusion:conclusion,pairedDays:i<valid?1:0,
    daily:[{date,valid:i<valid,post:{controlled:i<green},low:i>=green&&i<green+low}]}]}};
});}
for(const [green,valid,expected]of [[0,0,'INSUFFICIENT'],[4,4,'INSUFFICIENT'],[4,5,'GOOD'],[3,5,'FAIR'],[2,5,'POOR'],
  [4,6,'FAIR'],[5,6,'GOOD'],[4,7,'POOR'],[5,7,'FAIR'],[6,7,'GOOD'],[7,7,'GOOD']])
test(`${green}/${valid}: uses valid days, exact 60%/80% thresholds and the five-day gate`,()=>{
  const input=entries(green,valid),before=JSON.stringify(input),result=api.buildMedicationSevenDayReport(input,'cuff');
  assert.equal(result.conclusion,expected);assert.equal(result.validDays,valid);assert.equal(result.greenDays,green);
  assert.equal(result.rate,valid>=5?green/valid:null);assert.equal(result.ready,valid>=5);assert.equal(JSON.stringify(input),before);
});
test('post-dose low BP overrides 85.7% green; insufficient data retains the risk without generating a rate',()=>{
  const full=api.buildMedicationSevenDayReport(entries(6,7,1),'cuff');
  assert.equal(full.conclusion,'LOW');assert.equal(full.rate,6/7);assert.equal(full.lowDays,1);
  const pending=api.buildMedicationSevenDayReport(entries(3,4,1),'cuff');
  assert.equal(pending.conclusion,'INSUFFICIENT');assert.equal(pending.rate,null);assert.equal(pending.lowDays,1);
});
test('different devices cannot pool effective days',()=>{
  const input=entries(7);input.forEach((entry,i)=>entry.assessment.groups[0].id=i<4?'a':'b');
  assert.equal(api.buildMedicationSevenDayReport(input,'a').validDays,4);
  assert.equal(api.buildMedicationSevenDayReport(input,'b').validDays,3);
  assert.equal(api.buildMedicationSevenDayReport(input,'absent').validDays,0);
});
const dailyComponent=vm.runInNewContext(read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue')
  .split('<script>')[1].split('</script>')[0].replace('export default','(')+')');
const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
const at=(date,time)=>new Date(date+'T'+time).getTime();
function fixture(before=[150,95],after=[125,75]){
  const date=dates[6],item={id:'med',enabled:true,times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
  return {reminderBased:true,days:1,now:at(date,'23:00:00'),displayTimezone:zone,
    plan:{medicationStatus:'taking',reminders:[item],versions:[{id:'v',startedAt:new Date(at('2026-11-01','00:00:00')).toISOString(),
      medicationStatus:'taking',timezone:zone,items:[item]}]},
    rows:[['11:30:00',...before],['14:00:00',...after]].map(([time,sbp,dbp])=>({measuredAt:new Date(at(date,time)).toISOString(),timezone:zone,device_id:'cuff',source:'cuff',sbp,dbp})),
    history:[{kind:'medication',date,time:'12:00',itemIds:['med'],action:'completed',at:at(date,'12:00:00')}]};
}
const assessment=input=>api.buildMedicationReportV5(input).observation_assessment;
test('green days exactly match the existing daily card across 81 BP combinations',()=>{
  const readings=[[85,55],[95,62],[110,70],[120,75],[129,79],[132,82],[140,90],[160,100],[185,125]];
  for(const before of readings)for(const after of readings){
    const a=assessment(fixture(before,after)),g=a.groups[0],page={group:g,assessment:a,pairedConclusion:g.pairedConclusion||g.conclusion};
    for(const [key,fn]of Object.entries(dailyComponent.methods))page[key]=fn.bind(page);
    assert.equal(api.medicationDailyReportGreen(g,g.daily[0]),dailyComponent.computed.tone.call(page)==='good',JSON.stringify({before,after}));
    const result=api.buildMedicationSevenDayReport([{date:dates[6],assessment:a}],g.id);
    assert.equal(result.lowDays,g.daily[0].low?1:0);
  }
});
test('normal pre/post BP is green; a pre-dose low alone is not a post-dose low',()=>{
  const a=assessment(fixture([120,75],[120,75])),g=a.groups[0];assert.ok(api.medicationDailyReportGreen(g,g.daily[0]));
  const b=assessment(fixture([85,55],[120,75]));
  assert.equal(api.buildMedicationSevenDayReport([{date:dates[6],assessment:b}],b.groups[0].id).lowDays,0);
});
for(const cause of ['unconfirmed','missing-before','invalid'])test(cause+' is not an effective day',()=>{
  const input=fixture();
  if(cause==='unconfirmed')input.history=[];
  if(cause==='missing-before')input.rows.shift();
  if(cause==='invalid')input.rows[1].quality_flag='invalid';
  const a=assessment(input);assert.equal(api.buildMedicationSevenDayReport([{date:dates[6],assessment:a}],a.groups[0]?.id).validDays,0);
});

test('missing source metadata does not exclude an otherwise valid reminder day',()=>{
  const input=fixture();input.rows.forEach(row=>{delete row.source;delete row.device_id;});
  const a=assessment(input),result=api.buildMedicationSevenDayReport([{date:dates[6],assessment:a}],a.groups[0].id);
  assert.equal(result.validDays,1);assert.equal(result.greenDays,1);assert.equal(result.ready,false);
});
test('rolling dates include today and cross month/year/DST boundaries using calendar days',()=>{
  for(const [end,start]of [['2026-11-16','2026-11-10'],['2026-12-03','2026-11-27'],['2027-01-01','2026-12-26'],['2026-03-09','2026-03-03'],['2026-11-02','2026-10-27']]){
    const input=fixture();input.now=at(end,'23:00:00');
    const results=api.buildMedicationSevenDayAssessments(input,end);
    assert.equal(results.length,7);assert.equal(results[0].date,start);assert.equal(results[6].date,end);
    for(const entry of results){assert.equal(entry.assessment.days,1);assert.equal(entry.assessment.dates[0],entry.date);}
    const cached=results.slice(3);const again=api.buildMedicationSevenDayAssessments(input,end,cached);
    cached.forEach((entry,i)=>assert.equal(again[i+3],entry));
  }
});
test('all new text and interpolation arguments resolve in four languages',()=>{
  const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
  const keys=Object.keys(messages['zh-CN']).filter(key=>key.startsWith('七天综合'));assert.equal(keys.length,21);
  for(const locale of ['en-US','ar','es'])for(const key of keys){
    assert.ok(messages[locale][key],locale+': '+key);
    assert.deepEqual((messages[locale][key].match(/\{\w+\}/g)||[]).sort(),(messages['zh-CN'][key].match(/\{\w+\}/g)||[]).sort());
  }
});
