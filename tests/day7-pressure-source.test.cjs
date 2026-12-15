const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const strip=text=>text.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace(/\bexport /g,'');
const plain=value=>JSON.parse(JSON.stringify(value)),flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup(){
  const storage=new Map([['userid','one'],['token','token']]),requests=[],toasts=[];let zone='zone-a';
  const context=vm.createContext({Date,Intl,getTimezoneSignature:()=>zone,
    reportMeasurementTime:value=>({fullTime:typeof value==='number'?new Date(value).toISOString().replace('T',' ').slice(0,19):value}),
    getChinaTimeAllJSON:()=>({YMD:'2026-12-07'}),
    uni:{getStorageSync:key=>storage.get(key)||'',showToast:args=>toasts.push(args)},console});
  vm.runInContext(strip(read('pages/api/unitls/reportTimezone.js')),context);
  const script=read('pages/tabBar/main/globalweather/day_monitoring_report_7.vue').split('<script>')[1].split('</script>')[0];
  const mod=vm.runInContext(strip(script).replace('default {','globalThis.component = {'),context);
  const page={$t:key=>key,$url_APP_IP:'api',$url_get_trend_data:'/trend',$url_query_month_avg:'/average',
    $nextTick:fn=>fn(),$forceUpdate(){},$post:(url,data,headers)=>new Promise((resolve,reject)=>requests.push({url,data,headers,resolve,reject}))};
  Object.assign(page,mod.data.call(page),mod.methods);page.bloodUnit='mmHg';
  page.monitorInfo={startTime:'2026-12-01 08:00:00',endTime:'2026-12-07 21:05:00'};
  return {page,requests,storage,toasts,zone:value=>{zone=value;}};
}
const response=(kind,high=123,low=76)=>({code:200,data:kind==='trend'?
  {highPressure:[[high,'2026-12-07 10:00:00']],lowPressure:[[low,'2026-12-07 10:00:00']],weight:[[68,'2026-12-07 10:00:00']]}:
  {avg:{highPressure:high,lowPressure:low}}});
const empty=(kind)=>({code:200,data:kind==='trend'?{highPressure:[],lowPressure:[],weight:[[68,'2026-12-07 10:00:00']]}:{avg:{highPressure:null,lowPressure:null}}});
const start=(h,kind)=>h.page[kind==='trend'?'get_trend_data':'queryMonthAvg']();
function assertValues(h,kind,high=123,low=76){
  if(kind==='trend'){
    assert.deepEqual(plain(h.page.chartData.series.map(series=>series.data)),[Array(6).fill(null).concat(high),Array(6).fill(null).concat(low)]);
    assert.equal(h.page.chartData.categories[0],'12/1');assert.equal(h.page.chartData.categories[6],'12/7');
  }else assert.deepEqual(plain(h.page.stats.avg7d),{systolic:high,diastolic:low});
}
function assertSource(request,kind,source){
  assert.deepEqual(plain(request.data.slaveList),kind==='trend'?
    [{slaveSn:source,register:'highPressure'},{slaveSn:source,register:'lowPressure'},{slaveSn:'0',register:'weight'}]:
    [{slaveSn:source,register:'highPressure'}]);
}
for(const kind of ['trend','average']){
  test(kind+': watch is always queried first and wins when both sources have data',async()=>{
    const h=setup(),pending=start(h,kind);assertSource(h.requests[0],kind,'3');
    h.requests[0].resolve(response(kind));await pending;
    assert.equal(h.requests.length,1,'available cuff data does not trigger a second query');assertValues(h,kind);
  });
  test(kind+': empty watch falls back to cuff without changing range, account, headers or other registers',async()=>{
    const h=setup(),pending=start(h,kind),initial=plain(h.requests[0].data),headers=plain(h.requests[0].headers);
    h.requests[0].resolve(empty(kind));await flush();assert.equal(h.requests.length,2);assertSource(h.requests[1],kind,'2');
    assert.deepEqual(plain(h.requests[0].data),initial);
    assert.deepEqual(plain(h.requests[1].data),{...initial,slaveList:initial.slaveList.map(row=>({...row,slaveSn:row.slaveSn==='3'?'2':row.slaveSn}))});
    assert.deepEqual(plain(h.requests[1].headers),headers);assert.equal(h.requests[1].url,h.requests[0].url);
    h.requests[1].resolve(response(kind));await pending;assertValues(h,kind);
    assert.equal(h.page.monitorInfo.endTime,'2026-12-07 21:05:00');
  });
  for(const value of [null,'',0,'0','--','NaN'])test(kind+': '+JSON.stringify(value)+' is no BP value',async()=>{
    const h=setup(),pending=start(h,kind);h.requests[0].resolve(response(kind,value,value));await flush();
    assert.equal(h.requests.length,2);h.requests[1].resolve(response(kind));await pending;assertValues(h,kind);
  });
  test(kind+': one existing watch BP series retains watch data without mixing sources',async()=>{
    const h=setup(),pending=start(h,kind);h.requests[0].resolve(response(kind,123,null));await pending;
    assert.equal(h.requests.length,1);assertValues(h,kind,123,null);
  });
  for(const watch of [{code:500,data:null},{code:200,data:null},{code:200,data:{}}])test(kind+': missing watch payload falls back and both-empty returns a safe empty display '+JSON.stringify(watch),async()=>{
    const h=setup(),pending=start(h,kind);h.requests[0].resolve(watch);await flush();
    assert.equal(h.requests.length,2);h.requests[1].resolve({code:500,data:null});await pending;
    assertSource(h.requests[0],kind,'3');assert.equal(h.requests.length,2,'no third query and no sticky cuff source');
    if(kind==='average')assert.deepEqual(plain(h.page.stats.avg7d),{systolic:'--',diastolic:'--'});
    else assert.ok(h.page.chartData.series.every(series=>series.data.every(value=>value===null)));
  });
  for(const cuffFailure of ['empty','error','network'])test(kind+': unavailable cuff keeps original watch response ('+cuffFailure+')',async()=>{
    const h=setup(),watch=empty(kind),pending=h.page.requestWeeklyPressureSource('api/'+kind,
      {slaveList:[{slaveSn:'3',register:'highPressure'}]},()=>false,()=>true);
    h.requests[0].resolve(watch);await flush();
    if(cuffFailure==='network')h.requests[1].reject(Error('offline'));
    else h.requests[1].resolve(cuffFailure==='empty'?empty(kind):{code:500});
    assert.equal(await pending,watch);assert.equal(h.requests.length,2);
  });
  for(const code of [401,403])test(kind+': authorization failures do not switch sources ('+code+')',async()=>{
    const h=setup(),pending=start(h,kind);h.requests[0].resolve({code,msg:'unauthorized'});await pending;
    assert.equal(h.requests.length,1);assert.equal(h.toasts.length,1);
  });
  test(kind+': network failure is not mistaken for empty watch data',async()=>{
    const h=setup(),pending=start(h,kind);h.requests[0].reject(Error('offline'));
    await assert.rejects(pending,/offline/);assert.equal(h.requests.length,1);
  });
  test(kind+': a new load rechecks watch after previously using cuff',async()=>{
    const h=setup(),first=start(h,kind);h.requests[0].resolve(empty(kind));await flush();
    h.requests[1].resolve(response(kind));await first;
    const next=start(h,kind);assertSource(h.requests[2],kind,'3');h.requests[2].resolve(response(kind,130,80));await next;
    assert.equal(h.requests.length,3);assertValues(h,kind,130,80);
  });
  for(const phase of ['watch','cuff'])for(const cause of ['account','token','server','refresh','timezone','incomplete'])
  test(kind+': '+cause+' change while '+phase+' is pending prevents stale updates',async()=>{
    const h=setup(),pending=start(h,kind);
    if(phase==='cuff'){h.requests[0].resolve(empty(kind));await flush();}
    const before=JSON.stringify({chart:h.page.chartData,avg:h.page.stats.avg7d});
    if(cause==='account')h.storage.set('userid','two');
    if(cause==='token')h.storage.set('token','new');
    if(cause==='server')h.page.$url_APP_IP='other';
    if(cause==='refresh')h.page._reportRefreshId=1;
    if(cause==='timezone')h.zone('zone-b');
    if(cause==='incomplete')h.page.reportIncomplete=true;
    h.requests.at(-1).resolve(phase==='watch'?empty(kind):response(kind));await pending;
    assert.equal(h.requests.length,phase==='watch'?1:2);
    assert.equal(JSON.stringify({chart:h.page.chartData,avg:h.page.stats.avg7d}),before);
  });
}
test('trend and average independently prefer watch using each endpoint result',async()=>{
  const h=setup(),trend=start(h,'trend'),avg=start(h,'average');
  h.requests[0].resolve(empty('trend'));h.requests[1].resolve(response('average',130,80));await flush();
  assert.equal(h.requests[2].url,'api/trend');h.requests[2].resolve(response('trend'));await Promise.all([trend,avg]);
  assertValues(h,'trend');assertValues(h,'average',130,80);
});
test('cuff averages retain the existing kPa conversion',async()=>{
  const h=setup();h.page.bloodUnit='kPa';const pending=start(h,'average');
  h.requests[0].resolve(empty('average'));await flush();h.requests[1].resolve(response('average',120,80));await pending;
  assertValues(h,'average','16.0','10.6');
});
