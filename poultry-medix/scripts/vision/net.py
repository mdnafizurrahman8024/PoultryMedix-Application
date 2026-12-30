import json,struct,numpy as np,torch,torch.nn as nn,torch.nn.functional as F
C=['cocci','ncd','salmo','healthy_drop','healthy_bird','pox','bumble','coryza','invalid']
def load_st(p):
    b=open(p,'rb'); n=struct.unpack('<Q',b.read(8))[0]; h=json.loads(b.read(n)); d=b.read(); o={}
    for k,v in h.items():
        if k!='__metadata__' and v['dtype']=='F32': a,e=v['data_offsets']; o[k]=torch.from_numpy(np.frombuffer(d[a:e],np.float32).reshape(v['shape']).copy())
    return o
class CB(nn.Module):
    def __init__(s,i,o,k=1,st=1,g=1,act=True):
        super().__init__(); s.conv=nn.Conv2d(i,o,k,st,k//2,groups=g,bias=False); s.bn=nn.BatchNorm2d(o); s.act=act
    def forward(s,x): x=s.bn(s.conv(x)); return F.relu6(x) if s.act else x
class IR(nn.Module):
    def __init__(s,i,o,st,t):
        super().__init__(); L=[]
        if t>1: L.append(CB(i,i*t))
        L+=[CB(i*t,i*t,3,st,i*t),CB(i*t,o,act=False)]; s.l=nn.Sequential(*L); s.res=st==1 and i==o
    def forward(s,x): y=s.l(x); return x+y if s.res else y
CFG=[(1,8,1,1),(6,16,2,2),(6,16,3,2),(6,32,4,2),(6,48,3,1),(6,80,3,2),(6,160,1,1)]
class Net(nn.Module):
    def __init__(s,K=9):
        super().__init__(); s.stem=CB(3,16,3,2); B=[];i=16;s.names=[]
        for a,(t,o,n,st) in enumerate(CFG):
            for j in range(n): B.append(IR(i,o,st if j==0 else 1,t)); s.names.append(f'blocks.{a}.{j}'); i=o
        s.blocks=nn.Sequential(*B); s.head=CB(160,1280); s.drop=nn.Dropout(.3); s.fc=nn.Linear(1280,K)
    def forward(s,x): return s.fc(s.drop(s.head(s.blocks(s.stem(x))).mean((2,3))))
    def pre(s,p):
        w=load_st(p)
        def put(m,c,b):
            m.conv.weight.data=w[c+'.weight'].clone()
            for q in('weight','bias','running_mean','running_var'): getattr(m.bn,q).data=w[f'{b}.{q}'].clone()
        put(s.stem,'conv_stem','bn1'); put(s.head,'conv_head','bn2')
        # our input is p/127-1, timm's is (p/255-mean)/std: fold the scale into the first kernel and its mean into BN
        mean=torch.tensor([.485,.456,.406]); sd=torch.tensor([.229,.224,.225]); a=127/255/sd; b=(127/255-mean)/sd
        k=s.stem.conv.weight.data; s.stem.bn.running_mean.data-= (k*b[None,:,None,None]).sum((1,2,3)); s.stem.conv.weight.data=k*a[None,:,None,None]
        for n,bk in zip(s.names,s.blocks):
            nm=['conv_pw','conv_dw','conv_pwl'] if len(bk.l)==3 else ['conv_dw','conv_pw']
            for z,m in enumerate(bk.l): put(m,f'{n}.{nm[z]}',f'{n}.bn{z+1}')
        return s
def freeze_bn(n):
    for m in n.modules():
        if isinstance(m,nn.BatchNorm2d): m.eval()
