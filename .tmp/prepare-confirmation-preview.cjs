const fs=require('node:fs');
let source=fs.readFileSync('.tmp/medication-effect-results-preview.cjs','utf8')
  .replaceAll('medication-effect-results-preview','reminder-confirmation-preview');
source=source.replace("        if (window.fixtureMode === 'unknown')",`        if (['confirmation','confirmation-missing','confirmation-device'].includes(window.fixtureMode)) {
          history.forEach(event=>delete event.actualAt);
          if(window.fixtureMode==='confirmation-missing') rows.forEach((row,index)=>{if(index%2)row.measuredAt=new Date(Date.parse(history[Math.floor(index/2)].at)+60000).toISOString();});
          if(window.fixtureMode==='confirmation-device') rows.forEach(row=>delete row.source);
        }
        if (window.fixtureMode === 'unknown')`);
source=source.replace('    assert.deepEqual(errors,[]);',`    for(const [mode,paired]of[['confirmation',4],['confirmation-missing',0],['confirmation-device',0]]){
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
        assert.match(await page.locator('.matrix-verdict-title').innerText(),/服药已确认，测量待配对/);
        assert.match(await page.locator('.matrix-overview').innerText(),/后90～150分钟/);
      }
      await page.locator('.matrix-day').nth(1).click();
      assert.match(await page.locator('.matrix-day-detail').innerText(),/已确认服药 1 次/);
      assert.match(await page.locator('.matrix-day-detail').innerText(),/按确认时间观察/);
    }
    assert.deepEqual(errors,[]);`);
fs.writeFileSync('.tmp/reminder-confirmation-preview.cjs',source);
