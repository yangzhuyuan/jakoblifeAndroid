const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Shanghai';
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const base = 'pages/tabBar/main/Reminders/';
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const strip = value => value.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const api = vm.runInNewContext(['healthReminders', 'medicationEffectTrend', 'medicationAnalysisV3',
  'medicationObservationAssessment', 'medicationReportV5', 'medicationSevenDayReport']
  .map(name => strip(read(base + 'api/' + name + '.js'))).join('\n') +
  ';({buildMedicationReportV5,buildMedicationSevenDayAssessments,buildMedicationSevenDayReport})', {Date, Intl});
const copy = value => JSON.parse(JSON.stringify(value));
const date = '2026-12-07', zone = 'Asia/Shanghai';
const at = (time, day = date) => Date.parse(day + 'T' + time + '+08:00');
const sources = {
  watch: {device_id: 'watch', source: 'AI_PPG'},
  cuff: {device_id: 'cuff', source: 'cuff'},
  scan: {device_id: '10005123456CARM', source: 'ocr', confirmed: true},
  manual: {device_id: '10005123456CARM', source: 'manual'},
  legacy: {}
};
const reading = (time, sbp, dbp, source, day = date) => ({reading_id: day + ' ' + time,
  measuredAt: new Date(at(time, day)).toISOString(), timezone: zone, sbp, dbp, ...sources[source]});
const confirmation = (day = date) => ({kind: 'medication', action: 'completed', date: day, time: '11:20',
  itemIds: ['med'], at: at('13:20:00', day), confirmedAt: at('13:20:00', day),
  scheduledAt: at('11:20:00', day), recordedTimeZone: zone, recordedOffsetMinutes: 480});
function fixture(before = 'manual', after = 'cuff') {
  const item = {id: 'med', enabled: true, times: ['11:20'], weekdays: [1, 2, 3, 4, 5, 6, 7]};
  return {reminderBased: true, days: 1, now: at('13:25:00'), displayTimezone: zone, queryAccountId: 'account',
    plan: {medicationStatus: 'taking', reminders: [item], versions: [{id: 'v', timezone: zone,
      medicationStatus: 'taking', startedAt: '2026-12-01T09:00:00+08:00', items: [item]}]},
    history: [confirmation()], rows: [reading('10:50:29', 142, 87, before),
      reading('12:49:55', 132, 72, after), reading('13:07:48', 132, 72, after)]};
}
function report(input) {
  const before = JSON.stringify(input), result = api.buildMedicationReportV5(input);
  assert.equal(JSON.stringify(input), before, 'retain uploaded readings and saved reminder records');
  return result;
}
const group = input => report(input).observation_assessment.groups[0];

for (const before of Object.keys(sources)) for (const after of Object.keys(sources))
test(before + ' before and ' + after + ' after pair at 11:20 despite later confirmation', () => {
  const result = report(fixture(before, after)), assessment = result.observation_assessment, g = assessment.groups[0];
  assert.equal(assessment.groups.length, 1); assert.equal(g.pairedDays, 1); assert.equal(g.measurementCount, 2);
  assert.deepEqual(copy(g.before), {sbp: 142, dbp: 87}); assert.deepEqual(copy(g.after), {sbp: 132, dbp: 72});
  assert.equal(g.pairs[0].doseAt, at('11:20:00')); assert.equal(g.pairs[0].beforeAt, at('10:50:29'));
  assert.equal(g.pairs[0].afterAt, at('13:07:48')); assert.equal(assessment.confirmedCount, 1);
  assert.deepEqual(copy(result.readings.map(row => row.time)), ['10:50:29', '13:07:48']);
  assert.equal(result.readings[0].source, sources[before].source || 'unknown');
  assert.equal(result.readings[1].source, sources[after].source || 'unknown');
});

test('selection still prefers target through the following half-hour across every source', () => {
  const input = fixture(); input.now = at('13:55:00');
  input.rows.push(reading('10:50:10', 144, 90, 'watch'), reading('13:21:00', 124, 74, 'scan'),
    reading('13:30:00', 110, 70, 'manual'), reading('13:51:00', 185, 125, 'cuff'));
  const first = group(input);
  assert.equal(first.measurementCount, 2); assert.equal(first.pairs.length, 1);
  assert.deepEqual(copy(first.before), {sbp: 144, dbp: 90}); assert.deepEqual(copy(first.after), {sbp: 124, dbp: 74});
  assert.equal(first.pairs[0].afterAt, at('13:21:00'));
  input.rows.reverse(); assert.deepEqual(copy(group(input).pairs), copy(first.pairs));
});

for (const cause of ['unconfirmed', 'wrong-id', 'undone', 'disabled', 'confirmation-before-save', 'outside-window',
  'invalid-number', 'invalid-quality', 'device-error', 'unconfirmed-scan', 'conflicting-id'])
test(cause + ' still prevents a valid pair across sources', () => {
  const input = fixture('watch', 'scan');
  if (cause === 'unconfirmed') input.history = [];
  if (cause === 'wrong-id') input.history[0].itemIds = ['other'];
  if (cause === 'undone') input.history.push({...confirmation(), action: 'undone', at: at('13:22:00')});
  if (cause === 'disabled') input.plan.reminders[0].enabled = false;
  if (cause === 'confirmation-before-save') input.plan.versions[0].startedAt = '2026-12-07T13:20:10+08:00';
  if (cause === 'outside-window') input.rows.pop();
  if (cause === 'invalid-number') input.rows[2].sbp = 60;
  if (cause === 'invalid-quality') input.rows[2].quality_flag = 'invalid';
  if (cause === 'device-error') input.rows[2].device_error = true;
  if (cause === 'unconfirmed-scan') input.rows[2].confirmed = false;
  if (cause === 'conflicting-id') input.rows.push({...input.rows[2], sbp: 150});
  assert.ok(report(input).observation_assessment.groups.every(g => g.pairedDays === 0));
});

test('the source-specific assessment outside reminder mode retains its original grouping', () => {
  const input = fixture(); input.reminderBased = false;
  const result = report(input).observation_assessment;
  assert.equal(result.groups.length, 2); assert.ok(result.groups.every(g => g.pairedDays === 0));
  assert.deepEqual(copy(result.groups.map(g => g.measurementCount)), [1, 1]);
});

for (const validDays of [4, 5, 7]) test(validDays + ' days combine changing sources with the original seven-day gate', () => {
  const input = fixture(); input.rows = []; input.history = [];
  const names = Object.keys(sources);
  for (let i = 0; i < validDays; i++) {
    const day = '2026-12-0' + (i + 1);
    input.history.push(confirmation(day));
    input.rows.push(reading('10:50:29', 145, 90, names[i % names.length], day),
      reading('13:07:48', 125, 75, names[(i + 1) % names.length], day));
  }
  const entries = api.buildMedicationSevenDayAssessments(input, date), id = entries[0].assessment.groups[0].id;
  const summary = api.buildMedicationSevenDayReport(entries, id);
  assert.equal(summary.validDays, validDays); assert.equal(summary.greenDays, validDays);
  assert.equal(summary.ready, validDays >= 5); assert.equal(summary.rate, validDays >= 5 ? 1 : null);
  assert.equal(summary.conclusion, validDays >= 5 ? 'GOOD' : 'INSUFFICIENT');
  if (validDays === 7) {
    input.rows.at(-1).sbp = 85; input.rows.at(-1).dbp = 55;
    const low = api.buildMedicationSevenDayReport(api.buildMedicationSevenDayAssessments(input, date), id);
    assert.equal(low.validDays, 7); assert.equal(low.lowDays, 1); assert.equal(low.conclusion, 'LOW');
  }
});

test('unselected in-window watch risks still appear in the daily assessment', () => {
  const input = fixture(); input.rows.push(reading('13:00:00', 85, 55, 'watch'));
  const result = report(input).observation_assessment;
  assert.equal(result.groups[0].after.sbp, 132); assert.equal(result.groups[0].conclusion, 'RECORDED_LOW');
  assert.equal(result.risks.length, 1); assert.equal(result.risks[0].sbp, 85);
});

test('daily and weekly source labels resolve in all locales without a fabricated device', () => {
  const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
  const assessment = report(fixture()).observation_assessment;
  for (const name of ['MedicationObservationAssessment', 'MedicationSevenDayReport']) {
    const mod = vm.runInNewContext(strip(read(base + 'components/' + name + '.vue')
      .split('<script>')[1].split('</script>')[0]).replace('default', 'component='),
      {buildMedicationSevenDayReport: api.buildMedicationSevenDayReport});
    for (const locale of ['zh-CN', 'en-US', 'ar', 'es']) {
      const page = {...mod.data(), assessment, assessments: [{date, assessment}], trendAssessments: [],
        $t: key => { assert.equal(typeof messages[locale][key], 'string', key); return messages[locale][key]; }};
      for (const [key, fn] of Object.entries(mod.computed)) Object.defineProperty(page, key, {get: () => fn.call(page)});
      assert.deepEqual(copy(page.sourceLabels), [messages[locale]['用药评估来源ALL']]);
      if (name === 'MedicationSevenDayReport') assert.equal(page.summary.validDays, 1);
      else assert.equal(page.group.pairedDays, 1);
    }
  }
});
