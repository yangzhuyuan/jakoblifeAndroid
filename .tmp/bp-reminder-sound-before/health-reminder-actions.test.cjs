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
const bp = {version:1, enabled:true, reminders:[{id:'bp8',enabled:true,times:['08:00'],weekdays:days},{id:'bp20',enabled:true,times:['20:00'],weekdays:days}]};
const med = {id:'med9',enabled:true,name:'Medicine',dose:'1 tablet',note:'',sound:'system',times:['09:00'],weekdays:days};
const event = extra => ({id:'event1',kind:'bp',date:'2026-11-11',time:'08:00',at:now,scheduledAt:new Date(2026,10,11,8).getTime(),itemIds:['bp8'],action:'completed',...extra});
function setup() {
  const memory = new Map([['token','token1'],['userid','user1'],['URL_APP_IP','https://test.invalid']]);
  const rows = new Map(), calls = [], queue = [], emitted = [], listeners = new Map(), timers = [];
  let failType = '', todayRows = [], wait = null;
  const uni = {getStorageSync:k=>memory.get(k)||'',setStorageSync:(k,v)=>memory.set(k,v),removeStorageSync:k=>memory.delete(k),getLocale:()=> 'zh-CN',
    $emit:(name,data)=>{emitted.push({name,data});(listeners.get(name)||[]).forEach(fn=>fn(data));},$on:(name,fn)=>listeners.set(name,[...(listeners.get(name)||[]),fn]),$off:()=>{}};
  const context = vm.createContext({uni,console,setTimeout,clearTimeout,getDeviceBindingContext:()=>({scope:'scope1',revision:0}),excludeBPReaderDevices:rows=>rows.filter(row=>!/^10005[0-9]+CARM$/.test(row.deviceSn)),setInterval:fn=>{timers.push(fn);return timers.length;},clearInterval:()=>{},
    Date:class extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}});
  for (const file of ['medicationReminder','bloodPressureReminder','healthReminders','healthReminderText','medicationEffectTrend','reminderKeepAliveState','bpReminderMeasurement','healthReminderPending'])
    vm.runInContext(read('pages/tabBar/main/Reminders/api/'+file+'.js').replace(imports,'').replace(/\bexport /g,''),context);
  const api=vm.runInContext('({createHealthReminderStore,normalizeBloodPressureSettings,activeBloodPressureReminders,flattenReminderChecks,reminderOccurrences,setBloodPressureReminderKeepAlive,setMedicationReminderKeepAlive,hasMedicationReminderKeepAlive})',context);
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
    return {ok:true};
  };
  vm.runInContext(read('pages/tabBar/main/Reminders/api/healthReminderRuntime.js').replace(imports,'').replace(/\bexport /g,''),context);
  const runtime=vm.runInContext('createHealthReminderRuntime',context)(page);
  return {...api,context,page,runtime,store,rows,calls,queue,memory,uni,emitted,timers,fail:type=>{failType=type;},today:value=>{todayRows=value;},wait:value=>{wait=value;}};
}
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

test('native due events reach the foreground prompt once even when reminder history cannot sync',async()=>{
  const h=setup(),modals=[];h.rows.set('BloodPressureReminder',bp);h.uni.showModal=args=>{modals.push(args);args.success({confirm:true});};
  await h.runtime.refresh();h.fail('BloodPressureReminderHistory');h.queue.push(event({action:'reminded',scheduledAt:now}));
  await assert.rejects(h.runtime.flush());await new Promise(r=>setImmediate(r));assert.equal(modals.length,1);assert.equal(h.queue.length,1);
  await assert.rejects(h.runtime.flush());await new Promise(r=>setImmediate(r));assert.equal(modals.length,1);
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
  page.notification={healthActions:true,notifications:true,exact:true};
  return {page,toasts};
}
test('BP page starts disabled without writing defaults and adds a non-overlapping time',async()=>{
  const h=setup(),{page}=bpPage(h);await page.load();assert.equal(page.settings.enabled,false);
  assert.deepEqual(plain(page.settings.reminders.map(x=>x.times[0])),['08:00','20:00']);
  page.add();assert.equal(page.settings.reminders[2].times[0],'09:00');
  assert.equal(h.calls.filter(x=>x.method==='post').length,0);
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
