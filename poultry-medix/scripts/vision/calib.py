import json,numpy as np,torch
from net import *
torch.set_num_threads(6); n=Net(); n.load_state_dict(torch.load('models/full.pt',weights_only=True)); n.eval(); T=json.load(open('test.json')); X=np.memmap('test.rgb',np.uint8,'r',shape=(len(T),224,224,3)); o=[]
with torch.no_grad():
    for i in range(0,len(T),32): o.append(n(torch.from_numpy(X[i:i+32].copy()).permute(0,3,1,2).float()/127-1))
Z=torch.cat(o).numpy(); np.save('test_logits.npy',Z)
y=np.array([C.index(t[1]) if t[1] in C else -1 for t in T]); k=np.where(y>=0)[0]; a=k[::2]
def nll(t,j): q=Z[j]/t; q=q-q.max(1,keepdims=True); return -(q[np.arange(len(j)),y[j]]-np.log(np.exp(q).sum(1))).mean()
ts=np.arange(.2,2,.02); t=ts[np.argmin([nll(v,a) for v in ts])]; print('temperature',round(float(t),2)); open('temp.txt','w').write(str(round(float(t),2)))
