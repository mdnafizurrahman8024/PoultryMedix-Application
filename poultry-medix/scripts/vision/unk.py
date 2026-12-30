# v2 model on photos of diseases it was never taught
import os,json,re,collections,sys,numpy as np,torch
from PIL import Image,ImageOps
from net import *
torch.set_num_threads(4); I='../MLT Images/'; A=I+'Avian Disease ok/'
org=lambda p:re.sub(r'(-_)?_?(jpg|png|jpeg|webp)\.rf\..*','',os.path.basename(p))
ls=lambda d:sorted(d+'/'+x for x in os.listdir(d) if x.lower().endswith(('.jpg','.jpeg','.png','.webp','.jfif')))
def uniq(L): o={}; [o.setdefault(org(p),p) for p in L]; return list(o.values())
S={'avian influenza':uniq(ls(I+'AI')+ls(I+'Avian Influenza.v1i.coco/train')),'"Avian" folder':uniq(sum([ls(I+f'Avian/{a}/document') for a in('train','valid','test')],[])),'CRD':uniq(ls(I+'Poultry Disease Detection.v1i.folder/Chronic Respiratory Disease (CRD)')),
'opened birds / organs':sum([ls(A+x) for x in('Colibacilosis','Fowl typhoid','Myoplasmosis','Pullorum Disease','Salmonellosis','helminth')]+[ls(I+x) for x in('AI-NEW','Fowl Cholera-NEW','Gumboro-NEW','Infectious Bronchitis NEW','Newcastle Diseases -NEW','COCCI-NEW','gumboro disease Infectious Bursal Disease image - Google Search','infectious bronchitis in poultry - Google Search','duck viral hepatitis symptoms - Google Search')],[])}
E=collections.defaultdict(set)
for f in os.listdir('evet/lab'): E[f[:-4]]={int(l.split()[0]) for l in open('evet/lab/'+f) if l.strip()}
im={os.path.splitext(x)[0]:'evet/img/'+x for x in os.listdir('evet/img')}
S['Evet fowlpox (other source)']=[im[k] for k,v in E.items() if v&{16,18,21} and k in im]; S['Evet other lesions']=[im[k] for k,v in E.items() if v and not v&{16,18,21} and k in im]; S['Bumblefoot (Avian ok)']=ls(A+'Bumble foot')
def rd(p): return np.asarray(ImageOps.fit(ImageOps.exif_transpose(Image.open(p)).convert('RGB'),(224,224),Image.BICUBIC))
if __name__=='__main__':
    n=Net(); n.load_state_dict(torch.load('keep/vision_v2.pt',weights_only=True)); n.eval(); t=float(open('keep/temp.txt').read())
    json.dump(S,open('unk.json','w'))
    for k,L in S.items():
        P=[]
        with torch.no_grad():
            for i in range(0,len(L),16): P.append((n(torch.from_numpy(np.stack([rd(p) for p in L[i:i+16]]).copy()).permute(0,3,1,2).float()/127-1)/t).softmax(1).numpy())
        P=np.concatenate(P); s=np.sort(P,1); H=-(P*np.log(P+1e-12)).sum(1)/np.log(9); top=P.argmax(1); sure=(s[:,-1]>=.8)&(s[:,-1]-s[:,-2]>=.15)&(H<=.6)
        h=np.isin(top,[3,4]); d=~h&(top!=8); print(k,len(L),'| confident disease name',round((sure&d).mean(),3),'| confident healthy',round((h&sure&(s[:,-1]>=.93)).mean(),3),'| top',collections.Counter(C[i] for i in top).most_common(5),'| sure',collections.Counter(C[i] for i in top[sure]).most_common(4),flush=True)
