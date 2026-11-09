// Cerritos Cámara (PC): servidor de la app de escritorio (lo arranca main.cjs con el Node de Electron; también corre
// solo con `node servidor.mjs` y se abre en http://127.0.0.1:8089/).
//  - Arranca el receptor del iPhone (iphone-obs/windows-python/recibir_iphone.py) y, según la salida elegida, el
//    puente del gimbal: 'iphone' = el mismo receptor con --gimbal (órdenes por el cable USB, CCAM-GIMBAL.md) o
//    'ble' = gimbal_ble.py (Bluetooth del PC). Los dos escuchan órdenes en 127.0.0.1:8766 y dan estado en 8767.
//  - Detecta la pelota con el detector y el seguidor de siempre (gimbal-director/live: detector.mjs, prediccion.mjs
//    con modos Preciso y Suave) y manda la orden 20 veces por segundo. Modos: Suave, Preciso, Manual y Reposo.
//  - PARAR: POST 8767/detener (DETENER con prioridad en los dos puentes) y desde aquí solo se manda quieto.
//  - Seguridad: sin imagen nueva en 300 ms los modos automáticos mandan quieto; si este programa se cae, el puente
//    lo ve (socket cerrado) y manda quieto; si el receptor se cae, el iPhone frena solo a los 300 ms.
// Uso: node servidor.mjs [--puerto 8089] [--receptor 8090] [--gimbal-puertos 8766,8767] [--datos carpeta]
//      [--directo 127.0.0.1:23460 (iPhone simulado)] [--proveedor cpu|dml] [--modelo v3 (fuerza otro que Nano 2.0/Medium)]
//      [--resolucion 320]
//      [--sin-detector] [--python ruta]
import fs from 'node:fs';import http from 'node:http';import net from 'node:net';import {spawn,execFile} from 'node:child_process';
import {resolve,dirname,join} from 'node:path';import {fileURLToPath} from 'node:url';
import {AJUSTES_DEFECTO,validarAjustes,decidir,aplicarInversion,resumenGimbal,zonaSuave,permitido,corregirMando,acercar,
 ordenPrueba,stick,escalaDistinta,NOMBRE_DETECTOR} from './control.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const APPS=process.env.CERRITOS_APPS||resolve(here,'..');
const LIVE=join(APPS,'gimbal-director','live');
const {crearDetector,rutaModelo,cicloCanalizado}=await import(new URL('file:///'+join(LIVE,'detector.mjs').replace(/\\/g,'/')).href);
const {crearSeguidor}=await import(new URL('file:///'+join(LIVE,'prediccion.mjs').replace(/\\/g,'/')).href);
const {FuenteMJPEG}=await import(new URL('file:///'+join(LIVE,'fuente_mjpeg.mjs').replace(/\\/g,'/')).href);
const {BallTracker}=await import(new URL('file:///'+join(LIVE,'engine.mjs').replace(/\\/g,'/')).href);

const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0&&process.argv[i+1]!==undefined?process.argv[i+1]:d;};
const tiene=n=>process.argv.includes(n);
const PUERTO=+arg('--puerto',process.env.CERRITOS_CAMARA_PUERTO||8089);
const RP=+arg('--receptor',8090);
const [PO,PE]=arg('--gimbal-puertos','8766,8767').split(',').map(Number);
const DIRECTO=arg('--directo',null);
const DATOS=arg('--datos',join(here,'.local'));
const LOGO=[join(here,'build','icon.png')].find(f=>fs.existsSync(f));
const WIN=process.platform==='win32';
const now=()=>performance.now()/1000;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
fs.mkdirSync(DATOS,{recursive:true});

// ---------- ajustes (se guardan en DATOS/ajustes.json) ----------
const ARCH_AJUSTES=join(DATOS,'ajustes.json');
let ajustes=(()=>{try{return validarAjustes(JSON.parse(fs.readFileSync(ARCH_AJUSTES,'utf8')));}catch{return {...AJUSTES_DEFECTO};}})();
function guardarAjustes(){try{fs.writeFileSync(ARCH_AJUSTES+'.tmp',JSON.stringify(ajustes,null,1));fs.renameSync(ARCH_AJUSTES+'.tmp',ARCH_AJUSTES);}catch(e){console.error('no pude guardar ajustes: '+e.message);}}

// ---------- Python y procesos hijos ----------
function buscarPython(){const c=[arg('--python',null),process.env.CERRITOS_PYTHON,WIN&&'D:/futbol-bot/venv/Scripts/python.exe',
  WIN&&join(APPS,'..','venv','Scripts','python.exe')].filter(Boolean);
 return c.find(p=>fs.existsSync(p))||(WIN?'python':'python3');}
const PYTHON=buscarPython();
const PY_DIR=join(APPS,'iphone-obs','windows-python');
const RECEPTOR=join(PY_DIR,'recibir_iphone.py'),GIMBAL_BLE=join(APPS,'gimbal-director','windows','gimbal_ble.py');

class Hijo{
 // nombre visible, fn que da los argumentos (se leen al arrancar: cambian con los ajustes)
 constructor(nombre,args){this.nombre=nombre;this.args=args;this.p=null;this.log=[];this.activo=false;this.reinicios=0;this.desde=null;this.ultimoError=null;}
 anotar(t){for(const l of String(t).split(/\r?\n/))if(l.trim()){this.log.push(l.trim().slice(0,300));console.log(`[${this.nombre}] ${l.trim()}`);}
  if(this.log.length>40)this.log.splice(0,this.log.length-40);}
 iniciar(){this.activo=true;if(!this.p)this.lanzar();}
 lanzar(){if(!this.activo||this.p)return;const a=this.args();this.anotar('arranca: '+[PYTHON,...a].join(' '));
  const p=spawn(PYTHON,a,{cwd:PY_DIR,stdio:['ignore','pipe','pipe'],windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});
  this.p=p;this.desde=Date.now();p.stdout.on('data',d=>this.anotar(d));p.stderr.on('data',d=>{this.anotar(d);this.ultimoError=String(d).trim().split(/\r?\n/).pop().slice(0,200);});
  // si Python no existe, 'exit' puede no llegar nunca: se suelta el proceso y se reintenta igual que al terminar
  p.on('error',e=>{this.anotar('no arranca: '+e.message);this.ultimoError=e.message;
   if(this.p===p){this.p=null;if(this.activo){this.reinicios++;setTimeout(()=>this.lanzar(),3000);}}});
  p.on('exit',(c)=>{if(this.p===p)this.p=null;this.anotar(`terminó (código ${c})`);
   // se reinicia solo (p. ej. "no encuentro el iPhone": se vuelve a buscar en 3 s)
   if(this.activo){this.reinicios++;setTimeout(()=>this.lanzar(),3000);}});}
 async detener(){this.activo=false;const p=this.p;if(!p)return;const fin=new Promise(r=>p.once('exit',r));
  if(WIN)execFile('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true},()=>{});else p.kill('SIGTERM');
  await Promise.race([fin,sleep(3000)]);this.p=null;}
 async reiniciar(){await this.detener();this.activo=true;this.lanzar();}
 resumen(){return {nombre:this.nombre,corriendo:!!this.p,activo:this.activo,reinicios:this.reinicios,ultimoError:this.ultimoError,log:this.log.slice(-12)};}
}
const receptor=new Hijo('receptor iPhone',()=>['-u',RECEPTOR,'--puerto',String(RP),...(ajustes.udid?['--udid',ajustes.udid]:[]),
 ...(DIRECTO?['--directo',DIRECTO]:[]),...(ajustes.salida==='iphone'?['--gimbal','--gimbal-nombre',ajustes.gimbalNombre,'--gimbal-puertos',`${PO},${PE}`,
  // seguro de 300 ms también en el receptor (por defecto 0,65 s, el del Director): si esta app se cuelga sin cerrar
  // el socket, el gimbal frena a los 0,3 s y no a los 0,65 + 0,3 del iPhone
  '--gimbal-vence','0.3']:[])]);
// --vence 0.3: el seguro de 300 ms del iPhone también en el Bluetooth del PC; --escala: la de los ajustes
const ble=new Hijo('gimbal Bluetooth del PC',()=>['-u',GIMBAL_BLE,'--nombre',ajustes.gimbalNombre,'--puertos',`${PO},${PE}`,
 '--vence','0.3','--escala',`${ajustes.escalaPan},${ajustes.escalaTilt}`]);

const responde=async(url,ms=800)=>{try{const r=await fetch(url,{signal:AbortSignal.timeout(ms)});return r.ok?await r.json().catch(()=>({})):null;}catch{return null;}};
// Si al abrir ya hay un receptor o un puente del gimbal (otro programa, p. ej. Cerritos Director), se usa ese y se avisa.
const externo={receptor:false,gimbal:false};
async function arrancarProcesos(){
 externo.receptor=!!(await responde(`http://127.0.0.1:${RP}/estado`));
 externo.gimbal=!!(await responde(`http://127.0.0.1:${PE}/estado`));
 if(!externo.receptor)receptor.iniciar();else console.log(`Ya hay un receptor en ${RP}: uso ese (no lo arranco).`);
 if(ajustes.salida==='ble'&&!externo.gimbal)ble.iniciar();
 if(externo.gimbal)console.log(`Ya hay un puente del gimbal en ${PO}/${PE} (¿Cerritos Director abierto?): uso ese.`);}
// Cambio de salida (o de nombre / iPhone): se reinician solo los procesos propios
async function aplicarSalida(){
 if(externo.receptor&&externo.gimbal)return;
 if(ajustes.salida==='iphone'){await ble.detener();if(!externo.receptor)await receptor.reiniciar();}
 else{if(!externo.receptor)await receptor.reiniciar();if(!externo.gimbal){await sleep(300);await ble.reiniciar();}}}

// ---------- detector y seguidor (motor de siempre) ----------
const cfg=JSON.parse(fs.readFileSync(join(LIVE,'config.json'),'utf8'));
// la GPU es de un solo agente/proceso a la vez: con D:\futbol-bot\gpu.lock la vista previa detecta en la CPU
const GPU_LOCK=process.env.CERRITOS_GPU_LOCK||'D:/futbol-bot/gpu.lock';
const gpuOcupada=fs.existsSync(GPU_LOCK);
const PROVEEDOR=arg('--proveedor',gpuOcupada?'cpu':(cfg.proveedor||(WIN?'dml':undefined)));
const RESOLUCION=arg('--resolucion',PROVEEDOR==='cpu'?320:cfg.resolucion);
cfg.prediccion={...(cfg.prediccion||{}),busqueda:false,modo:ajustes.modo==='preciso'?'preciso':'suave'};
// Detectores elegibles (models/<carpeta>/rfdetr-<variante>-448-fp16.onnx + clases.json, fuera de git)
const MODELOS={nano2:{modelo:'v9_2c_nano',resolucion:448,fp16:true},medium:{modelo:'medium_v3',resolucion:448,fp16:true}};
const MODELO_ARG=arg('--modelo',null);
let det=null,detError=null,detCargando=false,generacion=0;
let seguidor=await crearSeguidor(cfg),tracker=new BallTracker();
function ajustarSeguidor(){const modo=ajustes.modo==='preciso'?'preciso':'suave';if(seguidor.c.modo!==modo)seguidor.setModo(modo);
 Object.assign(seguidor.c,zonaSuave(ajustes.zona),{maxSpeed:ajustes.velMax});}
ajustarSeguidor();

let fuente=new FuenteMJPEG(`http://127.0.0.1:${RP}`),visto=0,cuenta=0;
const vista={fps:0,ms:null,msInferencia:null,balon:null,personas:[],objetivo:null,kind:'quieto',ancho:null,alto:null,error:null};
async function capturar(){const f=await fuente.siguiente(visto,1500);visto=f.n;return f;}
// Carga el detector elegido (Nano 2.0 / Medium) y corre su ciclo; al cambiar de modelo, el ciclo viejo termina solo.
async function iniciarDetector(){
 if(tiene('--sin-detector')){detError='detector apagado (--sin-detector)';return;}
 const g=++generacion,nombre=MODELO_ARG||NOMBRE_DETECTOR[ajustes.detector];det=null;detError=null;detCargando=true;
 let nuevo;
 try{const ruta=MODELO_ARG?rutaModelo(LIVE,{modelo:MODELO_ARG,resolucion:RESOLUCION,fp16:false,porDefecto:cfg.model})
   :rutaModelo(LIVE,{...(MODELOS[ajustes.detector]||MODELOS.nano2),porDefecto:cfg.model});
  nuevo=await crearDetector({ruta,proveedor:PROVEEDOR,hilos:PROVEEDOR==='cpu'?4:(cfg.hilos||6),clases:MODELO_ARG?cfg.clases:undefined});}
 catch(e){if(g===generacion){detError=`sin detector ${nombre}: `+e.message.split('\n')[0];detCargando=false;}console.error(`sin detector ${nombre}: `+e.message);return;}
 if(g!==generacion){try{await nuevo.session?.release?.();}catch{}return;}
 det=nuevo;detCargando=false;tracker=new BallTracker();
 console.log(`Detector ${nombre}: ${det.ruta} · ${det.W}x${det.H} · ${det.proveedor}${gpuOcupada?' (GPU ocupada: gpu.lock)':''}`);
 cicloCanalizado(nuevo,capturar,async(f,d)=>{if(g!==generacion)return;const balon=tracker.update(d.balls,f.t);seguidor.observe(balon,d.players,f.t,d.balls,f.zoom,f.zoomNormal);cuenta++;
  Object.assign(vista,{ms:Math.round((now()-f.t)*1000),msInferencia:Math.round(d.msInferencia),balon,error:null,
   personas:d.players.slice(0,30).map(p=>({x:p.x,y:p.cy,w:p.w,h:p.h}))});},
  {seguir:()=>g===generacion,alError:e=>{vista.error=e.message;}}).finally(async()=>{try{await nuevo.session?.release?.();}catch{}});}
setInterval(()=>{vista.fps=cuenta;cuenta=0;},1000);

// ---------- salida al puente del gimbal (127.0.0.1:PO, JSON por línea) ----------
let puente=null,puenteListo=false,intentoPuente=-9,parado=false,manual=null,ultimaOrden={pan:0,tilt:0,control:'quieto'};
let rampa={pan:0,tilt:0},prueba=null;   // movimiento suave del manual y botones Probar PAN/TILT
let gimbal=resumenGimbal(null,ajustes.salida),gimbalCrudo=null;
function conectarPuente(){if(puente||now()-intentoPuente<1)return;intentoPuente=now();const s=net.createConnection({host:'127.0.0.1',port:PO});puente=s;
 s.setNoDelay(true);s.on('connect',()=>{puenteListo=true;});s.on('error',()=>{});s.on('close',()=>{puenteListo=false;if(puente===s)puente=null;});}
// Un error en el seguidor o en una orden no puede botar el proceso ni dejar la última orden andando: se manda quieto.
let ultimoErrorCiclo=-9;
setInterval(()=>{try{cicloGimbal();}catch(e){
 try{if(puenteListo)puente.write(JSON.stringify({pan:0,tilt:0})+'\n');}catch{}
 ultimaOrden={pan:0,tilt:0,control:'error (quieto)',enviada:puenteListo,fisica:{pan:0,tilt:0}};
 if(now()-ultimoErrorCiclo>5){ultimoErrorCiclo=now();console.error('ciclo del gimbal: '+(e?.stack||e));}}},50);
function cicloGimbal(){conectarPuente();const t=now();const g=seguidor.step(t);
 const edad=fuente.ultimo?t-fuente.ultimo.t:null;
 // Probar PAN/TILT: 10 bytes sobre el centro durante 1,26 s (como TOKQI Controller), luego quieto y se compara la lectura
 if(prueba&&!prueba.fin){if(t<prueba.hasta)manual={pan:prueba.eje==='pan'?prueba.valor:0,tilt:prueba.eje==='tilt'?prueba.valor:0,t,tMueve:t};
  else{prueba.fin=true;manual={pan:0,tilt:0,t,tMueve:t};const pr=prueba;setTimeout(()=>{const despues=gimbal.lectura_pan;
   pr.texto=pr.eje==='tilt'?'Prueba TILT finalizada · centrado':pr.antes!=null&&despues!=null?(Math.abs(despues-pr.antes)>=8?`MOVIMIENTO DETECTADO · PAN ${pr.antes} → ${despues}`:`Sin movimiento · PAN ${pr.antes} → ${despues}`):'Prueba enviada, sin lectura de PAN para comparar';},700);}}
 let o=decidir({ajustes,parado,ahora:t,edadCuadro:edad,auto:g,manual});
 // Movimiento suave (manual): acelera y frena por pasos; PARAR y el autónomo salen directo
 if(ajustes.movimientoSuave&&o.control.startsWith('manual')){rampa={pan:acercar(rampa.pan,o.pan),tilt:acercar(rampa.tilt,o.tilt)};o={...o,pan:rampa.pan,tilt:rampa.tilt};}
 else rampa={pan:o.pan,tilt:o.tilt};
 const fis=aplicarInversion(o,ajustes);
 const modo=ajustes.modo==='manual'?'manual':ajustes.modo==='reposo'||parado?'':ajustes.modo;
 if(puenteListo)puente.write(JSON.stringify({pan:fis.pan,tilt:fis.tilt,...(modo?{modo}:{})})+'\n');
 // el seguidor descuenta el giro que de verdad se mandó (en sus propios ejes; nada si el puente está apagado)
 seguidor.registrar?.(puenteListo?o.pan:0,puenteListo?o.tilt:0,t);
 ultimaOrden={...o,enviada:puenteListo,fisica:fis};
 Object.assign(vista,{kind:g.kind||'quieto',objetivo:seguidor.target?{x:seguidor.target.x,y:seguidor.target.y}:null});}
// estado del gimbal (conectado / latencia) cada 0,5 s
setInterval(async()=>{gimbalCrudo=await responde(`http://127.0.0.1:${PE}/estado`,700);gimbal=resumenGimbal(gimbalCrudo,ajustes.salida);
 // si el puente se reinició (otro proceso o un corte) y la app sigue en PARAR, se vuelve a enganchar el DETENER
 if(parado&&gimbal.responde&&!gimbal.detenido)ordenPuente('detener');
 // la escala del stick (velocidad máxima) también se repone si el puente arrancó de nuevo
 if(gimbal.responde&&escalaDistinta(gimbal,ajustes))ordenPuente('escala',`?pan=${ajustes.escalaPan}&tilt=${ajustes.escalaTilt}`);},500);
async function ordenPuente(o,q=''){try{const r=await fetch(`http://127.0.0.1:${PE}/${o}${q}`,{method:'POST',headers:{'X-Cerritos':'1'},signal:AbortSignal.timeout(1000)});return r.ok;}catch{return false;}}

// ---------- iPhones por USB ----------
function listarIphones(){return new Promise(ok=>{if(DIRECTO)return ok({ok:true,iphones:[{udid:'',nombre:'iPhone simulado '+DIRECTO}]});
 execFile(PYTHON,[RECEPTOR,'--listar'],{cwd:PY_DIR,timeout:8000,windowsHide:true},(e,so,se)=>{
  const l=String(so||'').split(/\r?\n/).map(x=>/^(\S+)\s+\(DeviceID/.exec(x)?.[1]).filter(Boolean);
  ok({ok:!e||l.length>0,iphones:l.map(u=>({udid:u,nombre:u})),mensaje:l.length?null:String(so||se||e?.message||'').trim().split(/\r?\n/).pop()});});});}

// ---------- estado para la pantalla ----------
async function estado(){const t=now();const r=await responde(`http://127.0.0.1:${RP}/estado`,500);
 const edad=fuente.ultimo?t-fuente.ultimo.t:null;
 return {app:'Cerritos Cámara',ajustes,parado,
  imagen:{conectado:edad!==null&&edad<1,edad_ms:edad===null?null:Math.round(edad*1000),fps:fuente.fps,receptor:r?{conectado:!!r.conectado,estado:r.estado,fps:r.fps,codec:r.codec}:null,
   externo:externo.receptor},
  detector:{activo:!!det,error:detError||vista.error,proveedor:det?.proveedor||null,gpuOcupada,detecciones_s:vista.fps,ms:vista.ms,msInferencia:vista.msInferencia,
   modelo:MODELO_ARG||ajustes.detector,nombre:MODELO_ARG||NOMBRE_DETECTOR[ajustes.detector],cargando:detCargando,ruta:det?.ruta||null,lado:det?.W||null},
  vista:{balon:vista.balon?{x:vista.balon.x,y:vista.balon.y}:null,personas:vista.personas,objetivo:vista.objetivo,sigue:vista.kind,
   zona:ajustes.modo==='suave'?{ancho:seguidor.c.zonaAncho,alto:seguidor.c.zonaAlto,ty:seguidor.c.tiltTarget}:ajustes.modo==='preciso'?{ancho:seguidor.c.deadzone*2,alto:seguidor.c.deadzone*2,ty:seguidor.c.tiltTarget}:null},
  orden:{...ultimaOrden,tx:stick(ultimaOrden.fisica?.pan||0,ultimaOrden.fisica?.tilt||0,ajustes.escalaPan,ajustes.escalaTilt)},
  prueba:prueba?{eje:prueba.eje,texto:prueba.texto,fin:!!prueba.fin}:null,
  gimbal:{...gimbal,puente:puenteListo,externo:externo.gimbal,puertos:[PO,PE]},
  procesos:[receptor.resumen(),...(ajustes.salida==='ble'||ble.activo?[ble.resumen()]:[])]};}

// ---------- servidor HTTP ----------
const PAGINA=fs.readFileSync(join(here,'pagina.html'),'utf8');
const leerCuerpo=q=>new Promise(ok=>{let b='';q.on('data',d=>{b+=d;if(b.length>8192)q.destroy();});q.on('end',()=>{try{ok(JSON.parse(b||'{}'));}catch{ok({});}});});
let saliendo=false;
const srv=http.createServer(async(q,r)=>{
 // DNS rebinding: una página de internet cuyo dominio apunte a 127.0.0.1 sería "del mismo origen" y podría mandar
 // X-Cerritos y mover el gimbal. Solo se atiende con Host 127.0.0.1 / localhost.
 if(!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(String(q.headers.host||'')))return r.writeHead(403),r.end();
 const u=new URL(q.url,'http://x'),ruta=u.pathname;
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{
 if(q.method==='GET'){
  if(ruta==='/')return r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}),r.end(PAGINA);
  if(ruta==='/estado')return json(await estado());
  if(ruta==='/logo.png'&&LOGO)return r.writeHead(200,{'Content-Type':'image/png'}),r.end(fs.readFileSync(LOGO));
  if(ruta==='/foto.jpg'){const f=fuente.ultimo;if(!f)return r.writeHead(503),r.end();r.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});return r.end(f.jpeg);}
  // video en vivo: se pasa tal cual el MJPEG del receptor (misma página, sin otro origen)
  if(ruta==='/stream.mjpg'){const up=http.get(`http://127.0.0.1:${RP}/stream.mjpg?espera=2`,res=>{r.writeHead(res.statusCode,{'Content-Type':res.headers['content-type']||'multipart/x-mixed-replace; boundary=cuadro','Cache-Control':'no-store'});res.pipe(r);});
   up.on('error',()=>{if(!r.headersSent)r.writeHead(502);r.end();});q.on('close',()=>up.destroy());return;}
  if(ruta==='/iphones')return json(await listarIphones());
  // paquetes FFE2 recibidos (solo Bluetooth del PC; vía iPhone no llegan al PC). ?todo=1 para exportar
  if(ruta==='/paquetes'){const d=await responde(`http://127.0.0.1:${PE}/paquetes${u.search}`,1500);
   return json(d&&Array.isArray(d.paquetes)?{...d,disponible:true}:{total:0,paquetes:[],disponible:false});}
  return r.writeHead(404),r.end();}
 if(q.method!=='POST')return r.writeHead(405),r.end();
 if(!permitido(q.headers))return json({ok:false,error:'falta X-Cerritos'},403);
 if(ruta==='/parar'){parado=true;manual=null;const ok=await ordenPuente('detener');return json({ok:true,puente:ok});}
 if(ruta==='/reanudar'){parado=false;const ok=await ordenPuente('reanudar');return json({ok:true,puente:ok});}
 // manual (mouse, flechas o mando): manda en cualquier modo; el autónomo vuelve 2 s después de soltar (como TOKQI)
 if(ruta==='/mover'){let p=Math.max(-1,Math.min(1,+u.searchParams.get('pan')||0)),t=Math.max(-1,Math.min(1,+u.searchParams.get('tilt')||0));
  if(u.searchParams.get('fuente')==='mando')({pan:p,tilt:t}=corregirMando(p,t,ajustes));
  const ahora=now();if(p||t)prueba=null;manual={pan:p,tilt:t,t:ahora,tMueve:p||t?ahora:manual?.tMueve};return json({ok:true});}
 if(ruta==='/probar'){const eje=u.searchParams.get('eje')==='tilt'?'tilt':'pan';
  if(!gimbal.conectado){prueba={eje,fin:true,texto:'Conecta el gimbal antes de probar'};return json({ok:false});}
  prueba={eje,valor:ordenPrueba(eje==='pan'?ajustes.escalaPan:ajustes.escalaTilt),hasta:now()+1.26,antes:gimbal.lectura_pan,texto:`Prueba ${eje.toUpperCase()} en curso…`};
  return json({ok:true});}
 // Bluetooth del PC: buscar, conectar a uno de la lista, desconectar y limpiar paquetes (gimbal_ble.py)
 if(ruta.startsWith('/ble/')){const accion=ruta.slice(5);if(!['buscar','conectar','desconectar','limpiar'].includes(accion))return json({ok:false},404);
  const d=u.searchParams.get('direccion');const ok=await ordenPuente(accion,d&&/^[0-9A-Fa-f:-]{6,40}$/.test(d)?`?direccion=${encodeURIComponent(d)}`:'');return json({ok});}
 if(ruta==='/ajustes'){const antes=ajustes,n=await leerCuerpo(q);ajustes=validarAjustes(n,ajustes);ajustarSeguidor();guardarAjustes();
  if(antes.detector!==ajustes.detector)iniciarDetector();
  if(antes.escalaPan!==ajustes.escalaPan||antes.escalaTilt!==ajustes.escalaTilt)ordenPuente('escala',`?pan=${ajustes.escalaPan}&tilt=${ajustes.escalaTilt}`);
  // salida, nombre del gimbal o iPhone distintos: hay que rearrancar los procesos
  if(antes.salida!==ajustes.salida||antes.gimbalNombre!==ajustes.gimbalNombre||antes.udid!==ajustes.udid)aplicarSalida().catch(e=>console.error(e));
  return json({ok:true,ajustes});}
 if(ruta==='/reiniciar'){aplicarSalida().catch(()=>{});return json({ok:true});}
 if(ruta==='/salir'){json({ok:true});salir();return;}
 return json({ok:false},404);}
 catch(e){console.error(e);if(!r.headersSent)json({ok:false,error:e.message},500);}});

async function salir(codigo=0){if(saliendo)return;saliendo=true;console.log('Saliendo: gimbal quieto y procesos cerrados.');
 parado=true;try{if(puenteListo)puente.write(JSON.stringify({pan:0,tilt:0})+'\n');}catch{}
 await sleep(120);try{puente?.end();}catch{}try{fuente.cerrar();}catch{}
 await Promise.all([receptor.detener(),ble.detener()]);process.exit(codigo);}
process.on('SIGINT',()=>salir());process.on('SIGTERM',()=>salir());
// Una excepción sin atrapar mataba el proceso al tiro y dejaba huérfanos el receptor y gimbal_ble.py (con los puertos
// 8090/8766/8767 tomados para la próxima apertura). Ahora se sale ordenado: quieto, hijos cerrados, código 1.
process.on('uncaughtException',e=>{console.error('error sin atrapar: '+(e?.stack||e));salir(1);});
process.on('unhandledRejection',e=>{console.error('promesa rechazada sin atrapar: '+(e?.stack||e));});

srv.on('error',e=>{console.error(`No puedo abrir el puerto ${PUERTO}: ${e.message}`);process.exit(3);});
srv.listen(PUERTO,'127.0.0.1',async()=>{
 console.log(`Cerritos Cámara: http://127.0.0.1:${PUERTO}/  · receptor ${RP} · gimbal ${PO}/${PE} · salida ${ajustes.salida} · Python ${PYTHON}`);
 await arrancarProcesos();iniciarDetector();});
