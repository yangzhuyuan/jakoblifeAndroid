import hashlib
import html
import json
import pathlib
import re
import sys
from html.parser import HTMLParser

sys.stdout.reconfigure(encoding='utf-8')
root = pathlib.Path(__file__).resolve().parent
protected_ids = [1, 1111, 1130, 1131, *range(1134, 1139), *range(1149, 1162), 1166, 1167]

def read(folder, name):
    return json.loads((root / folder / name).read_text(encoding='utf-8'))

def sha(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()

def text(value):
    return re.sub(r'\s+', '', html.unescape(re.sub(r'<[^>]+>', '', value or ''))).replace('•', '-')

class CanonicalHTML(HTMLParser):
    def __init__(self, value):
        super().__init__(convert_charrefs=True)
        self.parts = []
        # Quill inserts empty paragraphs/headings and can reorder class names when pasting.
        value = re.sub(r'<(p|h[1-6])\b[^>]*>\s*(?:<br\s*/?>\s*)*</\1>', '', value or '')
        self.feed(value)

    def handle_starttag(self, tag, attrs):
        attrs = [(k, ' '.join(sorted(v.split())) if k == 'class' and v else v) for k, v in attrs]
        self.parts.append(['start', tag, sorted(attrs)])

    def handle_endtag(self, tag):
        self.parts.append(['end', tag])

    def handle_data(self, data):
        value = re.sub(r'\s+', ' ', data).strip()
        if value:
            self.parts.append(['text', value])

def canonical(value):
    return json.dumps(CanonicalHTML(value).parts, ensure_ascii=False, separators=(',', ':'))

def urls(value, tag, attr):
    return re.findall(fr'<{tag}\b[^>]*\b{attr}="([^"]+)"', value or '')

errors = []
originals = []
for env in ['production', 'qa']:
    for article_id in protected_ids:
        name = f'{env}-{article_id}.json'
        before, after = read('unify-before', name), read('unify-after', name)
        unchanged = before == after
        originals.append({'environment': env, 'id': article_id, 'unchanged': unchanged,
                          'contentSha256': sha(after.get('content') or '')})
        if not unchanged:
            errors.append({'environment': env, 'id': article_id,
                           'changedKeys': [k for k in before.keys() | after.keys() if before.get(k) != after.get(k)]})

rows = []
for draft in read('unified', 'articles.json'):
    article_id = draft['articleId']
    records = {env: read('unify-after', f'{env}-{article_id}.json') for env in ['production', 'qa']}
    p, q = records['production'], records['qa']
    bodies = {env: item.get('content') or '' for env, item in records.items()}
    checks = {
        'idsMatch': all(str(item['articleId']) == str(article_id) for item in records.values()),
        'titlesMatchDraft': all(item['title'] == draft['title'] for item in records.values()),
        'descriptionsMatchDraft': all(item['description'] == draft['description'] for item in records.values()),
        'bodyTextMatchesDraft': all(text(value) == text(draft['content']) for value in bodies.values()),
        'imagesMatchDraft': all(urls(value, 'img', 'src') == urls(draft['content'], 'img', 'src') for value in bodies.values()),
        'linksMatchDraft': all(urls(value, 'a', 'href') == urls(draft['content'], 'a', 'href') for value in bodies.values()),
        'normalizedHTMLMatchesBetweenEnvironments': canonical(bodies['production']) == canonical(bodies['qa']),
    }
    if not all(checks.values()):
        errors.append({'id': article_id, 'failedChecks': [k for k, v in checks.items() if not v]})
    rows.append({'id': article_id, 'originalArticleId': draft['chineseSourceId'], 'locale': draft['locale'],
                 'title': draft['title'], 'description': draft['description'], 'contentStatus': draft['contentStatus'],
                 'sourceSha256': draft['sourceSha256'], 'sourceEnvironment': 'production',
                 'contentSha256ByEnvironment': {env: sha(value) for env, value in bodies.items()},
                 'normalizedContentSha256': sha(canonical(bodies['production'])),
                 'images': len(urls(bodies['production'], 'img', 'src')),
                 'rawHTMLIdentical': bodies['production'] == bodies['qa'], 'checks': checks})

report = {'verifiedDate': '2026-11-25', 'records': rows, 'originalArticles': originals,
          'normalization': 'Compare HTML structure, attributes, text, image and link URLs; ignore class order, whitespace and empty Quill paragraphs/headings.',
          'errors': errors}
(root / 'unified-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps({'newRecordsPerEnvironment': len(rows), 'originalRecordsUnchanged': sum(row['unchanged'] for row in originals),
                  'rawHTMLIdentical': sum(row['rawHTMLIdentical'] for row in rows),
                  'normalizedHTMLIdentical': sum(row['checks']['normalizedHTMLMatchesBetweenEnvironments'] for row in rows),
                  'errors': errors}, ensure_ascii=False, indent=2))
sys.exit(bool(errors))
