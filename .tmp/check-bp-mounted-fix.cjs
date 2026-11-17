const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const root='D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/';
const Vue=require(root+'vue');
const runtime=fs.readFileSync(root+'@dcloudio/uni-app-plus/dist/index.v3.js','utf8');
const start=runtime.indexOf('  const LIFECYCLE_HOOKS = ['),end=runtime.indexOf('  function parsePageCreateOptions',start);
assert.ok(start>=0 && end>start);
vm.runInNewContext(runtime.slice(start,end)+'\nlifecycleMixin(Vue);',{Vue});
const errors=[];Vue.config.errorHandler=error=>errors.push(error);
const readComponent=file=>fs.readFileSync(file,'utf8').split('<script>')[1].split('</script>')[0]
  .replace(/^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm,'').replace('export default','globalThis.component =');
let statusCalls=0;
const context=vm.createContext({ReminderIcon:{},MAX_BP_REMINDERS:8,
  createHealthReminderStore:()=>({loadBloodPressure:async()=>({enabled:false,reminders:[]}),isCurrent:()=>true}),
  medicationNotificationStatus:async()=>{statusCalls++;return {healthActions:true,notifications:true,exact:true};},
  uni:{},BloodPressureReminderSettings:{},HealthReminderHistory:{},MedicationEffectReport:{},healthReminderDashboard:{}});
vm.runInContext(readComponent('pages/tabBar/main/Reminders/components/BloodPressureReminderSettings.vue'),context);
const source=context.component;
// Reproduce the reported failure using uni-app's actual lifecycle normalization.
const old={...source,methods:{...source.methods,onShow:source.methods.refreshNotificationStatus},mounted(){this.onShow();},render:h=>h('div')};
delete old.methods.refreshNotificationStatus;
new (Vue.extend(old))().$mount();
assert.ok(errors.some(error=>/this.onShow is not a function/.test(error.message)));
errors.length=0;
const fixed=new (Vue.extend({...source,methods:{...source.methods},render:h=>h('div')}))();
fixed.$mount();
setImmediate(async()=>{
  assert.equal(errors.length,0);assert.equal(statusCalls,1);assert.equal(fixed.notification.healthActions,true);assert.equal(fixed.settings.reminders.length,2);
  vm.runInContext(readComponent('pages/tabBar/main/Reminders/MedicationReminder.vue'),context);
  context.component.onShow.call({viewMode:'bp',$refs:{bpSettings:fixed}});
  await Promise.resolve();assert.equal(statusCalls,2);assert.equal(errors.length,0);
  fixed.$destroy();
  console.log('Reproduced original mounted error with uni-app lifecycle normalization; fixed mount and parent onShow both passed.');
});
