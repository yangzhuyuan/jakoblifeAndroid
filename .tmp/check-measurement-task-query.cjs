const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('.tmp/measurement-task-query-hook.js','utf8');
(async()=>{
 const logs=[],calls=[],storage=new Map([['token','test-private-token'],['userid','test-account']]);
 const page={$url_APP_IP:'https://jakoblife-qa.jakob-techs.com',$get:async(...args)=>{calls.push(args);return {code:200,data:[{taskId:'task-1',userId:'private-user',accessToken:'test-private-token',windowStart:[7,0]}]};}};
 const context=vm.createContext({page,uni:{getStorageSync:key=>storage.get(key),setStorageSync:(key,value)=>storage.set(key,value)},console:{log:(...args)=>logs.push(args.join(' '))}});
 const run=()=>vm.runInContext('(function(){'+source+'}).call(page)',context);
 run();await page._measurementTasksRetestPromise;run();await page._measurementTasksRetestPromise;
 assert.equal(calls.length,2);assert.ok(calls.every(call=>call[0]==='https://jakoblife-qa.jakob-techs.com/prod-api/app/v1/bp-medication/measurement-tasks?startDate=2026-11-27&endDate=2026-11-27'));
 assert.equal(calls[0][2],calls[1][2]);assert.ok(!logs.join('').includes('test-private-token'));assert.ok(!logs.join('').includes('private-user'));assert.ok(logs.join('').includes('task-1'));assert.ok(logs.join('').includes('[7,0]'));
 console.log('Two sequential queries, identical auth, one-shot guard and response redaction passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
