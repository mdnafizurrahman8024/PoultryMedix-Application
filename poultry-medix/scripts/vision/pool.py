import json,os,sys,numpy as np,onnxruntime as ort
from PIL import Image,ImageOps
from unk import S,ls,I
mu=np.array([.485,.456,.406],np.float32)[:,None,None]; sd=np.array([.229,.224,.225],np.float32)[:,None,None]
o=ort.SessionOptions(); o.intra_op_num_threads=4; o.enable_cpu_mem_arena=False; s=ort.InferenceSession('models/dinov2s.onnx',o)
def im256(p): 
    im=Image.open(p); im.draft('RGB',(512,512)); im=ImageOps.exif_transpose(im)
    if im.mode in('RGBA','P','LA'): im=im.convert('RGBA'); im=Image.alpha_composite(Image.new('RGBA',im.size,(0,0,0,255)),im)
    return ImageOps.fit(im.convert('RGB'),(256,256),Image.BILINEAR)
def feat(L):
    R=[]
    for i in range(0,len(L),16):
        a=np.stack([np.asarray((im256(p) if isinstance(p,str) else Image.fromarray(p)).resize((224,224),Image.BILINEAR),np.float32) for p in L[i:i+16]]).transpose(0,3,1,2)/255; h=s.run(None,{'pixel_values':(a-mu)/sd})[0]; R.append(np.c_[h[:,0],h[:,1:].mean(1)])
    return np.concatenate(R).astype(np.float32)
if __name__=='__main__':
    P=[p for L in S.values() for p in L]; F=feat(P); np.save('pool.npy',F); json.dump(P,open('pool.json','w')); print(F.shape)
