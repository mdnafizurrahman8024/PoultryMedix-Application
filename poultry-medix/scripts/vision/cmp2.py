import json,numpy as np,collections
src=open('cmp.py').read(); exec(src[src.index('def fit('):src.index('rng=np.random')])
M=json.load(open('meta2.json')); s=np.array([m[0] for m in M]); c=np.array([m[1] for m in M]); h=np.array([m[3] for m in M]); D=np.load('f2.npy')
C=['cocci','ncd','salmo','healthy_drop','healthy_bird','pox','bumble','coryza','invalid']; y=np.array([C.index(v) if v in C else -1 for v in c])
nz=lambda a:a/np.linalg.norm(a,axis=1,keepdims=True); Z=nz(D[:,:384])
tr=np.isin(s,['mlt','ftrain','ptrain','htrain']); idx=np.where(tr)[0]; te=np.isin(s,['ftest','ptest','htest','pcinv'])
mx=np.zeros(len(M)); mx[te]=(Z[te]@Z[idx].T).max(1); lim=np.where(s=='ftest',.95,.88); te&=(mx<lim)&~np.isin(h,h[tr])
A=(Z[idx]@Z[idx].T>.88)&(y[idx][:,None]==y[idx][None]); g=-np.ones(len(idx),int);k=0
for i in range(len(idx)):
    if g[i]<0:
        st=[i];g[i]=k
        while st:
            j=st.pop()
            for q in np.where(A[j]&(g<0))[0]: g[q]=k;st.append(q)
        k+=1
u=np.random.default_rng(0).permutation(g.max()+1); fo=np.zeros(g.max()+1,int); fo[u]=np.arange(len(u))%5; fo=fo[g]
def rep(q,mask):
    r={C[z]:(round(float((q[mask&(y==z)]==z).mean()),2),int((mask&(y==z)).sum())) for z in range(9) if (mask&(y==z)).any()}; return round(float(np.mean([v[0] for v in r.values()])),3),r
if __name__=='__main__':
    print('train',collections.Counter(C[v] for v in y[idx])); o=np.where(~tr)[0]
    m=np.where(s=='mlt')[0]; q=np.full(len(M),-1); q[te]=fit(D[m],y[m])(D[te]).argmax(1); print('BEFORE extras'); [print(' ',t,rep(q,te&(s==t))) for t in('ftest','ptest','htest','pcinv')]
    T=np.zeros((len(M),9),np.float32)
    for f in range(5): T[idx[fo==f]]=fit(D[idx[fo!=f]],y[idx[fo!=f]])(D[idx[fo==f]])
    T[o]=fit(D[idx],y[idx])(D[o]); q=T.argmax(1); print('AFTER extras\n CV',rep(q,tr)); [print(' ',t,rep(q,te&(s==t))) for t in('ftest','ptest','htest','pcinv')]
    print('CRD',collections.Counter(C[a] for a in q[s=='crd'])); np.save('teacher.npy',T); np.savez('split2.npz',idx=idx,g=g,y=y,te=te)
