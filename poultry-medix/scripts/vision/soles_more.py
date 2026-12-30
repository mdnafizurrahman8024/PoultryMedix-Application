import json,subprocess,re,os,sys,urllib.parse,time
from concurrent.futures import ThreadPoolExecutor
sys.stdout.reconfigure(encoding='utf-8')
cu=lambda u,t=60:subprocess.run(['curl','-sfL','-m',str(t),'-A','photo-research/1.0',u],capture_output=True).stdout
B='https://pmc-oa-opendata.s3.amazonaws.com/'; ids=[]
for q in('(footpad dermatitis OR "foot pad dermatitis" OR pododermatitis OR bumblefoot OR "foot pad lesions" OR "footpad lesions") AND (broiler* OR hens OR chicken* OR turkey* OR poultry)',):
    d=json.loads(cu('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pmc&retmode=json&retmax=1500&sort=relevance&term='+urllib.parse.quote(q+' AND ("cc by license"[filter] OR "cc0 license"[filter])')))['esearchresult']; print('papers',d['count']); ids+=d['idlist']
done=set(json.load(open('soles/ids.json'))); ids=[i for i in dict.fromkeys(ids) if i not in done][:700]; O=[]
def g(i):
    try:
        K=re.findall(r'<Key>([^<]+)</Key>',cu(B+f'?list-type=2&prefix=PMC{i}.').decode(errors='replace')); x=[k for k in K if k.endswith('.xml')]
        if not x: return 0
        s=cu(B+x[0]).decode(errors='replace'); n=0
        for f in re.findall(r'<fig[ >].*?</fig>',s,re.S):
            c=re.sub(r'\s+',' ',re.sub('<[^>]+>',' ',(re.search(r'<caption>.*?</caption>',f,re.S) or [''])[0]))
            if not re.search(r'foot ?-?pads?\b|pododermat|bumble|plantar',c,re.I) or not re.search(r'photo|image|picture|scor(e|ing) (scale|system|0|1|guide)|score 0|macroscop|gross|example|representative|scale|appearance|normal|healthy',c,re.I) or re.search(r'P ?[<=] ?0?\.\d|\bSEM\b|means',c): continue
            h=re.search(r'xlink:href="([^"]+)"',f); k=[k for k in K if h and os.path.basename(k).startswith(h[1].split('.')[0]) and re.search(r'\.(jpe?g|png)$',k,re.I)]
            if not k: continue
            b=cu(B+urllib.parse.quote(k[0])); p=f'soles/more/PMC{i}_{os.path.basename(k[0])}'
            if len(b)>8000: open(p,'wb').write(b); O.append((p,c[:400])); n+=1
        return n
    except Exception as e: return 0
t=time.time()
with ThreadPoolExecutor(10) as P: r=list(P.map(g,ids))
json.dump(sorted(O),open('soles/more.json','w')); print(len(ids),'papers read',len(O),'pictures',round(time.time()-t),'s'); [print(n,p.split('/')[-1],'|',c[:170]) for n,(p,c) in enumerate(sorted(O))]
open('soles_more.txt','w').write('\n'.join(p for p,_ in sorted(O)))
