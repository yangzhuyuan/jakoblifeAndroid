const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),vm=require('node:vm');
const root=process.cwd(),compiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const styleCompiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli-vite/node_modules/@vue/compiler-sfc');
const files={BloodPressureReminderSettings:'pages/tabBar/main/Reminders/components/BloodPressureReminderSettings.vue',HealthReminderHistory:'pages/tabBar/main/Reminders/components/HealthReminderHistory.vue',ReminderIcon:'pages/tabBar/main/Reminders/components/ReminderIcon.vue',MedicationEffectReport:'pages/tabBar/main/Reminders/components/MedicationEffectReport.vue',HealthReminderCard:'pages/tabBar/main/Reminders/HealthReminderCard.vue',MedicationReminder:'pages/tabBar/main/Reminders/MedicationReminder.vue'};
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const imports=/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?/gm;
const htmlTags=source=>source.replace(/<(\/?)(view|text|scroll-view|switch|image)(?=[\s/>])/g,(_,slash,tag)=>'<'+slash+(tag==='text'?'span':tag==='switch'?'preview-toggle':tag==='image'?'img':'div'));
const parts={};
for(const [name,file] of Object.entries(files)){
  const part=compiler.parseComponent(read(file));
  const compiled=compiler.compile(part.template.content);
  if(compiled.errors.length) throw Error(file+': '+compiled.errors.join('\n'));
  const script=part.script.content.replace(imports,'').replace('export default','const '+name+' =');
  new vm.Script(script);
  const css=part.styles.map(x=>htmlTags(x.content).replace(/\bview\b/g,'div').replace(/\btext(?=\s*[{:>])/g,'span')).join('\n');
  parts[name]={script,template:htmlTags(part.template.content),css:styleCompiler.compileStyle({source:css,id:'data-v-preview-'+name,scoped:true}).code};
}
const summary=compiler.parseComponent(read('pages/tabBar/main/Health_Summary_Panel.vue'));
if(compiler.compile(summary.template.content).errors.length) throw Error('Health summary template errors');
console.log('Vue 2 templates and scripts compiled: '+(Object.keys(files).length+1)+' components');
if(process.argv.includes('--check')) process.exit(0);
const moduleFiles=['medicationReminder','bloodPressureReminder','healthReminders','healthReminderText','medicationEffectTrend','reminderKeepAliveState','healthReminderPending','healthReminderDashboard'];
const modules=moduleFiles.map(name=>'{'+read('pages/tabBar/main/Reminders/api/'+name+'.js').replace(imports,'').replace(/export default/,'globalThis.healthReminderDashboard =').replace(/export (function|const) (\w+)/g,'$1 $2').replace(/\b(function|const) (\w+)/g,'$1 $2')+'\n'+(name==='healthReminderDashboard'?'':([...read('pages/tabBar/main/Reminders/api/'+name+'.js').matchAll(/export (?:function|const) (\w+)/g)].map(m=>'globalThis.'+m[1]+'='+m[1]+';').join('')))+'}').join('\n');
const icons=JSON.parse(read('uni_modules/uni-icons/components/uni-icons/icons.js').replace('export default','').trim().replace(/;$/,''));
const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
function preview(url){
 const mode=url.searchParams.get('mode')||'overview',lang=url.searchParams.get('lang')||'zh-CN',state=url.searchParams.get('state')||'empty';
 return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
 *{box-sizing:border-box}body{margin:0;font-family:Arial,'Microsoft YaHei',sans-serif;background:#f1f8ff}button,input,textarea{font-family:inherit}button{border:0;cursor:pointer;display:block}input,textarea{border:0;background:transparent}button[disabled]{opacity:.6}.nav{height:44px;background:#008dff;color:#fff;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700}.card-wrap{padding:16px}.uni-icons{font-family:uniicons;line-height:1;flex-shrink:0}.preview-switch{display:block;width:48px;height:29px;border-radius:22px;background:#ddd;padding:2px;flex-shrink:0}.preview-switch.on{background:#26b80b}.preview-switch>i{display:block;width:25px;height:25px;border-radius:50%;background:white;box-shadow:0 1px 3px #999}.preview-switch.on>i{margin-left:19px}@font-face{font-family:uniicons;src:url('/uniicons.ttf')}
 ${Object.values(parts).map(x=>x.css).join('\n')} .save-button,.bp-save{width:100%} ${mode==='bp'?'.nav{background:#f3faff;color:#101820}':''}</style><div class="nav">${lang.startsWith('en')?(mode==='medication'?'Medication Reminder':mode==='bp'?'Blood Pressure Reminder':mode==='card'?'Home':'Health Reminders'):(mode==='medication'?'用药提醒':mode==='bp'?'血压测量提醒':mode==='card'?'首页':'健康提醒')}</div><div id="app"></div><script src="/vue.js"></script><script src="/ucharts.js"></script><script>
 const locale=${JSON.stringify(lang)},mode=${JSON.stringify(mode)},state=${JSON.stringify(state)},dictionary=${JSON.stringify(messages[lang])};
 const memory=new Map([['token','preview'],['userid','preview'],['URL_APP_IP','local']]), bus=new Vue();
 const database=new Map();const medicine={id:'preview-med',name:locale.startsWith('en')?'Medication':'服用降压药',dose:locale.startsWith('en')?'1 tablet':'1 片',note:'',sound:'system',enabled:true,times:['09:00'],weekdays:[1,2,3,4,5,6,7]};
 if(state!=='empty'){database.set('MedicationReminder',{version:1,reminders:[medicine]});database.set('MedicationEffectAnalysis',{version:1,enabled:true,days:7});}
 if(state==='both')database.set('BloodPressureReminder',{version:1,enabled:true,reminders:['08:00','20:00'].map((time,index)=>({id:'preview-bp'+index,enabled:true,times:[time],weekdays:[1,2,3,4,5,6,7]}))});
 globalThis.require=name=>'/reminder-assets/'+name.split('/').pop();globalThis.uni={getStorageSync:key=>memory.get(key)||'',setStorageSync:(key,value)=>memory.set(key,value),removeStorageSync:key=>memory.delete(key),getLocale:()=>locale,$on:bus.$on.bind(bus),$off:bus.$off.bind(bus),$emit:bus.$emit.bind(bus),navigateTo:({url})=>{location.href='/preview?mode='+ (url.includes('overview')?'overview':url.includes('view=bp')?'bp':'medication')+'&lang='+locale+'&state='+state},redirectTo:()=>{},setNavigationBarTitle:()=>{},setNavigationBarColor:()=>{},showActionSheet:({itemList,success})=>{console.log(itemList);success({tapIndex:0})},showToast:({title})=>console.log(title),showModal:({content,success})=>{console.log(content);success&&success({confirm:true})}};
 ${modules}
 const status={available:true,notifications:true,exact:true,healthActions:true};const refreshHealthReminderRuntime=async()=>{};const performHealthReminderAction=async(vm,slot,action)=>{await vm.createHealthStore().recordEvent({id:'preview-'+Date.now(),at:Date.now(),scheduledAt:slot.at,kind:slot.kind,date:slot.date,time:slot.time,itemIds:slot.items.map(x=>x.id),label:slot.label,action});uni.$emit(HEALTH_REMINDERS_CHANGED)};const applyMedicationNotifications=async()=>{},medicationNotificationAccount=()=>({token:'preview',userId:'preview',baseUrl:'local'}),medicationNotificationStatus=async()=>status,openMedicationNotificationSettings=async()=>{},previewMedicationSound=async()=>{};
 Vue.prototype.$t=key=>dictionary[key]||key;Vue.prototype.$i18n={locale};Vue.prototype.$url_APP_IP='local';Vue.prototype.$url_query_log_v2='/pressure';Vue.prototype.$get=async(url,{dataType})=>({code:200,rows:database.has(dataType)?[{dataType,data:JSON.stringify(database.get(dataType))}]:[]});Vue.prototype.$post=async(url,data)=>{if(url.endsWith('/pressure'))return {code:200,data:state==='report'?Array.from({length:7},(_,i)=>{const day=new Date();day.setDate(day.getDate()-6+i);return {dateTime:localReminderDate(day),object:{details:[{highPressure:145-i,lowPressure:90-i/2}]}}}):[]};database.set(data.dataType,JSON.parse(data.data));return {code:200}};
 const glyphs=${JSON.stringify(icons.glyphs)};
 Vue.component('uni-icons',{props:['type','size','color'],computed:{glyph(){return String.fromCodePoint(parseInt((glyphs.find(g=>g.font_class===this.type)||{}).unicode||'e64e',16))}},template:${JSON.stringify('<span class="uni-icons" :style="{fontSize:size+\'px\',color}">{{glyph}}</span>')}});
 Vue.component('preview-toggle',{props:['checked','disabled'],template:${JSON.stringify('<div class="preview-switch" :class="{on:checked}" @click="!disabled && $emit(\'change\',{detail:{value:!checked}})"><i></i></div>')}});
 Vue.component('picker',{props:['range','value'],template:${JSON.stringify('<div @click="$emit(\'change\',{detail:{value:Array.isArray(value)?[(value[0]+1)%24,value[1]]:Number(!value)}})"><slot/></div>')}});
 Vue.component('qiun-data-charts',{props:['type','opts','chartData'],template:'<canvas ref="canvas" style="width:100%;height:220px"></canvas>',mounted(){this.draw()},watch:{chartData(){this.draw()}},methods:{draw(){this.$nextTick(()=>{const canvas=this.$refs.canvas;canvas.width=canvas.clientWidth;canvas.height=220;new uCharts({...this.opts,type:this.type,context:canvas.getContext('2d'),width:canvas.width,height:220,categories:this.chartData.categories,series:this.chartData.series,animation:false});})}}});
 ${Object.entries(parts).sort(([a],[b])=>['ReminderIcon','MedicationEffectReport','HealthReminderHistory','BloodPressureReminderSettings','HealthReminderCard','MedicationReminder'].indexOf(a)-['ReminderIcon','MedicationEffectReport','HealthReminderHistory','BloodPressureReminderSettings','HealthReminderCard','MedicationReminder'].indexOf(b)).map(([name,p])=>p.script+';'+name+'._scopeId='+JSON.stringify('data-v-preview-'+name)+';'+name+'.template='+JSON.stringify(p.template)+';Vue.component('+JSON.stringify(name)+','+name+');').join('\n')}
 const options=mode==='card'?{template:'<div class="card-wrap"><HealthReminderCard/></div>'}:MedicationReminder;
 globalThis.page=new Vue({...options,mounted(){if(mode!=='card'){MedicationReminder.onLoad.call(this,{view:mode});MedicationReminder.onShow.call(this)}}}).$mount('#app');
 </script>`;
}
http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1:4182');res.setHeader('Content-Type','text/html;charset=utf-8');
 if(url.pathname==='/'){const mode=url.searchParams.get('mode')||'overview',state=url.searchParams.get('state')||'empty',width=Number(url.searchParams.get('width')||375);return res.end('<style>body{margin:12px;background:#cbd9e6}main{display:flex;gap:16px}iframe{border:0;width:'+width+'px;height:900px}</style><main>'+['zh-CN','en-US'].map(lang=>'<iframe src="/preview?mode='+mode+'&state='+state+'&lang='+lang+'"></iframe>').join('')+'</main>');}
 if(url.pathname==='/preview')return res.end(preview(url));
 if(url.pathname==='/vue.js'){res.setHeader('Content-Type','application/javascript');return res.end(fs.readFileSync('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js'));}
 if(url.pathname.startsWith('/reminder-assets/')){res.setHeader('Content-Type',url.pathname.endsWith('.jpg')?'image/jpeg':'image/svg+xml');return res.end(fs.readFileSync(path.join(root,'pages/tabBar/main/Reminders/assets',path.basename(url.pathname))));}
 if(url.pathname==='/ucharts.js'){res.setHeader('Content-Type','application/javascript');return res.end(read('uni_modules/qiun-data-charts/js_sdk/u-charts/u-charts.js').replace('export default uCharts;',''));}
 if(url.pathname==='/uniicons.ttf'){res.setHeader('Content-Type','font/ttf');return res.end(fs.readFileSync(path.join(root,'uni_modules/uni-icons/components/uni-icons/uniicons.ttf')));}
 res.statusCode=404;res.end();
}).listen(4182,'127.0.0.1',()=>console.log('Reminder preview: http://127.0.0.1:4182'));
