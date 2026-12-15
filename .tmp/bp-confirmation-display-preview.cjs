const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const compiler = require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const { chromium } = require('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright');
const components = ['MedicationObservationAssessment', 'MedicationReportV3'].map(name => {
  const parsed = compiler.parseComponent(read('pages/tabBar/main/Reminders/components/' + name + '.vue'));
  const compiled = compiler.compile(parsed.template.content);
  assert.deepEqual(compiled.errors, [], name + ' template');
  return { name, template: parsed.template.content.replace(/(<\/?)view(?=[\s>])/g,'$1div').replace(/(<\/?)text(?=[\s>])/g,'$1span'), css: parsed.styles.map(s => s.content.replace(/>view/g,'>div').replace(/ text(?=[\s.{])/g,' span')).join('\n'),
    script: parsed.script.content.replace(/\s*import[\s\S]*?from\s+['"][^'"]+['"];?/g, '').replace('export default', 'return') };
});
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
const apiSource = ['healthReminders', 'medicationEffectTrend', 'medicationAnalysisV3', 'medicationObservationAssessment', 'medicationReportV5'].map(name =>
  read('pages/tabBar/main/Reminders/api/' + name + '.js').replace(/^import .*$/gm, '').replace(/\bexport /g, '')).join('\n');
const output = path.join(root, '.tmp', 'bp-confirmation-display-preview');
fs.mkdirSync(output, { recursive: true });
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 900 }, deviceScaleFactor: 2 });
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.setContent('<html><head><meta charset="utf-8"><style>body{margin:0;padding:16px;background:#f1f7fd;font-family:"Microsoft YaHei",Arial,sans-serif}view{display:block}text{display:inline}button{font:inherit;border:0}.preview-save{background:linear-gradient(100deg,#08b3f5,#0875f9);border-radius:30px;text-align:center;color:white;font-weight:bold;font-size:19px;padding:12px;margin-bottom:22px}*{box-sizing:border-box}' + components.map(c => c.css).join('\n') + '</style></head><body><div id="app"></div></body></html>');
    await page.addScriptTag({ content: fs.readFileSync('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue/dist/vue.js', 'utf8') });
    await page.addScriptTag({ content: apiSource });
    await page.evaluate(({ components, messages }) => {
      window.messages = messages; window.fixtureMode = 'complete';
      Vue.config.productionTip = false;
      Vue.component('picker', { props:['range','value'], template:'<div><slot></slot></div>' });
      Vue.component('qiun-data-charts', { template:'<div>Chart preview</div>' });
      Vue.mixin({ methods: { $t(key, args = {}) { const text = messages[this.$root.locale][key] || key; return text.replace(/\{([^}]+)\}/g, (_, name) => String(args[name])); } } });
      window.getDeviceTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
      window.HEALTH_REMINDERS_CHANGED='HEALTH_REMINDERS_CHANGED'; window.uni = { setClipboardData() {}, showToast() {}, $on() {}, $off() {} };
      const child = new Function(components[0].script)(); child.template = components[0].template;
      const parent = new Function('MedicationObservationAssessment', components[1].script)(child); parent.template = components[1].template;
      parent.methods.loadReport = function () {
        const now = new Date(2026, 10, 27, 23, 59).getTime();
        const item = { id:'med', name:'test', times:['12:00'], weekdays:[1,2,3,4,5,6,7], enabled:true };
        const plan = { medicationStatus:'taking', reminders:[item], target:{source:'doctor',confirmed:true,sbp:135,dbp:85},
          versions:[{id:'v1',medicationStatus:'taking',startedAt:new Date(2026,10,1).toISOString(),timezone:getDeviceTimeZone(),items:[item]}] };
        const rows = [], history = [], bpHistory = [], after = [[124,76],[128,78],[139,88],[130,80],[139,88],[132,82],[139,89]];
        after.forEach((values, index) => {
          const day = 20 + index;
          if(window.fixtureMode === 'empty') return;
          if(window.fixtureMode === 'missing' && index < 3) return;
          for(const [hour,minute,sbp,dbp] of [[11,30,151,94],[14,0,...values]]) rows.push({measuredAt:new Date(2026,10,day,hour,minute).toISOString(),sbp,dbp,device_id:'Cuff',source:'cuff',mode:'manual',quality_flag:'valid',timezone:getDeviceTimeZone()});
          history.push({kind:'medication',itemIds:['med'],date:'2026-11-'+day,time:'12:00',action:'completed',at:new Date(2026,10,day,12).getTime(),actualAt:new Date(2026,10,day,12).toISOString()});
        });
        if (['confirmation','confirmation-missing','confirmation-device'].includes(window.fixtureMode)) {
          history.forEach(event=>delete event.actualAt);
          if(window.fixtureMode==='confirmation-missing') rows.forEach((row,index)=>{if(index%2)row.measuredAt=new Date(history[Math.floor(index/2)].at+60000).toISOString();});
          if(window.fixtureMode==='confirmation-device') rows.forEach(row=>delete row.source);
        }
        if (window.fixtureMode === 'unknown') { plan.medicationStatus='unknown'; rows.forEach(row=>delete row.source); history.length=0; }
        if (window.fixtureMode === 'device') { rows.forEach(row=>delete row.source); }
        if (window.fixtureMode === 'no-target') { plan.target=null; }
        if (['stable','no-response','rising','low-risk'].includes(window.fixtureMode)) {
          const values={stable:[[120,75],[120,75]],'no-response':[[150,95],[149,94]],rising:[[140,85],[155,95]],'low-risk':[[120,75],[85,55]]}[window.fixtureMode];
          rows.forEach((row,index)=>{[row.sbp,row.dbp]=values[index%2];});
        }
        if (window.fixtureMode === 'screenshot') {
          plan.medicationStatus='unknown';plan.target=null;rows.length=0;history.length=0;
          for(const [hour,minute,sbp,dbp] of [[12,19,105,68],[14,49,106,70],[14,58,94,66]])
            rows.push({measuredAt:new Date(2026,10,25,hour,minute).toISOString(),sbp,dbp,device_id:'Cuff'});
        }
        if (window.fixtureMode === 'time-edit') {
          const changedAt=new Date(2026,10,26,23).toISOString();
          plan.versions[0].endedAt=changedAt;
          const changed={...item,times:['13:00']};plan.reminders=[changed];
          plan.versions.push({...plan.versions[0],id:'v2',startedAt:changedAt,endedAt:null,items:[changed]});
        }
        if(['bp-confirmed-only','bp-confirmed-readings'].includes(window.fixtureMode)){
          const today={...history[history.length-1],date:'2026-11-27',at:new Date(2026,10,27,12).getTime()};history.push(today);
          rows.push(...[[-30,151,94],[1,130,80]].map(([minutes,sbp,dbp])=>({measuredAt:new Date(today.at+minutes*60000).toISOString(),sbp,dbp,device_id:'Cuff',source:'cuff',mode:'manual',quality_flag:'valid',timezone:getDeviceTimeZone()})));
          history.forEach(event=>{delete event.actualAt;bpHistory.push({...event,kind:'bp',itemIds:['bp'],at:event.at+60000});});
          if(window.fixtureMode==='bp-confirmed-only')rows.length=0;
          else rows.forEach((row,index)=>{if(index%2)row.measuredAt=new Date(history[Math.floor(index/2)].at+60000).toISOString();});
        }
        this.report = {...buildMedicationReportV5({rows,history,bpHistory,plan,days:this.selectedDays,now,calendarWeek:true}),reminder_observation:null};
        this.loading=false;this.failed=false;this.latestReading=null;this.detailsVisible=false;
      };
      window.preview = new Vue({ el:'#app', components:{MedicationReportV3:parent}, data:{days:7,locale:'zh-CN'},
        template:'<div :dir="locale===\'ar\'?\'rtl\':\'ltr\'"><div class="preview-save">{{ $t(\'保存\') }}</div><MedicationReportV3 ref="report" :enabled="true" :days="days" @days-change="days=$event" /></div>' });
    }, { components, messages });
    await page.waitForSelector('.matrix-verdict-title');
    assert.match(await page.locator('.matrix-verdict-title').innerText(), /血压部分达标/);
    assert.match(await page.locator('.matrix-metrics').innerText(), /151\/94/);
    assert.match(await page.locator('.matrix-metrics').innerText(), /135\/84.8/);
    assert.match(await page.locator('.matrix-metrics').innerText(), /16\/9.3/);
    assert.match(await page.locator('.matrix-metrics').innerText(), /50\.0%/);
    assert.equal(await page.locator('.matrix-day').count(), 7);
    assert.deepEqual(await page.locator('.day-label').allTextContents(),['周一','周二','周三','周四','周五','周六','周日']);
    assert.deepEqual(await page.locator('.day-date').allTextContents(),['11-23','11-24','11-25','11-26','11-27','11-28','11-29']);
    assert.match(await page.locator('.matrix-effect').innerText(),/用药前后观察结果/);
    assert.match(await page.locator('.matrix-effect').innerText(),/血压明显下降/);
    assert.match(await page.locator('.matrix-effect').innerText(),/收缩压下降16 mmHg；舒张压下降9.3 mmHg/);
    assert.equal(await page.locator('.day-effect').count(),4);
    assert.equal(await page.locator('.day-upcoming').count(),2);
    await page.locator('.day-upcoming').first().click();
    assert.match(await page.locator('.matrix-day-detail').innerText(),/尚未到该日期/);
    await page.locator('.matrix-day').nth(1).click();
    assert.match(await page.locator('.matrix-day-detail').innerText(), /未达标/);
    await page.locator('.matrix-day').nth(1).click();
    await page.locator('.matrix-info').click();assert.equal(await page.locator('.matrix-rate-info').count(),1);
    await page.locator('.matrix-info').click();
    await page.locator('.matrix-tab').nth(1).click();await page.waitForFunction(()=>preview.days===3&&preview.$refs.report.report.window.days===3);
    assert.equal(await page.locator('.matrix-day').count(),3);
    assert.deepEqual(await page.locator('.day-label').allTextContents(),['第1天','第2天','第3天']);
    await page.locator('.matrix-tab').nth(2).click();
    await page.waitForFunction(()=>preview.$refs.report.report.window.days===7);
    for(const [locale,width]of[['zh-CN',390],['en-US',390],['ar',390],['es',360]]){
      await page.setViewportSize({width,height:900});await page.evaluate(locale=>{preview.locale=locale;},locale);await page.evaluate(()=>Vue.nextTick());
      assert.deepEqual(await page.locator('.day-label').allTextContents(),['周一','周二','周三','周四','周五','周六','周日'].map(key=>messages[locale][key]));
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'horizontal overflow '+locale);
      const overflowing=await page.locator('.metric-value').evaluateAll(nodes=>nodes.filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.textContent));
      assert.deepEqual(overflowing,[],'metric overflow '+locale);
      await page.screenshot({path:path.join(output,locale+'.png'),fullPage:true});
    }
    await page.setViewportSize({width:320,height:900});
    await page.evaluate(()=>{const group=preview.$refs.report.report.observation_assessment.groups[0];group.before={sbp:130.5,dbp:82.5};group.after={sbp:110.1,dbp:72.2};group.change={sbp:20.4,dbp:10.3,state:'CLEAR_DROP'};});
    await page.evaluate(()=>Vue.nextTick());
    assert.deepEqual(await page.locator('.metric-value').evaluateAll(nodes=>nodes.filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.textContent)),[],'decimal metrics at 320px');
    await page.setViewportSize({width:390,height:900});
    await page.evaluate(()=>{preview.locale='zh-CN';fixtureMode='missing';preview.$refs.report.loadReport();});await page.evaluate(()=>Vue.nextTick());
    assert.equal(await page.locator('.day-missing').count(),1);
    await page.screenshot({path:path.join(output,'missing.png'),fullPage:true});
    await page.evaluate(()=>{fixtureMode='empty';preview.$refs.report.loadReport();});await page.evaluate(()=>Vue.nextTick());
    assert.equal(await page.locator('.day-missing').count(),5);assert.equal(await page.locator('.day-upcoming').count(),2);assert.ok(!(await page.locator('.matrix-metrics').innerText()).includes('0.0%'));
    await page.screenshot({path:path.join(output,'empty.png'),fullPage:true});
    console.log('Pending icon alignment:',await page.locator('.matrix-verdict-pending').evaluate(node=>{const circle=node.getBoundingClientRect(),dots=node.querySelector('.matrix-verdict-dots').getBoundingClientRect();return {horizontalOffset:dots.x+dots.width/2-circle.x-circle.width/2,verticalOffset:dots.y+dots.height/2-circle.y-circle.height/2};}));
    await page.evaluate(()=>{preview.locale='zh-CN';fixtureMode='unknown';preview.$refs.report.loadReport();});await page.evaluate(()=>Vue.nextTick());
    assert.equal(await page.locator('.report-readings,.report-reading').count(),0);
    assert.equal(await page.locator('.matrix-measurement-summary').count(),1);
    assert.match(await page.locator('.matrix-measurement-summary').innerText(),/143\/89.4/);
    assert.match(await page.locator('.matrix-verdict-title').innerText(),/当前用药状态待确认/);
    assert.equal(await page.locator('.day-measured').count(),4);
    assert.equal(await page.locator('.day-mean').count(),4);
    await page.evaluate(()=>{fixtureMode='device';preview.$refs.report.loadReport();});await page.evaluate(()=>Vue.nextTick());
    assert.equal(await page.locator('.matrix-verdict-title').innerText(),'来源：设备');
    assert.equal(await page.evaluate(()=>preview.$refs.report.report.observation_assessment.groups[0].pairedDays),0);
    assert.match(await page.locator('.matrix-effect').innerText(),/血压记录变化/);
    assert.match(await page.locator('.matrix-effect').innerText(),/不能据此判断用药有效或无效/);
    for(const [locale,width]of[['zh-CN',390],['en-US',390],['ar',390],['es',360]]){
      await page.setViewportSize({width,height:900});await page.evaluate(locale=>{preview.locale=locale;},locale);await page.evaluate(()=>Vue.nextTick());
      assert.equal(await page.locator('.matrix-verdict-title').innerText(),messages[locale]['矩阵设备来源说明']);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'summary horizontal overflow '+locale);
      assert.deepEqual(await page.locator('.metric-value,.day-mean').evaluateAll(nodes=>nodes.filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.textContent)),[],'summary values overflow '+locale);
      await page.screenshot({path:path.join(output,'summary-'+locale+'.png'),fullPage:true});
    }
    await page.setViewportSize({width:390,height:900});
    await page.evaluate(()=>{preview.locale='zh-CN';fixtureMode='screenshot';preview.days=3;});
    await page.waitForFunction(()=>preview.$refs.report.report.window.days===3);
    assert.equal(await page.locator('.day-measured').count(),1);assert.equal(await page.locator('.day-missing').count(),2);
    assert.match(await page.locator('.matrix-measurement-summary').innerText(),/101.7\/68/);
    assert.match(await page.locator('.matrix-verdict-detail').innerText(),/1 \/ 3 天共 3 次测量/);
    await page.locator('.day-measured').click();
    assert.match(await page.locator('.matrix-day-detail').innerText(),/平均测量血压 101.7\/68 mmHg/);
    assert.match(await page.locator('.matrix-day-detail').innerText(),/当天已有测量/);
    assert.match(await page.locator('.matrix-day-detail').innerText(),/记录显示血压下降/);
    assert.match(await page.locator('.matrix-day-detail').innerText(),/收缩压下降11 mmHg；舒张压下降2 mmHg/);
    await page.screenshot({path:path.join(output,'three-day-integrated-report.png'),fullPage:true});
    await page.locator('.day-missing').first().click();
    assert.match(await page.locator('.matrix-day-detail').innerText(),/当天没有可用的血压测量/);
    await page.evaluate(()=>{fixtureMode='time-edit';preview.days=7;});
    await page.waitForFunction(()=>preview.$refs.report.report.window.days===7);
    assert.equal(await page.evaluate(()=>preview.$refs.report.report.observation_assessment.groups[0].pairedDays),4);
    assert.equal(await page.locator('.matrix-measurement-summary').count(),0);
    await page.screenshot({path:path.join(output,'retained-history-after-time-edit.png'),fullPage:true});
    for(const [mode,title,result]of[
      ['no-target','血压明显下降','血压明显下降'],['stable','血压持续控制良好','血压无明显变化'],
      ['no-response','未观察到明显降压反应','血压无明显变化'],['rising','血压持续控制不佳','血压明显上升'],
      ['low-risk','反复低血压风险','反复低血压风险']]){
      await page.evaluate(mode=>{fixtureMode=mode;preview.$refs.report.loadReport();},mode);await page.evaluate(()=>Vue.nextTick());
      assert.equal(await page.locator('.matrix-verdict-title').innerText(),title);
      assert.equal(await page.locator('.matrix-effect .effect-result').innerText(),result);
      if(mode==='no-target')assert.equal(await page.evaluate(()=>preview.$refs.report.report.observation_assessment.groups[0].postTargetRate),null);
      if(mode==='low-risk')assert.ok(await page.locator('.matrix-risk').count()>0);
      await page.screenshot({path:path.join(output,mode+'.png'),fullPage:true});
    }
    for(const [mode,paired]of[['confirmation',4],['confirmation-missing',0],['confirmation-device',0]]){
      await page.evaluate(mode=>{fixtureMode=mode;preview.days=7;preview.$refs.report.loadReport();},mode);await page.evaluate(()=>Vue.nextTick());
      assert.equal(await page.evaluate(()=>preview.$refs.report.report.observation_assessment.groups[0].pairedDays),paired);
      assert.equal(await page.evaluate(()=>preview.$refs.report.report.observation_assessment.confirmedCount),4);
      for(const [locale,width]of[['zh-CN',390],['en-US',390],['ar',390],['es',360]]){
        await page.setViewportSize({width,height:900});await page.evaluate(locale=>preview.locale=locale,locale);await page.evaluate(()=>Vue.nextTick());
        assert.ok((await page.locator('.matrix-verdict').innerText()).includes(messages[locale]['矩阵已确认服药'].replace('{count}','4')));
        assert.ok((await page.locator('.matrix-overview').innerText()).includes(messages[locale]['矩阵按确认时间观察']));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'confirmation overflow '+locale);
        await page.screenshot({path:path.join(output,mode+'-'+locale+'.png'),fullPage:true});
      }
      await page.evaluate(()=>preview.locale='zh-CN');await page.evaluate(()=>Vue.nextTick());
      if(mode==='confirmation-missing'){
        assert.match(await page.locator('.matrix-verdict-title').innerText(),/服药已确认/);
        assert.match(await page.locator('.matrix-overview').innerText(),/后90～150分钟/);
      }
      await page.locator('.matrix-day').nth(1).click();
      assert.match(await page.locator('.matrix-day-detail').innerText(),/已确认服药 1 次/);
      assert.match(await page.locator('.matrix-day-detail').innerText(),/按确认时间观察/);
    }
    for(const mode of ['bp-confirmed-only','bp-confirmed-readings']){
      for(const days of [1,3,7]){
        for(const [locale,width]of[['zh-CN',390],['en-US',320],['ar',390],['es',360]]){
          await page.setViewportSize({width,height:900});
          await page.evaluate(({mode,days,locale})=>{fixtureMode=mode;preview.locale=locale;preview.days=days;preview.$refs.report.loadReport();},{mode,days,locale});
          await page.waitForFunction(days=>preview.$refs.report.report.window.days===days,days);await page.evaluate(()=>Vue.nextTick());
          const count=days===1?1:days===3?3:5;
          assert.equal(await page.evaluate(()=>preview.$refs.report.report.observation_assessment.bpConfirmedCount),count);
          if(count){
            assert.ok((await page.locator('.matrix-verdict').innerText()).includes(messages[locale]['矩阵已确认测量'].replace('{count}',count)));
            assert.equal(await page.locator('.matrix-verdict-title').innerText(),messages[locale]['矩阵服药测量均已确认']);
            if(mode==='bp-confirmed-only')assert.equal(await page.locator('.matrix-summary-detail').innerText(),messages[locale]['矩阵测量已确认无读数']);
            await page.locator('.day-status-pending').first().click();
            assert.ok((await page.locator('.matrix-day-detail').innerText()).includes(messages[locale]['矩阵已确认测量'].replace('{count}','1')));
          }
          const offsets=await page.locator('.day-status-pending').evaluateAll(nodes=>nodes.map(node=>{
            const circle=node.getBoundingClientRect(),dots=node.querySelector('.day-status-dots').getBoundingClientRect();
            return [dots.x+dots.width/2-circle.x-circle.width/2,dots.y+dots.height/2-circle.y-circle.height/2];
          }));
          assert.ok(offsets.every(offset=>offset.every(value=>Math.abs(value)<0.6)),JSON.stringify({mode,days,locale,offsets}));
          assert.equal(await page.locator('.day-status-dot').count(),offsets.length*3);
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'BP confirmation overflow '+locale);
          if(days===3||days===7)await page.screenshot({path:path.join(output,mode+'-'+days+'-'+locale+'.png'),fullPage:true});
        }
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Vue 2 templates, 1/3/7 tabs, daily detail, rate help, missing-data state and four-language layout passed.');
    console.log(output);
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});

