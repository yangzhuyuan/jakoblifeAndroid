const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const imports = /^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm;
const folder = 'pages/tabBar/main/Reminders/';
const daily = [1,2,3,4,5,6,7];
const now = new Date(2026,10,11,8,30).getTime();
function setup({confirmEarly=true}={}) {
  let clock=now;
  const memory=new Map([['token','t1'],['userid','u1'],['URL_APP_IP','https://test.invalid']]),rows=new Map(),listeners=new Map(),requests=[],pending=[],toasts=[],modals=[];
  const uni={getStorageSync:k=>memory.get(k)||'',setStorageSync:(k,v)=>memory.set(k,v),removeStorageSync:k=>memory.delete(k),
    $on:(name,fn)=>listeners.set(name,[...(listeners.get(name)||[]),fn]),$off:(name,fn)=>listeners.set(name,(listeners.get(name)||[]).filter(x=>x!==fn)),
    $emit:(name,...args)=>(listeners.get(name)||[]).slice().forEach(fn=>fn(...args)),showToast:value=>toasts.push(value),
    showModal:options=>{modals.push(options);if(confirmEarly)options.success({confirm:true});}};
  const context=vm.createContext({uni,console,setTimeout:()=>1,clearTimeout:()=>{},Date:class extends Date{constructor(...a){super(...(a.length?a:[clock]));}static now(){return clock;}}});
  for(const file of ['medicationReminder','bloodPressureReminder','healthReminders','healthReminderPending','reminderKeepAliveState','healthReminderText'])
    vm.runInContext(read(folder+'api/'+file+'.js').replace(imports,'').replace(/\bexport /g,''),context);
  const api=vm.runInContext('({createHealthReminderStore,readReminderCheckOverlay})',context);
  const get=async(url,data)=>{requests.push({method:'GET',data});return {code:200,rows:rows.has(data.dataType)?[{data:JSON.stringify(rows.get(data.dataType)),dataType:data.dataType}]:[]};};
  const post=async(url,data)=>{requests.push({method:'POST',data});rows.set(data.dataType,JSON.parse(data.data));return {code:200};};
  const store=api.createHealthReminderStore({baseUrl:'https://test.invalid',get,post,storage:uni});
  context.performHealthReminderAction=(page,slot,action)=>new Promise((resolve,reject)=>pending.push({slot,action,resolve:async()=>{
    await store.recordEvent({id:'manual-'+pending.length+'-'+slot.id,kind:slot.kind,date:slot.date,time:slot.time,at:clock,scheduledAt:slot.at,itemIds:slot.items.map(x=>x.id),action});resolve();
  },reject}));
  vm.runInContext(read(folder+'api/healthReminderDashboard.js').replace(imports,'').replace('export default','globalThis.mixin ='),context);
  rows.set('MedicationReminder',{version:1,reminders:[{id:'med',enabled:true,name:'med',dose:'1',sound:'system',note:'',times:['08:00'],weekdays:daily}]});
  rows.set('BloodPressureReminder',{version:1,enabled:true,reminders:['08:00','09:00','20:00'].map((time,i)=>({id:'bp'+i,enabled:true,times:[time],weekdays:daily}))});
  function page() {
    const mixin=context.mixin,p={$url_APP_IP:'https://test.invalid',$get:get,$post:post,$t:key=>key,...mixin.data()};
    for(const [key,fn] of Object.entries(mixin.methods))p[key]=fn.bind(p);
    for(const [key,fn] of Object.entries(mixin.computed))Object.defineProperty(p,key,{get:()=>fn.call(p)});
    return p;
  }
  return {page,store,rows,memory,pending,toasts,requests,modals,uni,clock:value=>{clock=value;},overlay:page=>api.readReminderCheckOverlay(page)};
}

for(const kind of ['bp'])test(kind+': a click immediately advances home to the next empty slot while retaining the checked list row',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();const first=home.healthHomeSlots.find(x=>x.kind===kind),count=h.requests.length;
  const saving=home.toggleHealthCheck(first);
  assert.equal(home.healthIsChecked(first),true);assert.equal(home.healthIsChecking(first),true);assert.equal(home.healthHomeSlots.find(x=>x.kind===kind).time,'09:00');assert.equal(home.healthIsChecked(home.healthHomeSlots.find(x=>x.kind===kind)),false);
  assert.equal(h.requests.length,count,'optimistic feedback does not wait for another dashboard request');
  const list=h.page();await list.startHealthDashboard();const row=list.healthUpcoming.find(x=>x.id===first.id&&x.kind===kind);
  assert.equal(list.healthIsChecked(row),true,'navigation shares the pending check');
  await h.pending[0].resolve();await saving;await list.loadHealthDashboard();assert.equal(list.healthIsChecked(row),true);assert.equal(home.healthIsChecking(first),false);
  assert.equal((await h.store.dashboard()).checks[kind][first.id].completed,true);
});

test('timezone refresh updates a visible dashboard without server requests and detaches when hidden',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();const requests=h.requests.length;
  h.clock(now+1000);h.uni.$emit('HEALTH_REMINDER_TIMEZONE_CHANGED');assert.equal(home.healthNow,now+1000);
  assert.equal(h.requests.length,requests);home.stopHealthDashboard();
  h.clock(now+2000);h.uni.$emit('HEALTH_REMINDER_TIMEZONE_CHANGED');assert.equal(home.healthNow,now+1000);
  assert.equal(h.requests.length,requests);
});

test('reaching 09:00 advances an unchecked 08:00 reminder without fabricating a list completion',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();const first=home.healthHomeSlots.find(x=>x.kind==='bp');
  h.clock(new Date(2026,10,11,9).getTime());home.tickHealthClock();assert.equal(home.healthHomeSlots.find(x=>x.kind==='bp').time,'09:00');
  assert.equal(home.healthIsChecked(first),false);assert.equal(home.healthUpcoming.filter(x=>x.kind==='bp').length,3);assert.equal(h.requests.filter(x=>x.method==='POST').length,0);
});

test('checking the last time retains that checked slot today, and tomorrow starts empty',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();h.clock(new Date(2026,10,11,20,1).getTime());home.tickHealthClock();
  const last=home.healthHomeSlots.find(x=>x.kind==='medication'),saving=home.toggleHealthCheck(last);assert.equal(home.healthHomeSlots.find(x=>x.kind==='medication').id,last.id);assert.equal(home.healthIsChecked(last),true);
  await h.pending[0].resolve();await saving;h.clock(new Date(2026,10,12,7).getTime());home.tickHealthClock();const next=home.healthHomeSlots.find(x=>x.kind==='medication');assert.equal(next.time,'08:00');assert.equal(home.healthIsChecked(next),false);
});

const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
for(const locale of ['zh-CN','en-US'])for(const kind of ['bp','medication'])test(locale+' '+kind+': labels follow time, optimistic checks, undo and the next day',async()=>{
  const h=setup(),home=h.page(),list=h.page();
  home.$t=list.$t=key=>messages[locale][key];
  h.clock(new Date(2026,10,11,7,59).getTime());
  await home.startHealthDashboard();await list.startHealthDashboard();
  const slot=home.healthHomeSlots.find(x=>x.kind===kind);
  const expected=messages[locale],waiting=expected[kind==='bp'?'健康提醒测量血压':'健康提醒服用药物'],
    late=expected[kind==='bp'?'健康提醒未测量':'健康提醒未服药'],done=expected[kind==='bp'?'健康提醒已测量':'健康提醒已服药'];
  assert.equal(home.healthLabel(slot),waiting);
  if(kind==='medication')assert.equal(home.healthUpcoming.filter(x=>x.kind===kind).length,1);
  h.clock(slot.at);home.tickHealthClock();list.tickHealthClock();
  assert.equal(home.healthLabel(slot),late);assert.equal(list.healthLabel(slot),late);
  assert.equal(h.requests.filter(x=>x.method==='POST').length,0,'overdue is display-only');
  const saving=home.toggleHealthCheck(slot);
  assert.equal(home.healthLabel(slot),done);assert.equal(list.healthLabel(slot),done);
  if(kind==='medication')assert.equal(home.healthHomeSlots.find(x=>x.kind===kind).id,slot.id);
  await h.pending[0].resolve();await saving;await list.loadHealthDashboard();
  assert.equal(list.healthLabel(list.healthUpcoming.find(x=>x.id===slot.id&&x.kind===kind)),done);
  const undo=list.toggleHealthCheck(slot);
  assert.equal(home.healthLabel(slot),late);assert.equal(list.healthLabel(slot),late);
  await h.pending[1].resolve();await undo;
  h.clock(new Date(2026,10,12,7).getTime());home.tickHealthClock();
  const tomorrow=home.healthHomeSlots.find(x=>x.kind===kind);
  assert.equal(home.healthIsChecked(tomorrow),false);assert.equal(home.healthLabel(tomorrow),waiting);
});

test('a failed medication check restores the overdue label across home and plan without clearing the schedule',async()=>{
  const h=setup(),home=h.page(),list=h.page();await home.startHealthDashboard();await list.startHealthDashboard();
  const slot=home.healthHomeSlots.find(x=>x.kind==='medication'),saving=home.toggleHealthCheck(slot);
  assert.equal(home.healthLabel(slot),'健康提醒已服药');assert.equal(list.healthLabel(slot),'健康提醒已服药');
  h.pending[0].reject(new Error('Offline'));await saving;
  assert.equal(home.healthLabel(slot),'健康提醒未服药');assert.equal(list.healthLabel(slot),'健康提醒未服药');
  assert.equal(home.healthHomeSlots.find(x=>x.kind==='medication').id,slot.id);
});

test('several quick checks are independent and the same pending slot cannot be submitted twice',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();const first=home.healthHomeSlots.find(x=>x.kind==='bp'),one=home.toggleHealthCheck(first);
  await home.toggleHealthCheck(first);const second=home.healthHomeSlots.find(x=>x.kind==='bp'),two=home.toggleHealthCheck(second);
  await Promise.resolve();
  assert.equal(h.pending.length,2);assert.equal(home.healthHomeSlots.find(x=>x.kind==='bp').time,'09:00');
  await h.pending[0].resolve();await one;await h.pending[1].resolve();await two;
  const records=(await h.store.dashboard()).checks.bp;assert.equal(records[first.id].completed,true);assert.equal(records[second.id].completed,true);
});

test('a failed save rolls back its own slot in every view without erasing another successful check',async()=>{
  const h=setup(),home=h.page(),list=h.page();await home.startHealthDashboard();await list.startHealthDashboard();
  const first=home.healthHomeSlots.find(x=>x.kind==='bp'),one=home.toggleHealthCheck(first),second=home.healthHomeSlots.find(x=>x.kind==='bp'),two=home.toggleHealthCheck(second);
  await Promise.resolve();
  await h.pending[1].resolve();await two;h.pending[0].reject(new Error('Offline'));await one;
  assert.equal(home.healthIsChecked(first),false);assert.equal(list.healthIsChecked(first),false);assert.equal(home.healthIsChecked(second),true);assert.equal(list.healthIsChecked(second),true);assert.equal(h.toasts.length,1);
});

test('stale dashboard reads cannot flicker a pending or just-saved check back to unchecked',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();const slot=home.healthHomeSlots[0],saving=home.toggleHealthCheck(slot);
  await home.loadHealthDashboard();assert.equal(home.healthIsChecked(slot),true);
  await h.pending[0].resolve();await saving;const saved=h.rows.get('BloodPressureReminderChecks');h.rows.delete('BloodPressureReminderChecks');
  await home.loadHealthDashboard();assert.equal(home.healthIsChecked(slot),true);h.rows.set('BloodPressureReminderChecks',saved);await home.loadHealthDashboard();assert.equal(home.healthIsChecked(slot),true);assert.equal(Object.keys(h.overlay(home)).length,0);
});

test('old day-completion records cannot check or block new BP times, and undo remains per occurrence',async()=>{
  const h=setup();h.rows.set('BloodPressureReminderChecks',{version:1,records:{'day|2026-11-11':{completed:true,source:'measurement',at:now,updatedAt:now}}});
  const home=h.page();await home.startHealthDashboard();assert.ok(home.healthUpcoming.filter(x=>x.kind==='bp').every(x=>!home.healthIsChecked(x)));
  const first=home.healthHomeSlots.find(x=>x.kind==='bp'),saving=home.toggleHealthCheck(first);await h.pending[0].resolve();await saving;
  const undo=home.toggleHealthCheck(first);assert.equal(home.healthIsChecked(first),false);await h.pending[1].resolve();await undo;
  assert.equal((await h.store.dashboard()).checks.bp[first.id].completed,false);assert.ok(home.healthUpcoming.filter(x=>x.kind==='bp').every(x=>!home.healthIsChecked(x)));
});

test('a later server update can replace a completed optimistic overlay',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();const slot=home.healthHomeSlots[0],saving=home.toggleHealthCheck(slot);
  await h.pending[0].resolve();await saving;
  const saved=h.rows.get('BloodPressureReminderChecks');saved.records[slot.id]={...saved.records[slot.id],completed:false,updatedAt:now+1000};
  await home.loadHealthDashboard();assert.equal(home.healthIsChecked(slot),false);assert.equal(Object.keys(h.overlay(home)).length,0);
});

test('switching accounts clears optimistic state and late old-account results cannot populate the new view',async()=>{
  const h=setup(),home=h.page();await home.startHealthDashboard();const first=home.healthHomeSlots[0],saving=home.toggleHealthCheck(first);
  h.memory.set('token','t2');h.memory.set('userid','u2');await home.loadHealthDashboard();assert.equal(home.healthIsChecked(first),false);
  h.pending[0].reject(new Error('Account changed'));await saving;assert.equal(Object.keys(h.overlay(home)).length,0);assert.equal(h.toasts.length,0);
});

for(const kind of ['bp','medication'])test(kind+': confirming 17:00 before it is due retains 17:00 instead of skipping to 18:00',async()=>{
  const h=setup({confirmEarly:false});
  const times=['16:00','17:00','18:00'];
  if(kind==='bp')h.rows.set('BloodPressureReminder',{version:1,enabled:true,reminders:times.map((time,index)=>({id:'bp'+index,enabled:true,times:[time],weekdays:daily}))});
  else h.rows.get('MedicationReminder').reminders[0].times=times;
  h.clock(new Date(2026,10,11,16,30).getTime());
  const home=h.page(),list=h.page();await home.startHealthDashboard();await list.startHealthDashboard();
  const current=()=>home.healthHomeSlots.find(x=>x.kind===kind);
  const at16=current(),first=home.toggleHealthCheck(at16);
  assert.equal(h.modals.length,0);assert.equal(current().time,'17:00');
  await h.pending[0].resolve();await first;
  const at17=current(),cancel=home.toggleHealthCheck(at17);
  await home.toggleHealthCheck(at17);
  assert.equal(h.modals.length,1,'repeated taps do not stack dialogs');
  assert.equal(h.pending.length,1,'no write occurs before confirmation');
  assert.equal(home.healthIsChecked(at17),false);
  h.modals[0].success({confirm:false});await cancel;
  assert.equal(current().time,'17:00');assert.equal(home.healthIsChecked(at17),false);
  const save=home.toggleHealthCheck(at17);h.modals[1].success({confirm:true});await Promise.resolve();
  assert.equal(current().time,'17:00');assert.equal(home.healthIsChecked(at17),true);assert.equal(list.healthIsChecked(at17),true);
  await h.pending[1].resolve();await save;
  const undo=list.toggleHealthCheck(at17);
  assert.equal(h.modals.length,2,'undoing an early check needs no confirmation');
  assert.equal(current().time,'17:00');await h.pending[2].resolve();await undo;
  const again=list.toggleHealthCheck(at17);h.modals[2].success({confirm:true});await Promise.resolve();await h.pending[3].resolve();await again;
  h.clock(new Date(2026,10,11,16,59,59).getTime());home.tickHealthClock();assert.equal(current().time,'17:00');
  const requestCount=h.requests.length;
  h.clock(new Date(2026,10,11,17).getTime());home.tickHealthClock();assert.equal(current().time,'18:00');
  assert.equal(h.requests.length,requestCount);
  assert.equal(list.healthIsChecked(at16),true);assert.equal(list.healthIsChecked(at17),true);assert.equal(home.healthIsChecked(current()),false);
});

for(const locale of ['zh-CN','en-US'])for(const kind of ['bp','medication'])test(locale+' '+kind+': before-time confirmation uses its own translated message',async()=>{
  const h=setup({confirmEarly:false});h.clock(new Date(2026,10,11,7).getTime());
  const home=h.page();home.$t=key=>messages[locale][key];await home.startHealthDashboard();
  const slot=home.healthHomeSlots.find(x=>x.kind===kind),pending=home.toggleHealthCheck(slot);
  assert.equal(h.modals[0].content,messages[locale][kind==='bp'?'健康提醒提前测量确认':'健康提醒提前服药确认']);
  h.modals[0].success({confirm:false});await pending;
  assert.equal(h.pending.length,0);assert.equal(h.requests.filter(x=>x.method==='POST').length,0);
});

for(const change of ['account','server','leave'])test('confirmation after '+change+' cannot save an old reminder',async()=>{
  const h=setup({confirmEarly:false});h.clock(new Date(2026,10,11,7).getTime());
  const home=h.page();await home.startHealthDashboard();const slot=home.healthHomeSlots[0],pending=home.toggleHealthCheck(slot);
  if(change==='account')h.memory.set('userid','other-user');
  if(change==='server')home.$url_APP_IP='https://other.invalid';
  if(change==='leave')home.stopHealthDashboard();
  h.modals[0].success({confirm:true});await pending;
  assert.equal(h.pending.length,0);assert.equal(home.healthIsChecked(slot),false);
});

test('relocated reminder components, imports, routes and JPG assets resolve without old production paths',()=>{
  const base=path.join(root,folder),files=fs.readdirSync(base,{recursive:true}).filter(name=>/\.(js|vue)$/.test(name));
  assert.equal(fs.readdirSync(path.join(base,'assets')).filter(name=>name.endsWith('.svg')).length,0);
  for(const name of files){
    const full=path.join(base,name),source=fs.readFileSync(full,'utf8');
    for(const match of source.matchAll(/(?:from\s*|require\s*\(\s*)['"]([^'"]+)['"]/g)){
      const target=match[1];if(!target.startsWith('.')&&!target.startsWith('@/'))continue;
      const resolved=target.startsWith('@/')?path.join(root,target.slice(2)):path.resolve(path.dirname(full),target);
      assert.ok(fs.existsSync(resolved),full+' -> '+target);
    }
    assert.doesNotMatch(source,/pages\/tabBar\/my\/MedicationReminder|pages\/api\/(?:healthReminder|medication|bloodPressureReminder|bpReminderMeasurement|reminderKeepAliveState)|\/static\/reminders\//);
  }
  const routes=vm.runInNewContext('('+read('pages.json')+')');assert.ok(routes.pages.some(page=>page.path===folder+'MedicationReminder'));assert.ok(!routes.pages.some(page=>page.path==='pages/tabBar/my/MedicationReminder'));
  assert.ok(fs.existsSync(path.join(root,'nativeplugins/Jakob-MedicationReminder/android/jakob-medication-reminder.aar')));
  assert.ok(fs.existsSync(path.join(root,'uni_modules/jakob-medication-ios/utssdk/app-ios/JakobHealthReminderActions.swift')));
});
