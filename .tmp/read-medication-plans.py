from zipfile import ZipFile
from pathlib import Path
import xml.etree.ElementTree as ET
import json
root=Path('C:/Users/27474/xwechat_files/wxid_jg1rfb2upl3y12_d4a0/msg/file/2026-11')
ns={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main'}
for name in ['Jakoblife_Medication_Matrix_V2_CN.docx','Jakoblife_用药效果评估方案.docx']:
    with ZipFile(root/name) as z:
        body=ET.fromstring(z.read('word/document.xml')).find('w:body',ns)
        blocks=[]
        for node in body:
            if node.tag.endswith('}p'):
                text=''.join(node.itertext()) if False else ''.join(n.text or '' for n in node.findall('.//w:t',ns))
                if text.strip(): blocks.append(text)
            elif node.tag.endswith('}tbl'):
                for row in node.findall('w:tr',ns):
                    blocks.append(' | '.join(' '.join(''.join(n.text or '' for n in p.findall('.//w:t',ns)) for p in cell.findall('.//w:p',ns)) for cell in row.findall('w:tc',ns)))
        result={'file':name,'blocks':blocks,'images':[n for n in z.namelist() if n.startswith('word/media/')],
          'comments': 'word/comments.xml' in z.namelist()}
        print(json.dumps(result,ensure_ascii=False))
