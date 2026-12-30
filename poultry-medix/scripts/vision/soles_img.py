import fitz,os,glob,json,subprocess,re,sys
from concurrent.futures import ThreadPoolExecutor
os.makedirs('soles/img',exist_ok=True); n=0
for f in glob.glob('soles/pdf/*.pdf'):
    d=fitz.open(f); b=os.path.basename(f)[:-4]; s=set()
    for pg in d:
        for im in pg.get_images(full=True):
            if im[0] in s: continue
            s.add(im[0])
            try:
                p=fitz.Pixmap(d,im[0])
                if p.width<150 or p.height<150: continue
                if p.colorspace is None or p.colorspace.n>3 or p.alpha: p=fitz.Pixmap(fitz.csRGB,p) if p.colorspace else p
                if p.alpha: p=fitz.Pixmap(p,0)
                p.save(f'soles/img/{b}_p{pg.number+1}_{im[0]}.png'); n+=1
            except Exception as e: print(b,repr(e)[:60])
print('pdf pictures',n)
cu=lambda u,t=60:subprocess.run(['curl','-sfL','-m',str(t),'-A','photo-research/1.0',u],capture_output=True).stdout
B='https://pmc-oa-opendata.s3.amazonaws.com/'
def g(i):
    x=cu(B+f'?list-type=2&prefix=PMC{i}.').decode(errors='replace'); K=re.findall(r'<Key>([^<]+)</Key>',x); J=[k for k in K if re.search(r'\.(jpe?g|png)$',k,re.I)]; m=[k for k in K if k.endswith('.json')]; lic=''
    if m:
        try: lic=json.loads(cu(B+m[0])).get('license_code')
        except Exception: pass
    c=0
    for k in J:
        b=cu(B+k.replace(' ','%20'))
        if len(b)>8000: open(f'soles/img/PMC{i}_{os.path.basename(k)}','wb').write(b); c+=1
    return i,len(K),lic,c
with ThreadPoolExecutor(4) as P:
    for r in P.map(g,json.load(open('soles/ids.json'))): print(r,flush=True)
L=sorted(glob.glob('soles/img/*')); open('soles.txt','w').write('\n'.join(l.replace('\\','/') for l in L)); print(len(L))
