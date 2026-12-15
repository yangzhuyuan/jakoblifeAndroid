import concurrent.futures
import hashlib
import json
import pathlib
import sys
import urllib.request

sys.stdout.reconfigure(encoding='utf-8')
root = pathlib.Path(__file__).resolve().parent
phase = 'unify-after' if '--unify-after' in sys.argv else 'unify-before' if '--unify-before' in sys.argv else 'comparison' if '--compare' in sys.argv else 'after' if '--after' in sys.argv else 'before'
directory = root / phase
directory.mkdir(exist_ok=True)
jobs = [(env, base, article_id)
        for env, base, ids in [
            ('production', 'https://jakoblife.jakob-techs.com', [1, 1130, 1149, 1150, 1157, *range(1168, 1178)]),
            ('qa', 'https://jakoblife-qa.jakob-techs.com', [1, 1130, 1157, *range(1172, 1178)])]
        for article_id in ids]
if phase == 'comparison' or phase.startswith('unify-'):
    ids = [1, 1111, 1130, 1131, 1149, 1150, 1151, 1152, 1155, 1156, 1157, 1158, 1159, 1160, 1161, 1166, 1167,
           *range(1168, 1184), 1194, 1195, 1198, 1199]
    if phase.startswith('unify-'):
        ids = [1, 1111, 1130, 1131, *range(1134, 1139), *range(1149, 1162), 1166, 1167, *range(1168, 1200)]
    jobs = [(env, base, article_id) for env, base in [
        ('production', 'https://jakoblife.jakob-techs.com'),
        ('qa', 'https://jakoblife-qa.jakob-techs.com')] for article_id in ids]
if '--ids' in sys.argv:
    selected_ids = {int(value) for value in sys.argv[sys.argv.index('--ids') + 1].split(',')}
    jobs = [job for job in jobs if job[2] in selected_ids]

def read(job):
    env, base, article_id = job
    with urllib.request.urlopen(base + '/prod-api/cms/article/get?articleId=' + str(article_id), timeout=30) as response:
        payload = json.load(response)
    if payload.get('code') != 200:
        raise RuntimeError(str((env, article_id, payload.get('code'))))
    article = payload.get('data')
    (directory / (env + '-' + str(article_id) + '.json')).write_text(json.dumps(article, ensure_ascii=False, indent=2), encoding='utf-8')
    return {'environment': env, 'id': article_id, 'exists': bool(article),
            'title': (article or {}).get('title'),
            'bodyLength': len((article or {}).get('content') or ''),
            'bodySha256': hashlib.sha256(((article or {}).get('content') or '').encode()).hexdigest()}

with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    results = list(pool.map(read, jobs))
(directory / 'inventory.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
for result in results:
    print(json.dumps(result, ensure_ascii=False))
