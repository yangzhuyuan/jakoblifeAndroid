const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base=path.join(__dirname,'../pages/tabBar/main/Reminders');
const read=file=>fs.readFileSync(path.join(base,file),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function setup(){
  const memory=new Map([['token','token'],['userid','user'],['URL_APP_IP','server']]);
  const state={profile:{nickName:'Test',birthTime:'1990-12-20',height:171.23456,weight:62.87654,sex:2},posts:[],toasts:[],events:[],nav:[]};
  const uni={getStorageSync:k=>memory.get(k),showToast:o=>state.toasts.push(o),navigateTo:o=>state.nav.push(o)};
  const context=vm.createContext({uni,console,Date});
  vm.runInContext(read('api/healthProfile.js').replace(/export /g,''),context);
  const api=vm.runInContext('({profileForm,profileAge,birthForProfileAge,missingProfileFields,createHealthProfileStore})',context);
  const component=vm.runInContext(read('components/HealthProfileDialog.vue').split('<script>')[1].split('</script>')[0].replace(/import[\s\S]*?from ['"][^'"]+['"]/g,'').replace('export default','component ='),context);
  const page={$url_APP_IP:'server',$t:key=>key,$emit:e=>state.events.push(e),
    $get:async(url,args,headers)=>{state.get={url,args,headers};if(state.waitGet)await state.waitGet;return state.failRead?{code:500}:{code:200,data:plain(state.profile)};},
    $post:async(url,data,headers)=>{state.posts.push({url,data:plain(data),headers});if(state.waitPost)await state.waitPost;return {code:state.failWrite?500:200};}};
  Object.assign(page,component.data());for(const [key,value]of Object.entries(component.methods))page[key]=value.bind(page);
  const mixin=vm.runInContext(read('api/healthReminderDashboard.js').replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'').replace('export default','mixin='),context);
  const entry={$refs:{healthProfile:page}};entry.open=mixin.methods.openHealthReminders.bind(entry);
  return {api,page,entry,state,memory,component};
}
test('all four profile fields are required, with whitespace and nonfinite values treated as missing',()=>{
  const {api}=setup();const complete={name:'A',age:30,height:170,weight:60};assert.deepEqual(plain(api.missingProfileFields(complete)),[]);
  for(const key of Object.keys(complete))for(const value of ['',null,undefined,'  '])assert.ok(api.missingProfileFields({...complete,[key]:value}).includes(key));
  for(const age of [-1,3.5,Infinity,'NaN',151])assert.ok(api.missingProfileFields({...complete,age}).includes('age'));
  assert.equal(api.missingProfileFields({...complete,age:0}).length,0);
});
test('complete server profile enters directly without a modal or any save',async()=>{
  const h=setup();await h.entry.open();assert.equal(h.page.visible,false);assert.equal(h.state.nav.length,1);assert.equal(h.state.posts.length,0);
  assert.equal(h.state.get.url,'server/prod-api/app/user/profile/getInfo');assert.equal(h.state.get.headers.Authorization,'Bearer token');
});
test('each missing field blocks entry until a successful profile save',async()=>{
  for(const missing of ['nickName','birthTime','height','weight']){
    const h=setup();h.state.profile[missing]='';const pending=h.entry.open();await flush();
    assert.equal(h.page.visible,true);assert.equal(h.state.nav.length,0);await h.page.save();assert.equal(h.state.posts.length,0);
    h.page.form={name:'New name',age:36,height:170,weight:60};await h.page.save();await pending;
    assert.equal(h.state.nav.length,1);assert.equal(h.state.posts.length,1);assert.equal(h.page.visible,false);
    assert.equal(h.state.posts[0].url,'server/prod-api/app/user/profile/update_info');
    assert.deepEqual(Object.keys(h.state.posts[0].data).sort(),['birthTime','height','nickName','weight']);
  }
});
test('profile cancel and read failure never navigate or write',async()=>{
  const h=setup();h.state.profile.height=null;const pending=h.entry.open();await flush();h.page.finish(false);await pending;
  assert.equal(h.state.nav.length,0);assert.equal(h.state.posts.length,0);
  h.state.failRead=true;await h.entry.open();assert.equal(h.state.nav.length,0);assert.equal(h.page.visible,false);assert.equal(h.state.toasts.length,1);
});
test('save failure retains editable form and entry can be retried',async()=>{
  const h=setup();h.state.profile.weight=null;const pending=h.entry.open();await flush();h.page.form.weight=65;h.state.failWrite=true;await h.page.save();
  assert.equal(h.page.visible,true);assert.equal(h.page.form.weight,65);assert.equal(h.state.nav.length,0);
  h.state.failWrite=false;await h.page.save();await pending;assert.equal(h.state.nav.length,1);
});
test('rapid entry and save taps result in one request and one navigation',async()=>{
  const h=setup();h.state.profile.height=null;const pending=h.entry.open();await h.entry.open();await flush();h.page.form.height=170;
  let release;h.state.waitPost=new Promise(resolve=>release=resolve);const saving=h.page.save();await h.page.save();assert.equal(h.state.posts.length,1);release();await saving;await pending;assert.equal(h.state.nav.length,1);
});
test('editing an existing profile uses the same dialog even when all fields exist',async()=>{
  const h=setup();const pending=h.page.open();await flush();assert.equal(h.page.visible,true);assert.equal(h.page.required,false);
  h.page.form.name='Changed';await h.page.save();assert.equal(await pending,true);assert.equal(h.state.posts[0].data.nickName,'Changed');assert.deepEqual(h.state.events,['saved']);
});
test('imperial display preserves original cm/kg precision; edits convert to metric without changing units',async()=>{
  const h=setup();h.memory.set('danwei1',0);h.memory.set('danwei2',1);let pending=h.page.open();await flush();await h.page.save();await pending;
  assert.equal(h.state.posts[0].data.height,h.state.profile.height);assert.equal(h.state.posts[0].data.weight,h.state.profile.weight);
  pending=h.page.open();await flush();h.page.form.height=70;h.page.form.weight=150;await h.page.save();await pending;
  assert.equal(h.state.posts[1].data.height,177.8);assert.equal(h.state.posts[1].data.weight,150*0.45359237);assert.equal(h.memory.get('danwei1'),0);assert.equal(h.memory.get('danwei2'),1);
});
test('age/birthday mapping preserves an unchanged birthday and handles leap years',()=>{
  const {api}=setup(),today=new Date(2026,10,16);assert.equal(api.profileAge('1990-12-20',today),35);
  assert.equal(api.birthForProfileAge(35,'1990-12-20',today),'1990-12-20');assert.equal(api.birthForProfileAge(36,'1990-12-20',today),'1989-12-20');
  assert.equal(api.birthForProfileAge(25,'2000-02-29',today),'2001-02-28');assert.equal(api.profileAge('2026-02-30',today),'');
});
for(const stage of ['read','save'])for(const cause of ['account','server','destroy'])test(`${cause} change during profile ${stage} cannot navigate`,async()=>{
  const h=setup();h.state.profile.weight=null;let release;
  if(stage==='read')h.state.waitGet=new Promise(resolve=>release=resolve);
  const pending=h.entry.open();let saving;
  if(stage==='save'){await flush();h.page.form.weight=60;h.state.waitPost=new Promise(resolve=>release=resolve);saving=h.page.save();}
  if(cause==='destroy')h.component.beforeDestroy.call(h.page);else h.memory.set(cause==='account'?'userid':'URL_APP_IP','changed');
  release();if(saving)await saving;if(h.page.visible)h.page.finish(false);await pending;assert.equal(h.state.nav.length,0);
});
