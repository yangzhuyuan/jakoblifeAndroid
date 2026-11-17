const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = process.cwd();
const languageFile = root + '/pages/api/language.js', helperFile = root + '/pages/tabBar/main/Reminders/api/healthReminderText.js';
const beforeLanguage = fs.readFileSync(languageFile, 'utf8'), beforeHelper = fs.readFileSync(helperFile, 'utf8');
const backup = root + '/.tmp/health-reminder-language-before';
fs.mkdirSync(backup, {recursive:true});
for (const [name, value] of [['language.js',beforeLanguage],['healthReminderText.js',beforeHelper]]) fs.writeFileSync(backup+'/'+name, value, {flag:'wx'});
const context = vm.createContext({});
vm.runInContext(beforeHelper.replace(/\bexport /g,'')+';globalThis.originalWords=words',context);
const words = context.originalWords;
const suffixes = {
  today:'今日提醒', all:'查看全部', unset:'暂未设置', health:'标题', intro:'介绍', bp:'血压入口标题', bpIntro:'血压入口说明',
  medication:'用药标题', medIntro:'用药说明', medEntry:'用药入口说明', plan:'提醒计划', measure:'测量血压', take:'服用药物', coming:'血压暂未开放',
  time:'服药时间', repeat:'重复周期', dose:'剂量', every:'每天', analysis:'用药效果分析', analysisIntro:'分析说明',
  report:'分析报告', days7:'近七天', days30:'近三十天', noData:'暂无足够数据', noDataIntro:'数据不足说明', trend:'血压趋势', trendNote:'趋势说明',
  systolic:'收缩压', diastolic:'舒张压', changed:'首末日变化', done:'已记录', unchecked:'未勾选', save:'保存', saving:'保存中', failed:'保存失败',
  loadFailed:'加载失败', analysisFailed:'分析保存失败', loading:'加载中', name:'药品名称', more:'更多设置', add:'添加药品', remove:'删除药品',
  addTime:'添加时间', morning:'上午', afternoon:'下午', noPlan:'暂无计划', tomorrow:'明天', analysisOff:'分析已关闭', analysisHelp:'分析帮助',
  noDose:'未填写剂量', notice:'通知', checkFailed:'记录失败', bpTitle:'血压页面标题', bpEnable:'启用血压提醒', bpHelp:'血压设置说明', bpTimes:'血压提醒时间',
  multiple:'可设置多次', addReminder:'添加提醒', recommended:'推荐测量时间', recMorning:'推荐早晨', recLunch:'推荐午餐后', recEvening:'推荐晚上',
  bpInvalid:'血压时间校验提示', nativeUpdate:'模块更新提示', reminderPermission:'权限提示', settings:'去设置', history:'提醒记录', emptyHistory:'暂无记录',
  measured:'已测量', taken:'已服药', reminded:'已提醒', completed:'已完成', snoozed:'稍后提醒', undone:'取消完成标记', cancelledToday:'当天取消提示',
  todayMeasured:'今日已测量', actionFailed:'操作同步失败', reminderActions:'提醒操作', close:'完成', bpDayComplete:'当天已有测量', removeTime:'删除时间',
  iosUntil:'iOS安排期限', iosRefill:'iOS续排说明', bpDecreased:'平均血压下降', bpIncreased:'平均血压上升', down:'下降', up:'上升', unchanged:'无变化'
};
assert.deepEqual(Object.keys(suffixes).sort(), Object.keys(words).sort());
const keys = Object.fromEntries(Object.entries(suffixes).map(([key,value])=>[key,'健康提醒'+value]));
assert.equal(new Set(Object.values(keys)).size,Object.keys(keys).length);
const original = vm.runInNewContext(beforeLanguage.replace('export default','(')+')');
const quote = value => "'"+value.replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/\r/g,'\\r').replace(/\n/g,'\\n')+"'";
const eol = beforeLanguage.includes('\r\n')?'\r\n':'\n';
let language = beforeLanguage;
for (const [locale, index] of [['zh-CN',0],['en-US',1]]) {
  for(const key of Object.values(keys)) assert.equal(Object.hasOwn(original[locale],key),false,'Existing key: '+key);
  const marker = "\t'"+locale+"': {"+eol;
  assert.ok(language.includes(marker));
  const entries = Object.entries(keys).map(([key,messageKey])=>'\t\t'+messageKey+': '+quote(words[key][index])+',').join(eol)+eol;
  language = language.replace(marker,marker+entries);
}
const helper = '// 文案统一维护在 language.js；这里仅映射提醒模块使用的键。\nconst messageKeys = {\n'+
  Object.entries(keys).map(([key,messageKey])=>'\t'+key+': '+quote(messageKey)+',').join('\n')+
  '\n}\n\nexport function healthReminderText(vm, key) {\n\treturn messageKeys[key] ? vm.$t(messageKeys[key]) : key\n}\n\n'+
  beforeHelper.slice(beforeHelper.indexOf('export function reminderDisplayTime')).replace(/\r\n/g,'\n');
fs.writeFileSync(languageFile,language);
fs.writeFileSync(helperFile,helper.replace(/\n/g,eol));
const migrated = vm.runInNewContext(language.replace('export default','(')+')');
for (const locale of Object.keys(original)) for (const [key,value] of Object.entries(original[locale])) assert.equal(migrated[locale][key],value,'Changed existing translation: '+key);
const Vue = require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue');
const VueI18n = require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-i18n');
Vue.use(VueI18n);
const i18n=new VueI18n({locale:'zh-CN',messages:migrated}), page=new Vue({i18n});
const helperContext=vm.createContext({});vm.runInContext(helper.replace(/\bexport /g,''),helperContext);
const translate=vm.runInContext('healthReminderText',helperContext),time=vm.runInContext('reminderDisplayTime',helperContext);
for(const [locale,index] of [['zh-CN',0],['en-US',1]]){
  i18n.locale=locale;
  for(const key of Object.keys(words))assert.equal(translate(page,key),words[key][index],locale+': '+key);
  assert.equal(time(page,'20:00'),index===0?'08:00 下午':'08:00 PM');
}
console.log('Migrated '+Object.keys(words).length+' translation pairs; both locales and all existing translations verified with VueI18n.');
