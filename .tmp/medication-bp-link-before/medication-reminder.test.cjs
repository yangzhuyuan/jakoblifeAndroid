const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const sample = () => ({ id: 'med-1', name: '药品 A', dose: '按自己的处方', note: '', enabled: true, sound: 'system',
  times: ['08:00'], weekdays: [7, 1, 3] });
const flush = () => new Promise(resolve => setImmediate(resolve));
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
const reminderText = vm.runInNewContext(read('pages/tabBar/main/Reminders/api/healthReminderText.js').replace(/\bexport /g, '') + '\nhealthReminderText');

function setup(runtime = {}) {
  const storage = new Map([['token', 'token-1'], ['userid', 'user-1']]);
  const state = { requests: [], toasts: [], redirects: [], rows: [], gets: 0, posts: 0 };
  const uni = {
	$emit() {},
    getStorageSync: key => storage.get(key) || '',
    setNavigationBarTitle() {},
    redirectTo: options => state.redirects.push(options.url),
    showToast: options => state.toasts.push(options),
    showModal: options => { state.modal = options; }
  };
  async function get(url, data, headers) {
    state.gets++;
    state.requests.push({ method: 'GET', url, data: plain(data), headers: plain(headers) });
    if (state.waitGet) await state.waitGet;
    if (state.failGet) throw new Error('offline');
    return state.readResponse || { code: 200, rows: state.rows };
  }
  async function post(url, data, headers) {
    state.posts++;
    state.requests.push({ method: 'POST', url, data: plain(data), headers: plain(headers) });
    if (state.waitPost) await state.waitPost;
    if (state.failPost) throw new Error('offline');
    if (state.saveResponse) return state.saveResponse;
    state.rows = [{ dataType: data.dataType, data: data.data }];
    return { code: 200 };
  }
const context = vm.createContext({ uni, console, Date, module: { exports: {} }, HealthProfileDialog: {}, MedicationDrugFields: {},
	ReminderIcon: {}, MedicationEffectReport: {}, BloodPressureReminderSettings: {}, HealthReminderHistory: {}, healthReminderDashboard: {}, HEALTH_REMINDERS_CHANGED: 'HEALTH_REMINDERS_CHANGED',
    medicationNotificationAccount: page => ({ scope: page.$url_APP_IP + ':' + storage.get('userid'), token: storage.get('token') }),
    medicationNotificationStatus: async () => ({ available: true, notifications: true, exact: true, ...state.notificationStatus }),
    applyMedicationNotifications: async (page, reminders) => {
      if (state.scheduleError) throw Object.assign(new Error('native failure'),{code:state.scheduleError});
      state.scheduled = plain(reminders);
    },
    openMedicationNotificationSettings: async () => {}, previewMedicationSound: async () => {}, ...runtime
  });
  vm.runInContext(read('pages/api/unitls/timezone.js').replace(/\bexport /g, ''), context);
  vm.runInContext(read('pages/tabBar/main/Reminders/api/medicationReminder.js').replace(/^import[^\n]+\n/gm, '').replace(/\bexport /g, '') +
    '\nmodule.exports = { createMedicationReminderStore, normalizeMedicationReminders };', context);
  const api = context.module.exports;
  const store = api.createMedicationReminderStore({ baseUrl: 'https://test.invalid', get, post, storage: uni });
  const script = read('pages/tabBar/main/Reminders/MedicationReminder.vue').split('<script>')[1].split('</script>')[0]
    .replace(/import[\s\S]*?from\s+['"][^'"]+['"];?/g, '').replace('export default', 'module.exports =');
  vm.runInContext(script, context);
  const component = context.module.exports;
  const page = { $url_APP_IP: 'https://test.invalid', $get: get, $post: post, $t: key => key,
	hrt: key => key === 'take' ? '服用降压药' : key, stopHealthDashboard() {}, startHealthDashboard() {},
    $set: (target, key, value) => { target[key] = value; } };
  Object.assign(page, component.data.call(page));
  for (const [name, fn] of Object.entries(component.methods)) page[name] = fn.bind(page);
  for (const [name, fn] of Object.entries(component.computed)) Object.defineProperty(page, name, { get: () => fn.call(page) });
  return { page, component, store, api, state, storage };
}

test('new settings use the scan endpoints and headers with only their own dataType', async () => {
  const h = setup();
  assert.deepEqual(plain(await h.store.load()), []);
  const item = sample();
  item.name = '维生素 "A", B:{复合}';
  item.note = '早餐后, {备注}: "按处方"\n第二行\\路径 💊';
  await h.store.save([item]);
  const loaded = plain(await h.store.load());
  assert.deepEqual(loaded, [{ ...item, times: ['08:00'], weekdays: [1, 3, 7] }]);
  assert.deepEqual(h.state.requests.map(r => r.url), [
    'https://test.invalid/prod-api/device/data/list',
    'https://test.invalid/prod-api/device/data/editData',
    'https://test.invalid/prod-api/device/data/list'
  ]);
  for (const request of h.state.requests) {
    assert.equal(request.data.dataType, 'MedicationReminder');
    assert.deepEqual(request.headers, { Authorization: 'Bearer token-1', 'content-type': 'application/json' });
    assert.deepEqual(Object.keys(request.data).sort(), request.method === 'POST' ? ['data', 'dataType'] : ['dataType']);
  }
  assert.equal(h.storage.size, 2, 'No scan data or existing alarm cache is written');
});

for (const runtimeCase of [
  {name:'Android without Intl',runtime:{Intl:undefined,plus:{os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=> 'Asia/Shanghai'})})}}},zone:'Asia/Shanghai'},
  {name:'iOS without DateTimeFormat',runtime:{Intl:{},plus:{os:{name:'iOS'},ios:{importClass:()=>({localTimeZone:()=>({})}),invoke:()=> 'Asia/Tokyo',deleteObject:()=>{}}}},zone:'Asia/Tokyo'},
  {name:'no native timezone or Intl',runtime:{Intl:undefined},zone:''},
  {name:'broken timezone APIs',runtime:{Intl:{DateTimeFormat:()=>{throw Error('unsupported')}},plus:{os:{name:'Android'},android:{importClass:()=>{throw Error('bridge unavailable')}}}},zone:''},
  {name:'partial Intl implementation',runtime:{Intl:{DateTimeFormat:()=>({resolvedOptions:()=>undefined})}},zone:''}
]) test(runtimeCase.name+': saving a new or changed medication plan still posts and schedules',async()=>{
  const h=setup(runtimeCase.runtime);await h.page.loadReminders();
  h.page.analysisLoaded=true;h.page.medicationStatus='taking';h.page.reminders[0].enabled=true;
  let analysisSaves=0;h.page.createHealthStore=()=>({isCurrent:()=>true,saveAnalysis:async()=>{analysisSaves++},loadBloodPressure:async()=>({enabled:true,reminders:[{enabled:true}]})});
  await h.page.saveHealthSettings();
  assert.equal(h.state.posts,1);assert.equal(analysisSaves,1);assert.equal(h.page.saving,false);
  const first=JSON.parse(h.state.rows[0].data);assert.equal(first.versions.length,1);assert.equal(first.versions[0].timezone,runtimeCase.zone);
  assert.equal(h.state.scheduled[0].enabled,true);assert.ok(!h.state.toasts.some(row=>row.title==='吃药提醒保存失败'));
  h.page.reminders[0].times=['09:15'];await h.page.saveHealthSettings();
  const updated=JSON.parse(h.state.rows[0].data);assert.equal(h.state.posts,2);assert.equal(analysisSaves,2);assert.equal(updated.versions.length,2);
  assert.deepEqual(updated.versions[0].items,first.versions[0].items);assert.equal(updated.versions[1].timezone,runtimeCase.zone);
  assert.deepEqual(h.state.scheduled[0].times,['09:15']);
});

test('saving then leaving still persists the independently stored analysis choice',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];
  h.page.analysisLoaded=true;h.page.analysisSettings={enabled:true,days:30};
  h.page.createHealthStore=()=>({isCurrent:()=>true,saveAnalysis:async value=>{h.state.analysis=plain(value)}});
  let release;h.state.waitPost=new Promise(resolve=>{release=resolve});
  const pending=h.page.saveHealthSettings();h.component.onUnload.call(h.page);release();await pending;
  assert.deepEqual(h.state.analysis,{enabled:true,days:30});
  assert.equal(h.state.posts,1);
  assert.equal(h.state.toasts.length,0);
});

for(const locale of ['zh-CN','en-US'])test(locale+': saving enabled medication without BP shows the translated suggestion after both independent saves',async()=>{
  const h=setup();h.page.$t=key=>messages[locale][key]||key;h.page.hrt=key=>reminderText(h.page,key);
  await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  let analysisSaved=false,reads=0;
  h.page.createHealthStore=()=>({isCurrent:()=>true,saveAnalysis:async()=>{analysisSaved=true},loadBloodPressure:async()=>{
    reads++;assert.equal(h.state.posts,1);assert.equal(analysisSaved,true);return {enabled:false,reminders:[]};
  }});
  await h.page.saveHealthSettings();
  assert.equal(reads,1);assert.equal(h.state.modal.content,messages[locale].健康提醒用药配合测量建议);
  assert.equal(h.state.modal.showCancel,false);assert.equal(h.page.saving,false);
  assert.equal(h.state.scheduled[0].enabled,true);
  assert.equal(JSON.parse(h.state.rows[0].data).reminders[0].name,messages[locale].健康提醒服用药物);
  assert.ok(h.state.requests.filter(r=>r.method==='POST').every(r=>r.data.dataType==='MedicationReminder'));
});

test('BP suggestion checks effective settings and does not mistake failed reads for an unset reminder',async()=>{
  for(const [enabled,bp,expected,fail] of [
    [true,{enabled:false,reminders:[]},true,false],
    [true,{enabled:false,reminders:[{enabled:true}]},true,false],
    [true,{enabled:true,reminders:[{enabled:false}]},true,false],
    [true,{enabled:true,reminders:[{enabled:true}]},false,false],
    [false,{enabled:false,reminders:[]},false,false],
    [true,null,false,true]
  ]){
    const h=setup();let reads=0;
    const store={isCurrent:()=>true,loadBloodPressure:async()=>{reads++;if(fail)throw Error('Offline');return bp}};
    const shown=await h.page.showBloodPressureSuggestion([{...sample(),enabled}],store,h.page.$url_APP_IP);
    assert.equal(shown,expected);assert.equal(!!h.state.modal,expected);assert.equal(reads,enabled?1:0);
    assert.equal(h.state.posts,0);
  }
});

for(const change of ['account','server','leave'])test('BP advice cannot appear after '+change+' while its read is pending',async()=>{
  const h=setup();let finish,current=true;
  const store={isCurrent:()=>current,loadBloodPressure:()=>new Promise(resolve=>{finish=resolve})};
  const pending=h.page.showBloodPressureSuggestion([sample()],store,h.page.$url_APP_IP);
  if(change==='account')current=false;
  if(change==='server')h.page.$url_APP_IP='https://other.invalid';
  if(change==='leave')h.page._disposed=true;
  finish({enabled:false,reminders:[]});assert.equal(await pending,false);assert.equal(h.state.modal,undefined);
});

test('iOS capacity and sound permission warnings preserve server saves and explain the required action', async () => {
  for (const [status, error, hint] of [
    [{ios:true,limitExceeded:true,schedulingFailed:true}, 'LIMIT', '吃药提醒iOS数量提示'],
    [{ios:true,soundDisabled:true}, '', '吃药提醒iOS声音提示'],
    [{ios:true,notifications:false}, 'PERMISSION', '吃药提醒通知权限提示']
  ]) {
    const h=setup(); await h.page.loadReminders(); h.page.reminders=[sample()];
    h.state.notificationStatus=status; h.state.scheduleError=error;
    await h.page.saveReminders();
    assert.equal(h.state.posts,1); assert.equal(h.page.notificationHint,hint);
    assert.equal(h.state.toasts.at(-1).title,'吃药提醒已保存待开启');
    assert.equal(JSON.parse(h.state.rows[0].data).reminders.length,1);
  }
});

test('superseded iOS sync does not mark the newer notification schedule as failed', async () => {
  const h=setup(); await h.page.loadReminders(); h.page.reminders=[sample()];
  h.state.scheduleError='SUPERSEDED';
  await h.page.scheduleNotifications(h.page.reminders,{});
  assert.equal(h.page.notificationSyncFailed,false);
});

test('audible Android reminders with silent channels or zero volume show a warning and open the affected settings', async () => {
  for (const kind of ['sound', 'audio']) {
    const h=setup(); await h.page.loadReminders(); h.page.reminders=[{...sample(),sound:'alarm'}];
    h.state.notificationStatus={soundDisabled:true,soundDisabledSound:'alarm',soundSettingsKind:kind};
    await h.page.updateNotificationStatus();
    assert.equal(h.page.notificationHint,'健康提醒Android声音提示');
    const opened=[];h.page.openNotificationSettings=(...args)=>opened.push(args);
    h.page.openNotificationIssueSettings();
    assert.deepEqual(opened,[[kind,'alarm']]);
    h.state.notificationStatus={soundDisabled:false};await h.page.updateNotificationStatus();
    assert.equal(h.page.notificationHint,'');
    assert.equal(h.state.posts,0,'checking sound must not rewrite saved reminders');
  }
});

test('notification and alarm permissions retain priority over sound warnings, while iOS opens app settings',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];
  const opened=[];h.page.openNotificationSettings=(...args)=>opened.push(args);
  for(const [status,expected] of [
    [{notifications:false,soundDisabled:true},['notifications']],
    [{exact:false,soundDisabled:true},['exact']],
    [{blockedSound:'alarm',soundDisabled:true},['sound','alarm']],
    [{ios:true,soundDisabled:true},['notifications',undefined]]
  ]){
    h.state.notificationStatus=status;await h.page.updateNotificationStatus();h.page.openNotificationIssueSettings();
    assert.deepEqual(opened.at(-1),expected);
  }
  assert.equal(h.page.notificationHint,'吃药提醒iOS声音提示');
});

test('saving edits, disabled schedules and an empty list replaces only the medication configuration', async () => {
  const h = setup();
  await h.store.save([sample()]);
  const item = sample();
  Object.assign(item, { enabled: false, name: '药品 B', times: ['23:59'], weekdays: [2] });
  await h.store.save([item]);
  assert.deepEqual(plain(await h.store.load()), [item]);
  await h.store.save([]);
  assert.deepEqual(plain(await h.store.load()), []);
  assert.equal(h.state.rows.length, 1);
});

test('invalid fields never reach the save endpoint', async () => {
  const h = setup();
  for (const change of [{ name: '' }, { name: '   ' }, { times: [] }, { times: ['24:00'] },
    { times: ['08:60'] }, { times: ['08:00', '08:00'] }, { weekdays: [] }, { weekdays: [0] },
    { weekdays: [1, 1] }, { enabled: 'false' }, { note: 'x'.repeat(201) }]) {
    await assert.rejects(h.store.save([{ ...sample(), ...change }]));
  }
  await assert.rejects(h.store.save([sample(), sample()]));
  assert.equal(h.state.posts, 0);
});

test('existing medication reminders and times survive loading and saving without truncation', async () => {
  const h = setup();
  const legacy = [
    { ...sample(), times: ['20:30', '08:00'] },
    { ...sample(), id: 'med-2', name: '旧名称', times: ['09:00'] }
  ];
  h.state.rows = [{ dataType: 'MedicationReminder', data: JSON.stringify({ version: 1, reminders: legacy }) }];
  await h.page.loadReminders();
  assert.equal(h.page.loadError, false);
  assert.equal(h.page.reminders.length, 2);
  assert.equal(h.page.reminders[0].id, 'med-1');
  assert.equal(h.page.reminders[0].name, legacy[0].name);
  assert.deepEqual(plain(h.page.reminders[0].times), ['08:00', '20:30']);
  assert.equal(h.state.posts, 0);
  assert.deepEqual(JSON.parse(h.state.rows[0].data).reminders, legacy);
  await h.page.saveReminders();
  const saved = JSON.parse(h.state.rows[0].data).reminders;
  assert.equal(saved.length, 2);
  assert.equal(saved[0].name, '服用降压药');
  assert.deepEqual(saved[0].times, ['08:00', '20:30']);
  assert.equal(saved[1].id, 'med-2');
  assert.deepEqual(saved[1].times, ['09:00']);
});

test('multi-reminder handlers support the medication editor controls', async () => {
  const h = setup();
  await h.page.loadReminders();
  h.page.addReminder();h.page.addTime(0);
  h.page.setTime(0,1,{detail:{value:[20,0]}});
  h.page.setTime(1,0,{detail:{value:[9,30]}});
  await h.page.saveReminders();
  const saved=JSON.parse(h.state.rows[0].data).reminders;
  assert.equal(saved.length,2);
  assert.deepEqual(saved[0].times,['08:00','20:00']);
  assert.deepEqual(saved[1].times,['09:30']);
});

test('an empty account retry creates one disabled draft without arming or saving it', async () => {
  const h = setup();
  h.state.failGet = true;
  await h.page.loadReminders();
  assert.equal(h.page.loaded, false);
  h.state.failGet = false;
  await h.page.loadReminders();
  assert.equal(h.page.reminders.length, 1);
  assert.equal(h.page.reminders[0].enabled, false);
  assert.equal(h.page.reminders[0].name, '服用降压药');
  assert.equal(h.state.posts, 0);
  assert.deepEqual(h.state.scheduled, []);
});

test('failed, malformed or unrelated server reads cannot become an editable empty configuration', async () => {
  for (const response of [{ code: 500 }, { code: 200, rows: null }, { code: 200, rows: [{ data: 'bad' }] },
    { code: 200, rows: [{ dataType: 'BPReaderFirstScan', data: '{firstScanAt:1}' }] },
    { code: 200, rows: [{ data: '{"version":2,"reminders":[]}' }] }]) {
    const h = setup();
    h.state.readResponse = response;
    await h.page.loadReminders();
    assert.equal(h.page.loaded, false);
    assert.equal(h.page.loadError, true);
    await h.page.saveReminders();
    assert.equal(h.state.posts, 0);
  }
});

test('a failed initial load can be retried without dropping server records', async () => {
  const h = setup();
  await h.store.save([sample()]);
  h.state.failGet = true;
  await h.page.loadReminders();
  assert.equal(h.page.loadError, true);
  h.state.failGet = false;
  await h.page.loadReminders();
  assert.equal(h.page.loaded, true);
  assert.equal(h.page.loadError, false);
  assert.equal(h.page.reminders[0].name, sample().name);
});

test('page creates schedules, edits times/days, saves and reloads the server result', async () => {
  const h = setup();
  await h.page.loadReminders();
  assert.equal(h.page.reminders.length, 1);
  assert.equal(h.page.reminders[0].enabled, false);
  h.page.reminders[0].name = '  我的药品  ';
  assert.equal(h.page.reminders[0].times.length, 1);
  h.page.setTime(0, 0, { detail: { value: [20,30] } });
  h.page.setTime(0, 1, { detail: { value: [8,0] } });
  h.page.toggleDay(0, 7);
  h.page.setEnabled(0, { detail: { value: false } });
  await h.page.saveReminders();
  assert.equal(h.state.toasts.at(-1).title, '保存成功');
  h.page.reminders = [];
  await h.page.loadReminders();
  assert.equal(h.page.reminders[0].name, '服用降压药');
  assert.equal(h.page.reminders[0].enabled, false);
  assert.deepEqual(plain(h.page.reminders[0].times), ['20:30']);
  assert.deepEqual(plain(h.page.reminders[0].weekdays), [1, 2, 3, 4, 5, 6]);
  h.page.setEnabled(0, { detail: { value: true } });
  await h.page.saveReminders();
  await h.page.loadReminders();
  assert.equal(h.page.reminders.length, 1);
  assert.equal(h.page.reminders[0].enabled, true);
  assert.equal(JSON.parse(h.state.rows[0].data).reminders[0].name, '服用降压药');
});

test('time selection keeps both columns and rejects the reported hour-only value', async () => {
  const h=setup(); await h.page.loadReminders(); h.page.reminders=[sample()];
  h.page.setTime(0,0,{detail:{value:[2,30]}});
  assert.equal(h.page.reminders[0].times[0],'02:30');
  h.page.setTime(0,0,{detail:{value:[2]}});
  assert.equal(h.page.reminders[0].times[0],'02:30','missing minutes must not overwrite a valid time');
  assert.equal(h.state.toasts.at(-1).title,'吃药提醒检查时间');
  await h.page.saveReminders(); await h.page.loadReminders();
  assert.deepEqual(plain(h.page.reminders[0].times),['02:30']);
});

test('confirming midnight replaces 08:00 and survives save, notification sync and reopening', async () => {
  const h=setup(); await h.page.loadReminders(); h.page.addReminder();
  h.page.reminders[0].name='午夜提醒';
  assert.deepEqual(plain(h.page.timePickerValue(h.page.reminders[0].times[0])),[8,0]);
  h.page.setTime(0,0,{detail:{value:[0,0]}});
  assert.equal(h.page.reminders[0].times[0],'00:00');
  assert.deepEqual(plain(h.page.timePickerValue('00:00')),[0,0]);
  await h.page.saveReminders();
  assert.deepEqual(h.state.scheduled[0].times,['00:00']);
  await h.page.loadReminders();
  assert.deepEqual(plain(h.page.reminders[0].times),['00:00']);
  for(const time of [[0,5],[23,59]]) {
    h.page.setTime(0,0,{detail:{value:time}});
    assert.equal(h.page.reminders[0].times[0],time.map(n=>String(n).padStart(2,'0')).join(':'));
  }
});

test('invalid forms and server failures retain unsaved edits and do not claim success', async () => {
  for (const failure of ['validation', 'network', 'business']) {
    const h = setup();
    await h.page.loadReminders();
    h.page.addReminder();
    if (failure === 'validation') h.page.reminders[0].weekdays = [];
    h.state.failPost = failure === 'network';
    if (failure === 'business') h.state.saveResponse = { code: 500 };
    const draft = plain(h.page.reminders);
    await h.page.saveReminders();
    assert.deepEqual(plain(h.page.reminders), draft);
    assert.equal(h.page.saving, false);
    assert.ok(h.state.toasts.every(toast => toast.title !== '保存成功'));
    if (failure === 'validation') assert.equal(h.state.posts, 0);
  }
});

test('rapid save taps send once and editing is locked until completion', async () => {
  const h = setup();
  await h.page.loadReminders();
  h.page.reminders = [sample()];
  let finish;
  h.state.waitPost = new Promise(resolve => { finish = resolve; });
  const pending = h.page.saveReminders();
  await h.page.saveReminders();
  h.page.addReminder();
  h.page.addTime(0);
  h.page.toggleDay(0, 1);
  assert.deepEqual(h.page.reminders, [sample()]);
  await flush(); // savePlan reads the previous version before its atomic write.
  assert.equal(h.state.posts, 1);
  finish();
  await pending;
  assert.equal(h.page.saving, false);
});

test('account changes reject stale loads and prevent writes with previous credentials', async () => {
  const h = setup();
  let finish;
  h.state.waitGet = new Promise(resolve => { finish = resolve; });
  const pending = h.page.loadReminders();
  h.storage.set('userid', 'user-2');
  h.storage.set('token', 'token-2');
  finish();
  await pending;
  assert.equal(h.page.loaded, false);
  await assert.rejects(h.store.save([sample()]));
  assert.equal(h.state.posts, 0);
});

test('a late save after leaving, account switching or server switching cannot update the page', async () => {
  for (const change of ['leave', 'account', 'server']) {
    const h = setup();
    await h.page.loadReminders();
    h.page.reminders = [sample()];
    let finish;
    h.state.waitPost = new Promise(resolve => { finish = resolve; });
    const pending = h.page.saveReminders();
    if (change === 'leave') h.component.onUnload.call(h.page);
    if (change === 'account') h.storage.set('userid', 'user-2');
    if (change === 'server') h.page.$url_APP_IP = 'https://other.invalid';
    finish();
    await pending;
    assert.equal(h.state.toasts.length, 0);
    assert.deepEqual(h.page.reminders, [sample()]);
  }
});

test('a changed server cannot receive a save and logged-out visits issue no requests', async () => {
  const h = setup();
  await h.page.loadReminders();
  h.page.$url_APP_IP = 'https://other.invalid';
  await h.page.saveReminders();
  assert.equal(h.state.posts, 0);
  h.storage.delete('token');
  h.component.onLoad.call(h.page);
  await flush();
  assert.equal(h.state.gets, 1);
  assert.deepEqual(h.state.redirects, ['/pages/login/login_land']);
});
