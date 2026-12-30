import json,subprocess,re,os,sys,tarfile,io
from concurrent.futures import ThreadPoolExecutor
sys.stdout.reconfigure(encoding='utf-8')
cu=lambda u,t=100:subprocess.run(['curl','-sL','-m',str(t),'-A','photo-research/1.0',u],capture_output=True).stdout
def z(i):
    try:
        r=json.loads(cu(f'https://zenodo.org/api/records/{i}')); o=[]
        for f in r['files']:
            if f['key'].lower().endswith('.pdf'):
                b=cu(f['links']['self']); open(f'soles/pdf/z{i}.pdf','wb').write(b); o.append(len(b))
        return i,r['metadata']['license']['id'],r['metadata']['title'][:80],o
    except Exception as e: return i,repr(e)[:80]
def p(i):
    x=cu(f'https://www.ncbi.nlm.nih.gov/pmc/utils/oa/oa.fcgi?id=PMC{i}').decode(errors='replace'); m=re.search(r'license="([^"]+)"',x); h=re.search(r'href="(ftp://[^"]+tar\.gz)"',x)
    if not h: return i,m and m[1],x[-160:]
    b=cu(h[1].replace('ftp://','https://'),200); n=0
    try:
        for t in tarfile.open(fileobj=io.BytesIO(b)):
            k=os.path.basename(t.name)
            if t.isfile() and k.lower().endswith(('.jpg','.jpeg','.png','.nxml')): open(f'soles/pmc/{i}__{re.sub(r"[^A-Za-z0-9._-]","_",k)}','wb').write(tarfile.TarFile.extractfile(tarfile.open(fileobj=io.BytesIO(b)),t).read()); n+=1
    except Exception as e: return i,m[1],len(b),repr(e)[:80]
    return i,m[1],n
with ThreadPoolExecutor(4) as P:
    for r in P.map(lambda a:a[0](a[1]),[(z,i) for i in(13860108,19885754,7427121,18459591,24685644,13969389,582820,8073672,7418682,3229457)]+[(p,i) for i in json.load(open('soles/ids.json'))]): print(r,flush=True)
