const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const originalTZ = process.env.TZ;
process.env.TZ = 'Asia/Shanghai';
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const root = path.join(__dirname, '..'), base = 'pages/tabBar/main/Reminders/';
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const strip = value => value.replace(/^\s*import[\s\S]*?from\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const api = vm.runInNewContext(['healthReminders', 'medicationEffectTrend', 'medicationAnalysisV3',
  'medicationObservationAssessment', 'medicationReportV5', 'medicationSevenDayReport']
  .map(name => strip(read(base + 'api/' + name + '.js'))).join('\n') +
  ';({buildMedicationReportV5,buildMedicationSevenDayAssessments,buildMedicationSevenDayReport,createHealthReminderStore})',
  {Date, Intl, createMedicationReminderStore: () => ({})});
const copy = value => JSON.parse(JSON.stringify(value));
const date = '2026-12-07', zone = 'Asia/Shanghai';
const at = (time, day = date) => Date.parse(day + 'T' + time + '+08:00');
const stamp = time => new Date(at(time)).toISOString();
const active = () => ({id: 'med', enabled: true, times: ['11:20'], weekdays: [1, 2, 3, 4, 5, 6, 7]});
const event = () => ({kind: 'medication', date, time: '11:20', itemIds: ['med'], action: 'completed',
  at: at('12:49:25'), confirmedAt: at('12:49:25'), recordedAt: at('12:49:25'),
  scheduledAt: at('11:20:00'), recordedTimeZone: zone, recordedOffsetMinutes: 480});
const version = (id, start, end, items) => ({id, startedAt: start, endedAt: end, timezone: zone,
  medicationStatus: 'taking', items});
function fixture(days = 1) {
  const item = active(), start = stamp('12:48:40.139');
  return {days, now: at('13:45:00'), reportDate: date, displayTimezone: zone, queryAccountId: 'account', reminderBased: true,
    plan: {medicationStatus: 'taking', reminders: [item], versions: [
      version('disabled', '2026-12-03T18:27:52.475+08:00', start, [{...item, enabled: false, times: ['17:30']}]),
      version('enabled', start, null, [item])]},
    history: [event()], rows: [{dateTime: date, deviceSn: 'account', object: {details:
      [['10:50:29', 142, 87], ['12:49:55', 132, 72], ['13:07:48', 132, 72]]
        .map(([time, highPressure, lowPressure]) => ({time, highPressure, lowPressure, timestamp: String(at(time) / 1000)}))}}]};
}
function report(input) {
  const before = JSON.stringify(input), result = api.buildMedicationReportV5(input);
  assert.equal(JSON.stringify(input), before); return result;
}
const assessments = result => [result.observation_assessment, ...result.historical_observation_assessments.map(entry => entry.assessment)];
const pairs = result => assessments(result).flatMap(value => value.groups.flatMap(group => group.pairs));

for (const days of [1, 3, 7]) test(days + '-day report accepts the confirmed 11:20 dose saved at 12:48', () => {
  const result = report(fixture(days)), g = result.observation_assessment.groups[0];
  assert.equal(g.pairedDays, 1); assert.equal(g.measurementCount, 2); assert.equal(g.pairs.length, 1);
  assert.deepEqual(copy(g.before), {sbp: 142, dbp: 87}); assert.deepEqual(copy(g.after), {sbp: 132, dbp: 72});
  assert.equal(g.pairs[0].doseAt, at('11:20:00')); assert.equal(g.pairs[0].beforeAt, at('10:50:29'));
  assert.equal(g.pairs[0].afterAt, at('13:07:48')); assert.equal(g.pairs[0].backfilled, true);
  assert.equal(g.daily.find(day => day.date === date).valid, true);
});

test('server history and saved checks deduplicate while preserving the original scheduled time', async () => {
  const input = fixture(), confirmation = event();
  const responses = {
    MedicationReminderHistory: {records: {history: confirmation}},
    MedicationReminderChecks: {records: {[date + '|11:20|med']: {...confirmation, at: at('11:20:00'), updatedAt: confirmation.at, completed: true}}}
  };
  const store = api.createHealthReminderStore({baseUrl: 'memory-only',
    storage: {getStorageSync: key => ({token: 'mock', userid: 'account', URL_APP_IP: 'memory-only'}[key])},
    get: async (url, {dataType}) => ({code: 200, rows: [{dataType, data: {version: 1, ...responses[dataType]}}]})});
  input.history = await store.loadMedicationReportHistory();
  const result = report(input); assert.equal(result.observation_assessment.confirmedCount, 1); assert.equal(pairs(result).length, 1);
});

for (const cause of ['unconfirmed', 'wrong-id', 'wrong-time', 'wrong-date', 'before-save', 'undone', 'future', 'disabled'])
test(cause + ' cannot create a retrospective pair', () => {
  const input = fixture(), e = input.history[0];
  if (cause === 'unconfirmed') input.history = [];
  if (cause === 'wrong-id') e.itemIds = ['other'];
  if (cause === 'wrong-time') e.time = '11:21';
  if (cause === 'wrong-date') e.date = '2026-12-06';
  if (cause === 'before-save') e.at = e.confirmedAt = at('12:48:00');
  if (cause === 'undone') input.history.push({...e, action: 'undone', at: at('13:30:00')});
  if (cause === 'future') e.at = e.confirmedAt = input.now + 1000;
  if (cause === 'disabled') input.plan.reminders[0].enabled = false;
  assert.equal(pairs(report(input)).length, 0);
});

test('all medication items in a retrospective time slot must be confirmed', () => {
  const input = fixture(); input.plan.reminders.push({...active(), id: 'second'});
  input.plan.versions.at(-1).items = input.plan.reminders;
  assert.equal(pairs(report(input)).length, 0);
  input.history.push({...event(), itemIds: ['second'], at: at('12:50:00'), confirmedAt: at('12:50:00')});
  assert.equal(pairs(report(input)).length, 1);
});

test('an originally effective snapshot wins over the later snapshot without duplicate or ambiguous pairs', () => {
  const input = fixture(), item = active(), start = stamp('12:48:40.139');
  input.plan.versions = [version('original', stamp('09:00:00'), start, [item]), version('later', start, null, [item])];
  const result = report(input); assert.equal(pairs(result).length, 1);
  assert.equal(pairs(result)[0].backfilled, undefined); assert.equal(pairs(result)[0].doseAt, at('11:20:00'));
});

for (const action of ['change-time', 'disable', 'remove']) test(action + ' retains the confirmed backfill with its saved time', () => {
  const input = fixture(), original = copy(pairs(report(input))[0]);
  input.plan.versions.at(-1).endedAt = stamp('13:30:00');
  input.plan.reminders = action === 'remove' ? [] : [{...active(), enabled: action !== 'disable', times: ['14:00']}];
  input.plan.versions.push(version('later', stamp('13:30:00'), null, input.plan.reminders));
  const result = report(input); assert.equal(pairs(result).length, 1);
  assert.deepEqual(copy(pairs(result)[0].readingIds), original.readingIds);
  assert.equal(pairs(result)[0].doseAt, original.doseAt); assert.equal(pairs(result)[0].backfilled, true);
});

test('retrospective confirmation can use an earlier report date while preserving the measurement clocks', () => {
  const input = fixture();
  const offset = 10 * 86400000; input.now += offset;
  input.plan.versions[1].startedAt = new Date(Date.parse(input.plan.versions[1].startedAt) + offset).toISOString();
  input.plan.versions[0].endedAt = input.plan.versions[1].startedAt;
  for (const key of ['at', 'confirmedAt', 'recordedAt']) input.history[0][key] += offset;
  const result = report(input); assert.equal(pairs(result).length, 1); assert.equal(pairs(result)[0].date, date);
  assert.equal(pairs(result)[0].doseAt, at('11:20:00'));
});

test('seven-day summary uses the restored daily assessment and retains its five-day minimum', () => {
  const input = fixture(), entries = api.buildMedicationSevenDayAssessments(input, date);
  const g = entries.at(-1).assessment.groups[0], summary = api.buildMedicationSevenDayReport(entries, g.id);
  assert.equal(g.pairedDays, 1); assert.equal(summary.validDays, 1); assert.equal(summary.ready, false); assert.equal(summary.rate, null);
});

test('other report modes retain the original effective-time restriction', () => {
  const input = fixture(); input.reminderBased = false;
  assert.equal(pairs(report(input)).length, 0);
});

test('backfill explanation is conditional and resolves in all supported languages', () => {
  const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
  const template = read(base + 'components/MedicationObservationAssessment.vue').split('<script>')[0];
  assert.match(template, /v-if="group\.pairs\.some\(pair=>pair\.backfilled\)"[^>]*>\{\{ \$t\('矩阵补录时段说明'\)/);
  for (const locale of ['zh-CN', 'en-US', 'ar', 'es']) assert.ok(messages[locale]['矩阵补录时段说明']);
});
