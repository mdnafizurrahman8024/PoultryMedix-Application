# both models exactly as shipped (v2 t .62, v3 t .74)
import numpy as np,json
from score4 import C10,s,y
def ev(f,v):
    Z=np.load(f)/v; P=np.exp(Z-Z.max(1,keepdims=True)); P/=P.sum(1,keepdims=True); L=np.array(C10[:P.shape[1]]); top=L[P.argmax(1)]; q=np.sort(P,1); H=-(P*np.log(P+1e-12)).sum(1)/np.log(P.shape[1]); hl=np.char.startswith(top,'healthy'); return top,(q[:,-1]>=.8)&(q[:,-1]-q[:,-2]>=.15)&(H<=.6)&(~hl|(q[:,-1]>=.93))&~np.isin(top,['invalid','other']),hl
D=s!='duck'; R={'v2':ev('z_v2.npy',.62),'v3':ev('z_v3.npy',.74)}; h=np.char.startswith(y,'healthy'); unk=np.char.startswith(s,'unk'); old=np.isin(s,['pcinv','ftest','ptest','htest']); sick=~h&(y!='invalid')
for n,(top,sure,hl) in R.items():
    g=(top==y)|(hl&h); cells=[(a,c) for a in dict.fromkeys(s) for c in sorted(set(y[s==a])) if not a.startswith('unk') and a not in('crd','duck')]; m=lambda k:round(100*float(np.mean([g[(s==a)&(y==c)].mean() for a,c in cells if k(a)])),1)
    print(n,'mean 12 sets',m(lambda a:True),'| old 8 sets',m(lambda a:a in('pcinv','ftest','ptest','htest')),'| wrong+sure old',round(100*(sure&~g)[old].mean(),1),'all',round(100*(sure&~g)[D].mean(),1),D.sum(),'| unknown: wrong name',(sure&~hl)[unk].sum(),'healthy',(sure&hl)[unk].sum(),'of',unk.sum(),'said other',(top=='other')[unk].sum(),'| sick called healthy',(sure&hl&sick).sum(),sick.sum(),'| sure&right known',round(100*(sure&g)[D&~unk&(s!='crd')&(y!='invalid')].mean(),1))
    for a,c in cells: k=(s==a)&(y==c); print('  ',a,c,k.sum(),round(100*g[k].mean(),1),'sure right',round(100*(sure&g)[k].mean(),1),'sure wrong',round(100*(sure&~g)[k].mean(),1))
    k=(s=='pcinv'); print('   not poultry wrong as',{t:int((top[k]==t).sum()) for t in set(top[k])}); k=(y=='ncd'); print('   ncd as',{t:int((top[k]==t).sum()) for t in set(top[k])})
