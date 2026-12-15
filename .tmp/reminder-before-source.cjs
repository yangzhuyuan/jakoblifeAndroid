const fs = require('node:fs'), path = require('node:path');
const read = fs.readFileSync;
const root = path.resolve('.');
const backup = read('.tmp/reminder-responsiveness-backup.txt', 'utf8');
const before = path.join(backup, 'Main.vue');
fs.readFileSync = function(file, ...args) {
  if (typeof file === 'string' && path.resolve(file) === path.join(root, 'pages/tabBar/main/Main.vue')) return read.call(this, before, ...args);
  return read.call(this, file, ...args);
};
