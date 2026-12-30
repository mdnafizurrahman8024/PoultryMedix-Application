import json,urllib.request,urllib.parse,io,collections
from PIL import Image
from concurrent.futures import ThreadPoolExecutor
H={'User-Agent':'photo-research/1.0'}; get=lambda u,t=40:urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=t).read(); R=[]; per=collections.Counter()
for t in('Anas platyrhynchos domesticus','Cairina moschata domestica'):
    q=urllib.parse.urlencode(dict(taxon_name=t,photo_license='cc0,cc-by',per_page=120,order_by='id',order='asc',fields='(id:!t,uri:!t,user:(id:!t),photos:(id:!t,url:!t,license_code:!t,attribution:!t))'))
    for o in json.loads(get('https://api.inaturalist.org/v2/observations?'+q,60))['results']:
        ph=[x for x in o['photos'] if x.get('license_code') in('cc0','cc-by')]
        if ph and per[o['user']['id']]<2: per[o['user']['id']]+=1; R.append(dict(id=ph[0]['id'],url=ph[0]['url'].replace('square','medium'),lic=ph[0]['license_code'],by=ph[0].get('attribution',''),page=o['uri']))
json.dump(R,open('ducks.json','w'))
def g(x):
    try: f=f"ducks/{x['id']}.jpg"; Image.open(io.BytesIO(get(x['url']))).convert('RGB').save(f,quality=92); return f
    except Exception: return None
with ThreadPoolExecutor(8) as P: L=[f for f in P.map(g,R) if f]
open('ducks.txt','w').write('\n'.join(L)); print(len(R),len(L))
