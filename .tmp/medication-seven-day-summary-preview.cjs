const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),read=file=>fs.readFileSync(path.join(root,file),'utf8');
const compiler=require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const {chromium}=require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1205-35-0_26.1205.35.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const strip=text=>text.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm,'');
const components=['MedicationObservationAssessment','MedicationSevenDayReport','MedicationReportV3'].map(name=>{
  const parsed=compiler.parseComponent(read('pages/tabBar/main/Reminders/components/'+name+'.vue'));
  assert.deepEqual(compiler.compile(parsed.template.content).errors,[],name);
  return {name,template:parsed.template.content.replace(/(<\/?)view(?=[\s>])/g,'$1div').replace(/(<\/?)text(?=[\s>])/g,'$1span'),
    css:parsed.styles.map(s=>s.content.replace(/\bview\b/g,'div').replace(/(?<![-\w])text(?![-\w])/g,'span')).join('\n'),
    script:strip(parsed.script.content).replace('export default','return')};
});
const apiSource=['healthReminders','medicationEffectTrend','medicationAnalysisV3','medicationObservationAssessment','medicationReportV5','medicationSevenDayReport']
  .map(name=>strip(read('pages/tabBar/main/Reminders/api/'+name+'.js')).replace(/\bexport /g,'')).join('\n');
const messages=vm.runInNewContext(read('pages/api/language.js').replace('export default','(')+')');
const output=path.join(__dirname,'medication-seven-day-summary-preview');fs.mkdirSync(output,{recursive:true});
(async()=>{
  const browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:900},deviceScaleFactor:2}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<html><head><meta charset="utf-8"><style>body{margin:0;padding:14px;background:#f1f7fd;font-family:"Microsoft YaHei",Arial,sans-serif}*{box-sizing:border-box}button{font:inherit;border:0}'+components.map(c=>c.css).join('\n')+'</style></head><body><div id="app"></div></body></html>');
    await page.addScriptTag({content:fs.readFileSync('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js','utf8')});
    await page.addScriptTag({content:apiSource});
    await page.evaluate(({components,messages})=>{
      window.getDeviceTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;window.uni={$on(){},$off(){}};
      Vue.config.productionTip=false;
      Vue.mixin({methods:{$t(key,args={}){const value=messages[this.$root.locale][key];if(!value)throw Error('Missing text '+key);return value.replace(/\{([^}]+)\}/g,(_,name)=>args[name]);}}});
      Vue.component('picker',{props:['range','value'],template:'<div><slot/></div>'});
      const daily=new Function(components[0].script)();daily.template=components[0].template;
      const weekly=new Function(components[1].script)();weekly.template=components[1].template;
      const parent=new Function('MedicationObservationAssessment','MedicationSevenDayReport',components[2].script)(daily,weekly);parent.template=components[2].template;
      parent.methods.loadReport=function(){
        const mode=this.$root.mode,now=new Date(2026,10,27,23).getTime(),zone=getDeviceTimeZone();
        const item={id:'med',enabled:true,times:['12:00'],weekdays:[1,2,3,4,5,6,7]};
        const plan={medicationStatus:'taking',reminders:[item],versions:[{id:'v',startedAt:new Date(2026,10,1).toISOString(),timezone:zone,medicationStatus:'taking',items:[item]}]};
        const rows=[],history=[],valid=mode==='missing'||mode==='missing-low'?4:mode==='low'?7:5;
        const green=mode==='good'?4:mode==='fair'?3:mode==='poor'?2:6;
        for(let i=0;i<valid;i++){
          const day=21+i,date='2026-11-'+day,after=(mode==='low'||mode==='missing-low')&&i===valid-1?[85,55]:i<green?[125,75]:[145,90];
          for(const [hour,minute,sbp,dbp]of [[11,30,150,95],[14,0,...after]])rows.push({measuredAt:new Date(2026,10,day,hour,minute).toISOString(),timezone:zone,source:'cuff',device_id:'Cuff',sbp,dbp});
          history.push({kind:'medication',itemIds:['med'],date,time:'12:00',action:'completed',at:new Date(2026,10,day,12).getTime()});
        }
        this.dailyReportInput={now,plan,history,rows,days:7,reminderBased:true,displayTimezone:zone,bpHistoryStatus:'ready'};
        this.report=buildMedicationReportV5(this.dailyReportInput);
      };
      window.preview=new Vue({el:'#app',components:{MedicationReportV3:parent},data:{locale:'zh-CN',mode:'good',refresh:0},
        template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><MedicationReportV3 ref="report" daily-navigation enabled :refresh-key="refresh"/></div>'});
    },{components,messages});
    await page.waitForSelector('.seven-report');
    for(const [mode,conclusion,rate]of [['good','GOOD','80.0%'],['fair','FAIR','60.0%'],['poor','POOR','40.0%'],['low','LOW','85.7%'],['missing','INSUFFICIENT',null],['missing-low','INSUFFICIENT',null]]){
      await page.evaluate(mode=>{preview.mode=mode;preview.refresh++;},mode);await page.waitForSelector('.result-'+conclusion);
      assert.equal(await page.locator('.seven-table .seven-row').count(),6);
      if(rate)assert.equal(await page.locator('.seven-rate-value').innerText(),rate);else assert.equal(await page.locator('.seven-rate-value').count(),0);
      assert.equal(await page.locator('.seven-risk').count(),mode==='missing-low'?1:0);
      await page.locator('.seven-report').screenshot({path:path.join(output,mode+'.png')});
    }
    for(const locale of ['zh-CN','en-US','ar','es'])for(const width of [320,390,768]){
      await page.setViewportSize({width,height:900});await page.evaluate(locale=>{preview.locale=locale;preview.mode='good';preview.refresh++;},locale);
      await page.waitForSelector('.result-GOOD');
      const layout=await page.locator('.seven-report').evaluate(el=>({width:el.clientWidth,scroll:el.scrollWidth,
        top:el.getBoundingClientRect().top,previousBottom:el.previousElementSibling.getBoundingClientRect().bottom,
        overflow:[...el.querySelectorAll('*')].filter(node=>node.scrollWidth>node.clientWidth+2&&node.clientWidth>0).map(node=>node.className)}));
      assert.ok(layout.scroll<=layout.width+1,JSON.stringify({locale,width,layout}));
      assert.ok(layout.top>=layout.previousBottom);assert.deepEqual(layout.overflow,[],JSON.stringify({locale,width,layout}));
      if(width===390)await page.locator('.seven-report').screenshot({path:path.join(output,locale+'.png')});
    }
    assert.deepEqual(errors,[]);console.log('Compiled 3 templates; checked 6 result states, 4 languages, 3 screen widths; no browser errors. '+output);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
