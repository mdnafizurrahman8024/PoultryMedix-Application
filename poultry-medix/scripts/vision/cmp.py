import json,numpy as np,collections,sys
M=json.load(open('meta.json')); s=np.array([m[0] for m in M]); c=np.array([m[1] for m in M]); h=np.array([m[3] for m in M])
C=['cocci','ncd','salmo','healthy_drop','healthy_bird','pox','bumble','coryza','invalid']
D=np.load('f_dino.npy'); P=np.load('f_pc.npy'); nz=lambda a:a/np.linalg.norm(a,axis=1,keepdims=True)
tr=s=='mlt'; y=np.array([C.index(v) if v in C else -1 for v in c])
Z=nz(D[:,:384]); S=Z[~tr]@Z[tr].T; mx=np.zeros(len(M)); mx[~tr]=S.max(1)
same=np.isin(h,h[tr])&~tr
print('birds: similarity to nearest MLT photo'); 
for k in('healthy_bird','pox','bumble','coryza'):
    q=(s=='bird')&(c==k); print(k,int(q.sum()),{t:int((mx[q]<t).sum()) for t in(.7,.75,.8,.85,.9)})
for k in('cocci','ncd','salmo','healthy_drop'):
    q=(s=='farm')&(c==k); print('farm',k,int(q.sum()),{t:int((mx[q]<t).sum()) for t in(.8,.9,.95)})
# groups inside mlt for CV
idx=np.where(tr)[0]; A=(Z[idx]@Z[idx].T>.88)&(y[idx][:,None]==y[idx][None]); g=-np.ones(len(idx),int);k=0
for i in range(len(idx)):
    if g[i]<0:
        st=[i];g[i]=k
        while st:
            j=st.pop()
            for q in np.where(A[j]&(g<0))[0]: g[q]=k;st.append(q)
        k+=1
print('groups',{C[z]:(len(set(g[y[idx]==z])),collections.Counter(g[y[idx]==z]).most_common(1)[0][1]) for z in range(9)})
np.savez('split.npz',idx=idx,g=g,y=y,mx=mx)
def fit(X,y,K=9,it=300,l2=1e-2):
    mu,sd=X.mean(0),X.std(0)+1e-4; Q=np.c_[(X-mu)/sd,np.ones(len(X))].astype(np.float32); W=np.zeros((Q.shape[1],K),np.float32); T=np.eye(K,dtype=np.float32)[y]; w=(len(y)/(K*np.maximum(np.bincount(y,minlength=K),1)))[y][:,None].astype(np.float32); m=0;R=0
    for t in range(1,it+1):
        p=Q@W; p=np.exp(p-p.max(1,keepdims=True)); p/=p.sum(1,keepdims=True); G=Q.T@((p-T)*w)/len(y)+l2*W; m=.9*m+.1*G; R=.99*R+.01*G*G; W-=.01*(m/(1-.9**t))/(np.sqrt(R/(1-.99**t))+1e-8)
    return lambda V:np.exp((lambda q:q-np.log(np.exp(q-q.max(1,keepdims=True)).sum(1,keepdims=True))-q.max(1,keepdims=True))(np.c_[(V-mu)/sd,np.ones(len(V))]@W))
rng=np.random.default_rng(0); u=rng.permutation(g.max()+1); fo=np.zeros(g.max()+1,int); fo[u]=np.arange(len(u))%5; fo=fo[g]
F={'DINOv2':D,'PoultryCheck':P,'both':np.c_[D,P]}
def rep(q,mask):
    r={}
    for z in range(9):
        w=mask&(y==z)
        if w.sum(): r[C[z]]=(round(float((q[w]==z).mean()),2),int(w.sum()))
    return round(float(np.mean([v[0] for v in r.values()])),3),r
bird=(s=='bird')&(mx<.8)&~same
for n,X in F.items():
    pr=np.zeros((len(M),9),np.float32); yy=y[idx]
    for f in range(5): pr[idx[fo==f]]=fit(X[idx[fo!=f]],yy[fo!=f])(X[idx[fo==f]])
    ho=fit(X[idx],yy); o=np.where(~tr)[0]; pr[o]=ho(X[o]); q=pr.argmax(1); np.save('p_'+n+'.npy',pr)
    print('==',n,'\n CV',rep(q,tr),'\n FARM',rep(q,s=='farm'),'\n BIRD<.8',rep(q,bird),'\n PCINV',rep(q,s=='pcinv')[0],'CRD->',collections.Counter(C[i] for i in q[s=='crd']))
