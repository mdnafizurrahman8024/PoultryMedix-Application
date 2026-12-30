import numpy as np,torch
from PIL import Image
from score4 import load,C10
from pool import im256
L=open('ducks.txt').read().split('\n'); bad={3,5,6,11,20,25,32,33,35,36,37,40,44,47,51,57,59,65,78,85,86,88,98,100,101,104,107,111,112,113,114,116,117,119,121,122,123}; L=[p for i,p in enumerate(L) if i not in bad]
X=torch.from_numpy(np.stack([np.asarray(Image.fromarray(np.asarray(im256(p))).resize((224,224),Image.BILINEAR)) for p in L])).permute(0,3,1,2).float()/127-1
import collections
for n,f,k,t in(('v2','keep/vision_v2.pt',9,.62),('v3','models/v3.pt',10,.74)):
    m=load(f,k); m.eval()
    with torch.no_grad(): P=torch.softmax(torch.cat([m(X[i:i+32]) for i in range(0,len(X),32)])/t,1).numpy()
    top=np.array(C10[:k])[P.argmax(1)]; q=np.sort(P,1); h=-(P*np.log(P+1e-12)).sum(1)/np.log(k); hl=np.char.startswith(top,'healthy'); sure=(q[:,-1]>=.8)&(q[:,-1]-q[:,-2]>=.15)&(h<=.6)&(~hl|(q[:,-1]>=.93)); dis=~np.isin(top,['healthy_bird','healthy_drop','invalid','other'])
    print(n,len(L),'healthy bird first',(top=='healthy_bird').sum(),'sure healthy',(sure&(top=='healthy_bird')).sum(),'sure disease (wrong)',(sure&dis).sum(),{str(a):b for a,b in collections.Counter(top).items()})
    if n=='v3': print('muscovy (red face) as disease',[(L[i],str(top[i]),round(float(q[i,-1]),2)) for i in np.where(sure&dis)[0]])
