const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const imports = /^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm;
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
const now = new Date(2026, 10, 11, 8).getTime();
const one = { deviceModelId: '30000', deviceSn: 'BPW1-SN', mac: 'AA:BB:CC:DD:EE:01' };
const six = { deviceModelId: '30001', deviceSn: 'BPW6-SN', mac: 'AA:BB:CC:DD:EE:06' };
const cuff = { deviceModelId: '10005', deviceSn: 'cuff', mac: '' };
const event = extra => ({ id: 'native-event', kind: 'bp', action: 'reminded', at: now, scheduledAt: now, date: '2026-11-11', time: '08:00', itemIds: ['bp8'], ...extra });
function setup(rows = [], language = 'zh-CN') {
  let bound = rows, revision = 0, owner = { baseUrl: 'https://test.invalid', userId: 'u1', token: 't1' }, active = true;
  const memory = new Map(), modals = [], toasts = [], writes = [], requests = [], callbacks = {};
  const dashboard = { bp: [{id:'bp8',enabled:true,times:['08:00'],weekdays:[1,2,3,4,5,6,7]}], checks: {bp:{}} };
  const host = {devicetype:10001, acktypes:0,acktypes6:0,deviceIdwatch:'',deviceIdwatch6:'',bpw1CardHrOnly:true,bpw1AwaitingBpHrPair:false,xueya_xinlv:false,
    isEmotionMeasureBusySession:()=>false,shouldDeferBleReconnectForPpg:()=>false,toArrayBuffer:hex=>Uint8Array.from(Buffer.from(hex,'hex')).buffer,
    markBpw1LiveBpMeasureStarted:()=>{host.marked=(host.marked||0)+1;}};
  const uni = {getStorageSync:k=>memory.get(k),setStorageSync:(k,v)=>memory.set(k,v),removeStorageSync:k=>memory.delete(k),
    showModal:args=>{modals.push(args); if(callbacks.modal)callbacks.modal(args);else args.success({confirm:true});},showToast:args=>toasts.push(args),
    getConnectedBluetoothDevices:args=>callbacks.connected ? callbacks.connected(args) : args.success({devices:[host.deviceIdwatch,host.deviceIdwatch6].filter(Boolean).map(deviceId=>({deviceId}))}),
    writeBLECharacteristicValue:args=>{writes.push(args);if(callbacks.write)callbacks.write(args);else args.success({});}};
  const page = {$t:key=>messages[language][key]||key,$url_queryDevices:'/prod-api/device_app/queryDevices',
    $post:async(url,data,headers)=>{requests.push({url,data,headers});if(callbacks.query)return callbacks.query();return {code:200,rows:bound};}};
  const context = vm.createContext({uni,console,setTimeout,clearTimeout,Date:class extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}},
    getDeviceBindingContext:()=>({scope:owner.token,revision}),excludeBPReaderDevices:rows=>rows.filter(row=>!/^10005[0-9]+CARM$/.test(row.deviceSn)),
    localReminderDate:date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')});
  vm.runInContext(read('pages/api/bpReminderMeasurement.js').replace(imports,'').replace(/\bexport /g,''),context);
  const api=vm.runInContext('({createBPReminderPrompts,setBPReminderMeasurementHost,startBPReminderWatch,selectBPReminderDevice})',context);
  api.setBPReminderMeasurementHost(host);
  const prompts=api.createBPReminderPrompts(page,{account:()=>owner,isActive:()=>active,store:()=>{
    const captured=owner;return {isCurrent:()=>owner===captured,dashboard:async()=>{if(callbacks.dashboard)return callbacks.dashboard();return dashboard;}};
  }});
  const connect=watch=>{const isSix=watch.deviceModelId==='30001';memory.set(isSix?'BPW6deviceSn':'BPW1deviceSn',watch.deviceSn);host[isSix?'acktypes6':'acktypes']=1;host[isSix?'deviceIdwatch6':'deviceIdwatch']=watch.mac;};
  return {...api,prompts,host,uni,memory,modals,toasts,writes,requests,callbacks,dashboard,connect,rows:value=>{bound=value;},unbind:()=>{revision++;bound=[];},logout:()=>{owner={...owner,token:'t2'};},background:()=>{active=false;}};
}

test('device selection excludes virtual BP records, scales and unrelated devices; watches outrank cuffs',()=>{
  const h=setup();
  for(const rows of [[],[{deviceModelId:'10005',deviceSn:'100051234CARM'}],[{deviceModelId:'20000'}]])assert.equal(h.selectBPReminderDevice(rows).kind,'none');
  for(const id of ['10000','10001','100010','10002','10003','10004','10005','10006'])assert.equal(h.selectBPReminderDevice([{...cuff,deviceModelId:id}]).kind,'cuff');
  assert.equal(h.selectBPReminderDevice([cuff,one]).watch.deviceSn,one.deviceSn);
  h.connect(six);assert.equal(h.selectBPReminderDevice([one,cuff,six]).watch.deviceSn,six.deviceSn);
});

for(const locale of ['zh-CN','en-US'])test('no-device and cuff prompts and native notification text use language.js: '+locale,async()=>{
  for(const [rows,key] of [[[],'健康提醒血压到点提示'],[[cuff],'健康提醒血压计通知']]){
    const h=setup(rows,locale);await h.prompts.receive([event()]);
    assert.equal(h.modals.length,1);assert.equal(h.modals[0].showCancel,false);assert.equal(h.modals[0].content,messages[locale][key]);assert.equal(h.writes.length,0);
    const native=await h.prompts.decorate([{enabled:true,name:'Measure BP'}]);assert.equal(native[0].notificationBody,messages[locale][key]);
  }
});

for(const watch of [one,six])test(watch.deviceSn+' confirms then sends its exact bound BP command, leaving selected cuff unchanged',async()=>{
  const h=setup([cuff,watch]);h.connect(watch);
  h.callbacks.modal=args=>{assert.equal(h.writes.length,0);assert.equal(args.showCancel,true);assert.match(args.content,/是否使用绑定的手表/);args.success({confirm:true});};
  await h.prompts.receive([event()]);assert.equal(h.writes.length,1);assert.equal(h.requests.length,2,'recheck binding after confirmation');
  const command=h.writes[0],isSix=watch===six;
  assert.equal(command.deviceId,watch.mac);assert.equal(command.serviceId,isSix?'6E40FFF0-B5A3-F393-E0A9-E50E24DCCA9E':'81EEA001-E735-49EC-8A11-7E32CAE1E14E');
  assert.equal(command.characteristicId,isSix?'6E400002-B5A3-F393-E0A9-E50E24DCCA9E':'81EEA003-E735-49EC-8A11-7E32CAE1E14E');
  assert.equal(Buffer.from(command.value).toString('hex'),isSix?'32000000000000000000000000000032':'e00006f4060105000101');
  assert.equal(command.writeType,'writeNoResponse');assert.equal(h.host.devicetype,10001);assert.equal(h.host.marked||0,isSix?0:1);
  assert.deepEqual(h.dashboard.checks.bp,{},'command success is not a completed blood pressure measurement');
});

test('iOS bound peripheral UUID is used unchanged and stale UUID cannot receive the command',async()=>{
  const watch={...six,mac:'00112233-4455-6677-8899-AABBCCDDEEFF'},h=setup([watch]);h.connect(watch);
  await h.prompts.receive([event()]);assert.equal(h.writes[0].deviceId,watch.mac);
  const stale=setup([watch]);stale.connect({...watch,mac:'OTHER-UUID'});await stale.prompts.receive([event()]);assert.equal(stale.writes.length,0);
});

test('cancel, disconnected watch, mismatched SN/MAC and busy measurement never send a command or alter pairing flags',async()=>{
  for(const mode of ['cancel','disconnected','sn','mac','busy','gatt']){
    const h=setup([one]);h.connect(one);
    if(mode==='cancel')h.callbacks.modal=args=>args.success({confirm:false});
    if(mode==='disconnected')h.host.acktypes=0;
    if(mode==='sn')h.memory.set('BPW1deviceSn','another-watch');
    if(mode==='mac')h.host.deviceIdwatch='AA:00:00:00:00:00';
    if(mode==='busy')h.host.isEmotionMeasureBusySession=()=>true;
    if(mode==='gatt')h.callbacks.connected=args=>args.success({devices:[]});
    await h.prompts.receive([event()]);assert.equal(h.writes.length,0,mode);assert.equal(h.host.bpw1CardHrOnly,true);assert.equal(h.host.bpw1AwaitingBpHrPair,false);
  }
});

test('account changes, unbinding and server-side removal while confirmation is open cannot target an old watch',async()=>{
  for(const mode of ['account','unbind','server']){
    const h=setup([one]);h.connect(one);h.callbacks.modal=args=>{if(mode==='account')h.logout();if(mode==='unbind')h.unbind();if(mode==='server')h.rows([]);args.success({confirm:true});};
    await h.prompts.receive([event()]);assert.equal(h.writes.length,0,mode);
  }
});

test('binding change during the OS connection check aborts immediately before writing',async()=>{
  const h=setup([six]);h.connect(six);h.callbacks.connected=args=>{h.unbind();args.success({devices:[{deviceId:six.mac}]});};
  await h.prompts.receive([event()]);assert.equal(h.writes.length,0);
});

test('failed BLE writes restore BPW1 pairing flags and report failure',async()=>{
  const h=setup([one]);h.connect(one);h.callbacks.write=args=>args.fail(new Error('Disconnected'));
  await h.prompts.receive([event()]);assert.equal(h.writes.length,1);assert.equal(h.host.bpw1AwaitingBpHrPair,false);assert.equal(h.host.bpw1CardHrOnly,true);assert.equal(h.host._bpReminderSending,false);assert.equal(h.host.marked,undefined);
  assert.equal(h.toasts.at(-1).title,messages['zh-CN']['测量发送失败请检查设备']);
});

test('real measurement, completed native queue, disabled plan, old day, old delivery and background suppress popups',async()=>{
  for(const mode of ['reported','checks','queue','disabled','weekday','day','old','background']){
    const h=setup([one]);h.connect(one);let input=event();
    if(mode==='reported')h.prompts.cancelDay(now);if(mode==='checks')h.dashboard.checks.bp['day|2026-11-11']={completed:true};if(mode==='disabled')h.dashboard.bp[0].enabled=false;
    if(mode==='weekday')h.dashboard.bp[0].weekdays=[1];
    if(mode==='day')input.date='2026-11-10';if(mode==='old')input.at=now-180000;if(mode==='background')h.background();
    await h.prompts.receive(mode==='queue'?[input,event({id:'done',action:'completed'})]:[input]);assert.equal(h.modals.length,0,mode);assert.equal(h.writes.length,0);
  }
});

test('notification taps open old same-day reminders; delivery retries and paired tap/delivery do not duplicate dialogs',async()=>{
  const h=setup();await h.prompts.receive([event()]);await h.prompts.receive([event()]);assert.equal(h.modals.length,1);
  const tap=event({id:'tap',action:'openBP',at:now,scheduledAt:now-3600000});
  await h.prompts.receive([event(),tap]);assert.equal(h.modals.length,2);await h.prompts.receive([tap]);assert.equal(h.modals.length,2);
});

test('offline device lookup keeps a generic reminder; cached watch confirmation never sends without server verification',async()=>{
  const h=setup();h.callbacks.query=()=>{throw new Error('Offline');};await h.prompts.receive([event()]);assert.equal(h.modals[0].content,messages['zh-CN']['健康提醒血压到点提示']);assert.equal(h.writes.length,0);
  const cached=setup([one]);cached.connect(one);await cached.prompts.decorate([{enabled:true}]);cached.callbacks.query=h.callbacks.query;
  await cached.prompts.receive([event()]);assert.equal(cached.modals[0].showCancel,true);assert.equal(cached.writes.length,0);assert.equal(cached.toasts.at(-1).title,messages['zh-CN']['健康提醒设备核对失败']);
});

test('repeated notification taps cannot start duplicate BPW6 commands during its measurement window',async()=>{
  const h=setup([six]);h.connect(six);await h.prompts.receive([event()]);await h.prompts.receive([event({id:'tap',action:'openBP'})]);assert.equal(h.writes.length,1);
});

test('native Android/iOS notification taps enqueue only an open request and retain existing completion and snooze actions',()=>{
  const android=read('nativeplugins/Jakob-MedicationReminder/src/android/com/jakob/medication/BPReminderOpenActivity.java');
  assert.match(android,/HealthReminderEngine\.current/);assert.match(android,/HealthReminderEngine\.valid/);assert.match(android,/!HealthReminderEngine\.completed/);assert.match(android,/enqueue/);assert.doesNotMatch(android,/HealthReminderEngine\.action\(/);
  const manifest=read('nativeplugins/Jakob-MedicationReminder/src/AndroidManifest.xml');assert.match(manifest,/BPReminderOpenActivity" android:exported="false"/);
  const ios=read('uni_modules/jakob-medication-ios/utssdk/app-ios/JakobHealthReminderActions.swift');assert.match(ios,/append\(value,action:"openBP"\)/);assert.match(ios,/valid\(value\),canPresent/);assert.match(ios,/notificationBody/);assert.match(ios,/actions:\[done,later\]/);
});
