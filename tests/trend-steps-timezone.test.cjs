const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const strip = code => code.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const plain = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
const originalTZ = process.env.TZ;
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });

function harness(zone = 'Asia/Shanghai', now = '2026-11-30T12:19:00+08:00', intl = true) {
  process.env.TZ = 'Asia/Shanghai'; // Simulate an Android WebView retaining its old zone.
  const state = { zone, now: Date.parse(now), network: 'wifi' }, storage = new Map([['userid','one'],['token','token'],['BPW1deviceSn','watch'],['types_index',0]]);
  const requests = [], listeners = new Map(), networkCallbacks = [];
  const timeouts = new Map(), intervals = new Map(); let timerId = 0;
  const offset = at => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: state.zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' }).formatToParts(new Date(at));
    const part = key => Number(parts.find(p => p.type === key).value);
    return Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second')) - Math.floor(at / 1000) * 1000;
  };
  const c = vm.createContext({ Date: class extends Date { constructor(...args) { super(...(args.length ? args : [state.now])); } static now() { return state.now; } }, Intl: intl ? Intl : undefined,
    console: { log(){}, warn(){}, error(){} }, mapState:()=>({}), mapMutations:()=>({}), MeasurementTimezoneConfirm:{},
    setTimeout:fn=>{timeouts.set(++timerId,fn);return timerId;},clearTimeout:id=>timeouts.delete(id),
    setInterval:fn=>{intervals.set(++timerId,fn);return timerId;},clearInterval:id=>intervals.delete(id),
    isInChinaByIP:async()=>false, isBPReaderDeviceSn:()=>false,
    plus:{os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>state.zone,getOffset:offset})})}},
    uni:{getStorageSync:key=>storage.get(key)??'',setStorageSync:(key,value)=>storage.set(key,value),removeStorageSync:key=>storage.delete(key),getSystemInfoSync:()=>({windowWidth:375}),setNavigationBarTitle(){},stopPullDownRefresh(){},getStorageInfo(){},showToast(){},
      $on:(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},$off:(name,fn)=>listeners.get(name)?.delete(fn),
      $emit:(name,arg)=>{for(const fn of listeners.get(name)||[])fn(arg);},
      getNetworkType:options=>state.network==='pending'?networkCallbacks.push(options):options.success({networkType:state.network})}
  });
  for(const file of ['tabRefresh','timezone','measurementTime','reportTimezone','monitorReport'])vm.runInContext(strip(read('pages/api/unitls/'+file+'.js')),c);
  vm.runInContext(read('pages/api/unitls/weightConverter.js').replace('export default WeightConverter;',''),c);
  const post = (url,data)=>new Promise((resolve,reject)=>requests.push({url,data,resolve,reject}));
  const base = {$t:key=>key,$nextTick:fn=>fn(),$url_APP_IP:'api',$url_getInfo:'/info',$url_queryDevices:'/devices',$url_get_trend_data:'/trend',$url_query_month_avg:'/average',$url_query_minmax:'/minmax',$url_query_weight_avg:'/weight-average',$url_query_weight_day:'/weight-day',$post:post,$get:post};
  const load = file=>vm.runInContext('(function(){'+strip(read(file).split('<script>')[1].split('</script>')[0]).replace('default {','return {')+'\n})()',c);
  const mainMethod = name=>{
    const src=read('pages/tabBar/main/Main.vue'),start=src.search(new RegExp('^\\t{3}'+name+'\\(','m')),end=src.indexOf('\n\t\t\t},',start)+6;
    assert.ok(start>=0,name);return vm.runInContext('({'+src.slice(start,end)+'})',c)[name];
  };
  return {c,state,storage,requests,networkCallbacks,listeners,base,load,mainMethod,timeouts,intervals,
    runTimeouts:()=>{const pending=[...timeouts.values()];timeouts.clear();pending.forEach(fn=>fn());},
    emit:(name,arg)=>{for(const fn of listeners.get(name)||[])fn(arg);}};
}

function trend(h) {
  const component=h.load('pages/tabBar/tendency/Tendency.vue'),page={...h.base};
  for(const [key,fn]of Object.entries(component.methods))page[key]=fn.bind(page);
  Object.assign(page,component.data.call(page));
  component.onLoad.call(page);
  return {page,component,show:()=>{component.onShow.call(page);h.runTimeouts();},hide:()=>component.onHide.call(page),unload:()=>component.onUnload.call(page)};
}
function steps(h) {
  const page={...h.base,bushu:0,bushu_time:'11/30',stepsTodayYmd:h.c.getLocalTimeAllJSON().YMD,
    ensureWatchStepsMatchBoundDevice(){},getLatestRegisterFromList:data=>data.find(row=>row.register==='steps'),isValidRegisterVal:value=>value!=null,getRegisterVal:()=>0,getUpdateTime:()=>'-/-'};
  for(const name of ['refreshStepsTimezone','stepsRequestGuard','loadStepsFromStorage','getCurrentWatchStepsSourceKey','readWeeklySteps','padMdPart','localStepMd','stepDateSortValue','normalizeStepDateKey','parseTrendStepPoint','applyWeeklyStepsChart','applyTodayStepsUi','applyTodayStepsFromLocalDevice','rememberTodayStepsFromDevice','readTodayStepsFromDevice','loadWeekStepsFromServer','readLastUploadedStepsByDay','seedUploadedStepsFromWeekly','formatDate','processStepsData'])page[name]=h.mainMethod(name).bind(page);
  const component=h.load('pages/tabBar/main/StepsSwiperItem.vue'),child={$t:key=>key,opts:{},today_Daily_Goal:10000};
  Object.assign(child,component.methods);
  for(const prop of ['bushu','bushu_time','chartData'])Object.defineProperty(child,prop,{get:()=>page[prop]});
  Object.defineProperty(child,'todayYmd',{get:()=>page.stepsTodayYmd});
  for(const [key,fn]of Object.entries(component.computed))if(typeof fn==='function')Object.defineProperty(child,key,{get:()=>fn.call(child)});
  return {page,child};
}

for(const intl of [true,false])test(`trend defaults and all statistics use the native Los Angeles week (Intl=${intl})`,async()=>{
  const h=harness('America/Los_Angeles',undefined,intl),t=trend(h);t.show();
  assert.equal(t.page.date_0,'2026/11/29');assert.equal(t.page.startTime,'2026-11-23 00:00:00');assert.equal(t.page.endTime,'2026-11-29 23:59:59');
  assert.equal(t.page.endtimesss,'2026-11-29');assert.equal(t.page.datass,'2026-11-29T20:19:00');
  for(const method of ['get_trend_data','query_month_avg','query_minmax','query_weight_avg','query_weight_day'])t.page[method](t.page.startTime,t.page.endTime);
  const queries=h.requests.filter(r=>r.url!=='api/info');
  for(const r of queries){assert.equal(r.data.startTime,'2026-11-23 16:00:00');assert.equal(r.data.endTime,'2026-11-30 15:59:59');}
  queries[0].resolve({code:200,data:{highPressure:[[120,Date.parse('2026-11-30T04:00:00Z')]],lowPressure:[[80,Date.parse('2026-11-30T04:00:00Z')]],weight:[]}});await flush();
  assert.equal(t.page.chartData.categories[0],'11/23');assert.equal(t.page.chartData.categories.at(-1),'11/29');assert.equal(t.page.chartData.series[0].data.at(-1),120);
});

test('trend refreshes on timezone events and resume, retaining explicitly selected historical periods',async()=>{
  const h=harness(),t=trend(h);t.show();
  h.state.zone='America/Los_Angeles';h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(t.page.date_0,'2026/11/29');assert.equal(t.page.endTime,'2026-11-29 23:59:59');
  const count=h.requests.length;h.emit('APP_SCREEN_AWAKE',true);assert.equal(h.requests.length,count,'same context is not fetched twice');
  t.page.bindDateChange1({detail:{value:'2026-11-10'}});
  h.state.zone='Asia/Shanghai';h.emit('APP_SCREEN_AWAKE',true);
  assert.equal(t.page.date_0,'2026/11/10');assert.equal(t.page.startTime,'2026-11-04 00:00:00');assert.equal(t.page.endTime,'2026-11-10 23:59:59');
  t.page.bindDateChange2({detail:{value:'2026-10'}});t.page.button_MON();
  t.page.bindDateChange3({detail:{value:'2025'}});t.page.button_YEAR();
  h.state.zone='America/Los_Angeles';h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.equal(t.page.date_1,'2026/10');assert.equal(t.page.date_2,'2025');assert.equal(t.page.endTime,'2025-12-31 23:59:59');
  t.hide();const hidden=h.requests.length;h.state.zone='Asia/Shanghai';h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');assert.equal(h.requests.length,hidden);
  t.show();assert.equal(t.page.date_2,'2025');t.unload();assert.equal(h.listeners.get('HEALTH_REMINDER_TIMEZONE_CHANGED').size,0);
});

test('trend default day/month/year follow a native year boundary while JavaScript remains in China',()=>{
  const h=harness('Asia/Shanghai','2027-01-01T00:30:00+08:00'),t=trend(h);t.show();
  t.page.button_YEAR();h.state.zone='America/Los_Angeles';h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  assert.deepEqual([t.page.date_0,t.page.date_1,t.page.date_2],['2026/12/31','2026/12','2026']);
  assert.equal(t.page.startTime,'2026-01-01 00:00:00');assert.equal(t.page.endTime,'2026-12-31 23:59:59');
  t.page.button_MON();assert.equal(t.page.endTime,'2026-12-31 23:59:59');
  t.page.bindDateChange2({detail:{value:'2028-02'}});assert.equal(t.page.endTime,'2028-02-29 23:59:59');
});

for(const now of ['2026-03-08T20:00:00-07:00','2026-11-01T20:00:00-08:00'])test('trend keeps seven calendar dates through DST: '+now,()=>{
  const h=harness('America/Los_Angeles',now),t=trend(h);t.show();
  assert.equal(t.page.trendDateList(t.page.startTime,t.page.endTime).length,7);
  t.page.get_trend_data(t.page.startTime,t.page.endTime);
  const data=h.requests.at(-1).data;
  const hours=(Date.parse(data.endTime.replace(' ','T')+'+08:00')-Date.parse(data.startTime.replace(' ','T')+'+08:00')+1000)/3600000;
  assert.equal(hours,now.includes('03-08')?167:169);
});

for(const change of ['timezone','account','period','hide'])test('trend ignores an old success and failure after '+change,async()=>{
  const h=harness(),t=trend(h);t.show();
  t.page.get_trend_data(t.page.startTime,t.page.endTime);const old=h.requests.at(-1);
  t.page.query_month_avg(t.page.startTime,t.page.endTime);const oldAverage=h.requests.at(-1);
  if(change==='timezone'){h.state.zone='America/Los_Angeles';h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');}
  if(change==='account')h.storage.set('userid','two');
  if(change==='period')t.page.bindDateChange1({detail:{value:'2026-11-10'}});
  if(change==='hide')t.hide();
  t.page.Systolic_blood_pressure='new';const before=plain(t.page.chartData);
  old.resolve({code:200,data:{highPressure:[[999,Date.parse('2026-11-29T12:00:00Z')]],lowPressure:[],weight:[]}});oldAverage.resolve({code:500});await flush();
  assert.deepEqual(plain(t.page.chartData),before);assert.equal(t.page.Systolic_blood_pressure,'new');
});

for(const intl of [true,false])test(`steps card, parent cache keys, graph and requests follow the native day (Intl=${intl})`,()=>{
  const h=harness('Asia/Shanghai',undefined,intl),s=steps(h);s.page.refreshStepsTimezone();
  h.state.zone='America/Los_Angeles';s.page.refreshStepsTimezone();
  assert.equal(s.page.localStepMd(0),'11/29');assert.equal(s.child.dateLabel,'11/29');
  assert.deepEqual(plain(s.child.displayChartData.categories),['11/23','11/24','11/25','11/26','11/27','11/28','11/29']);
  assert.equal(h.requests.at(-1).data.startTime,'2026-11-23 16:00:00');assert.equal(h.requests.at(-1).data.endTime,'2026-11-30 15:59:59');
  const count=h.requests.length;s.page.refreshStepsTimezone();assert.equal(h.requests.length,count);
  h.state.zone='Asia/Shanghai';s.page.refreshStepsTimezone();assert.equal(s.child.dateLabel,'11/30');assert.equal(s.child.displayChartData.categories.at(-1),'11/30');
});

test('steps re-render a saved absolute measurement in the new zone without moving date-only labels',()=>{
  const h=harness(),s=steps(h);
  s.page.processStepsData([{register:'steps',registerVal:500,updateTime:Date.parse('2026-11-30T04:00:00Z')}]);
  assert.equal(s.page.bushu_time,'11/30');h.state.zone='America/Los_Angeles';s.page.refreshStepsTimezone();
  assert.equal(s.page.bushu_time,'11/29');assert.equal(s.child.stepsNum,500);assert.equal(s.child.dateLabel,'11/29');
  assert.equal(s.page.formatDate('2026-11-30'),'11/30','daily labels are not absolute instants');
});

for(const change of ['timezone','account','device'])test('steps reject an old weekly response and do not launch fallback after '+change,async()=>{
  const h=harness(),s=steps(h);s.page.refreshStepsTimezone();const old=h.requests.at(-1);
  if(change==='timezone')h.state.zone='America/Los_Angeles';
  if(change==='account')h.storage.set('userid','two');
  if(change==='device')h.storage.set('BPW1deviceSn','other');
  s.page.refreshStepsTimezone();const count=h.requests.length,before=plain(s.page.chartData);
  old.resolve({code:500});await flush();assert.equal(h.requests.length,count);assert.deepEqual(plain(s.page.chartData),before);
});

test('steps ignore delayed connectivity callbacks after a timezone change and handle midnight on resume',()=>{
  const h=harness(),s=steps(h);h.state.network='pending';s.page.refreshStepsTimezone();
  const old=h.networkCallbacks.splice(0);h.state.zone='America/Los_Angeles';s.page.refreshStepsTimezone();
  const count=h.requests.length;for(const callback of old)callback.success({networkType:'wifi'});assert.equal(h.requests.length,count);
  h.state.network='wifi';h.state.now=Date.parse('2026-11-30T00:00:01-08:00');s.page.refreshStepsTimezone();
  assert.equal(s.child.dateLabel,'11/30');assert.equal(s.child.displayChartData.categories.at(-1),'11/30');
});

test('steps calendar survives year rollover and a half-hour timezone',()=>{
  const h=harness('America/Los_Angeles','2027-01-01T00:30:00+08:00'),s=steps(h);s.page.refreshStepsTimezone();
  assert.equal(s.child.displayChartData.categories.at(-1),'12/31');
  h.state.zone='Asia/Kolkata';s.page.refreshStepsTimezone();assert.equal(s.child.dateLabel,'12/31');
  h.state.now=Date.parse('2027-01-01T01:00:00+05:30');s.page.refreshStepsTimezone();
  assert.equal(s.child.dateLabel,'01/01');assert.equal(s.child.displayChartData.categories[0],'12/26');
});

test('the shared timezone notification refreshes mounted trend and steps without running onShow again',()=>{
  const h=harness(),t=trend(h),s=steps(h);t.show();s.page.refreshStepsTimezone();
  h.c.uni.$on('HEALTH_REMINDER_TIMEZONE_CHANGED',s.page.refreshStepsTimezone);
  const app=()=>{},home=()=>{};
  h.c.startTimezoneWatch(app);h.c.startTimezoneWatch(home);h.c.stopTimezoneWatch(home);
  h.state.zone='America/Los_Angeles';h.c.refreshTimezoneWatch();
  assert.equal(t.page.date_0,'2026/11/29');assert.equal(t.page.chartData.categories[0],'11/23');
  assert.equal(s.child.dateLabel,'11/29');assert.equal(s.child.displayChartData.categories[0],'11/23');
  const count=h.requests.length;h.c.refreshTimezoneWatch();assert.equal(h.requests.length,count);
  h.state.zone='Asia/Shanghai';h.c.refreshTimezoneWatch();
  assert.equal(t.page.date_0,'2026/11/30');assert.equal(s.child.dateLabel,'11/30');
});

test('trend starts the original profile/device/statistics chain without waiting for IP geolocation',async()=>{
  const h=harness();let ipCalls=0;h.c.isInChinaByIP=()=>{ipCalls++;return new Promise(()=>{});};
  h.c.excludeBPReaderDevices=rows=>rows;
  const t=trend(h);t.page.getInfo=()=>{};t.show();
  assert.equal(ipCalls,0);assert.equal(h.requests[0].url,'api/info');
  h.requests[0].resolve({code:200,data:{email:'test@example.invalid'}});await flush();
  assert.equal(h.requests[1].url,'api/devices');h.requests[1].resolve({code:200,rows:[]});await flush();
  assert.deepEqual(h.requests.slice(2).map(r=>r.url),['api/trend','api/average','api/minmax']);
  t.show();assert.equal(h.intervals.size,1);t.unload();assert.equal(h.intervals.size,0);
});

for (const devices of [[], ['13'], ['10'], ['11', '13']]) {
  test('daily weight reads the account once regardless of bound devices: ' + (devices.join(',') || 'none'), async () => {
    const h = harness('America/Los_Angeles');
    h.storage.set('types_index', '2');
    h.c.excludeBPReaderDevices = rows => rows;
    let scans = 0;
    h.c.uni.requireNativePlugin = () => ({startScan() { scans++; }});
    const t = trend(h);
    Object.assign(t.page, {getInfo() {}, setTenddeviceSn() {}});
    t.show();
    h.requests[0].resolve({code:200, data:{email:'test@example.invalid'}});
    await flush();
    assert.equal(t.page.tendentypes, false);
    const daily = h.requests.find(r => r.url === 'api/weight-day');
    assert.ok(daily, 'today must not wait for device discovery');
    assert.equal(daily.data.deviceSn, 'one');
    assert.equal(daily.data.startTime, '2026-11-29 16:00:00');
    assert.equal(daily.data.endTime, '2026-11-30 15:59:59');
    const rows = devices.map(deviceTypeId => ({deviceTypeId, deviceSn: 'sn-' + deviceTypeId}));
    h.requests.find(r => r.url === 'api/devices').resolve({code:200, rows});
    await flush();
    assert.equal(scans, devices.includes('11') ? 1 : 0);
    for (const url of ['api/weight-day', 'api/trend', 'api/weight-average']) {
      assert.equal(h.requests.filter(r => r.url === url).length, 1, url);
    }
    t.page.button_MON();
    daily.resolve({code:200, data:{max:62, min:60, avg:61, level:'test'}});
    await flush();
    assert.deepEqual([t.page.max_weight,t.page.min_weight,t.page.avg_weight], [62,60,61]);
    t.unload();
  });
}

test('successful manual entry refreshes today, ignoring a slower response from before the save', async () => {
  const h = harness(), t = trend(h);
  t.show();
  t.page.types_change({detail:{value:'2'}});
  const older = h.requests.find(r => r.url === 'api/weight-day');
  t.page.$refs = {tizhong_popup:{close() {}}};
  t.page.$url_fat_scale = '/upload';
  t.page.tizhong = '60.5';
  t.page.jitizhong_tc();
  h.requests.find(r => r.url === 'api/upload').resolve({code:200});
  await flush();
  const daily = h.requests.filter(r => r.url === 'api/weight-day');
  assert.equal(daily.length, 2);
  daily[1].resolve({code:200, data:{max:60.5, min:60.5, avg:60.5}});
  await flush();
  older.resolve({code:500});
  await flush();
  assert.deepEqual([t.page.max_weight,t.page.min_weight,t.page.avg_weight], [60.5,60.5,60.5]);
  h.storage.set('danwei2', 1);
  h.emit('UNIT_SETTINGS_CHANGED');
  assert.equal(t.page.avg_weight, '133.4');
  t.unload();
});

test('a previous account or day cannot overwrite the active daily weight', async () => {
  const h = harness(), t = trend(h);
  t.show();
  t.page.types_change({detail:{value:2}});
  const first = h.requests.find(r => r.url === 'api/weight-day');
  h.storage.set('userid','two');
  first.resolve({code:200, data:{avg:70}});
  await flush();
  assert.equal(t.page.avg_weight,'--');
  t.page.refreshWeightStats();
  const second = h.requests.filter(r => r.url === 'api/weight-day').at(-1);
  h.state.zone = 'America/Los_Angeles';
  h.emit('HEALTH_REMINDER_TIMEZONE_CHANGED');
  second.resolve({code:200, data:{avg:72}});
  await flush();
  assert.equal(t.page.avg_weight,'--');
  t.unload();
});

test('returning to unchanged trend keeps chart objects and visibility while refreshing server data',()=>{
  const h=harness(),t=trend(h);t.show();h.runTimeouts();
  const chart=t.page.chartData,options=t.page.xeuyaopts,count=h.requests.length;
  assert.equal(t.page.bpChartReshow,true);t.hide();t.show();
  assert.equal(t.page.chartData,chart);assert.equal(t.page.xeuyaopts,options);
  assert.equal(t.page.bpChartReshow,true);assert.equal(h.timeouts.size,0);
  assert.equal(h.requests.length,count+1);assert.equal(h.requests.at(-1).url,'api/info');
});

test('identical responses do not rebuild the graph, but changed values and units still do',async()=>{
  const h=harness(),t=trend(h);t.show();h.runTimeouts();
  const reply=async high=>{t.page.get_trend_data(t.page.startTime,t.page.endTime);h.requests.at(-1).resolve({code:200,data:{highPressure:[[high,'2026-11-30']],lowPressure:[[80,'2026-11-30']],weight:[[70,'2026-11-30']]}});await flush();};
  await reply(120);h.runTimeouts();let chart=t.page.chartData;
  await reply(120);assert.equal(t.page.chartData,chart);assert.equal(h.timeouts.size,0);
  await reply(121);assert.notEqual(t.page.chartData,chart);assert.equal(t.page.chartData.series[0].data.at(-1),121);
  assert.equal(h.timeouts.size,1);h.runTimeouts();
  h.storage.set('Blood',1);h.storage.set('danwei2',1);h.emit('UNIT_SETTINGS_CHANGED');
  assert.equal(t.page.chartData.series[0].data.at(-1),16.1);assert.equal(t.page.chartData2.series[0].data.at(-1),154.3);
  assert.equal(h.timeouts.size,1);h.runTimeouts();chart=t.page.chartData;
  h.emit('UNIT_SETTINGS_CHANGED');assert.equal(t.page.chartData,chart);assert.equal(h.timeouts.size,0);
  t.page.$t=key=>'translated '+key; t.page.syncUnitSettings();
  assert.equal(t.page.chartData.series[0].name,'translated 收缩压');
});

test('quick navigation cancels deferred chart work and restores only the active graph on return',()=>{
  const h=harness(),ticks=[];h.base.$nextTick=fn=>ticks.push(fn);const t=trend(h);
  t.show();t.hide();t.page.types_index=2;t.show();
  ticks.splice(0).forEach(fn=>fn());assert.equal(h.timeouts.size,1);assert.equal(h.intervals.size,1);
  h.runTimeouts();assert.equal(t.page.bpChartReshow,false);assert.equal(t.page.weightChartReshow,true);
  t.page.nudgeTrendCharts();t.unload();ticks.splice(0).forEach(fn=>fn());
  assert.equal(h.timeouts.size,0);assert.equal(h.intervals.size,0);
});

test('a dense trend response reads the native zone once for all points and still converts dates',async()=>{
  const h=harness('America/Los_Angeles');
  let reads=0;const native=h.c.plus.android.importClass;h.c.plus.android.importClass=(...args)=>{const klass=native(...args),getDefault=klass.getDefault;klass.getDefault=()=>{reads++;return getDefault();};return klass;};
  const t=trend(h);t.show();t.page.get_trend_data(t.page.startTime,t.page.endTime);reads=0;
  const stamp=Date.parse('2026-11-30T04:00:00Z'),points=Array.from({length:100},(_,i)=>[120,stamp+i*1000]);
  h.requests.at(-1).resolve({code:200,data:{highPressure:points,lowPressure:points.map(([_,at])=>[80,at]),weight:[]}});await flush();
  assert.equal(reads,2,'one fresh request guard plus one clock for the entire result');
  assert.equal(t.page.chartData.series[0].data.at(-1),120);assert.equal(t.page.chartData.categories.at(-1),'11/29');
});
