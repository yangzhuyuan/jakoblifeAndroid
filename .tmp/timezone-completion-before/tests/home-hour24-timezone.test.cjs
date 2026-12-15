const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const strip=text=>text.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
const plain=value=>JSON.parse(JSON.stringify(value));
const originalTZ=process.env.TZ;
test.after(()=>{if(originalTZ===undefined)delete process.env.TZ;else process.env.TZ=originalTZ;});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup(zone='Asia/Shanghai',jsZone=zone,iso='2026-11-28T03:00:00Z') {
 process.env.TZ=jsZone;let nativeZone=zone;const now=Date.parse(iso);
 const storage=new Map([['userid','one'],['token','test']]),listeners=new Map(),requests=[];
 const plus={os:{name:'Android'},android:{importClass:()=>({getDefault:()=>({getID:()=>nativeZone,getOffset:at=>{
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:nativeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(at)),p=k=>parts.find(x=>x.type===k).value;
  return Date.parse(['year','month','day'].map(p).join('-')+'T'+['hour','minute','second'].map(p).join(':')+'Z')-Math.floor(at/1000)*1000;
 }})})}};
 const uni={getStorageSync:key=>storage.get(key)||'',setStorageSync:(key,value)=>storage.set(key,value),setNavigationBarTitle(){},
  $on:(key,fn)=>listeners.set(key,fn),$off:(key,fn)=>{if(listeners.get(key)===fn)listeners.delete(key);}};
 const context=vm.createContext({Intl,plus,uni,Date:class extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}},console,HealthReminderCard:{}});
 for(const name of ['timezone','measurementTime'])vm.runInContext(strip(read('pages/api/unitls/'+name+'.js')),context);
 function component(file){
  return vm.runInContext(read(file).split('<script>')[1].split('</script>')[0].replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace('export default','globalThis.component='),context);
 }
 function mainMethods(names){
  const text=read('pages/tabBar/main/Main.vue');
  return vm.runInContext('({'+names.map(name=>{const start=text.indexOf('\t\t\t'+name+'('),end=text.indexOf('\n\t\t\t},',start);assert.ok(start>=0&&end>start,name);return text.slice(start,end+'\n\t\t\t}'.length);}).join(',\n')+'})',context);
 }
 function report(){
  const mod=component('pages/tabBar/main/globalweather/hour_monitoring_report_24.vue');
  const page=Object.assign(mod.data.call({$t:x=>x}),mod.methods,{$t:x=>x,$url_APP_IP:'test',
   $post:(url,data)=>new Promise(resolve=>requests.push({url,data,resolve}))});
  return {page,mod,show:()=>mod.onShow.call(page),hide:()=>mod.onHide.call(page)};
 }
 return {context,storage,listeners,requests,component,mainMethods,report,zone:value=>{nativeZone=value;}};
}

for(const [zone,jsZone,offset] of [['Asia/Shanghai','Asia/Shanghai','+08:00'],['America/Los_Angeles','America/Los_Angeles','-08:00'],
 ['America/Los_Angeles','Asia/Shanghai','-08:00'],['Asia/Shanghai','America/Los_Angeles','+08:00'],['Asia/Kathmandu','Asia/Shanghai','+05:45']])
test('24-hour report keeps server local clocks unchanged: '+zone+' with WebView '+jsZone,async()=>{
 const h=setup(zone,jsZone),r=h.report();r.show();
 const start=r.page.monitorInfo.startTime.slice(0,10),time=start+' 08:30:00';
 h.requests[0].resolve({code:200,data:{retVarList:time+',125,75,70'}});await flush();
 assert.equal(r.page.monitorData.length,1);assert.equal(r.page.monitorData[0].time,time.slice(0,16));
 assert.equal(r.page.monitorData[0].timestamp,Date.parse(time.replace(' ','T')+offset));
 assert.equal(r.page.monitorData[0].period,'day');assert.equal(r.page.stats.totalCount,1);
 assert.equal(h.requests[1].data.profDate,h.requests[0].data.profDate);
 assert.equal(r.page.currentDateTime,h.context.getLocalTimeAllJSON().YMDHMS);
});

test('24-hour window follows DST elapsed time and excludes points just beyond its boundaries',()=>{
 for(const [start,end,hours] of [['2026-03-07 06:00:00','2026-03-08 06:00:00',23],['2026-10-31 06:00:00','2026-11-01 06:00:00',25]]) {
  const h=setup('America/Los_Angeles','Asia/Shanghai'),r=h.report();r.page.calculateTimeRange();
  r.page.monitorInfo={startTime:start,endTime:end};
  const startTs=h.context.parsePhoneMeasurementTime(start)*1000,endTs=h.context.parsePhoneMeasurementTime(end)*1000;
  assert.equal((endTs-startTs)/3600000,hours);
  const rows=[startTs-1,startTs,endTs,endTs+1].map(timestamp=>({timestamp}));
  assert.deepEqual(plain(r.page.filterByMonitorTimeRange(rows)),[{timestamp:startTs},{timestamp:endTs}]);
 }
});

test('late detail and summary responses cannot replace a report after changing zones',async()=>{
 const h=setup(),r=h.report();r.show();const old=h.requests[0];
 old.resolve({code:200,data:{retVarList:'2026-11-27 08:00:00,120,80,70'}});await flush();
 const oldSummary=h.requests[1];
 h.zone('America/Los_Angeles');h.listeners.get('HEALTH_REMINDER_TIMEZONE_CHANGED').call(r.page);
 const latest=h.requests.at(-1),stamp=r.page.monitorInfo.startTime.slice(0,10)+' 08:00:00';
 assert.equal(r.page.monitorData.length,0);assert.equal(r.page.stats.avg24h.systolic,'-');
 latest.resolve({code:200,data:{retVarList:stamp+',130,85,75'}});await flush();
 const expected=plain(r.page.stats);
 oldSummary.resolve({code:200,data:{retVarList:Array(18).fill('999').join(',')}});await flush();
 assert.deepEqual(plain(r.page.stats),expected);
 r.show();const pending=h.requests.at(-1);r.hide();
 pending.resolve({code:200,data:{retVarList:stamp+',190,125,80'}});await flush();
 assert.equal(r.page.monitorData.length,0);assert.equal(h.listeners.size,0);
});

test('a pending old-zone detail response and another account response are ignored',async()=>{
 for(const kind of ['timezone','account']) {
  const h=setup(),r=h.report();r.show();const pending=h.requests[0];
  if(kind==='timezone'){h.zone('America/Los_Angeles');r.page.refreshReportTimezone();}else h.storage.set('userid','two');
  pending.resolve({code:200,data:{retVarList:'2026-11-27 08:00:00,180,120,70'}});await flush();
  assert.equal(r.page.monitorData.length,0);assert.ok(!h.requests.some(x=>x.url.endsWith('get_finalRetVarList')));
 }
});

test('fallback detail and summary continue to request the same report date',async()=>{
 const h=setup('America/Los_Angeles','Asia/Shanghai','2026-11-28T00:30:00+08:00'),r=h.report();r.show();
 h.requests[0].resolve({code:200,data:{retVarList:''}});await flush();
 const fallback=h.requests[1],time=r.page.monitorInfo.startTime.slice(0,10)+' 08:00:00';
 fallback.resolve({code:200,data:{retVarList:time+',120,75,70'}});await flush();
 assert.equal(h.requests[2].data.profDate,fallback.data.profDate);
});

test('home card dates recalculate both ways offline without altering values or upload time keys',()=>{
 const h=setup(),at=Date.parse('2026-11-27T10:00:00+08:00')/1000;
 for(const [key,value]of Object.entries({pulse:70,xueyang:98,heartRateDatatime:at,oxygenDatatime:at,parseBloodDatatime:at,pulsetimes:'11/27',xueyangtimes:'11/27'}))h.storage.set(key,value);
 const page=Object.assign({pulse:70,xueyang:98,pulsetime:'11/27',xueyangtimes:'11/27',list:[{title:'心率',Step_number:70,Step_count:'11/27'},{title:'血氧',Step_number:98,Step_count:'11/27'}],
  list2:[{title:'BMI',Step_number:23,Step_count:'11/27'}],$t:x=>x},
  h.mainMethods(['refreshHomeCardDates','formatDate','normalizeHomeVitalTs','isHeartRateCardTitle','isBloodOxygenCardTitle']));
 h.context.rememberHomeCardTime(page.list2[0],at);
 h.context.rememberHomeCardTime({title:'__weight',Step_number:1},at);
 for(const [zone,date] of [['America/Los_Angeles','11/26'],['Asia/Shanghai','11/27']]) {
  h.zone(zone);page.refreshHomeCardDates();
  assert.equal(page.pulsetime,date);assert.equal(page.xueyangtimes,date);assert.equal(page.Latest_date,date);
  assert.deepEqual(page.list.map(x=>x.Step_number),[70,98]);assert.ok(page.list.every(x=>x.Step_count===date));
  assert.equal(page.list2[0].Step_count,date);assert.equal(page.list2[0].Step_number,23);
  for(const key of ['heartRateDatatime','oxygenDatatime','parseBloodDatatime'])assert.equal(h.storage.get(key),at);
 }
});

test('a changed value or different account never borrows an unrelated cached card timestamp',()=>{
 const h=setup(),card={title:'BMI',Step_number:23};h.context.rememberHomeCardTime(card,'2026-11-27 10:00:00');
 assert.equal(h.context.homeCardDate(card),'11/27');
 assert.equal(h.context.homeCardDate({...card,Step_number:24}),'');
 h.storage.set('userid','two');assert.equal(h.context.homeCardDate(card),'');
 h.context.rememberHomeCardTime(card,'11/27');assert.equal(h.context.homeCardDate(card),'','month/day cannot be invented into an absolute measurement');
});

test('server heart and oxygen values retain their own times instead of an unrelated device upload timestamp',()=>{
 const h=setup(),old=Date.parse('2026-11-25T10:00:00+08:00')/1000,newer=Date.parse('2026-11-28T10:00:00+08:00')/1000;
 const page=Object.assign({list:[{title:'心率',Step_number:60},{title:'血氧',Step_number:96}],list2:[],$t:x=>x,
  findValue:(rows,key,value)=>rows.find(row=>row[key]===value),
  getLatestRegisterFromList:(rows,key)=>rows.find(row=>row.register===key),
  isValidRegisterVal:value=>value!=null,shouldKeepBpw6PendingHrAgainstServer:()=>false},
  h.mainMethods(['processxiblv','processBloodOxygen','updateLocalHeartRateCard','updateLocalBloodOxygenCard',
   'findHeartRateCardItem','findBloodOxygenCardItem','applyBloodOxygenStatus','refreshHomeCardDates','formatDate',
   'normalizeHomeVitalTs','isHeartRateCardTitle','isBloodOxygenCardTitle']));
 for(const local of [old,newer]) {
  h.zone('Asia/Shanghai');h.storage.set('heartRateDatatime',local);h.storage.set('oxygenDatatime',local);
  page.processxiblv([{register:'heartrate',registerVal:75,updateTime:'2026-11-27 10:00:00'}],'心率');
  page.processBloodOxygen([{register:'oxygen',registerVal:98,updateTime:'2026-11-27 10:00:00'}],'血氧');
  h.zone('America/Los_Angeles');page.refreshHomeCardDates();
  assert.deepEqual(page.list.map(card=>card.Step_count),['11/26','11/26']);
  assert.equal(page.pulsetime,'11/26');assert.equal(page.xueyangtimes,'11/26');
  assert.equal(h.storage.get('heartRateDatatime'),local);assert.equal(h.storage.get('oxygenDatatime'),local);
  const panel=h.component('pages/tabBar/main/Health_Summary_Panel.vue').methods;
  assert.equal(panel.currentMetricDate.call(panel,75,'pulse','heartRateDatatime',null,'11/27',h.context.homeCardTimestamp(page.list[0])),'11/26');
 }
});

test('summary panel re-renders existing API and local dates in the current zone without changing values',()=>{
 const h=setup(),at=Date.parse('2026-11-27T10:00:00+08:00')/1000;
 const mod=h.component('pages/tabBar/main/Health_Summary_Panel.vue');
 const p=Object.assign({apiBpTs:at,highPressure:120,lowPressure:80,pulse:70,spo2:98,syncPulse:70,syncSpo2:98,syncList:[],
  _homeHrTime:{value:70,time:at,user:'one'},_homeO2Time:{value:98,time:at,user:'one'},_homeHeightTime:{at,user:'one'},$t:x=>x},mod.methods);
 for(const [zone,date]of [['America/Los_Angeles','11/26'],['Asia/Shanghai','11/27']]) {
  h.zone(zone);p.applyHomeSync();assert.equal(p.bpDate,date);assert.equal(p.hrDate,date);assert.equal(p.spo2Date,date);assert.equal(p.heightDate,date);
  assert.deepEqual([p.highPressure,p.lowPressure,p.pulse,p.spo2],[120,80,70,98]);
 }
 assert.equal(p.getLatestRegisterEntry([{register:'heartrate',registerVal:70,updateTime:'2026-11-27 10:00:00'}],[],'heartrate').time,at);
});
