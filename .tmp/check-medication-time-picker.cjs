const fs=require('node:fs');
const assert=require('node:assert/strict');
const root='D:/HBuilderX.4.74.2025063012-alpha/HBuilderX/plugins/uniapp-cli/node_modules/';
const compiler=require(root+'vue-template-compiler');
const sfc=compiler.parseComponent(fs.readFileSync('pages/tabBar/main/Reminders/MedicationReminder.vue','utf8'));
const template=compiler.compile(sfc.template.content);
assert.deepEqual(template.errors,[]);
let picker;
const visited=new Set();
function visit(node){
  if(visited.has(node))return;visited.add(node);
  if(node.tag==='picker'&&node.attrsMap.mode==='multiSelector')picker=node;
  (node.children||[]).forEach(visit);
  (node.ifConditions||[]).forEach(condition=>visit(condition.block));
}
visit(template.ast);assert.ok(picker);
assert.equal(picker.attrsMap.fields,undefined,'time picker must not use date granularity');
// Exercise this project's real App picker initialization; midnight is [0,0].
const runtime=fs.readFileSync(root+'@dcloudio/uni-app-plus/dist/view.umd.js','utf8');
const method=(name,next)=>{
  const start=runtime.indexOf(name+': function ');
  const end=runtime.indexOf('\n    '+next+':',start);
  assert.ok(start>0&&end>start);
  return runtime.slice(start+name.length+2,end).trim().replace(/,$/,'');
};
const mode={TIME:'time',DATE:'date',MULTISELECTOR:'multiSelector',SELECTOR:'selector'};
const target={mode:picker.attrsMap.mode,value:[8,0],range:[Array.from({length:24},(_,i)=>String(i).padStart(2,'0')),Array.from({length:60},(_,i)=>String(i).padStart(2,'0'))],valueSync:null};
target._setValueSync=Function('mode','return '+method('_setValueSync','_show'))(mode);
target._setValueSync();assert.deepEqual(target.valueSync,[8,0]);
target.value=[0,0];target._setValueSync();assert.deepEqual(target.valueSync,[0,0]);
// Use the bundled wheel component's actual confirmation methods, without date fields.
const source=fs.readFileSync(root+'@dcloudio/uni-app-plus/template/common/__uniapppicker.js','utf8');
const tree=require(root+'@babel/parser').parse(source);
const functions={};
function walk(node){
  if(!node||typeof node!=='object')return;
  if(node.type==='ObjectProperty'&&['_getValue','_change'].includes(node.key.name)&&node.value.type==='FunctionExpression')
    functions[node.key.name]=Function('d','return ('+source.slice(node.value.start,node.value.end)+')')(mode);
  for(const [key,value] of Object.entries(node))if(key!=='loc'&&value&&typeof value==='object')Array.isArray(value)?value.forEach(walk):walk(value);
}
walk(tree);assert.ok(functions._getValue&&functions._change);
let confirmed;
const wheel={mode:'multiSelector',valueArray:target.valueSync,...functions,$emit(name,detail){confirmed=detail.value;}};
wheel._change();assert.deepEqual(confirmed,[0,0]);
assert.equal(confirmed.map((value,column)=>target.range[column][value]).join(':'),'00:00');
console.log('Actual HBuilderX wheel initializes 08:00 and confirms midnight as [0,0] -> 00:00');
