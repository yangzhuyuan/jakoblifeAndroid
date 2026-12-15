from pathlib import Path

root = Path(__file__).resolve().parent
html_dir = root.parent / 'static/htmls'
for name in ['androidPrivacy_ar.html', 'androidPrivacy_es.html', 'androidPrivacy1_ar.html', 'androidPrivacy1_es.html']:
    original = (root / 'privacy-reader-before' / name).read_bytes().decode('utf-8')
    newline = '\r\n' if '\r\n' in original else '\n'
    updated = original.replace('<meta charset="utf-8" />', '<meta charset="utf-8" />' + newline +
        '\t\t<meta name="viewport" content="width=device-width, initial-scale=1" />', 1)
    rules = '\n'.join([
        '\t\thtml {',
        '\t\t\twidth: 100%;',
        '\t\t}',
        '\t\tbody {',
        '\t\t\tbox-sizing: border-box;',
        '\t\t\twidth: 100%;',
        '\t\t\tmargin: 0;',
        '\t\t\tpadding: 16px;',
        '\t\t}',
        '\t\th1, #content {',
        '\t\t\tmax-width: 100%;',
        '\t\t\tword-wrap: break-word;',
        '\t\t\toverflow-wrap: anywhere;',
        '\t\t}',
    ]).replace('\n', newline)
    updated = updated.replace('<style type="text/css">', '<style type="text/css">' + newline + rules, 1)
    (html_dir / name).write_bytes(updated.encode('utf-8'))
    print(name + ': restored original request/body; added mobile viewport and wrapping only')
