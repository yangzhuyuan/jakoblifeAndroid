const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const flush = () => new Promise(setImmediate);
function setup(extra = {}) {
  let id = 0, now = 0;
  const timers = new Map();
  const c = vm.createContext({ console, ...extra,
    setTimeout(fn, delay) { timers.set(++id, {fn, at: now + delay}); return id; },
    clearTimeout(key) { timers.delete(key); }
  });
  vm.runInContext(read('pages/api/unitls/tabRefresh.js').replace(/\bexport /g, ''), c);
  const advance = async ms => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].sort((a,b) => a[1].at - b[1].at)[0];
      if (!next || next[1].at > end) break;
      const [key, task] = next; timers.delete(key); now = task.at; task.fn(); await flush();
    }
    now = end;
  };
  return { c, timers, advance };
}
function mainMethod(name, c) {
  const text=read('pages/tabBar/main/Main.vue'), start=text.indexOf('\t\t\t'+name+'(');
  assert.ok(start>=0);
  const end=text.indexOf('\n\t\t\t},',start)+6;
  return vm.runInContext('({'+text.slice(start,end)+'})',c)[name];
}

test('rapid switching cancels unfinished tab entries and only refreshes the final page after its first frame', async () => {
  const h=setup(),pages=Array.from({length:5},()=>({})),calls=[];
  for(let i=0;i<100;i++) {
    const page=pages[i%5]; h.c.scheduleTabRefresh(page,()=>calls.push(i));
    await h.advance(20); h.c.cancelTabRefresh(page);
  }
  assert.deepEqual(calls,[]);assert.equal(h.timers.size,0);
  h.c.scheduleTabRefresh(pages[0],()=>calls.push('old'));
  h.c.scheduleTabRefresh(pages[0],()=>calls.push('current'));
  await h.advance(119);assert.deepEqual(calls,[]);
  await h.advance(1);assert.deepEqual(calls,['current']);
});

test('leaving a tab invalidates both a queued callback and an asynchronous refresh from the old visit', async () => {
  const h=setup(),page={};let oldGuard,calls=0;
  h.c.scheduleTabRefresh(page,current=>{oldGuard=current;calls++;});
  const queued=[...h.timers.values()][0].fn;h.c.cancelTabRefresh(page);queued();assert.equal(calls,0);
  h.c.scheduleTabRefresh(page,current=>{oldGuard=current;calls++;});await h.advance(120);
  assert.equal(oldGuard(),true);h.c.cancelTabRefresh(page);assert.equal(oldGuard(),false);
  h.c.scheduleTabRefresh(page,()=>calls++);page._isDestroyed=true;await h.advance(120);assert.equal(calls,1);
});

test('home initialization preserves visible devices and ignores geolocation finishing after exit', async () => {
  const pending=[],calls=[];
  const h=setup({isInChinaByIP:()=>new Promise(resolve=>pending.push(resolve)),uni:{getStorageSync:()=> 'token'}});
  const devices=[{deviceSn:'existing'}],page={deviceList:devices,$t:x=>x,$url_APP_IP:'api',_homeInitScope:'["api","token","token"]',
    clearOrphanBpw6EmotionBusyMarks(){},syncEmotionMeasureBusyFromStorage(){},isEmotionMeasureBusySession:()=>false,
    restoreEmotionPageButtons(){},Unitlist(){},tryShowPermissionTip(){},shouldDeferBleReconnectForPpg:()=>false,
    applyCachedCardList:()=>calls.push('layout'),getUserInfo:()=>calls.push('profile')};
  const init=mainMethod('initPage',h.c);init.call(page);assert.equal(pending.length,0);
  await h.advance(120);h.c.cancelTabRefresh(page);pending.shift()(false);await flush();assert.deepEqual(calls,[]);
  init.call(page);await h.advance(120);pending.shift()(false);await flush();
  assert.equal(page.deviceList,devices);assert.deepEqual(calls,['layout','profile']);
  page.$url_APP_IP='other';init.call(page);await h.advance(120);pending.shift()(false);await flush();
  assert.equal(page.deviceList.length,0,'the previous account/server device list is not reused');
});

test('hidden home coalesces a burst of uploaded records and refreshes once when visible again', async () => {
  const calls=[],h=setup({uni:{getStorageSync:()=> 'user'}});
  const page={QX_HIDE:false,$url_APP_IP:'api',get_device_info:sn=>calls.push(sn)};
  page.scheduleHomeRefreshAfterHistoryUpload=mainMethod('scheduleHomeRefreshAfterHistoryUpload',h.c);
  for(let i=0;i<100;i++)page.scheduleHomeRefreshAfterHistoryUpload('device');
  await h.advance(10000);assert.deepEqual(calls,[]);assert.equal(h.timers.size,0);
  assert.equal(page._historyRefreshPending,true);
  page.QX_HIDE=true;page.scheduleHomeRefreshAfterHistoryUpload(page._historyRefreshDeviceSn);
  await h.advance(1000);assert.deepEqual(calls,['device']);assert.equal(page._historyRefreshPending,false);
  page.scheduleHomeRefreshAfterHistoryUpload('device');page.QX_HIDE=false;
  await h.advance(1000);assert.deepEqual(calls,['device']);assert.equal(page._historyRefreshPending,true);
});

test('a refresh finishing after home is hidden does not start another queued refresh', async () => {
  let finish,calls=0;const h=setup({uni:{getStorageSync:()=> 'user'}});
  const page={QX_HIDE:true,$url_APP_IP:'api',get_device_info:()=>{calls++;return new Promise(r=>finish=r);}};
  page.scheduleHomeRefreshAfterHistoryUpload=mainMethod('scheduleHomeRefreshAfterHistoryUpload',h.c);
  page.scheduleHomeRefreshAfterHistoryUpload('device');await h.advance(1000);
  page.QX_HIDE=false;page.scheduleHomeRefreshAfterHistoryUpload('device');finish();await flush();
  await h.advance(10000);assert.equal(calls,1);assert.equal(h.timers.size,0);assert.equal(page._historyRefreshPending,true);
});

for (const change of ['account', 'token', 'server']) test('a hidden refresh cannot carry the previous device into a different '+change, async () => {
  let account='old',token='token';const calls=[];
  const h=setup({uni:{getStorageSync:key=>key==='userid'?account:token}});
  const page={QX_HIDE:false,$url_APP_IP:'api',get_device_info:sn=>calls.push(sn)};
  page.scheduleHomeRefreshAfterHistoryUpload=mainMethod('scheduleHomeRefreshAfterHistoryUpload',h.c);
  page.scheduleHomeRefreshAfterHistoryUpload('old-device');
  if(change==='account')account='new';if(change==='token')token='new';if(change==='server')page.$url_APP_IP='other';
  page.QX_HIDE=true;page.scheduleHomeRefreshAfterHistoryUpload(page._historyRefreshDeviceSn,true);
  await h.advance(2000);assert.deepEqual(calls,[]);assert.equal(page._historyRefreshPending,false);
  page.scheduleHomeRefreshAfterHistoryUpload('new-device');await h.advance(1000);assert.deepEqual(calls,['new-device']);
});

test('cached Android class still reads changed zones and the offset at each requested timestamp', () => {
  let imports=0,zone='Asia/Shanghai';const times=[];
  const c=vm.createContext({plus:{os:{name:'Android'},android:{importClass:()=>{imports++;return {getDefault:()=>({
    getID:()=>zone,getOffset:at=>{times.push(at);return (zone==='Asia/Shanghai'?480:at<1000?-480:-420)*60000;}
  })};}}}});
  vm.runInContext(read('pages/api/unitls/timezone.js').replace(/\bexport /g,''),c);
  assert.equal(c.getDeviceTimeZone(),'Asia/Shanghai');
  assert.equal(c.getDeviceTimezoneOffsetMinutes(new Date(0)),480);
  zone='America/Los_Angeles';assert.equal(c.getDeviceTimeZone(),zone);
  assert.equal(c.getDeviceTimezoneOffsetMinutes(new Date(0)),-480);
  assert.equal(c.getDeviceTimezoneOffsetMinutes(new Date(2000)),-420);
  assert.equal(imports,1);assert.deepEqual(times,[0,0,2000]);
});
