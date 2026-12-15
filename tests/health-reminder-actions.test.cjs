const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const imports = /^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm;
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
const now = new Date(2026, 10, 11, 8, 30).getTime();
const days = [1,2,3,4,5,6,7];
const bp = {version:1, enabled:true, reminders:[{id:'bp8',enabled:true,times:['08:00'],weekdays:days,sound:'system'},{id:'bp20',enabled:true,times:['20:00'],weekdays:days,sound:'system'}]};
const med = {id:'med9',enabled:true,name:'Medicine',dose:'1 tablet',note:'',sound:'system',times:['09:00'],weekdays:days};
const event = extra => ({id:'event1',kind:'bp',date:'2026-11-11',time:'08:00',at:now,scheduledAt:new Date(2026,10,11,8).getTime(),itemIds:['bp8'],action:'completed',...extra});
function setup() {
  const memory = new Map([['token','token1'],['userid','user1'],['URL_APP_IP','https://test.invalid']]);
  const rows = new Map(), calls = [], queue = [], emitted = [], listeners = new Map(), timers = [];
  let failType = '', todayRows = [], wait = null, clock = now;
  const uni = {getStorageSync:k=>memory.get(k)||'',setStorageSync:(k,v)=>memory.set(k,v),removeStorageSync:k=>memory.delete(k),getLocale:()=> 'zh-CN',showModal:options=>options.success({confirm:true}),
    $emit:(name,data)=>{emitted.push({name,data});(listeners.get(name)||[]).slice().forEach(fn=>fn(data));},$on:(name,fn)=>listeners.set(name,[...(listeners.get(name)||[]),fn]),$off:(name,fn)=>listeners.set(name,(listeners.get(name)||[]).filter(value=>value!==fn))};
  const context = vm.createContext({uni,console,setTimeout,clearTimeout,getDeviceBindingContext:()=>({scope:'scope1',revision:0}),setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval:()=>{},
    Date:class extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}}});
  vm.runInContext(read('pages/api/unitls/timezone.js').replace(/\bexport /g,''),context);
  vm.runInContext(read('pages/api/bpReaderDevice.js').replace(/\bexport /g,''),context);
  for (const file of ['medicationReminder','bloodPressureReminder','medicationBloodPressure','healthReminders','healthReminderText','medicationEffectTrend','reminderKeepAliveState','bpReminderMeasurement','healthReminderPending'])
    vm.runInContext(read('pages/tabBar/main/Reminders/api/'+file+'.js').replace(imports,'').replace(/\bexport /g,''),context);
  const api=vm.runInContext('({createMedicationBPSettings,removeInactiveMedicationBP,createHealthReminderStore,normalizeBloodPressureSettings,activeBloodPressureReminders,flattenReminderChecks,reminderOccurrences,setBloodPressureReminderKeepAlive,setMedicationReminderKeepAlive,hasMedicationReminderKeepAlive})',context);
  const get=async(url,data)=>{calls.push({method:'get',data});if(wait)await wait;return {code:200,rows:rows.has(data.dataType)?[{dataType:data.dataType,data:JSON.stringify(rows.get(data.dataType))}]:[]};};
  const post=async(url,data)=>{calls.push({method:'post',url,data});if(url.endsWith('/devices'))return {code:200,rows:[]};if(url.endsWith('/query'))return {code:200,data:todayRows};if(data.dataType===failType)return {code:500};rows.set(data.dataType,JSON.parse(data.data));return {code:200};};
  const page={$url_APP_IP:'https://test.invalid',$url_query_log_v2:'/query',$url_queryDevices:'/devices',$get:get,$post:post,$i18n:{locale:'zh-CN'}};
  page.$t=key=>messages[page.$i18n.locale][key] || key;
  const store=api.createHealthReminderStore({baseUrl:page.$url_APP_IP,get,post,storage:uni});
  context.medicationNotificationAccount=()=>({token:memory.get('token'),userId:memory.get('userid'),baseUrl:page.$url_APP_IP});
  context.medicationNotificationStatus=async()=>({healthActions:true});
  context.healthNotificationCall=async(vm,method,args)=>{
    calls.push({method,args:plain(args||{})});
    if(method==='healthEvents')return {events:JSON.stringify(queue)};
    if(method==='ackHealthEvents'){for(const id of JSON.parse(args.ids)){const i=queue.findIndex(x=>x.id===id);if(i>=0)queue.splice(i,1);}}
    if(method==='healthAction')queue.push({...JSON.parse(args.event),id:'native-'+calls.length,at:now});
    if(method==='medicationFollowup')return {ok:true,active:true};
    return {ok:true};
  };
  vm.runInContext(read('pages/tabBar/main/Reminders/api/healthReminderRuntime.js').replace(imports,'').replace(/\bexport /g,''),context);
  const runtime=vm.runInContext('createHealthReminderRuntime',context)(page);
  return {...api,api,context,page,runtime,store,rows,calls,queue,memory,uni,emitted,timers,advance:ms=>{clock+=ms;},fail:type=>{failType=type;},today:value=>{todayRows=value;},wait:value=>{wait=value;}};
}
test('timezone changes notify visible reminders once, including immediately on foreground return, without writing plans',async()=>{
  const h=setup();let zone='Asia/Shanghai',offset=480;
  h.context.getDeviceTimeZone=()=>zone;h.context.getDeviceTimezoneOffsetMinutes=()=>offset;
  const notices=()=>h.emitted.filter(e=>e.name==='HEALTH_REMINDER_TIMEZONE_CHANGED').length;
  h.runtime.start();await h.runtime.flush();assert.equal(notices(),0);
  zone='America/Los_Angeles';offset=-480;h.timers[0]();assert.equal(notices(),1);
  h.timers[0]();assert.equal(notices(),1,'unchanged timezone must not repeatedly reload the report');
  h.uni.$emit('APP_SCREEN_AWAKE',false);zone='Asia/Shanghai';offset=480;h.timers[0]();assert.equal(notices(),1);
  h.uni.$emit('APP_SCREEN_AWAKE',true);assert.equal(notices(),2,'foreground detection must not wait for the polling timer or network');
  offset=420;h.timers[0]();assert.equal(notices(),3,'an offset change within one zone must also refresh');
  await h.runtime.flush();assert.equal(h.calls.filter(c=>c.method==='post').length,0);assert.equal(h.rows.size,0);
});

test('queued confirmations keep the tap time and original phone timezone before network waits',async()=>{
  const h=setup();let release;
  h.context.getDeviceTimeZone=()=> 'America/New_York';h.context.getDeviceTimezoneOffsetMinutes=()=>-300;
  const pending=new Promise(resolve=>{release=resolve;});
  h.context.medicationNotificationStatus=async()=>{await pending;return {healthActions:false};};
  const slot={kind:'medication',date:'2026-11-11',time:'09:00',at:now+1800000,items:[med]};
  const first=h.runtime.perform(slot,'completed');
  h.advance(1000);const second=h.runtime.perform(slot,'undone');
  h.advance(120000);h.context.getDeviceTimeZone=()=> 'Asia/Shanghai';h.context.getDeviceTimezoneOffsetMinutes=()=>480;
  release();await first;await second;
  const history=await h.store.loadHistory(),completed=history.find(e=>e.action==='completed'),undone=history.find(e=>e.action==='undone');
  assert.equal(completed.at,now);assert.equal(completed.confirmedAt,now);assert.equal(completed.actualAt,undefined);
  assert.equal(completed.recordedTimeZone,'America/New_York');assert.equal(completed.recordedOffsetMinutes,-300);
  assert.equal(undone.at,now+1000);assert.equal(undone.confirmedAt,undefined);
  assert.equal(h.rows.get('MedicationReminderChecks').records['2026-11-11|09:00|med9'].completed,false);
});
test('checks-only report recovery preserves confirmation time and timezone after history write failure',async()=>{
  const h=setup();h.context.medicationNotificationStatus=async()=>({healthActions:false});
  h.context.getDeviceTimeZone=()=> 'Asia/Kathmandu';h.context.getDeviceTimezoneOffsetMinutes=()=>345;
  h.fail('MedicationReminderHistory');
  await assert.rejects(h.runtime.perform({kind:'medication',date:'2026-11-11',time:'09:00',at:now+1800000,items:[med]},'completed'));
  const recovered=await h.store.loadMedicationReportHistory();assert.equal(recovered.length,1);
  assert.equal(recovered[0].confirmedAt,now);assert.equal(recovered[0].recordedAt,now);
  assert.equal(recovered[0].recordedOffsetMinutes,345);assert.equal(recovered[0].recordedTimeZone,'Asia/Kathmandu');
  assert.equal(recovered[0].actualAt,undefined);assert.equal(recovered[0].action,'completed');
});
test('BP report confirmations load their own history and checks, retaining checks-only undo after sync failure',async()=>{
  const h=setup();await h.store.recordEvent(event());
  h.fail('BloodPressureReminderHistory');await assert.rejects(h.store.recordEvent(event({id:'undo',action:'undone',at:now+1})));
  h.calls.length=0;const recovered=await h.store.loadBloodPressureReportHistory();
  assert.equal(recovered.length,2);assert.ok(recovered.every(row=>row.kind==='bp'));
  assert.equal(recovered.find(row=>row.id.startsWith('check-')).action,'undone');
  assert.deepEqual(h.calls.map(row=>row.data.dataType).sort(),['BloodPressureReminderChecks','BloodPressureReminderHistory']);
  assert.ok(h.calls.every(row=>row.method==='get'));
});
test('BP settings are opt-in, save independently and disabling retains times without touching medication',async()=>{
  const h=setup();h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  assert.deepEqual(plain(await h.store.loadBloodPressure()),{version:1,enabled:false,reminders:[]});
  await h.store.saveBloodPressure(bp);await h.store.saveBloodPressure({...bp,enabled:false});
  assert.deepEqual(plain(await h.store.loadBloodPressure()),{...bp,enabled:false});
  assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[med]});
  assert.ok(h.calls.filter(x=>x.method==='post').every(x=>x.data.dataType==='BloodPressureReminder'));
});
test('BP rejects overlapping active times and invalid dates before writing, but allows disjoint weekdays',async()=>{
  const h=setup();
  for(const value of [{...bp,reminders:[{...bp.reminders[0],times:['24:00']}]},{...bp,reminders:[{...bp.reminders[0],weekdays:[]}]},{...bp,reminders:[]},{...bp,reminders:[bp.reminders[0],{...bp.reminders[0],id:'other'}]}])assert.throws(()=>h.store.saveBloodPressure(value));
  assert.equal(h.calls.length,0);
  const separate={...bp,reminders:[{...bp.reminders[0],weekdays:[1]},{...bp.reminders[0],id:'other',weekdays:[2]}]};
  assert.deepEqual(plain(h.normalizeBloodPressureSettings(separate)),separate);
});
test('notification history, checks and schedules use distinct server records, replay is idempotent',async()=>{
  const h=setup();await h.store.saveBloodPressure(bp);h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  for(const value of [event(),event(),event({id:'med-event',kind:'medication',itemIds:['med9'],time:'09:00'}),event({id:'later',kind:'medication',itemIds:['med9'],time:'09:00',action:'snoozed',snoozeAt:now+600000})])await h.store.recordEvent(value);
  assert.equal((await h.store.loadHistory()).length,3);
  assert.equal(h.rows.get('BloodPressureReminderChecks').records['2026-11-11|08:00|bp8'].completed,true);
  assert.equal(h.rows.get('MedicationReminderChecks').records['day|2026-11-11'],undefined);
  assert.deepEqual(h.rows.get('BloodPressureReminder'),bp);
  assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[med]});
  assert.equal(h.rows.size,6);
});
test('real BP measurements only retain legacy history and never fill manual checkboxes',async()=>{
  const h=setup();await h.store.recordEvent(event({action:'measured',itemIds:[],time:''}));
  await h.store.recordEvent(event({id:'undo',action:'undone',at:now+1}));
  const records=h.rows.get('BloodPressureReminderChecks').records;
  assert.equal(records['2026-11-11|08:00|bp8'].completed,false);assert.equal(records['day|2026-11-11'],undefined);
  assert.equal(records['day|2026-11-12'],undefined);
  assert.equal(h.rows.has('MedicationReminderChecks'),false);
});
test('out-of-order retries cannot restore an older manual completion after undo',async()=>{
  const h=setup();await h.store.recordEvent(event());await h.store.recordEvent(event({id:'undo',action:'undone',at:now+10}));await h.store.recordEvent(event());
  assert.equal(h.rows.get('BloodPressureReminderChecks').records['2026-11-11|08:00|bp8'].completed,false);
  assert.equal(h.rows.get('BloodPressureReminderChecks').records['2026-11-11|08:00|bp8'].completed,false);
});
test('legacy grouped checks flatten using latest per-medicine status',()=>{
  const h=setup(),flatten=h.flattenReminderChecks({medication:{'2026-11-11|09:00|a|b':{completed:true,updatedAt:1},'2026-11-11|09:00|a':{completed:false,updatedAt:2}},bp:{'day|2026-11-11':{completed:true}}});
  assert.equal(flatten.medication['2026-11-11|09:00|a'].completed,false);assert.equal(flatten.medication['2026-11-11|09:00|b'].completed,true);
  assert.equal(flatten.bp['day|2026-11-11'],undefined);
});
test('BP and medication keepalive owners are independent and account-scoped',()=>{
  const h=setup(),owner={token:'token1',userId:'user1',baseUrl:h.page.$url_APP_IP};
  h.setMedicationReminderKeepAlive([med],owner);h.setBloodPressureReminderKeepAlive(bp,owner);
  h.setBloodPressureReminderKeepAlive({...bp,enabled:false},owner);assert.equal(h.hasMedicationReminderKeepAlive(),true);
  h.setBloodPressureReminderKeepAlive(bp,owner);h.setMedicationReminderKeepAlive([],null);assert.equal(h.hasMedicationReminderKeepAlive(),true);
  h.memory.set('userid','user2');assert.equal(h.hasMedicationReminderKeepAlive(),false);
  h.setBloodPressureReminderKeepAlive(null,null);assert.equal(h.memory.has('blood_pressure_reminder_keepalive'),false);
});
test('runtime acknowledges a native action only after both check and history server saves succeed',async()=>{
  const h=setup();await h.runtime.refresh();h.queue.push(event());h.fail('BloodPressureReminderHistory');
  await assert.rejects(h.runtime.flush());assert.equal(h.queue.length,1);assert.equal(h.calls.filter(x=>x.method==='ackHealthEvents').length,0);
  h.fail('');await h.runtime.flush();assert.equal(h.queue.length,0);assert.equal((await h.store.loadHistory()).length,1);
  const lastWrite=h.calls.findLastIndex(x=>x.method==='post'),ack=h.calls.findLastIndex(x=>x.method==='ackHealthEvents');assert.ok(ack>lastWrite);
});
test('manual BP and medication checks persist without the new native module, with independent undo and history',async()=>{
  const h=setup();h.context.medicationNotificationStatus=async()=>({available:true});
  h.rows.set('BloodPressureReminder',bp);h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  const bpSlot=h.reminderOccurrences(h.activeBloodPressureReminders(bp),'bp',now)[0],medSlot=h.reminderOccurrences([med],'medication',now)[0];
  await h.runtime.perform(bpSlot,'completed');await h.runtime.perform(medSlot,'completed');
  let dashboard=await h.store.dashboard();
  assert.equal(dashboard.checks.bp[bpSlot.id].completed,true);assert.equal(dashboard.checks.medication[medSlot.id].completed,true);
  await h.runtime.perform(bpSlot,'undone');dashboard=await h.store.dashboard();
  assert.equal(dashboard.checks.bp[bpSlot.id].completed,false);assert.equal(dashboard.checks.medication[medSlot.id].completed,true);
  assert.equal((await h.store.loadHistory()).length,3);
  assert.deepEqual(h.rows.get('BloodPressureReminder'),bp);assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[med]});
  assert.equal(h.calls.filter(x=>x.method==='healthAction').length,0);
});
test('a missing native plugin or a rejected native plan cannot block manual server records',async()=>{
  for(const failure of ['status','action']){
    const h=setup(),slot=h.reminderOccurrences([med],'medication',now)[0];
    if(failure==='status')h.context.medicationNotificationStatus=async()=>{throw new Error('Plugin unavailable');};
    else h.context.healthNotificationCall=async()=>{throw new Error('Reminder changed');};
    await h.runtime.perform(slot,'completed');
    assert.equal((await h.store.dashboard()).checks.medication[slot.id].completed,true);
    assert.equal((await h.store.loadHistory()).length,1);
  }
});
test('manual cloud fallback still reports server failure and does not fabricate a successful check',async()=>{
  const h=setup();h.context.medicationNotificationStatus=async()=>({});h.fail('BloodPressureReminderChecks');
  const slot=h.reminderOccurrences(h.activeBloodPressureReminders(bp),'bp',now)[0];
  await assert.rejects(h.runtime.perform(slot,'completed'));
  assert.equal(h.rows.has('BloodPressureReminderChecks'),false);assert.equal(h.rows.has('BloodPressureReminderHistory'),false);
  assert.equal(h.emitted.some(x=>x.name==='HEALTH_REMINDERS_CHANGED'),false);
});
test('account changes during a check cannot write the previous tap to the next account',async()=>{
  const h=setup(),slot=h.reminderOccurrences([med],'medication',now)[0];let release;
  h.context.medicationNotificationStatus=()=>new Promise(r=>{release=r;});
  const pending=h.runtime.perform(slot,'completed');await new Promise(r=>setImmediate(r));
  h.memory.set('userid','user2');release({});await assert.rejects(pending);
  assert.equal(h.calls.filter(x=>x.method==='post').length,0);
});
test('native success followed by cloud failure retains its event without writing a second manual history',async()=>{
  const h=setup(),slot=h.reminderOccurrences([med],'medication',now)[0];h.fail('MedicationReminderHistory');
  await assert.rejects(h.runtime.perform(slot,'completed'));
  assert.equal(h.queue.length,1);
  assert.equal(h.calls.filter(x=>x.method==='post' && x.data.dataType==='MedicationReminderChecks').length,1);
  assert.equal(h.calls.filter(x=>x.method==='ackHealthEvents').length,0);
  const history=await h.store.loadMedicationReportHistory();
  assert.equal(history.length,1);assert.equal(history[0].kind,'medication');assert.equal(history[0].action,'completed');
  assert.equal(history[0].actualAt,undefined,'a check timestamp is not an actual intake time');
});
test('snoozing still requires native notification support and cannot create a fake server-only reminder',async()=>{
  const h=setup(),slot=h.reminderOccurrences([med],'medication',now)[0];h.context.medicationNotificationStatus=async()=>({});
  await assert.rejects(h.runtime.perform(slot,'snoozed'));
  assert.equal(h.calls.filter(x=>x.method==='post').length,0);
});

test('native BP notification taps are acknowledged without fabricating a completion or history entry',async()=>{
  const h=setup();await h.runtime.refresh();h.queue.push(event({action:'openBP'}));
  await h.runtime.flush();assert.equal(h.queue.length,0);
  assert.equal(h.rows.has('BloodPressureReminderHistory'),false);assert.equal(h.rows.has('BloodPressureReminderChecks'),false);
  assert.equal(h.calls.filter(x=>x.method==='healthAction').length,0);
});

test('ignoring a medication popup schedules native follow-ups with current translations without checking it',async()=>{
  for(const locale of ['zh-CN','en-US']){
    const h=setup();h.page.$i18n.locale=locale;
    h.rows.set('MedicationReminder',{version:1,reminders:[med]});
    h.uni.showModal=args=>args.success(args.content===messages[locale].健康提醒未确认用药不评估?{confirm:true}:{cancel:true});
    await h.runtime.refresh();
    const input=event({kind:'medication',time:'09:00',itemIds:['med9'],action:'reminded',notificationToken:'original'});
    h.queue.push(input);await h.runtime.flush();await new Promise(resolve=>setImmediate(resolve));
    const followups=h.calls.filter(call=>call.method==='medicationFollowup');
    assert.equal(followups.length,1);assert.equal(followups[0].args.operation,'start');
    assert.deepEqual(JSON.parse(followups[0].args.event),input);
    assert.equal(followups[0].args.body,messages[locale].健康提醒用药再次确认);
    assert.equal(followups[0].args.taken,messages[locale].健康提醒已用药);
    assert.equal(h.rows.has('MedicationReminderChecks'),false);
    assert.equal(h.calls.some(call=>call.method==='healthAction'),false);
    assert.equal((await h.store.loadHistory()).length,1);
  }
});

for(const choice of ['taken','once','stop'])test('medication notification tap '+choice+' preserves the original occurrence through the runtime',async()=>{
  const h=setup(),modals=[];h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  h.uni.showModal=args=>{
    modals.push(args);
    args.success(modals.length===1 ? {confirm:choice==='taken',cancel:choice!=='taken'} : {confirm:choice==='once',cancel:choice==='stop'});
  };
  await h.runtime.refresh();
  const input=event({kind:'medication',time:'09:00',itemIds:['med9'],action:'openMedication',followupIndex:2,notificationToken:'followup-2'});
  h.queue.push(input);await h.runtime.flush();await new Promise(resolve=>setImmediate(resolve));await h.runtime.flush();
  assert.equal(h.queue.length,0);assert.equal(modals.length,choice==='taken'?1:2);
  assert.equal(modals[0].content,messages['zh-CN'].健康提醒用药再次确认);
  const operations=h.calls.filter(call=>call.method==='medicationFollowup').map(call=>call.args.operation);
  assert.equal(operations.includes('stop'),choice==='stop');assert.equal(operations.includes('start'),false);
  const completions=h.calls.filter(call=>call.method==='healthAction');
  assert.equal(completions.length,choice==='taken'?1:0);
  const history=await h.store.loadHistory();assert.equal(history.length,choice==='taken'?1:0);
  if(choice==='taken'){
    const completed=JSON.parse(completions[0].args.event);
    for(const key of ['date','time','scheduledAt','itemIds'])assert.deepEqual(completed[key],input[key]);
    assert.equal(h.rows.get('MedicationReminderChecks').records[input.date+'|'+input.time+'|med9'].completed,true);
    assert.equal(history[0].action,'completed');
  } else assert.equal(h.rows.has('MedicationReminderChecks'),false);
  assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[med]});
});

test('native due events reach the foreground prompt once even when reminder history cannot sync',async()=>{
  const h=setup(),modals=[];h.rows.set('BloodPressureReminder',bp);h.uni.showModal=args=>{modals.push(args);args.success({cancel:true});};
  await h.runtime.refresh();h.fail('BloodPressureReminderHistory');h.queue.push(event({action:'reminded',scheduledAt:now,notificationToken:'delivery-1'}));
  await assert.rejects(h.runtime.flush());await new Promise(r=>setImmediate(r));assert.equal(modals.length,1);assert.equal(h.queue.length,1);
  const dismiss=h.calls.filter(call=>call.method==='dismissHealthReminder');
  assert.equal(dismiss.length,1,'stopping the current alert cannot wait for successful cloud history sync');
  assert.equal(JSON.parse(dismiss[0].args.event).notificationToken,'delivery-1');
  assert.equal(h.calls.some(call=>call.method==='healthAction'),false);
  assert.deepEqual(h.rows.get('BloodPressureReminder'),bp);
  assert.equal(h.rows.has('BloodPressureReminderChecks'),false);
  await assert.rejects(h.runtime.flush());await new Promise(r=>setImmediate(r));assert.equal(modals.length,1);
  assert.equal(h.calls.filter(call=>call.method==='dismissHealthReminder').length,1);
});

for(const kind of ['bp','medication'])test(kind+' popup confirmation persists the occurrence and refreshes reminder checkboxes',async()=>{
  const h=setup(),modals=[];h.rows.set('BloodPressureReminder',bp);h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  h.uni.showModal=args=>{modals.push(args);args.success({confirm:true});};
  await h.runtime.refresh();
  const input=event({action:'reminded',kind,time:kind==='bp'?'08:00':'09:00',itemIds:[kind==='bp'?'bp8':'med9'],notificationToken:'delivery-1'});
  h.queue.push(input);await h.runtime.flush();await new Promise(resolve=>setImmediate(resolve));await h.runtime.flush();
  const key=input.date+'|'+input.time+'|'+input.itemIds[0],dashboard=await h.store.dashboard();
  assert.equal(modals.length,1);assert.equal(dashboard.checks[kind][key].completed,true);
  assert.deepEqual(plain(dashboard.checks[kind==='bp'?'medication':'bp']),{});
  assert.ok(h.emitted.some(value=>value.name==='HEALTH_REMINDERS_CHANGED'));
  assert.equal(h.calls.filter(value=>value.method==='healthAction').length,1);assert.equal(h.queue.length,0);
  assert.deepEqual(h.rows.get('BloodPressureReminder'),bp);assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[med]});
});
test('home checkbox uses the real runtime fallback and reloads checked/unchecked state without failure toast',async()=>{
  const h=setup(),toasts=[];h.context.medicationNotificationStatus=async()=>({});
  h.rows.set('BloodPressureReminder',bp);h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  h.uni.showToast=value=>toasts.push(value);
  h.context.setTimeout=()=>1;h.context.clearTimeout=()=>{};
  h.context.performHealthReminderAction=(_,slot,action)=>h.runtime.perform(slot,action);
  vm.runInContext(read('pages/tabBar/main/Reminders/api/healthReminderDashboard.js').replace(imports,'').replace('export default','globalThis.dashboardComponent ='),h.context);
  const mixin=h.context.dashboardComponent,page={...h.page,...mixin.data(),$set:(o,k,v)=>{o[k]=v;}};
  for(const [key,fn] of Object.entries(mixin.methods))page[key]=fn.bind(page);
  for(const [key,fn] of Object.entries(mixin.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
  page.healthDashboard=await h.store.dashboard();
  const slots=page.healthHomeSlots;
  for(const slot of slots){await page.toggleHealthCheck(slot);assert.equal(page.healthIsChecked(slot),true);assert.equal(page.healthChecking,'');}
  const bpSlot=slots.find(slot=>slot.kind==='bp');await page.toggleHealthCheck(bpSlot);assert.equal(page.healthIsChecked(bpSlot),false);
  assert.equal(page.healthIsChecked(slots.find(slot=>slot.kind==='medication')),true);
  assert.equal(toasts.length,0);assert.equal((await h.store.loadHistory()).length,3);
});

for(const extra of [false,true])for(const succeeds of [false,true])test((extra?'follow-up':'normal')+' arriving during a checkbox save '+(succeeds?'stays suppressed after success':'replays once after rollback'),async()=>{
  const h=setup(),modals=[],toasts=[];
  h.rows.set('MedicationReminder',{version:1,reminders:[{...med,times:['08:00']}]});
  h.uni.showModal=args=>{modals.push(args);args.success({});};h.uni.showToast=args=>toasts.push(args);
  await h.runtime.refresh();
  h.context.performHealthReminderAction=(_,slot,action)=>h.runtime.perform(slot,action);
  vm.runInContext(read('pages/tabBar/main/Reminders/api/healthReminderDashboard.js').replace(imports,'').replace('export default','globalThis.dashboardComponent ='),h.context);
  const mixin=h.context.dashboardComponent,page={...h.page,...mixin.data()};
  for(const [key,fn] of Object.entries(mixin.methods))page[key]=fn.bind(page);
  for(const [key,fn] of Object.entries(mixin.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
  page.healthDashboard=await h.store.dashboard();
  const slot=page.healthHomeSlots.find(row=>row.kind==='medication');
  const input=event({kind:'medication',time:'08:00',itemIds:['med9'],action:'reminded',...(extra?{followupIndex:1}:{})});
  h.queue.push(input);
  const native=h.context.healthNotificationCall;
  let release,entered,block=true;
  const ready=new Promise(resolve=>{entered=resolve;}),gate=new Promise(resolve=>{release=resolve;});
  h.context.healthNotificationCall=async(...args)=>{
    if(args[1]==='healthEvents'&&block){block=false;entered();await gate;}
    if(args[1]==='healthAction'&&!succeeds)throw new Error('Native temporarily unavailable');
    return native(...args);
  };
  const flushing=h.runtime.flush();await ready;
  if(!succeeds)h.fail('MedicationReminderChecks');
  const saving=page.toggleHealthCheck(slot);assert.equal(page.healthIsChecked(slot),true);
  release();await flushing;await saving;await new Promise(resolve=>setImmediate(resolve));
  await h.runtime.flush();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(page.healthIsChecked(slot),succeeds);assert.equal(toasts.length,succeeds?0:1);
  assert.equal(h.queue.length,0,'history acknowledgement still drains the native queue');
  assert.equal(modals.length,succeeds?0:1,'only a failed save should replay the deferred popup');
  if(!succeeds)assert.equal(modals[0].content,extra?messages['zh-CN'].健康提醒用药再次确认:messages['zh-CN'].健康提醒服用药物+'\n'+messages['zh-CN'].健康提醒用药确认);
  await h.runtime.flush();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(modals.length,succeeds?0:1,'polling must not duplicate the replay');
  assert.equal(h.calls.some(call=>call.method==='medicationFollowup'&&call.args.operation==='start'),false);
});

for(const entry of ['normal-popup','cancel-ignore','home','plan','home-after-ignore','plan-after-ignore'])test(entry+' completion suppresses follow-ups and restores report pairing for that occurrence',async()=>{
  const h=setup(),modals=[],medication={...med,times:['08:00','20:00']};
  h.rows.set('MedicationReminder',{version:1,reminders:[medication]});
  let answer=entry.endsWith('after-ignore')||entry==='cancel-ignore'?{cancel:true}:{confirm:true};
  h.uni.showModal=args=>{modals.push(args);args.success(args.content===messages['zh-CN'].健康提醒未确认用药不评估?
    entry==='cancel-ignore'?{cancel:true}:{confirm:true}:answer);};
  await h.runtime.refresh();
  const input=event({kind:'medication',time:'08:00',itemIds:['med9'],action:'reminded',notificationToken:'original'});
  const drain=async()=>{await h.runtime.flush();await new Promise(resolve=>setImmediate(resolve));await h.runtime.flush();};
  for(const file of ['medicationAnalysisV3','medicationObservationAssessment','medicationReportV5'])
    vm.runInContext(read('pages/tabBar/main/Reminders/api/'+file+'.js').replace(imports,'').replace(/\bexport /g,''),h.context);
  const build=vm.runInContext('buildMedicationReportV5',h.context);
  const pairCount=async()=>{
    const result=build({reminderBased:true,plan:h.rows.get('MedicationReminder'),days:1,
      now:now+2*3600000,displayTimezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
      history:await h.store.loadMedicationReportHistory(),rows:[
        {measuredAt:new Date(2026,10,11,7,30).toISOString(),sbp:140,dbp:85},
        {measuredAt:new Date(2026,10,11,10).toISOString(),sbp:120,dbp:75}
      ].map(row=>({...row,device_id:'test-cuff',source:'cuff',timezone:Intl.DateTimeFormat().resolvedOptions().timeZone}))});
    return result.observation_assessment.groups.reduce((sum,group)=>sum+group.pairs.length,0);
  };
  if(entry==='normal-popup'||entry==='cancel-ignore'||entry.endsWith('after-ignore')){h.queue.push(input);await drain();}
  if(entry.endsWith('after-ignore'))assert.equal(await pairCount(),0,'confirmed ignore must leave this occurrence out of the report');
  if(!['normal-popup','cancel-ignore'].includes(entry)){
    h.context.performHealthReminderAction=(_,slot,action)=>h.runtime.perform(slot,action);
    vm.runInContext(read('pages/tabBar/main/Reminders/api/healthReminderDashboard.js').replace(imports,'').replace('export default','globalThis.dashboardComponent ='),h.context);
    const mixin=h.context.dashboardComponent,page={...h.page,...mixin.data(),$set:(o,k,v)=>{o[k]=v;}};
    for(const [key,fn] of Object.entries(mixin.methods))page[key]=fn.bind(page);
    for(const [key,fn] of Object.entries(mixin.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
    page.healthDashboard=await h.store.dashboard();
    const slots=entry.startsWith('home')?page.healthHomeSlots:page.healthUpcoming;
    const slot=slots.find(slot=>slot.kind==='medication'&&slot.time==='08:00');
    assert.ok(slot);await page.toggleHealthCheck(slot);assert.equal(page.healthIsChecked(slot),true);
  }
  const checks=h.rows.get('MedicationReminderChecks').records;
  assert.equal(checks['2026-11-11|08:00|med9'].completed,true);
  assert.equal(checks['2026-11-11|20:00|med9'],undefined);
  assert.equal(checks['2026-11-12|08:00|med9'],undefined);
  assert.equal(await pairCount(),1,'the persisted confirmation must restore its original scheduled BP pair');
  const actions=h.calls.filter(call=>call.method==='healthAction').map(call=>JSON.parse(call.args.event));
  assert.equal(actions.length,1);assert.equal(actions[0].action,'completed');assert.equal(actions[0].time,'08:00');
  assert.equal(h.calls.filter(call=>call.method==='medicationFollowup'&&call.args.operation==='start').length,entry.endsWith('after-ignore')?1:0);
  const count=modals.length;
  // Even an already queued notification tap cannot bypass the completed occurrence check.
  for(let index=1;index<=3;index++){
    h.queue.push({...input,id:'stale-followup-'+index,action:'openMedication',followupIndex:index});await drain();
  }
  assert.equal(modals.length,count);
  assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[medication]});
  answer={confirm:true};
  h.queue.push({...input,id:'next-normal',time:'20:00',scheduledAt:new Date(2026,10,11,20).getTime()});await drain();
  assert.equal(modals.length,count+1,'next medication time still has its own confirmation');
});
test('account switch during a pending event sync never acknowledges or saves for the new account',async()=>{
  const h=setup();await h.runtime.refresh();h.queue.push(event());let release;h.wait(new Promise(r=>release=r));
  const pending=h.runtime.flush();await new Promise(r=>setImmediate(r));h.memory.set('userid','user2');release();await assert.rejects(pending);
  assert.equal(h.queue.length,1);assert.equal(h.calls.filter(x=>x.method==='post').length,0);
});
test('runtime retains every configured BP time despite a real same-day measurement',async()=>{
  const h=setup();h.rows.set('BloodPressureReminder',bp);h.today([{dateTime:'2026-11-11',object:{details:[{highPressure:132,lowPressure:81}]}}]);
  await h.runtime.refresh();
  const actions=h.calls.filter(x=>x.method==='healthAction').map(x=>JSON.parse(x.args.event));
  assert.deepEqual(actions,[]);assert.equal(h.calls.some(x=>x.url?.endsWith('/query')),false);assert.equal(JSON.parse(h.calls.find(x=>x.method==='replaceBP').args.reminders).filter(x=>x.enabled).length,2);
  assert.equal(h.calls.filter(x=>x.method==='replace').length,0,'BP runtime never replaces medication plans');
  assert.ok(h.calls.some(x=>x.method==='syncHealthChecks'));
});
test('historical, incomplete and absent BP data do not cancel today',async()=>{
  for(const data of [[],[{dateTime:'2026-11-10',object:{details:[{highPressure:132,lowPressure:81}]}}],[{dateTime:'2026-11-11',object:{details:[{highPressure:132,lowPressure:0}]}}]]){
    const h=setup();h.rows.set('BloodPressureReminder',bp);h.today(data);await h.runtime.refresh();assert.equal(h.calls.filter(x=>x.method==='healthAction').length,0);
  }
});
test('logout removes only BP keepalive ownership and suppresses late measurement callbacks',async()=>{
  const h=setup();h.rows.set('BloodPressureReminder',bp);h.runtime.start();await h.runtime.refresh();
  assert.equal(h.hasMedicationReminderKeepAlive(),true);h.uni.$emit('APP_LOGOUT');h.uni.$emit('HEALTH_BP_REPORTED',{token:'token1',userId:'user1',baseUrl:h.page.$url_APP_IP,at:now});await h.runtime.flush();
  assert.equal(h.memory.has('blood_pressure_reminder_keepalive'),false);assert.equal(h.calls.filter(x=>x.method==='healthAction').length,0);
});
test('successful BP upload observation preserves request semantics and excludes unrelated/failed/old readings',async()=>{
  const h=setup();let request;
  h.uni.request=args=>{request=args;};
  vm.runInContext(read('pages/tabBar/main/Reminders/api/healthMeasurement.js').replace(/\bexport /g,''),h.context);
  for (const file of ['pages/api/unitls/measurementTime.js'])
    vm.runInContext(read(file).replace(imports,'').replace(/\bexport /g,''),h.context);
  vm.runInContext(read('pages/api/request.js').replace(imports,'').replace(/\bexport /g,''),h.context);
  const post=vm.runInContext('postRequest',h.context),payload={time:now/1000,slaveData:{highPressure:130,lowPressure:80}},response={code:200,data:'unchanged'};
  const run=async(url,data,result=response)=>{const promise=post(url,data,{test:'header'});assert.equal(request.data,data);request.success({statusCode:200,data:result});assert.equal(await promise,result);};
  await run(h.page.$url_APP_IP+'/prod-api/device_app/pressure_data',payload);
  await run(h.page.$url_APP_IP+'/prod-api/jakoblife/fat_scale',payload);
  assert.equal(h.emitted.filter(x=>x.name==='HEALTH_BP_REPORTED').length,2);
  for(const [url,data,result] of [['/other',payload,response],['/prod-api/jakoblife/fat_scale',{...payload,slaveData:{heartrate:70}},response],['/prod-api/device_app/pressure_data',{...payload,time:(now-86400000)/1000},response],['/prod-api/device_app/pressure_data',payload,{code:500}]])await run(h.page.$url_APP_IP+url,data,result);
  const pending=post(h.page.$url_APP_IP+'/prod-api/device_app/pressure_data',payload);h.memory.set('userid','user2');request.success({statusCode:200,data:response});await pending;
  assert.equal(h.emitted.filter(x=>x.name==='HEALTH_BP_REPORTED').length,2);
  const failed=post('/other',payload);const error={message:'network'};request.fail(error);await assert.rejects(failed,e=>e===error);
});

function bpPage(h) {
  h.context.ReminderIcon={};h.context.openMedicationNotificationSettings=async()=>{};
  h.context.refreshHealthReminderRuntime=async()=>{};
  const toasts=[];h.uni.showToast=value=>toasts.push(value);
  const script=read('pages/tabBar/main/Reminders/components/BloodPressureReminderSettings.vue').split('<script>')[1].split('</script>')[0];
  vm.runInContext(script.replace(imports,'').replace('export default','globalThis.bpComponent ='),h.context);
  const component=h.context.bpComponent,page={...h.page,...component.data(),$set:(o,k,v)=>{o[k]=v;}};
  for(const [key,fn] of Object.entries(component.methods))page[key]=fn.bind(page);
  for(const [key,fn] of Object.entries(component.computed))Object.defineProperty(page,key,{get:()=>fn.call(page)});
  page.notification={healthActions:true,bpSounds:true,notifications:true,exact:true};
  return {page,toasts};
}
test('BP page starts disabled without writing defaults and adds a non-overlapping time',async()=>{
  const h=setup(),{page}=bpPage(h);await page.load();assert.equal(page.settings.enabled,false);
  assert.deepEqual(plain(page.settings.reminders.map(x=>x.times[0])),['08:00','20:00']);
  page.add();assert.equal(page.settings.reminders[2].times[0],'09:00');
  assert.equal(h.calls.filter(x=>x.method==='post').length,0);
});

test('automatic ownership survives real server save/load and simply opening or saving BP settings',async()=>{
  const h=setup(),automatic=h.api.createMedicationBPSettings([med],{enabled:false,reminders:[]});
  await h.store.saveBloodPressure(automatic);const {page}=bpPage(h);await page.load();await page.save();
  const saved=await h.store.loadBloodPressure();assert.deepEqual(plain(saved),plain(automatic));
  const disabled=h.api.removeInactiveMedicationBP([{...med,enabled:false}],saved);
  await h.store.saveBloodPressure(disabled);assert.equal((await h.store.loadBloodPressure()).enabled,false);
});

for(const master of [true,false]) test('reused unchecked BP rows restore after server persistence and reopening, master='+master,async()=>{
  const h=setup(),original={...bp,enabled:master,reminders:[{...bp.reminders[0],times:['08:30'],enabled:false},bp.reminders[1]]};
  await h.store.saveBloodPressure(original);
  const linked=h.api.createMedicationBPSettings([med],await h.store.loadBloodPressure());
  await h.store.saveBloodPressure(linked);const {page}=bpPage(h);await page.load();await page.save();
  assert.deepEqual(plain(await h.store.loadBloodPressure()),plain(linked));
  const restored=h.api.removeInactiveMedicationBP([],await h.store.loadBloodPressure());
  await h.store.saveBloodPressure(restored);await page.load();
  assert.deepEqual(plain(page.settings.reminders),original.reminders);assert.equal(page.settings.enabled,master);
  assert.equal(page.settings.medicationRestore,undefined);
  await h.runtime.refresh();
  const scheduled=JSON.parse(h.calls.filter(call=>call.method==='replaceBP').at(-1).args.reminders);
  assert.deepEqual(scheduled.filter(row=>row.enabled).map(row=>row.id),master?['bp20']:[]);
});

for(const action of ['master','row','off','time','weekday','everyday','sound','remove']) test('manual '+action+' of a reused row is preserved when medication is removed',async()=>{
  const h=setup(),original={...bp,enabled:false,reminders:[{...bp.reminders[0],times:['08:30'],enabled:false},bp.reminders[1]]};
  await h.store.saveBloodPressure(h.api.createMedicationBPSettings([med],original));
  const {page}=bpPage(h);await page.load();const first=page.settings.reminders[0];
  if(action==='master')page.setEnabled(true);
  if(action==='row'){page.toggleReminder(first);page.toggleReminder(first);}
  if(action==='off')page.toggleReminder(first);
  if(action==='time')page.setTime(0,{detail:{value:[8,40]}});
  if(action==='weekday')page.toggleDay(first,7);
  if(action==='everyday')page.setEveryday(first);
  if(action==='sound')page.setSound(0,{detail:{value:1}});
  if(action==='remove')page.remove(0);
  await page.save();const saved=await h.store.loadBloodPressure();
  assert.equal(saved.reminders.some(row=>row.id==='bp8'),action!=='remove');
  const restored=h.api.removeInactiveMedicationBP([],saved)||saved;
  if(action!=='remove') assert.deepEqual(plain(restored.reminders.find(row=>row.id==='bp8')),plain(saved.reminders.find(row=>row.id==='bp8')));
  else assert.equal(restored.reminders.some(row=>row.id==='bp8'),false);
  assert.equal(restored.enabled,!['off','remove'].includes(action));
});

test('malformed restoration metadata is rejected before BP storage writes',()=>{
  const h=setup();
  for(const restore of [null,{enabled:'false',reminders:[]},{enabled:false,reminders:[{id:'missing',enabled:false}]},{enabled:false,reminders:[{id:'bp8',enabled:0}]},{enabled:false,reminders:[{id:'bp8',enabled:false},{id:'bp8',enabled:true}]}]){
    assert.throws(()=>h.store.saveBloodPressure({...bp,medicationRestore:restore}),/Invalid BP medication restore/);
  }
  assert.equal(h.calls.length,0);
});

test('new manually added BP times keep the master enabled after borrowed rows are restored',async()=>{
  const h=setup(),original={...bp,enabled:false,reminders:[{...bp.reminders[0],times:['08:30'],enabled:false},bp.reminders[1]]};
  await h.store.saveBloodPressure(h.api.createMedicationBPSettings([med],original));
  const {page}=bpPage(h);await page.load();page.add('16:00');await page.save();
  const restored=h.api.removeInactiveMedicationBP([],await h.store.loadBloodPressure());
  assert.equal(restored.enabled,true);
  assert.deepEqual(plain(restored.reminders.filter(row=>row.enabled).map(row=>row.times[0])),['16:00']);
});

test('manually switching off BP master still allows medication shutdown to restore borrowed checkboxes',async()=>{
  const h=setup(),original={...bp,reminders:[{...bp.reminders[0],times:['08:30'],enabled:false},bp.reminders[1]]};
  await h.store.saveBloodPressure(h.api.createMedicationBPSettings([med],original));
  const {page}=bpPage(h);await page.load();page.setEnabled(false);await page.save();
  const restored=h.api.removeInactiveMedicationBP([],await h.store.loadBloodPressure());
  assert.equal(restored.enabled,false);assert.deepEqual(plain(restored.reminders),original.reminders);
});

test('deleted automatic BP rows stay absent after reopening and native refresh cancels the empty plan',async()=>{
  const h=setup();await h.store.saveBloodPressure(h.api.createMedicationBPSettings([med],{enabled:false,reminders:[]}));
  const reduced=h.api.removeInactiveMedicationBP([] ,await h.store.loadBloodPressure());
  await h.store.saveBloodPressure(reduced);const {page}=bpPage(h);await page.load();
  assert.equal(page.settings.enabled,false);assert.deepEqual(plain(page.settings.reminders),[]);
  await page.save();assert.deepEqual(plain((await h.store.loadBloodPressure()).reminders),[]);
  await h.runtime.refresh();
  assert.deepEqual(JSON.parse(h.calls.filter(call=>call.method==='replaceBP').at(-1).args.reminders),[]);
});

test('updating automatic times preserves manual rows through server persistence and later automatic deletion',async()=>{
  const h=setup(),manual={...bp,reminders:[{...bp.reminders[0],times:['08:20']}]} ;
  await h.store.saveBloodPressure(manual);
  const automatic=h.api.createMedicationBPSettings([{...med,times:['08:30']}],await h.store.loadBloodPressure());
  await h.store.saveBloodPressure(automatic);const {page}=bpPage(h);await page.load();
  assert.deepEqual(plain(page.settings.reminders.map(row=>row.times[0])),['08:20','10:30']);
  await page.save();await h.store.saveBloodPressure(h.api.removeInactiveMedicationBP([],await h.store.loadBloodPressure()));
  await page.load();assert.equal(page.settings.enabled,true);
  assert.deepEqual(plain(page.settings.reminders),manual.reminders);
});

for(const action of ['master','row','time','weekday','everyday','sound'])test('manual '+action+' action releases auto ownership only for the affected BP reminders after saving',async()=>{
  const h=setup(),automatic=h.api.createMedicationBPSettings([med],{enabled:false,reminders:[]});
  await h.store.saveBloodPressure(automatic);const {page}=bpPage(h);await page.load();
  const first=page.settings.reminders[0];
  if(action==='master'){page.setEnabled(false);page.setEnabled(true);}
  if(action==='row'){page.toggleReminder(first);page.toggleReminder(first);}
  if(action==='time')page.setTime(0,{detail:{value:[7,45]}});
  if(action==='weekday')page.toggleDay(first,7);
  if(action==='everyday')page.setEveryday(first);
  if(action==='sound')page.setSound(0,{detail:{value:1}});
  // Editing a draft never changes the saved ownership before Save succeeds.
  assert.equal((await h.store.loadBloodPressure()).reminders[0].source,'medication');
  await page.save();const saved=await h.store.loadBloodPressure();
  assert.equal(saved.reminders[0].source,'manual');assert.equal(saved.reminders[0].medicationLinks,undefined);
  const reduced=h.api.removeInactiveMedicationBP([],saved);
  if(action==='master')assert.equal(reduced,null);
  else {assert.equal(reduced.enabled,true);assert.deepEqual(plain(reduced.reminders),[plain(saved.reminders[0])]);}
});

test('failed or locked BP edits do not release persisted auto ownership',async()=>{
  const h=setup();await h.store.saveBloodPressure(h.api.createMedicationBPSettings([med],{enabled:false,reminders:[]}));
  const {page}=bpPage(h);await page.load();page.saving=true;
  page.setEnabled(true);page.toggleReminder(page.settings.reminders[0]);page.setTime(0,{detail:{value:[7,0]}});page.setEveryday(page.settings.reminders[0]);
  assert.equal(page.settings.reminders[0].source,'medication');
  page.saving=false;page.toggleReminder(page.settings.reminders[0]);page.toggleReminder(page.settings.reminders[0]);
  h.fail('BloodPressureReminder');await page.save();
  const saved=await h.store.loadBloodPressure();assert.equal(saved.reminders[0].source,'medication');
  assert.equal(h.api.removeInactiveMedicationBP([],saved).enabled,false);
});

test('server normalizer retains manual ownership for legacy generated IDs and rejects malformed auto links',async()=>{
  const h=setup(),manual={...bp,reminders:[{...bp.reminders[0],id:'bp-med-0800',source:'manual'}]};
  await h.store.saveBloodPressure(manual);assert.deepEqual(plain(await h.store.loadBloodPressure()),manual);
  for(const links of [[],[{}],[{id:'med',weekdays:[]}],[{id:'med',weekdays:[0]}]]){
    assert.throws(()=>h.store.saveBloodPressure({...bp,reminders:[{...bp.reminders[0],source:'medication',medicationLinks:links}]}),/Invalid BP medication source/);
  }
});
test('BP page saves edited time/repeat settings separately; failed save keeps edits available',async()=>{
  const h=setup(),{page,toasts}=bpPage(h);await page.load();page.settings.enabled=true;
  page.setTime(0,{detail:{value:[7,30]}});page.toggleDay(page.settings.reminders[0],7);
  await page.save();let saved=await h.store.loadBloodPressure();assert.equal(saved.reminders[0].times[0],'07:30');assert.equal(saved.reminders[0].weekdays.includes(7),false);
  h.fail('BloodPressureReminder');page.setTime(0,{detail:{value:[6,45]}});await page.save();
  assert.equal(page.settings.reminders[0].times[0],'06:45');assert.equal(page.saving,false);
  assert.ok(toasts.at(-1).title.includes('保存失败'));assert.equal((await h.store.loadBloodPressure()).reminders[0].times[0],'07:30');
});
test('BP page cannot write a previously loaded account after account/server changes',async()=>{
  const h=setup(),{page}=bpPage(h);await page.load();h.memory.set('userid','user2');await page.save();
  assert.equal(h.calls.filter(x=>x.method==='post').length,0);
});

test('legacy BP settings default to system sound and unsupported selections never reach the server',async()=>{
  const h=setup(),legacy={...bp,reminders:bp.reminders.map(({sound,...row})=>row)};
  h.rows.set('BloodPressureReminder',legacy);const settings=await h.store.loadBloodPressure();
  assert.deepEqual(plain(settings.reminders.map(row=>row.sound)),['system','system']);
  for(const sound of [null,'music','',1])assert.throws(()=>h.store.saveBloodPressure({...bp,reminders:[{...bp.reminders[0],sound}]}));
  assert.equal(h.calls.some(call=>call.method==='post'),false);
});

test('BP sound selection, preview and settings are per reminder and persist without changing medication',async()=>{
  const h=setup(),{page}=bpPage(h),preview=[],opened=[];h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  h.context.previewMedicationSound=async(_,sound)=>preview.push(sound);h.context.openMedicationNotificationSettings=async(_,kind,sound)=>opened.push({kind,sound});
  await page.load();page.settings.enabled=true;page.setSound(0,{detail:{value:'1'}});page.setSound(1,{detail:{value:2}});
  assert.equal(page.settings.reminders[0].sound,'alarm');assert.equal(page.settings.reminders[1].sound,'silent');
  page.setSound(0,{detail:{value:7}});assert.equal(page.settings.reminders[0].sound,'alarm');
  await page.previewSound('alarm');await page.openSoundSettings('silent');assert.deepEqual(preview,['alarm']);assert.deepEqual(opened,[{kind:'bpSound',sound:'silent'}]);
  await page.save();await page.load();assert.deepEqual(plain(page.settings.reminders.map(row=>row.sound)),['alarm','silent']);
  assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[med]});
  assert.ok(h.calls.filter(call=>call.method==='post').every(call=>call.data.dataType==='BloodPressureReminder'));
  page.saving=true;page.setSound(0,{detail:{value:0}});assert.equal(page.settings.reminders[0].sound,'alarm');
});

test('BP native plan retains selected sounds and localized channel labels without replacing medication plans',async()=>{
  const h=setup();h.rows.set('BloodPressureReminder',{...bp,reminders:[{...bp.reminders[0],sound:'alarm'},{...bp.reminders[1],sound:'silent'}]});
  await h.runtime.refresh();const saved=h.calls.find(call=>call.method==='replaceBP').args;
  assert.deepEqual(JSON.parse(saved.reminders).map(row=>row.sound),['alarm','silent']);
  assert.deepEqual(JSON.parse(saved.channelLabels),{system:'血压测量提醒 · 系统提示音',alarm:'血压测量提醒 · 闹钟提示音',silent:'血压测量提醒 · 静音'});
  assert.equal(h.calls.some(call=>call.method==='replace'),false);
});

test('BP warns on old modules and routes blocked sound channels to the BP settings entry',async()=>{
  const h=setup(),{page}=bpPage(h),opened=[];await page.load();page.settings.enabled=true;
  page.notification.bpSounds=false;assert.equal(page.warning,'');page.setSound(0,{detail:{value:1}});assert.equal(page.warning,'nativeUpdate');
  page.notification.bpSounds=true;page.notification.bpBlocked=true;page.notification.bpBlockedSound='alarm';
  h.context.openMedicationNotificationSettings=async(_,kind,sound)=>opened.push({kind,sound});
  assert.equal(page.warning,'reminderPermission');await page.openPermissions();assert.deepEqual(opened,[{kind:'bpSound',sound:'alarm'}]);
  page.notification.bpBlocked=false;page.notification.bpSoundDisabled=true;assert.equal(page.warning,'androidSoundDisabled');
  page.notification.ios=true;assert.equal(page.warning,'bpSoundDisabled');
});

test('BP sound warnings target the affected alarm category or system volume without touching schedules',async()=>{
  const h=setup(),{page}=bpPage(h),opened=[];await page.load();page.settings.enabled=true;
  h.context.openMedicationNotificationSettings=async(_,kind,sound)=>opened.push({kind,sound});
  for(const target of ['bpSound','audio']){
    Object.assign(page.notification,{bpSoundDisabled:true,bpSoundDisabledSound:'alarm',bpSoundSettingsKind:target});
    assert.equal(page.warning,'androidSoundDisabled');await page.openPermissions();
    assert.deepEqual(opened.at(-1),{kind:target,sound:'alarm'});
  }
  page.notification.bpSoundDisabled=false;assert.equal(page.warning,'');
  assert.equal(h.calls.filter(x=>x.method==='post').length,0);
});

test('reminder name labels, placeholder and validation text use the requested Chinese and English terms',()=>{
  assert.equal(messages['zh-CN'].健康提醒药品名称,'提示名称');assert.equal(messages['en-US'].健康提醒药品名称,'Reminder name');
  assert.equal(messages['zh-CN'].吃药提醒药名占位,'填写提示名称');assert.equal(messages['en-US'].吃药提醒药名占位,'Enter the reminder name');
  assert.equal(messages['zh-CN'].吃药提醒填写药名,'请填写提示名称');
});
