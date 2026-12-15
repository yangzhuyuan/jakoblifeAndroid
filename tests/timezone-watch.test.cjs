const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../pages/api/unitls/timezone.js'), 'utf8').replace(/\bexport /g, '');

function setup({ legacy = false, nativeReady = true, noReceiver = false } = {}) {
  const state = { zone: 'Asia/Shanghai', offset: 480, nativeReady, registrations: 0, removals: 0, receiver: null };
  const timers = new Map(), events = [], listeners = [], activity = {
    registerReceiver(receiver, filter, flags) {
      if (legacy && flags !== undefined) throw Error('old overload');
      assert.equal(filter.action, 'android.intent.action.TIMEZONE_CHANGED');
      state.receiver = receiver; state.registrations++;
    },
    unregisterReceiver(receiver) { assert.equal(state.receiver, receiver); state.receiver = null; state.removals++; }
  };
  let timerId = 0;
  const context = vm.createContext({ console: {warn(){}},
    setInterval: fn => { const id = ++timerId; timers.set(id, fn); return id; }, clearInterval: id => timers.delete(id),
    uni: { $emit: name => { events.push(name); listeners.forEach(fn => fn()); } },
    plus: { os: {name: 'Android'}, android: {
      runtimeMainActivity() { if (!state.nativeReady || noReceiver) throw Error('bridge unavailable'); return activity; },
      importClass(name) { return name === 'android.content.IntentFilter' ? function(action) {this.action=action;} :
        {getDefault:()=>({getID:()=>state.zone,getOffset:()=>state.offset*60000})}; },
      implements: (name, receiver) => receiver
    } }
  });
  vm.runInContext(source, context);
  const change = (zone, offset) => { state.zone = zone; state.offset = offset; };
  return {context, state, timers, events, listeners, change};
}

for (const legacy of [false, true]) test(`native timezone broadcasts refresh immediately once, including old Android registration (legacy=${legacy})`, () => {
  const h = setup({legacy}); let calls = 0;
  const callback = () => calls++;
  h.context.startTimezoneWatch(callback); h.context.startTimezoneWatch(callback);
  assert.equal(h.state.registrations, 1); assert.equal(h.timers.size, 1); assert.equal(h.events.length, 0);
  for (const [zone, offset] of [['America/Los_Angeles', -480], ['Asia/Shanghai', 480]]) {
    h.change(zone, offset); h.state.receiver.onReceive();
    assert.equal(calls, h.events.length); assert.equal(h.events.at(-1), 'HEALTH_REMINDER_TIMEZONE_CHANGED');
    const before = calls; h.context.refreshTimezoneWatch(); for(const tick of h.timers.values())tick();
    assert.equal(calls, before, 'broadcast, foreground and polling must not each reload the same zone');
  }
  assert.equal(calls, 2);
});

test('leaving the home page keeps app-wide reporting listeners alive', () => {
  const h = setup(); let app = 0, home = 0, visibleReport = 0;
  const appCallback = () => app++, homeCallback = () => home++;
  h.listeners.push(() => visibleReport++);
  h.context.startTimezoneWatch(appCallback); h.context.startTimezoneWatch(homeCallback);
  h.context.stopTimezoneWatch(homeCallback);
  h.change('America/Los_Angeles', -480); h.state.receiver.onReceive();
  assert.deepEqual([app, home, visibleReport, h.timers.size, h.state.removals], [1, 0, 1, 1, 0]);
  h.context.startTimezoneWatch(homeCallback); h.change('Asia/Shanghai', 480); h.state.receiver.onReceive();
  assert.deepEqual([app, home, visibleReport], [2, 1, 2]);
  h.context.stopTimezoneWatch(homeCallback); h.context.stopTimezoneWatch(appCallback);
  assert.equal(h.timers.size, 0); assert.equal(h.state.removals, 1);
});

test('another signature check cannot consume the native change before visible pages receive it', () => {
  const h = setup(); h.context.startTimezoneWatch(()=>{}); h.context.syncTimezoneSignature();
  h.change('America/Los_Angeles', -480); assert.equal(h.context.checkTimezoneChanged(), true);
  h.state.receiver.onReceive(); assert.equal(h.events.length, 1);
  h.change('America/Vancouver', -480); h.context.syncTimezoneSignature();
  h.state.receiver.onReceive(); assert.equal(h.events.length, 2, 'same-offset zone changes still refresh');
  h.change('America/Vancouver', -420); h.state.receiver.onReceive(); assert.equal(h.events.length, 3);
});

test('foreground catches a missed broadcast immediately and reattaches a bridge unavailable at launch', () => {
  const h = setup({nativeReady:false}); h.context.startTimezoneWatch(()=>{});
  assert.equal(h.state.registrations, 0); h.state.nativeReady = true; h.change('America/Los_Angeles', -480);
  assert.equal(h.context.refreshTimezoneWatch(), true); assert.equal(h.events.length, 1); assert.equal(h.state.registrations, 1);
  assert.equal(h.context.refreshTimezoneWatch(), false);
});

test('polling remains available when native broadcast registration is unsupported', () => {
  const h = setup({noReceiver:true}); let calls = 0;
  h.context.startTimezoneWatch(()=>{throw Error('isolated subscriber');}); h.context.startTimezoneWatch(()=>calls++);
  h.change('America/Los_Angeles', -480); for(const tick of h.timers.values())tick();
  assert.equal(calls, 1); assert.equal(h.events.length, 1); assert.equal(h.state.receiver, null);
});

test('each signature uses one fresh native timezone object and keeps fractional offsets', () => {
  const h=setup();let reads=0,imports=0;const original=h.context.plus.android.importClass;
  h.context.plus.android.importClass=(...args)=>{imports++;const klass=original(...args),getDefault=klass.getDefault;klass.getDefault=()=>{reads++;return getDefault();};return klass;};
  assert.equal(h.context.getTimezoneSignature(),'Asia/Shanghai|480|GMT+08:00');assert.equal(reads,1);
  h.change('America/Los_Angeles',-480);
  assert.equal(h.context.getTimezoneSignature(),'America/Los_Angeles|-480|GMT-08:00');assert.equal(reads,2);
  h.change('Asia/Kathmandu',345);
  assert.equal(h.context.getTimezoneSignature(),'Asia/Kathmandu|345|GMT+05:45');assert.equal(reads,3);assert.equal(imports,1,'only the Java class is reused, not the timezone value');
});
