# photos for the combined test: drawn at random from the unseen test photos (seed fixed before any result was seen)
import json,sys,random,numpy as np,os
from PIL import Image
TE=json.load(open('test3.json')); Z=np.load(sys.argv[1])/float(sys.argv[2]); P=np.exp(Z-Z.max(1,keepdims=True)); P/=P.sum(1,keepdims=True); LB=['Poultry coccidiosis','Newcastle Disease or Ranikhet disease','Salmonellosis','Healthy droppings','Healthy bird','Fowlpox','Bumblefoot','Infectious coryza','Not poultry','Other or unclear problem'][:P.shape[1]]
g=np.load('poolg.npz')['m']; pool=json.load(open('pool.json')); need={'ncd':('ftest','ncd',10),'cocci':('ftest','cocci',6),'salmo':('ftest','salmo',7),'coryza':('ptest','coryza',6),'pox':('evpox','pox',5),'ai':('unk_ai','other',5),'crd':('unk_crd','other',4)}
random.seed(2027); os.makedirs('comb',exist_ok=True); O=[]
for c,(s,k,n) in need.items():
    for i in random.sample([i for i,t in enumerate(TE) if t[0]==s and t[1]==k],n):
        im=Image.open(TE[i][2]).convert('RGB'); im.thumbnail((900,900)); f=os.path.abspath(f'comb/{c}_{i}.jpg'); im.save(f,quality=90); O.append(dict(cls=c,path=f,predictions=[dict(disease=l,confidence=float(p)) for l,p in zip(LB,P[i])]))
json.dump(O,open('comb/photos.json','w')); print(len(O))
