# extra training folders + strictly separate test photos
import os,re,json,random,hashlib,collections
from cache import files,I,M
random.seed(4); num=lambda p:int(re.search(r'\.(\d+)',os.path.basename(p)).group(1)); md=lambda p:hashlib.md5(open(p,'rb').read()).hexdigest()
mlt={md(p) for d in os.listdir(M) if 'extra' not in d for p in files(M+d)}
T=files(I+'archive/Train'); J=[]
for k,c in(('cocci','cocci'),('salmo','salmo'),('healthy','healthy_drop'),('ncd','ncd')):
    L=sorted((p for p in T if os.path.basename(p).split('.')[0]==k),key=num); n=len(L); a,b=L[:int(.6*n)],L[int(.68*n):]   # photo numbers split, with a gap
    a=[p for p in a if md(p) not in mlt]; b=[p for p in b if md(p) not in mlt]
    J+=[('ftrain',c,p) for p in random.sample(a,min(340,len(a)))]+[('ftest',c,p) for p in random.sample(b,min(300,len(b)))]
P=I+'Poultry Disease Detection.v1i.folder/'; org=lambda p:re.sub(r'(-\d+-?)?_(jpg|png|jpeg|webp)\.rf\..*','',os.path.basename(p))
for d,c in(('Healthy','healthy_bird'),('coryza','coryza'),('Fowlpox','pox')):
    G=collections.defaultdict(list)
    for s in('train','valid','test'):
        for p in files(P+f'{s}/{d}'): G[org(p)].append(p)
    K=sorted(G); random.shuffle(K); h=int(.55*len(K)); print(d,len(K),'originals')
    J+=[('ptrain',c,random.choice(G[k])) for k in K[:h]]+[('ptest',c,random.choice(G[k])) for k in K[h:]]
json.dump(J,open('pick2.json','w')); print(collections.Counter((a,b) for a,b,_ in J))
