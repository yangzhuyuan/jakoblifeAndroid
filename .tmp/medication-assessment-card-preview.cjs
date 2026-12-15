const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const compilerRoot = 'D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/';
const compiler = require(compilerRoot + 'vue-template-compiler');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const parsed = compiler.parseComponent(read('pages/tabBar/main/Reminders/components/MedicationObservationAssessment.vue'));
assert.deepEqual(compiler.compile(parsed.template.content).errors, []);
const template = parsed.template.content.replace(/(<\/?)view(?=[\s>])/g, '$1div').replace(/(<\/?)text(?=[\s>])/g, '$1span');
const css = parsed.styles.map(s => s.content.replace(/>view/g, '>div').replace(/ text(?=[\s.{])/g, ' span')).join('\n');
const script = parsed.script.content.replace('export default', 'return');
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
const source = ['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5']
  .map(name => read('pages/tabBar/main/Reminders/api/' + name + '.js').replace(/^import[^\n]*\n/gm, '').replace(/\bexport /g, '')).join('\n');
const build = vm.runInNewContext(source + ';buildMedicationReportV5', { Date, Intl });
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
function assessment(days, empty = false) {
  const item = { id:'one', name:'test', enabled:true, times:['12:00'], weekdays:[1,2,3,4,5,6,7] };
  const rows = [], history = [];
  for (let i=0; i<days; i++) {
    const date = new Date(2026, 10, 27-i, 12), ymd = [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
    history.push({kind:'medication',date:ymd,time:'12:00',itemIds:['one'],at:date.getTime(),confirmedAt:date.getTime(),action:'completed'});
    if (!empty) for(const [time,sbp,dbp] of [['11:30:00',121,79],['14:00:00',137,89]]) rows.push({reading_id:ymd+time,measuredAt:new Date(ymd+'T'+time).toISOString(),local_time:ymd+' '+time,timezone:zone,source:'cuff',device_id:'cuff',sbp,dbp});
  }
  return build({days, now:new Date(2026,10,27,23).getTime(), rows, history,
    plan:{medicationStatus:'taking',reminders:[item],versions:[{id:'v',medicationStatus:'taking',timezone:zone,startedAt:new Date(2026,10,1).toISOString(),items:[item]}]}}).observation_assessment;
}
const output = path.join(root, '.tmp', 'medication-assessment-card-preview');
fs.mkdirSync(output, {recursive:true});
(async()=>{
  const browser = await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:1000},deviceScaleFactor:1});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<html><head><meta charset="utf-8"><style>body{margin:0;padding:12px;background:#f1f7fd;font-family:Arial,"Microsoft YaHei",sans-serif}*{box-sizing:border-box}'+css+'</style></head><body><div id="app"></div></body></html>');
    await page.addScriptTag({content:fs.readFileSync(compilerRoot+'vue/dist/vue.js','utf8')});
    await page.evaluate(({template,script,messages,assessment})=>{
      Vue.config.productionTip=false;
      Vue.component('picker',{template:'<div><slot></slot></div>'});
      Vue.mixin({methods:{$t(key,args={}){const text=messages[this.$root.locale][key];if(!text)throw new Error('Missing translation: '+key);return text.replace(/\{([^}]+)\}/g,(_,name)=>String(args[name]));}}});
      const component=new Function(script)();component.template=template;
      window.preview=new Vue({el:'#app',components:{Report:component},data:{locale:'zh-CN',assessment},template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><Report :assessment="assessment"/></div>'});
    },{template,script,messages,assessment:assessment(1)});
    for(const locale of ['zh-CN','en-US','ar','es'])for(const days of [1,3,7]){
      await page.evaluate(({locale,assessment})=>{preview.locale=locale;preview.assessment=assessment;},{locale,assessment:assessment(days)});
      await page.evaluate(()=>Vue.nextTick());
      assert.equal(await page.locator('.matrix-effect').count(),0);
      assert.equal(await page.locator('.matrix-assessment-row').count(),3);
      assert.equal(await page.locator('.matrix-verdict-title').count(),1);
      for(const width of [320,390]){
        await page.setViewportSize({width,height:1000});
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,locale+' '+days+' '+width);
        const overflow=await page.locator('.matrix-assessment-details').evaluate(el=>el.scrollWidth>el.clientWidth+1);
        assert.equal(overflow,false,locale+' card overflow');
      }
      if(days===1)await page.screenshot({path:path.join(output,locale+'.png'),fullPage:true});
    }
    await page.evaluate(assessment=>{preview.assessment=assessment;},assessment(1,true));
    await page.evaluate(()=>Vue.nextTick());
    assert.equal(await page.locator('.matrix-assessment-details').count(),0);
    assert.equal(await page.locator('.matrix-verdict-title').count(),1);
    assert.deepEqual(errors,[]);
    console.log('Vue template, four languages, 1/3/7 days, 320/390px layouts and no-pair state passed.');
    console.log(output);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
