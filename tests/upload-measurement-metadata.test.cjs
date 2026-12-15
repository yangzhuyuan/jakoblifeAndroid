const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const imports = /^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm;
function setup(extra = {}) {
  const c = vm.createContext({ Date, Intl, ...extra });
  for (const file of ['pages/api/unitls/timezone.js', 'pages/api/unitls/measurementTime.js']) {
    vm.runInContext(read(file).replace(imports, '').replace(/\bexport /g, ''), c);
  }
  return c;
}
test('measurement time, not request time, supplies both Unix-second fields', () => {
  const c = setup();
  const at = 1795827902;
  const first = c.measurementUploadFields(at, 'America/Los_Angeles');
  assert.equal(first.time, at);
  assert.equal(first.measurementTs, at);
  assert.equal(first.measurementTimezone, 'America/Los_Angeles');
  // A payload retained for retry is not re-encoded when the phone changes zone.
  const replay = JSON.parse(JSON.stringify(first));
  const restored = c.measurementUploadFields(replay.time, replay.measurementTimezone);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), replay);
});
test('timezone metadata uses the native IANA identifier even with a stale WebView zone', () => {
  const c = setup({ plus: { os: { name: 'Android' }, android: { importClass: () => ({
    getDefault: () => ({ getID: () => 'America/Los_Angeles' })
  }) } } });
  assert.equal(c.measurementUploadFields(1795827902).measurementTimezone, 'America/Los_Angeles');
});
function iosRuntime(fail = false) {
  const released = [], calls = [];
  const formatter = new Intl.DateTimeFormat('en-GB', {timeZone:'America/Los_Angeles', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'});
  const zone = {};
  const c = setup({ Intl: undefined, plus: { os: {name:'iOS'}, ios: {
    importClass: () => ({localTimeZone: () => zone}),
    invoke: (obj, name, value) => {
      calls.push(name);
      if (name === 'name') return 'America/Los_Angeles';
      if (name === 'dateWithTimeIntervalSince1970:') return {at: value * 1000};
      if (name === 'secondsFromGMTForDate:') {
        if (fail) return null;
        const parts = formatter.formatToParts(new Date(value.at));
        const p = key => +parts.find(part => part.type === key).value;
        return (Date.UTC(p('year'),p('month')-1,p('day'),p('hour'),p('minute'),p('second')) - value.at) / 1000;
      }
      throw new Error('Unexpected selector: ' + name);
    },
    deleteObject: obj => released.push(obj)
  }} });
  return {c, calls, released};
}
for (const [wall, iso] of [
  ['2026-11-01 03:00:00','2026-11-01T11:00:00Z'],
  ['2026-03-08 03:00:00','2026-03-08T10:00:00Z'],
  ['2026-07-27 17:05:02','2026-07-28T00:05:02Z'],
  ['2026-11-27 17:05:02','2026-11-28T01:05:02Z']
]) test('iOS without Intl resolves the measurement date offset: ' + wall, () => {
  const {c,calls,released} = iosRuntime();
  assert.equal(c.parsePhoneMeasurementTime(wall), Date.parse(iso) / 1000);
  assert.ok(calls.includes('secondsFromGMTForDate:'));
  assert.ok(!calls.includes('secondsFromGMT'));
  assert.ok(released.some(obj => obj.at));
});
test('a failed iOS native invocation releases objects and falls back instead of returning UTC', () => {
  const {c,released} = iosRuntime(true), date = new Date('2026-11-01T11:00:00Z');
  assert.equal(c.getDeviceTimezoneOffsetMinutes(date), -date.getTimezoneOffset());
  assert.equal(released.length, 2);
});

for (const [wall,status,count] of [
  ['2026-03-08 02:30:00','nonexistent',0],
  ['2026-11-01 01:30:00','ambiguous',2]
]) test('iOS without Intl detects DST boundary: ' + wall, () => {
  const {c}=iosRuntime(),result=c.resolvePhoneMeasurementTime(wall);
  assert.equal(result.status,status);assert.equal(result.candidates.length,count);
});
test('Android GMT metadata uses the actual offset instead of always adding daylight savings', () => {
  let offset = -480;
  const c = setup({ plus: { os: {name:'Android'}, android: {importClass: () => ({
    getDefault: () => ({getOffset: () => offset * 60000, getRawOffset: () => -480 * 60000, getDSTSavings: () => 3600000})
  })} } });
  assert.equal(c.getGMTTimezoneStrict(), 'GMT-08:00');
  offset = -420;
  assert.equal(c.getGMTTimezoneStrict(), 'GMT-07:00');
});
