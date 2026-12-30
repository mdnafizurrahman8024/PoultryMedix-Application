import json,sys,numpy as np,collections
which=sys.argv[1]; O=json.load(open(('old' if which=='old' else sys.argv[2])+'/ops.json'))['labels']
mp={'Poultry coccidiosis':'cocci','Newcastle Disease or Ranikhet disease':'ncd','Salmonellosis':'salmo','Healthy':'healthy','Healthy droppings':'healthy','Healthy bird':'healthy','Fowlpox':'pox','Bumblefoot':'bumble','Infectious coryza':'coryza','Not poultry':'invalid'}
L=[mp.get(l.strip(),'other') for l in O]; T=json.load(open('test.json')); P={}
for p in range(8):
    try: P.update(json.load(open(f'res/{which}_{p}')))
    except FileNotFoundError: pass
R=np.array([P[str(i)] for i in range(len(T))]); s=np.array([t[0] for t in T]); y=np.array(['healthy' if t[1].startswith('healthy') else t[1] for t in T])
top=np.array([L[i] for i in R.argmax(1)]); srt=np.sort(R,1); H=-(R*np.log(np.clip(R,1e-12,1))).sum(1)/np.log(R.shape[1]); sure=(srt[:,-1]>=.8)&(srt[:,-1]-srt[:,-2]>=.15)&(H<=.6)
print(which,'set class n | top-1 right | app is sure and right | sure and WRONG | says nothing')
A=[]
for a in('ftest','ptest','htest','pcinv','crd'):
    for c in sorted(set(y[s==a])):
        m=(s==a)&(y==c); ok=top[m]==c; claim=sure[m]&(top[m]!='invalid'); w=claim&~ok
        if c=='invalid': print(a,c,m.sum(),round(ok.mean(),3),'-',round(claim.mean(),3),round(1-claim.mean(),3)); A.append(ok.mean()); continue
        print(a,c,m.sum(),round(ok.mean(),3),round((claim&ok).mean(),3),round(w.mean(),3),round(1-claim.mean(),3),dict(collections.Counter(top[m][~ok]).most_common(3)))
        if a!='crd': A.append(ok.mean())
print('mean top-1',round(float(np.mean(A)),3)); m=s!='crd'; print('overall wrong confident claims',round(float((sure&(top!='invalid')&(top!=y))[m].mean()),4))
