# temperature chosen on half of the unseen photos of the ten classes, then the other half is reported too
import json,numpy as np
from score4 import C10,TE,s,y,show
Z=np.load('z_v3.npy'); t=np.array([C10.index(c) if c in C10 else -1 for c in y]); k=np.where(t>=0)[0]; a,b=k[::2],k[1::2]
def nll(v,j): q=Z[j]/v; q=q-q.max(1,keepdims=True); return -(q[np.arange(len(j)),t[j]]-np.log(np.exp(q).sum(1))).mean()
ts=np.arange(.3,2,.02); v=round(float(ts[np.argmin([nll(x,a) for x in ts])]),2); print('temperature',v,'nll half A',nll(v,a),'half B',nll(v,b)); open('temp3.txt','w').write(str(v)); show(Z,v,'v3')
