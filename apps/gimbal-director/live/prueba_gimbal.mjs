// Gimbal de PRUEBA (sin gimbal real): toma la imagen de un iPhone (receptor recibir_iphone.py), detecta pelota y
// jugadores con el mismo detector y Seguidor del modo en vivo, y muestra en el navegador hacia donde giraria el gimbal.
// Ademas trae el panel de GRABACION de los iPhones (cada uno graba su copia 1080p 60 fps en Fotos).
// Uso: node prueba_gimbal.mjs [--fuente http://127.0.0.1:8090] [--camaras 8090,8091] [--puerto 8095]
//      y abrir http://127.0.0.1:8095/   (Windows y Mac)
import fs from 'node:fs/promises';import http from 'node:http';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import sharp from 'sharp';import * as ort from 'onnxruntime-node';
import {BallTracker,Seguidor} from './engine.mjs';
const here=dirname(fileURLToPath(import.meta.url));const cfg=JSON.parse(await fs.readFile(resolve(here,'config.json'),'utf8'));
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const FUENTE=arg('--fuente','http://127.0.0.1:8090'),PUERTO=+arg('--puerto','8095');
const CAMARAS=arg('--camaras','8090,8091').split(',').map(p=>+p).filter(Boolean);
// Panel de grabacion: habla con cada receptor (recibir_iphone.py) desde este servidor.
async function estadoCamaras(){return Promise.all(CAMARAS.map(async (p,i)=>{try{const r=await fetch(`http://127.0.0.1:${p}/estado`,{signal:AbortSignal.timeout(1500)});
 return {puerto:p,nombre:'iPhone '+(i+1),...await r.json()};}catch{return {puerto:p,nombre:'iPhone '+(i+1),conectado:false,grabando:false,fps:0,estado:'receptor apagado'};}}));}
async function ordenar(orden,puertos){return Promise.all(puertos.map(async p=>{try{const r=await fetch(`http://127.0.0.1:${p}/${orden}`,{method:'POST',headers:{'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});
 return {puerto:p,...await r.json()};}catch(e){return {puerto:p,ok:false,error:e.message};}}));}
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
#i{padding:10px 16px;font:15px monospace;background:#1F2328}
#g{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px 16px;background:#181B1F;border-top:1px solid #3A4047}
#g h3{margin:0 12px 0 0;font:700 13px monospace;letter-spacing:.12em;color:#D2B273}.cam{display:flex;gap:8px;align-items:center;background:#1F2328;border:1px solid #3A4047;border-radius:10px;padding:6px 10px}
button{font:600 14px Arial;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;background:#B08A2E;color:#111315}button.parar{background:#9B4545;color:#F7F5EF}button:disabled{opacity:.4;cursor:default}
.rec{color:#ff453a;font-weight:700}</style><div id="w"><canvas id="c"></canvas><div id="f"></div></div><div id="i"></div>
<div id="g"><h3>GRABACIÓN EN LOS IPHONES</h3><span id="cams"></span><button onclick="orden('grabar')">● Grabar todos</button><button class="parar" onclick="orden('detener')">■ Detener todos</button></div>
<script>
async function orden(o,p){await fetch('/'+o+(p?'?p='+p:''),{method:'POST',headers:{'X-Cerritos':'1'}});camaras();}
async function camaras(){try{const l=await (await fetch('/camaras')).json();document.getElementById('cams').innerHTML='';
 for(const k of l){const d=document.createElement('span');d.className='cam';const t=document.createElement('span');
  t.textContent=k.nombre+': '+(!k.conectado?'sin imagen':k.grabando?'● GRABANDO':'listo')+(k.conectado?' · '+k.fps+' fps':'');if(k.grabando)t.className='rec';
  const b=document.createElement('button');b.textContent=k.grabando?'■ Detener':'● Grabar';if(k.grabando)b.className='parar';b.disabled=!k.conectado;
  b.onclick=()=>orden(k.grabando?'detener':'grabar',k.puerto);d.append(t,b);document.getElementById('cams').append(d);}}catch(e){}}
camaras();setInterval(camaras,1000);
const c=document.getElementById('c'),x=c.getContext('2d'),im=new Image();
async function tick(){try{const e=await (await fetch('/estado')).json();await new Promise(r=>{im.onload=r;im.onerror=r;im.src='/foto.jpg?'+Date.now();});
 c.width=im.naturalWidth||1280;c.height=im.naturalHeight||720;x.drawImage(im,0,0);const W=c.width,H=c.height;x.lineWidth=3;
 x.strokeStyle='#8D9295';(e.personas||[]).forEach(p=>x.strokeRect((p.x-p.w/2)*W,(p.y-p.h/2)*H,p.w*W,p.h*H));
 if(e.balon){x.strokeStyle='#ff3b30';x.lineWidth=5;x.beginPath();x.arc(e.balon.x*W,e.balon.y*H,22,0,7);x.stroke();}
 x.strokeStyle='rgba(255,255,255,.5)';x.lineWidth=2;const z=e.zona||{dz:.03,ty:.5};x.strokeRect(W*(.5-z.dz),H*(z.ty-z.dz),W*2*z.dz,H*2*z.dz);
 if(e.objetivo){x.fillStyle='#D2B273';x.beginPath();x.arc(e.objetivo.x*W,e.objetivo.y*H,12,0,7);x.fill();}
 const fl=(e.pan>0.05?'→':e.pan<-0.05?'←':'')+(e.tilt>0.05?'↓':e.tilt<-0.05?'↑':'');document.getElementById('f').textContent=fl||'●';
 document.getElementById('i').textContent='Sigue: '+e.kind+' | gira '+(e.pan>0.05?'DERECHA':e.pan<-0.05?'IZQUIERDA':'—')+' '+Math.round(Math.abs(e.pan)*100)+'%  '+(e.tilt>0.05?'ABAJO':e.tilt<-0.05?'ARRIBA':'')+
  ' | detecciones/s '+e.fps+' | ms '+e.ms+(e.error?' | ERROR: '+e.error:'');}catch(err){}setTimeout(tick,100);}tick();</script>`;
http.createServer(async (q,r)=>{const json=(d,code=200)=>{r.writeHead(code,{'Content-Type':'application/json'});r.end(JSON.stringify(d));};
 if(q.url.startsWith('/camaras'))return json(await estadoCamaras());
 if(q.method==='POST'&&/^\/(grabar|detener)/.test(q.url)){
  // encabezado propio: otra pagina web no puede mandar ordenes
  if(q.headers['x-cerritos']!=='1')return json({ok:false},403);
  const u=new URL(q.url,'http://x');const p=+u.searchParams.get('p');return json(await ordenar(u.pathname.slice(1),p?[p]:CAMARAS));}
 if(q.url.startsWith('/estado')){r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify(estado));}
 else if(q.url.startsWith('/foto.jpg')){if(!ultimaFoto){r.writeHead(503);return r.end();}r.writeHead(200,{'Content-Type':'image/jpeg'});r.end(ultimaFoto);}
 else{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(PAGINA);}}).listen(PUERTO,'127.0.0.1');
console.log(`Gimbal de prueba: imagen de ${FUENTE}. Abre http://127.0.0.1:${PUERTO}/  (Ctrl+C para salir)`);
cicloDeteccion();
