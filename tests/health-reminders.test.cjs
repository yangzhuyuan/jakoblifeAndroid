const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const now = new Date(2026, 10, 11, 8, 30).getTime();
const med = { id: 'med-1', name: 'Medicine', dose: '1 tablet', note: '', enabled: true, sound: 'system', times: ['08:00', '09:00'], weekdays: [1,2,3,4,5,6,7] };
function setup() {
  const storage = new Map([['token','a'],['userid','u1'],['URL_APP_IP','https://test.invalid']]);
  const rows = new Map(), requests = [], events = [];
  const uni = { getStorageSync: key => storage.get(key) ?? '', setStorageSync: (key,value) => storage.set(key,value),
    removeStorageSync: key => storage.delete(key), $emit: (...args) => events.push(args), getLocale: () => 'zh-CN' };
  const context = vm.createContext({ uni, Date: class extends Date { static now() { return now; } }, console });
  for (const file of ['medicationReminder','bloodPressureReminder','healthReminders','reminderKeepAliveState','medicationEffectTrend','healthReminderPending']) {
    vm.runInContext(read('pages/tabBar/main/Reminders/api/'+file+'.js').replace(/^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,''), context);
  }
  const api = vm.runInContext('({ createHealthReminderStore, reminderOccurrences, currentReminderOccurrence, HEALTH_REMINDER_TYPES, setMedicationReminderKeepAlive, hasMedicationReminderKeepAlive, medicationEffectTrend })',context);
  let fail = false, wait = null;
  const get = async (url,data,headers) => { requests.push({method:'GET',url,data,headers}); if (wait) await wait; return {code:200,rows:rows.has(data.dataType)?[{dataType:data.dataType,data:JSON.stringify(rows.get(data.dataType))}]:[]}; };
  const post = async (url,data,headers) => {requests.push({method:'POST',url,data,headers}); if(fail) return {code:500}; rows.set(data.dataType,JSON.parse(data.data)); return {code:200};};
  return { ...api, storage, rows, requests, events, context, fail: value=>{fail=value}, wait: value=>{wait=value},
    store: api.createHealthReminderStore({baseUrl:'https://test.invalid',get,post,storage:uni}) };
}
test('new account has no default checked rows or enabled analysis and performs no writes', async()=>{
  const h=setup(); const dashboard=await h.store.dashboard();
  assert.deepEqual(plain(dashboard),{medication:[],bp:[],checks:{medication:{},bp:{}}});
  assert.equal((await h.store.loadAnalysis()).enabled,false);
  assert.equal((await h.store.loadAnalysis()).days,1);
  assert.equal(h.requests.filter(r=>r.method==='POST').length,0);
  assert.equal(new Set(h.requests.map(r=>r.data.dataType)).size,5);
});
test('8 AM completion is restored from the server, 9 AM is independent and next day is unchecked',async()=>{
  const h=setup();h.rows.set('MedicationReminder',{version:1,reminders:[med]});
  let slots=h.reminderOccurrences([med],'medication',now);
  const at8=h.currentReminderOccurrence(slots,now);
  assert.equal(at8.time,'08:00');
  await h.store.check(at8,true);
  const dashboard=await h.store.dashboard();
  assert.equal(dashboard.checks.medication[at8.id].completed,true);
  const at9=h.currentReminderOccurrence(slots,new Date(2026,10,11,9).getTime());
  assert.equal(at9.time,'09:00');assert.equal(dashboard.checks.medication[at9.id],undefined);
  const tomorrow=new Date(2026,10,12,8).getTime();
  slots=h.reminderOccurrences([med],'medication',tomorrow);
  assert.equal(dashboard.checks.medication[h.currentReminderOccurrence(slots,tomorrow).id],undefined);
  assert.deepEqual(h.rows.get('MedicationReminder'),{version:1,reminders:[med]});
});
test('BP checks, medication checks, analysis and both schedules never overwrite each other',async()=>{
  const h=setup(); const medSlot=h.reminderOccurrences([med],'medication',now)[0];
  const bpSlot=h.reminderOccurrences([{...med,id:'bp-1'}],'bp',now)[0];
  await h.store.check(medSlot,true); await h.store.check(bpSlot,true);
  await h.store.saveAnalysis({enabled:true,days:30}); await h.store.check(medSlot,false);
  assert.equal(h.rows.get('MedicationReminderChecks').records[medSlot.id].completed,false);
  assert.equal(h.rows.get('BloodPressureReminderChecks').records[bpSlot.id].completed,true);
  assert.equal(h.rows.get('MedicationEffectAnalysis').enabled,true);
  assert.equal(h.rows.get('MedicationEffectAnalysis').days,30,'V3 accepts the 30-day report range');
  const writes=h.requests.filter(r=>r.method==='POST');
  assert.ok(writes.every(r=>r.url.endsWith('/prod-api/device/data/editData')));
  assert.ok(writes.every(r=>['MedicationReminderChecks','BloodPressureReminderChecks','MedicationEffectAnalysis'].includes(r.data.dataType)));
});
test('later checks retain other same-day history, while a failed save does not claim completion',async()=>{
  const h=setup(),slots=h.reminderOccurrences([med],'medication',now);
  await h.store.check(slots[0],true);await h.store.check(slots[1],true);
  assert.equal(Object.keys(h.rows.get('MedicationReminderChecks').records).length,2);
  h.fail(true);await assert.rejects(h.store.check(slots[1],false));
  assert.equal(h.rows.get('MedicationReminderChecks').records[slots[1].id].completed,true);
});
test('weekly reminders respect local weekday and simultaneous medicines share a time-specific group',()=>{
  const h=setup(); const rows=[med,{...med,id:'med-2',times:['08:00']}];
  const slots=h.reminderOccurrences(rows,'medication',now);
  assert.equal(slots[0].items.length,2); assert.equal(slots[1].items.length,1);
  const weekly=h.reminderOccurrences([{...med,weekdays:[5]}],'medication',now);
  assert.equal(new Date(weekly[0].at).getDay(),5);
  assert.equal(weekly.length,2);
});
test('account change rejects stale settings and cannot write prior check records to another user',async()=>{
  const h=setup();let resolve;h.wait(new Promise(r=>resolve=r));
  const load=h.store.dashboard();h.storage.set('userid','u2');resolve();await assert.rejects(load);
  await assert.rejects(h.store.check(h.reminderOccurrences([med],'medication',now)[0],true));
  assert.equal(h.requests.filter(r=>r.method==='POST').length,0);
});
test('medication keepalive has its own account-scoped owner and is cleared on disable/logout',()=>{
  const h=setup(),account={token:'a',userId:'u1',baseUrl:'https://test.invalid'};
  h.setMedicationReminderKeepAlive([med],account);assert.equal(h.hasMedicationReminderKeepAlive(),true);
  assert.equal(JSON.stringify(h.storage.get('medication_reminder_keepalive')).includes('"token"'),false);
  h.storage.set('userid','u2');assert.equal(h.hasMedicationReminderKeepAlive(),false);
  h.storage.set('userid','u1');h.setMedicationReminderKeepAlive([{...med,enabled:false}],account);
  assert.equal(h.hasMedicationReminderKeepAlive(),false);
  h.setMedicationReminderKeepAlive([med],account);h.setMedicationReminderKeepAlive([],null);
  assert.equal(h.hasMedicationReminderKeepAlive(),false);
});

test('a server change while loading checks cannot write a stale completion',async()=>{
  const h=setup();let resolve;h.wait(new Promise(r=>resolve=r));
  const pending=h.store.check(h.reminderOccurrences([med],'medication',now)[0],true);
  h.storage.set('URL_APP_IP','https://other.invalid');resolve();
  await assert.rejects(pending);
  assert.equal(h.requests.filter(r=>r.method==='POST').length,0);
  h.setMedicationReminderKeepAlive([med],{token:'a',userId:'u1',baseUrl:'https://test.invalid'});
  assert.equal(h.storage.has('medication_reminder_keepalive'),false);
});
test('effect chart uses real daily records and keeps missing days empty instead of inventing improvement',()=>{
  const h=setup();let result=h.medicationEffectTrend([],7,now);assert.equal(result.enough,false);
  assert.ok(result.points.every(p=>p.high===null));
  result=h.medicationEffectTrend([
    {dateTime:'2026-11-05 00:00:00',object:{details:[{time:'08:05',highPressure:148,lowPressure:92}]}},
    {dateTime:'2026-11-11 00:00:00',object:JSON.stringify({details:[{time:'08:05',highPressure:140,lowPressure:90},{time:'08:20',highPressure:138,lowPressure:88}]})}
  ],7,now,{bp:[{...med,times:['08:00']}]});
  assert.equal(result.enough,true);assert.equal(result.highChange,-10);assert.equal(result.lowChange,-4);
  assert.equal(result.points[1].high,null);
  assert.equal(h.medicationEffectTrend([null,{dateTime:'2026-11-11',object:{details:{},summary:{}}}],7,now).enough,false);
});

test('the visible dashboard changes at the next minute without server polling and stops its clock when hidden',async()=>{
  const h=setup(),timers=new Map();let clock=now,timerId=0;
  h.context.Date=class extends Date { static now(){ return clock; } };
  h.context.setTimeout=(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId};
  h.context.clearTimeout=id=>timers.delete(id);
  h.context.uni.$on=()=>{};h.context.uni.$off=()=>{};
  vm.runInContext(read('pages/tabBar/main/Reminders/api/healthReminderDashboard.js').replace(/^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm,'').replace('export default','globalThis.dashboardMixin ='),h.context);
  const mixin=h.context.dashboardMixin,page={...mixin.data(),$url_APP_IP:'https://test.invalid',$set:(obj,key,value)=>{obj[key]=value}};
  for(const [name,fn] of Object.entries(mixin.methods))page[name]=fn.bind(page);
  for(const [name,fn] of Object.entries(mixin.computed))Object.defineProperty(page,name,{get:()=>fn.call(page)});
  page.createHealthStore=()=>h.store;page.hrt=key=>key;
  h.context.performHealthReminderAction=async(page,slot,action)=>h.store.recordEvent({id:'test-action',at:clock,kind:slot.kind,date:slot.date,time:slot.time,scheduledAt:slot.at,itemIds:slot.items.map(item=>item.id),action});
  h.rows.set('BloodPressureReminder',{version:1,enabled:true,reminders:med.times.map((time,index)=>({id:'bp-'+index,enabled:true,times:[time],weekdays:med.weekdays}))});
  await page.startHealthDashboard();
  const at8=page.healthHomeSlots[0];await page.toggleHealthCheck(at8);
  assert.equal(page.healthIsChecked(at8),true);
  const requestCount=h.requests.length;
  clock=new Date(2026,10,11,8,59,59,990).getTime();page.tickHealthClock();
  assert.equal([...timers.values()][0].ms,30);
  clock=new Date(2026,10,11,9,0,0,20).getTime();[...timers.values()][0].fn();
  assert.equal(page.healthHomeSlots[0].time,'09:00');assert.equal(page.healthIsChecked(page.healthHomeSlots[0]),false);
  assert.equal(h.requests.length,requestCount);
  assert.equal(timers.size,1);page.stopHealthDashboard();assert.equal(timers.size,0);
});
