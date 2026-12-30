# v3: training list (folders in MLT, new ones added here) and test list; test photos never enter training
import json,os,re,random,shutil,csv,collections,io,urllib.request,hashlib,sys,numpy as np
from unk import S,E,ls,I,A
random.seed(12); M='../MLT/'; md=lambda p:hashlib.md5(open(p,'rb').read()).hexdigest(); rows=[]
def put(d,p,name,lic,by,src):
    os.makedirs(M+d,exist_ok=True); q=f'{M}{d}/{name}'; 
    if not os.path.exists(q): shutil.copy2(p,q)
    rows.append([d,name,lic,by,src]); return q
TE=[]; MM=json.load(open('meta2.json'))
# old test, same photos as for v2 (the 27 Open Images hens are fetched again)
os.makedirs('hens',exist_ok=True)
for s,c,k in json.load(open('test.json')):
    p=MM[k][2]
    if s=='htest':
        i=os.path.basename(p.replace('\\','/'))[:-4]; p=f'hens/{i}.jpg'
        for sp in('test','validation'):
            if os.path.exists(p): break
            try: open(p,'wb').write(urllib.request.urlopen(f'https://open-images-dataset.s3.amazonaws.com/{sp}/{i}.jpg',timeout=30).read())
            except Exception: pass
    TE.append((s,c,p))
print('old test',len(TE),'missing',sum(not os.path.exists(p) for _,_,p in TE))
# more farm droppings: the salmonella and healthy classes were the weak ones
num=lambda p:int(re.search(r'\.(\d+)',os.path.basename(p)).group(1)); T=ls(I+'archive/Train'); have={md(q) for d in os.listdir(M) if os.path.isdir(M+d) and('extra farm' in d or 'pcr' in d.lower() or 'cocc' in d or 'salmo' in d) for q in ls(M+d)}
for k,d,n in(('salmo','extra farm salmonella 2',400),('healthy','extra farm healthy feces 2',300),('cocci','extra farm coccidiosis 2',150)):
    L=sorted((p for p in T if os.path.basename(p).split('.')[0]==k),key=num); a=[p for p in L[:int(.6*len(L))] if md(p) not in have]
    for p in random.sample(a,min(n,len(a))): put(d,p,os.path.basename(p),'CC BY 4.0','Machuve et al.','https://doi.org/10.5281/zenodo.4628934')
# healthy feet and healthy birds from iNaturalist: people split into training and test
N={str(x['id']):x for x in json.load(open('inat.json'))}; tst=lambda x:int(hashlib.md5(str(x['user']).encode()).hexdigest(),16)%3==0
feet=json.load(open('feet_ok.json')); LIC={'cc0':'CC0','cc-by':'CC BY 4.0'}
used=set()
for f in feet:
    x=N[f.split('_')[0]]; used.add(str(x['id']))
    if tst(x): TE.append(('feet','healthy_bird','feet/'+f))
    else: put('extra healthy feet','feet/'+f,f,LIC[x['lic']],x['by'],x['page'])
ok=json.load(open('inat_ok.json')); a=ok['test']; b=ok['train']
TE+=[('inat','healthy_bird',f'inat/{k}.jpg') for k in a]
for k in b: x=N[k]; put('extra healthy birds',f'inat/{k}.jpg',f'inat_{k}.jpg',LIC[x['lic']],x['by'],x['page'])
# Wikimedia: living chickens' feet are a second, separate test; feet sold as food belong to "not poultry"
CM=json.load(open('commons.json')); CL=open('commons.txt').read().split()
TE+=[('feet_wiki','healthy_bird',CL[i]) for i in(0,1,2,8,9,11,31,32,33,34,36,39,42,44,47)]
for i in list(range(14,31))+list(range(49,87)):
    r=CM[int(os.path.basename(CL[i])[:-4])]; put('extra not poultry',CL[i],'food_'+os.path.basename(CL[i]),r[3],r[4],r[5])
# "other problem": photos of diseases we have no class for; whole groups of look-alikes go to one side
P=json.load(open('pool.json')); z=np.load('poolg.npz'); g,m=z['g'],z['m']; w={p:k for k,L in S.items() for p in L}
bl=open('l_bird.txt').read().split('\n'); like={6,10,15,19,21,22,26,27,30,33,46,47,53,56,57,59,61,65,69,73,75,78,79,86,89,95,96,97,98,116,118,121,122,132,155,158,159,161,163,164,170,171}|{23,84,87,91,99,108,157,165}; look={bl[i] for i in like}
half=lambda k:int(hashlib.md5(str(k).encode()).hexdigest(),16)%2==0; cnt=collections.Counter()
for j,p in enumerate(P):
    k=w[p]
    if k in('avian influenza','"Avian" folder','CRD') and m[j]<.75:
        if p not in bl: continue
        if half(g[j]): TE.append(('unk_'+{'avian influenza':'ai','"Avian" folder':'avian','CRD':'crd'}[k],'other',p))
        elif p not in look: put('other problems final',p,f'o{j}_'+re.sub(r'[^\w.]','_',os.path.basename(p))[-60:],'user collection / Roboflow, licence not stated','',k); cnt[k]+=1
    if k=='opened birds / organs':
        held=any(t in p for t in('Gumboro','gumboro','Cholera','typhoid','Pullorum','Colibacilosis','duck'))
        if held: TE.append(('unk_organ','other',p))
        else: put('other problems final',p,f'o{j}_'+re.sub(r'[^\w.]','_',os.path.basename(p))[-60:],'user collection, licence not stated','',k); cnt[k]+=1
    if k=='Evet other lesions' and m[j]<.75: TE.append(('unk_evet','other',p))
ev=open('l_pox.txt').read().split('\n'); TE+=[('evpox','pox',ev[i]) for i in(0,5,6,8,11,12,13,15,21,24,25,26,28,30,33,42)]
json.dump(TE,open('test3.json','w')); print('other',cnt,'| test',collections.Counter((a,b) for a,b,_ in TE))
with open('extra_sources_v3.csv','w',newline='',encoding='utf-8-sig') as h: c=csv.writer(h); c.writerow(['folder','file','license','author','source']); c.writerows(rows)
import random as r2
DK=sorted(ls(M+'Duck/Duck')+ls(M+'Duck/duckling')); r2.Random(8).shuffle(DK); TE+=[('duck','healthy_bird',p) for p in DK[:70]]; json.dump(TE,open('test3.json','w'))
K={'coccidiosis final':'cocci','PCRNCD - final':'ncd','salmonelosiss final':'salmo','pcrhealthy feces':'healthy_drop','HEALTHY CHICKEN ok':'healthy_bird','Fowl pox final':'pox','bumble foot final':'bumble','coryza final':'coryza','invalid final':'invalid','extra farm coccidiosis':'cocci','extra farm coccidiosis 2':'cocci','extra farm healthy feces':'healthy_drop','extra farm healthy feces 2':'healthy_drop','extra farm salmonella':'salmo','extra farm salmonella 2':'salmo','extra farm newcastle':'ncd','extra coryza':'coryza','extra healthy heads':'healthy_bird','extra healthy birds':'healthy_bird','extra healthy feet':'healthy_bird','extra not poultry':'invalid','other problems final':'other'}
TR=[(d,c,p) for d,c in K.items() for p in ls(M+d)]+[('Duck','healthy_bird',p) for p in DK[70:]]; json.dump(TR,open('train3.json','w')); print('train',len(TR),collections.Counter(c for _,c,_ in TR)); print('folders not used',[d for d in os.listdir(M) if os.path.isdir(M+d) and d not in K])
