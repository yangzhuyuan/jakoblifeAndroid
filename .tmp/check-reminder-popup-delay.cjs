const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'tests/health-reminder-actions.test.cjs'), 'utf8');
const setup = vm.runInNewContext(source.slice(0, source.indexOf("test('BP settings")) + '\nsetup;',
  { require, __dirname: path.join(root, 'tests'), console, setTimeout, clearTimeout });
async function main() {
  const h = setup();
  let tick, interval;
  h.context.setInterval = (fn, ms) => { tick = fn; interval = ms; return 1; };
  h.runtime.start();
  await h.runtime.refresh();
  assert.equal(interval, 10000);
  let release;
  h.wait(new Promise(resolve => { release = resolve; }));
  const pending = h.runtime.refresh();
  await new Promise(resolve => setImmediate(resolve));
  const before = h.calls.filter(call => call.method === 'healthEvents').length;
  tick();
  h.uni.$emit('APP_SCREEN_AWAKE', true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.calls.filter(call => call.method === 'healthEvents').length, before,
    'polling and foreground refresh wait behind the ongoing settings request');
  h.wait(null);
  release();
  await pending;
  await h.runtime.flush();
  assert.ok(h.calls.filter(call => call.method === 'healthEvents').length >= before + 2);
  console.log(JSON.stringify({ foregroundPollMs: interval, slowSyncBlocksPollingAndForegroundRefresh: true,
    checksResumeAfterSync: true, testUsesMockNetwork: true }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
