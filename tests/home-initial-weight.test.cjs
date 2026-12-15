const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const main = read('pages/tabBar/main/Main.vue');
const flush = () => new Promise(resolve => setImmediate(resolve));
const original = { userId: 'a', weight: 68.04, height: 170, sex: '0', nickName: 'A', birthTime: '1990-01-01' };

async function setup(weight = original.weight) {
  const storage = { token: 'a', danwei1: 1, danwei2: 1 };
  const reads = [], writes = [], messages = [];
  const uni = {
    getStorageSync: key => storage[key], setStorageSync: (key, value) => { storage[key] = value; },
    setNavigationBarTitle() {}, $once() {}, showToast: ({ title }) => messages.push(title),
    $emit(name, payload) {
      if (name === 'PROFILE_WEIGHT_CHANGED') home.onProfileWeightChange(payload);
      if (name === 'UNIT_SETTINGS_CHANGED') home.syncMeasurementInputUnits();
    }
  };
  const context = vm.createContext({ uni, BasicDrag: {} });
  vm.runInContext(read('pages/api/unitls/weightConverter.js').replace('export default WeightConverter;', ''), context);
  function component(file) {
    const script = read('pages/tabBar/' + file).split('<script>')[1].split('</script>')[0];
    return vm.runInContext('(function(){' + script.replace(/^\s*import .*$/gm, '')
      .replace('export default', 'return ') + '\n})()', context);
  }
  const record = component('my/Health_record.vue');
  const card = component('main/BodyFatSwiperItem.vue');
  const queue = requests => (url, data) => new Promise((resolve, reject) => requests.push({ url, data, resolve, reject }));
  const common = { $t: key => key, $url_APP_IP: 'https://test.invalid', $url_getInfo: '/info', $get: queue(reads) };
  const home = {
    ...common, Initial_weight: weight, weightInPounds: true, circumferenceUnit: 'cm',
    syncEnvironmentSnapshot: async () => {}, handleUserInformation() {}, $refs: {},
    cardlist2: async () => {}, $post: async () => ({ code: 200, data: [] })
  };
  for (const name of ['getUserInfo', 'refreshHomeWeightData', 'onProfileWeightChange', 'chuhsikg',
    'Unitlist', 'robustParseData', 'syncMeasurementInputUnits', 'syncWeightUnit', 'syncCircumferenceUnit']) {
    const start = main.indexOf('\n\t\t\t' + name + '(');
    assert.ok(start >= 0, name);
    const end = main.indexOf('\n\t\t\t}', start + 1);
    home[name] = vm.runInContext('({' + main.slice(start, end + 5) + '})', context)[name];
  }
  const display = () => card.computed.displayInitialWeight.call({
    ...card.methods, $t: common.$t, chuhsikg: home.chuhsikg(), Initial_weight: home.Initial_weight
  });
  const profile = { ...common, ...record.methods, $url_update_info: '/save', $post: queue(writes) };
  Object.assign(profile, record.data.call(profile));
  const back = () => record.onBackPress.call(profile, { from: 'backbutton' });
  const load = record.onShow.call(profile);
  back();
  assert.equal(writes.length, 0, 'back before loading must not save empty fields');
  reads.shift().resolve({ code: 200, data: { ...original, weight } });
  await load;
  return { profile, home, back, display, reads, writes, messages, storage };
}

test('profile and home show the same one-decimal pounds without rounding the saved kilograms', async () => {
  for (const [kg, lb] of [[62.6, '138.0'], [62.61, '138.0'], [62.62, '138.1']]) {
    const { profile, display, back, writes } = await setup(kg);
    assert.equal(profile.width, lb);
    assert.equal(profile.width, display());
    profile.bindPickerChange_Width({ detail: { value: '0' } });
    assert.equal(profile.width, kg);
    profile.bindPickerChange_Width({ detail: { value: '1' } });
    assert.equal(profile.width, lb);
    back();
    assert.equal(writes.length, 0);
    profile.height = '172';
    back();
    assert.equal(writes[0].data.weight, kg);
    writes[0].resolve({ code: 200 });
    await flush();
    assert.equal(display(), lb);
  }
});

test('back immediately updates initial pounds and protects them from stale profile and pull refresh results', async () => {
  assert.ok(main.includes("uni.$on('PROFILE_WEIGHT_CHANGED', this.onProfileWeightChange)"));
  assert.ok(main.includes("uni.$off('PROFILE_WEIGHT_CHANGED', this.onProfileWeightChange)"));
  const { profile, home, back, display, reads, writes } = await setup();
  assert.equal(display(), '150.0');
  home.getUserInfo();
  profile.width = '160';
  assert.equal(back(), undefined);
  assert.equal(display(), '160.0');
  assert.equal(writes[0].data.weight, 72.57);
  const refresh = home.refreshHomeWeightData(() => true);
  reads[1].resolve({ code: 200, data: original });
  await refresh;
  assert.equal(display(), '160.0');
  writes[0].resolve({ code: 200 });
  await flush();
  reads[0].resolve({ code: 200, data: original });
  await flush();
  assert.equal(display(), '160.0');
  assert.equal(writes.length, 1);
  home.getUserInfo();
  reads[2].resolve({ code: 200, data: { ...original, weight: 70 } });
  await flush();
  assert.equal(display(), '154.3');
});

test('business and network failures restore the previous initial weight and notify once', async () => {
  for (const fail of [post => post.resolve({ code: 500 }), post => post.reject(new Error('offline'))]) {
    const { profile, back, display, writes, messages } = await setup();
    profile.width = '160';
    back();
    assert.equal(display(), '160.0');
    fail(writes[0]);
    await flush();
    assert.equal(display(), '150.0');
    assert.deepEqual(messages, ['健康档案保存失败']);
  }
});

test('earlier saves cannot roll back a newer edit or a different account', async () => {
  const { profile, home, back, display, writes, reads, messages, storage } = await setup();
  profile.width = '160';
  back();
  profile.width = '155';
  back();
  writes[1].resolve({ code: 200 });
  writes[0].reject(new Error('late failure'));
  await flush();
  assert.equal(display(), '155.0');
  profile.width = '170';
  back();
  storage.token = 'b';
  home.getUserInfo();
  reads[0].resolve({ code: 200, data: { userId: 'b', weight: 60 } });
  await flush();
  writes[2].resolve({ code: 200 });
  await flush();
  assert.equal(display(), '132.3');
  assert.deepEqual(messages, []);
});

test('unchanged profile skips writes and a unit-only change saves just the unit settings', async () => {
  const { profile, back, display, writes, reads, storage } = await setup();
  profile.bindPickerChange_Height({ detail: { value: '0' } });
  assert.equal(profile.height, 66.9);
  profile.bindPickerChange_Height({ detail: { value: '1' } });
  assert.equal(profile.height, 170);
  profile.width = String(profile.width);
  back();
  assert.equal(writes.length, 0);
  profile.bindPickerChange_Width({ detail: { value: '0' } });
  back();
  assert.equal(reads.length, 0);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].data.dataType, 'Unitdata');
  writes[0].resolve({ code: 200 });
  await flush();
  assert.equal(storage.danwei2, 0);
  assert.equal(display(), 68);
});

test('local unit changes keep the edited weight, and a delayed unit read cannot undo a saved change', async () => {
  const { profile, home, back, display, writes, reads, storage } = await setup();
  const choose = value => profile.bindPickerChange_Width({ detail: { value } });
  choose('0');
  assert.equal(profile.width, original.weight);
  profile.width = '70';
  choose('1');
  choose('0');
  assert.equal(Number(profile.width), 70);
  assert.equal(reads.length, 0);
  back();
  assert.equal(display(), '154.3');
  home.Unitlist();
  writes[0].resolve({ code: 200 });
  await flush();
  assert.equal(writes[1].data.dataType, 'Unitdata');
  writes[1].resolve({ code: 200 });
  await flush();
  assert.equal(display(), 70);
  reads[0].resolve({ code: 200, rows: [{ data: '{weightUnit:英镑}' }] });
  await flush();
  assert.equal(storage.danwei2, 0);
  assert.equal(home.chuhsikg(), '千克');
  assert.equal(display(), 70);
});
