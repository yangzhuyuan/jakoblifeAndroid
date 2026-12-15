import json,pathlib,difflib,sys
sys.stdout.reconfigure(encoding='utf-8')
p=pathlib.Path(__file__).resolve().parent/'unify-after'
for value in sys.argv[1:]:
 a=json.loads((p/f'production-{value}.json').read_text(encoding='utf-8'))['content']
 b=json.loads((p/f'qa-{value}.json').read_text(encoding='utf-8'))['content']
 for tag,i,j,k,l in difflib.SequenceMatcher(None,a,b,autojunk=False).get_opcodes():
  if tag!='equal': print(value,tag,repr(a[max(0,i-80):j+80]),repr(b[max(0,k-80):l+80]))
