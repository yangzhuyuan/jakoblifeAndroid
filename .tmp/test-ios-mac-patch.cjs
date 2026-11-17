const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const root='artifacts/ios-bp-js-timeout-fix-20261112/pages/tabBar/main/Reminders/api/';
const read=name=>fs.readFileSync(root+name+'.js','utf8').replace(/^import[^\n]+\n/gm,'').replace(/\bexport /g,'');
function harness(timeoutMs=120000,delay=25000,result={ok:true}){
  let now=0,id=0;const timers=new Map(),calls=[];
  const setTimer=(fn,ms)=>{timers.set(++id,{at:now+ms,fn});return id;};
  const context=vm.createContext({setTimeout:setTimer,clearTimeout:id=>timers.delete(id),uni:{getSystemInfoSync:()=>({platform:'ios'})}});
  vm.runInContext(read('medicationNotifications'),context);
  const plugin={timeoutMs,setSession:(args,cb)=>cb({ok:true}),replaceBP:(args,cb)=>{calls.push({method:'replaceBP',args});if(delay!=null)setTimer(()=>cb(result),delay);},preview:(args,cb)=>{calls.push({method:'preview',args});cb({ok:true});},stopPreview:(args,cb)=>{calls.push({method:'stopPreview',args});cb({ok:true});}};
  const service=vm.runInContext('createMedicationNotifications',context)({plugin,storage:{getStorageSync:key=>key==='userid'?'user':'secret'},getBaseUrl:()=> 'server'});
  async function advance(time){while(true){const first=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!first||first[1].at>time)break;now=first[1].at;timers.delete(first[0]);first[1].fn();await Promise.resolve();}now=time;await Promise.resolve();}
  return {service,calls,advance,context};
}
test('Mac patch accepts the iOS reply after 25 seconds instead of failing at 20 seconds',async()=>{
  const h=harness();let state='pending';const pending=h.service.health('replaceBP',{reminders:'[]'}).then(r=>{state='success';return r;});
  await h.advance(20000);assert.equal(state,'pending');await h.advance(25000);assert.equal((await pending).ok,true);assert.equal(h.calls.length,1);
});
test('a genuinely stalled iOS request reports timeout and method after the full bridge deadline',async()=>{
  const h=harness(120000,null);let failure;
  const pending=h.service.health('replaceBP',{}).catch(e=>{failure=e;});
  await h.advance(119999);assert.equal(failure,undefined);await h.advance(120000);await pending;
  assert.equal(failure.code,'NATIVE_TIMEOUT');assert.equal(failure.method,'replaceBP');assert.equal(failure.timeoutMs,120000);
});
test('Android still uses the 5 second default',async()=>{
  const h=harness(undefined,null);let failure;const pending=h.service.health('replaceBP',{}).catch(e=>{failure=e;});
  // Explicitly unset the iOS timeout via a fresh instance; undefined default parameters above select 120000.
  const create=vm.runInContext('createMedicationNotifications',h.context);
  const service=create({plugin:{setSession:(a,cb)=>cb({ok:true}),replaceBP:()=>{}},storage:{getStorageSync:()=> 'value'},getBaseUrl:()=> 'server'});
  const android=service.health('replaceBP',{}).catch(e=>e);await h.advance(5000);
  assert.equal((await android).timeoutMs,5000);await h.advance(120000);await pending;
});
test('native schedule errors retain NSError detail and code',async()=>{
  const h=harness(120000,1,{ok:false,code:'SCHEDULE',nativeDomain:'UNErrorDomain',nativeCode:1,message:'Rejected',stage:'add'});
  const pending=h.service.health('replaceBP',{}).catch(e=>e);await h.advance(1);const error=await pending;
  assert.equal(error.code,'SCHEDULE');assert.equal(error.nativeDomain,'UNErrorDomain');assert.equal(error.nativeCode,1);assert.equal(error.message,'Rejected');assert.equal(error.stage,'add');
});
test('Mac 24 second preview, stop-preview and iOS-only duration fields are preserved',async()=>{
  const h=harness();await h.service.preview('alarm',24);await h.service.stopPreview();
  assert.equal(h.calls[0].args.seconds,24);assert.equal(h.calls[1].method,'stopPreview');
  const convert=vm.runInContext('remindersForNative',h.context),rows=[{id:'bp',sound:'alarm',soundSeconds:24}];
  assert.equal(convert(rows),rows);h.context.uni.getSystemInfoSync=()=>({platform:'android'});
  assert.equal(convert(rows)[0].soundSeconds,undefined);assert.equal(rows[0].soundSeconds,24);
});
function runtime(mode){
  const calls=[],logs=[];
  const store={isCurrent:()=>true,loadBloodPressure:async()=>{if(mode==='load')throw new Error('Read failed');return {reminders:[{id:'bp',soundSeconds:24}]};},dashboard:async()=>{if(mode==='checks')throw new Error('Checks offline');return {checks:{}};},recordEvent:async()=>{throw new Error('History offline');}};
  const context=vm.createContext({console:{log:line=>logs.push(line)},setTimeout:()=>{throw new Error('Must not automatically retry');},uni:{$emit:()=>{}},
    medicationNotificationAccount:()=>({token:'private-token',userId:'private-user',baseUrl:'server'}),medicationNotificationStatus:async()=>({healthActions:true}),
    createHealthReminderStore:()=>store,activeBloodPressureReminders:s=>s.reminders,healthReminderText:()=> 'BP',setBloodPressureReminderKeepAlive:()=>{},remindersForNative:rows=>rows,flattenReminderChecks:checks=>checks,
    createBPReminderPrompts:()=>({decorate:async rows=>rows,receive:()=>{}}),
    healthNotificationCall:async(page,method,args)=>{calls.push({method,args});if(method==='healthEvents')return {events:JSON.stringify(mode==='history'?[{id:'e',action:'reminded'}]:[])};if(method==='replaceBP'&&mode==='native')throw Object.assign(new Error('Native timeout'),{code:'NATIVE_TIMEOUT'});return {ok:true};}});
  vm.runInContext(read('healthReminderRuntime'),context);
  return {service:vm.runInContext('createHealthReminderRuntime',context)({$url_APP_IP:'server',$t:key=>key}),calls,logs};
}
test('one native failure causes one submission and a precise JS-stage log, with no automatic retries',async()=>{
  const h=runtime('native');await assert.rejects(h.service.refresh(),e=>e.code==='NATIVE_TIMEOUT'&&e.reminderStage==='replaceBP');
  assert.equal(h.calls.filter(c=>c.method==='replaceBP').length,1);assert.match(h.logs.join(''),/BP_SAVE_ERROR/);assert.doesNotMatch(h.logs.join(''),/private-token|private-user/);
});
test('a failure before the native call is visible with its own stage',async()=>{
  const h=runtime('load');await assert.rejects(h.service.refresh(),e=>e.reminderStage==='load-bp');
  assert.equal(h.calls.filter(c=>c.method==='replaceBP').length,0);assert.match(h.logs.join(''),/load-bp/);
});
for(const mode of ['history','checks'])test('Mac non-blocking '+mode+' sync behavior remains intact',async()=>{
  const h=runtime(mode);await h.service.refresh();assert.equal(h.calls.filter(c=>c.method==='replaceBP').length,1);assert.match(h.logs.join(''),/BP_SYNC_WARNING/);
  if(mode==='history')assert.equal(h.calls.filter(c=>c.method==='ackHealthEvents').length,0);
});
