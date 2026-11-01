// Diagnostico: confianza maxima de "balon" en una imagen, tal cual y llevada a 16:9 con bordes negros.
// Uso: node diagnostico_balon.mjs imagen.jpg
import fs from 'node:fs/promises';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import sharp from 'sharp';import * as ort from 'onnxruntime-node';
const here=dirname(fileURLToPath(import.meta.url));const cfg=JSON.parse(await fs.readFile(resolve(here,'config.json'),'utf8'));
const LADO=576,BALON=3;
const model=await ort.InferenceSession.create(resolve(here,cfg.model),{executionProviders:process.platform==='win32'?['dml','cpu']:['cpu']});
const sig=v=>1/(1+Math.exp(-v));
async function correr(img,nombre){const rgb=await sharp(img).resize(LADO,LADO,{fit:'fill'}).removeAlpha().raw().toBuffer();const n=LADO*LADO,x=new Float32Array(n*3);
 const m=[.485,.456,.406],s=[.229,.224,.225];for(let k=0;k<n;k++)for(let c=0;c<3;c++)x[c*n+k]=(rgb[k*3+c]/255-m[c])/s[c];
 const out=await model.run({[model.inputNames[0]]:new ort.Tensor('float32',x,[1,3,LADO,LADO])});
 const L=out[model.outputNames.find(n=>n.includes('labels'))],B=out[model.outputNames.find(n=>n.includes('dets'))],nc=L.dims[2];
 let mejor=0,caja=null;for(let q=0;q<B.dims[1];q++){const p=sig(L.data[q*nc+BALON]);if(p>mejor){mejor=p;caja=Array.from(B.data.slice(q*4,q*4+4)).map(v=>+v.toFixed(2));}}
 console.log(nombre.padEnd(28),'balon max',mejor.toFixed(3),'caja',caja);}
const img=process.argv[2];const meta=await sharp(img).metadata();console.log('imagen',meta.width+'x'+meta.height);
await correr(img,'tal cual');
// llevar a 16:9 (como las imagenes de entrenamiento) con bordes negros
const W=Math.max(meta.width,Math.round(meta.height*16/9)),H=Math.max(meta.height,Math.round(meta.width*9/16));
const pad=await sharp(img).resize(W,H,{fit:'contain',background:'#000'}).jpeg().toBuffer();await correr(pad,'16:9 con bordes');
// y ademas mas chica (pelota como si estuviera mas lejos): imagen al 50 % dentro del cuadro
const chica=await sharp(pad).resize(Math.round(W/2),Math.round(H/2)).extend({top:Math.round(H/4),bottom:Math.round(H/4),left:Math.round(W/4),right:Math.round(W/4),background:'#000'}).jpeg().toBuffer();
await correr(chica,'16:9 y al 50 %');
