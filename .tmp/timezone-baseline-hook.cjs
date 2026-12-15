const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const baseline = path.join(__dirname, 'timezone-completion-before');
const read = fs.readFileSync;
fs.readFileSync = function (file, ...args) {
  if (typeof file === 'string' || Buffer.isBuffer(file)) {
    const relative = path.relative(root, String(file));
    if (!relative.startsWith('..') && !relative.startsWith('.tmp')) {
      const saved = path.join(baseline, relative);
      if (fs.existsSync(saved)) return read.call(this, saved, ...args);
    }
  }
  return read.call(this, file, ...args);
};
