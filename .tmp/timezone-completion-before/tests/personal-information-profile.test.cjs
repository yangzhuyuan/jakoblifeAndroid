const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function setup(options = {}) {
  const profile = options.profile === undefined ? {
    nickName: 'Server name', sex: '0', birthTime: '1990-09-12', height: 170, weight: 68
  } : options.profile;
  const storage = new Map(Object.entries({ token: 'test-token', danwei1: 1, danwei2: 0,
    yaliswitchHER: false, ...options.storage }));
  if (options.cached) storage.set('userHealthReport', options.cached);
  const posts = [], toasts = [], navigations = [], writes = [];
  const context = vm.createContext({
    module: { exports: {} }, console,
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [options.now || '2026-11-12T12:00:00'])); }
    },
    uni: {
      getStorageSync: key => storage.has(key) ? storage.get(key) : '',
      setStorageSync: (key, value) => { writes.push(key); storage.set(key, JSON.parse(JSON.stringify(value))); },
      setNavigationBarTitle() {}, showLoading() {}, hideLoading() {},
      showToast: value => toasts.push(value), navigateTo: value => navigations.push(value)
    }
  });
  vm.runInContext(read('pages/api/unitls/weightConverter.js').replace('export default WeightConverter;', ''), context);
  const script = read('pages/tabBar/main/globalweather/Personal_Information.vue').split('<script>')[1]
    .split('</script>')[0].replace(/^\s*import[^\n]*$/gm, '').replace('export default', 'module.exports =');
  vm.runInContext(script, context);
  const component = context.module.exports;
  const page = {
    $t: key => key, $url_APP_IP: 'mock', $url_getInfo: '/profile/getInfo',
    $url_update_info: '/profile/update_info', $url_list_recipe: '/sleep',
    $get: async () => {
      if (options.readError) throw new Error('offline');
      return { code: 200, data: profile };
    },
    $post: async (url, data, headers) => {
      posts.push({ url, data: JSON.parse(JSON.stringify(data)), headers });
      if (url === 'mock/sleep') return { code: 200, data: [] };
      if (options.save) return options.save(data);
      Object.assign(profile, data);
      return { code: 200 };
    }
  };
  Object.assign(page, component.data.call(page));
  for (const [name, fn] of Object.entries(component.methods)) page[name] = fn.bind(page);
  component.onLoad.call(page, { type: options.type || '7' });
  return { page, profile, storage, posts, toasts, navigations, writes,
    show: () => component.onShow.call(page), saves: () => posts.filter(post => post.url === 'mock/profile/update_info') };
}

test('server profile replaces old local values without double cm/kg conversion', async () => {
  const h = setup({ cached: { name: 'Local', gender: '女', age: 80, height: 431.8, weight: 30.84,
    heightunit: '厘米', weightunit: '千克', waist: 80, medicineType: 'Local medicine', bmi: '1.7' } });
  for (const field of ['name', 'gender', 'age', 'height', 'weight']) {
    assert.equal(h.page.form[field], '', 'old cached profile never fills the form before the request');
    assert.equal(Object.hasOwn(h.storage.get('userHealthReport'), field), false);
  }
  assert.equal(Object.hasOwn(h.storage.get('userHealthReport'), 'bmi'), false);
  await h.show();
  assert.equal(h.page.form.name, 'Server name');
  assert.equal(h.page.form.gender, '男');
  assert.equal(h.page.form.age, 36);
  assert.equal(h.page.form.height, 170);
  assert.equal(h.page.form.weight, 68);
  assert.equal(h.page.bmi, '23.5');
  assert.equal(h.page.form.waist, 80);
  assert.equal(h.page.form.medicineType, 'Local medicine');
  await h.show();
  assert.equal(h.page.form.height, 170);
});

test('fresh form displays metric server values exactly', async () => {
  const h = setup();
  await h.show();
  assert.equal(h.page.form.height, 170);
  assert.equal(h.page.form.weight, 68);
  assert.equal(h.page.form.heightunit, '厘米');
});

test('missing server profile fields stay empty despite old local values', async () => {
  const h = setup({ profile: { nickName: '', userName: 'Account name', height: null, weight: '', birthTime: '', sex: null },
    cached: { name: 'Local', gender: '男', age: 40, height: 180, weight: 75 } });
  await h.show();
  assert.equal(h.page.form.name, 'Account name');
  for (const field of ['gender', 'age', 'height', 'weight']) assert.equal(h.page.form[field], '');
  assert.equal(h.page.showMetrics, false);
  h.profile.userName = '';
  await h.show();
  assert.equal(h.page.form.name, '');
});

test('local waist retains its unit while cached height and weight are discarded', async () => {
  const h = setup({ profile: {}, cached: { height: 70, weight: 154.32, waist: 30, heightunit: 'inch', weightunit: 'lb' } });
  await h.show();
  assert.equal(h.page.form.height, '');
  assert.equal(h.page.form.weight, '');
  assert.equal(h.page.form.waist, 76.2);
  await h.show();
  assert.equal(h.page.form.waist, 76.2);
});

for (const type of ['7', '24']) {
  test(`${type} report saves edited profile to server before caching and navigation, preserving pressure switch`, async () => {
    const h = setup({ type });
    await h.show();
    Object.assign(h.page.form, { name: 'Edited name', gender: '女', age: '37', height: '175', weight: '70', waist: '80' });
    await h.page.submitForm();
    assert.deepEqual(h.saves()[0].data, { nickName: 'Edited name', sex: '1', birthTime: '1989-09-12', height: 175, weight: 70 });
    assert.equal(h.saves()[0].headers.Authorization, 'Bearer test-token');
    const cached = h.storage.get('userHealthReport');
    assert.deepEqual(Object.keys(cached).sort(), ['waist', 'takingMedicine', 'medicineType', 'medicineTime', 'diagnosisDate', 'heightunit'].sort());
    assert.equal(cached.waist, '80');
    for (const field of ['name', 'gender', 'age', 'height', 'weight', 'birthTime', 'sleepTime', 'bmi']) {
      assert.equal(Object.hasOwn(cached, field), false, `${field} must not be saved locally`);
    }
    assert.equal(h.navigations.length, 1);
    assert.ok(h.navigations[0].url.includes(type === '7' ? 'day_monitoring_report_7' : 'hour_monitoring_report_24'));
    assert.equal(h.storage.get('yaliswitchHER'), false);
    assert.deepEqual(h.writes, ['userHealthReport']);
    assert.deepEqual(h.posts.map(post => post.url), ['mock/sleep', 'mock/profile/update_info']);
    await h.show();
    assert.equal(h.page.form.name, 'Edited name');
    assert.equal(h.page.form.age, 37);
  });
}

for (const units of [{ danwei1: 0, danwei2: 1 }, { danwei1: '0', danwei2: '1' }]) {
  test(`imperial display preserves unchanged server precision, edits upload metric (${typeof units.danwei1})`, async () => {
    const h = setup({ storage: units });
    await h.show();
    assert.equal(h.page.form.height, 66.9);
    assert.equal(h.page.form.weight, 149.91);
    await h.page.submitForm();
    assert.equal(h.saves()[0].data.height, 170);
    assert.equal(h.saves()[0].data.weight, 68);
    assert.equal(h.saves()[0].data.birthTime, '1990-09-12');
    h.page.form.height = '70';
    h.page.form.weight = '154.32';
    await h.page.submitForm();
    assert.equal(h.saves()[1].data.height, 177.8);
    assert.equal(h.saves()[1].data.weight, 70);
  });
}

for (const [birthTime, age, expected, now] of [
  ['1990-09-12', 36, '1990-09-12'],
  ['1990-12-20', 36, '1989-12-20'],
  ['', 36, '1990-11-12'],
  ['not-a-date', 36, '1990-11-12'],
  ['2000-02-29', 26, '2000-02-29'],
  ['2000-02-29', 25, '2001-02-28'],
  ['2000-02-29', 27, '2000-02-28', '2027-02-28T12:00:00']
]) {
  test(`age ${age} maps birthday ${birthTime || '(missing)'} to ${expected}`, () => {
    const h = setup({ now });
    h.page.profileBirthTime = birthTime;
    const result = h.page.birthTimeForAge(age);
    assert.equal(result, expected);
    assert.equal(h.page.ageFromBirthTime(result), age);
  });
}

for (const [name, save] of [
  ['server rejection', async () => ({ code: 500, msg: 'Rejected' })],
  ['network failure', async () => { throw new Error('offline'); }]
]) {
  test(`${name} keeps edits, does not cache, navigate or claim success`, async () => {
    const h = setup({ save });
    await h.show();
    h.page.form.name = 'Unsaved edit';
    await h.page.submitForm();
    assert.equal(h.page.form.name, 'Unsaved edit');
    assert.equal(h.page.saving, false);
    assert.equal(h.navigations.length, 0);
    assert.equal(h.writes.length, 0);
    assert.equal(h.toasts.some(toast => toast.title === '保存成功'), false);
    assert.equal(h.storage.get('yaliswitchHER'), false);
  });
}

test('failed profile read leaves basic fields empty and retains only supplemental local data', async () => {
  const h = setup({ readError: true, cached: { name: 'Local', gender: '男', age: 36, height: 170, weight: 68,
    waist: 80, takingMedicine: true, medicineType: 'Local medicine' } });
  await h.show();
  for (const field of ['name', 'gender', 'age', 'height', 'weight']) assert.equal(h.page.form[field], '');
  assert.equal(h.page.form.waist, 80);
  assert.equal(h.page.form.medicineType, 'Local medicine');
  await h.page.submitForm();
  assert.equal(h.saves().length, 0);
  assert.equal(h.navigations.length, 0);
});

test('server fields cleared later remove previous display values and derived metrics', async () => {
  const h = setup({ cached: { waist: 80, heightunit: 'cm' } });
  await h.show();
  assert.equal(h.page.bmi, '23.5');
  assert.equal(h.page.whtr, '0.47');
  Object.keys(h.profile).forEach(key => { delete h.profile[key]; });
  await h.show();
  for (const field of ['name', 'gender', 'age', 'height', 'weight']) assert.equal(h.page.form[field], '');
  assert.equal(h.page.bmi, 0);
  assert.equal(h.page.whtr, 0);
  assert.equal(h.page.showMetrics, false);
  assert.equal(h.page.bmiStatus, '');
  assert.equal(h.page.whtrStatus, '');
  assert.equal(h.page.form.waist, 80);
});

test('registration without profile data starts blank and can save newly entered basics', async () => {
  const h = setup({ profile: {} });
  await h.show();
  for (const field of ['name', 'gender', 'age', 'height', 'weight']) assert.equal(h.page.form[field], '');
  Object.assign(h.page.form, { name: 'New name', gender: '女', age: '30', height: '165', weight: '55' });
  await h.page.submitForm();
  assert.deepEqual(h.saves()[0].data, { nickName: 'New name', sex: '1', birthTime: '1996-11-12', height: 165, weight: 55 });
  await h.show();
  assert.equal(h.page.form.name, 'New name');
  assert.equal(h.page.form.age, 30);
  assert.equal(h.page.form.height, 165);
  assert.equal(h.storage.get('yaliswitchHER'), false);
});

test('pending save prevents duplicate submission and waits before caching/navigation', async () => {
  let resolve;
  const h = setup({ save: () => new Promise(done => { resolve = done; }) });
  await h.show();
  const first = h.page.submitForm();
  await h.page.submitForm();
  assert.equal(h.saves().length, 1);
  assert.equal(h.writes.length, 0);
  assert.equal(h.navigations.length, 0);
  resolve({ code: 200 });
  await first;
  assert.equal(h.navigations.length, 1);
});
