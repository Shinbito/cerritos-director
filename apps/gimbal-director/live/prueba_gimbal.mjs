// Gimbal de PRUEBA (sin gimbal real): toma la imagen de un iPhone (receptor recibir_iphone.py), detecta pelota y
// jugadores con el mismo detector y Seguidor del modo en vivo, y muestra en el navegador hacia donde giraria el gimbal.
// Ademas trae el panel de GRABACION de los iPhones (cada uno graba su copia 1080p 60 fps en Fotos).
// Uso: node prueba_gimbal.mjs [--fuente http://127.0.0.1:8090] [--camaras 8090,8091] [--puerto 8095]
//      y abrir http://127.0.0.1:8095/   (Windows y Mac)
import {alCerrar} from './cierre.mjs';
import {crearSeguridadLocal,cabecerasControl,saludoControl} from '../../seguridad-local.mjs';
import fs from 'node:fs/promises';import http from 'node:http';import net from 'node:net';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import {BallTracker} from './engine.mjs';
import {crearDetector,rutaModelo,cicloCanalizado} from './detector.mjs';import {validarModo} from './modo_seguimiento.mjs';import {crearSeguidor} from './prediccion.mjs';
import {FuenteMJPEG} from './fuente_mjpeg.mjs';import {Publicador,paquete,estadoGimbal as telemetriaGimbal} from './publicar.mjs';
import {ZoomReceptor} from './zoom_receptor.mjs';
const here=dirname(fileURLToPath(import.meta.url));const cfg=JSON.parse(await fs.readFile(resolve(here,'config.json'),'utf8'));
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
let FUENTE=arg('--fuente','http://127.0.0.1:8090'),PUERTO=+arg('--puerto','8095');
const CAMARAS=arg('--camaras','8090,8091').split(',').map(p=>+p).filter(Boolean);
// Panel de grabacion: habla con cada receptor (recibir_iphone.py) desde este servidor.
async function estadoCamaras(){return Promise.all(CAMARAS.map(async (p,i)=>{try{const r=await fetch(`http://127.0.0.1:${p}/estado`,{signal:AbortSignal.timeout(1500)});
 return {puerto:p,nombre:'iPhone '+(i+1),...await r.json()};}catch{return {puerto:p,nombre:'iPhone '+(i+1),conectado:false,grabando:false,fps:0,estado:'receptor apagado'};}}));}
async function ordenar(orden,puertos){return Promise.all(puertos.map(async p=>{try{const r=await fetch(`http://127.0.0.1:${p}/${orden}`,{method:'POST',headers:{...cabecerasControl(),'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});
 return {puerto:p,...await r.json()};}catch(e){return {puerto:p,ok:false,error:e.message};}}));}
// Modelo: --modelo v3 (dia, por defecto) o --modelo v2 (noche). Medido 01-11 en imagenes nunca vistas (mAP50-95):
// v3 dia 0.75 / noche 0.52; v2 dia 0.43 / noche 0.59; v1 0.25 / 0.26 (el de GPT, descartado).
// --resolucion 448 (o "resolucion" en config.json) usa la exportacion mas liviana (Scripts/exportar_onnx.py); --fp16 su
// version fp16. --proveedor coreml|coreml-gpu|dml|cpu. Ver OPTIMIZACION_MAC.md.
const det=await crearDetector({ruta:rutaModelo(here,{modelo:arg('--modelo',null),resolucion:arg('--resolucion',cfg.resolucion),fp16:process.argv.includes('--fp16')||cfg.fp16,porDefecto:cfg.model}),
 proveedor:arg('--proveedor',cfg.proveedor),hilos:cfg.hilos||6,clases:cfg.clases});
console.log(`Detector: ${det.ruta} · ${det.W}x${det.H} · ${det.proveedor} · clases ${det.clases.origen} (balon ${det.clases.balon}, personas ${det.clases.personas})`);
const now=()=>performance.now()/1000;
// Seguidor con prediccion (prediccion.mjs); "prediccion": false en config.json vuelve al Seguidor viejo
// --modo preciso|suave (lo pasa el lanzador); se cambia en vivo con POST /seguimiento/modo?m=...
if(arg('--modo',null)&&cfg.prediccion!==false)cfg.prediccion={...(cfg.prediccion||{}),modo:validarModo(arg('--modo'))};
let tracker=new BallTracker(),seguidor=await crearSeguidor(cfg);
let zoomReceptor=new ZoomReceptor(FUENTE,seguidor);
let estado={pan:0,tilt:0,kind:'quieto',ms:0,fps:0,balon:null,personas:[],objetivo:null},ultimaFoto=null,cuenta=0;
// Entrada: MJPEG continuo del receptor (siempre el ultimo cuadro); /foto.jpg solo si el stream no responde
let fuente=new FuenteMJPEG(FUENTE),visto=0,pendienteOrden=null;const latencias=[];
const publicador=new Publicador();
async function capturar(){try{const f=await fuente.siguiente(visto,1500);visto=f.n;zoomReceptor.actualizar(f);return f;}
 catch{const t=now(),epoch=Date.now();const r=await fetch(FUENTE+'/foto.jpg',{signal:AbortSignal.timeout(2000)});if(!r.ok)throw Error('sin imagen ('+r.status+')');return {jpeg:Buffer.from(await r.arrayBuffer()),t,epoch};}}
// Deteccion canalizada: mientras el modelo procesa una imagen se trae y prepara la siguiente
async function cicloDeteccion(){await cicloCanalizado(det,capturar,
 async(f,d)=>{const balon=tracker.update(d.balls,f.t);seguidor.observe(balon,d.players,f.t,d.balls,f.zoom,f.zoomNormal);pendienteOrden=f.t;
  ultimaFoto=f.jpeg;cuenta++;Object.assign(estado,{ms:Math.round((now()-f.t)*1000),msInferencia:Math.round(d.msInferencia),balon,personas:d.players.map(p=>({x:p.x,y:p.cy,w:p.w,h:p.h}))});
  publicador.publicar(paquete({camara:FUENTE.split(':').pop(),f,d,seguidor,orden:estado.orden,ahora:now()}));},
 {alError:e=>{estado.error=e.message;}});}
// latencia de punta a punta: cuadro recibido -> primera orden al gimbal calculada con esa deteccion
setInterval(()=>{if(!latencias.length)return;const s=[...latencias].sort((a,b)=>a-b);estado.latencia_ms=Math.round(s[s.length>>1]);
 console.log(JSON.stringify({detecciones_por_s:estado.fps,ms_inferencia:estado.msInferencia,latencia_cuadro_a_orden_ms:estado.latencia_ms,p90:Math.round(s[Math.floor(s.length*.9)]),fps_receptor:fuente.fps,sigue:estado.kind}));latencias.length=0;},5000);
// ---- Control del gimbal real: puente en 127.0.0.1:8766 (Windows: windows/gimbal_ble.py; Mac: app TOKQI) ----
let puente=null,puenteListo=false,intentoPuente=-9,seguirAuto=false,manual={pan:0,tilt:0,t:-9};
function conectarPuente(){if(puente||now()-intentoPuente<2)return;intentoPuente=now();puente=net.createConnection({host:'127.0.0.1',port:8766});
 puente.on('connect',()=>{puente.write(saludoControl());puenteListo=true;});puente.on('error',()=>{});puente.on('close',()=>{puenteListo=false;puente=null;});}
// Al cerrar, el gimbal queda quieto
alCerrar(matarse=>{seguirAuto=false;manual.t=-9;if(puenteListo)puente.write(JSON.stringify({pan:0,tilt:0})+'\n');setTimeout(matarse,150);});
async function estadoGimbal(){try{return await (await fetch('http://127.0.0.1:8767/estado',{headers:cabecerasControl(),signal:AbortSignal.timeout(800)})).json();}
 catch{return {bluetooth:puenteListo?'conectado al control (Mac/TOKQI)':'control del gimbal apagado',listo:puenteListo};}}
// el giro se calcula 20 veces por segundo, igual que con el gimbal real
setInterval(()=>{conectarPuente();const g=seguidor.step(now());
 // manual manda mientras se mantenga apretado (la pagina repite cada 100 ms); si no, el automatico si esta activo
 const man=now()-manual.t<0.35;const orden=man?{pan:manual.pan,tilt:manual.tilt}:seguirAuto?{pan:g.pan,tilt:g.tilt}:{pan:0,tilt:0};
 if(puenteListo)puente.write(JSON.stringify(orden)+'\n');estado.control=man?'manual':seguirAuto?'automático':'quieto';estado.seguirAuto=seguirAuto;estado.orden=orden;
 // el seguidor descuenta el giro que de verdad se mando (manual incluido; nada si el puente esta apagado)
 seguidor.registrar?.(puenteListo?orden.pan:0,puenteListo?orden.tilt:0,now());if(pendienteOrden!==null){latencias.push((now()-pendienteOrden)*1000);pendienteOrden=null;}
 const enviada={pan:puenteListo?orden.pan:0,tilt:puenteListo?orden.tilt:0};estado.gimbal=telemetriaGimbal(seguidor,enviada);
 publicador.ordenar(FUENTE.split(':').pop(),seguidor,enviada,now());if(puenteListo&&seguirAuto&&!man)zoomReceptor.ordenar(now());
 Object.assign(estado,g,{zona:{dz:seguidor.c.deadzone,ty:seguidor.c.tiltTarget},objetivo:seguidor.target,error:estado.error&&cuenta?null:estado.error});},50);
setInterval(()=>{estado.fps=cuenta;cuenta=0;},1000);
const PAGINA=`<!doctype html><html lang="es"><meta charset="utf-8"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Space+Mono:wght@400;700&family=Arimo:wght@400;600;700&display=swap" rel="stylesheet"><title>Cerritos Gimbal</title>
<style>
:root{--pro-bg:#111315;--pro-surface:#1F2328;--pro-surface-alt:#181B1F;--pro-border:#3A4047;--pro-divider:#292E34;--pro-text:#F7F5EF;
 --pro-text-secondary:#D9D9D4;--pro-text-muted:#8D9295;--pro-gold-300:#D2B273;--pro-gold-500:#B08A2E;--pro-success:#39705A;--pro-danger:#9B4545}
body{background:var(--pro-bg)!important;color:var(--pro-text-secondary)!important;font-family:"Helvetica Neue",Helvetica,Arimo,Arial,sans-serif!important}
h1{font-family:'Barlow Condensed',Arimo,sans-serif!important;font-weight:800!important;text-transform:uppercase;letter-spacing:.01em;color:var(--pro-text)!important}
h3,.k,.tag,.lbl{font-family:'Space Mono',monospace!important;font-weight:700;letter-spacing:.14em!important;text-transform:uppercase}
h3,.k,.lbl{color:var(--pro-gold-300)!important}
button{font-family:Arimo,Arial,sans-serif!important;font-weight:700!important;border-radius:8px!important;transition:filter .15s}button:hover:not(:disabled){filter:brightness(1.12)}
header{background:var(--pro-surface)!important;border-bottom:1px solid var(--pro-border)!important}
#i{font-family:"Space Mono",monospace!important;color:var(--pro-text-muted)}#f{font-family:"Barlow Condensed"!important}
body{margin:0;background:#111315;color:#F7F5EF;font:16px Arial;height:100vh;display:flex;flex-direction:column;overflow:hidden}#w{position:relative;flex:1;min-height:0;display:flex;justify-content:center;align-items:center;background:#000}
canvas{display:block;max-width:100%;max-height:100%;width:auto;height:auto}#f{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);font:bold 90px Arial;color:#D2B273;text-shadow:0 0 18px #000}
#i{padding:10px 16px;font:15px monospace;background:#1F2328}
#g{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px 16px;background:#181B1F;border-top:1px solid #3A4047}
#g h3{margin:0 12px 0 0;font:700 13px monospace;letter-spacing:.12em;color:#D2B273}.cam{display:flex;gap:8px;align-items:center;background:#1F2328;border:1px solid #3A4047;border-radius:10px;padding:6px 10px}
button{font:600 14px Arial;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;background:#B08A2E;color:#111315}button.parar{background:#9B4545;color:#F7F5EF}button:disabled{opacity:.4;cursor:default}
.rec{color:#ff453a;font-weight:700}
#ctl{display:flex;flex-wrap:wrap;gap:18px;align-items:center;padding:12px 16px;background:#1F2328;border-top:1px solid #3A4047}#ctl h3{margin:0;font:700 13px monospace;letter-spacing:.12em;color:#D2B273}
.pad{display:grid;grid-template-columns:repeat(3,52px);gap:6px}.pad button{height:46px;font-size:20px;background:#292E34;color:#F7F5EF}.pad button:active,.pad button.dn{background:#B08A2E;color:#111315}
#auto{font-size:13px}#auto.on{background:#39705A;color:#F7F5EF}.est{font:13px monospace;color:#8D9295}.ayuda{font-size:12px;color:#8D9295}</style><div id="w"><canvas id="c"></canvas><div id="f"></div></div><div id="i"></div>
<div id="ctl"><h3>GIMBAL</h3><span id="ble" class="est">…</span>
 <div class="pad"><span></span><button data-d="0,-1">▲</button><span></span><button data-d="-1,0">◀</button><button id="auto">AUTO</button><button data-d="1,0">▶</button><span></span><button data-d="0,1">▼</button><span></span></div>
 <label>Velocidad <input id="vel" type="range" min="0.1" max="1" step="0.05" value="0.5"></label><span class="ayuda">Teclado: flechas = mover · A = automático · 1, 2 = cambiar de cámara.</span></div>
<div id="g"><h3>GRABACIÓN EN LOS IPHONES</h3><span id="cams"></span><button onclick="orden('grabar')">● Grabar todos</button><button class="parar" onclick="orden('detener')">■ Detener todos</button></div>
<script>
async function orden(o,p){await fetch('/'+o+(p?'?p='+p:''),{method:'POST',headers:{'X-Cerritos':'1'}});camaras();}
async function camaras(){try{const l=await (await fetch('/camaras')).json();document.getElementById('cams').innerHTML='';
 for(const k of l){const d=document.createElement('span');d.className='cam';const t=document.createElement('span');
  t.textContent=k.nombre+': '+(!k.conectado?'sin imagen':k.grabando?'● GRABANDO':'listo')+(k.conectado?' · '+k.fps+' fps':'');if(k.grabando)t.className='rec';
  const b=document.createElement('button');b.textContent=k.grabando?'■ Detener':'● Grabar';if(k.grabando)b.className='parar';b.disabled=!k.conectado;
  b.onclick=()=>orden(k.grabando?'detener':'grabar',k.puerto);
  const v=document.createElement('button');v.textContent=k.activa?'◉ En el gimbal':'Ver en el gimbal';v.disabled=k.activa||!k.conectado;
  v.style.background=k.activa?'#39705A':'#292E34';v.style.color='#F7F5EF';
  v.onclick=async()=>{await fetch('/fuente?p='+k.puerto,{method:'POST',headers:{'X-Cerritos':'1'}});camaras();};d.append(t,v,b);document.getElementById('cams').append(d);}}catch(e){}}
camaras();setInterval(camaras,1000);
// control manual: mientras se mantiene apretado se repite la orden cada 100 ms (al soltar, el gimbal frena)
const vel=()=>+document.getElementById('vel').value;let dir=null;
async function mover(){if(!dir)return;await fetch('/mover?pan='+dir[0]*vel()+'&tilt='+dir[1]*vel(),{method:'POST',headers:{'X-Cerritos':'1'}});}
setInterval(mover,100);
document.querySelectorAll('.pad [data-d]').forEach(b=>{const d=b.dataset.d.split(',').map(Number);
 b.onpointerdown=e=>{dir=d;b.classList.add('dn');mover();};b.onpointerup=b.onpointerleave=()=>{dir=null;b.classList.remove('dn');};});
const teclas={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
// la flecha de la pantalla se ilumina mientras se mantiene la del teclado
const botonDe=k=>document.querySelector('.pad [data-d="'+teclas[k].join(',')+'"]');
onkeydown=async e=>{if(teclas[e.key]){if(!dir||dir!==teclas[e.key]){dir=teclas[e.key];mover();}botonDe(e.key)?.classList.add('dn');e.preventDefault();return;}
 if(/^[1-9]$/.test(e.key)){const l=await (await fetch('/camaras')).json();const k=l[+e.key-1];if(k)await fetch('/fuente?p='+k.puerto,{method:'POST',headers:{'X-Cerritos':'1'}});camaras();}
 if(e.key==='a'||e.key==='A')document.getElementById('auto').click();
 // V = VAR: lo saca la ventana principal de Cerritos
 if((e.key==='v'||e.key==='V')&&parent!==window)parent.postMessage({tipo:'var'},'*');};onkeyup=e=>{if(teclas[e.key]){dir=null;botonDe(e.key)?.classList.remove('dn');}};
// si la ventana pierde el foco con una flecha apretada, el gimbal frena
addEventListener('blur',()=>{dir=null;document.querySelectorAll('.pad .dn').forEach(b=>b.classList.remove('dn'));});
// teclas reenviadas por la ventana principal de Cerritos (cuando el foco esta afuera de este panel)
addEventListener('message',e=>{const d=e.data;if(!d||d.tipo!=='tecla')return;const ev={key:d.key,preventDefault(){}};
 if(d.evento==='keydown')onkeydown(ev);else onkeyup(ev);});
document.getElementById('auto').onclick=async()=>{const on=!document.getElementById('auto').classList.contains('on');
 await fetch('/seguir?on='+on,{method:'POST',headers:{'X-Cerritos':'1'}});};
setInterval(async()=>{try{const g=await (await fetch('/gimbal')).json();const e=await (await fetch('/estado')).json();
 document.getElementById('ble').textContent='Bluetooth: '+g.bluetooth+(g.gimbal?' ('+g.gimbal+')':'')+' · control: '+(e.control||'quieto');
 document.getElementById('auto').classList.toggle('on',!!e.seguirAuto);}catch(err){}},700);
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
const seguridadPanel=crearSeguridadLocal();
http.createServer(async (q,r)=>{if(!seguridadPanel(q,r,{pagina:true}))return;const json=(d,code=200)=>{r.writeHead(code,{'Content-Type':'application/json'});r.end(JSON.stringify(d));};
 if(q.url.startsWith('/camaras'))return json((await estadoCamaras()).map(k=>({...k,activa:FUENTE.endsWith(':'+k.puerto)})));
 if(q.url.startsWith('/gimbal'))return json(await estadoGimbal());
 if(q.method==='POST'&&q.url.startsWith('/fuente')){
  if(q.headers['x-cerritos']!=='1')return json({ok:false},403);
  const pu=+new URL(q.url,'http://x').searchParams.get('p');if(!CAMARAS.includes(pu))return json({ok:false},400);
  // camara nueva: se olvida la pelota y el objetivo de la anterior
  FUENTE='http://127.0.0.1:'+pu;fuente.cerrar();fuente=new FuenteMJPEG(FUENTE);visto=0;tracker=new BallTracker();seguidor=await crearSeguidor(cfg);zoomReceptor=new ZoomReceptor(FUENTE,seguidor);return json({ok:true,fuente:FUENTE});}
 if(q.method==='POST'&&/^\/(mover|seguir)/.test(q.url)){
  if(q.headers['x-cerritos']!=='1')return json({ok:false},403);
  const u=new URL(q.url,'http://x');const lim=v=>Math.max(-1,Math.min(1,+v||0));
  if(u.pathname==='/mover')manual={pan:lim(u.searchParams.get('pan')),tilt:lim(u.searchParams.get('tilt')),t:now()};
  else seguirAuto=u.searchParams.get('on')==='true';
  return json({ok:true,seguirAuto});}
 if(q.method==='POST'&&/^\/(grabar|detener)/.test(q.url)){
  // encabezado propio: otra pagina web no puede mandar ordenes
  if(q.headers['x-cerritos']!=='1')return json({ok:false},403);
  const u=new URL(q.url,'http://x');const p=+u.searchParams.get('p');return json(await ordenar(u.pathname.slice(1),p?[p]:CAMARAS));}
 if(publicador.atender(q,r))return;
 if(q.method==='POST'&&q.url.startsWith('/seguimiento/modo')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  try{const m=validarModo(new URL(q.url,'http://x').searchParams.get('m'));if(!seguidor.setModo)throw Error('El seguidor viejo no tiene modos');seguidor.setModo(m);cfg.prediccion={...(cfg.prediccion||{}),modo:m};return json({modo:m});}catch(e){return json({error:e.message},400);}}
 if(q.url.startsWith('/estado')){r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify(estado));}
 else if(q.url.startsWith('/foto.jpg')){if(!ultimaFoto){r.writeHead(503);return r.end();}r.writeHead(200,{'Content-Type':'image/jpeg'});r.end(ultimaFoto);}
 else{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(PAGINA);}}).listen(PUERTO,'127.0.0.1');
console.log(`Gimbal de prueba: imagen de ${FUENTE}. Abre http://127.0.0.1:${PUERTO}/  (Ctrl+C para salir)`);
cicloDeteccion();
