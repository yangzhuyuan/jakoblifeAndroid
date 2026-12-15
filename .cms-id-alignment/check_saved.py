import json, pathlib, re, html, sys
sys.stdout.reconfigure(encoding='utf-8')
root = pathlib.Path(__file__).resolve().parent
def text(content):
    return re.sub(r'\s+', '', html.unescape(re.sub(r'<[^>]+>', '', content or ''))).replace('•','-').strip()
for value in sys.argv[1:] or ['1172']:
    expected = json.loads((root/'unified'/f'{value}.json').read_text(encoding='utf-8'))
    for env in ['production','qa']:
        actual = json.loads((root/'unify-after'/f'{env}-{value}.json').read_text(encoding='utf-8'))
        if not actual:
            print(env,value,'MISSING'); continue
        a, b = expected['content'], actual.get('content') or ''
        print(env,value,'text=',text(a)==text(b),'images=',re.findall(r'<img[^>]+src="([^"]+)',a)==re.findall(r'<img[^>]+src="([^"]+)',b),'body start=',b[:100])
