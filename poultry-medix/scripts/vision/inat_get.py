# healthy backyard/farm chickens with open licences (CC0, CC BY) from iNaturalist: first photo of an observation, max 6 per observer
import json,urllib.request,urllib.parse,os,time,collections
from concurrent.futures import ThreadPoolExecutor
H={'User-Agent':'photo-research/1.0'}; get=lambda u,t=30:urllib.request.urlopen(urllib.request.Request(u,headers=H),timeout=t).read()
R=[];last=0;per=collections.Counter()
for p in range(9):
    q=urllib.parse.urlencode(dict(taxon_name='Gallus gallus domesticus',photo_license='cc0,cc-by',per_page=200,order_by='id',order='asc',id_above=last,fields='(id:!t,uri:!t,user:(id:!t),photos:(id:!t,url:!t,license_code:!t,attribution:!t))'))
    d=[]
    for t in range(4):
        try: d=json.loads(get('https://api.inaturalist.org/v2/observations?'+q,60))['results']; break
        except Exception as e: print('retry',repr(e)[:80],flush=True); time.sleep(3)
    if not d: break
    last=d[-1]['id']
    for o in d:
        ph=[x for x in o['photos'] if x.get('license_code') in('cc0','cc-by')]
        if ph and per[o['user']['id']]<6: per[o['user']['id']]+=1; R.append(dict(id=ph[0]['id'],url=ph[0]['url'].replace('square','medium'),lic=ph[0]['license_code'],by=ph[0].get('attribution',''),page=o['uri'],user=o['user']['id']))
    time.sleep(1); print(p,len(R),flush=True); json.dump(R,open('inat.json','w'))
def g(x):
    f=f"inat/{x['id']}.jpg"
    if os.path.exists(f) and os.path.getsize(f): return 1
    for _ in range(2):
        try: b=get(x['url']); open(f,'wb').write(b); return 1
        except Exception: pass
    return 0
with ThreadPoolExecutor(8) as P: print(sum(P.map(g,R)),'saved',flush=True)
