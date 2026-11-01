// Mide el detector en este computador con imagenes reales (sin OBS): velocidad y que encuentra.
// Uso: node bench.mjs carpeta_con_jpg [repeticiones]
import fs from 'node:fs/promises';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import sharp from 'sharp';import * as ort from 'onnxruntime-node';
const here=dirname(fileURLToPath(import.meta.url));const cfg=JSON.parse(await fs.readFile(resolve(here,'config.json'),'utf8'));
const PROVEEDORES=process.platform==='win32'?['dml','cpu']:process.platform==='darwin'?['coreml','cpu']:['cpu'];
const LADO=cfg.entrada||576,CLASES={balon:[3],personas:[1,2,7,8],...cfg.clases};
const model=await ort.InferenceSession.create(resolve(here,cfg.model),{executionProviders:cfg.proveedores||PROVEEDORES,intraOpNumThreads:cfg.hilos||6});
console.log('entradas',model.inputNames,'salidas',model.outputNames);
const dir=process.argv[2],rep=+(process.argv[3]||3);const sig=v=>1/(1+Math.exp(-v));
for(const f of (await fs.readdir(dir)).filter(f=>f.endsWith('.jpg'))){
 const rgb=await sharp(resolve(dir,f)).resize(LADO,LADO,{fit:'fill'}).removeAlpha().raw().toBuffer();const n=LADO*LADO,x=new Float32Array(n*3);
 const m=[.485,.456,.406],s=[.229,.224,.225];for(let k=0;k<n;k++)for(let c=0;c<3;c++)x[c*n+k]=(rgb[k*3+c]/255-m[c])/s[c];
 const ms=[];let out;for(let r=0;r<rep;r++){const t=performance.now();out=await model.run({[model.inputNames[0]]:new ort.Tensor('float32',x,[1,3,LADO,LADO])});ms.push(performance.now()-t);}
 const L=out[model.outputNames.find(n=>n.includes('labels'))],B=out[model.outputNames.find(n=>n.includes('dets'))],nc=L.dims[2];
 let balones=[],personas=0;for(let q=0;q<B.dims[1];q++){let best=-1,p=0;for(let c=0;c<nc;c++){const v=sig(L.data[q*nc+c]);if(v>p){p=v;best=c;}}
  if(CLASES.balon.includes(best)&&p>.45)balones.push(+p.toFixed(2));if(CLASES.personas.includes(best)&&p>.5)personas++;}
 console.log(f,'clases',nc,'ms',ms.map(Math.round),'personas',personas,'balon',balones);}
