# linear DINOv2 teachers; every training photo is judged by copies that never saw its look-alikes
import json,numpy as np,torch,torch.nn.functional as F,sys,collections,os
C=['cocci','ncd','salmo','healthy_drop','healthy_bird','pox','bumble','coryza','invalid','other']; torch.set_num_threads(6)
J=json.load(open('train3.json')); TE=json.load(open('test3.json')); n=len(J); y=np.array([C.index(c) for _,c,_ in J]); yt=np.array([C.index(c) if c in C else -1 for _,c,_ in TE]); st=np.array([s for s,_,_ in TE])
def ld(w):
    f=np.concatenate([np.load(f'f3_{w}_{p}.npy') for p in range(8) if os.path.exists(f'f3_{w}_{p}.npy')]).copy(); d=f.shape[1]//2; f[:,:d]/=np.linalg.norm(f[:,:d],axis=1,keepdims=True); f[:,d:]/=np.linalg.norm(f[:,d:],axis=1,keepdims=True); return f
A={w:ld(w) for w in('s','b') if os.path.exists(f'f3_{w}_0.npy')}; A['s+b']=np.concatenate(list(A.values()),1) if len(A)>1 else A['s']
G=A['s']/np.sqrt(2); sim=lambda a,b:G[a]@G[b].T
new=np.array(['v3' in d or d.endswith(' 2') or d in('extra healthy feet','extra healthy birds','other problems final','extra not poultry') for d,_,_ in J]); keep=np.ones(n,bool)
for i in np.where(new)[0]: keep[i]=(G[i]@G[n:].T).max()<.93
print('new training photos dropped for looking like a test photo',(~keep).sum()); np.save('keep3.npy',keep)
par=list(range(n))
def f(x):
    while par[x]!=x: par[x]=par[par[x]]; x=par[x]
    return x
for a in range(0,n,1000):
    s=G[a:a+1000]@G[:n].T
    for i,j in zip(*np.where(s>.9)):
        if a+i<j: par[f(a+i)]=f(j)
g=np.array([f(i) for i in range(n)]); u={v:i for i,v in enumerate(np.random.default_rng(1).permutation(np.unique(g)))}; fo=np.array([u[v]%5 for v in g])
def fit(X,y,l2=2e-4,it=250):
    X=torch.from_numpy(X*6); Y=torch.from_numpy(y); W=torch.zeros(X.shape[1],10,requires_grad=True); b=torch.zeros(10,requires_grad=True); w=torch.tensor([1/max(1,(y==k).sum()) for k in range(10)],dtype=torch.float32); w=w/w.mean(); o=torch.optim.LBFGS([W,b],max_iter=it,history_size=10,line_search_fn='strong_wolfe')
    def c(): o.zero_grad(); l=F.cross_entropy(X@W+b,Y,weight=w)+l2*(W**2).sum(); l.backward(); return l
    o.step(c); return lambda Z:torch.softmax(torch.from_numpy(Z*6)@W.detach()+b.detach(),1).numpy()
for w,X in A.items():
    p=fit(X[:n][keep],y[keep])(X[n:]); q=p.argmax(1); print(w,' '.join(f'{s}/{C[k]}:{(q[(st==s)&(yt==k)]==k).mean():.2f}' for s in dict.fromkeys(st) for k in range(10) if ((st==s)&(yt==k)).any()),flush=True)
X=A['s+b']; T=np.zeros((n,10),np.float32)
for k in range(5): m=(fo!=k)&keep; T[fo==k]=fit(X[:n][m],y[m])(X[:n][fo==k])
print('unseen folds',' '.join(f'{C[k]}:{(T.argmax(1)[y==k]==k).mean():.2f}' for k in range(10))); np.save('teacher3.npy',T)
