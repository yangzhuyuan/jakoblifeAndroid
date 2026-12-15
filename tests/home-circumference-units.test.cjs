const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const main = read('pages/tabBar/main/Main.vue');
const card = read('pages/tabBar/main/BodyFatSwiperItem.vue');
const manual = ['xiongwei', 'yaowei', 'tunwei', 'shangtunwei', 'datuiwei', 'xiaotuiwei'];
const ruler = ['xw_value', 'yw_value', 'tw_value', 'stw_value', 'dtw_value', 'xtw_value'];
const payload = ['chest_circumference', 'waistline', 'hipline', 'biceps_circumference',
  'thigh_circumference', 'calf_circumference'];

function setup() {
  const storage = new Map([['danwei1', 1], ['danwei2', 0]]);
  const uploads = [], closed = [];
  const context = vm.createContext({
    uni: { getStorageSync: key => storage.get(key), setStorageSync: (key, value) => storage.set(key, value),
      $emit: event => { if (event === 'UNIT_SETTINGS_CHANGED') page.syncMeasurementInputUnits(); }, showToast() {} },
    parsePhoneMeasurementTime: () => 123, measurementUploadFields: time => ({ time }),
    setTimeout: () => 1, clearTimeout() {}
  });
  vm.runInContext(read('pages/api/unitls/weightConverter.js').replace('export default WeightConverter;', ''), context);
  vm.runInContext(read('pages/api/unitls/circumferenceInput.js').replace(/^import .*$/m, '').replace(/\bexport /g, ''), context);
  function method(name, source = main) {
    const start = source.indexOf('\n\t\t\t' + name + '(');
    assert.ok(start >= 0, name);
    const end = source.indexOf('\n\t\t\t}', start + 1);
    return vm.runInContext('({' + source.slice(start, end + 5) + '})', context)[name];
  }
  const page = {
    circumferenceUnit: 'cm', circumferenceSourceCm: {}, weightInPounds: false, birthday: '2026-12-01', birthday1: '2026-12-01',
    $t: key => key, $nextTick: fn => fn(), list_recipe() {},
    $post: async (url, data) => { uploads.push(data.slaveData); return { code: 200 }; },
    $refs: { tihzi_popup_hd: { open() {}, close: () => closed.push('ruler') },
      tihzi_popup_sd: { open() {}, close: () => closed.push('manual') } }
  };
  for (const name of ['Unitlist', 'robustParseData', 'syncMeasurementInputUnits', 'syncWeightUnit', 'syncCircumferenceUnit',
    'circumferenceRulerValue', 'circumferenceToCm', 'Body_circumference', 'onTihziPopupHdChange',
    'popup_sd', 'select_ruler', 'validateAndProceed', 'fat_scale', 'fat_scale_1']) page[name] = method(name);
  Object.defineProperty(page, 'circumferenceRulerMax', { get: method('circumferenceRulerMax') });
  for (const key of [...manual, ...ruler]) page[key] = '';
  return { page, storage, uploads, closed, display: method('formatMeasure', card).bind(page) };
}

test('home reads localized height settings and refreshes the card when they arrive', async () => {
  const { page, display } = setup();
  for (const value of ['in', '厘米', 'inch', 'cm', '英寸']) {
    page.$get = async () => ({ code: 200, rows: [{ data: '{heightUnit:' + value + '}' }] });
    page.Unitlist();
    await Promise.resolve();
    assert.equal(display('101.6'), ['厘米', 'cm'].includes(value) ? '101.6' : '40.0');
  }
});

test('home measurement card and both input modes follow height independently of weight', () => {
  const { page, storage, display } = setup();
  page.xiongwei = '101.6';
  page.xw_value = '101.6';
  storage.set('danwei2', 1);
  page.syncMeasurementInputUnits();
  assert.equal(display('101.6'), '101.6');
  storage.set('danwei1', '0');
  page.syncMeasurementInputUnits();
  page.syncMeasurementInputUnits();
  assert.equal(page.circumferenceUnit, 'inch');
  assert.equal(display('101.6'), '40.0');
  assert.equal(display('-/-'), '—');
  assert.equal(page.xiongwei, 40);
  assert.equal(page.xw_value, 40);
  assert.equal(page.yaowei, '');
  storage.set('danwei1', '1');
  page.syncMeasurementInputUnits();
  assert.equal(page.circumferenceUnit, 'cm');
  assert.equal(page.xiongwei, 101.6);
  assert.equal(page.xw_value, 101.6);
  assert.equal(page.circumferenceRulerMax, 1500);
  assert.equal(display(101.6), '101.6');
});

test('home ruler reopens in inches and both modes submit six cm values exactly once', async () => {
  const { page, storage, uploads, closed } = setup();
  storage.set('danwei1', 0);
  page.Body_circumference();
  page.onTihziPopupHdChange({ show: true });
  assert.equal(page.circumferenceRulerMax, 591);
  assert.equal(page.xw_value, '39.4');
  for (const fields of [manual, ruler]) {
    fields.forEach((key, i) => { page[key] = ['40', '30.5', '36', '12', '20', '10'][i]; });
  }
  page.popup_sd();
  page.onTihziPopupHdChange({ show: true });
  assert.equal(page.circumferenceRulerValue(page.xw_value), 400);
  page.select_ruler();
  await Promise.resolve();
  assert.deepEqual(closed, ['manual', 'ruler']);
  assert.equal(uploads.length, 2);
  for (const values of uploads) {
    assert.deepEqual(payload.map(key => values[key]), [101.6, 77.5, 91.4, 30.5, 50.8, 25.4]);
  }
  assert.equal(page.xiongwei, '40');
  page.xiongwei = '.';
  page.popup_sd();
  assert.equal(uploads.length, 2);
});

test('missing height preference keeps cm and does not convert decimal entries', () => {
  const { page, storage, uploads } = setup();
  storage.delete('danwei1');
  page.syncMeasurementInputUnits();
  assert.equal(page.circumferenceUnit, 'cm');
  for (const key of [...manual, ...ruler]) page[key] = '76.5';
  page.popup_sd();
  page.select_ruler();
  assert.equal(uploads.length, 2);
  for (const values of uploads) {
    assert.deepEqual(payload.map(key => values[key]), Array(6).fill('76.5'));
  }
});

test('saving again in inches preserves each original cm value, including identical rounded displays', async () => {
  const { page, storage, uploads } = setup();
  const cm = [100, 100.1, 99.9, 30.3, 53.6, 32.1];
  for (const fields of [manual, ruler]) {
    fields.forEach((key, i) => { page[key] = String(cm[i]); });
  }
  page.popup_sd();
  page.select_ruler();
  await Promise.resolve();
  storage.set('danwei1', 0);
  page.syncMeasurementInputUnits();
  page.onTihziPopupHdChange({ show: true });
  assert.equal(page.xw_value, '39.4');
  assert.equal(page.yw_value, '39.4');
  page.popup_sd();
  page.select_ruler();
  for (const values of uploads) assert.deepEqual(payload.map(key => Number(values[key])), cm);
  page.xiongwei = '40';
  page.yw_value = '40.0';
  page.popup_sd();
  page.select_ruler();
  assert.deepEqual(payload.map(key => Number(uploads[4][key])), [101.6, ...cm.slice(1)]);
  assert.deepEqual(payload.map(key => Number(uploads[5][key])), [100, 101.6, ...cm.slice(2)]);
  storage.set('danwei1', 1);
  page.syncMeasurementInputUnits();
  assert.equal(page.xw_value, 100);
  assert.equal(page.yaowei, 100.1);
  assert.equal(page.xiongwei, 101.6);
});

test('a default ruler represents 100 cm, but a new manual input of 39.4 inches means 100.1 cm', () => {
  const { page, storage, uploads } = setup();
  storage.set('danwei1', 0);
  page.onTihziPopupHdChange({ show: true });
  page.select_ruler();
  for (const key of manual) page[key] = '39.4';
  page.popup_sd();
  for (const key of payload) {
    assert.equal(uploads[0][key], 100);
    assert.equal(uploads[1][key], 100.1);
  }
});
