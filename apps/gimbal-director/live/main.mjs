import fs from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import net from 'node:net';
import http from 'node:http';
import WebSocket from 'ws';
import sharp from 'sharp';
import * as ort from 'onnxruntime-node';
import {Director,BallTracker,Seguidor,observation,score} from './engine.mjs';
const here=dirname(fileURLToPath(import.meta.url));
// --config otro.json para probar (ej. config.prueba.json con simular_obs.mjs)
const iCfg=process.argv.indexOf('--config');const cfg=JSON.parse(await fs.readFile(resolve(here,iCfg>0?process.argv[iCfg+1]:'config.json'),'utf8'));
// auto se puede cambiar desde la pagina del director (boton)
let auto=process.argv.includes('--auto');const gimbalEnabled=process.argv.includes('--gimbal');
const now=()=>performance.now()/1000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Clases del detector (indices de salida del ONNX). v1-v3: 1,2 arqueros, 3 balon, 7,8 jugadores (0 arbitro, 4 banca,
// 5 espectador quedan fuera). El v4 junta los equipos: poner sus indices en config.json ("clases").
// Aceleracion por sistema (con respaldo en CPU): DirectML usa la tarjeta de video en Windows (tambien AMD; medido en
// este PC: 25 ms por imagen contra 300-400 ms en CPU) y CoreML la del Mac.
const PROVEEDORES=process.platform==='win32'?['dml','cpu']:process.platform==='darwin'?['coreml','cpu']:['cpu'];
const CLASES={balon:[3],personas:[1,2,7,8],...cfg.clases};
const GIMBAL_HZ=20,ESCENA_CADA=0.5,REPORTE_CADA=2;
class OBS {
 constructor(){this.pending=new Map();this.serial=0;}
 async connect(){this.ws=new WebSocket(cfg.obsUrl);await new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('OBS no respondió')),10000);this.ws.on('error',fail);this.ws.on('close',()=>{for(const p of this.pending.values())p.reject(Error('OBS desconectado'));this.pending.clear();});this.ws.on('message',raw=>{try{const m=JSON.parse(raw.toString());if(m.op===0){const d={rpcVersion:1,eventSubscriptions:0};if(m.d.authentication){const a=m.d.authentication;const hash=s=>createHash('sha256').update(s).digest('base64');d.authentication=hash(hash((process.env.OBS_PASSWORD||'')+a.salt)+a.challenge);}this.ws.send(JSON.stringify({op:1,d}));}else if(m.op===2){clearTimeout(timeout);ok();}else if(m.op===7){const p=this.pending.get(m.d.requestId);if(p){this.pending.delete(m.d.requestId);m.d.requestStatus.result?p.resolve(m.d.responseData||{}):p.reject(Error(m.d.requestStatus.comment||'Error de OBS'));}}}catch(e){fail(e);}});});}
 request(type,data={}){return new Promise((resolve,reject)=>{const id=String(++this.serial);const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('OBS: tiempo agotado '+type));},4000);this.pending.set(id,{resolve:x=>{clearTimeout(timer);resolve(x)},reject:e=>{clearTimeout(timer);reject(e)}});this.ws.send(JSON.stringify({op:6,d:{requestType:type,requestId:id,requestData:data}}));});}
}
const obs=new OBS();await obs.connect();
// Modelo: --modelo v3 (dia, por defecto) o --modelo v2 (noche). Medido 01-11 en imagenes nunca vistas (mAP50-95):
// v3 dia 0.75 / noche 0.52; v2 dia 0.43 / noche 0.59; v1 0.25 / 0.26 (el de GPT, descartado).
const iMod=process.argv.indexOf('--modelo');const RUTA_MODELO=iMod>0?`../models/${process.argv[iMod+1]}/rfdetr-medium.onnx`:cfg.model;
// Imagen vertical (iPhone parado): se lleva a 16:9 con bordes negros antes de detectar, porque el modelo aprendio con
// imagenes horizontales y al estirar una vertical a cuadrado la pelota se deforma. Devuelve como volver a la imagen original.
async function a169(image){const m=await sharp(image).metadata();const w=m.width,h=m.height;if(!w||!h||w*9>=h*16)return {image,fx:x=>x,fw:v=>v};
 const W=Math.round(h*16/9),off=(W-w)/2;const pad=await sharp(image).extend({left:Math.floor(off),right:Math.ceil(off),background:'#000'}).jpeg({quality:90}).toBuffer();
 return {image:pad,fx:x=>(x*W-off)/w,fw:v=>v*W/w};}
const model=await ort.InferenceSession.create(resolve(here,RUTA_MODELO),{executionProviders:cfg.proveedores||PROVEEDORES,intraOpNumThreads:cfg.hilos||6});
const detectorInput=model.inputNames[0],LADO=cfg.entrada||576;const director=new Director(cfg.director);
const cameras=cfg.cameras.map(c=>({...c,tracker:new BallTracker(),latest:null,lastUsed:-1,observation:null,hash:null,unchangedSince:now()}));
// la camara del gimbal ("gimbal": true en config.json, o la de id "central") tiene prioridad en la deteccion
const gimbalCam=cameras.find(c=>c.gimbal)||cameras.find(c=>c.id==='central');
const seguidor=new Seguidor(cfg.seguidor);
let stopped=false,bridge=null,bridgeReady=false,lastBridgeAttempt=-100,escena=null;
const stats={det:[],edad:[],kind:{}};
function sendTarget(pan,tilt){if(bridgeReady)bridge.write(JSON.stringify({pan,tilt})+'\n');}
function connectBridge(){if(!gimbalEnabled||bridge||now()-lastBridgeAttempt<2)return;lastBridgeAttempt=now();bridge=net.createConnection({host:'127.0.0.1',port:8766});bridge.on('connect',()=>bridgeReady=true);bridge.on('error',()=>{});bridge.on('close',()=>{bridgeReady=false;bridge=null;});}
function stop(){stopped=true;sendTarget(0,0);bridge?.end();obs.ws.close();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
function iou(a,b){const w=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0])),h=Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));const n=w*h;return n/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-n||1);}
const sig=v=>1/(1+Math.exp(-Math.max(-88,Math.min(88,v))));
async function detect(original){
 const {image,fx,fw}=await a169(original);
 const rgb=await sharp(image).resize(LADO,LADO,{fit:'fill',kernel:'linear'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
 const count=LADO*LADO,x=new Float32Array(count*3),means=[.485,.456,.406],std=[.229,.224,.225];
 for(let k=0;k<count;k++)for(let c=0;c<3;c++)x[c*count+k]=(rgb[k*3+c]/255-means[c])/std[c];
 const out=await model.run({[detectorInput]:new ort.Tensor('float32',x,[1,3,LADO,LADO])});
 const boxes=out[model.outputNames.find(n=>n.includes('dets'))],labels=out[model.outputNames.find(n=>n.includes('labels'))];
 const nc=labels?.dims[2];const usadas=[...CLASES.balon,...CLASES.personas];
 if(!boxes||!labels||usadas.some(c=>c>=nc))throw Error(`El modelo entrega ${nc} clases y config.json pide ${usadas}: revisar "clases"`);
 const found=[];
 for(let q=0;q<boxes.dims[1];q++){let cl=-1,conf=0;for(const c of usadas){const p=sig(labels.data[q*nc+c]);if(p>conf){conf=p;cl=c;}}
  const esBalon=CLASES.balon.includes(cl);if(conf<(esBalon?.45:.5))continue;
  const [cx,cy,w,h]=Array.from(boxes.data.slice(q*4,q*4+4));if(![cx,cy,w,h].every(Number.isFinite)||w<=0||h<=0||cx<0||cx>1||cy<0||cy>1)continue;
  // personas: se usa el punto de los pies (abajo de la caja), que es donde esta la jugada en la cancha
  const X=fx(cx),Wd=fw(w);if(X<0||X>1)continue;
  found.push({x:X,y:esBalon?cy:Math.min(1,cy+h/2),conf,esBalon,box:[X-Wd/2,cy-h/2,X+Wd/2,cy+h/2]});}
 const kept=[];for(const d of found.sort((a,b)=>b.conf-a.conf))if(!kept.some(k=>k.esBalon===d.esBalon&&iou(k.box,d.box)>.5))kept.push(d);
 return {balls:kept.filter(d=>d.esBalon),players:kept.filter(d=>!d.esBalon)};
}
// Imagen de cada camara: directo del receptor del iPhone si la camara trae "url" (mas rapido y no depende de OBS, cuya
// captura de fuentes Navegador devolvio una imagen fija en la prueba del 01-11); si no, captura de la fuente en OBS.
async function captura(c){const t=now();let image;
 if(c.url){const r=await fetch(c.url.replace(/\/$/,'')+'/foto.jpg',{signal:AbortSignal.timeout(2000)});if(!r.ok)throw Error('receptor sin imagen ('+r.status+')');image=Buffer.from(await r.arrayBuffer());}
 else{const r=await obs.request('GetSourceScreenshot',{sourceName:c.source,imageFormat:'jpg',imageWidth:cfg.captureWidth,imageCompressionQuality:85});image=Buffer.from(r.imageData.split(',').pop(),'base64');}
 const hash=createHash('sha256').update(image).digest('hex');if(hash!==c.hash)c.unchangedSince=now();c.hash=hash;return {image,time:t,frozen:now()-c.unchangedSince>3};}
// Camaras fijas: captura de fondo cada captureIntervalMs. La del gimbal se captura justo antes de detectar (imagen
// mas nueva = menos retraso en el giro).
async function captureLoop(){while(!stopped){await Promise.all(cameras.filter(c=>c!==gimbalCam).map(async c=>{try{c.latest=await captura(c);}catch(e){c.latest=null;console.error(c.id+': '+e.message);}}));await sleep(cfg.captureIntervalMs);}}
// Escena al aire: se consulta en segundo plano, no en cada deteccion.
async function sceneLoop(){while(!stopped){try{escena=(await obs.request('GetCurrentProgramScene')).currentProgramSceneName;}catch{}await sleep(ESCENA_CADA*1000);}}
// Giro del gimbal a ritmo fijo (20 por segundo), entre detecciones: suave, adelantado y con limite de aceleracion.
async function gimbalLoop(){while(!stopped){connectBridge();const fuera=escena!==null&&!cameras.some(k=>k.scene===escena);
 const r=fuera?{pan:0,tilt:0,kind:'pausado'}:seguidor.step(now());sendTarget(r.pan,r.tilt);stats.kind[r.kind]=(stats.kind[r.kind]||0)+1;await sleep(1000/GIMBAL_HZ);}}
async function procesar(c,f){
 const started=now();const detections=await detect(f.image);const t=now();const fresh=t-f.time<=cfg.maxFrameAge;
 const ball=fresh?c.tracker.update(detections.balls,f.time):null;
 c.observation=observation(c.id,{ball,players:detections.players},c.roi||{x:0,y:0,w:1,h:1},f.time);
 // para la pagina del director: la imagen analizada y lo que se vio en ella
 c.vista={jpeg:f.image,t:f.time,balon:ball?{x:ball.x,y:ball.y}:null,candidatos:detections.balls.map(b=>b.box),personas:detections.players.map(p=>p.box)};
 if(c===gimbalCam&&fresh)seguidor.observe(ball,detections.players,f.time);
 stats.det.push(t-started);stats.edad.push(t-f.time);
 const current=cameras.find(k=>k.scene===escena);if(!current)return;
 director.sync(current.id,t);const samples=cameras.map(k=>k.observation).filter(Boolean);
 const allFresh=cameras.every(k=>k.observation&&t-k.observation.time<=cfg.director.maxAge);
 const decision=allFresh?director.update(samples,t):null;
 if(decision){const target=cameras.find(k=>k.id===decision.id);if(auto){await obs.request('SetCurrentProgramScene',{sceneName:target.scene});escena=target.scene;director.sync(target.id,now());}
  historial.unshift({hora:new Date().toLocaleTimeString('es-CL'),escena:target.scene,motivo:decision.reason,aplicado:auto,puntaje:Math.round(decision.score)});historial.length=Math.min(historial.length,30);
  console.log(JSON.stringify({time:+t.toFixed(2),change:target.scene,reason:decision.reason,applied:auto}));}
}
// Turnos de deteccion: gimbal, fija 1, gimbal, fija 2, ... (la del gimbal la mitad de las veces).
async function inferenceLoop(){const fijas=cameras.filter(c=>c!==gimbalCam);let k=0;
 while(!stopped){const turno=k++;const turnoGimbal=!!gimbalCam&&(turno%2===0||!fijas.length);
  if(turnoGimbal){try{const f=await captura(gimbalCam);if(!f.frozen)await procesar(gimbalCam,f);}catch(e){console.error(gimbalCam.id+': '+e.message);}}
  else{const c=fijas[(gimbalCam?turno>>1:turno)%fijas.length];const f=c.latest;if(f&&!f.frozen&&f.time!==c.lastUsed&&now()-f.time<=cfg.maxFrameAge){c.lastUsed=f.time;await procesar(c,f);}}
  await sleep(1);}}
// Resumen cada 2 s (en vez de una linea por imagen): con esto se ve si alcanza para seguir en vivo.
async function reportLoop(){while(!stopped){await sleep(REPORTE_CADA*1000);const med=a=>a.length?Math.round(1000*a.sort((x,y)=>x-y)[a.length>>1]):null;
 const g=gimbalCam?.observation;ultimoReporte={detecciones_por_s:+(stats.det.length/REPORTE_CADA).toFixed(1),ms_retraso:med([...stats.edad])};console.log(JSON.stringify({detecciones_por_s:+(stats.det.length/REPORTE_CADA).toFixed(1),ms_deteccion:med(stats.det),ms_retraso:med(stats.edad),
  gimbal:stats.kind,pelota:!!g?.visible,escena,puntajes:Object.fromEntries(cameras.map(c=>[c.id,Math.round(score(c.observation))])),modo:auto?'automático':'observación'}));
 stats.det=[];stats.edad=[];stats.kind={};}}
// ---- Pagina del director: http://127.0.0.1:8096/ (puerto: "panelPuerto" en config.json) ----
const historial=[];let ultimoReporte={};
const PANEL=`<!doctype html><html lang="es"><meta charset="utf-8"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Space+Mono:wght@400;700&family=Arimo:wght@400;600;700&display=swap" rel="stylesheet"><title>Director de cámaras</title><style>
:root{--pro-bg:#111315;--pro-surface:#1F2328;--pro-surface-alt:#181B1F;--pro-border:#3A4047;--pro-divider:#292E34;--pro-text:#F7F5EF;
 --pro-text-secondary:#D9D9D4;--pro-text-muted:#8D9295;--pro-gold-300:#D2B273;--pro-gold-500:#B08A2E;--pro-success:#39705A;--pro-danger:#9B4545}
body{background:var(--pro-bg)!important;color:var(--pro-text-secondary)!important;font-family:"Helvetica Neue",Helvetica,Arimo,Arial,sans-serif!important}
h1{font-family:'Barlow Condensed',Arimo,sans-serif!important;font-weight:800!important;text-transform:uppercase;letter-spacing:.01em;color:var(--pro-text)!important}
h3,.k,.tag,.lbl{font-family:'Space Mono',monospace!important;font-weight:700;letter-spacing:.14em!important;text-transform:uppercase}
h3,.k,.lbl{color:var(--pro-gold-300)!important}
button{font-family:Arimo,Arial,sans-serif!important;font-weight:700!important;border-radius:8px!important;transition:filter .15s}button:hover:not(:disabled){filter:brightness(1.12)}
header{background:var(--pro-surface)!important;border-bottom:1px solid var(--pro-border)!important}
.dat{font-family:"Space Mono",monospace!important;color:var(--pro-text-muted)!important}#log{font-family:"Space Mono",monospace!important}

body{margin:0;background:#111315;color:#F7F5EF;font:15px Arial;height:100vh;display:flex;flex-direction:column;overflow:hidden}header{display:flex;gap:16px;align-items:center;padding:12px 18px;background:#1F2328;border-bottom:1px solid #3A4047}
h1{margin:0;font:800 22px Arial;letter-spacing:.02em}.k{font:700 12px monospace;letter-spacing:.12em;color:#D2B273}#modo{margin-left:auto}
button{font:600 14px Arial;border:0;border-radius:8px;padding:9px 14px;cursor:pointer;background:#B08A2E;color:#111315}button.on{background:#39705A;color:#F7F5EF}
main{flex:1;min-height:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:14px;padding:14px}
.cam{background:#1F2328;border:3px solid #3A4047;border-radius:12px;overflow:hidden;display:flex;flex-direction:column;min-height:0}.vis{flex:1;min-height:0;display:flex;justify-content:center;align-items:center;background:#000}.cam.aire{border-color:#ff453a}.cam.reta{border-color:#D2B273}
.cab{display:flex;justify-content:space-between;align-items:center;padding:8px 12px}.aire .tag{background:#ff453a;color:#fff}.tag{font:700 12px monospace;padding:3px 8px;border-radius:5px;background:#292E34}
canvas{display:block;max-width:100%;max-height:100%;width:auto;height:auto}.barra{height:8px;background:#292E34;margin:8px 12px}.barra i{display:block;height:100%;background:#B08A2E}
.dat{padding:0 12px 8px;font:13px monospace;color:#D9D9D4}.cortar{margin:0 12px 10px}.cortar:disabled{background:#ff453a;color:#fff;opacity:1;cursor:default}.k2{font:12px Arial;color:#8D9295}#log{max-height:22vh;overflow:auto;margin:0 14px 14px;background:#1F2328;border:1px solid #3A4047;border-radius:12px;padding:10px 14px;font:13px monospace}
#log div{padding:3px 0;border-bottom:1px solid #292E34}</style>
<header><h1>DIRECTOR DE CÁMARAS</h1><span class="k" id="info"></span><span class="k2">Teclado: 1, 2 = poner al aire · A = automático</span><span id="modo"></span></header><main id="cams"></main>
<div id="log"><div class="k">CORTES (el más nuevo arriba)</div><div id="cortes"></div></div>
<script>
async function modo(v){await fetch('/modo?auto='+v,{method:'POST',headers:{'X-Cerritos':'1'}});}
async function cortar(id){await fetch('/cortar?id='+encodeURIComponent(id),{method:'POST',headers:{'X-Cerritos':'1'}});}
let ultimo=null;onkeydown=e=>{if(!ultimo)return;if(/^[1-9]$/.test(e.key)){const k=ultimo.camaras[+e.key-1];if(k)cortar(k.id);}if(e.key==='a'||e.key==='A')modo(!ultimo.auto);if((e.key==='v'||e.key==='V')&&parent!==window)parent.postMessage({tipo:'var'},'*');};
addEventListener('message',e=>{const d=e.data;if(d&&d.tipo==='tecla'&&d.evento==='keydown')onkeydown({key:d.key});});
async function tick(){try{const e=await (await fetch('/estado')).json();ultimo=e;
 document.getElementById('info').textContent='AL AIRE: '+(e.escena||'?')+'  ·  '+e.det+' detecciones/s  ·  retraso '+e.retraso+' ms';
 const m=document.getElementById('modo');m.innerHTML='';const b=document.createElement('button');
 b.textContent=e.auto?'Automático: ACTIVADO (clic para solo observar)':'Solo observación (clic para activar cortes)';
 if(e.auto)b.className='on';b.onclick=()=>modo(!e.auto);m.append(b);
 const cont=document.getElementById('cams');
 for(const k of e.camaras){let d=document.getElementById('c_'+k.id);
  if(!d){d=document.createElement('div');d.id='c_'+k.id;d.innerHTML='<div class=cab><b></b><span class=tag></span></div><div class=vis><canvas></canvas></div><div class=barra><i></i></div><div class=dat></div><button class=cortar></button>';cont.append(d);}
  d.className='cam'+(k.alAire?' aire':k.retador?' reta':'');d.querySelector('b').textContent=k.id+' · '+k.escena;
  d.querySelector('.tag').textContent=k.alAire?'AL AIRE':k.retador?'CANDIDATA':'en espera';
  d.querySelector('.barra i').style.width=Math.min(100,k.puntaje)+'%';
  const bc=d.querySelector('.cortar');bc.textContent=k.alAire?'AL AIRE':'Poner al aire ('+k.tecla+')';bc.disabled=k.alAire;bc.onclick=()=>cortar(k.id);
  d.querySelector('.dat').textContent='puntaje '+k.puntaje+' · pelota '+(k.pelota?'SÍ':'no')+' · jugadores '+k.jugadores+(k.edad!=null?' · imagen de hace '+k.edad+' ms':' · SIN IMAGEN');
  const cv=d.querySelector('canvas'),x=cv.getContext('2d'),im=new Image();
  im.onload=()=>{cv.width=im.naturalWidth;cv.height=im.naturalHeight;const W=cv.width,H=cv.height;x.drawImage(im,0,0);x.lineWidth=3;
   x.strokeStyle='#8D9295';(k.personas||[]).forEach(q=>x.strokeRect(q[0]*W,q[1]*H,(q[2]-q[0])*W,(q[3]-q[1])*H));
   x.strokeStyle='rgba(255,69,58,.5)';(k.candidatos||[]).forEach(q=>x.strokeRect(q[0]*W,q[1]*H,(q[2]-q[0])*W,(q[3]-q[1])*H));
   if(k.balon){x.strokeStyle='#ff453a';x.lineWidth=6;x.beginPath();x.arc(k.balon.x*W,k.balon.y*H,26,0,7);x.stroke();}};
  im.src='/foto/'+encodeURIComponent(k.id)+'.jpg?'+Date.now();}
 const l=document.getElementById('cortes');l.innerHTML='';for(const h of e.historial){const r=document.createElement('div');
  r.textContent=h.hora+'  →  '+h.escena+'   ('+h.motivo+', puntaje '+h.puntaje+')'+(h.aplicado?'':'   [solo observación: no se cortó]');l.append(r);}
}catch(err){}setTimeout(tick,300);}tick();</script>`;
function estadoPanel(){const t=now();const actual=cameras.find(k=>k.scene===escena);
 return {escena,auto,det:ultimoReporte.detecciones_por_s??0,retraso:ultimoReporte.ms_retraso??0,historial,
  camaras:cameras.map((k,i)=>({id:k.id,tecla:i+1,escena:k.scene,alAire:k===actual,retador:director.challenger===k.id,puntaje:Math.round(score(k.observation)),
   pelota:!!k.observation?.visible,jugadores:k.observation?.players||0,edad:k.vista?Math.round((t-k.vista.t)*1000):null,
   balon:k.vista?.balon,candidatos:k.vista?.candidatos,personas:k.vista?.personas}))};}
http.createServer((q,r)=>{
 if(q.url.startsWith('/estado')){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(estadoPanel()));}
 if(q.url.startsWith('/foto/')){const id=decodeURIComponent(q.url.slice(6).split('.jpg')[0]);const k=cameras.find(c=>c.id===id);
  if(!k?.vista){r.writeHead(404);return r.end();}r.writeHead(200,{'Content-Type':'image/jpeg'});return r.end(k.vista.jpeg);}
 if(q.method==='POST'&&q.url.startsWith('/cortar')){
  if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const k=cameras.find(c=>c.id===new URL(q.url,'http://x').searchParams.get('id'));if(!k){r.writeHead(404);return r.end();}
  obs.request('SetCurrentProgramScene',{sceneName:k.scene}).then(()=>{escena=k.scene;director.sync(k.id,now());
   historial.unshift({hora:new Date().toLocaleTimeString('es-CL'),escena:k.scene,motivo:'corte manual',aplicado:true,puntaje:Math.round(score(k.observation))});historial.length=Math.min(historial.length,30);
   r.writeHead(200);r.end('ok');}).catch(e=>{r.writeHead(500);r.end(e.message);});return;}
 if(q.method==='POST'&&q.url.startsWith('/modo')){
  // encabezado propio: otra pagina web no puede activar los cortes
  if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  auto=new URL(q.url,'http://x').searchParams.get('auto')==='true';console.log('Cambios automáticos: '+(auto?'ACTIVADOS':'desactivados')+' desde la página');r.writeHead(200);return r.end('ok');}
 r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(PANEL);
}).listen(cfg.panelPuerto||8096,'127.0.0.1');
console.log('Página del director: http://127.0.0.1:'+(cfg.panelPuerto||8096)+'/');
console.log('TOKQI vivo: '+(auto?'cambios de OBS habilitados':'solo observación')+'; gimbal '+(gimbalEnabled?`habilitado (cámara "${gimbalCam?.id}") si lo activas en TOKQI`:'deshabilitado'));
try{await Promise.all([captureLoop(),sceneLoop(),gimbalLoop(),inferenceLoop(),reportLoop()]);}catch(e){console.error(e.message);stop();process.exitCode=1;}
