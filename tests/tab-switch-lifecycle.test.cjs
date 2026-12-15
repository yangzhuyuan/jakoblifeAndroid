const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8');
const flush=()=>new Promise(setImmediate);
function extract(file,names,indent=3){const source=read(file),tabs='\t'.repeat(indent);return names.map(name=>{
  const start=source.indexOf(tabs+name+'('),end=source.indexOf('\n'+tabs+'}',start);
  assert.ok(start>=0,name);return source.slice(start,end+tabs.length+2);
}).join(',');}
function setup(){
  const delayed=new Map(),timers=new Map(),requests=[],native=[],ui=[],storage=new Map([['userid','one'],['token','token']]);let id=0,now=10000;
  const context=vm.createContext({Date:class extends Date{static now(){return now;}},console,
    setInterval:(fn,ms)=>{timers.set(++id,{fn,ms});return id;},clearInterval:id=>timers.delete(id),setTimeout:(fn,ms)=>{delayed.set(++id,{fn,ms});return id;},clearTimeout:id=>delayed.delete(id),
    Vue:{prototype:{$globalTimers:{}}},uni:{getStorageSync:key=>storage.get(key),setStorageSync:(key,value)=>storage.set(key,value),
      $on(){},$off(){},hideLoading(){},setNavigationBarTitle(){},showToast:value=>ui.push(['toast',value]),redirectTo:value=>ui.push(['redirect',value]),
      onBLEConnectionStateChange(){},offBLEConnectionStateChange(){},
      openBluetoothAdapter:options=>native.push({kind:'adapter',...options}),getConnectedBluetoothDevices:options=>native.push({kind:'connected',...options})}});
  vm.runInContext(read('pages/api/unitls/tabRefresh.js').replace(/\bexport /g,''),context);
  const enter=page=>{page.onShow();for(const [key,t] of [...delayed]){delayed.delete(key);t.fn();}};
  const request=(url,data)=>new Promise((resolve,reject)=>requests.push({url,data,resolve,reject}));
  const base={$url_APP_IP:'api',$url_getInfo:'/profile',$url_pending:'/pending',$get:request,$post:request,$t:key=>key,getInfo:data=>ui.push(['profile',data])};
  const load=(file,methods,hooks=[])=>Object.assign(vm.runInContext('({'+extract(file,methods)+(hooks.length?','+extract(file,hooks,2):'')+'})',context),base);
  return {enter,delayed,context,timers,requests,native,ui,storage,load,tick:()=>[...timers.values()].forEach(t=>t.fn()),advance:ms=>now+=ms};
}
function myPage(){const h=setup(),page=h.load('pages/tabBar/my/My.vue',[
  'stopMyProfilePolling','stopMyPageRefresh','myRequestGuard','getInfoUser','handleUserInfo','pending'
],['onShow','onHide','onUnload']);Object.assign(page,{timsdpad:null,avatar:'',username:'',msg:true,getpendinglenth:0});return {...h,page};}
const profile={code:200,data:{userId:'one',nickName:'Current user'}};

test('rapid visits cannot leave hidden profile polling or UI writes behind',async()=>{
  const h=myPage();for(let i=0;i<20;i++){h.page.onShow();h.page.onHide();}
  h.requests.forEach(r=>r.resolve(profile));await flush();
  assert.equal(h.timers.size,0);assert.equal(h.ui.length,0);assert.equal(h.requests.length,0);assert.equal(h.delayed.size,0);
  h.enter(h.page);h.requests.at(-1).resolve(profile);await flush();
  assert.equal(h.page.username,'Current user');assert.equal(h.timers.size,1);assert.equal(h.requests.at(-1).url,'api/pending');
  h.page.onUnload();assert.equal(h.timers.size,0);
});

test('profile polling keeps one timer and one pending request on a slow network',async()=>{
  const h=myPage();h.enter(h.page);h.requests[0].resolve(profile);await flush();
  for(let i=0;i<100;i++)h.tick();assert.equal(h.requests.length,2);assert.equal(h.timers.size,1);
  for(let i=0;i<10;i++)h.page.handleUserInfo(profile.data);assert.equal(h.timers.size,1);assert.equal(h.requests.length,2);
  h.requests[1].resolve({code:200,data:[{id:1}]});await flush();assert.equal(h.page.msg,false);
  h.tick();assert.equal(h.requests.length,3);h.requests[2].reject(Error('network'));await flush();
  h.tick();assert.equal(h.requests.length,4,'network failure releases the request lock');
});

for(const change of ['hide','account','token','server'])test('profile responses cannot affect another tab or account after '+change,async()=>{
  const h=myPage();h.enter(h.page);const old=h.requests[0];
  if(change==='hide')h.page.onHide();if(change==='account')h.storage.set('userid','two');
  if(change==='token')h.storage.set('token','new');if(change==='server')h.page.$url_APP_IP='other';
  old.resolve({code:401});await flush();assert.equal(h.ui.length,0);assert.equal(h.timers.size,0);
});

test('an old pending response cannot unlock a new visit or overwrite its badge',async()=>{
  const h=myPage();h.enter(h.page);h.requests[0].resolve(profile);await flush();const old=h.requests[1];
  h.page.onHide();h.enter(h.page);h.requests[2].resolve(profile);await flush();
  old.resolve({code:200,data:[{id:'old'}]});await flush();h.tick();
  assert.equal(h.page.msg,true);assert.equal(h.requests.length,4);
  h.requests[3].resolve({code:200,data:[]});await flush();h.tick();assert.equal(h.requests.length,5);
});

test('a queued timer from an old visit cannot stop the new visit polling',async()=>{
  const h=myPage();h.enter(h.page);h.requests[0].resolve(profile);await flush();
  const oldTick=[...h.timers.values()][0].fn;
  h.page.onHide();h.enter(h.page);h.requests[2].resolve(profile);await flush();
  const current=h.page.timsdpad;oldTick();
  assert.equal(h.page.timsdpad,current);assert.equal(h.timers.size,1);
});

function devicePage(){const h=setup(),page=h.load('pages/tabBar/device/Equipment_management.vue',[
  'normalizeBleDeviceId','buildConnectedBleMacSet','setConnectedBleMacSet','applyBleConnectionChange',
  'startBleStatusPoll','stopBleStatusPoll','registerBleConnectionListener','unregisterBleConnectionListener','refreshBleConnectionState'
],['onShow','onHide','onUnload']);Object.assign(page,{connectedBleMacSet:{},bleConnectionStateHandler:null,bleListenPageActive:false,queryDevices(){}});return {...h,page};}
function connected(h,devices=[]){h.native.at(-1).success();const request=h.native.at(-1);assert.equal(request.kind,'connected');request.success({devices});request.complete();}

test('device status requests coalesce and unchanged connections do not rerender the list',()=>{
  const h=devicePage();h.enter(h.page);for(let i=0;i<100;i++)h.page.refreshBleConnectionState();
  assert.equal(h.native.length,1);connected(h,[{deviceId:'aa:bb'}]);const first=h.page.connectedBleMacSet;
  h.tick();connected(h,[{deviceId:'AA:BB'}]);assert.equal(h.page.connectedBleMacSet,first);
  h.tick();connected(h,[]);assert.deepEqual(Object.keys(h.page.connectedBleMacSet),[]);
  h.page.onHide();h.tick();assert.equal(h.timers.size,0);
});

test('old adapter and device callbacks are ignored after leaving or revisiting the device tab',()=>{
  const h=devicePage();h.enter(h.page);const oldAdapter=h.native[0];h.page.onHide();oldAdapter.success();
  assert.equal(h.native.length,1);h.enter(h.page);h.native.at(-1).success();const oldDevices=h.native.at(-1);
  h.page.onHide();h.enter(h.page);oldDevices.success({devices:[{deviceId:'stale'}]});oldDevices.complete();
  assert.deepEqual(Object.keys(h.page.connectedBleMacSet),[]);const count=h.native.length;h.page.refreshBleConnectionState();assert.equal(h.native.length,count);
  connected(h,[{deviceId:'current'}]);assert.deepEqual(Object.keys(h.page.connectedBleMacSet),['CURRENT']);
  h.page.onUnload();assert.equal(h.timers.size,0);
});

test('lost native callbacks eventually retry while adapter errors retain the existing fallback query',()=>{
  const h=devicePage();h.enter(h.page);h.advance(2000);h.tick();assert.equal(h.native.length,1);
  h.advance(4000);h.tick();assert.equal(h.native.length,2);h.native[0].success();assert.equal(h.native.length,2);
  h.native[1].fail({errCode:10001});assert.equal(h.native.at(-1).kind,'connected');
  h.native.at(-1).fail();h.native.at(-1).complete();h.tick();assert.equal(h.native.at(-1).kind,'adapter');
});

test('home still maintains devices when hidden, but only the visible home refreshes its presentation data',()=>{
  const h=setup(),page=h.load('pages/tabBar/main/Main.vue',['processUserInfo','stopHomeOverviewPoll']);let devices=0,pending=0,questionnaires=0;
  Object.assign(page,{QX_HIDE:false,queryDevices:()=>devices++,pending:()=>pending++,questionnairelist:()=>questionnaires++});
  page.processUserInfo(profile.data);assert.deepEqual([devices,pending,questionnaires,h.timers.size],[1,0,0,0]);
  page.QX_HIDE=true;page.processUserInfo(profile.data);assert.deepEqual([devices,pending,questionnaires,h.timers.size],[2,1,1,1]);
});
