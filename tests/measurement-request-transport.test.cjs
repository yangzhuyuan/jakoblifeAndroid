const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function setup(){
  const requests=[];const c=vm.createContext({uni:{request:options=>requests.push(options)},measurementRequestOptions:x=>x,
    healthPressureRequestScope:()=>null,observeHealthPressureSuccess(){}});
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../pages/api/request.js'),'utf8').replace(/^import .*$/gm,'').replace(/\bexport /g,'')+'\nglobalThis.post=postRequest;',c);
  return {requests,post:c.post};
}
test('BPW6 timeout option reaches uni.request; the default and payload/headers stay unchanged',async()=>{
  const h=setup(),data={time:1796023142,measurementTs:1796023142,measurementTimezone:'America/Los_Angeles'},header={Authorization:'test'};
  const normal=h.post('/upload',data,header),bounded=h.post('/upload',data,header,{timeout:15000,errorDetails:true});
  assert.equal(h.requests[0].timeout,1200000);assert.equal(h.requests[1].timeout,15000);
  assert.equal(h.requests[1].data,data);assert.equal(h.requests[1].header,header);
  h.requests.forEach(r=>r.success({statusCode:200,data:{code:200}}));await Promise.all([normal,bounded]);
});
test('opt-in HTTP failures preserve status and message; ordinary callers still receive the original body',async()=>{
  const h=setup(),body={code:500,msg:'Service unavailable'};
  const normal=h.post('/upload').catch(e=>e),bounded=h.post('/upload',{}, {},{errorDetails:true}).catch(e=>e);
  h.requests.forEach(r=>r.success({statusCode:503,data:body}));
  assert.equal(await normal,body);const error=await bounded;assert.equal(error.statusCode,503);assert.equal(error.msg,body.msg);assert.equal(error.code,500);
});
test('uni.request timeout rejection retains its original message',async()=>{
  const h=setup(),error={errMsg:'request:fail timeout'};
  const pending=h.post('/upload',{}, {},{timeout:15000}).catch(e=>e);h.requests[0].fail(error);
  assert.equal(await pending,error);
});


test('only small device endpoints get bounded defaults; explicit timeouts and waveform uploads are preserved',async()=>{
 const h=setup(),paths=['jakoblife/fat_scale','device_app/query_log_v2','device_app/get_device_info','device_app/list_recipe','device/data/list'];
 const jobs=paths.map(path=>h.post('https://api/prod-api/'+path,{}));
 jobs.push(h.post('https://api/prod-api/jakoblife/fat_scale',{},{},{timeout:30000}));
 jobs.push(h.post('https://api/prod-api/waveform',{}));
 assert.deepEqual(h.requests.map(r=>r.timeout),[15000,15000,15000,15000,15000,30000,1200000]);
 h.requests.forEach(r=>r.success({statusCode:200,data:{code:200}}));await Promise.all(jobs);
});
