import json,os,shutil,random,numpy as np,csv
from multiprocessing import Pool
from cache import f,M
if __name__=='__main__':
    J=[tuple(a) for a in json.load(open('pick2.json')) if a[1]!='pox']
    bad={2,8,11,19,20,21,24,31,35,41,42,44,56,59,61,63,64,66,73,74,76,79,80,85,86,88,90,92}
    H=sorted(x for x in os.listdir('hens') if x.endswith('.jpg')); good=[h for i,h in enumerate(H) if i not in bad]; random.seed(9); random.shuffle(good); h=len(good)//2
    J+=[('htrain','healthy_bird',os.path.abspath('hens/'+x)) for x in good[:h]]+[('htest','healthy_bird',os.path.abspath('hens/'+x)) for x in good[h:]]
    D={'cocci':'extra farm coccidiosis','salmo':'extra farm salmonella','healthy_drop':'extra farm healthy feces','ncd':'extra farm newcastle','healthy_bird':'extra healthy heads','coryza':'extra coryza'}
    info=json.load(open('oi/hens_info.json')); rows=[]; K=[]
    for s,c,p in J:
        if s.endswith('train'):
            d=M+D[c]; os.makedirs(d,exist_ok=True); q=os.path.join(d,('oi_' if s=='htrain' else '')+os.path.basename(p)); shutil.copy2(p,q)
            i=info.get(os.path.basename(p)[:-4]) if s=='htrain' else None
            rows.append([D[c],os.path.basename(q),*(i or (('CC BY 4.0','Machuve et al.','https://doi.org/10.5281/zenodo.4628934') if s=='ftrain' else ('Roboflow export, licence not stated','','Poultry Disease Detection v1')))]); p=q
        K.append((s,c,p))
    with open('extra_sources.csv','w',newline='',encoding='utf-8-sig') as g: w=csv.writer(g); w.writerow(['folder','file','license','author','source']); w.writerows(rows)
    X=np.load('x.npy',mmap_mode='r'); m=json.load(open('meta.json')); n0=len(m)
    Y=np.lib.format.open_memmap('x2.npy','w+',np.uint8,(n0+len(K),256,256,3))
    for i in range(0,n0,512): Y[i:min(n0,i+512)]=X[i:min(n0,i+512)]
    k=n0
    with Pool(4) as P:
        for a,b in P.imap(f,K,chunksize=16):
            if b is not None: Y[k]=b; m.append(a); k+=1
    Y.flush(); json.dump(m,open('meta2.json','w')); print(n0,k,len(good))
