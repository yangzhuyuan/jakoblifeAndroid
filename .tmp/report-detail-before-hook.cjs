// Reproduce the pre-change parsing call sites without modifying workspace files.
const fs = require('node:fs');
const readFileSync = fs.readFileSync;
fs.readFileSync = function(file, ...args) {
  const value = readFileSync.call(this, file, ...args);
  if (typeof value !== 'string' || !/[\\/]pages[\\/]/.test(String(file))) return value;
  return value.replaceAll('reportMeasurementTime(parts[0], detailClock)', 'reportMeasurementTime(parts[0])');
};
