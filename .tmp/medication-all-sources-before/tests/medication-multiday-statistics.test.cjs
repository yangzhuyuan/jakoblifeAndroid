const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const originalTZ = process.env.TZ;
process.env.TZ = 'America/Los_Angeles';
test.after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });
const root = path.join(__dirname, '..'), base = 'pages/tabBar/main/Reminders/';
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const strip = value => value.replace(/^\s*import[\s\S]*?\sfrom\s+['"][^'"]+['"];?/gm, '').replace(/\bexport /g, '');
const build = vm.runInNewContext(['healthReminders', 'medicationEffectTrend', 'medicationAnalysisV3', 'medicationObservationAssessment', 'medicationReportV5']
  .map(name => strip(read(base + 'api/' + name + '.js'))).join('\n') + ';buildMedicationReportV5', {Date, Intl});
const component = read(base + 'components/MedicationObservationAssessment.vue');
const mod = vm.runInNewContext(component.split('<script>')[1].split('</script>')[0].replace('export default', 'component='));
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', '(') + ')');
const copy = value => JSON.parse(JSON.stringify(value));
const zone = 'America/Los_Angeles', date = '2026-12-02';
const at = (day, time) => Date.parse(day + 'T' + time + '-08:00');
const reading = (day, time, sbp, dbp, extra = {}) => ({reading_id: day + ' ' + time,
  device_id: 'test-cuff', source: 'cuff', measuredAt: new Date(at(day, time)).toISOString(), timezone: zone, sbp, dbp, ...extra});
const confirmation = (day, time, id) => ({kind: 'medication', date: day, time, itemIds: [id], action: 'completed',
  at: at(day, time + ':06'), confirmedAt: at(day, time + ':06'), scheduledAt: at(day, time + ':00'), recordedTimeZone: zone});
function fixture(days = 3) {
  const items = [['morning', '11:06'], ['afternoon', '15:48']].map(([id, time]) => ({id, enabled: true, times: [time], weekdays: [1, 2, 3, 4, 5, 6, 7]}));
  return {days, calendarWeek: false, reminderBased: true, now: at(date, '18:13:00'), displayTimezone: zone,
    plan: {medicationStatus: 'taking', reminders: items, versions: [{id: 'initial', startedAt: '2026-11-01T00:00:00-07:00',
      timezone: zone, medicationStatus: 'taking', items}]},
    history: [confirmation(date, '11:06', 'morning'), confirmation(date, '15:48', 'afternoon')],
    rows: [['10:36:43', 123, 80], ['13:06:20', 150, 90], ['15:20:07', 118, 76], ['17:49:14', 116, 77]]
      .map(values => reading(date, ...values))};
}
function report(input) { const before = JSON.stringify(input), value = build(input); assert.equal(JSON.stringify(input), before); return value; }
function pageFor(assessment, locale = 'zh-CN') {
  const page = {...mod.data(), assessment, $t: (key, args = {}) => {
    assert.equal(typeof messages[locale][key], 'string', locale + ': ' + key);
    return messages[locale][key].replace(/\{([^}]+)\}/g, (_, name) => args[name]);
  }};
  for (const [key, fn] of Object.entries(mod.methods)) page[key] = fn.bind(page);
  for (const [key, fn] of Object.entries(mod.computed)) Object.defineProperty(page, key, {get: () => fn.call(page)});
  return page;
}
function doseStats(group) {
  return copy({pairs: group.pairs, before: group.before, after: group.after, change: group.change, pairedDays: group.pairedDays,
    pairedConclusion: group.pairedConclusion, postTargetRate: group.postTargetRate, responseRate: group.responseRate, lowRate: group.lowRate, riseRate: group.riseRate});
}

for (const days of [1, 3, 7]) test(days + '-day Los Angeles report retains the screenshot pairs and uses one effective day', () => {
  const result = report(fixture(days)), g = result.observation_assessment.groups[0];
  assert.equal(g.pairs.length, 2); assert.equal(g.pairedDays, 1);
  assert.deepEqual(copy(g.before), {sbp: 120.5, dbp: 78}); assert.deepEqual(copy(g.after), {sbp: 133, dbp: 83.5});
  assert.equal(g.change.sbp, -12.5); assert.equal(g.change.dbp, -5.5);
  assert.deepEqual([g.postTargetRate, g.responseRate, g.lowRate, g.riseRate, g.overallTargetRate], [0, 0, 0, 1, 0.5]);
  assert.equal(g.conclusion, days === 1 ? 'UNCLASSIFIED' : 'SINGLE_DAY_OBSERVATION');
  assert.equal(result.window.start, days === 1 ? date : days === 3 ? '2026-11-30' : '2026-11-26');
  assert.equal(result.window.end, date); assert.equal(g.daily.filter(day => day.valid).length, 1);
  assert.equal(g.daily.filter(day => day.status === 'MISSING').length, days - 1);
  assert.equal(g.overallMeasurementCount, days === 1 ? undefined : 4);
  for (const locale of ['zh-CN', 'en-US', 'ar', 'es']) {
    const page = pageFor(result.observation_assessment, locale), change = messages[locale]['矩阵结论ABNORMAL_RISE'];
    assert.equal(page.verdictTitle, days === 1 ? change : page.$t('矩阵单日结果', {result: change}));
    if (days === 1) continue;
    assert.deepEqual(copy(page.multiDayRates.map(rate => [page.percent(rate.value), rate.count, rate.total])),
      [['0.0%', 0, 1], ['0.0%', 0, 1], ['100.0%', 1, 1], ['50.0%', 2, 4]]);
    for (const rate of page.multiDayRates) {
      assert.ok(page.$t(rate.label));
      assert.ok(page.$t(rate.readings ? '矩阵统计读数' : '矩阵达标天数', {count: rate.count, total: rate.total}));
    }
    assert.ok(page.$t('矩阵多日统计说明')); assert.ok(page.$t('矩阵单日不足说明'));
  }
});

test('multiday means give each paired day equal weight despite different daily dose counts', () => {
  const input = fixture();
  input.history.push(confirmation('2026-12-01', '11:06', 'morning'));
  input.rows.push(reading('2026-12-01', '10:36:00', 150, 90), reading('2026-12-01', '13:06:00', 120, 70));
  const g = report(input).observation_assessment.groups[0];
  assert.equal(g.pairs.length, 3); assert.equal(g.pairedDays, 2);
  assert.deepEqual(copy(g.before), {sbp: 135.25, dbp: 84}); assert.deepEqual(copy(g.after), {sbp: 126.5, dbp: 76.75});
  assert.equal(g.change.sbp, 8.75); assert.equal(g.change.dbp, 7.25);
  assert.deepEqual([g.postTargetRate, g.responseRate, g.riseRate], [0.5, 0.5, 0.5]);
  assert.equal(g.conclusion, 'UNSTABLE');
});

for (const days of [3, 7]) test(days + '-day overall rate includes unpaired readings while ignore and reconfirm affect only dose evaluation', () => {
  const input = fixture(days), before = report(input).observation_assessment.groups[0];
  input.rows.push(reading(date, '08:30:00', 110, 70));
  let g = report(input).observation_assessment.groups[0];
  assert.deepEqual(doseStats(g), doseStats(before)); assert.equal(g.overallTargetRate, 3 / 5); assert.equal(g.overallMeasurementCount, 5);
  input.history.push({...confirmation(date, '15:48', 'afternoon'), action: 'explicitly_missed', at: at(date, '18:00:00')});
  g = report(input).observation_assessment.groups[0];
  assert.equal(g.pairs.length, 1); assert.equal(g.overallTargetRate, 3 / 5);
  input.history.push({...confirmation(date, '15:48', 'afternoon'), at: at(date, '18:05:00')});
  g = report(input).observation_assessment.groups[0]; assert.deepEqual(doseStats(g), doseStats(before));
  assert.equal(g.overallTargetRate, 3 / 5);
});

test('overall BP statistics exclude invalid, conflicting, future and out-of-period records and separate devices and AI', () => {
  const input = fixture(), before = report(input).observation_assessment.groups[0];
  input.rows.push(reading(date, '08:30:00', 110, 70), reading(date, '08:30:00', 110, 70),
    reading(date, '08:31:00', 110, 70, {quality_flag: 'bad'}), reading(date, '08:32:00', 70, 80),
    reading(date, '08:33:00', 110, 70, {device_error: true}), reading(date, '08:34:00', 110, 70, {posture: 'invalid'}),
    reading(date, '08:35:00', 110, 70, {reading_id: 'conflict'}), reading(date, '08:35:00', 150, 95, {reading_id: 'conflict'}),
    reading(date, '20:30:00', 110, 70), reading('2026-11-29', '08:30:00', 110, 70),
    reading(date, '09:00:00', 110, 70, {device_id: 'other-cuff'}), reading(date, '09:01:00', 110, 70, {source: 'AI_PPG'}));
  const assessment = report(input).observation_assessment, g = assessment.groups.find(group => group.device === 'test-cuff' && group.kind === 'CUFF');
  assert.deepEqual(doseStats(g), doseStats(before)); assert.equal(g.overallMeasurementCount, 5); assert.equal(g.overallTargetRate, 3 / 5);
  const other = assessment.groups.find(group => group.device === 'other-cuff'), ai = assessment.groups.find(group => group.kind === 'AI');
  assert.equal(other.overallMeasurementCount, 1); assert.equal(other.overallTargetRate, 1); assert.equal(other.pairedDays, 0);
  assert.equal(ai.overallMeasurementCount, 0); assert.equal(ai.overallTargetRate, null);
});

for (const [sbp, dbp, conclusion] of [[185, 125, 'SEVERE_HIGH'], [85, 55, 'RECORDED_LOW']])
test('an out-of-window ' + sbp + '/' + dbp + ' reading raises an independent multiday alert without changing dose statistics', () => {
  const input = fixture(), before = report(input).observation_assessment.groups[0];
  input.rows.push(reading(date, '08:30:00', sbp, dbp));
  const assessment = report(input).observation_assessment, g = assessment.groups[0];
  assert.equal(g.conclusion, conclusion); assert.equal(assessment.risks.length, 1); assert.deepEqual(doseStats(g), doseStats(before));
  assert.equal(g.overallTargetRate, 2 / 5); assert.equal(g.lowRate, 0);
  input.days = 1; assert.equal(report(input).observation_assessment.risks.length, 0, 'single-day scope remains unchanged');
});

test('symptom records retain actual reported text without inventing severity from absent or negative values', () => {
  const input = fixture();
  input.rows.push(reading(date, '08:30:00', 110, 70, {symptoms: ' dizziness '}),
    reading(date, '08:31:00', 110, 70, {symptoms: ['none', 'headache', '  ']}),
    ...['无症状', 'none', 'sin síntomas', 'لا توجد أعراض', false, {severity: 'unknown'}].map((symptoms, i) =>
      reading(date, '09:0' + i + ':00', 110, 70, {symptoms})),
    reading(date, '09:10:00', 110, 70, {symptoms: 'excluded quality', quality_flag: 'bad'}),
    reading('2026-11-29', '08:30:00', 110, 70, {symptoms: 'outside period'}));
  const g = report(input).observation_assessment.groups[0];
  assert.deepEqual(copy(g.symptomRecords.map(row => [row.time, row.symptoms])), [['08:30:00', 'dizziness'], ['08:31:00', 'headache']]);
  assert.equal(g.conclusion, 'SINGLE_DAY_OBSERVATION');
  input.days = 1; assert.equal(report(input).observation_assessment.groups[0].symptomRecords, undefined);
});

test('an empty period displays unavailable rates without inventing zero percent or a single-day result', () => {
  const input = fixture(); input.rows = []; input.history = [];
  const page = pageFor(report(input).observation_assessment);
  assert.equal(page.verdictTitle, '等待有效配对数据'); assert.equal(page.group.pairedDays, 0);
  assert.deepEqual(copy(page.multiDayRates.map(rate => page.percent(rate.value))), ['—', '—', '—', '—']);
});

test('the supplied seven-day 151/94 to 133/83 example has 4/7 target days and at least five response days', () => {
  const input = fixture(7); input.rows = []; input.history = [];
  const after = [[125, 77], [125, 77], [125, 77], [125, 77], [139, 87], [146, 93], [146, 93]];
  after.forEach(([sbp, dbp], i) => {
    const day = ['2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', date][i];
    input.history.push(confirmation(day, '11:06', 'morning'));
    input.rows.push(reading(day, '10:36:00', 151, 94), reading(day, '13:06:00', sbp, dbp));
  });
  const assessment = report(input).observation_assessment, g = assessment.groups[0], page = pageFor(assessment);
  assert.deepEqual(copy(g.before), {sbp: 151, dbp: 94}); assert.deepEqual(copy(g.after), {sbp: 133, dbp: 83});
  assert.equal(g.change.sbp, 18); assert.equal(g.change.dbp, 11); assert.equal(g.targetDays, 4); assert.equal(g.pairedDays, 7);
  assert.equal(page.percent(g.postTargetRate), '57.1%'); assert.equal(g.responseRate, 5 / 7); assert.equal(g.lowDays, 0);
  assert.equal(g.conclusion, 'PARTIAL_CONTROL'); assert.equal(page.verdictTitle, messages['zh-CN']['矩阵结论PARTIAL_CONTROL']);
});
