const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const stripModule = source => source.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const flush = () => new Promise(resolve => setImmediate(resolve));
const reminder = (sound = 'system') => ({ id:'med-1', name:'Drug', dose:'', note:'', enabled:true, sound, times:['08:00'], weekdays:[1,3,5] });
function setup(available = true) {
  const values = new Map([['token','t1'],['userid','u1']]);
  const state = { baseUrl:'https://test.invalid', calls:[], requests:[], rows:[], scope:'', schedules:[] };
  const storage = { getStorageSync: key => values.get(key) || '' };
  const plugin = {};
  for (const name of ['setSession','replace','status','openSettings','preview']) plugin[name] = (args, cb) => {
    state.calls.push({ name, args: JSON.parse(JSON.stringify(args)) });
    if (name === 'status' && state.nativeError) return cb(state.nativeError);
    if (name === 'setSession') { if (state.scope !== args.scope) state.schedules=[]; state.scope=args.scope; }
    if (name === 'replace') {
      if (state.scope !== args.scope) return cb({ok:false});
      state.schedules=JSON.parse(args.reminders);
    }
    cb({ok:true,available:true,notifications:state.notifications!==false,exact:state.exact!==false});
  };
  const context = vm.createContext({ console, setTimeout, clearTimeout, module: {exports:{}} });
  vm.runInContext(stripModule(read('pages/tabBar/main/Reminders/api/medicationReminder.js')),context);
  vm.runInContext(stripModule(read('pages/tabBar/main/Reminders/api/medicationNotifications.js')) + '\nmodule.exports={createMedicationNotifications,normalizeMedicationReminders};',context);
  const service = context.module.exports.createMedicationNotifications({ storage, plugin:available?plugin:null,
    getBaseUrl:()=>state.baseUrl, title:()=>state.title || '吃药提醒', reminderName:()=>state.reminderName || 'Drug', post:async()=>{throw Error('No server write permitted');},
    get:async(url,data,headers)=>{
      state.requests.push({url,data,headers});
      if (state.wait) await state.wait;
      if (state.failure) throw Error('offline');
      return {code:200,rows:state.rows};
    }
  });
  return {service,state,values, normalize:context.module.exports.normalizeMedicationReminders};
}
test('legacy reminders get a default sound, all sound choices survive server normalization',()=>{
  const h=setup(), legacy=reminder(); delete legacy.sound;
  assert.equal(h.normalize([legacy])[0].sound,'system');
  for(const sound of ['system','alarm','silent']) assert.equal(h.normalize([reminder(sound)])[0].sound,sound);
  assert.throws(()=>h.normalize([reminder('invalid')]));
});
test('login loads only medication data and arms native notifications, without editing server data',async()=>{
  const h=setup(); h.state.rows=[{data:JSON.stringify({version:1,reminders:[reminder('alarm')]})}];
  await h.service.checkAccount();
  assert.equal(h.state.requests.length,1);
  assert.equal(h.state.requests[0].data.dataType,'MedicationReminder');
  assert.equal(h.state.requests[0].url,'https://test.invalid/prod-api/device/data/list');
  assert.deepEqual(h.state.schedules,[reminder('alarm')]);
  await h.service.checkAccount();
  assert.equal(h.state.requests.length,1,'unchanged account does not poll the server');
});

test('Android and iOS retain medication schedules and saved doses while notifications use the localized name without dosage',async()=>{
  const h=setup();
  const legacy=[{...reminder('alarm'),name:'旧药名',dose:'1 mg',times:['20:00','08:00']},{...reminder(),id:'med-2',dose:'2 mg'}];
  const saved=JSON.stringify(legacy);
  h.state.rows=[{data:JSON.stringify({version:1,reminders:legacy})}];
  h.state.reminderName='服用降压药';
  await h.service.refresh();
  assert.equal(h.state.schedules.length,2);
  assert.equal(h.state.schedules[0].id,'med-1');
  assert.equal(h.state.schedules[0].name,'服用降压药');
  assert.ok(h.state.schedules.every(item=>item.dose===''));
  assert.deepEqual(h.state.schedules[0].times,['08:00','20:00']);
  h.state.reminderName='Take BP medication';
  await h.service.apply(legacy);
  assert.equal(h.state.schedules.length,2);
  assert.equal(h.state.schedules[0].name,'Take BP medication');
  assert.equal(h.state.schedules[0].sound,'alarm');
  assert.deepEqual(h.state.schedules[0].times,['08:00','20:00']);
  assert.ok(h.state.schedules.every(item=>item.dose===''));
  assert.equal(JSON.stringify(legacy),saved);
  assert.equal(h.state.rows[0].data,JSON.stringify({version:1,reminders:legacy}));
});

test('switching between all four languages refreshes native title and body offline without changing schedules or polling the server',async()=>{
  const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')'),h=setup();
  for(const [index,locale] of ['zh-CN','en-US','ar','es','en-US','zh-CN'].entries()){
    h.state.title=messages[locale].吃药提醒;h.state.reminderName=messages[locale].健康提醒服用药物;
    if(index===0)await h.service.apply([reminder('alarm')]);else await h.service.checkAccount();
    const payload=h.state.calls.filter(x=>x.name==='replace').at(-1).args;
    assert.equal(payload.title,messages[locale].吃药提醒);
    const row=JSON.parse(payload.reminders)[0];assert.equal(row.name,messages[locale].健康提醒服用药物);
    assert.deepEqual(row.times,['08:00']);assert.deepEqual(row.weekdays,[1,3,5]);assert.equal(row.sound,'alarm');
    const count=h.state.calls.length;await h.service.checkAccount();assert.equal(h.state.calls.length,count);
  }
  assert.equal(h.state.requests.length,0);
});

test('language changes after an account switch cannot reuse a previous account medication plan',async()=>{
  const h=setup();await h.service.apply([reminder()]);
  h.values.set('userid','u2');h.state.title='Medication Reminders';h.state.reminderName='Take BP medication';
  h.state.failure=true;
  await assert.rejects(h.service.checkAccount());await h.service.checkAccount();
  assert.deepEqual(h.state.schedules,[]);
});
test('a late foreground read cannot replace a newer saved schedule',async()=>{
  const h=setup(); let finish; h.state.wait=new Promise(resolve=>{finish=resolve;});
  const pending=h.service.refresh();
  await h.service.apply([reminder('silent')]);
  finish(); await pending;
  assert.deepEqual(h.state.schedules,[reminder('silent')]);
});
test('logout cancels native schedules and pending server data cannot re-arm them',async()=>{
  const h=setup(); await h.service.apply([reminder()]);
  let finish; h.state.wait=new Promise(resolve=>{finish=resolve;});
  h.state.rows=[{data:JSON.stringify({version:1,reminders:[reminder()]})}];
  const pending=h.service.refresh(); await h.service.logout();
  h.values.delete('token'); finish(); await assert.rejects(pending);
  assert.equal(h.state.scope,''); assert.deepEqual(h.state.schedules,[]);
});
test('account and server switching cancel the previous local schedule before loading the new one',async()=>{
  for(const change of ['user','server']) {
    const h=setup(); await h.service.apply([reminder()]); const old=h.service.account();
    if(change==='user') h.values.set('userid','u2'); else h.state.baseUrl='https://new.invalid';
    let finish; h.state.wait=new Promise(resolve=>{finish=resolve;});
    const pending=h.service.checkAccount();
    assert.deepEqual(h.state.schedules,[]);
    await h.service.apply([reminder()],old);
    assert.deepEqual(h.state.schedules,[]);
    finish(); await pending;
  }
});
test('network failure preserves an already scheduled configuration for the same account',async()=>{
  const h=setup(); await h.service.apply([reminder()]); h.state.failure=true;
  await assert.rejects(h.service.refresh());
  assert.deepEqual(h.state.schedules,[reminder()]);
});
test('disabled and deleted reminders replace the prior native schedule instead of adding more alarms',async()=>{
  const h=setup(); await h.service.apply([reminder()]);
  await h.service.apply([{...reminder(),enabled:false}]);
  assert.equal(h.state.schedules[0].enabled,false);
  await h.service.apply([]); assert.deepEqual(h.state.schedules,[]);
});
test('permission status, sound preview and settings use only the medication plugin',async()=>{
  const h=setup(); h.state.notifications=false; h.state.exact=false;
  const status=await h.service.status(); assert.equal(status.notifications,false); assert.equal(status.exact,false);
  await h.service.preview('alarm'); await h.service.openSettings('sound','alarm');
  assert.deepEqual(h.state.calls.slice(-2),[{name:'preview',args:{sound:'alarm'}},{name:'openSettings',args:{kind:'sound',sound:'alarm'}}]);
  assert.equal(h.state.requests.length,0);
});
test('old app builds report notification unavailability without reading or overwriting any other data',async()=>{
  const h=setup(false); await h.service.refresh(); await assert.rejects(h.service.status());
  await assert.rejects(h.service.apply([reminder()])); await flush();
  assert.equal(h.state.requests.length,0);
});

test('native iOS scheduling errors retain their method, stage and NSError details for diagnosis',async()=>{
  const h=setup();
  h.state.nativeError={ok:false,code:'SCHEDULE',nativeDomain:'UNErrorDomain',nativeCode:1,stage:'add',message:'Notifications are not allowed',plannedCount:8,pendingCount:0};
  await assert.rejects(h.service.status(),error=>{
    assert.equal(error.message,h.state.nativeError.message);assert.equal(error.method,'status');
    for(const key of ['code','nativeDomain','nativeCode','stage','plannedCount','pendingCount'])assert.equal(error[key],h.state.nativeError[key]);
    return true;
  });
});
