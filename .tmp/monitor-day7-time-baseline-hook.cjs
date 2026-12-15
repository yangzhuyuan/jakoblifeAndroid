const fs = require('node:fs');
const path = require('node:path');
const originalRead = fs.readFileSync;
const target = path.resolve(__dirname, '../pages/tabBar/main/globalweather/day_monitoring_report_7.vue');
const baseline = path.resolve(__dirname, 'monitor-day7-time-label-before/day_monitoring_report_7.vue');
fs.readFileSync = function(file, ...args) {
  return originalRead.call(this, typeof file === 'string' && path.resolve(file) === target ? baseline : file, ...args);
};
