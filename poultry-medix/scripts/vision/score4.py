# v2 against v3 on the same unseen photos, with the app's rules (80% / margin / entropy, 93% for healthy)
import json,sys,numpy as np,torch
import net as N0; from net import *
C10=['cocci','ncd','salmo','healthy_drop','healthy_bird','pox','bumble','coryza','invalid','other']; torch.set_num_threads(int(sys.argv[2]) if len(sys.argv)>2 else 4)
TE=json.load(open('test3.json')); n=len(json.load(open('train3.json'))); X=np.load('x3.npy',mmap_mode='r'); s=np.array([a for a,_,_ in TE]); y=np.array([b for _,b,_ in TE])
from PIL import Image
def logits(net):
    o=[]; net.eval()
    with torch.no_grad():
        for i in range(0,len(TE),32):
            a=np.stack([np.asarray(Image.fromarray(X[n+j]).resize((224,224),Image.BILINEAR)) for j in range(i,min(len(TE),i+32))]); o.append(net(torch.from_numpy(a).permute(0,3,1,2).float()/127-1))
    return torch.cat(o).numpy()
def load(p,K): m=Net(K); m.load_state_dict(torch.load(p,weights_only=True)); return m
def show(Z,t,name):
    P=np.exp(Z/t-(Z/t).max(1,keepdims=True)); P/=P.sum(1,keepdims=True); L=np.array(C10[:P.shape[1]]); top=L[P.argmax(1)]; q=np.sort(P,1); H=-(P*np.log(P+1e-12)).sum(1)/np.log(P.shape[1]); sure=(q[:,-1]>=.8)&(q[:,-1]-q[:,-2]>=.15)&(H<=.6); hl=np.char.startswith(top,'healthy'); sure&=~hl|(q[:,-1]>=.93); dis=sure&~hl&~np.isin(top,['invalid','other']); hs=sure&hl
    print(name,'t',t,'\nset class n | first right | sure+right | sure disease name but wrong | sure healthy but wrong')
    for a in dict.fromkeys(s):
        for c in sorted(set(y[s==a])):
            m=(s==a)&(y==c); g=top[m]==c; print(f'{a:10}{c:13}{m.sum():4} {g.mean():.3f} {((dis|hs)[m]&g).mean():.3f} {(dis[m]&~g).mean():.3f} {(hs[m]&(not c.startswith("healthy"))).mean():.3f}')
if __name__=='__main__':
    w=sys.argv[1]; Z=logits(load('keep/vision_v2.pt',9) if w=='v2' else load(w,10)); np.save('z_'+('v2' if w=='v2' else 'v3')+'.npy',Z)
    show(Z,float(open('keep/temp.txt').read()) if w=='v2' else float(sys.argv[3]) if len(sys.argv)>3 else .62,w)
