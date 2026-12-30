import json,sys,os,numpy as np,onnxruntime as ort
from pool import im256,mu,sd
which,part,parts=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); J=json.load(open('train3.json')); n=len(J)
if which=='pix':
    from multiprocessing import Pool
    T=json.load(open('test3.json')); L=[p for _,_,p in J]+[p for _,_,p in T]
    def g(p):
        try: return np.asarray(im256(p))
        except Exception as e: return None
    if __name__=='__main__':
        X=np.lib.format.open_memmap('x3.npy','w+',np.uint8,(len(L),256,256,3)); bad=[]
        with Pool(4) as Q:
            for i,a in enumerate(Q.imap(g,L,chunksize=32)):
                if a is None: bad.append(L[i])
                else: X[i]=a
        X.flush(); print(X.shape,'bad',bad[:5])
elif __name__=='__main__':
    from PIL import Image
    X=np.load('x3.npy',mmap_mode='r'); N=len(X); a0,b0=N*part//parts,N*(part+1)//parts; f=f'f3_{which}_{part}.npy'; b0=min(b0,a0+int(sys.argv[4])) if len(sys.argv)>4 else b0
    o=ort.SessionOptions(); o.intra_op_num_threads=6//parts; o.enable_cpu_mem_arena=False; s=ort.InferenceSession('models/dinov2'+which+'.onnx',o); R=[]
    for i in range(a0,b0,8):
        a=np.stack([np.asarray(Image.fromarray(X[j]).resize((224,224),Image.BILINEAR),np.float32) for j in range(i,min(b0,i+8))]).transpose(0,3,1,2)/255; h=s.run(None,{'pixel_values':(a-mu)/sd})[0]; R.append(np.c_[h[:,0],h[:,1:].mean(1)].astype(np.float32))
    np.save(f,np.concatenate(R)); print(which,part,b0-a0)
