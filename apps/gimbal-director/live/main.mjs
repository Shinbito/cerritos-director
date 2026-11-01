import fs from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import net from 'node:net';
import WebSocket from 'ws';
import sharp from 'sharp';
import * as ort from 'onnxruntime-node';
import {Director,BallTracker,Seguidor,observation,score} from './engine.mjs';
const here=dirname(fileURLToPath(import.meta.url));
// --config otro.json para probar (ej. config.prueba.json con simular_obs.mjs)
const iCfg=process.argv.indexOf('--config');const cfg=JSON.parse(await fs.readFile(resolve(here,iCfg>0?process.argv[iCfg+1]:'config.json'),'utf8'));
const auto=process.argv.includes('--auto'),gimbalEnabled=process.argv.includes('--gimbal');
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
const model=await ort.InferenceSession.create(resolve(here,cfg.model),{executionProviders:cfg.proveedores||PROVEEDORES,intraOpNumThreads:cfg.hilos||6});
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
async function detect(image){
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
  found.push({x:cx,y:esBalon?cy:Math.min(1,cy+h/2),conf,esBalon,box:[cx-w/2,cy-h/2,cx+w/2,cy+h/2]});}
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
 if(c===gimbalCam&&fresh)seguidor.observe(ball,detections.players,f.time);
 stats.det.push(t-started);stats.edad.push(t-f.time);
 const current=cameras.find(k=>k.scene===escena);if(!current)return;
 director.sync(current.id,t);const samples=cameras.map(k=>k.observation).filter(Boolean);
 const allFresh=cameras.every(k=>k.observation&&t-k.observation.time<=cfg.director.maxAge);
 const decision=allFresh?director.update(samples,t):null;
 if(decision){const target=cameras.find(k=>k.id===decision.id);if(auto){await obs.request('SetCurrentProgramScene',{sceneName:target.scene});escena=target.scene;director.sync(target.id,now());}
  console.log(JSON.stringify({time:+t.toFixed(2),change:target.scene,reason:decision.reason,applied:auto}));}
}
// Turnos de deteccion: gimbal, fija 1, gimbal, fija 2, ... (la del gimbal la mitad de las veces).
async function inferenceLoop(){const fijas=cameras.filter(c=>c!==gimbalCam);let k=0;
 while(!stopped){const turnoGimbal=gimbalCam&&(k++%2===0||!fijas.length);
  if(turnoGimbal){try{const f=await captura(gimbalCam);if(!f.frozen)await procesar(gimbalCam,f);}catch(e){console.error(gimbalCam.id+': '+e.message);}}
  else{const c=fijas[(k>>1)%fijas.length];const f=c.latest;if(f&&!f.frozen&&f.time!==c.lastUsed&&now()-f.time<=cfg.maxFrameAge){c.lastUsed=f.time;await procesar(c,f);}}
  await sleep(1);}}
// Resumen cada 2 s (en vez de una linea por imagen): con esto se ve si alcanza para seguir en vivo.
async function reportLoop(){while(!stopped){await sleep(REPORTE_CADA*1000);const med=a=>a.length?Math.round(1000*a.sort((x,y)=>x-y)[a.length>>1]):null;
 const g=gimbalCam?.observation;console.log(JSON.stringify({detecciones_por_s:+(stats.det.length/REPORTE_CADA).toFixed(1),ms_deteccion:med(stats.det),ms_retraso:med(stats.edad),
  gimbal:stats.kind,pelota:!!g?.visible,escena,puntajes:Object.fromEntries(cameras.map(c=>[c.id,Math.round(score(c.observation))])),modo:auto?'automático':'observación'}));
 stats.det=[];stats.edad=[];stats.kind={};}}
console.log('TOKQI vivo: '+(auto?'cambios de OBS habilitados':'solo observación')+'; gimbal '+(gimbalEnabled?`habilitado (cámara "${gimbalCam?.id}") si lo activas en TOKQI`:'deshabilitado'));
try{await Promise.all([captureLoop(),sceneLoop(),gimbalLoop(),inferenceLoop(),reportLoop()]);}catch(e){console.error(e.message);stop();process.exitCode=1;}
