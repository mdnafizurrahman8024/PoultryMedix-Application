import onnxruntime as ort,numpy as np,json,time
from PIL import Image
X=np.load('x2.npy',mmap_mode='r'); n=len(json.load(open('meta2.json'))); F=np.load('f_dino.npy'); o=ort.SessionOptions(); o.intra_op_num_threads=6; o.enable_cpu_mem_arena=False
s=ort.InferenceSession('models/dinov2s.onnx',o); mu=np.array([.485,.456,.406],np.float32)[:,None,None]*255; sd=np.array([.229,.224,.225],np.float32)[:,None,None]*255; R=[F]
for i in range(len(F),n,16):
    a=np.stack([np.asarray(Image.fromarray(X[j]).resize((224,224),Image.BILINEAR),np.float32) for j in range(i,min(n,i+16))]).transpose(0,3,1,2); h=s.run(None,{'pixel_values':(a-mu)/sd})[0]; R.append(np.c_[h[:,0],h[:,1:].mean(1)])
np.save('f2.npy',np.concatenate(R).astype(np.float32)); print('ok',n)
