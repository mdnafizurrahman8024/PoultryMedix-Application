import json,numpy as np,torch,torch.nn as nn,torch.nn.functional as F,time,sys,math
from net import *
mode,EP=sys.argv[1],int(sys.argv[2]); limit=10**9; START=int(sys.argv[3])
torch.set_num_threads(6); torch.manual_seed(0); rng=np.random.default_rng(0)
X=np.load('x2.npy',mmap_mode='r'); z=np.load('split2.npz'); idx,g,y=z['idx'],z['g'],z['y']; T=np.load('teacher.npy')
u=np.random.default_rng(0).permutation(g.max()+1); fo=np.zeros(g.max()+1,int); fo[u]=np.arange(len(u))%5; fo=fo[g]
val=idx[fo==0]; tr=idx[fo!=0] if mode=='val' else idx
pools=[tr[y[tr]==k] for k in range(9)]; D=[0,1,2,3]
net=Net().pre('models/mnv2_050.safetensors').to(memory_format=torch.channels_last)
fc=list(net.fc.parameters()); bb=[p for n,p in net.named_parameters() if not n.startswith('fc')]
opt=torch.optim.AdamW([{'params':bb,'lr':4e-4},{'params':fc,'lr':3e-3}],weight_decay=.02); base=[4e-4,3e-3]
BS=32; per=400; steps=min(limit,per*9//BS)
yy,xx=torch.meshgrid(torch.linspace(-1,1,224),torch.linspace(-1,1,224),indexing='ij')
def aug(b):
    n=len(b); s=torch.empty(n).uniform_(.55,1.05); t=torch.empty(n).uniform_(-math.pi,math.pi)*(torch.rand(n)<.6)
    fl=torch.where(torch.rand(n)<.5,-1.,1.); c,q=torch.cos(t)*s,torch.sin(t)*s
    m=(1-s).clamp(min=0)*.7; th=torch.stack([torch.stack([c*fl,-q,torch.empty(n).uniform_(-1,1)*m],1),torch.stack([q*fl,c,torch.empty(n).uniform_(-1,1)*m],1)],1)
    x=F.grid_sample(b,F.affine_grid(th,(n,3,224,224),align_corners=False),padding_mode='reflection',align_corners=False)
    r=torch.rand(n)<.35
    if r.any():
        d=int(np.random.choice([72,96,128,160])); x[r]=F.interpolate(F.interpolate(x[r],(d,d),mode='area'),(224,224),mode='bilinear',align_corners=False)
    x=x*torch.empty(n,1,1,1).uniform_(.65,1.35)*torch.empty(n,3,1,1).uniform_(.88,1.12); mm=x.mean((1,2,3),keepdim=True); x=(x-mm)*torch.empty(n,1,1,1).uniform_(.7,1.3)+mm
    return x.clamp(0,255)
def get(j): return torch.from_numpy(np.stack([X[k] for k in j])).permute(0,3,1,2).float()
def predict(j):
    net.eval(); o=[]
    with torch.no_grad():
        for i in range(0,len(j),32): o.append(net(F.interpolate(get(j[i:i+32]),(224,224),mode='bilinear',align_corners=False,antialias=True)/127-1).softmax(1))
    return torch.cat(o).numpy()
if __name__=='__main__':
    t0=time.time(); it=START*steps; tot=EP*steps
    if START:
        net.load_state_dict(torch.load(f'models/{mode}.pt',weights_only=True)); rng=np.random.default_rng(START); torch.manual_seed(START); np.random.seed(START)
        import os
        if os.path.exists('models/opt.pt'): opt.load_state_dict(torch.load('models/opt.pt',weights_only=True))
    for e in range(START,EP):
        net.train(); freeze_bn(net); S=np.concatenate([rng.permutation(np.resize(rng.permutation(p),per)) for p in pools]); S=rng.permutation(S); L=0
        for b in range(steps):
            j=S[b*BS:(b+1)*BS]; lab=torch.from_numpy(y[j]); x=aug(get(j)); soft=torch.from_numpy(T[j]).clone()
            # background swap: another droppings photo's floor around this photo's middle
            d=[k for k in range(len(j)) if y[j[k]] in D and rng.random()<.35]
            if len(d)>1:
                o=np.roll(d,1); R=torch.empty(len(d),1,1).uniform_(.45,.7); a=torch.sigmoid((R-torch.sqrt(xx**2+yy**2)[None])*14)[:,None]; x[d]=x[d]*a+x[o].clone()*(1-a); soft[d]=F.one_hot(lab[d],9).float()
            lr=.5*(1+math.cos(math.pi*it/tot))*min(1,(it+1)/60)
            for q,h in zip(opt.param_groups,base): q['lr']=h*lr
            opt.zero_grad(); tl=0
            for q in range(0,len(j),16):   # half batches: the PC has little free memory
                out=net(x[q:q+16]/127-1); k=len(out)/len(j); loss=k*(.6*F.cross_entropy(out,lab[q:q+16],label_smoothing=.05)+.4*F.kl_div(out.log_softmax(1),soft[q:q+16].clamp(1e-6,1),reduction='batchmean')); loss.backward(); tl+=loss.item()
            nn.utils.clip_grad_norm_(net.parameters(),2.); opt.step(); it+=1; L+=tl
        m=''
        if mode=='val' and (e%3==2 or e==EP-1): q=predict(val).argmax(1); r=[(q[y[val]==k]==k).mean() for k in range(9)]; m=f'val balanced {np.mean(r):.3f} '+' '.join(f'{c}:{v:.2f}' for c,v in zip(C,r))
        print(e+1,f'{L/steps:.3f}',m,round(time.time()-t0),'s',flush=True)
        torch.save(net.state_dict(),f'models/{mode}.pt'); torch.save(opt.state_dict(),'models/opt.pt')
    print('done')
