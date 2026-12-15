const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const compilerRoot = 'D:/HBuilderX.4.74.2025063012-alpha/HBuilderX/plugins/uniapp-uts-v1/node_modules/';
const cliRoot = 'D:/HBuilderX.4.74.2025063012-alpha/HBuilderX/plugins/uniapp-cli/node_modules/';
const root = process.cwd().replace(/\\/g,'/');
const output = root + '/.tmp/reminder-confirmation-ios-compile';
(async () => {
  Object.assign(process.env,{NODE_ENV:'production',UNI_INPUT_DIR:root,UNI_OUTPUT_DIR:output,
    UNI_PLATFORM:'app-plus',UNI_UTS_PLATFORM:'app-ios',UNI_HBUILDERX_PLUGINS:'D:/HBuilderX.4.74.2025063012-alpha/HBuilderX/plugins'});
  const compiler = require(compilerRoot+'@dcloudio/uni-uts-v1');
  const result = await compiler.compile(root+'/uni_modules/jakob-medication-ios');
  assert.ok(result.code.includes('invokeMedicationIOS'));
  fs.writeFileSync(output+'/proxy-check.js',result.code);
  const nativeDir=output+'/uni_modules/jakob-medication-ios/utssdk/app-ios/';
  for(const file of ['src/index.swift','src/JakobMedicationNotifications.swift','src/JakobHealthReminderActions.swift','Resources/jakob_medication_alarm.wav','config.json'])
    assert.ok(fs.existsSync(nativeDir+file),file+' must be included in iOS packaging');
  assert.ok(fs.readFileSync(nativeDir+'src/index.swift','utf8').includes('applicationDidFinishLaunchingWithOptions'));
  console.log('HBuilderX iOS production source generation passed, including native Swift and sound resource');
  process.env.UNI_UTS_PLATFORM='app-android';
  process.env.UNI_OUTPUT_DIR=output+'-android';
  const android = await compiler.compile(root+'/uni_modules/jakob-medication-ios');
  assert.ok(android.code.includes('invokeMedicationIOS'));
  console.log('Android build tolerates the iOS-only UTS module');
  const init = require(cliRoot + '@dcloudio/uni-cli-shared/lib/preprocess');
  const {preprocess} = require(cliRoot + '@dcloudio/vue-cli-plugin-uni/packages/webpack-preprocess-loader/preprocess/lib/preprocess');
  for(const platform of ['app-plus','h5']) {
    const {vueContext}=init(platform,['app-plus','h5']);
    const compiled = preprocess(fs.readFileSync('pages/tabBar/main/Reminders/api/medicationNotifications.js','utf8'),vueContext,{type:'js'});
    assert.equal(compiled.includes("import { invokeMedicationIOS }"),platform==='app-plus');
    require(cliRoot+'@babel/parser').parse(compiled,{sourceType:'module'});
  }
  const {resolveUTSAppModule} = require(cliRoot+'@dcloudio/uni-cli-shared/lib/uts/uts');
  for(const platform of ['app-ios','app-android']) assert.ok(resolveUTSAppModule(platform,'uni_modules/jakob-medication-ios',root));
  console.log('App/H5 conditional compilation and both App plugin resolution checks passed');
})().catch(error=>{console.error(error);process.exitCode=1;});

