import json,io,os,csv,urllib.request
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
O='../MLT/invalid final/'; os.makedirs(O,exist_ok=True); L=json.load(open('oi/pick.json'))
def g(x):
    f=f"{O}inv_{x['group']}_{x['id']}.jpg"
    if os.path.exists(f): return x,True
    for t in range(2):
        try:
            b=urllib.request.urlopen(f"https://open-images-dataset.s3.amazonaws.com/validation/{x['id']}.jpg",timeout=25).read()
            im=Image.open(io.BytesIO(b)); im.draft('RGB',(600,600)); im=im.convert('RGB'); im.thumbnail((512,512)); im.save(f,quality=88); return x,True
        except Exception as e: err=e
    return x,False
with ThreadPoolExecutor(12) as P: R=list(P.map(g,L))
with open('invalid_sources.csv','w',newline='',encoding='utf-8-sig') as h:
    w=csv.writer(h); w.writerow(['file','group','class','license','author','source_page'])
    for x,ok in R:
        if ok: w.writerow([f"inv_{x['group']}_{x['id']}.jpg",x['group'],x['cls'],x['lic'],x['author'],x['page']])
print(sum(o for _,o in R),'ok of',len(R))
