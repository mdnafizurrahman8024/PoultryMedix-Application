import subprocess,json,urllib.request,urllib.parse,io,re
from PIL import Image
H={'User-Agent':'photo-research/1.0'}; A='https://commons.wikimedia.org/w/api.php?'
def q(**k): k['format']='json'; return json.loads(cu(A+urllib.parse.urlencode(k)))
cu=lambda u:subprocess.run(['curl','-sL','-m','25','-A','photo-research/1.0',u],capture_output=True,check=True).stdout
R=[]
for c in('Chicken feet','Chicken feet textures','Chicken spurs','Phasianidae feet','Chicken feet (food)'):
    d=q(action='query',generator='categorymembers',gcmtitle='Category:'+c,gcmtype='file',gcmlimit=80,prop='imageinfo',iiprop='url|extmetadata',iiurlwidth=640).get('query',{}).get('pages',{})
    for p in d.values():
        i=p['imageinfo'][0]; m=i['extmetadata']; R.append((c,p['title'],i.get('thumburl'),m.get('LicenseShortName',{}).get('value'),re.sub('<[^>]+>','',m.get('Artist',{}).get('value',''))[:60],i['descriptionurl']))
json.dump(R,open('commons.json','w')); L=[]
from concurrent.futures import ThreadPoolExecutor
def g(a):
    n,r=a
    try: im=Image.open(io.BytesIO(cu(r[2]))).convert('RGB'); im.save(f'commons/{n}.jpg',quality=92); return f'commons/{n}.jpg'
    except Exception as e: return None
with ThreadPoolExecutor(4) as P: L=[x for x in P.map(g,enumerate(R)) if x]
open('commons.txt','w').write('\n'.join(L)); print(len(R),len(L))
