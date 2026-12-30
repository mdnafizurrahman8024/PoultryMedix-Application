import sys,json,os,numpy as np,torch
from net import *
pt,out,temp=sys.argv[1],sys.argv[2],float(sys.argv[3]); os.makedirs(out,exist_ok=True)
L=['Poultry coccidiosis','Newcastle Disease or Ranikhet disease','Salmonellosis','Healthy droppings','Healthy bird','Fowlpox','Bumblefoot','Infectious coryza','Not poultry','Other or unclear problem']
n=Net(10); n.load_state_dict(torch.load(pt,weights_only=True)); n.eval(); ops=[];W=[];pos=0
def push(a):
    global pos; a=np.ascontiguousarray(a,np.float32).ravel(); W.append(a); p=pos; pos+=a.size; return p,a.size
def add(m,src,hw):
    c,b=m.conv,m.bn; s=(b.weight/torch.sqrt(b.running_var+b.eps)).detach(); k=(c.weight*s[:,None,None,None]).detach().numpy(); bias=(b.bias-b.running_mean*s).detach().numpy(); dw=c.groups>1; st=c.stride[0]; q=c.kernel_size[0]; hw=(hw+st-1)//st
    ko,kl=push(k[:,0].transpose(1,2,0) if dw else k.transpose(2,3,1,0)); bo,_=push(bias); p=q//2
    ops.append(dict(op='dw' if dw else 'conv',src=src,k=q,s=st,pad=[p]*4,cin=c.in_channels,cout=c.out_channels,h=hw,w=hw,relu6=m.act,kernelOff=ko,kernelLen=kl,biasOff=bo)); return len(ops),hw
t,hw=add(n.stem,0,224)
for b in n.blocks:
    i=t
    for m in b.l: t,hw=add(m,t,hw)
    if b.res: ops.append(dict(op='add',a=i,b=t,h=hw,w=hw,cout=b.l[-1].conv.out_channels)); t=len(ops)
t,hw=add(n.head,t,hw); ops.append(dict(op='gap',src=t,cout=1280)); t=len(ops)
ko,kl=push(n.fc.weight.detach().numpy().T/temp); bo,_=push(n.fc.bias.detach().numpy()/temp); ops.append(dict(op='dense',src=t,cin=1280,cout=10,act='softmax',kernelOff=ko,kernelLen=kl,biasOff=bo))
json.dump(dict(source='PoultryMedix vision v3 (2026-12-30): MobileNetV2 0.5 (timm, Apache-2.0) fine-tuned with a DINOv2 small + base teacher (Apache-2.0), BatchNorm folded',imageSize=224,normalize=dict(divisor=127,offset=-1),labels=L,ops=ops),open(out+'/ops.json','w'),separators=(',',':'))
np.concatenate(W).astype('<f4').tofile(out+'/ops-weights.bin'); print(len(ops),pos*4)
