import os,json,random,sys,hashlib,pickle
from multiprocessing import Pool
import numpy as np
from PIL import Image,ImageOps
Image.MAX_IMAGE_PIXELS=None
R="D:/A.Technical Skill/AI Navigator/"; M=R+"MLT/"; I=R+"MLT Images/"
ext=('.jpg','.jpeg','.png','.webp')
def files(d): return sorted(os.path.join(a,x) for a,_,f in os.walk(d) for x in f if x.lower().endswith(ext))
def f(a):
    s,c,p=a
    try:
        b=open(p,'rb').read(); im=Image.open(p); im.draft('RGB',(512,512)); im=ImageOps.exif_transpose(im)
        if im.mode in('RGBA','P','LA'): im=im.convert('RGBA'); bg=Image.new('RGBA',im.size,(0,0,0,255)); im=Image.alpha_composite(bg,im)
        return (s,c,p,hashlib.md5(b).hexdigest()),np.asarray(ImageOps.fit(im.convert('RGB'),(256,256),Image.BILINEAR))
    except Exception as e: return (s,c,p,repr(e)),None
if __name__=='__main__':
    random.seed(11)
    K={'coccidiosis final':'cocci','PCRNCD - final':'ncd','salmonelosiss final':'salmo','pcrhealthy feces':'healthy_drop','HEALTHY CHICKEN ok':'healthy_bird','Fowl pox final':'pox','bumble foot final':'bumble','coryza final':'coryza','invalid final':'invalid'}
    J=[('mlt',c,p) for d,c in K.items() for p in files(M+d)]
    md={hashlib.md5(open(p,'rb').read()).hexdigest() for _,_,p in J}
    T=files(I+'archive/Train'); pre={'cocci':'cocci','salmo':'salmo','healthy':'healthy_drop','ncd':'ncd'}
    for k,c in pre.items():
        L=[p for p in T if os.path.basename(p).split('.')[0]==k and hashlib.md5(open(p,'rb').read()).hexdigest() not in md]; print(k,'farm unseen',len(L)); J+=[('farm',c,p) for p in random.sample(L,min(300,len(L)))]
    P=I+'Poultry Disease Detection.v1i.folder/'
    B=[('healthy_bird',p) for p in files(P+'train/Healthy')+files(P+'valid/Healthy')+files(P+'test/Healthy')]+[('pox',p) for d in('Fowlpox','test/Fowlpox') for p in files(P+d)]+[('pox',p) for p in files(I+'TA 1. FowlPox.v1i.coco')]+[('bumble',p) for d in('Bumblefoot','test/Bumblefoot') for p in files(P+d)]+[('coryza',p) for d in('Infectious coryza','test/coryza') for p in files(P+d)]
    J+=[('bird',c,p) for c,p in B]
    J+=[('pcinv','invalid',r[0]) for r in pickle.load(open(sys.argv[1]+'/feat.pkl','rb'))['inv']]
    J+=[('crd','crd',p) for p in random.sample(files(P+'Chronic Respiratory Disease (CRD)'),100)]
    X=np.lib.format.open_memmap('x.npy','w+',np.uint8,(len(J),256,256,3)); meta=[]
    with Pool(4) as Q:
        for m,a in Q.imap(f,J,chunksize=16):
            if a is None: print('skip',m); continue
            X[len(meta)]=a; meta.append(m)
    X.flush(); json.dump(meta,open('meta.json','w'))
    import collections; print(len(J),len(meta),collections.Counter((m[0],m[1]) for m in meta))
