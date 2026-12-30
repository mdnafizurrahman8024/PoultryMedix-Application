# same bird in several folders? group the other-disease photos, and look for copies of them in the pox / coryza / healthy training photos
import json,numpy as np,collections,os
from unk import S,E,ls,I
from pool import feat
P=json.load(open('pool.json')); F=np.load('pool.npy').copy(); M='../MLT/'
F/=np.linalg.norm(F,axis=1,keepdims=True)
where={}
for k,L in S.items():
    for p in L: where[p]=k
if not os.path.exists('birdtrain.npy'):
    B=sum([[(c,p) for p in ls(M+d)] for d,c in(('Fowl pox final','pox'),('coryza final','coryza'),('extra coryza','coryza'),('HEALTHY CHICKEN ok','healthy'),('extra healthy heads','healthy'),('bumble foot final','bumble'))],[])
    G=feat([p for _,p in B]); np.save('birdtrain.npy',G); json.dump(B,open('birdtrain.json','w'))
B=json.load(open('birdtrain.json')); G=np.load('birdtrain.npy'); G/=np.linalg.norm(G,axis=1,keepdims=True)
s=F@G.T; b=s.argmax(1); m=s.max(1)
for k in S:
    i=[j for j,p in enumerate(P) if where[p]==k]; print(k,len(i),'near copies in training (>.80):',collections.Counter(B[b[j]][0] for j in i if m[j]>.8),'>.9:',sum(m[j]>.9 for j in i))
ss=F@F.T; par=list(range(len(P)))
def f(x):
    while par[x]!=x: par[x]=par[par[x]]; x=par[x]
    return x
for i,j in zip(*np.where(np.triu(ss,1)>.8)): par[f(i)]=f(j)
g=np.array([f(i) for i in range(len(P))]); print('groups',len(set(g)),collections.Counter(collections.Counter(g).values()).most_common(6)); np.savez('poolg.npz',g=g,m=m,b=b)
