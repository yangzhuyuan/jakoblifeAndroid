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
const event = extra => ({ id: 'native-event', notificationToken: 'delivery-1', kind: 'bp', action: 'reminded', at: now, scheduledAt: now, date: '2026-11-11', time: '08:00', itemIds: ['bp8'], ...extra });
function setup(rows = [], language = 'zh-CN') {
  let bound = rows, revision = 0, owner = { baseUrl: 'https://test.invalid', userId: 'u1', token: 't1' }, active = true, clock = now;
  const listeners = new Map();
  const memory = new Map(), modals = [], toasts = [], writes = [], requests = [], dismissed = [], completed = [], followups = [], warnings = [], callbacks = {};
  const dashboard = { bp: [{id:'bp8',enabled:true,times:['08:00'],weekdays:[1,2,3,4,5,6,7]}],
    medication: [{id:'med8',enabled:true,name:'Medicine',times:['08:00'],weekdays:[1,2,3,4,5,6,7]}], checks: {bp:{},medication:{}} };
  const host = {devicetype:10001, acktypes:0,acktypes6:0,deviceIdwatch:'',deviceIdwatch6:'',bpw1CardHrOnly:true,bpw1AwaitingBpHrPair:false,xueya_xinlv:false,
    isEmotionMeasureBusySession:()=>false,shouldDeferBleReconnectForPpg:()=>false,toArrayBuffer:hex=>Uint8Array.from(Buffer.from(hex,'hex')).buffer,
    markBpw1LiveBpMeasureStarted:()=>{host.marked=(host.marked||0)+1;}};
  const uni = {getStorageSync:k=>memory.get(k),setStorageSync:(k,v)=>memory.set(k,v),removeStorageSync:k=>memory.delete(k),
    $emit:name=>(listeners.get(name)||[]).slice().forEach(fn=>fn()),
    $on:(name,fn)=>listeners.set(name,[...(listeners.get(name)||[]),fn]),
    $off:(name,fn)=>listeners.set(name,(listeners.get(name)||[]).filter(value=>value!==fn)),
    showModal:args=>{modals.push(args); if(callbacks.modal)callbacks.modal(args);else args.success({confirm:true});},showToast:args=>toasts.push(args),
    getConnectedBluetoothDevices:args=>callbacks.connected ? callbacks.connected(args) : args.success({devices:[host.deviceIdwatch,host.deviceIdwatch6].filter(Boolean).map(deviceId=>({deviceId}))}),
    writeBLECharacteristicValue:args=>{writes.push(args);if(callbacks.write)callbacks.write(args);else args.success({});}};
  const page = {$t:key=>messages[language][key]||key,$url_queryDevices:'/prod-api/device_app/queryDevices',
    $post:async(url,data,headers)=>{requests.push({url,data,headers});if(callbacks.query)return callbacks.query();return {code:200,rows:bound};}};
  const context = vm.createContext({uni,console:{...console,warn:(...args)=>warnings.push(args)},setTimeout,clearTimeout,Date:class extends Date {constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}},
    getDeviceBindingContext:()=>({scope:owner.token,revision}),
    localReminderDate:date=>[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')});
  vm.runInContext(read('pages/api/bpReaderDevice.js').replace(/\bexport /g,''),context);
  vm.runInContext(read('pages/tabBar/main/Reminders/api/healthReminderPending.js').replace(/\bexport /g,''),context);
  vm.runInContext(read('pages/tabBar/main/Reminders/api/bpReminderMeasurement.js').replace(imports,'').replace(/\bexport /g,''),context);
  const api=vm.runInContext('({createBPReminderPrompts,setBPReminderMeasurementHost,startBPReminderWatch,selectBPReminderDevice,beginReminderCheck,settleReminderCheck})',context);
  api.setBPReminderMeasurementHost(host);
  const prompts=api.createBPReminderPrompts(page,{account:()=>owner,isActive:()=>active,dismiss:async value=>{
    dismissed.push(value);if(callbacks.dismiss)return callbacks.dismiss(value);
  },followup:async(value,operation)=>{
    followups.push({value,operation});if(callbacks.followup)return callbacks.followup(value,operation);
    return {ok:true,active:true};
  },complete:async value=>{
    completed.push(value);if(callbacks.complete)await callbacks.complete(value);
    for(const id of value.itemIds)dashboard.checks[value.kind][value.date+'|'+value.time+'|'+id]={completed:true};
  },store:()=>{
    const captured=owner;return {isCurrent:()=>owner===captured,dashboard:async()=>{if(callbacks.dashboard)return callbacks.dashboard();return dashboard;}};
  }});
  const connect=watch=>{const isSix=watch.deviceModelId==='30001';memory.set(isSix?'BPW6deviceSn':'BPW1deviceSn',watch.deviceSn);host[isSix?'acktypes6':'acktypes']=1;host[isSix?'deviceIdwatch6':'deviceIdwatch']=watch.mac;};
  return {...api,page,prompts,host,uni,memory,modals,toasts,writes,requests,dismissed,completed,followups,warnings,callbacks,dashboard,connect,listeners,clock:value=>{clock=value;},locale:value=>{language=value;},rows:value=>{bound=value;},unbind:()=>{revision++;bound=[];},logout:()=>{owner={...owner,token:'t2'};},background:()=>{active=false;},foreground:()=>{active=true;}};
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
    assert.equal(h.modals.length,1);assert.equal(h.modals[0].showCancel,true);assert.equal(h.modals[0].content,messages[locale][key]);assert.equal(h.writes.length,0);
    assert.equal(h.modals[0].confirmText,messages[locale].确定);assert.equal(h.modals[0].cancelText,messages[locale].健康提醒忽略);
    assert.equal(h.dashboard.checks.bp['2026-11-11|08:00|bp8'].completed,true);
    const native=await h.prompts.decorate([{enabled:true,name:'Measure BP'}]);assert.equal(native[0].notificationBody,messages[locale][key]);
  }
});

for(const watch of [one,six])test(watch.deviceSn+' confirms then sends its exact bound BP command, leaving selected cuff unchanged',async()=>{
  const h=setup([cuff,watch]);h.connect(watch);
  h.callbacks.modal=args=>{assert.equal(h.writes.length,0);assert.equal(args.showCancel,true);assert.match(args.content,/是否使用绑定的手表/);
    assert.equal(args.confirmText,messages['zh-CN'].健康提醒立即测量);assert.equal(args.cancelText,messages['zh-CN'].取消);args.success({confirm:true});};
  await h.prompts.receive([event()]);assert.equal(h.writes.length,1);assert.equal(h.requests.length,2,'recheck binding after confirmation');
  const command=h.writes[0],isSix=watch===six;
  assert.equal(command.deviceId,watch.mac);assert.equal(command.serviceId,isSix?'6E40FFF0-B5A3-F393-E0A9-E50E24DCCA9E':'81EEA001-E735-49EC-8A11-7E32CAE1E14E');
  assert.equal(command.characteristicId,isSix?'6E400002-B5A3-F393-E0A9-E50E24DCCA9E':'81EEA003-E735-49EC-8A11-7E32CAE1E14E');
  assert.equal(Buffer.from(command.value).toString('hex'),isSix?'32000000000000000000000000000032':'e00006f4060105000101');
  assert.equal(command.writeType,'writeNoResponse');assert.equal(h.host.devicetype,10001);assert.equal(h.host.marked||0,isSix?0:1);
  assert.equal(h.dashboard.checks.bp['2026-11-11|08:00|bp8'].completed,true,'confirming the prompt checks this occurrence');
});

test('iOS bound peripheral UUID is used unchanged and stale UUID cannot receive the command',async()=>{
  const watch={...six,mac:'00112233-4455-6677-8899-AABBCCDDEEFF'},h=setup([watch]);h.connect(watch);
  await h.prompts.receive([event()]);assert.equal(h.writes[0].deviceId,watch.mac);
  const stale=setup([watch]);stale.connect({...watch,mac:'OTHER-UUID'});await stale.prompts.receive([event()]);assert.equal(stale.writes.length,0);
});

for(const watch of [one,six])for(const mode of ['empty','query failure','pending page state'])test(watch.deviceSn+' reminder accepts a working link despite '+mode,async()=>{
  const h=setup([watch]);h.connect(watch);
  if(mode==='empty')h.callbacks.connected=args=>args.success({devices:[]});
  if(mode==='query failure')h.callbacks.connected=args=>args.fail(new Error('Connection list unavailable'));
  if(mode==='pending page state')h.host[watch===six?'acktypes6':'acktypes']=0;
  await h.prompts.receive([event()]);
  assert.equal(h.writes.length,1,'a matching bound link can send even when one connection indicator is missing');
  assert.equal(h.writes[0].deviceId,watch.mac);
  assert.equal(h.toasts.at(-1).title,messages['zh-CN']['开始测量']);
  assert.equal(h.host.devicetype,10001);
});

test('missing OS connection entries still reject an unready link or changed identity',async()=>{
  for(const watch of [one,six])for(const mode of ['disconnected','sn','mac','binding','host']){
    const h=setup([watch]);h.connect(watch);
    h.callbacks.connected=args=>{
      if(mode==='disconnected')h.host[watch===six?'acktypes6':'acktypes']=0;
      if(mode==='sn')h.memory.set(watch===six?'BPW6deviceSn':'BPW1deviceSn','other-watch');
      if(mode==='mac')h.host[watch===six?'deviceIdwatch6':'deviceIdwatch']='OTHER-ID';
      if(mode==='binding')h.unbind();
      if(mode==='host')h.setBPReminderMeasurementHost({...h.host});
      args.success({devices:[]});
    };
    await h.prompts.receive([event()]);assert.equal(h.writes.length,0,watch.deviceSn+' '+mode);
    assert.equal(h.host.bpw1AwaitingBpHrPair,false);
  }
});

test('OS list fallback reports actual BLE write failure and restores BP pairing state',async()=>{
  for(const watch of [one,six]){
    const h=setup([watch]);h.connect(watch);
    h.callbacks.connected=args=>args.success({devices:[]});
    h.callbacks.write=args=>args.fail(new Error('Link disconnected'));
    await h.prompts.receive([event()]);assert.equal(h.writes.length,1);
    assert.equal(h.toasts.at(-1).title,messages['zh-CN']['测量发送失败请检查设备']);
    assert.equal(h.host._bpReminderSending,false);assert.equal(h.host.marked,undefined);
    assert.equal(h.host.bpw1AwaitingBpHrPair,false);assert.equal(h.host.bpw1CardHrOnly,true);
  }
});

test('cancel, disconnected watch, mismatched SN/MAC and busy measurement never send a command or alter pairing flags',async()=>{
  for(const mode of ['cancel','disconnected','sn','mac','busy','gatt']){
    const h=setup([one]);h.connect(one);
    if(mode==='cancel')h.callbacks.modal=args=>args.success({confirm:false,cancel:true});
    if(mode==='disconnected'){h.host.acktypes=0;h.callbacks.connected=args=>args.success({devices:[]});}
    if(mode==='sn')h.memory.set('BPW1deviceSn','another-watch');
    if(mode==='mac')h.host.deviceIdwatch='AA:00:00:00:00:00';
    if(mode==='busy')h.host.isEmotionMeasureBusySession=()=>true;
    if(mode==='gatt'){h.host.acktypes=0;h.callbacks.connected=args=>args.fail(new Error('Disconnected'));}
    await h.prompts.receive([event()]);assert.equal(h.writes.length,0,mode);assert.equal(h.host.bpw1CardHrOnly,true);assert.equal(h.host.bpw1AwaitingBpHrPair,false);
  }
});

test('cancel stops only the displayed delivery, without completing or disabling the reminder',async()=>{
  const h=setup([one]);h.connect(one);
  const before=JSON.stringify(h.dashboard),first=event();
  h.callbacks.modal=args=>args.success({confirm:false,cancel:true});
  await h.prompts.receive([first]);
  assert.deepEqual(h.dismissed,[first]);assert.equal(h.writes.length,0);
  assert.equal(JSON.stringify(h.dashboard),before);
  assert.equal(h.requests.length,1,'cancel needs no additional server request');
  await h.prompts.receive([first]);assert.equal(h.dismissed.length,1,'replayed events cannot dismiss twice');
  const later=event({id:'new-tap',notificationToken:'delivery-2',action:'openBP'});
  await h.prompts.receive([later]);assert.equal(h.modals.length,2);assert.deepEqual(h.dismissed,[first,later]);
});

test('confirm stops the alert before saving completion or sending a measurement',async()=>{
  const h=setup([one]);h.connect(one);let finish;
  h.callbacks.dismiss=()=>new Promise(resolve=>{finish=resolve;});
  const pending=h.prompts.receive([event()]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.dismissed.length,1);assert.equal(h.writes.length,0);assert.equal(h.completed.length,0);
  finish();await pending;assert.equal(h.writes.length,1);
  const info=setup([cuff]);await info.prompts.receive([event()]);assert.equal(info.dismissed.length,1);assert.equal(info.completed.length,1);
});

test('failed dialogs and dialogs from an old account cannot stop a current account notification',async()=>{
  for(const mode of ['failure','account','reset']){
    const h=setup([one]);h.connect(one);
    h.callbacks.modal=args=>{
      if(mode==='failure')return args.fail();
      if(mode==='account')h.logout();else h.prompts.reset();
      args.success({confirm:false,cancel:true});
    };
    await h.prompts.receive([event()]);assert.equal(h.dismissed.length,0,mode);assert.equal(h.writes.length,0);
  }
});

test('stop failure never asks the user to close the notification panel or records a completion',async()=>{
  const h=setup([one]);h.connect(one);h.callbacks.modal=args=>args.success({cancel:true});
  h.callbacks.dismiss=()=>{throw new Error('Old native module');};
  await h.prompts.receive([event()]);
  assert.equal(h.toasts.length,0);assert.equal(h.modals.length,1);
  assert.equal(h.warnings.length,1,'unexpected errors remain visible in diagnostic logs');
  assert.equal(h.writes.length,0);assert.deepEqual(h.dashboard.checks.bp,{});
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

test('a completed occurrence, disabled plan, old day, old delivery and background suppress popups',async()=>{
  for(const mode of ['checks','queue','disabled','weekday','day','old','background']){
    const h=setup([one]);h.connect(one);let input=event();
    if(mode==='checks')h.dashboard.checks.bp['2026-11-11|08:00|bp8']={completed:true};if(mode==='disabled')h.dashboard.bp[0].enabled=false;
    if(mode==='weekday')h.dashboard.bp[0].weekdays=[1];
    if(mode==='day')input.date='2026-11-10';if(mode==='old')input.at=now-180000;if(mode==='background')h.background();
    await h.prompts.receive(mode==='queue'?[input,event({id:'done',action:'completed'})]:[input]);assert.equal(h.modals.length,0,mode);assert.equal(h.writes.length,0);
  }
});

test('notification taps open old same-day reminders; delivery retries and paired tap/delivery do not duplicate dialogs',async()=>{
  const h=setup();h.callbacks.modal=args=>args.success({cancel:true});await h.prompts.receive([event()]);await h.prompts.receive([event()]);assert.equal(h.modals.length,1);
  const tap=event({id:'tap',action:'openBP',at:now,scheduledAt:now-3600000});
  await h.prompts.receive([event(),tap]);assert.equal(h.modals.length,2);await h.prompts.receive([tap]);assert.equal(h.modals.length,2);
});

test('legacy day-completion and another completed BP time do not suppress the current reminder',async()=>{
  const h=setup();h.dashboard.checks.bp['day|2026-11-11']={completed:true,source:'measurement'};
  await h.prompts.receive([event(),event({id:'earlier',time:'07:00',itemIds:['bp7'],action:'completed'}),event({id:'measurement',action:'measured',itemIds:[],time:''})]);
  assert.equal(h.modals.length,1);
});

test('native BP completion is per occurrence and stale day flags are cleared during reconciliation',()=>{
  const android=read('nativeplugins/Jakob-MedicationReminder/src/android/com/jakob/medication/HealthReminderEngine.java');
  const completed=android.slice(android.indexOf('static boolean completed('),android.indexOf('static JSONObject event('));
  assert.doesNotMatch(completed,/measuredDay/);assert.match(completed,/date\(at\), time\(at\)/);
  assert.match(android,/remove\("health.measuredDay"\)/);assert.doesNotMatch(android,/cancelBPNotifications/);
  const ios=read('uni_modules/jakob-medication-ios/utssdk/app-ios/JakobHealthReminderActions.swift');
  const iosCompleted=ios.slice(ios.indexOf('private func completed('),ios.indexOf('private func event('));
  assert.doesNotMatch(iosCompleted,/measuredDay/);assert.match(iosCompleted,/day\+"\|"\+time\+"\|"\+id/);
  assert.match(ios,/return value\["time"\] as\? String == time/);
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

const medicationEvent = extra => event({kind:'medication',itemIds:['med8'],label:'Medicine · 1 tablet',...extra});

test('ordinary medication notification taps reopen an old same-day delivery once without completing it on open',async()=>{
  const h=setup(),delivery=medicationEvent(),tap=medicationEvent({id:'ordinary-tap',action:'openMedication'});
  h.clock(now+3600000);
  tap.at=now+3600000;
  h.callbacks.modal=()=>{};
  await h.prompts.receive([delivery]);assert.equal(h.modals.length,0);
  const opened=h.prompts.receive([delivery,tap]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.modals.length,1);assert.equal(h.completed.length,0);assert.equal(h.followups.length,0);
  h.modals[0].success({confirm:true});await opened;
  assert.equal(h.completed.length,1);assert.equal(h.completed[0].scheduledAt,now);
  assert.equal(h.followups.length,0);assert.equal(h.writes.length,0);
  await h.prompts.receive([delivery,tap]);assert.equal(h.modals.length,1);
});

test('ordinary medication notification taps keep completed, disabled, deleted and previous-day reminders closed',async()=>{
  for(const mode of ['completed','disabled','deleted','previous-day']){
    const h=setup(),tap=medicationEvent({id:'ordinary-tap',action:'openMedication',at:now+3600000});
    h.clock(now+3600000);
    if(mode==='completed')h.dashboard.checks.medication['2026-11-11|08:00|med8']={completed:true};
    if(mode==='disabled')h.dashboard.medication[0].enabled=false;
    if(mode==='deleted')h.dashboard.medication=[];
    if(mode==='previous-day')h.clock(now+86400000);
    await h.prompts.receive([tap]);
    assert.equal(h.modals.length,0,mode);assert.equal(h.completed.length,0,mode);
  }
});

for(const locale of ['zh-CN','en-US'])test('medication due prompt confirms this occurrence without querying devices: '+locale,async()=>{
  const h=setup([one],locale),input=medicationEvent();
  await h.prompts.receive([input]);
  assert.equal(h.modals.length,1);assert.equal(h.modals[0].title,messages[locale].健康提醒用药标题);
  assert.equal(h.modals[0].content,messages[locale].健康提醒服用药物+'\n'+messages[locale].健康提醒用药确认);
  assert.equal(h.modals[0].confirmText,messages[locale].确定);assert.equal(h.modals[0].cancelText,messages[locale].健康提醒忽略);
  assert.equal(h.dashboard.checks.medication['2026-11-11|08:00|med8'].completed,true);
  assert.deepEqual(h.dashboard.checks.bp,{});assert.equal(h.requests.length,0);assert.equal(h.writes.length,0);
  assert.deepEqual(h.dismissed,[input]);await h.prompts.receive([input]);assert.equal(h.modals.length,1);
});

test('popup title, body and buttons follow language switches even when native events contain old-language labels',async()=>{
  const h=setup();h.callbacks.modal=args=>args.success(args.content===h.page.$t('健康提醒未确认用药不评估')?{confirm:true}:{cancel:true});
  for(const [index,locale] of ['en-US','zh-CN','en-US'].entries()){
    h.locale(locale);
    // 已投递的通知仍保留生成时的语言；应用弹窗应使用打开时的语言。
    const oldLocale=locale==='en-US'?'zh-CN':'en-US';
    await h.prompts.receive([medicationEvent({id:'switch-'+index,itemIds:['med8','extra-'+index],label:messages[oldLocale].健康提醒服用药物})]);
    const dialog=h.modals.at(-2),expected=messages[locale];
    assert.equal(h.modals.at(-1).content,expected.健康提醒未确认用药不评估);
    assert.equal(dialog.title,expected.健康提醒用药标题);
    assert.equal(dialog.content,expected.健康提醒服用药物+'\n'+expected.健康提醒用药确认);
    assert.equal(dialog.confirmText,messages[locale].确定);
    assert.equal(dialog.cancelText,locale==='en-US'?'Ignore':'忽略');
    if(locale==='en-US')assert.doesNotMatch(dialog.title+dialog.content+dialog.confirmText+dialog.cancelText,/[\u3400-\u9fff]/);
  }
});

test('ignore dismisses no-device, cuff and medication alerts without checking them',async()=>{
  for(const [rows,input] of [[[],event()],[[cuff],event()],[[one],medicationEvent()]]){
    const h=setup(rows);h.callbacks.modal=args=>args.success(args.content===h.page.$t('健康提醒未确认用药不评估')?{confirm:true}:{cancel:true});await h.prompts.receive([input]);
    assert.deepEqual(h.dismissed,[input]);assert.equal(h.completed.length,0);assert.equal(h.writes.length,0);
    assert.deepEqual(h.dashboard.checks,{bp:{},medication:{}});
  }
});

test('watch confirmation checks the reminder even if the watch is disconnected or a BLE write fails',async()=>{
  for(const mode of ['disconnected','write']){
    const h=setup([one]);if(mode==='write'){h.connect(one);h.callbacks.write=args=>args.fail(new Error('Disconnected'));}
    await h.prompts.receive([event()]);assert.equal(h.completed.length,1);
    assert.equal(h.dashboard.checks.bp['2026-11-11|08:00|bp8'].completed,true);assert.equal(h.toasts.length,1);
  }
});

test('medication prompt guards completed, disabled, stale and inactive occurrences and account changes',async()=>{
  for(const mode of ['checks','queue','disabled','weekday','day','old','background','account','reset','failure','disabledWhileOpen']){
    const h=setup(),input=medicationEvent();
    if(mode==='checks')h.dashboard.checks.medication['2026-11-11|08:00|med8']={completed:true};
    if(mode==='disabled')h.dashboard.medication[0].enabled=false;if(mode==='weekday')h.dashboard.medication[0].weekdays=[1];
    if(mode==='day')input.date='2026-11-10';if(mode==='old')input.at=now-180000;if(mode==='background')h.background();
    h.callbacks.modal=args=>{if(mode==='failure')return args.fail();if(mode==='account')h.logout();if(mode==='reset')h.prompts.reset();
      if(mode==='disabledWhileOpen')h.dashboard.medication[0].enabled=false;args.success({confirm:true});};
    await h.prompts.receive(mode==='queue'?[input,medicationEvent({id:'done',action:'completed'})]:[input]);
    assert.equal(h.completed.length,0,mode);
  }
});

test('same-time BP and multiple medication reminders show sequentially and do not suppress each other',async()=>{
  const h=setup(),dialogs=[];h.dashboard.medication.push({...h.dashboard.medication[0],id:'med-other'});
  h.callbacks.modal=args=>dialogs.push(args);
  const pending=h.prompts.receive([event(),medicationEvent({id:'med'}),medicationEvent({id:'other',itemIds:['med-other']})]);
  for(let i=0;i<3;i++){
    await new Promise(resolve=>setImmediate(resolve));assert.equal(dialogs.length,i+1);dialogs[i].success({confirm:true});
  }
  await pending;assert.equal(h.completed.length,3);
  assert.equal(h.dashboard.checks.medication['2026-11-11|08:00|med-other'].completed,true);
});

test('completion save failure reports an error without blocking the watch measurement',async()=>{
  const h=setup([one]);h.connect(one);h.callbacks.complete=async()=>{throw new Error('Save failed');};
  await h.prompts.receive([event()]);assert.equal(h.writes.length,1);assert.deepEqual(h.dashboard.checks.bp,{});
  assert.ok(h.toasts.some(value=>value.title===messages['zh-CN'].健康提醒记录失败));
});

const followupEvent=extra=>medicationEvent({followupIndex:1,followupStartedAt:now-1800000,followupUntil:now+10800000,...extra});

test('a home or plan checkbox suppresses its medication popup while its save or dashboard refresh is pending',async()=>{
  for(const mode of ['pending','saved','duringRead','offline']){
    const h=setup(),input=followupEvent();
    const check=()=>h.beginReminderCheck(h.page,{kind:'medication',id:input.date+'|'+input.time+'|med8',date:input.date,time:input.time,at:input.scheduledAt,items:[{id:'med8'}]},true);
    if(mode==='duringRead')h.callbacks.dashboard=()=>{check();return h.dashboard;};
    else {const operation=check();if(mode==='saved')h.settleReminderCheck(operation,true);}
    if(mode==='offline')h.callbacks.dashboard=()=>{throw new Error('Offline');};
    await h.prompts.receive([input]);
    assert.equal(h.modals.length,0,mode);assert.equal(h.completed.length,0);
  }
});

test('failed checkbox saves restore follow-up eligibility without suppressing a different time',async()=>{
  const h=setup(),input=followupEvent();h.dashboard.medication[0].times.push('09:00');
  const operation=h.beginReminderCheck(h.page,{kind:'medication',id:input.date+'|08:00|med8',date:input.date,time:'08:00',at:input.scheduledAt,items:[{id:'med8'}]},true);
  h.callbacks.modal=args=>args.success({cancel:true});
  await h.prompts.receive([followupEvent({id:'other-time',time:'09:00'})]);assert.equal(h.modals.length,2);
  h.settleReminderCheck(operation,false);
  await h.prompts.receive([input]);assert.equal(h.modals.length,4);
});

function pendingMedicationCheck(h,input) {
  return h.beginReminderCheck(h.page,{kind:'medication',id:input.date+'|'+input.time+'|'+input.itemIds.join('|'),date:input.date,time:input.time,at:input.scheduledAt,items:input.itemIds.map(id=>({id}))},true);
}

for(const extra of [false,true])test((extra?'follow-up':'normal')+' waits without blocking BP, then replays a slow failed save once',async()=>{
  const h=setup(),input=extra?followupEvent():medicationEvent(),operation=pendingMedicationCheck(h,input);
  h.callbacks.modal=args=>args.success({});
  await h.prompts.receive([input]);assert.equal(h.modals.length,0);
  await h.prompts.receive([input,{...input,id:'same-notification-tap',action:'openMedication'},event({id:'bp-delivery',notificationToken:'bp-delivery'})]);
  assert.equal(h.modals.length,1);assert.equal(h.modals[0].title,messages['zh-CN'].健康提醒血压页面标题);
  h.clock(now+180000);
  h.settleReminderCheck(operation,false);
  await h.prompts.receive([]);
  assert.equal(h.modals.length,2,'an accepted reminder must survive a save lasting over two minutes');
  assert.equal(h.modals[1].content,extra?messages['zh-CN'].健康提醒用药再次确认:messages['zh-CN'].健康提醒服用药物+'\n'+messages['zh-CN'].健康提醒用药确认);
  h.uni.$emit('HEALTH_REMINDER_CHECKS_UPDATED');await h.prompts.receive([]);
  assert.equal(h.modals.length,2);assert.equal(h.listeners.get('HEALTH_REMINDER_CHECKS_UPDATED').length,0);
  assert.equal(h.followups.some(value=>value.operation==='start'||value.operation==='stop'),false);
});

test('a deferred medication reminder resumes on foreground after rollback and drops invalid occurrences',async()=>{
  for(const mode of ['foreground','success','completed','expired','disabled','nextDay','account','reset']){
    const h=setup(),input=mode==='nextDay'?medicationEvent():followupEvent(),operation=pendingMedicationCheck(h,input);
    h.callbacks.modal=args=>args.success({});
    await h.prompts.receive([input]);assert.equal(h.modals.length,0);
    h.background();
    if(mode==='completed')h.dashboard.checks.medication['2026-11-11|08:00|med8']={completed:true};
    if(mode==='expired')h.callbacks.followup=async()=>({active:false});
    if(mode==='disabled')h.dashboard.medication[0].enabled=false;
    if(mode==='account')h.logout();if(mode==='reset')h.prompts.reset();
    h.settleReminderCheck(operation,mode==='success');
    assert.equal(h.modals.length,0);
    if(mode==='nextDay')h.clock(now+86400000);
    h.foreground();await h.prompts.receive([]);
    assert.equal(h.modals.length,mode==='foreground'?1:0,mode);
    assert.equal(h.listeners.get('HEALTH_REMINDER_CHECKS_UPDATED').length,0,mode);
  }
});

test('settling while eligibility is reading the dashboard cannot lose the deferred popup',async()=>{
  const h=setup(),input=medicationEvent();let operation;
  h.callbacks.dashboard=()=>{
    if(!operation){operation=pendingMedicationCheck(h,input);setImmediate(()=>h.settleReminderCheck(operation,false));}
    return h.dashboard;
  };
  h.callbacks.modal=args=>args.success({});
  await h.prompts.receive([input]);await new Promise(resolve=>setImmediate(resolve));await h.prompts.receive([]);
  assert.equal(h.modals.length,1);
});

test('only ignoring an original medication prompt schedules a follow-up, without completing it',async()=>{
  for(const [input,cancel,expected] of [[medicationEvent(),true,1],[event(),true,0],[medicationEvent(),false,0]]){
    const h=setup();h.callbacks.modal=args=>args.success(args.content===h.page.$t('健康提醒未确认用药不评估')?{confirm:true}:cancel?{cancel:true}:{confirm:true});
    await h.prompts.receive([input]);
    assert.equal(h.followups.filter(x=>x.operation==='start').length,expected);
    assert.equal(h.completed.length,cancel?0:1);
    if(expected)assert.equal(h.followups[0].value,input);
  }
});

for(const locale of ['zh-CN','en-US','ar','es'])test('follow-up confirmation and both dismissal choices use the current language: '+locale,async()=>{
  for(const choice of ['taken','once','stop']){
    const h=setup([],locale),input=followupEvent();
    h.callbacks.modal=args=>{
      if(h.modals.length===1){
        assert.equal(args.content,messages[locale].健康提醒用药再次确认);
        assert.equal(args.confirmText,messages[locale].确定);assert.equal(args.cancelText,messages[locale].健康提醒暂不提示);
        args.success(choice==='taken'?{confirm:true}:{cancel:true});
      }else{
        assert.equal(args.content,messages[locale].健康提醒未确认用药不评估+'\n'+messages[locale].健康提醒停止用药提示确认);
        assert.equal(args.confirmText,messages[locale].健康提醒仅本次);assert.equal(args.cancelText,messages[locale].健康提醒永不提示);
        args.success(choice==='once'?{confirm:true}:{cancel:true});
      }
    };
    await h.prompts.receive([input]);
    assert.equal(h.modals.length,choice==='taken'?1:2);
    assert.equal(h.completed.length,choice==='taken'?1:0);
    assert.equal(h.followups.filter(x=>x.operation==='start').length,0,'follow-up dialogs never restart the three-attempt budget');
    assert.equal(h.followups.filter(x=>x.operation==='stop').length,choice==='stop'?1:0);
    assert.deepEqual(h.dismissed,[input]);assert.equal(h.writes.length,0);
  }
});

test('only this time permits each of three follow-ups; a fourth delivery is suppressed',async()=>{
  const h=setup();h.callbacks.modal=args=>args.success(h.modals.length%2?{cancel:true}:{confirm:true});
  for(let index=1;index<=4;index++)await h.prompts.receive([followupEvent({id:'tap-'+index,action:'openMedication',followupIndex:index})]);
  assert.equal(h.modals.length,6);assert.equal(h.completed.length,0);
  assert.equal(h.followups.some(x=>x.operation==='start'||x.operation==='stop'),false);
});

test('stopped, expired, completed or unavailable native follow-ups never display a stale dialog',async()=>{
  for(const mode of ['stopped','expired','completed','nativeFailure']){
    const h=setup();h.callbacks.followup=async()=>{if(mode==='nativeFailure')throw new Error('Unavailable');return {active:mode==='completed'};};
    if(mode==='completed')h.dashboard.checks.medication['2026-11-11|08:00|med8']={completed:true};
    await h.prompts.receive([followupEvent()]);assert.equal(h.modals.length,0,mode);
  }
});

test('a cross-midnight follow-up retains its original occurrence and weekday',async()=>{
  const h=setup(),scheduledAt=new Date(2026,10,10,23,50).getTime();
  h.dashboard.medication[0].times=['23:50'];h.dashboard.medication[0].weekdays=[2];
  await h.prompts.receive([followupEvent({date:'2026-11-10',time:'23:50',scheduledAt})]);
  assert.equal(h.modals.length,1);assert.equal(h.completed[0].date,'2026-11-10');
  assert.equal(h.dashboard.checks.medication['2026-11-10|23:50|med8'].completed,true);
});

test('native-active follow-ups remain actionable offline and notification taps do not create duplicate dialogs',async()=>{
  const h=setup();h.callbacks.dashboard=()=>{throw new Error('Offline');};h.callbacks.modal=args=>args.success({confirm:true});
  await h.prompts.receive([followupEvent({at:now-180000}),followupEvent({id:'tap',action:'openMedication'})]);
  assert.equal(h.modals.length,1);assert.equal(h.completed.length,1);
});

test('switching accounts during the second dialog cannot stop another account follow-ups',async()=>{
  const h=setup();h.callbacks.modal=args=>{if(h.modals.length===2)h.logout();args.success({cancel:true});};
  await h.prompts.receive([followupEvent()]);assert.equal(h.modals.length,2);
  assert.equal(h.followups.some(x=>x.operation==='stop'),false);assert.equal(h.completed.length,0);
});

test('follow-up scheduling failures are visible and never turn ignore into a completed check',async()=>{
  const h=setup();h.callbacks.modal=args=>args.success(h.modals.length===1?{cancel:true}:{confirm:true});h.callbacks.followup=async()=>{throw new Error('Old native module');};
  await h.prompts.receive([medicationEvent()]);assert.equal(h.completed.length,0);
  assert.equal(h.toasts[0].title,messages['zh-CN'].健康提醒追加提醒失败);
  assert.equal(h.modals.at(-1).content,messages['zh-CN'].健康提醒未确认用药不评估);
});

for(const [locale,expected] of [
  ['zh-CN','由于您未确认本次用药，暂不进行用药效果评估。'],
  ['en-US','Medication effectiveness will not be evaluated this time because you have not confirmed taking your medication.'],
  ['ar','لن يتم تقييم فعالية الدواء هذه المرة لأنك لم تؤكد تناول دوائك.'],
  ['es','No se evaluará la eficacia del medicamento en esta ocasión porque no ha confirmado que lo haya tomado.']
])for(const choice of ['ignore','cancel-ignore'])test('ignore explanation applies the explicit second choice: '+locale+' '+choice,async()=>{
  const h=setup([],locale);let acknowledge;
  h.callbacks.modal=args=>{if(h.modals.length===1)args.success({cancel:true});else acknowledge=args.success;};
  const pending=h.prompts.receive([medicationEvent()]);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.modals.length,2);assert.equal(h.modals[1].content,expected);assert.equal(h.modals[1].showCancel,true);
  assert.equal(h.modals[1].confirmText,messages[locale].健康提醒确认忽略);
  assert.equal(h.modals[1].cancelText,messages[locale].健康提醒取消忽略);assert.equal(h.completed.length,0);
  assert.equal(h.followups.filter(value=>value.operation==='start').length,0,'do not schedule follow-ups before the second choice');
  acknowledge(choice==='ignore'?{confirm:true}:{cancel:true});await pending;
  assert.equal(h.completed.length,choice==='ignore'?0:1);
  assert.equal(h.followups.filter(value=>value.operation==='start').length,choice==='ignore'?1:0);
  if(choice==='cancel-ignore')assert.equal(h.dashboard.checks.medication['2026-11-11|08:00|med8'].completed,true);
});

for(const cause of ['account','background','disabled','completed','failed-dialog'])test('ignore second choice cannot save a stale confirmation: '+cause,async()=>{
  const h=setup();h.callbacks.modal=args=>{
    if(h.modals.length===1){args.success({cancel:true});return;}
    if(cause==='account')h.logout();
    if(cause==='background')h.background();
    if(cause==='disabled')h.dashboard.medication[0].enabled=false;
    if(cause==='completed')h.dashboard.checks.medication['2026-11-11|08:00|med8']={completed:true};
    if(cause==='failed-dialog')args.fail(new Error('Dialog unavailable'));else args.success({cancel:true});
  };
  await h.prompts.receive([medicationEvent()]);
  assert.equal(h.completed.length,0);assert.equal(h.followups.filter(value=>value.operation==='start').length,0);
});
