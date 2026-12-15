const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const context = vm.createContext({ module: {exports: {}} });
vm.runInContext(read('pages/tabBar/main/Reminders/api/medicationReminder.js').replace(/^import[^\n]+\n/gm, '').replace(/\bexport /g, ''), context);
vm.runInContext(read('pages/tabBar/main/Reminders/api/medicationNotificationsIOS.js').replace(/^import[^\n]+\n/gm, '').replace(/\bexport /g, '') +
  '\nmodule.exports={buildIOSMedicationPlan,createIOSMedicationPlugin};', context);
const {buildIOSMedicationPlan, createIOSMedicationPlugin} = context.module.exports;
const plan = rows => JSON.parse(JSON.stringify(buildIOSMedicationPlan(rows)));
const reminder = extra => ({id:'a',name:'药品',dose:'1片',note:'饭后',enabled:true,sound:'system',times:['08:30'],weekdays:[1,2,3,4,5,6,7],...extra});

test('daily repeat uses one native calendar request per time, without an end date', () => {
  assert.deepEqual(plan([reminder()]), [{id:'daily.08:30.system',hour:8,minute:30,weekday:0,sound:'system',body:'药品 · 1片 · 饭后'}]);
});
test('Monday and Sunday map to Apple Calendar weekdays, with local midnight preserved', () => {
  assert.deepEqual(plan([reminder({weekdays:[1,7],times:['00:00']})]).map(x => [x.weekday,x.hour,x.minute]), [[2,0,0],[1,0,0]]);
});
test('same time and sound group medication text without dropping dosage or notes', () => {
  const rows=[reminder(),reminder({id:'b',name:'第二种',dose:'2片',note:'备注'})];
  const result=plan(rows);
  assert.equal(result.length,1); assert.equal(result[0].body,'药品 · 1片 · 饭后\n第二种 · 2片 · 备注');
  assert.deepEqual(result,plan(rows.reverse()),'server row order does not churn native notifications');
});
test('different sounds at the same time remain independent, including silent notifications', () => {
  const result=plan(['system','alarm','silent'].map(sound=>reminder({id:sound,sound})));
  assert.equal(result.length,3); assert.deepEqual(result.map(x=>x.sound).sort(),['alarm','silent','system']);
});
test('weekday-specific medicines are not incorrectly repeated every day', () => {
  const result=plan([reminder(),reminder({id:'b',name:'仅周一',weekdays:[1]})]);
  assert.equal(result.length,7); assert.ok(result.find(x=>x.weekday===2).body.includes('仅周一'));
  assert.ok(result.filter(x=>x.weekday!==2).every(x=>!x.body.includes('仅周一')));
});
test('disabled or deleted reminders leave no pending request and inputs are immutable', () => {
  const rows=[reminder({enabled:false})], before=JSON.stringify(rows);
  assert.deepEqual(plan(rows),[]); assert.deepEqual(plan([]),[]); assert.equal(JSON.stringify(rows),before);
});
test('capacity is not silently truncated; native code can reject the entire excessive plan', () => {
  const rows=Array.from({length:20},(_,n)=>reminder({id:String(n),times:[String(n).padStart(2,'0')+':00'],weekdays:[1,2,3,4,5]}));
  assert.equal(plan(rows).length,100);
});
test('bridge sends only the iOS plan, scope and title, and parses async native results', () => {
  const calls=[];
  const plugin=createIOSMedicationPlugin((method,payload,callback)=>{
    calls.push({method,payload:JSON.parse(payload)}); callback('{"ok":true,"ios":true}');
  });
  let result;
  plugin.replace({scope:'test:user',title:'吃药提醒',reminders:JSON.stringify([reminder()])},r=>result=r);
  assert.equal(result.ok,true); assert.equal(calls[0].method,'replace');
  assert.deepEqual(calls[0].payload,{scope:'test:user',title:'吃药提醒',plan:JSON.parse(JSON.stringify(buildIOSMedicationPlan([reminder()],true)))});
  for(const method of ['status','preview','openSettings','setSession']) plugin[method]({scope:''},()=>{});
  assert.equal(calls.length,5); assert.ok(plugin.timeoutMs>5000);
});
test('bridge reports quota and malformed native responses as failures instead of success', () => {
  for(const [response,code] of [['{"ok":false,"code":"LIMIT"}','LIMIT'],['broken','INVALID_RESPONSE']]) {
    let result;
    createIOSMedicationPlugin((method,payload,callback)=>callback(response)).status({},r=>result=r);
    assert.equal(result.ok,false); assert.equal(result.code,code);
  }
  assert.equal(createIOSMedicationPlugin(null),null);
});

test('iOS follow-up bridge preserves occurrence, operation and translations, including native status and errors',()=>{
  const occurrence={kind:'medication',date:'2026-11-13',time:'08:00',scheduledAt:1794528000000,itemIds:['a'],followupIndex:1};
  for(const operation of ['start','stop','status']){
    const args={scope:'server:user',event:JSON.stringify(occurrence),operation,title:'用药提醒',body:'请确认刚才是否已服用降压药物',taken:'已用药'};
    let result;
    const bridge=createIOSMedicationPlugin((method,payload,callback)=>{
      assert.equal(method,'medicationFollowup');assert.deepEqual(JSON.parse(payload),args);
      callback(JSON.stringify(operation==='status'?{ok:true,active:false}:{ok:false,code:'SCHEDULE'}));
    });
    bridge.medicationFollowup(args,value=>{result=JSON.parse(JSON.stringify(value));});
    assert.deepEqual(result,operation==='status'?{ok:true,active:false}:{ok:false,code:'SCHEDULE'});
  }
});

test('BP scheduling and check synchronization preserve exact native failure diagnostics',()=>{
  for(const method of ['replaceBP','syncHealthChecks']){
    const failure={ok:false,code:'SCHEDULE',stage:'add',nativeDomain:'UNErrorDomain',nativeCode:1,message:'Notifications are not allowed',plannedCount:20,pendingCount:0};
    const bridge=createIOSMedicationPlugin((name,payload,callback)=>{assert.equal(name,method);callback(JSON.stringify(failure));});
    let result;bridge[method]({scope:'server:user'},value=>{result=value;});
    assert.deepEqual(JSON.parse(JSON.stringify(result)),failure);
  }
});

test('all alarm-duration resources are PCM WAV files shorter than the iOS notification-sound limit',()=>{
  for(const [suffix,seconds] of [['',2.4],['_12',12],['_24',24]]){
    const data=fs.readFileSync(path.join(__dirname,'../uni_modules/jakob-medication-ios/utssdk/app-ios/Resources/jakob_medication_alarm'+suffix+'.wav'));
    assert.equal(data.toString('ascii',0,4),'RIFF');assert.equal(data.toString('ascii',8,12),'WAVE');
    assert.equal(data.readUInt16LE(20),1,'PCM');assert.equal(data.readUInt16LE(22),1,'mono');
    assert.equal(data.readUInt32LE(24),22050);assert.equal(data.readUInt16LE(34),16);
    const duration=data.readUInt32LE(40)/data.readUInt32LE(28);
    assert.equal(duration,seconds);assert.ok(duration<30);assert.equal(data.length,data.readUInt32LE(4)+8);
  }
});

test('iOS sound-preview stop remains available alongside exact reminder dismissal',()=>{
  const calls=[],bridge=createIOSMedicationPlugin((method,payload,callback)=>{calls.push(method);callback('{"ok":true}');});
  bridge.stopPreview({},()=>{});bridge.dismissHealthReminder({scope:'server:user',event:'{}'},()=>{});
  assert.deepEqual(calls,['stopPreview','dismissHealthReminder']);
});

test('BP bridge diagnostics include native errors but never log account, request or history payloads',()=>{
  const logs=[],isolated=vm.createContext({console:{log:line=>logs.push(line)}});
  vm.runInContext(read('pages/tabBar/main/Reminders/api/medicationNotificationsIOS.js').replace(/^import[^\n]+\n/gm,'').replace(/\bexport /g,''),isolated);
  const create=vm.runInContext('createIOSMedicationPlugin',isolated);
  const failure={ok:false,code:'SCHEDULE',stage:'add',nativeDomain:'UNErrorDomain',nativeCode:1,message:'Notifications not allowed',token:'secret-token',events:'private-history'};
  const bridge=create((method,payload,callback)=>callback(JSON.stringify(failure)));
  bridge.replaceBP({scope:'private-account',reminders:'private-schedule'},()=>{});
  assert.equal(logs.length,1);assert.match(logs[0],/\[BP_NATIVE_RESULT\]/);assert.match(logs[0],/UNErrorDomain/);
  assert.doesNotMatch(logs[0],/secret-token|private-/);
});

test('a caller callback error is not misreported as a malformed native response or invoked twice',()=>{
  const bridge=createIOSMedicationPlugin((method,payload,callback)=>callback('{"ok":true}'));
  let calls=0;
  assert.throws(()=>bridge.status({},()=>{calls++;throw new Error('Caller failed');}),/Caller failed/);
  assert.equal(calls,1);
});

test('iOS notification actions retain precise item identities for each weekday/time/sound group',()=>{
  const rows=[reminder(),reminder({id:'b',name:'周一',weekdays:[1]}),reminder({id:'silent',sound:'silent'}),reminder({id:'off',enabled:false})];
  const result=JSON.parse(JSON.stringify(buildIOSMedicationPlan(rows,true)));
  for(const row of result){
    assert.equal(row.items.some(item=>item.id==='off'),false);
    assert.equal(row.items.some(item=>item.id==='b'),row.weekday===2 && row.sound==='system');
    assert.equal(row.items.some(item=>item.id==='silent'),row.sound==='silent');
    assert.ok(row.items.every(item=>item.dose==='1片' && item.note==='饭后'));
  }
});
test('iOS bridge forwards BP, completion, snooze, acknowledgement and checks without overwriting medication',()=>{
  const calls=[],bridge=createIOSMedicationPlugin((method,payload,callback)=>{calls.push({method,payload:JSON.parse(payload)});callback('{"ok":true}');});
  for(const method of ['replaceBP','healthAction','healthEvents','ackHealthEvents','syncHealthChecks'])bridge[method]({scope:'server:user',event:'{"kind":"bp"}'},()=>{});
  assert.deepEqual(calls.map(x=>x.method),['replaceBP','healthAction','healthEvents','ackHealthEvents','syncHealthChecks']);
  assert.ok(calls.every(x=>x.payload.scope==='server:user' && x.payload.event==='{"kind":"bp"}'));
});

test('iOS bridge preserves each BP sound and BP system settings request unchanged',()=>{
  const calls=[],bridge=createIOSMedicationPlugin((method,payload,callback)=>{calls.push({method,payload:JSON.parse(payload)});callback('{"ok":true}');});
  const reminders=JSON.stringify(['system','alarm','silent'].map((sound,i)=>({id:'bp'+i,sound,times:['08:00'],weekdays:[1],enabled:true})));
  bridge.replaceBP({scope:'server:user',reminders,title:'BP'},()=>{});bridge.openSettings({kind:'bpSound',sound:'alarm'},()=>{});
  assert.equal(calls[0].payload.reminders,reminders);assert.deepEqual(calls[1].payload,{kind:'bpSound',sound:'alarm'});
});

test('iOS dismiss bridge preserves the exact delivered token without converting it to a health action',()=>{
  const calls=[],bridge=createIOSMedicationPlugin((method,payload,callback)=>{calls.push({method,payload:JSON.parse(payload)});callback('{"ok":true}');});
  const event=JSON.stringify({notificationToken:'bp.time|delivered-at',kind:'bp',itemIds:['bp1'],action:'reminded'});
  bridge.dismissHealthReminder({scope:'server:user',event},()=>{});
  assert.deepEqual(calls,[{method:'dismissHealthReminder',payload:{scope:'server:user',event}}]);
});
test('identical medication text on different days still carries only the correct scheduled item IDs',()=>{
  const rows=[reminder({id:'weekday',weekdays:[1,2,3,4,5]}),reminder({id:'weekend',weekdays:[6,7]})];
  const result=JSON.parse(JSON.stringify(buildIOSMedicationPlan(rows,true)));
  assert.equal(result.length,7);
  for(const row of result)assert.deepEqual(row.items.map(item=>item.id),[row.weekday===1||row.weekday===7?'weekend':'weekday']);
});
