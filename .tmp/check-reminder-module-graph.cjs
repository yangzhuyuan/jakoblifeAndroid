const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
let source=fs.readFileSync(path.join(root,'tests/bp-reminder-module-exports.test.cjs'),'utf8');
// Reuse the unchanged assertions with the archived fixture in the task temp dir
// and the same @/ alias resolution used by the app build.
source=source.replace('artifacts/ios-bp-missing-export-fix-20261112/excludeBPReaderDevices.txt','.tmp/reminder-export-fixture.txt');
source=source.replace("const source = filename === readerFile ? readerSource : fs.readFileSync(filename, 'utf8');",
  "const source = (filename === readerFile ? readerSource : fs.readFileSync(filename, 'utf8')).replace(/(['\\\"])@\\//g, (_, quote) => quote + path.relative(path.dirname(filename), root).replace(/\\\\/g, '/') + '/');");
fs.writeFileSync(path.join(__dirname,'reminder-module-graph.test.cjs'),source);
