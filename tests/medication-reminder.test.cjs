const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const sample = () => ({ id: 'med-1', name: '药品 A', dose: '按自己的处方', note: '', enabled: true, sound: 'system',
  times: ['08:00'], weekdays: [7, 1, 3] });
const bpSample = (time = '07:30', enabled = true) => ({ id: 'bp-1', enabled, times: [time], weekdays: [1,2,3,4,5,6,7], sound: 'system' });
const flush = () => new Promise(resolve => setImmediate(resolve));
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
const reminderText = vm.runInNewContext(read('pages/tabBar/main/Reminders/api/healthReminderText.js').replace(/\bexport /g, '') + '\nhealthReminderText');

function setup(runtime = {}) {
  const storage = new Map([['token', 'token-1'], ['userid', 'user-1']]);
  const state = { requests: [], toasts: [], redirects: [], rows: [], gets: 0, posts: 0, devices: [], deviceQueries: 0, bpRefreshes: 0, bindingRevision: 0 };
  const uni = {
	$emit() {},
    getStorageSync: key => storage.get(key) || '',
    setNavigationBarTitle() {},
    redirectTo: options => state.redirects.push(options.url),
    navigateTo: options => state.redirects.push(options.url),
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
    if (url.endsWith('/queryDevices')) {
      state.deviceQueries++;
      if (state.waitDevices) await state.waitDevices;
      if (state.failDevices) throw Error('device query failed');
      return {code:200,rows:state.devices};
    }
    state.posts++;
    state.requests.push({ method: 'POST', url, data: plain(data), headers: plain(headers) });
    if (state.waitPost) await state.waitPost;
    if (state.failPost) throw new Error('offline');
    if (state.saveResponse) return state.saveResponse;
    state.rows = [{ dataType: data.dataType, data: data.data }];
    return { code: 200 };
  }
const context = vm.createContext({ uni, console, Date, module: { exports: {} }, HealthProfileDialog: {}, MedicationDrugFields: {}, MedicationTargetFields: {},
	ReminderIcon: {}, MedicationEffectReport: {}, BloodPressureReminderSettings: {}, HealthReminderHistory: {}, healthReminderDashboard: {}, HEALTH_REMINDERS_CHANGED: 'HEALTH_REMINDERS_CHANGED',
    medicationNotificationAccount: page => ({ scope: page.$url_APP_IP + ':' + storage.get('userid'), token: storage.get('token') }),
    medicationNotificationStatus: async () => ({ available: true, healthActions: true, notifications: true, exact: true, ...state.notificationStatus }),
    applyMedicationNotifications: async (page, reminders) => {
      if (state.scheduleError) throw Object.assign(new Error('native failure'),{code:state.scheduleError});
      state.scheduled = plain(reminders);
    },
    openMedicationNotificationSettings: async () => {}, previewMedicationSound: async () => {}, ...runtime
  });
  Object.assign(context, {
    getDeviceBindingContext:()=>({scope:storage.get('token'),revision:state.bindingRevision}),
    setBloodPressureReminderKeepAlive:value=>{state.bpKeepAlive=plain(value)},
    refreshHealthReminderRuntime:async()=>{state.bpRefreshes++;if(state.waitBPRefresh)await state.waitBPRefresh;if(state.failBPRefresh)throw Error('native BP sync failed')}
  });
  for (const file of ['pages/api/bpReaderDevice.js','pages/tabBar/main/Reminders/api/bpReminderMeasurement.js',
    'pages/tabBar/main/Reminders/api/bloodPressureReminder.js','pages/tabBar/main/Reminders/api/medicationBloodPressure.js']) {
    vm.runInContext(read(file).replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,''),context);
  }
  vm.runInContext(read('pages/api/unitls/timezone.js').replace(/\bexport /g, ''), context);
  vm.runInContext(read('pages/tabBar/main/Reminders/api/medicationReminder.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '') +
    '\nmodule.exports = { createMedicationReminderStore, normalizeMedicationReminders };', context);
  const api = context.module.exports;
  const store = api.createMedicationReminderStore({ baseUrl: 'https://test.invalid', get, post, storage: uni });
  const script = read('pages/tabBar/main/Reminders/MedicationReminder.vue').split('<script>')[1].split('</script>')[0]
    .replace(/import[\s\S]*?from\s+['"][^'"]+['"];?/g, '').replace('export default', 'module.exports =');
  vm.runInContext(script, context);
  const component = context.module.exports;
  const page = { $url_APP_IP: 'https://test.invalid', $url_queryDevices:'/queryDevices', $get: get, $post: post, $t: key => key,
	hrt: key => key === 'take' ? '服用降压药' : key, stopHealthDashboard() {}, startHealthDashboard() {},
    $set: (target, key, value) => { target[key] = value; } };
  Object.assign(page, component.data.call(page));
  for (const [name, fn] of Object.entries(component.methods)) page[name] = fn.bind(page);
  for (const [name, fn] of Object.entries(component.computed)) Object.defineProperty(page, name, { get: () => fn.call(page) });
  return { page, component, store, api, state, storage };
}

test('report can mount after plan retrieval while native reminder synchronization continues',async()=>{
  const h=setup();let release,scheduled=false;
  h.page.scheduleNotifications=async()=>{scheduled=true;await new Promise(resolve=>release=resolve);};
  const pending=h.page.loadReminders();await flush();
  assert.equal(scheduled,true);assert.equal(h.page.loaded,true);assert.equal(h.page.loading,false);
  assert.equal(h.page._loadingReminders,true);assert.ok(h.page.takeReportPlan());
  const reads=h.state.gets;await h.page.loadReminders();assert.equal(h.state.gets,reads);
  release();await pending;assert.equal(h.page._loadingReminders,false);
});

test('the report receives a one-use saved plan isolated from unsaved reminder and target edits',async()=>{
  const h=setup();await h.store.save([sample()]);await h.page.loadReminders();
  h.page.reminders[0].times[0]='19:45';h.page.reminders[0].enabled=false;
  h.page.personalTarget={sbp:120,dbp:70};
  const plan=h.page.takeReportPlan();
  assert.deepEqual(plain(plan.reminders[0].times),['08:00']);assert.equal(plan.reminders[0].enabled,true);
  assert.notDeepEqual(plan.target,h.page.personalTarget);assert.equal(h.page.takeReportPlan(),null);
});

for(const cause of ['account','token','server','store','unload'])test('saved report plan is rejected after '+cause+' changes',async()=>{
  const h=setup();await h.page.loadReminders();
  if(cause==='account')h.storage.set('userid','other');
  else if(cause==='token')h.storage.set('token','other');
  else if(cause==='server')h.page.$url_APP_IP='other';
  else if(cause==='store')h.page._reminderStore={isCurrent:()=>true};
  else h.component.onUnload.call(h.page);
  assert.equal(h.page.takeReportPlan(),null);assert.equal(h.page._reportPlan,null);
});

test('personal targets save through the existing button, refresh reports, reload and clear without changing the medication schedule',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.medicationStatus='taking';h.page.analysisLoaded=true;
  h.page.createHealthStore=()=>({isCurrent:()=>true,saveAnalysis:async()=>{}});h.page.showBloodPressureSuggestion=async()=>false;
  await h.page.saveHealthSettings();const before=JSON.parse(h.state.rows[0].data),refresh=h.page.reportRefresh;
  h.page.setPersonalTarget({sbp:'135',dbp:'85',confirmed:true});await h.page.saveHealthSettings();
  const saved=JSON.parse(h.state.rows[0].data);assert.equal(saved.target.source,'doctor_advice');assert.equal(saved.target.confirmedBy,'user');
  assert.deepEqual(saved.versions,before.versions);assert.deepEqual(saved.reminders,before.reminders);assert.deepEqual(h.state.scheduled,before.reminders);
  assert.equal(h.page.reportRefresh,refresh+1);assert.equal(h.page.targetEdited,false);
  await h.page.loadReminders();assert.equal(h.page.personalTarget.sbp,135);assert.equal(h.page.personalTarget.confirmed,true);
  h.page.setPersonalTarget(null);await h.page.saveHealthSettings();assert.equal(JSON.parse(h.state.rows[0].data).target,null);
  assert.equal(h.page.personalTarget,null);assert.equal(h.page.targetEdited,false);
});

test('an unconfirmed target blocks saving with a specific message and leaves the draft available',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  let analysisWrites=0;h.page.createHealthStore=()=>({isCurrent:()=>true,saveAnalysis:async()=>analysisWrites++});
  h.page.setPersonalTarget({sbp:'135',dbp:'85',confirmed:false});await h.page.saveHealthSettings();
  assert.equal(h.state.posts,0);assert.equal(analysisWrites,0);assert.equal(h.page.targetEdited,true);assert.equal(h.page.saving,false);
  assert.ok(h.state.toasts.some(row=>row.title==='个人目标请确认'));
});

test('a failed target save keeps the previous persisted target and the unsaved edit separate',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  h.page.createHealthStore=()=>({isCurrent:()=>true,saveAnalysis:async()=>{}});h.page.showBloodPressureSuggestion=async()=>false;
  h.page.setPersonalTarget({sbp:'135',dbp:'85',confirmed:true});await h.page.saveHealthSettings();
  const saved=plain(h.state.rows),refresh=h.page.reportRefresh;h.state.failPost=true;
  h.page.setPersonalTarget({sbp:'130',dbp:'80',confirmed:true});await h.page.saveHealthSettings();
  assert.deepEqual(h.state.rows,saved);assert.equal(h.page.targetEdited,true);assert.equal(h.page.personalTarget.sbp,'130');
  assert.equal(h.page.reportRefresh,refresh);assert.equal(h.page.saving,false);
});

test('returning to medication settings retains the selected report range and still refreshes the report',()=>{
  const h=setup();h.page.viewMode='medication';let checked=0;h.page.updateNotificationStatus=()=>{checked++;};
  assert.equal(h.page.analysisSettings.days,1,'a new page still defaults to today');
  for(const days of [3,7,30,1]){
    h.page.analysisSettings.days=days;const before=h.page.reportRefresh;
    h.component.onShow.call(h.page);
    assert.equal(h.page.analysisSettings.days,days);assert.equal(h.page.reportRefresh,before+1);
  }
  assert.equal(checked,4);assert.equal(h.state.posts,0);
});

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
  let analysisSaves=0;h.page.createHealthStore=()=>({isCurrent:()=>true,saveAnalysis:async()=>{analysisSaves++},loadBloodPressure:async()=>({enabled:true,reminders:[bpSample(),{...bpSample('10:00'),id:'bp-post'}]})});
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
  },saveBloodPressure:async value=>{h.state.bpSaved=plain(value)}});
  await h.page.saveHealthSettings();
  assert.equal(reads,1);assert.equal(h.state.modal.content,messages[locale].健康提醒用药配合测量建议);
  assert.equal(h.state.modal.showCancel,false);assert.equal(h.page.saving,false);
  assert.deepEqual(h.state.bpSaved.reminders.map(row=>row.times[0]),['07:30','10:00']);
  assert.equal(h.state.bpRefreshes,1);assert.equal(h.state.deviceQueries,1);
  assert.equal(h.state.scheduled[0].enabled,true);
  assert.equal(JSON.parse(h.state.rows[0].data).reminders[0].name,sample().name);
  assert.equal(JSON.parse(h.state.rows[0].data).medicationStatus,'taking');
  assert.equal(JSON.parse(h.state.rows[0].data).reportBasis,'reminders');
  assert.ok(h.state.requests.filter(r=>r.method==='POST').every(r=>r.data.dataType==='MedicationReminder'));
});

test('BP suggestion checks effective settings and does not mistake failed reads for an unset reminder',async()=>{
  for(const [enabled,bp,expected,fail] of [
    [true,{enabled:false,reminders:[]},true,false],
    [true,{enabled:false,reminders:[bpSample()]},true,false],
    [true,{enabled:true,reminders:[bpSample('07:30',false)]},true,false],
    [true,{enabled:true,reminders:[bpSample()]},false,false],
    [false,{enabled:false,reminders:[]},false,false],
    [true,null,false,true]
  ]){
    const h=setup();let reads=0;
    const store={isCurrent:()=>true,loadBloodPressure:async()=>{reads++;if(fail)throw Error('Offline');return bp},saveBloodPressure:async value=>{h.state.bpSaved=plain(value)}};
    const shown=await h.page.showBloodPressureSuggestion([{...sample(),enabled}],store,h.page.$url_APP_IP);
    assert.equal(shown,expected);assert.equal(!!h.state.modal,expected);assert.equal(reads,1);
    assert.equal(h.state.posts,0);
    assert.equal(!!h.state.bpSaved,expected || !!(enabled && bp && bp.enabled && bp.reminders.some(row=>row.enabled)));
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

function linkedBPStore(h, initial={enabled:false,reminders:[]}) {
  let settings=plain(initial);
  const token=h.storage.get('token'),base=h.page.$url_APP_IP;
  const store={
    isCurrent:()=>token===h.storage.get('token')&&base===h.page.$url_APP_IP,
    saveAnalysis:async()=>{},
    loadBloodPressure:async()=>plain(settings),
    saveBloodPressure:async value=>{
      if(h.state.waitBPSave)await h.state.waitBPSave;
      if(h.state.failBPSave)throw Error('BP save failed');
      settings=plain(value);h.state.bpSaves=(h.state.bpSaves||0)+1;h.state.bpSaved=settings;
    }
  };
  h.page.createHealthStore=()=>store;
  return store;
}

for(const locale of ['zh-CN','en-US'])test(locale+': auto BP reminders select cuff/no-device versus watch copy, with watch taking priority',async()=>{
  for(const devices of [[],[{deviceModelId:'10005',deviceSn:'cuff'}],[{deviceModelId:'30000',deviceSn:'watch'}],
    [{deviceModelId:'10005',deviceSn:'cuff'},{deviceModelId:'30001',deviceSn:'watch6'}]]){
    const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
    h.page.$t=key=>messages[locale][key]||key;h.page.hrt=key=>reminderText(h.page,key);h.state.devices=devices;
    linkedBPStore(h);await h.page.saveHealthSettings();
    const key=devices.some(row=>['30000','30001'].includes(row.deviceModelId))?'健康提醒用药手表测量建议':'健康提醒用药配合测量建议';
    assert.equal(h.state.modal.content,messages[locale][key]);assert.equal(h.state.bpSaves,1);assert.equal(h.state.bpRefreshes,1);
    assert.equal(h.state.posts,1);assert.deepEqual(h.state.scheduled[0].times,['08:00']);
    assert.deepEqual(h.state.bpSaved.reminders.map(row=>[row.times[0],row.weekdays]),[['07:30',[1,3,7]],['10:00',[1,3,7]]]);
    h.state.modal=undefined;await h.page.saveHealthSettings();
    assert.equal(h.state.modal,undefined);assert.equal(h.state.bpSaves,1,'repeated save must not duplicate BP reminders');
    h.page.reminders[0].times=['09:00'];await h.page.saveHealthSettings();
    assert.equal(h.state.modal,undefined);assert.equal(h.state.bpSaves,2);
    assert.deepEqual(h.state.bpSaved.reminders.map(row=>row.times[0]),['08:30','11:00']);
  }
});

test('saving 08:00 to 08:03 moves automatic BP, preserves manual rows and refreshes scheduling once',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  const manual={...bpSample('18:00'),id:'manual-evening'},store=linkedBPStore(h,{enabled:true,reminders:[manual]});
  await h.page.saveHealthSettings();
  assert.deepEqual(h.state.bpSaved.reminders.map(row=>row.times[0]),['18:00','07:30','10:00']);
  h.page.reminders[0].times=['08:03'];await h.page.saveHealthSettings();
  assert.deepEqual(h.state.bpSaved.reminders.map(row=>row.times[0]),['18:00','07:33','10:03']);
  assert.deepEqual(h.state.bpSaved.reminders[0],manual);
  assert.deepEqual(h.state.bpKeepAlive,h.state.bpSaved);
  assert.deepEqual(await store.loadBloodPressure(),h.state.bpSaved);
  assert.deepEqual(h.state.scheduled[0].times,['08:03']);
  assert.equal(h.state.bpSaves,2);assert.equal(h.state.bpRefreshes,2);
  assert.equal(h.state.modal,undefined);assert.equal(h.state.deviceQueries,0);
  await h.page.saveHealthSettings();
  assert.equal(h.state.bpSaves,2);assert.equal(h.state.bpRefreshes,2);
});

for(const [times,added] of [[['08:20'],['10:30']],[['09:00'],['08:00']],[['08:20','09:00'],[]],[['07:59','10:31'],['08:00','10:30']]])test('existing BP '+times.join('/')+' directly fills only missing windows without confirmation or navigation',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[{...sample(),times:['08:30']}];h.page.analysisLoaded=true;
  const original={enabled:true,reminders:times.map((time,i)=>({...bpSample(time),id:'manual-'+i}))};
  const store=linkedBPStore(h,original);
  await h.page.saveHealthSettings();
  assert.equal(h.state.posts,1);assert.deepEqual(JSON.parse(h.state.rows[0].data).reminders[0].times,['08:30']);
  assert.equal(h.state.bpSaves,added.length?1:undefined);assert.equal(h.state.bpRefreshes,added.length?1:0);
  assert.equal(h.state.deviceQueries,0);assert.equal(h.state.modal,undefined);
  const saved=await store.loadBloodPressure();
  assert.deepEqual(saved.reminders.slice(0,times.length),original.reminders);
  assert.deepEqual(saved.reminders.slice(times.length).map(row=>row.times[0]),added);
  await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,added.length?1:undefined);
  h.page.reminders=[];await h.page.saveHealthSettings();
  assert.deepEqual((await store.loadBloodPressure()).reminders,original.reminders);
  assert.deepEqual(h.state.redirects,[]);
  assert.equal(h.page.saving,false);
});

test('existing manual 08:00 BP and 08:30 medication add automatic 10:30 without duplicate pre-dose or modal',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[{...sample(),times:['08:30']}];h.page.analysisLoaded=true;
  linkedBPStore(h,{enabled:true,reminders:[bpSample('08:00')]});await h.page.saveHealthSettings();
  assert.equal(h.state.posts,1);assert.equal(h.state.modal,undefined);assert.equal(h.state.bpSaves,1);
  assert.deepEqual(h.state.bpSaved.reminders.map(row=>row.times[0]),['08:00','10:30']);
  assert.deepEqual(h.state.bpSaved.reminders[0],bpSample('08:00'));
  assert.equal(h.state.bpSaved.reminders[1].source,'medication');
  assert.equal(h.state.bpRefreshes,1);assert.equal(h.state.deviceQueries,0);
  assert.equal(h.state.toasts.at(-1).title,'保存成功');
  await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,1,'complete plan must not be rewritten');
  h.page.reminders[0].enabled=false;await h.page.saveHealthSettings();
  assert.deepEqual(h.state.bpSaved.reminders,[bpSample('08:00')]);assert.equal(h.state.bpSaved.enabled,true);
});

test('matching manual pre-dose and post-dose reminders remain entirely manual without BP writes',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[{...sample(),times:['08:30']}];h.page.analysisLoaded=true;
  const original={enabled:true,reminders:[bpSample('08:00'),{...bpSample('10:30'),id:'manual-post'}]};
  const store=linkedBPStore(h,original);await h.page.saveHealthSettings();
  assert.equal(h.state.bpSaves,undefined);assert.equal(h.state.modal,undefined);assert.equal(h.state.deviceQueries,0);
  h.page.reminders[0].enabled=false;await h.page.saveHealthSettings();
  assert.equal(h.state.bpSaves,undefined);assert.deepEqual(await store.loadBloodPressure(),original);
});

for(const master of [true,false]) for(const action of ['disable','delete']) test(action+' medication restores reused unchecked BP rows and master='+master,async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  const original={enabled:master,reminders:[bpSample('07:30',false),{...bpSample('10:00',false),id:'post'},{...bpSample('18:00'),id:'other'}]};
  linkedBPStore(h,original);await h.page.saveHealthSettings();
  assert.equal(h.state.bpSaves,1);assert.equal(h.state.bpSaved.reminders.length,3);
  assert.deepEqual(h.state.bpSaved.reminders.map(row=>row.enabled),[true,true,master]);
  await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,1);
  if(action==='delete')h.page.reminders=[];else h.page.reminders[0].enabled=false;
  await h.page.saveHealthSettings();
  assert.deepEqual(h.state.bpSaved.reminders,original.reminders);assert.equal(h.state.bpSaved.enabled,master);
  assert.equal(h.state.bpSaved.medicationRestore,undefined);assert.equal(h.state.bpRefreshes,2);
});

for(const duplicateTime of ['08:30','11:00']) test('saving medication replaces an old automatic '+duplicateTime+' duplicate with the original unchecked row',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[{...sample(),times:['09:00'],weekdays:[1,2,3,4,5,6,7]}];h.page.analysisLoaded=true;
  const original=[bpSample(duplicateTime,false),{...bpSample('12:00',false),id:'manual-noon'}];
  const generated=['08:30','11:00'].map(time=>({...bpSample(time),id:'bp-med-'+time.replace(':',''),source:'medication',medicationLinks:[{id:'med-1',weekdays:[1,2,3,4,5,6,7]}]}));
  linkedBPStore(h,{enabled:true,reminders:[...original,...generated]});
  await h.page.saveHealthSettings();
  assert.equal(h.state.bpSaves,1);assert.equal(h.state.bpRefreshes,1);
  assert.equal(h.state.bpSaved.reminders.length,3);
  assert.deepEqual(h.state.bpSaved.reminders[0],{...original[0],enabled:true});
  assert.equal(h.state.bpSaved.reminders.filter(row=>row.times[0]===duplicateTime).length,1);
  assert.equal(h.state.modal,undefined);assert.equal(h.state.deviceQueries,0);
  await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,1,'reconciled settings need no further writes');
  h.page.reminders[0].enabled=false;await h.page.saveHealthSettings();
  assert.deepEqual(h.state.bpSaved.reminders,original);assert.equal(h.state.bpSaved.enabled,false);
  assert.equal(h.state.bpSaved.medicationRestore,undefined);
});

test('matching pre-dose reminder fills only missing post-dose weekdays and preserves manual post-dose ownership',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  const original={enabled:true,reminders:[bpSample(),{...bpSample('10:00'),id:'manual-post',weekdays:[1]}]};
  linkedBPStore(h,original);await h.page.saveHealthSettings();
  assert.deepEqual(h.state.bpSaved.reminders.slice(0,2),original.reminders);
  assert.deepEqual(h.state.bpSaved.reminders[2].times,['10:00']);assert.deepEqual(h.state.bpSaved.reminders[2].weekdays,[3,7]);
  assert.equal(h.state.modal,undefined);await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,1);
});

test('matching pre-dose reminder fills the next-day post-dose slot across midnight',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[{...sample(),times:['23:30'],weekdays:[7]}];h.page.analysisLoaded=true;
  const pre={...bpSample('23:00'),weekdays:[7]};linkedBPStore(h,{enabled:true,reminders:[pre]});
  await h.page.saveHealthSettings();assert.deepEqual(h.state.bpSaved.reminders[0],pre);
  assert.deepEqual(h.state.bpSaved.reminders[1].times,['01:30']);assert.deepEqual(h.state.bpSaved.reminders[1].weekdays,[1]);
  assert.equal(h.state.modal,undefined);
});

test('failed post-dose backfill keeps manual settings and saved medication and reports the failure',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  const original={enabled:true,reminders:[bpSample()]},store=linkedBPStore(h,original);h.state.failBPSave=true;
  await h.page.saveHealthSettings();assert.equal(h.state.posts,1);assert.equal(h.state.bpSaves,undefined);
  assert.deepEqual(await store.loadBloodPressure(),original);assert.equal(h.state.modal.content,'健康提醒用药测量设置失败');
});

test('failure retry rereads manual BP edits before building missing medication times',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  const store=linkedBPStore(h,{enabled:true,reminders:[bpSample('08:20')]});h.state.failBPSave=true;
  await h.page.saveHealthSettings();h.state.failBPSave=false;
  const newer={enabled:true,reminders:[bpSample('08:20'),{...bpSample('18:45',false),id:'manual-later',sound:'alarm'}]};
  await store.saveBloodPressure(newer);await h.state.modal.success({confirm:true});
  assert.deepEqual(h.state.bpSaved.reminders.slice(0,2),newer.reminders);
  assert.deepEqual(h.state.bpSaved.reminders.slice(2).map(row=>row.times[0]),['07:30']);
  assert.equal(h.state.redirects.length,1);
});

test('direct BP backfill waits for save and prevents duplicate medication saves without navigation',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  linkedBPStore(h,{enabled:true,reminders:[bpSample('08:20')]});
  let release;h.state.waitBPSave=new Promise(resolve=>{release=resolve});
  const pending=h.page.saveHealthSettings();await flush();
  assert.equal(h.page.saving,true);assert.equal(h.state.redirects.length,0);
  await h.page.saveHealthSettings();
  assert.equal(h.state.posts,1);release();await pending;
  assert.equal(h.state.bpSaves,1);assert.equal(h.state.redirects.length,0);assert.equal(h.page.saving,false);
  assert.equal(h.state.modal,undefined);
});

for(const change of ['account','server','leave'])test('direct BP backfill guards '+change+' during BP save',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
  linkedBPStore(h,{enabled:true,reminders:[bpSample('08:20')]});
  let release;h.state.waitBPSave=new Promise(resolve=>{release=resolve});
  const pending=h.page.saveHealthSettings();await flush();
  if(change==='account')h.storage.set('token','other');
  if(change==='server')h.page.$url_APP_IP='https://other.invalid';
  if(change==='leave')h.page._disposed=true;
  release();await pending;
  assert.equal(h.state.redirects.length,0);assert.equal(h.state.bpRefreshes,change==='leave'?1:0);
});

test('failed medication or analysis saves never create BP reminders or show a success advice',async()=>{
  for(const failure of ['medication','analysis']){
    const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
    const store=linkedBPStore(h);if(failure==='medication')h.state.failPost=true;else store.saveAnalysis=async()=>{throw Error('analysis offline')};
    await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,undefined);assert.equal(h.state.modal,undefined);
  }
});

test('BP save/sync/capacity failures preserve medication save and direct to BP settings without claiming scheduled success',async()=>{
  for(const failure of ['save','sync','capacity']){
    const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
    if(failure==='save')h.state.failBPSave=true;
    if(failure==='sync')h.state.failBPRefresh=true;
    linkedBPStore(h,failure==='capacity'?{enabled:false,reminders:Array.from({length:8},(_,i)=>({...bpSample(String(i).padStart(2,'0')+':00',false),id:'old'+i}))}:undefined);
    await h.page.saveHealthSettings();
    assert.equal(h.state.posts,1);assert.equal(h.state.modal.content,'健康提醒用药测量设置失败');assert.equal(h.state.deviceQueries,0);
    assert.equal(h.state.bpSaves,failure==='sync'?1:undefined);assert.equal(h.page.saving,false);
    await h.state.modal.success({confirm:true});assert.equal(h.state.redirects.length,1);
  }
});

for(const change of ['account','server','leave','binding'])test('late device query after '+change+' cannot show stale advice',async()=>{
  const h=setup();let release;h.state.waitDevices=new Promise(resolve=>{release=resolve});
  const pending=h.page.showBloodPressureSuggestion([sample()],linkedBPStore(h),h.page.$url_APP_IP);await flush();
  assert.equal(h.state.deviceQueries,1);
  if(change==='account')h.storage.set('token','other');
  if(change==='server')h.page.$url_APP_IP='https://other.invalid';
  if(change==='leave')h.page._disposed=true;
  if(change==='binding')h.state.bindingRevision++;
  release();assert.equal(await pending,false);assert.equal(h.state.modal,undefined);
});

test('leaving during successful BP save still synchronizes saved reminders, without a modal',async()=>{
  const h=setup();let release;h.state.waitBPSave=new Promise(resolve=>{release=resolve});
  const pending=h.page.showBloodPressureSuggestion([sample()],linkedBPStore(h),h.page.$url_APP_IP);await flush();
  h.page._disposed=true;release();assert.equal(await pending,false);
  assert.equal(h.state.bpSaves,1);assert.equal(h.state.bpRefreshes,1);assert.equal(h.state.modal,undefined);
});

test('an old failure dialog cannot navigate after account/server/page changes or a later save',async()=>{
  for(const change of ['account','server','leave','save']){
    const h=setup(),store=linkedBPStore(h,{enabled:true,reminders:[bpSample('08:20')]});
    h.state.failBPSave=true;
    await h.page.showBloodPressureSuggestion([sample()],store,h.page.$url_APP_IP);const modal=h.state.modal;
    if(change==='account')h.storage.set('token','other');
    if(change==='server')h.page.$url_APP_IP='https://other.invalid';
    if(change==='leave')h.page._disposed=true;
    if(change==='save')await h.page.showBloodPressureSuggestion([],store,h.page.$url_APP_IP);
    modal.success({confirm:true});assert.equal(h.state.redirects.length,0);
  }
});

test('device query failure uses the general measurement reminder after BP scheduling succeeds',async()=>{
  const h=setup();h.state.failDevices=true;
  assert.equal(await h.page.showBloodPressureSuggestion([sample()],linkedBPStore(h),h.page.$url_APP_IP),true);
  assert.equal(h.state.bpSaves,1);assert.equal(h.state.modal.content,'medicationBPAdvice');
});

test('unsupported native module or blocked BP permissions cannot claim successful watch scheduling',async()=>{
  for(const status of [{healthActions:false},{notifications:false},{exact:false},{bpBlocked:true}]){
    const h=setup();h.state.notificationStatus=status;h.state.devices=[{deviceModelId:'30000',deviceSn:'watch'}];
    await h.page.showBloodPressureSuggestion([sample()],linkedBPStore(h),h.page.$url_APP_IP);
    assert.equal(h.state.bpSaves,1);assert.equal(h.state.modal.content,'健康提醒用药测量设置失败');assert.equal(h.state.deviceQueries,0);
  }
});

test('rapid save taps during BP synchronization cannot duplicate either saved plan',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;linkedBPStore(h);
  let release;h.state.waitBPRefresh=new Promise(resolve=>{release=resolve});
  const pending=h.page.saveHealthSettings();await flush();assert.equal(h.page.saving,true);assert.equal(h.state.bpRefreshes,1);
  await h.page.saveHealthSettings();assert.equal(h.state.posts,1);assert.equal(h.state.bpSaves,1);
  release();await pending;assert.equal(h.page.saving,false);assert.equal(h.state.modal.showCancel,false);
});

test('account/server changes during BP save cannot sync the old plan or show advice',async()=>{
  for(const change of ['account','server']){
    const h=setup();let release;h.state.waitBPSave=new Promise(resolve=>{release=resolve});
    const pending=h.page.showBloodPressureSuggestion([sample()],linkedBPStore(h),h.page.$url_APP_IP);await flush();
    if(change==='account')h.storage.set('token','other');else h.page.$url_APP_IP='https://other.invalid';
    release();assert.equal(await pending,false);assert.equal(h.state.bpRefreshes,0);assert.equal(h.state.modal,undefined);
  }
});

for(const action of ['disable','delete'])test(action+' medication saves and cancels its auto BP reminders, without querying devices or showing advice',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;linkedBPStore(h);
  await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,1);h.state.modal=undefined;
  if(action==='disable')h.page.reminders[0].enabled=false;else h.page.reminders=[];
  await h.page.saveHealthSettings();
  assert.equal(h.state.bpSaves,2);assert.equal(h.state.bpSaved.enabled,false);
  assert.deepEqual(h.state.bpSaved.reminders,[]);assert.equal(h.state.bpKeepAlive.enabled,false);
  assert.equal(h.state.bpRefreshes,2);assert.equal(h.state.deviceQueries,1);assert.equal(h.state.modal,undefined);
  await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,2);
});

test('disabling medication never rewrites manually enabled BP reminders',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[{...sample(),enabled:false}];h.page.analysisLoaded=true;
  linkedBPStore(h,{enabled:true,reminders:[bpSample(),{...bpSample('10:00'),id:'bp-med-1000',source:'manual'}]});
  await h.page.saveHealthSettings();assert.equal(h.state.bpSaves,undefined);assert.equal(h.state.bpRefreshes,0);
  assert.equal(h.state.posts,1);assert.equal(h.state.modal,undefined);
});

test('analysis save failure or page exit does not leave previously generated BP reminders running',async()=>{
  for(const cause of ['analysis','leave']){
    const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;
    const store=linkedBPStore(h);await h.page.saveHealthSettings();h.state.modal=undefined;h.page.reminders[0].enabled=false;
    if(cause==='analysis')store.saveAnalysis=async()=>{throw Error('offline')};
    else store.saveAnalysis=async()=>{h.page._disposed=true};
    await h.page.saveHealthSettings();
    assert.equal(h.state.bpSaved.enabled,false);assert.equal(h.state.bpRefreshes,2);assert.equal(h.state.modal,undefined);
  }
});

test('failed automatic BP cancellation is reported without undoing medication disable or inventing success',async()=>{
  const h=setup();await h.page.loadReminders();h.page.reminders=[sample()];h.page.analysisLoaded=true;linkedBPStore(h);
  await h.page.saveHealthSettings();h.state.failBPSave=true;h.page.reminders[0].enabled=false;
  await h.page.saveHealthSettings();
  assert.equal(JSON.parse(h.state.rows[0].data).reminders[0].enabled,false);
  assert.equal(h.state.bpSaved.enabled,true);assert.equal(h.state.modal.content,'健康提醒用药测量设置失败');
  assert.equal(h.state.bpRefreshes,1);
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
  assert.equal(saved[0].name, legacy[0].name);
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
  assert.equal(h.page.reminders[0].name, '我的药品');
  assert.equal(h.page.reminders[0].enabled, false);
  assert.deepEqual(plain(h.page.reminders[0].times), ['20:30']);
  assert.deepEqual(plain(h.page.reminders[0].weekdays), [1, 2, 3, 4, 5, 6]);
  h.page.setEnabled(0, { detail: { value: true } });
  await h.page.saveReminders();
  await h.page.loadReminders();
  assert.equal(h.page.reminders.length, 1);
  assert.equal(h.page.reminders[0].enabled, true);
  assert.equal(JSON.parse(h.state.rows[0].data).reminders[0].name, '我的药品');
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
