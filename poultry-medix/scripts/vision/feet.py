# OWL-ViT (Apache-2.0) finds the feet in healthy chicken photos; the crops are looked at by eye before training
import onnxruntime as ort,numpy as np,json,os,sys,time
from PIL import Image,ImageOps
from tokenizers import Tokenizer
Q=["a photo of chicken feet","a photo of a bird foot","a photo of a chicken leg","a photo of a chicken head","a photo of a chicken","a photo of grass"]
tk=Tokenizer.from_file('owl/tokenizer.json'); E=[tk.encode(q).ids[:16] for q in Q]; ids=np.array([e+[0]*(16-len(e)) for e in E],np.int64); att=np.array([[1]*len(e)+[0]*(16-len(e)) for e in E],np.int64)
o=ort.SessionOptions(); o.intra_op_num_threads=4; o.enable_cpu_mem_arena=False; s=ort.InferenceSession('owl/model.onnx',o)
mu=np.array([.48145466,.4578275,.40821073],np.float32); sd=np.array([.26862954,.26130258,.27577711],np.float32)
def find(im):
    a=(np.asarray(im.resize((768,768),Image.BICUBIC),np.float32)/255-mu)/sd; L,B=s.run(['logits','pred_boxes'],{'input_ids':ids,'attention_mask':att,'pixel_values':a.transpose(2,0,1)[None]}); p=1/(1+np.exp(-L[0])); return p,B[0]
if __name__=='__main__':
    src,out,lim=sys.argv[1],sys.argv[2],int(sys.argv[3]); part,parts=int(sys.argv[4]),int(sys.argv[5]); R=[]; t=time.time()
    L=sorted(os.listdir(src))[:lim][part::parts]
    for f in L:
        try: im=ImageOps.exif_transpose(Image.open(f'{src}/{f}')).convert('RGB')
        except Exception: continue
        p,B=find(im); W,H=im.size; q=p[:,:3].max(1); ok=[i for i in np.argsort(-q)[:8] if q[i]>.06 and p[i].argmax()<3]
        used=[]
        for i in ok[:4]:
            cx,cy,w,h=B[i]; m=max(w*W,h*H)
            if m<45 or w*h>.5: continue
            c=(cx*W,cy*H)
            if any(abs(c[0]-u[0])<m*.6 and abs(c[1]-u[1])<m*.6 for u in used): continue
            used.append(c); r=m*.62; r=min(r,W/2,H/2); x=min(max(c[0],r),W-r); y=min(max(c[1],r),H-r); g=f'{f[:-4]}_{len(used)}.jpg'; im.crop((int(x-r),int(y-r),int(x+r),int(y+r))).save(f'{out}/{g}',quality=92); R.append([g,round(float(q[i]),3),round(m)])
    json.dump(R,open(f'{out}/_{part}.json','w')); print(len(L),'photos',len(R),'crops',round(time.time()-t),'s')
