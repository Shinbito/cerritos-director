// Gimbal de PRUEBA (sin gimbal real): toma la imagen de un iPhone (receptor recibir_iphone.py), detecta pelota y
// jugadores con el mismo detector y Seguidor del modo en vivo, y muestra en el navegador hacia donde giraria el gimbal.
// Uso: node prueba_gimbal.mjs [--fuente http://127.0.0.1:8090] [--puerto 8095]   y abrir http://127.0.0.1:8095/
import fs from 'node:fs/promises';import http from 'node:http';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import sharp from 'sharp';import * as ort from 'onnxruntime-node';
import {BallTracker,Seguidor} from './engine.mjs';
const here=dirname(fileURLToPath(import.meta.url));const cfg=JSON.parse(await fs.readFile(resolve(here,'config.json'),'utf8'));
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const FUENTE=arg('--fuente','http://127.0.0.1:8090'),PUERTO=+arg('--puerto','8095');
const PROVEEDORES=process.platform==='win32'?['dml','cpu']:process.platform==='darwin'?['coreml','cpu']:['cpu'];
const CLASES={balon:[3],personas:[1,2,7,8],...cfg.clases},LADO=cfg.entrada||576;
const model=await ort.InferenceSession.create(resolve(here,cfg.model),{executionProviders:cfg.proveedores||PROVEEDORES,intraOpNumThreads:6});
const now=()=>performance.now()/1000,sig=v=>1/(1+Math.exp(-v));
const tracker=new BallTracker(),seguidor=new Seguidor(cfg.seguidor);
let estado={pan:0,tilt:0,kind:'quieto',ms:0,fps:0,balon:null,personas:[],objetivo:null},ultimaFoto=null,cuenta=0;
async function detectar(jpeg){
 const rgb=await sharp(jpeg).resize(LADO,LADO,{fit:'fill'}).removeAlpha().raw().toBuffer();const n=LADO*LADO,x=new Float32Array(n*3);
 const m=[.485,.456,.406],s=[.229,.224,.225];for(let k=0;k<n;k++)for(let c=0;c<3;c++)x[c*n+k]=(rgb[k*3+c]/255-m[c])/s[c];
 const out=await model.run({[model.inputNames[0]]:new ort.Tensor('float32',x,[1,3,LADO,LADO])});
 const L=out[model.outputNames.find(n=>n.includes('labels'))],B=out[model.outputNames.find(n=>n.includes('dets'))],nc=L.dims[2];
 const balones=[],personas=[];
 for(let q=0;q<B.dims[1];q++){let best=-1,p=0;for(const c of [...CLASES.balon,...CLASES.personas]){const v=sig(L.data[q*nc+c]);if(v>p){p=v;best=c;}}
  const [cx,cy,w,h]=Array.from(B.data.slice(q*4,q*4+4));
  if(CLASES.balon.includes(best)&&p>.45)balones.push({x:cx,y:cy,conf:p,w,h});
  else if(CLASES.personas.includes(best)&&p>.5)personas.push({x:cx,y:Math.min(1,cy+h/2),w,h,cy});}
 return {balones,personas};}
async function cicloDeteccion(){while(true){try{
  const t=now();const r=await fetch(FUENTE+'/foto.jpg');if(!r.ok)throw Error('sin imagen ('+r.status+')');
  const jpeg=Buffer.from(await r.arrayBuffer());const d=await detectar(jpeg);
  const balon=tracker.update(d.balones,t);seguidor.observe(balon,d.personas,t);
  ultimaFoto=jpeg;cuenta++;Object.assign(estado,{ms:Math.round((now()-t)*1000),balon,personas:d.personas.map(p=>({x:p.x,y:p.cy,w:p.w,h:p.h}))});
 }catch(e){estado.error=e.message;await new Promise(r=>setTimeout(r,500));}}}
// el giro se calcula 20 veces por segundo, igual que con el gimbal real
setInterval(()=>{const g=seguidor.step(now());Object.assign(estado,g,{zona:{dz:seguidor.c.deadzone,ty:seguidor.c.tiltTarget},objetivo:seguidor.target,error:estado.error&&cuenta?null:estado.error});},50);
setInterval(()=>{estado.fps=cuenta;cuenta=0;},1000);
const PAGINA=`<!doctype html><html lang="es"><meta charset="utf-8"><title>Gimbal de prueba</title>
<style>body{margin:0;background:#111315;color:#F7F5EF;font:16px Arial}#w{position:relative;max-width:1280px;margin:auto}
canvas{width:100%;display:block}#f{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font:bold 140px Arial;color:#D2B273;text-shadow:0 0 18px #000}
#i{padding:10px 16px;font:15px monospace;background:#1F2328}</style><div id="w"><canvas id="c"></canvas><div id="f"></div></div><div id="i"></div>
<script>const c=document.getElementById('c'),x=c.getContext('2d'),im=new Image();
async function tick(){try{const e=await (await fetch('/estado')).json();await new Promise(r=>{im.onload=r;im.onerror=r;im.src='/foto.jpg?'+Date.now();});
 c.width=im.naturalWidth||1280;c.height=im.naturalHeight||720;x.drawImage(im,0,0);const W=c.width,H=c.height;x.lineWidth=3;
 x.strokeStyle='#8D9295';(e.personas||[]).forEach(p=>x.strokeRect((p.x-p.w/2)*W,(p.y-p.h/2)*H,p.w*W,p.h*H));
 if(e.balon){x.strokeStyle='#ff3b30';x.lineWidth=5;x.beginPath();x.arc(e.balon.x*W,e.balon.y*H,22,0,7);x.stroke();}
 x.strokeStyle='rgba(255,255,255,.5)';x.lineWidth=2;const z=e.zona||{dz:.03,ty:.5};x.strokeRect(W*(.5-z.dz),H*(z.ty-z.dz),W*2*z.dz,H*2*z.dz);
 if(e.objetivo){x.fillStyle='#D2B273';x.beginPath();x.arc(e.objetivo.x*W,e.objetivo.y*H,12,0,7);x.fill();}
 const fl=(e.pan>0.05?'→':e.pan<-0.05?'←':'')+(e.tilt>0.05?'↓':e.tilt<-0.05?'↑':'');document.getElementById('f').textContent=fl||'●';
 document.getElementById('i').textContent='Sigue: '+e.kind+' | gira '+(e.pan>0.05?'DERECHA':e.pan<-0.05?'IZQUIERDA':'—')+' '+Math.round(Math.abs(e.pan)*100)+'%  '+(e.tilt>0.05?'ABAJO':e.tilt<-0.05?'ARRIBA':'')+
  ' | detecciones/s '+e.fps+' | ms '+e.ms+(e.error?' | ERROR: '+e.error:'');}catch(err){}setTimeout(tick,100);}tick();</script>`;
http.createServer((q,r)=>{if(q.url.startsWith('/estado')){r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify(estado));}
 else if(q.url.startsWith('/foto.jpg')){if(!ultimaFoto){r.writeHead(503);return r.end();}r.writeHead(200,{'Content-Type':'image/jpeg'});r.end(ultimaFoto);}
 else{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(PAGINA);}}).listen(PUERTO,'127.0.0.1');
console.log(`Gimbal de prueba: imagen de ${FUENTE}. Abre http://127.0.0.1:${PUERTO}/  (Ctrl+C para salir)`);
cicloDeteccion();
