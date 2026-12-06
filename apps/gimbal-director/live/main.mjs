import {crearSeguridadLocal,saludoControl} from '../../seguridad-local.mjs';
import fs from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import net from 'node:net';
import http from 'node:http';
import WebSocket from 'ws';
import {crearDetector,rutaModelo} from './detector.mjs';
import {modelosDisponibles,guardarModelo} from './modelos_config.mjs';
import {crearSeguidor} from './prediccion.mjs';
import {FuenteMJPEG} from './fuente_mjpeg.mjs';
import {Publicador,paquete,estadoGimbal} from './publicar.mjs';
import {ZoomReceptor} from './zoom_receptor.mjs';
import {ejecutarInferencias,LatenciaOrden} from './flujo_live.mjs';
import {Director,BallTracker,observation,score} from './engine.mjs';
import {cortarEnPartido,camaraEnPartido} from '../../lanzador/obs-escenas.mjs';
import {EntradaCamaraFija,ReceptorCamaraFija,FusionCamaraFija} from './camara_fija.mjs';
import {CalibracionGimbal,modeloPrevio} from './calibracion_gimbal.mjs';
import {BarridoGimbal} from './barrido_gimbal.mjs';
import {prepararVista} from './lineas_cancha.mjs';
import {crearRutasCamaraFija} from './rutas_camara_fija.mjs';
import {aMetros,filtroCancha} from './filtro_pelota.mjs';
import {guardarModo,validarModo} from './modo_seguimiento.mjs';
const here=dirname(fileURLToPath(import.meta.url));
// --config otro.json para probar (ej. config.prueba.json con simular_obs.mjs)
const iCfg=process.argv.indexOf('--config');const archivoCfg=resolve(here,iCfg>0?process.argv[iCfg+1]:'config.json');const cfg=JSON.parse(await fs.readFile(archivoCfg,'utf8'));
// auto se puede cambiar desde la pagina del director (boton)
let auto=process.argv.includes('--auto');const gimbalEnabled=process.argv.includes('--gimbal');
const now=()=>performance.now()/1000,sleep=ms=>new Promise(r=>setTimeout(r,ms));
const GIMBAL_HZ=20,ESCENA_CADA=0.5,REPORTE_CADA=2;
class OBS {
 constructor(){this.pending=new Map();this.serial=0;}
 async connect(){this.ws=new WebSocket(cfg.obsUrl);await new Promise((ok,fail)=>{const timeout=setTimeout(()=>fail(Error('OBS no respondió')),10000);this.ws.on('error',e=>{clearTimeout(timeout);fail(e);});this.ws.on('close',()=>{for(const p of this.pending.values())p.reject(Error('OBS desconectado'));this.pending.clear();});this.ws.on('message',raw=>{try{const m=JSON.parse(raw.toString());if(m.op===0){const d={rpcVersion:1,eventSubscriptions:0};if(m.d.authentication){const a=m.d.authentication;const hash=s=>createHash('sha256').update(s).digest('base64');d.authentication=hash(hash((process.env.OBS_PASSWORD||'')+a.salt)+a.challenge);}this.ws.send(JSON.stringify({op:1,d}));}else if(m.op===2){clearTimeout(timeout);ok();}else if(m.op===7){const p=this.pending.get(m.d.requestId);if(p){this.pending.delete(m.d.requestId);m.d.requestStatus.result?p.resolve(m.d.responseData||{}):p.reject(Error(m.d.requestStatus.comment||'Error de OBS'));}}}catch(e){fail(e);}});});}
 request(type,data={}){return new Promise((resolve,reject)=>{const id=String(++this.serial);const timer=setTimeout(()=>{this.pending.delete(id);reject(Error('OBS: tiempo agotado '+type));},4000);this.pending.set(id,{resolve:x=>{clearTimeout(timer);resolve(x)},reject:e=>{clearTimeout(timer);reject(e)}});this.ws.send(JSON.stringify({op:6,d:{requestType:type,requestId:id,requestData:data}}));});}
}
const obs=new OBS();
// --modelo v4_nano --resolucion 448 (o v4_small/v3/v2). El panel guarda la eleccion para el siguiente inicio.
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const modelo=arg('--modelo',cfg.modelo);
let proximoModelo=null,guardandoModelo=false;
const det=await crearDetector({ruta:rutaModelo(here,{modelo:modelo||(/models[\\/]([^/\\]+)[\\/]/.exec(cfg.model||'')?.[1]),resolucion:arg('--resolucion',cfg.resolucion),fp16:process.argv.includes('--fp16')||cfg.fp16,porDefecto:cfg.model}),proveedor:arg('--proveedor',cfg.proveedor),clases:cfg.clases,hilos:cfg.hilos,concurrenciaSharp:cfg.concurrenciaSharp,hiloInferencia:cfg.hiloInferencia});
try{await obs.connect();}catch(e){obs.ws?.terminate();await det.session.release();throw e;}
const director=new Director(cfg.director),publicador=new Publicador(),latencia=new LatenciaOrden();
const cameras=cfg.cameras.map(c=>({...c,tracker:new BallTracker(),latest:null,lastUsed:-1,observation:null,hash:null,unchangedSince:now(),visto:0,fuente:c.url?new FuenteMJPEG(c.url):null}));
console.log(JSON.stringify({modelo:det.ruta,proveedor:det.proveedor,entrada:[det.W,det.H],clases:det.clases}));
// la camara del gimbal ("gimbal": true en config.json, o la de id "central") tiene prioridad en la deteccion
const gimbalCam=cameras.find(c=>c.gimbal)||cameras.find(c=>c.id==='central');
const seguidor=await crearSeguidor(cfg);
const zoomReceptor=gimbalCam?.url?new ZoomReceptor(gimbalCam.url,seguidor):null;
// ---- Camara fija (pelota en metros desde el iPhone alto) + calibracion del gimbal metros -> pan/tilt ----
// config.json "camaraFija": {activa, cancha, largo, ancho, posicionGimbal:{x_m,y_m,altura_m}, hfov, calibracion (de la
// camara fija, para CUADROS por USB), latencia, edadMax, fusion:{...}, barrido:{...}}. Ver tareas/ENTREGA_GIMBAL_FIJA.md.
const cfgFija=cfg.camaraFija||{},dimCancha={largo:cfgFija.largo??28,ancho:cfgFija.ancho??15};
const entradaFija=new EntradaCamaraFija({...cfgFija,dimensiones:dimCancha}),receptorFija=new ReceptorCamaraFija({entrada:entradaFija,calibracion:cfgFija.calibracion});
const calibracion=new CalibracionGimbal({archivo:resolve(here,cfgFija.archivoCalibracion||'calibracion_gimbal.json'),cancha:cfgFija.cancha||'cerritos',dimensiones:dimCancha,posicion:cfgFija.posicionGimbal});
if(await calibracion.cargar())console.log('Calibracion del gimbal cargada ('+calibracion.cancha+', '+calibracion.modelo.tipo+', '+calibracion.fecha+'). Si el gimbal no partio en la misma pose: "Reanclar".');
const fusion=new FusionCamaraFija({entrada:entradaFija,calibracion,...(cfgFija.fusion||{})});
if(cfgFija.activa!==false)seguidor.usarCamaraFija?.(T=>fusion.en(T));
// Modo suave: descarta pelotas fuera de la cancha si hay calibracion del gimbal (sin calibracion no filtra)
seguidor.usarFiltroCancha?.(filtroCancha((wx,wy)=>calibracion.modelo?aMetros(calibracion.modelo,wx-fusion.deriva.x,wy-fusion.deriva.y):undefined,{...dimCancha,margen:cfgFija.margenCancha??3}));
const barrido=new BarridoGimbal({campoPan:seguidor.c?.campoPan??0.8,campoTilt:seguidor.c?.campoTilt??0.8,...(cfgFija.barrido||{})});
let procesandoVista=false;
const giroAhora=()=>{const t=now(),g=seguidor.giroEn?.(t)??{ox:0,oy:0};return {...g,escala:(seguidor.zoomNormal||2)/(seguidor.zoom||2)};};
async function iniciarBarrido(){if(!gimbalEnabled||!bridgeReady)throw Error('El puente del gimbal no esta conectado (iniciar con --gimbal y activar en TOKQI)');
 if(!seguidor.giroEn)throw Error('La calibracion necesita el seguidor con prediccion');if(barrido.activo())throw Error('Ya hay un barrido en curso');
 barrido.iniciar(giroAhora(),now());console.log('Calibracion automatica: barrido iniciado');}
// prior del ajuste: posicion y foco de la calibracion anterior (o de config) y el centro de la cancha en la pose inicial
function previoBarrido(){const b=calibracion.modelo?.tipo==='angulos'?calibracion.modelo.p:null,o=barrido.origen;
 return modeloPrevio({posicion:b?{x_m:b.cx,y_m:b.cy,altura_m:b.h}:cfgFija.posicionGimbal,cancha:dimCancha,w0:{x:0.5+o.x,y:0.5+o.y},hfov:cfgFija.hfov??1.2,kx:b?.kx,ky:b?.ky});}
// en cada vuelta del lazo del gimbal: foto quieta para el barrido y ajuste final en otro hilo
function atenderBarrido(){const pv=barrido.pideVista,f=gimbalCam?.latest;
 if(pv&&!procesandoVista&&f&&f.time>=pv.desde+0.15){procesandoVista=true;const i=pv.i;
  prepararVista(f.image,{wx:pv.wx,wy:pv.wy,escala:giroAhora().escala}).catch(()=>null).then(v=>{if(barrido.pideVista?.i===i)barrido.entregarVista(v,now());}).finally(()=>procesandoVista=false);}
 if(barrido.estado==='ajustando')barrido.ajustarEnHilo(previoBarrido()).then(async r=>{if(!r)return;console.log('Calibracion automatica: '+barrido.mensaje);
  if(r.ok){calibracion.ponerModelo(r.modelo,'barrido');fusion.deriva={x:0,y:0};await calibracion.guardar({calidad:barrido.resumen().calidad});}}).catch(e=>{barrido.estado='fallido';barrido.mensaje=e.message;});}
const rutasFija=crearRutasCamaraFija({entrada:entradaFija,receptor:receptorFija,fusion,calibracion,barrido,ahora:now,giro:giroAhora,iniciarBarrido,alCalibrar:()=>{fusion.deriva={x:0,y:0};}});
let ultimaOrden={pan:0,tilt:0};
let stopped=false,bridge=null,bridgeReady=false,lastBridgeAttempt=-100,escena=null,programa=null;
// "escenaPartido" (Cerritos, grabacion limpia): el programa normal es esa escena y la camara se elige DENTRO de ella.
// escena = camara visible dentro de "Partido" (sigue el juego aunque al aire haya Repeticion/VAR); programa = lo que sale al aire.
const PARTIDO=cfg.escenaPartido||null,escenasCam=cfg.cameras.map(c=>c.scene);
const req=(t,d)=>obs.request(t,d);
async function ponerCamara(k){if(PARTIDO){try{await cortarEnPartido(req,k.scene,escenasCam,{escena:PARTIDO});return;}catch(e){console.error('Partido: '+e.message+' (corte por escena de programa)');}}await obs.request('SetCurrentProgramScene',{sceneName:k.scene});programa=k.scene;}
const stats={det:[],edad:[],prep:[],cola:[],inferencia:[],kind:{},porCamara:{}};
function sendTarget(pan,tilt){if(bridgeReady)bridge.write(JSON.stringify({pan,tilt})+'\n');}
function connectBridge(){if(!gimbalEnabled||bridge||now()-lastBridgeAttempt<2)return;lastBridgeAttempt=now();bridge=net.createConnection({host:'127.0.0.1',port:cfg.puentePuerto||8766});bridge.on('connect',()=>{bridge.write(saludoControl());bridgeReady=true;});bridge.on('error',()=>{});bridge.on('close',()=>{bridgeReady=false;bridge=null;});}
function stop(){if(stopped)return;stopped=true;barrido.detener('Director detenido');sendTarget(0,0);seguidor.registrar?.(0,0,now());bridge?.end();for(const c of cameras)c.fuente?.cerrar();publicador.cerrar();panel.close();obs.ws.close();}
process.on('SIGINT',stop);process.on('SIGTERM',stop);
// MJPEG no se vuelve a comprimir ni se hashea. OBS queda como respaldo si no hay URL.
async function captura(c){
 if(c.fuente){const f=await c.fuente.siguiente(c.visto,1500);c.visto=f.n;if(c===gimbalCam)zoomReceptor?.actualizar(f);return {image:f.jpeg,time:f.t,epoch:f.epoch,n:f.n,zoom:f.zoom,zoomNormal:f.zoomNormal,frozen:false};}
 const t=now(),epoch=Date.now();
 const r=await obs.request('GetSourceScreenshot',{sourceName:c.source,imageFormat:'jpg',imageWidth:cfg.captureWidth||960,imageCompressionQuality:85});
 const image=Buffer.from(r.imageData.split(',').pop(),'base64');
 const hash=createHash('sha256').update(image).digest('hex');if(hash!==c.hash)c.unchangedSince=now();c.hash=hash;
 return {image,time:t,epoch,n:++c.visto,frozen:now()-c.unchangedSince>3};
}
// Cada receptor avanza por separado: una camara desconectada no frena las demas.
async function captureLoop(c){while(!stopped){try{c.latest=await captura(c);}catch(e){c.latest=null;if(!stopped)console.error(c.id+': '+e.message);}
 if(!c.fuente)await sleep(cfg.captureIntervalMs||120);}}
// Escena al aire: se consulta en segundo plano, no en cada deteccion.
async function sceneLoop(){while(!stopped){try{programa=(await obs.request('GetCurrentProgramScene')).currentProgramSceneName;let cam=null;if(PARTIDO)try{cam=await camaraEnPartido(req,escenasCam,{escena:PARTIDO});}catch{}escena=cam&&(programa===PARTIDO||!escenasCam.includes(programa))?cam:programa;}catch{}await sleep(ESCENA_CADA*1000);}}
// Giro del gimbal a ritmo fijo (20 por segundo), entre detecciones: suave, adelantado y con limite de aceleracion.
async function gimbalLoop(){let siguiente=now();while(!stopped){connectBridge();const fuera=programa!==null&&programa!==PARTIDO&&!cameras.some(k=>k.scene===programa);
 let r=fuera?{pan:0,tilt:0,kind:'pausado'}:seguidor.step(now());
 // calibracion automatica: el barrido manda (el seguidor sigue contando el giro con las ordenes enviadas)
 if(barrido.activo()){if(fuera)seguidor.step(now());if(!bridgeReady)barrido.detener('Seguridad: se desconecto el puente del gimbal');const o=barrido.step(now(),seguidor.giroEn(now()));r={pan:+o.pan.toFixed(3),tilt:+o.tilt.toFixed(3),kind:'calibrando'};seguidor.estado='calibrando';seguidor.fase='CALIBRANDO';}
 atenderBarrido();fusion.actualizar(seguidor);sendTarget(r.pan,r.tilt);ultimaOrden={pan:bridgeReady?r.pan:0,tilt:bridgeReady?r.tilt:0};seguidor.registrar?.(ultimaOrden.pan,ultimaOrden.tilt,now());if(bridgeReady&&!fuera){latencia.registrar(now(),cfg.maxFrameAge);zoomReceptor?.ordenar(now());}if(gimbalCam)publicador.ordenar(gimbalCam.id,seguidor,ultimaOrden,now());stats.kind[r.kind]=(stats.kind[r.kind]||0)+1;siguiente=Math.max(siguiente+1/GIMBAL_HZ,now());await sleep(Math.max(0,(siguiente-now())*1000));}}
async function procesar(c,f,detections){
 const t=now();const fresh=t-f.time<=cfg.maxFrameAge;
 const ball=fresh?c.tracker.update(detections.balls,f.time):null;
 c.observation=observation(c.id,{ball,players:detections.players},c.roi||{x:0,y:0,w:1,h:1},f.time);
 // para la pagina del director: la imagen analizada y lo que se vio en ella
 c.vista={jpeg:f.image,t:f.time,balon:ball?{x:ball.x,y:ball.y}:null,candidatos:detections.balls.map(b=>b.box),personas:detections.players.map(p=>p.box)};
 if(c===gimbalCam&&fresh){seguidor.observe(ball,detections.players,f.time,detections.balls,f.zoom,f.zoomNormal);latencia.observar(f);}
 publicador.publicar(paquete({camara:c.id,f:{...f,t:f.time},d:detections,seguidor:c===gimbalCam?seguidor:null,orden:c===gimbalCam?ultimaOrden:null,ahora:t}));
 stats.porCamara[c.id]=(stats.porCamara[c.id]||0)+1;
 stats.det.push((detections.msPrep+detections.msInferencia)/1000);stats.edad.push(t-f.time);
 stats.prep.push(detections.msPrep/1000);stats.cola.push((detections.msCola??0)/1000);stats.inferencia.push(detections.msInferencia/1000);
 const current=cameras.find(k=>k.scene===escena);if(!current)return;
 director.sync(current.id,t);const samples=cameras.map(k=>k.observation).filter(Boolean);
 const allFresh=cameras.every(k=>k.observation&&t-k.observation.time<=cfg.director.maxAge);
 const decision=allFresh?director.update(samples,t):null;
 if(decision){const target=cameras.find(k=>k.id===decision.id);if(auto){await ponerCamara(target);escena=target.scene;director.sync(target.id,now());}
  historial.unshift({hora:new Date().toLocaleTimeString('es-CL'),escena:target.scene,motivo:decision.reason,aplicado:auto,puntaje:Math.round(decision.score)});historial.length=Math.min(historial.length,30);
  console.log(JSON.stringify({time:+t.toFixed(2),change:target.scene,reason:decision.reason,applied:auto}));}
}
const inferenceLoop=()=>ejecutarInferencias({det,camaras:cameras,gimbal:gimbalCam,cfg:{maxAge:cfg.director?.maxAge??.65,maxFrameAge:cfg.maxFrameAge??.65},procesar,seguir:()=>!stopped,alError:(c,e)=>console.error(c.id+': '+e.message)});
// Resumen cada 2 s (en vez de una linea por imagen): con esto se ve si alcanza para seguir en vivo.
async function reportLoop(){while(!stopped){await sleep(REPORTE_CADA*1000);const med=a=>a.length?Math.round(1000*a.sort((x,y)=>x-y)[a.length>>1]):null;
 const g=gimbalCam?.observation;const medida=latencia.resumen();ultimoReporte={detecciones_por_s:+(stats.det.length/REPORTE_CADA).toFixed(1),ms_retraso:med([...stats.edad]),latencia_cuadro_a_orden_ms:medida.mediana_ms,latencia_orden:medida,detecciones_por_camara:Object.fromEntries(cameras.map(c=>[c.id,+( (stats.porCamara[c.id]||0)/REPORTE_CADA).toFixed(1)]))};console.log(JSON.stringify({detecciones_por_s:+(stats.det.length/REPORTE_CADA).toFixed(1),ms_deteccion:med(stats.det),ms_retraso:med(stats.edad),
  ms_preparar:med(stats.prep),ms_cola_preparada:med(stats.cola),ms_inferencia:med(stats.inferencia),latencia_cuadro_a_orden_ms:medida.mediana_ms,latencia_orden:medida,detecciones_por_camara:ultimoReporte.detecciones_por_camara,gimbal:stats.kind,pelota:!!g?.visible,escena,puntajes:Object.fromEntries(cameras.map(c=>[c.id,Math.round(score(c.observation))])),modo:auto?'automático':'observación'}));
 stats.det=[];stats.edad=[];stats.prep=[];stats.cola=[];stats.inferencia=[];stats.kind={};stats.porCamara={};}}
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
<header><h1>DIRECTOR DE CÁMARAS</h1><span class="k" id="info"></span><span class="k2">Teclado: 1, 2 = poner al aire · A = automático</span><span id="modo"></span></header>
<div style="padding:8px 18px"><label>Modelo <select id="modelo"></select></label> <button onclick="elegirModelo()">Guardar para el próximo inicio</button> <span id="modeloEstado" role="status"></span></div>
<div style="padding:0 18px 8px;display:flex;flex-wrap:wrap;gap:8px;align-items:center"><span class="k">CÁMARA FIJA · GIMBAL</span><span id="fijaEstado" class="k2"></span>
<label>Punto <select id="calPunto"></select></label><button onclick="cal('punto?nombre='+encodeURIComponent(document.getElementById('calPunto').value))">Guardar punto (centro de la imagen)</button>
<button onclick="cal('ajustar')">Ajustar y guardar</button><button onclick="cal('borrar')">Borrar puntos</button><button onclick="cal('reanclar?nombre=centro')">Reanclar (mirando el centro)</button>
<button onclick="cal('barrido')">Calibrar automático</button><button onclick="cal('detener')" style="background:#9B4545;color:#fff">DETENER</button><span id="calMsg" role="status"></span></div><main id="cams"></main>
<div id="log"><div class="k">CORTES (el más nuevo arriba)</div><div id="cortes"></div></div>
<script>
async function modo(v){await fetch('/modo?auto='+v,{method:'POST',headers:{'X-Cerritos':'1'}});}
async function cortar(id){await fetch('/cortar?id='+encodeURIComponent(id),{method:'POST',headers:{'X-Cerritos':'1'}});}
async function cargarModelos(){try{const datos=await(await fetch('/modelos')).json(),s=document.getElementById('modelo');
 for(const m of datos){const o=document.createElement('option');o.value=m.id;o.textContent=m.modelo+' · '+m.resolucion+' · '+(m.fp16?'fp16':'fp32');s.append(o);}
}catch{document.getElementById('modeloEstado').textContent='No se pudieron leer los modelos';}}
async function elegirModelo(){try{const r=await fetch('/modelo?id='+encodeURIComponent(document.getElementById('modelo').value),{method:'POST',headers:{'X-Cerritos':'1'}}),d=await r.json();
 if(!r.ok)throw Error(d.error);document.getElementById('modeloEstado').textContent=d.mensaje;
}catch(e){document.getElementById('modeloEstado').textContent=e.message;}}
cargarModelos();let modeloInicializado=false;
async function cal(a){const m=document.getElementById('calMsg');try{const r=await fetch('/calibracion_gimbal/'+a,{method:'POST',headers:{'X-Cerritos':'1'}}),d=await r.json();m.textContent=d.error||d.mensaje||(d.barrido&&d.barrido.mensaje)||'Listo';}catch(e){m.textContent=e.message;}}
(async()=>{try{const d=await(await fetch('/calibracion_gimbal')).json(),s=document.getElementById('calPunto');for(const n of Object.keys(d.conocidos)){const o=document.createElement('option');o.value=n;o.textContent=n.replaceAll('_',' ');s.append(o);}}catch{}})();
let ultimo=null;onkeydown=e=>{if(!ultimo)return;if(/^[1-9]$/.test(e.key)){const k=ultimo.camaras[+e.key-1];if(k)cortar(k.id);}if(e.key==='a'||e.key==='A')modo(!ultimo.auto);if((e.key==='v'||e.key==='V')&&parent!==window)parent.postMessage({tipo:'var'},'*');};
addEventListener('message',e=>{const d=e.data;if(d&&d.tipo==='tecla'&&d.evento==='keydown')onkeydown({key:d.key});});
async function tick(){try{const e=await (await fetch('/estado')).json();ultimo=e;
 document.getElementById('info').textContent='AL AIRE: '+(e.escena||'?')+'  ·  '+e.det+' detecciones/s  ·  retraso '+e.retraso+' ms';
 const cf=e.camara_fija||{},cg=e.calibracion_gimbal||{},br=cg.barrido||{};
 document.getElementById('fijaEstado').textContent='gimbal '+(e.gimbal.calibrando?'CALIBRANDO':e.gimbal.estado)+' · cámara fija '+(!cf.conectada?'sin datos':cf.visible?'pelota '+cf.x_m+', '+cf.y_m+' m':'sin pelota')+
  ' · calibración '+(cg.modelo?cg.modelo+' ('+cg.puntos+' puntos, '+cg.origen+')':'falta ('+cg.puntos+' puntos)')+' · barrido '+br.estado+(br.puntos&&br.estado!=='inactivo'?' '+br.punto+'/'+br.puntos:'')+(br.mensaje?': '+br.mensaje:'');
 if(!modeloInicializado&&document.getElementById('modelo').options.length){const s=document.getElementById('modelo');for(const o of s.options){if(o.value===e.modelo.id)s.value=o.value;}modeloInicializado=true;}
 if(!e.modelo.requiere_reinicio)document.getElementById('modeloEstado').textContent='En uso: '+e.modelo.nombre;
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
 return {escena,programa,escenaPartido:PARTIDO,auto,modelo:{id:modelosDisponibles(here).find(m=>m.ruta===det.ruta)?.id,nombre:det.ruta.split(/[\\/]/).slice(-2).join('/'),proximo:proximoModelo,requiere_reinicio:!!proximoModelo},det:ultimoReporte.detecciones_por_s??0,retraso:ultimoReporte.ms_retraso??0,historial,latencia_cuadro_a_orden_ms:ultimoReporte.latencia_cuadro_a_orden_ms??null,latencia_orden:ultimoReporte.latencia_orden,detecciones_por_camara:ultimoReporte.detecciones_por_camara,gimbal:{...estadoGimbal(seguidor,ultimaOrden),habilitado:gimbalEnabled,conectado:bridgeReady,camara:gimbalCam?.id,orden:ultimaOrden,error_zoom:zoomReceptor?.error,calibrando:barrido.activo()},
  camara_fija:{...entradaFija.estado(t),activa:cfgFija.activa!==false,...fusion.estado()},calibracion_gimbal:{cancha:calibracion.cancha,modelo:calibracion.modelo?calibracion.modelo.tipo:null,rms:calibracion.modelo?.rms??null,puntos:calibracion.puntos.length,fecha:calibracion.fecha,origen:calibracion.origen,barrido:barrido.resumen()},
  camaras:cameras.map((k,i)=>({id:k.id,tecla:i+1,escena:k.scene,alAire:k===actual,retador:director.challenger===k.id,puntaje:Math.round(score(k.observation)),
   pelota:!!k.observation?.visible,jugadores:k.observation?.players||0,edad:k.vista?Math.round((t-k.vista.t)*1000):null,
   balon:k.vista?.balon,candidatos:k.vista?.candidatos,personas:k.vista?.personas}))};}
const seguridadPanel=crearSeguridadLocal();
const panel=http.createServer((q,r)=>{
 if(!seguridadPanel(q,r,{pagina:true}))return;
 if(publicador.atender(q,r))return;
 if(rutasFija(q,r))return;
 if(q.method==='GET'&&q.url==='/modelos'){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(modelosDisponibles(here)));}
 if(q.method==='POST'&&q.url.startsWith('/modelo?')){
  if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  if(guardandoModelo){r.writeHead(409);return r.end(JSON.stringify({error:'Ya se esta guardando otro modelo'}));}
  guardandoModelo=true;
  guardarModelo(archivoCfg,here,new URL(q.url,'http://x').searchParams.get('id')).then(m=>{
   proximoModelo=m;r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify({mensaje:'Guardado. Reinicia el director para usar '+m.modelo+'. Las opciones --modelo/--resolucion prevalecen.'}));
  }).catch(e=>{r.writeHead(400,{'Content-Type':'application/json'});r.end(JSON.stringify({error:e.message}));}).finally(()=>guardandoModelo=false);return;
 }
 // modo del seguimiento, en vivo: POST /seguimiento/modo?m=preciso|suave (se guarda en config.json)
 if(q.method==='POST'&&q.url.startsWith('/seguimiento/modo')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const m=new URL(q.url,'http://x').searchParams.get('m');
  try{validarModo(m);if(!seguidor.setModo)throw Error('El seguidor viejo no tiene modos');seguidor.setModo(m);}catch(e){r.writeHead(400,{'Content-Type':'application/json'});return r.end(JSON.stringify({error:e.message}));}
  console.log('Seguimiento: modo '+m);guardarModo(archivoCfg,m).catch(e=>console.error('No se pudo guardar el modo: '+e.message));
  r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({modo:m}));}
 if(q.url.startsWith('/estado')){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(estadoPanel()));}
 if(q.url.startsWith('/foto/')){const id=decodeURIComponent(q.url.slice(6).split('.jpg')[0]);const k=cameras.find(c=>c.id===id);
  if(!k?.vista){r.writeHead(404);return r.end();}r.writeHead(200,{'Content-Type':'image/jpeg'});return r.end(k.vista.jpeg);}
 if(q.method==='POST'&&q.url.startsWith('/cortar')){
  if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const k=cameras.find(c=>c.id===new URL(q.url,'http://x').searchParams.get('id'));if(!k){r.writeHead(404);return r.end();}
  ponerCamara(k).then(()=>{escena=k.scene;director.sync(k.id,now());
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
try{await Promise.all([...cameras.map(captureLoop),sceneLoop(),gimbalLoop(),inferenceLoop(),reportLoop()]);}catch(e){console.error(e.message);stop();process.exitCode=1;}finally{stop();process.off('SIGINT',stop);process.off('SIGTERM',stop);await det.session.release();}
