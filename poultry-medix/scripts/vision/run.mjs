// node run.mjs <visionEngine.js> <modelDir> <raw rgb 224 file> <n> <out.json> <part> <parts>
import fs from 'node:fs'; import {pathToFileURL} from 'node:url'
const [eng,dir,raw,N,out,part,parts]=process.argv.slice(2); const {createVisionEngine}=await import(pathToFileURL(eng))
const b=fs.readFileSync(dir+'/ops-weights.bin'); const e=createVisionEngine(JSON.parse(fs.readFileSync(dir+'/ops.json')),new Float32Array(b.buffer.slice(b.byteOffset,b.byteOffset+b.length)))
const S=224*224*3,f=fs.openSync(raw),r={}; const t=Date.now(); let c=0
for(let i=+part;i<+N;i+=+parts){const u=Buffer.alloc(S);fs.readSync(f,u,0,S,i*S);const a=new Uint8ClampedArray(224*224*4);for(let k=0;k<224*224;k++){a[k*4]=u[k*3];a[k*4+1]=u[k*3+1];a[k*4+2]=u[k*3+2];a[k*4+3]=255}
r[i]=e.predict(a).map(x=>+x.confidence.toFixed(5));c++}
fs.writeFileSync(out+part,JSON.stringify(r)); console.log(part,c,Math.round((Date.now()-t)/c),'ms each')
