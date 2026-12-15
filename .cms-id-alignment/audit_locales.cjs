const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const compiler = require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/vue-template-compiler');
const parser = require('D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli/node_modules/@babel/parser');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const walk = dir => fs.readdirSync(path.join(root, dir), {withFileTypes:true}).flatMap(e => e.isDirectory() ? walk(dir + '/' + e.name) : [dir + '/' + e.name]);
const files = ['App.vue', 'main.js', 'pages.json', ...walk('pages'), ...walk('components'), ...walk('locale'), ...walk('static/htmls')].filter(f => /\.(vue|js|json|html)$/.test(f));
const messages = vm.runInNewContext(read('pages/api/language.js').replace('export default', 'result ='), {});
const beforeFile = path.join(__dirname, 'locale-audit-before.json');
if (!fs.existsSync(beforeFile)) fs.writeFileSync(beforeFile, JSON.stringify({hashes:Object.fromEntries(files.map(f=>[f,crypto.createHash('sha256').update(read(f)).digest('hex')])), legacy:{'zh-CN':messages['zh-CN'],'en-US':messages['en-US']}}, null, 2));
const used = new Map();
const dynamic = [], hardcoded = [], scriptText = [], parseErrors = [];
function scanScript(source,file,offset=0) {
  try {
    const ast=parser.parse(source,{sourceType:'unambiguous',plugins:['optionalChaining','objectRestSpread','classProperties','dynamicImport']});
    const visit=(n,parent) => {
      if(!n||typeof n!=='object')return;
      if(n.type==='StringLiteral' && /[\p{L}]/u.test(n.value) && parent?.type==='ObjectProperty' && parent.value===n) {
        const key=parent.key.name||parent.key.value;
        if(['title','content','placeholder','confirmText','cancelText','label','message','emptyText','loadingText'].includes(key)) scriptText.push({file,line:n.loc.start.line+offset,key,text:n.value});
      }
      for(const [key,v] of Object.entries(n))if(!['loc','tokens','comments','leadingComments','trailingComments','innerComments'].includes(key)) {
        if(Array.isArray(v))v.forEach(c=>visit(c,n)); else if(v&&typeof v==='object')visit(v,n);
      }
    };visit(ast);
  }catch(e){parseErrors.push({file,error:e.message});}
}
function scanCalls(source, file, lineOffset = 0) {
  const pattern = /(?:\$t|\$localeText)\(\s*(['"])((?:\\.|(?!\1)[^\\])*)\1/g;
  for (const m of source.matchAll(pattern)) {
    const key = m[2];
    const at = file + ':' + (source.slice(0,m.index).split('\n').length + lineOffset);
    if (/^\s*\+/.test(source.slice(m.index+m[0].length))) {dynamic.push({key,at});continue;}
    if(!used.has(key))used.set(key,[]);
    used.get(key).push(at);
  }
}
for (const f of files.filter(f=>/\.(vue|js)$/.test(f)&&f!=='pages/api/language.js')) {
  const source=read(f);
  if(f.endsWith('.js')) {scanCalls(source,f);scanScript(source,f);continue;}
  const sfc=compiler.parseComponent(source);
  if(sfc.script) {const offset=source.slice(0,sfc.script.start).split('\n').length-1;scanCalls(sfc.script.content,f,offset);scanScript(sfc.script.content,f,offset);}
  if(!sfc.template)continue;
  const tpl=sfc.template.content.replace(/<!--[\s\S]*?-->/g, m=>'\n'.repeat(m.split('\n').length-1));
  scanCalls(tpl,f);
  const compiled=compiler.compile(tpl,{outputSourceRange:true});
  const seen=new Set();
  function visit(n) {
    if(!n||seen.has(n))return;seen.add(n);
    if(n.type===3 && /[\p{L}]/u.test(n.text) && !n.isComment) hardcoded.push({file:f,line:tpl.slice(0,n.start||0).split('\n').length,text:n.text.trim()});
    if(n.attrsList) for(const a of n.attrsList) if(/^(placeholder|title|confirm-text|cancel-text|label|text|loading-text)$/.test(a.name)&&/[\p{L}]/u.test(a.value)) hardcoded.push({file:f,line:tpl.slice(0,a.start||n.start||0).split('\n').length,attr:a.name,text:a.value});
    for(const c of n.children||[])visit(c);
    for(const b of n.ifConditions||[])visit(b.block);
    for(const b of Object.values(n.scopedSlots||{}))visit(b);
  }
  visit(compiled.ast);
}
const missing = [...used].filter(([key])=>!messages.ar[key]||!messages.es[key]).map(([key,at])=>({key,at,ar:messages.ar[key],es:messages.es[key],en:messages['en-US'][key]}));
const untranslated=Object.entries(messages.ar).filter(([k,v])=>/[\u4e00-\u9fff]/.test(v)).map(([key,ar])=>({key,ar,es:messages.es[key]}));
const report={files:files.length,usedKeys:used.size,counts:Object.fromEntries(Object.entries(messages).map(([k,v])=>[k,Object.keys(v).length])),missing,dynamic,hardcoded,scriptText,parseErrors,untranslated};
fs.writeFileSync(path.join(__dirname,'locale-audit-findings.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({files:report.files,usedKeys:report.usedKeys,counts:report.counts,missing,hardcodedCount:hardcoded.length,dynamicCount:dynamic.length,untranslatedCount:untranslated.length},null,2));
