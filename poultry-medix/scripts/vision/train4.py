# v3: starts from v2, 10 classes; everything else as in train3.py
import json,numpy as np,torch,torch.nn as nn,torch.nn.functional as F,time,sys,math,os
import net as N0
N0.C=['cocci','ncd','salmo','healthy_drop','healthy_bird','pox','bumble','coryza','invalid','other']
from net import *
C=N0.C; K=10; EP=int(sys.argv[1]); START=int(sys.argv[2])
torch.set_num_threads(6); torch.manual_seed(START); rng=np.random.default_rng(START); np.random.seed(START)
J=json.load(open('train3.json')); y=np.array([C.index(c) for _,c,_ in J]); fold=[d for d,_,_ in J]; X=np.load('x3.npy',mmap_mode='r'); T=np.load('teacher3.npy'); keep=np.load('keep3.npy')
pools=[np.where((y==k)&keep)[0] for k in range(K)]; D=[0,1,2,3]
# healthy_bird: a third of the draws are feet, a third the new healthy birds, a third the old folders
hb=[np.array([i for i in pools[4] if f(fold[i])]) for f in(lambda d:d=='extra healthy feet',lambda d:d in('extra healthy birds','Duck'),lambda d:d not in('extra healthy feet','extra healthy birds','Duck'))]
net=Net(K).to(memory_format=torch.channels_last)
if START: net.load_state_dict(torch.load('models/v3.pt',weights_only=True))
else:
    w=torch.load('keep/vision_v2.pt',weights_only=True); t=float(open('keep/temp.txt').read()); s=net.state_dict(); fw,fb=w.pop('fc.weight'),w.pop('fc.bias'); s.update(w); s['fc.weight'][:9]=fw; s['fc.bias'][:9]=fb; s['fc.weight'][9]=fw[[4,7,5]].mean(0); s['fc.bias'][9]=fb.mean()-.5; net.load_state_dict(s)
fc=list(net.fc.parameters()); bb=[p for n,p in net.named_parameters() if not n.startswith('fc')]; base=[2.5e-4,1.5e-3]
opt=torch.optim.AdamW([{'params':bb,'lr':base[0]},{'params':fc,'lr':base[1]}],weight_decay=.02)
if START: opt.load_state_dict(torch.load('models/opt3.pt',weights_only=True))
BS=32; per=400; steps=per*K//BS
yy,xx=torch.meshgrid(torch.linspace(-1,1,224),torch.linspace(-1,1,224),indexing='ij')
src=open('train3.py').read(); exec(src[src.index('def aug(b)'):src.index('def predict')])
t0=time.time(); it=START*steps; tot=EP*steps
draw=lambda p,n:rng.permutation(np.resize(rng.permutation(p),n))
for e in range(START,EP):
    net.train(); freeze_bn(net); L=0
    S=[draw(p,per) for k,p in enumerate(pools) if k!=4]+[draw(hb[0],140),draw(hb[1],150),draw(hb[2],210)]; S=rng.permutation(np.concatenate(S))[:steps*BS]
    for b in range(steps):
        j=S[b*BS:(b+1)*BS]; lab=torch.from_numpy(y[j]); x=aug(get(j)); soft=torch.from_numpy(T[j]).clone()
        d=[k for k in range(len(j)) if y[j[k]] in D and rng.random()<.35]
        if len(d)>1:
            o=np.roll(d,1); R=torch.empty(len(d),1,1).uniform_(.45,.7); a=torch.sigmoid((R-torch.sqrt(xx**2+yy**2)[None])*14)[:,None]; x[d]=x[d]*a+x[o].clone()*(1-a); soft[d]=F.one_hot(lab[d],K).float()
        lr=.5*(1+math.cos(math.pi*it/tot))*min(1,(it+1)/60)
        for q,h in zip(opt.param_groups,base): q['lr']=h*lr
        opt.zero_grad(); tl=0
        for q in range(0,len(j),16):
            out=net(x[q:q+16]/127-1); k=len(out)/len(j); loss=k*(.6*F.cross_entropy(out,lab[q:q+16],label_smoothing=.05)+.4*F.kl_div(out.log_softmax(1),soft[q:q+16].clamp(1e-6,1),reduction='batchmean')); loss.backward(); tl+=loss.item()
        nn.utils.clip_grad_norm_(net.parameters(),2.); opt.step(); it+=1; L+=tl
    print(e+1,f'{L/steps:.3f}',round(time.time()-t0),'s',flush=True); torch.save(net.state_dict(),'models/v3.pt'); torch.save(opt.state_dict(),'models/opt3.pt')
print('done')
