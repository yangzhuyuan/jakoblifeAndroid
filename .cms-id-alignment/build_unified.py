import hashlib
import html
import json
import pathlib
import re

root = pathlib.Path(__file__).resolve().parent
source_dir = root / 'unify-before'
output = root / 'unified'
output.mkdir(exist_ok=True)
def read(env, article_id):
    return json.loads((source_dir / (env + '-' + str(article_id) + '.json')).read_text(encoding='utf-8'))

source_ids = {1168:1160,1170:1158,1172:1156,1174:1150,1176:1149,1178:1166,1180:1111,1182:1131,1184:1134,1186:1135,1188:1136,1190:1137,1192:1138,1194:1151,1196:1153,1198:1151}
bodies = json.loads((root / 'other-translations.json').read_text(encoding='utf-8'))
for base, name in [(1174,'privacy'),(1176,'service')]:
    for offset, language in enumerate(['es','ar']):
        bodies[str(base+offset)] = (root / (name+'-'+language+'.html')).read_text(encoding='utf-8').strip()
bodies['1169'] = bodies['1169'].replace('تُظهر ميزان', 'يُظهر ميزان')
images = re.findall(r'<img[^>]+src="([^"]+)"', read('production',1156)['content'])
assert len(images) == 3
for article_id in [1172,1173]:
    for i, image in enumerate(images):
        if image.startswith('/'):
            image = 'https://jakoblife.jakob-techs.com' + image
        bodies[str(article_id)] = bodies[str(article_id)].replace('{{IMAGE'+str(i)+'}}','<img src="'+html.escape(image,quote=True)+'">')
video = 'https://v.douyin.com/I68e1F37MiY/'
assert video in read('production',1151)['content']
for article_id in [1194,1195,1198,1199]:
    bodies[str(article_id)] = '<p><a href="'+video+'">'+video+'</a></p>'

records = []
for article_id in range(1168,1200):
    language = 'ar' if article_id % 2 else 'es'
    original_id = source_ids[article_id - article_id % 2]
    original = read('production',original_id)
    old = read('qa',article_id)
    body = bodies.get(str(article_id),'')
    body = re.sub(r'>\s+<', '><', body).strip()
    if language == 'ar' and body:
        body = re.sub(r'<(p|h[1-6])>',r'<\1 class="ql-align-right ql-direction-rtl" dir="rtl" style="direction:rtl;text-align:right">',body)
    assert '{{' not in body
    assert 'jakoblife-qa.' not in body
    record = {'articleId':article_id,'title':old['title'],
              'description':('العربية (ar)' if language=='ar' else 'Español (es)')+' · Original: '+str(original_id)+' · JakobLife',
              'content':body,'locale':language,'chineseSourceId':original_id,
              'chineseSourceTitle':original['title'],
              'sourceSha256':hashlib.sha256((original.get('content') or '').encode()).hexdigest(),
              'contentStatus':'translated-from-chinese' if body else 'reserved-chinese-empty-or-test-only'}
    (output / (str(article_id)+'.json')).write_text(json.dumps(record,ensure_ascii=False,indent=2),encoding='utf-8')
    (output / (str(article_id)+'.html')).write_text('<!doctype html><html lang="'+language+'"><head><meta charset="utf-8"><title>'+html.escape(record['title'])+'</title><style>body{max-width:900px;margin:24px auto;font:16px Arial}img{max-width:100%}.ql-direction-rtl{direction:rtl}.ql-align-right{text-align:right}</style></head><body>'+body+'</body></html>',encoding='utf-8')
    records.append(record)
(output/'articles.json').write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf-8')
(output/'preview.html').write_text('''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>CMS 新增语言译文预览</title>
<style>body{margin:0;font:16px Arial;color:#222}header{position:sticky;top:0;background:#eef4ff;padding:16px;border-bottom:1px solid #ddd}button,input{font:inherit;padding:8px;margin-right:8px}#content{max-width:900px;margin:24px auto;padding:0 20px}img{max-width:100%}#status{color:#075b34;font-weight:bold}.ql-direction-rtl{direction:rtl}.ql-align-right{text-align:right}</style>
<header><label>文章 ID <input id="articleId" type="number" min="1168" max="1199" value="1172"></label><button id="load">显示</button><button id="previous">上一篇</button><button id="next">下一篇</button><button id="copy">复制正文 HTML</button><span id="status"></span><p id="heading"></p></header><main id="content"></main>
<script>const articles='''+json.dumps(records,ensure_ascii=False).replace('</','<\/')+''';let current;
function show(){current=articles.find(a=>a.articleId===Number(document.getElementById('articleId').value));if(!current)return;document.getElementById('heading').textContent=current.articleId+' · '+current.title+' · 中文原文 '+current.chineseSourceId;document.getElementById('content').innerHTML=current.content;document.getElementById('status').textContent='';}
document.getElementById('load').onclick=show;document.getElementById('articleId').onchange=show;
for(const [name,delta] of [['previous',-1],['next',1]])document.getElementById(name).onclick=()=>{document.getElementById('articleId').value=Math.max(1168,Math.min(1199,current.articleId+delta));show();};
document.getElementById('copy').onclick=()=>{function copy(event){event.preventDefault();event.clipboardData.setData('text/html',current.content);event.clipboardData.setData('text/plain',document.getElementById('content').innerText);}document.addEventListener('copy',copy);const ok=document.execCommand('copy');document.removeEventListener('copy',copy);document.getElementById('status').textContent=ok?'已复制 '+current.articleId+' 正文 HTML':'复制未完成';};show();</script></html>''',encoding='utf-8')
print('Prepared',len(records),'articles;',sum(bool(r['content']) for r in records),'nonempty and',sum(not r['content'] for r in records),'reserved.')

# Check contractual periods, contact details, SDK links, illustrations and release numbers.
for article_id in [1176,1177]:
    body = next(r['content'] for r in records if r['articleId']==article_id)
    for token in ['3.7.', '6.1.1.', '9.6.', '10.4.', '30', '12', '7', '5A']:
        assert token in body, (article_id,token)
for article_id in [1174,1175]:
    body = next(r['content'] for r in records if r['articleId']==article_id)
    for token in ['cs@jakob-i.com','info@jakob-ic.com','15302786980','https://www.jakob-ic.com/','https://docs.getui.com/privacy/','https://wap.cmpassport.com/resources/html/contract2.html','https://www.msa-alliance.cn/col.jsp?id=122','https://msv6.wosms.cn/html/oauth/protocol2.html','https://wiki.connect.qq.com/','2025','19','14','6','IMEI','OAID','MEID','Android ID','IMSI','GUID','MAC','SIM']:
        assert token in body, (article_id,token)
for article_id in [1172,1173]:
    body = next(r['content'] for r in records if r['articleId']==article_id)
    assert body.count('<img ') == 3
    assert '10' in body and '12' in body
versions = re.findall(r'\d+\.\d+(?:\.\d+)?', re.sub('<[^>]+>',' ',read('production',1166)['content']))
for article_id in [1178,1179]:
    body = next(r['content'] for r in records if r['articleId']==article_id)
    assert re.findall(r'\d+\.\d+(?:\.\d+)?',body) == versions
print('PASS: policy details, images and every Chinese release number retained.')
