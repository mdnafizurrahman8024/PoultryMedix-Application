# independent soles from openly licensed papers (scores by the authors): healthy = score 0, ulcer = severe, mild = score 1
import numpy as np,torch,json,sys,onnxruntime as ort
from PIL import Image
from score4 import load,C10
from pool import mu,sd
L=open('soles.txt').read().split('\n'); T=[]
def sq(im):
    im=im.convert('RGB'); w,h=im.size; s=max(w,h); bg=Image.new('RGB',(s,s),im.getpixel((2,2))); bg.paste(im,((s-w)//2,(s-h)//2)); return bg
def trim(im):
    a=np.asarray(im.convert('RGB')).astype(int); k=(a.max(2)>25)&(a.min(2)<245); r=np.where(k.mean(1)>.02)[0]; c=np.where(k.mean(0)>.02)[0]; return im.crop((c[0],r[0],c[-1]+1,r[-1]+1))
for k,ids in dict(healthy=[74,77,85,86],ulcer=[75,81,82,84,59,46,50],mild=[76,78,79,80,83]).items():
    for i in ids: T.append((k,str(i),Image.open(L[i]).convert('RGB')))
for i,top,bot in((17,.02,.41),(51,.13,.72)):
    im=Image.open(L[i]).convert('RGB'); w,h=im.size
    for c in range(5):
        x=im.crop((int(w*c/5)+4,int(h*top),int(w*(c+1)/5)-4,int(h*bot)))
        if c!=1: T.append(('healthy' if c==0 else 'ulcer',f'{i}s{c}',sq(trim(x))))
M=open('soles_more.txt').read().split('\n')
for i,n,parts,bot in((21,3,{0:'healthy',2:'ulcer'},1),(22,5,{0:'healthy',3:'ulcer',4:'ulcer'},1),(24,5,{0:'healthy',1:'mild',2:'mild',3:'ulcer',4:'ulcer'},.88),(25,2,{0:'healthy',1:'ulcer'},1)):
    im=Image.open(M[i]).convert('RGB'); w,h=im.size
    for c,k in parts.items(): x=im.crop((int(w*c/n)+8,8,int(w*(c+1)/n)-8,int(h*bot)-4)); T.append((k,f'm{i}{"abcde"[c]}',sq(x) if i==24 else x))
def cc(im): w,h=im.size; s=min(w,h); return im.crop(((w-s)//2,(h-s)//2,(w+s)//2,(h+s)//2)).resize((224,224),Image.BILINEAR)
W=Image.new('RGB',(12*130,3*130)); X=np.stack([np.asarray(cc(im)) for _,_,im in T])
for n,a in enumerate(X): W.paste(Image.fromarray(a).resize((128,128)),(n%12*130,n//12*130))
W.save(sys.argv[1]); 
def rep(name,P,k):
    top=np.array(C10[:k])[P.argmax(1)]; q=np.sort(P,1); H=-(P*np.log(P+1e-12)).sum(1)/np.log(k); hl=np.char.startswith(top,'healthy'); sure=(q[:,-1]>=.8)&(q[:,-1]-q[:,-2]>=.15)&(H<=.6)&(~hl|(q[:,-1]>=.93)); K=np.array([t[0] for t in T])
    for g in('healthy','ulcer','mild'): m=K==g; print(name,g,m.sum(),'says bumblefoot',(top=='bumble')[m].sum(),'(sure',str((sure&(top=='bumble'))[m].sum())+')','healthy bird',(top=='healthy_bird')[m].sum(),'(sure',str((sure&(top=='healthy_bird'))[m].sum())+')','other disease sure',(sure&~hl&~np.isin(top,['bumble','invalid','other']))[m].sum(),[f'{t}{v:.2f}' for t,v in zip(top[m],q[m,-1])])
x=torch.from_numpy(X).permute(0,3,1,2).float()/127-1
for n,f,k,t in [('v2','keep/vision_v2.pt',9,.62),('v3','keep/vision_v3.pt',10,.74)]+[tuple(json.loads(a)) for a in sys.argv[2:]]:
    m=load(f,k); m.eval()
    with torch.no_grad(): rep(n,torch.softmax(m(x)/t,1).numpy(),k)
import os; os.makedirs('comb/soles',exist_ok=True); LB=json.load(open('new3/ops.json'))['labels']; O=[]
for (g,n,im),v in zip(T,torch.softmax(m(x)/t,1).detach().numpy()):
    if g=='mild': continue
    p=os.path.abspath(f'comb/soles/{g}_{n}.jpg'); im=im.copy(); im.thumbnail((900,900)); im.save(p,quality=92); O.append(dict(cls=g,path=p,ok=['bumblefoot'] if g=='ulcer' else [],predictions=[dict(disease=l,confidence=float(q)) for l,q in zip(LB,v)]))
json.dump(O,open('comb/soles.json','w'))
s=ort.InferenceSession('models/dinov2s.onnx'); h=s.run(None,{'pixel_values':((X.transpose(0,3,1,2).astype(np.float32)/255-mu)/sd).astype(np.float32)})[0]; f=np.c_[h[:,0],h[:,1:].mean(1)]; G=np.load('f3_s_0.npy').copy(); n=len(json.load(open('train3.json'))); d=G.shape[1]//2
for a in(f,G): a[:,:d]/=np.linalg.norm(a[:,:d],axis=1,keepdims=True); a[:,d:]/=np.linalg.norm(a[:,d:],axis=1,keepdims=True)
print('closest training photo',[(t[0][0]+t[1],round(float(v),2)) for t,v in zip(T,(f@G[:n].T/2).max(1))])
