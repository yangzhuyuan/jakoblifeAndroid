const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'result ='), {});
const localize = vm.runInNewContext(read('pages/api/appLocale.js').replace(/export /g, '') +
  read('pages/api/exportLocale.js').replace(/^import .*\r?\n/gm, '').replace(/export /g, '') + ';localizeExportHeader');
const history = read('pages/tabBar/tendency/Historical_record.vue');
const headerCode = [...history.matchAll(/const lan = uni\.getLocale\(\);([\s\S]*?)for \(let i = 0; i < jsonData\.length; i\+\+\)/g)].map(m => m[0].slice(0, m[0].lastIndexOf('for (')));

test('all three history exports localize only their headers, preserving columns and units', () => {
  assert.equal(headerCode.length, 3);
  for (const code of headerCode) {
    const run = (locale, formatter) => vm.runInNewContext(code + '\nstr', {
      uni: {getLocale: () => locale}, localizeExportHeader: formatter,
      that: {$t: key => { assert.ok(messages[locale.startsWith('ar')?'ar':'es'][key], key); return messages[locale.startsWith('ar')?'ar':'es'][key]; }}
    });
    const before = run('en', html => html);
    for (const locale of ['zh-Hans', 'zh-Hant', 'en', 'en-US']) {
      assert.equal(run(locale, localize), run(locale, html => html), 'legacy header stays byte-identical');
    }
    for (const locale of ['ar', 'ar-SA', 'ar_EG', 'es', 'es-ES', 'es-MX']) {
      const after = run(locale, localize);
      assert.notEqual(after, before);
      assert.equal(after.replace(/>[^<]*</g, '><'), before.replace(/>[^<]*</g, '><'), 'same columns and styles');
      assert.deepEqual(after.match(/\/(?:mmHg|BPM|%|kg)/g), before.match(/\/(?:mmHg|BPM|%|kg)/g));
      assert.doesNotMatch(after, />Date<|>Equipment |Average |Model number/);
    }
  }
});

test('translated labels cannot create extra cells or HTML', () => {
  assert.equal(localize('<tr><td>Date</td><td>BMI</td></tr>', () => 'A&B <value>', 'es'),
    '<tr><td>A&amp;B &lt;value&gt;</td><td>BMI</td></tr>');
});
