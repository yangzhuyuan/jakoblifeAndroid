const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = process.cwd();
const vue = 'D:/HBuilderX.4.66.2025051912/HBuilderX/plugins/uniapp-cli-vite/node_modules/vue/dist/vue.global.js';
function preview(url) {
  const source = fs.readFileSync(path.join(root, 'pages/tabBar/main/BPReader.vue'), 'utf8');
  const template = source.split('<template>')[1].split('</template>')[0]
    .replace(/<(\/?)(view|text|image|scroll-view)(?=[\s>])/g, (_, slash, tag) => '<' + slash + ({view:'div', text:'span', image:'img', 'scroll-view':'div'}[tag]));
  const css = source.split('<style scoped>')[1].split('</style>')[0].replace(/(-?[\d.]+)rpx/g, 'calc($1 * 100vw / 750)').replace(/\btext(?=\s*\{)/g, 'span').replace(/\bimage(?=\s*\{)/g, 'img');
  const messages = JSON.parse(fs.readFileSync(path.join(__dirname, 'messages.json'), 'utf8'));
  const pageStyle = JSON.parse(fs.readFileSync(path.join(root, 'pages.json'), 'utf8').match(/"path":\s*"pages\/tabBar\/main\/BPReader",\s*"style":\s*(\{[^}]+\})/)[1]);
  const locale = url.searchParams.get('lang') || 'en-US';
  const state = url.searchParams.get('state') || 'empty';
  const icons = JSON.parse(fs.readFileSync(path.join(root, 'uni_modules/uni-icons/components/uni-icons/icons.js'), 'utf8').replace('export default', '').trim().replace(/;$/, ''));
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
  *{box-sizing:border-box}body{margin:0;font-family:Arial,'Microsoft YaHei',sans-serif;background:#eaf4fe}button{display:block;font-family:inherit;border:0;cursor:pointer}img{display:block;object-fit:contain}img[mode="aspectFill"]{object-fit:cover}button[disabled]{cursor:default}.nav{height:44px;display:flex;align-items:center;justify-content:center;background:${pageStyle.navigationBarBackgroundColor};color:#070e18;font-weight:700;font-size:18px}.back{position:absolute;left:18px;width:10px;height:10px;border-left:2px solid;border-bottom:2px solid;transform:rotate(45deg)}.uni-icons{font-family:uniicons;display:inline-block;line-height:1;flex-shrink:0;text-align:center}.popup-preview{position:fixed;inset:0;background:#0006;z-index:20;display:flex;align-items:center;justify-content:center}.editor-scroll{overflow:auto}
  @font-face{font-family:uniicons;src:url('/uni_modules/uni-icons/components/uni-icons/uniicons.ttf')}
  ${css}</style><div class="nav"><span class="back"></span>${messages[locale]['血压拍照识别']}</div><div id="app"></div><script src="/vue.js"></script><script>
  const dictionary=${JSON.stringify(messages[locale])};const glyphs=${JSON.stringify(icons.glyphs)};
  const state=${JSON.stringify(state)};
  const app=Vue.createApp({template:${JSON.stringify(template)}, data(){return {imagePath:state==='photo'||state==='busy'?'/static/image/bp-reader-monitor.png':'',hasReadings:state==='result'||state==='editor',recognizing:state==='busy',busy:state==='busy',availabilityMessage:state==='error'?'Camera unavailable. Please try again.':'',errorMessage:'',confirmed:false,reported:false,submitting:false,choosing:false,checkingUsage:false,displayedReadings:{systolic:'120',diastolic:'78',pulse:'72',unit:'mmHg'},sourceUnitConfirmed:true,unitRecognitionHint:'',autoReportSeconds:10,scanSource:'photo',photoStatusMessage:'',formError:'',editorVisible:state==='editor',form:{systolic:'120',diastolic:'78',pulse:'72',unit:'mmHg'},units:['mmHg','kPa'],uploadPreview:''}},methods:{$t(key){return dictionary[key]||key},previewPhoto(){},openLiveScan(){},choosePhoto(){},recognizePhoto(){},openEditor(){},onEditorChange(){},closeEditor(){},setUnit(){},confirmSourceUnit(){},confirmReadings(){}}});
  app.component('uni-icons',{props:['type','size','color'],computed:{glyph(){return String.fromCodePoint(parseInt(glyphs.find(g=>g.font_class===this.type)?.unicode||'e64e',16))},iconSize(){return String(this.size).includes('rpx')?'calc('+parseFloat(this.size)+' * 100vw / 750)':this.size+'px'}},template:'<span class="uni-icons" :style="{fontSize:iconSize,color}">{{glyph}}</span>'});
  app.component('uni-popup',{template:state==='editor'?'<div class="popup-preview"><slot/></div>':'<div style="display:none"></div>'});
  app.mount('#app');
  </script></html>`;
}
http.createServer((req,res)=>{
  const url = new URL(req.url, 'http://127.0.0.1:4178');
  if(url.pathname==='/') {
    const width=Number(url.searchParams.get('width')||375), state=url.searchParams.get('state')||'empty';
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(`<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#d7e4ef;font:14px Arial}main{display:flex;gap:20px;padding:20px;align-items:flex-start}iframe{border:0;width:${width}px;height:900px;background:white}p{margin:0 0 10px}</style><main><section><p>English · ${width}px · ${state}</p><iframe src="/preview?lang=en-US&state=${state}"></iframe></section><section><p>中文 · ${width}px · ${state}</p><iframe src="/preview?lang=zh-CN&state=${state}"></iframe></section></main>`);
  }
  if(url.pathname==='/preview'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(preview(url));}
  const file=url.pathname==='/vue.js'?vue:path.join(root, decodeURIComponent(url.pathname));
  if(url.pathname!=='/vue.js'&&!path.resolve(file).startsWith(root+path.sep)){res.statusCode=403;return res.end();}
  try{const types={'.js':'application/javascript','.png':'image/png','.ttf':'font/ttf'};res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));}catch{res.statusCode=404;res.end();}
}).listen(4178,'127.0.0.1',()=>console.log('BPReader visual preview: http://127.0.0.1:4178'));
