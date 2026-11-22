#!/usr/bin/env node
// PRUEBA DE PUNTA A PUNTA DEL VAR, SIN HARDWARE.
// Levanta el Director REAL (cerritos.mjs, sin modificar) con dos iPhones falsos que pasan por el receptor REAL
// (recibir_iphone.py --directo) y el ffmpeg REAL del búfer del VAR; pide VAR por la misma API local que usa la ventana y
// mide qué instante cubre cada clip (cada cuadro lleva su número, pruebas-var/iphone-falso.mjs).
// Todo aislado: carpeta de usuario, TEMP, clips, datos locales y liga propios; nunca toca ligacerritos.cl, OBS, el
// gimbal ni el Bluetooth. Se niega a correr si hay un Director o un OBS abiertos (comparten puertos fijos).
//   node apps/lanzador/probar-var.mjs [--dir CARPETA] [--escenarios lista]      (unos 12 min con todos los de por defecto)
// Escenarios: basico · ancla (corte 40 s después del pedido) · reinicio (se mata el ffmpeg del búfer) · caida (VAR 5 s
// después de matarlo) · sinpartido · pagina (VAR marcado en el sitio, en el 2T) · nopausa (un iPhone no confirma la pausa)
// · conobs (OBS FALSO en 4455 y un director de cámaras falso en 8096 que se bota a mitad del VAR) · ventana (la página
// real en un Edge/Chrome sin ventana) · huerfano (ya hay un receptor de una sesión anterior en el puerto) · bucle (cuánto
// se atrasa el bucle del Director mientras graba; con --perfil deja un perfil de CPU) · vuelta (búfer circular de 1 min;
// no va por defecto, dura 2,5 min).
// Sale con código 1 si alguna verificación falla. Informe en <dir>/resultado.json y registro en <dir>/cerritos.log.
import {spawn,execFile} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import net from 'node:net';import http from 'node:http';
import {resolve,dirname} from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {createRequire} from 'node:module';
import {crearIphoneFalso,crearTransferenciaFalsa,leerFila,ANCHO} from './pruebas-var/iphone-falso.mjs';import {crearObsFalso} from './obs-falso.mjs';import {abrirCDP,navegadorInstalado} from './diseno.mjs';
const AQUI=dirname(fileURLToPath(import.meta.url)),CERRITOS=resolve(AQUI,'cerritos.mjs');
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>=0?process.argv[i+1]:d;};
const FFMPEG=process.env.CERRITOS_FFMPEG||'ffmpeg',FFPROBE=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');
const PY=process.env.CERRITOS_PYTHON||(process.platform==='win32'&&fs.existsSync('D:/futbol-bot/venv/Scripts/python.exe')?'D:/futbol-bot/venv/Scripts/python.exe':process.platform==='win32'?'python':'python3');
const PUERTO=Number(arg('--puerto',8177)),FPS=30;
const ESCENARIOS=String(arg('--escenarios','basico,ancla,reinicio,caida,sinpartido,pagina,nopausa,conobs,ventana,huerfano,bucle')).split(',').filter(Boolean);
// Salidas en .cache/ del repo (ignorada por git), como las demás pruebas del lanzador.
const DIR=resolve(arg('--dir',resolve(AQUI,'../../.cache/prueba-var')));
const UDID=['00000000-AAAAAAAAAAAAAA01','00000000-AAAAAAAAAAAAAA02'],PUERTOS_IPHONE=[23451,23452];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const abierto=p=>new Promise(r=>{const s=net.createConnection({host:'127.0.0.1',port:p});s.on('connect',()=>{s.destroy();r(true);});s.on('error',()=>r(false));s.setTimeout(700,()=>{s.destroy();r(false);});});
const resultados=[],notas=[];
function verificar(escenario,que,ok,obtenido,esperado){resultados.push({escenario,que,ok:!!ok,obtenido,esperado});console.log(`${ok?'  OK  ':'FALLA '} [${escenario}] ${que}${obtenido!==undefined?' -> '+JSON.stringify(obtenido):''}${!ok&&esperado!==undefined?' (esperado: '+esperado+')':''}`);return !!ok;}
function nota(escenario,texto,datos){notas.push({escenario,texto,datos});console.log(`  ..   [${escenario}] ${texto}${datos!==undefined?' '+JSON.stringify(datos):''}`);}
async function esperar(fn,ms,que){const fin=Date.now()+ms;let ultimo;while(Date.now()<fin){try{ultimo=await fn();if(ultimo)return ultimo;}catch(e){ultimo=e.message;}await sleep(250);}throw Error('No llegó a tiempo ('+ms/1000+' s): '+que);}
// 60 s en las lecturas: con el PC muy cargado el Director llegó a tardar más de 20 s en responder /estado.
async function api(ruta,datos){const r=await fetch(`http://127.0.0.1:${PUERTO}${ruta}`,datos===undefined?{signal:AbortSignal.timeout(60000)}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(datos),signal:AbortSignal.timeout(120000)});
 const t=await r.text();let d;try{d=JSON.parse(t);}catch{d={texto:t};}return {http:r.status,d};}
const estado=async()=>(await api('/estado')).d;
const correr=(exe,args)=>new Promise((ok,fallo)=>{const p=spawn(exe,args,{windowsHide:true});const partes=[];let e='';p.stdout.on('data',d=>partes.push(d));p.stderr.on('data',d=>e+=d);p.on('error',fallo);p.on('exit',c=>c?fallo(Error(e.trim()||exe+' '+c)):ok(Buffer.concat(partes)));});
// Qué cuadros trae un clip y qué instante real cubren. tPedido: Date.now() al pedir el VAR.
async function analizar(archivo,emitido,tPedido){
 const buf=await correr(FFMPEG,['-v','error','-i',archivo,'-vf',`format=gray,crop=${ANCHO}:1:0:180`,'-f','rawvideo','-pix_fmt','gray','-']);
 const ns=[];for(let i=0;i+ANCHO<=buf.length;i+=ANCHO)ns.push(leerFila(buf.subarray(i,i+ANCHO)));
 const validos=ns.filter(n=>n!==null&&emitido[n]);if(!validos.length)return {cuadros:ns.length,legibles:0};
 let retrocesos=0,salto=0;for(let i=1;i<validos.length;i++){const d=validos[i]-validos[i-1];if(d<0)retrocesos++;salto=Math.max(salto,d);}
 const dur=Number(JSON.parse((await correr(FFPROBE,['-v','error','-show_entries','format=duration','-of','json',archivo])).toString()).format.duration);
 const r1=x=>Math.round(x*10)/10;
 return {cuadros:ns.length,legibles:validos.length,duracionArchivo:r1(dur),cubre:r1((emitido[validos.at(-1)]-emitido[validos[0]])/1000),
  inicio:r1((emitido[validos[0]]-tPedido)/1000),fin:r1((emitido[validos.at(-1)]-tPedido)/1000),retrocesos,saltoMax:r1(salto/FPS)};
}
const pidsFfmpeg=patron=>new Promise(r=>execFile('powershell',['-NoProfile','-Command',`Get-CimInstance Win32_Process -Filter "name='ffmpeg.exe'" | Where-Object { $_.CommandLine -like '*${patron}*' } | ForEach-Object ProcessId`],{windowsHide:true},(e,s)=>r(String(s||'').split(/\s+/).filter(Boolean).map(Number))));

// ---------- preparación ----------
for(const [p,que] of [[8099,'un Cerritos Director abierto (ciérralo)'],[4455,'OBS abierto con WebSocket (ciérralo: la prueba no debe tocar tu OBS)'],[PUERTO,'el puerto de la prueba ocupado'],[8090,'un receptor de iPhone en 8090'],[8091,'un receptor de iPhone en 8091'],[8096,'el director de OBS en 8096'],...PUERTOS_IPHONE.map(p=>[p,'el puerto '+p+' ocupado']),[23461,'el puerto 23461 ocupado']])
 if(await abierto(p)){console.error('No se puede probar: hay '+que+'.');process.exit(2);}
// Cada corrida parte de cero: solo se borran las carpetas que crea esta prueba dentro de DIR, nunca DIR entero, y solo
// si DIR es de esta prueba (lleva su marca) para no borrar por error una carpeta ajena pasada en --dir.
const MARCA=resolve(DIR,'.prueba-var'),SUB=['home','tmp','local','clips'];
if(!fs.existsSync(MARCA)&&SUB.some(d=>fs.existsSync(resolve(DIR,d)))){console.error('No se puede probar: '+DIR+' ya tiene carpetas (home, tmp, local o clips) que no son de esta prueba. Usa otra con --dir.');process.exit(2);}
fs.mkdirSync(DIR,{recursive:true});fs.writeFileSync(MARCA,'Carpeta de trabajo de apps/lanzador/probar-var.mjs: se vacía en cada corrida.\n');
// --conservar: no vacía las carpetas (para repetir un escenario sobre el estado que dejó la corrida anterior).
for(const d of SUB){if(!process.argv.includes('--conservar'))fs.rmSync(resolve(DIR,d),{recursive:true,force:true});fs.mkdirSync(resolve(DIR,d),{recursive:true});}
fs.rmSync(resolve(DIR,'cerritos.log'),{force:true});
fs.writeFileSync(resolve(DIR,'local','camaras.json'),JSON.stringify(UDID.map((udid,i)=>({udid,dispositivo:'iPhone falso '+(i+1),id:'iphone'+(i+1),nombre:'iPhone '+(i+1),escena:'Cámara '+(i+1),fuente:'IPhone '+(i+1),puerto:8090+i,gimbal:false}))));
let timer=null;const servidorLiga=http.createServer((q,r)=>{if(q.url.startsWith('/timer')){r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify(timer));}else{r.writeHead(404,{'Content-Type':'application/json'});r.end('{"error":"liga de prueba"}');}});
await new Promise(r=>servidorLiga.listen(0,'127.0.0.1',r));const pLiga=servidorLiga.address().port;
let iphones=[],transferencia=null,cerritos=null,registro=null,obs=null,director=null,tListo=0,receptorHuerfano=null;
// OBS falso (obs-falso.mjs) servido por WebSocket en 4455. Agrega lo que el VAR usa y el falso no trae: el Replay Buffer
// entrega un archivo de verdad y la fuente multimedia "reproduce".
async function crearObs(){
 const {WebSocketServer}=createRequire(resolve(AQUI,'../gimbal-director/live/package.json'))('ws');const falso=crearObsFalso({});
 const muestra=resolve(DIR,'replay-muestra.mp4');if(!fs.existsSync(muestra))await correr(FFMPEG,['-v','error','-y','-f','lavfi','-i','testsrc=size=640x360:rate=30','-t','40','-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p',muestra]);
 const pedir=async(tipo,datos)=>{
  if(tipo==='SaveReplayBuffer'){await falso.pedir(tipo,datos);
   // Como OBS: el archivo trae lo que salió al aire HASTA este instante. Aquí "al aire" es la cámara 1 (sus cuadros van
   // numerados), así se puede medir si el ángulo «Al aire» termina en el mismo instante que las cámaras.
   const dir=resolve(DIR,'tmp','cerritos-var-prueba-'+PUERTO,'iPhone1');let segs=[];
   try{segs=fs.readdirSync(dir).filter(f=>/^seg\d+\.ts$/.test(f)).map(f=>({f:resolve(dir,f),t:fs.statSync(resolve(dir,f)).mtimeMs})).filter(x=>Date.now()-x.t<45000).sort((a,b)=>a.t-b.t).map(x=>x.f);}catch{}
   // Igual que OBS: contesta al tiro y escribe el archivo después; GetLastReplayBufferReplay recién lo nombra al terminar.
   const f=resolve(DIR,'tmp',`Replay ${Date.now()}.mkv`),tmp=f+'.parte.mkv';
   (segs.length?correr(FFMPEG,['-v','error','-y','-i','concat:'+segs.join('|'),'-c','copy',tmp]).then(()=>fs.renameSync(tmp,f)):Promise.resolve().then(()=>fs.writeFileSync(f,fs.readFileSync(muestra))))
    .then(()=>{falso.estado.replay.ultimo=f;},()=>{});
   return {};}
  if(tipo==='TriggerMediaInputAction')return {};
  if(tipo==='GetMediaInputStatus')return {mediaState:'OBS_MEDIA_STATE_PLAYING'};
  return falso.pedir(tipo,datos);};
 const wss=new WebSocketServer({host:'127.0.0.1',port:4455});await new Promise((ok,fallo)=>{wss.once('listening',ok);wss.once('error',fallo);});
 wss.on('connection',ws=>{const enviar=m=>{try{ws.send(JSON.stringify(m));}catch{}};const quitar=falso.suscribir(enviar);ws.on('close',quitar);ws.on('error',()=>{});enviar({op:0,d:{obsWebSocketVersion:'5.5.0',rpcVersion:1}});
  ws.on('message',async raw=>{const m=JSON.parse(raw);if(m.op===1){enviar({op:2,d:{negotiatedRpcVersion:1}});return;}if(m.op!==6)return;const {requestType,requestId,requestData}=m.d;
   try{enviar({op:7,d:{requestType,requestId,requestStatus:{result:true,code:100},responseData:await pedir(requestType,requestData)}});}catch(e){enviar({op:7,d:{requestType,requestId,requestStatus:{result:false,code:e.code||500,comment:e.message}}});}});});
 return {estado:falso.estado,cerrar:()=>new Promise(r=>{for(const c of wss.clients)c.terminate();wss.close(()=>r());})};
}
// Director de cámaras falso (el real es main.mjs con la IA): lo justo que usa el VAR, /estado y /modo.
function crearDirector(){let auto=true;const modos=[];
 const s=http.createServer((q,r)=>{const u=new URL(q.url,'http://x');
  if(u.pathname==='/estado'){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({auto,programa:'Partido',escena:'Cámara 1',escenaPartido:true,camaras:[],historial:[],det:0}));}
  if(u.pathname==='/modo'&&q.method==='POST'){auto=u.searchParams.get('auto')==='true';modos.push(auto);r.writeHead(200);return r.end('ok');}
  r.writeHead(404);r.end();});
 return new Promise((ok,fallo)=>{s.once('error',fallo);s.listen(8096,'127.0.0.1',()=>ok({modos,cerrar:()=>new Promise(r=>{s.closeAllConnections?.();s.close(()=>r());})}));});
}
// Cuántos procesos distintos escuchan en un puerto (en Windows pueden ser dos si se abre con SO_REUSEADDR).
const escuchan=puerto=>new Promise(r=>execFile('powershell',['-NoProfile','-Command',`(Get-NetTCPConnection -State Listen -LocalPort ${puerto} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | Measure-Object).Count`],{windowsHide:true},(e,s)=>r(Number(String(s||'').trim())||0)));
const MAPA_IPHONES=JSON.stringify(Object.fromEntries(UDID.map((u,i)=>[u,'127.0.0.1:'+PUERTOS_IPHONE[i]])));
// huerfano: antes de abrir el Director ya hay un receptor en el puerto del iPhone 1, como el que queda de una sesión
// anterior (en Windows los procesos hijos no mueren con el Director). medirBucle: carga pruebas-var/atraso-bucle.mjs.
async function levantar({varMin=null,ignorarDetener=false,conObs=false,huerfano=false,medirBucle=false}={}){
 timer=null;   // cada arranque parte sin partido en el cronómetro de prueba (un escenario cortado no deja el suyo)
 iphones=await Promise.all(PUERTOS_IPHONE.map((puerto,i)=>crearIphoneFalso({puerto,fps:FPS,ignorarDetener:ignorarDetener&&i===1})));transferencia=await crearTransferenciaFalsa({});
 if(conObs)obs=await crearObs();
 if(huerfano){const dirPy=resolve(AQUI,'../iphone-obs/windows-python');
  receptorHuerfano=spawn(PY,['-u',resolve(dirPy,'recibir_iphone.py'),'--udid',UDID[0],'--puerto','8090'],{cwd:dirPy,env:{...process.env,PYTHONPATH:resolve(AQUI,'pruebas-var','python'),CERRITOS_PRUEBA_IPHONES:MAPA_IPHONES},stdio:'ignore',windowsHide:true});
  await esperar(()=>abierto(8090),20000,'el receptor de la sesión anterior escucha en 8090');}
 fs.rmSync(resolve(DIR,'bucle.jsonl'),{force:true});
 // --perfil: además deja un perfil de CPU del Director en <dir>/perfil (*.cpuprofile, se abre en las DevTools de Chrome).
 const perfil=process.argv.includes('--perfil')?' --cpu-prof --cpu-prof-dir='+resolve(DIR,'perfil').replaceAll('\\','/'):'';
 const env={...process.env,...(medirBucle?{NODE_OPTIONS:'--import '+pathToFileURL(resolve(AQUI,'pruebas-var','atraso-bucle.mjs')).href+perfil,CERRITOS_PRUEBA_BUCLE:resolve(DIR,'bucle.jsonl')}:{}),USERPROFILE:resolve(DIR,'home'),HOME:resolve(DIR,'home'),TEMP:resolve(DIR,'tmp'),TMP:resolve(DIR,'tmp'),
  CERRITOS_LOCAL_DIR:resolve(DIR,'local'),CERRITOS_CLIPS_DIR:resolve(DIR,'clips'),CERRITOS_TIMER_URL:`http://127.0.0.1:${pLiga}/timer`,CERRITOS_LIGA_URL:`http://127.0.0.1:${pLiga}/api/app/`,
  CERRITOS_PYTHON:PY,PYTHONPATH:resolve(AQUI,'pruebas-var','python'),CERRITOS_PRUEBA_IPHONES:MAPA_IPHONES,
  // Con OBS, el Director lanzaría su director de cámaras real (IA) en 8096: se le da un Node que no existe para que
  // nunca arranque; la prueba pone uno falso cuando lo necesita.
  CERRITOS_PUERTO:String(PUERTO),CERRITOS_GIMBAL_SALIDA:'iphone',CERRITOS_NODE:conObs?resolve(DIR,'no-existe','node.exe'):process.execPath,OBS_PASSWORD:'prueba',...(varMin?{CERRITOS_VAR_MIN:String(varMin)}:{})};
 delete env.CERRITOS_LIGA_MOCK;
 registro=fs.createWriteStream(resolve(DIR,'cerritos.log'),{flags:'a'});registro.write(`\n===== arranque ${new Date().toISOString()} varMin=${varMin} ignorarDetener=${ignorarDetener} conObs=${conObs}\n`);
 cerritos=spawn(process.execPath,[CERRITOS],{cwd:AQUI,env,stdio:['ignore','pipe','pipe'],windowsHide:true});cerritos.stdout.pipe(registro,{end:false});cerritos.stderr.pipe(registro,{end:false});
 await esperar(async()=>(await estado()).modelo!==undefined,40000,'el Director no respondió en /estado');
 const e=await esperar(async()=>{const e=await estado();return e.camaras?.filter(c=>c.conectado).length===2&&e.var===2?e:null;},70000,'dos cámaras con video y dos búferes del VAR');
 tListo=Date.now();return e;
}
async function bajar(){
 if(cerritos){const p=cerritos;cerritos=null;try{await api('/salir',{});}catch{}await Promise.race([new Promise(r=>p.once('exit',r)),sleep(4000)]);
  if(p.exitCode==null)await new Promise(r=>execFile('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true},()=>r()));}
 // ffmpeg o receptores que hayan quedado de ESTA prueba (su línea de órdenes nombra la carpeta de la prueba)
 await new Promise(r=>execFile('powershell',['-NoProfile','-Command',`Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${DIR.replace(/'/g,"''")}*' -and $_.ProcessId -ne ${process.pid} -and $_.Name -match 'ffmpeg|python' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`],{windowsHide:true},()=>r()));
 if(receptorHuerfano){try{receptorHuerfano.kill();}catch{}receptorHuerfano=null;}
 for(const i of iphones)await i.cerrar();iphones=[];if(transferencia){await transferencia.cerrar();transferencia=null;}
 if(director){await director.cerrar().catch(()=>{});director=null;}if(obs){await obs.cerrar().catch(()=>{});obs=null;}registro?.end();await sleep(800);
}
const clipDe=async id=>{const l=(await api('/clips/lista')).d;const c=l.clips.find(c=>c.id===id);return c?{...c,carpeta:l.carpeta}:null;};
const camaraDe=nombre=>iphones[Number(/(\d+)$/.exec(nombre)?.[1]||1)-1];
async function sesionSimulada(){await api('/liga/modo',{simulado:true});const l=await api('/liga/login',{email:'prueba@cerritos.test',clave:'prueba'});if(l.http!==200)throw Error('No se pudo iniciar la sesión simulada: '+JSON.stringify(l.d));
 const r=await api('/liga/estado',{estado:'corriendo'});if(r.http!==200)throw Error('No se pudo iniciar el partido simulado: '+JSON.stringify(r.d));}
const grabando=()=>iphones.every(i=>i.estado.grabando);
async function pedirVar(esc,segundos,{esperado=segundos}={}){
 const t0=Date.now(),r=await api('/var/clip?min='+segundos/60,{}),t1=Date.now();
 nota(esc,'pedido de VAR respondido en '+((t1-t0)/1000).toFixed(1)+' s',r.d.error?{error:r.d.error}:{camaras:r.d.hechos,segundos:r.d.segundos});
 return {t0,t1,r};
}
// ±2 s: es la precisión real del corte anclado (la hora del tramo que ffmpeg aún escribe no es exacta); lo que se
// prueba es que NO dependa de cuánto tardó el pedido (sin ancla, un pedido de 15 s dejaba el clip 15 s corrido).
async function revisarClip(esc,id,t0,segundos,{finMin=-2,finMax=2,cubreMin=segundos-1.5}={}){
 const c=await clipDe(id);if(!verificar(esc,'el clip quedó en la biblioteca del partido',!!c,c?.archivo))return null;
 for(const a of c.archivos){const ruta=resolve(c.carpeta,a.archivo);if(!verificar(esc,'existe el archivo de '+a.camara,fs.existsSync(ruta),a.archivo))continue;
  const m=await analizar(ruta,camaraDe(a.camara).estado.emitido,t0);nota(esc,'medición de '+a.camara,m);
  verificar(esc,a.camara+': el clip termina en el instante del pedido',m.fin>=finMin&&m.fin<=finMax,m.fin+' s',`entre ${finMin} y ${finMax} s del pedido`);
  verificar(esc,a.camara+': cubre lo pedido ('+segundos+' s)',m.cubre>=cubreMin&&m.cubre<=segundos+1.5,m.cubre+' s',`entre ${cubreMin} y ${segundos+1.5} s`);
  verificar(esc,a.camara+': cuadros en orden',m.retrocesos===0,m.retrocesos+' retrocesos');
 }
 return c;
}

// ---------- escenarios ----------
async function basico(){const E='básico';
 await sesionSimulada();
 await esperar(()=>grabando(),15000,'los dos iPhones grabando al iniciar el partido');verificar(E,'INICIO del partido: graban los dos iPhones',true);
 await sleep(24000);
 const {t0,r}=await pedirVar(E,15);
 if(!verificar(E,'el VAR se guarda sin error',r.http===200&&!r.d.error&&!!r.d.bibliotecaId,r.d.error||r.http))return;
 verificar(E,'clip con las dos cámaras',r.d.hechos?.length===2,r.d.hechos);
 let e=await estado();verificar(E,'fase «listo» para el árbitro',e.flujo.fase==='listo',e.flujo.fase);
 await esperar(()=>!iphones.some(i=>i.estado.grabando),6000,'iPhones en pausa durante el VAR').then(()=>verificar(E,'los iPhones pausan la grabación durante el VAR',true),x=>verificar(E,'los iPhones pausan la grabación durante el VAR',false,x.message));
 // El contexto idéntico no se reenvía (iphones.mjs): basta con que ninguno, antes o después del pedido, cierre el periodo.
 const ctx=transferencia.contextos;verificar(E,'la pausa del VAR no cierra el periodo en el iPhone',ctx.length>0&&ctx.every(c=>c.cerrar_periodo===false),ctx.map(c=>c.camara+' P'+c.periodo+' cerrar:'+c.cerrar_periodo));
 await revisarClip(E,r.d.bibliotecaId,t0,15);
 const teq=Date.now(),eq=await api('/var/equipo',{lado:'visita'});verificar(E,'se elige el equipo (visita) y se avisa a la liga',eq.http===200&&eq.d.lado==='visita',eq.d);
 // datosPartido se refresca con la lectura del cronómetro (cada 2 s)
 e=await esperar(async()=>{const e=await estado();return e.datosPartido?.estado==='var'?e:null;},6000,'la liga en VAR').catch(()=>estado());
 nota(E,'el Director vio el cambio del cronómetro en '+((Date.now()-teq)/1000).toFixed(1)+' s (ritmo normal del ciclo)');
 verificar(E,'la liga queda en VAR con el equipo',e.datosPartido?.estado==='var'&&e.flujo.lado==='visita',{estado:e.datosPartido?.estado,lado:e.flujo.lado});
 const c2=await clipDe(r.d.bibliotecaId);verificar(E,'el archivo toma el nombre del equipo',/3 Leches/.test(c2?.archivo||''),c2?.archivo);
 const aire=await api('/var/reproducir?aire=1',{});verificar(E,'«Poner al aire» sin OBS no rompe la revisión',aire.http===200,aire.d);
 const fin=await api('/var/reanudar',{tenia_razon:false});verificar(E,'PIERDE VAR resuelve',fin.http===200&&fin.d.ok===true,fin.d);
 await esperar(()=>grabando(),8000,'los iPhones vuelven a grabar').then(()=>verificar(E,'al resolver vuelven a grabar los dos iPhones',true),x=>verificar(E,'al resolver vuelven a grabar los dos iPhones',false,x.message));
 e=await esperar(async()=>{const e=await estado();return e.datosPartido?.estado==='corriendo'?e:null;},6000,'la liga corriendo').catch(()=>estado());
 verificar(E,'fase normal y partido corriendo',e.flujo.fase==='normal'&&e.datosPartido?.estado==='corriendo',{fase:e.flujo.fase,estado:e.datosPartido?.estado});
 verificar(E,'la planilla marca USADO el VAR de la visita (var_visitante_disponible)',e.datosPartido?.var_visitante_disponible===false,{var_visitante_disponible:e.datosPartido?.var_visitante_disponible,var_visita_disponible:e.datosPartido?.var_visita_disponible},'false');
 // Entretiempo y segundo tiempo desde la planilla: el cierre del periodo llega al iPhone y un VAR del 2T queda en el 2T.
 await api('/liga/estado',{estado:'entretiempo'});
 await esperar(()=>!iphones.some(i=>i.estado.grabando),20000,'pausa del entretiempo').then(()=>verificar(E,'entretiempo: los iPhones dejan de grabar',true),x=>verificar(E,'entretiempo: los iPhones dejan de grabar',false,x.message));
 const cierre=transferencia.contextos.filter(c=>c.cerrar_periodo===true);verificar(E,'el entretiempo sí cierra el periodo en el iPhone',cierre.length===2&&cierre.every(c=>c.periodo===1),cierre.map(c=>c.camara+' P'+c.periodo));
 await api('/liga/estado',{estado:'corriendo'});
 await esperar(()=>grabando(),20000,'graban el 2T').then(()=>verificar(E,'segundo tiempo: vuelven a grabar',true),x=>verificar(E,'segundo tiempo: vuelven a grabar',false,x.message));
 await sleep(5000);
 // el equipo se elige MIENTRAS el clip todavía se está guardando (el operador se adelanta)
 const enCurso=pedirVar(E,6);await sleep(400);const eq2=await api('/var/equipo',{lado:'local'});const v2=await enCurso;
 if(verificar(E,'VAR en el segundo tiempo se guarda',v2.r.http===200&&!v2.r.d.error&&!!v2.r.d.bibliotecaId,v2.r.d.error||v2.r.http)){const c=await clipDe(v2.r.d.bibliotecaId);
  verificar(E,'el clip del 2T queda como 2º tiempo y con un minuto creíble',c?.periodo===2&&c?.minuto>=0&&c?.minuto<120,{periodo:c?.periodo,minuto:c?.minuto},'periodo 2, minuto del reloj');
  verificar(E,'equipo elegido durante el guardado: el archivo igual toma su nombre',eq2.http===200&&c?.equipo==='local'&&/VAR \d+' Cuervos/.test(c?.archivo||''),{equipo:c?.equipo,archivo:c?.archivo});}
 const fin2=await api('/var/reanudar',{tenia_razon:true});verificar(E,'MANTIENE VAR resuelve',fin2.http===200&&fin2.d.ok===true,fin2.d);
 e=await esperar(async()=>{const e=await estado();return e.datosPartido?.estado==='corriendo'&&e.flujo.fase==='normal'?e:null;},8000,'partido corriendo').catch(()=>estado());
 verificar(E,'con razón, el local conserva su VAR',e.datosPartido?.var_local_disponible===true,e.datosPartido?.var_local_disponible);
}
async function reinicio(){const E='reinicio del búfer';
 if(!grabando()){await sesionSimulada();await esperar(()=>grabando(),15000,'grabando');}
 await sleep(14000);
 const pids=await pidsFfmpeg('iPhone1');if(!verificar(E,'se encontró el ffmpeg del búfer del iPhone 1',pids.length===1,pids))return;
 const tCaida=Date.now();try{process.kill(pids[0]);}catch{}
 await esperar(async()=>(await estado()).var===1,8000,'el Director nota la caída del búfer');
 await esperar(async()=>(await estado()).var===2,25000,'el búfer se relanza solo');nota(E,'búfer relanzado a los '+((Date.now()-tCaida)/1000).toFixed(1)+' s');
 await sleep(9000);
 const {t0,r}=await pedirVar(E,15);
 if(!verificar(E,'el VAR se guarda después de un reinicio del búfer',r.http===200&&!r.d.error&&!!r.d.bibliotecaId,r.d.error||r.http)){await api('/var/reanudar',{});return;}
 const c=await clipDe(r.d.bibliotecaId);
 for(const a of c.archivos){const m=await analizar(resolve(c.carpeta,a.archivo),camaraDe(a.camara).estado.emitido,t0);nota(E,'medición de '+a.camara,m);
  verificar(E,a.camara+': el clip llega hasta el instante del pedido',m.fin>=-2&&m.fin<=2,m.fin+' s','entre -2 y 2 s');
  verificar(E,a.camara+': trae al menos lo grabado desde el reinicio',m.cubre>=7,m.cubre+' s','7 s o más');
  verificar(E,a.camara+': cuadros en orden',m.retrocesos===0,m.retrocesos+' retrocesos');}
 const can=await api('/var/reanudar',{});verificar(E,'«Cancelar revisión» (sin equipo) reanuda',can.http===200&&can.d.ok===true,can.d);
 await esperar(()=>grabando(),8000,'vuelven a grabar').then(()=>verificar(E,'tras cancelar vuelven a grabar',true),x=>verificar(E,'tras cancelar vuelven a grabar',false,x.message));
}
// El corte «hasta el instante del pedido» con MUCHO atraso (un reintento 40 s después): el recorte real (var.mjs) sobre el
// búfer del Director de prueba, en un proceso aparte para no tocar las carpetas del usuario.
async function ancla(){const E='corte anclado con atraso';
 if(!grabando()){await sesionSimulada();await esperar(()=>grabando(),15000,'grabando');}
 await esperar(async()=>(await estado()).var===2,70000,'los dos búferes arriba');const falta=75000-(Date.now()-tListo);if(falta>0)await sleep(falta);
 const hasta=Date.now()-40000,t0=Date.now();
 const env={...process.env,TEMP:resolve(DIR,'tmp'),TMP:resolve(DIR,'tmp'),USERPROFILE:resolve(DIR,'home'),HOME:resolve(DIR,'home'),CERRITOS_PUERTO:String(PUERTO)};
 const salida=await new Promise((ok,fallo)=>execFile(process.execPath,[resolve(AQUI,'pruebas-var','cortar-anclado.mjs'),String(15/60),String(hasta),'iPhone 1','iPhone 2'],{env,windowsHide:true,maxBuffer:1e7},(e,s,err)=>e?fallo(Error(err||e.message)):ok(s)));
 const r=JSON.parse(salida.trim().split('\n').pop());nota(E,'corte hecho en '+((Date.now()-t0)/1000).toFixed(1)+' s',{hechos:r.hechos,errores:r.errores,atrasos:r.atrasos});
 if(!verificar(E,'el recorte usa las carpetas de la prueba',r.BUFFER.startsWith(DIR)&&r.CLIPS.startsWith(DIR),r.BUFFER))return;
 verificar(E,'corta las dos cámaras 40 s después del pedido',r.hechos.length===2,r.errores);
 for(const n of r.hechos){const m=await analizar(resolve(r.carpeta,n+'.mp4'),camaraDe(n).estado.emitido,hasta);nota(E,'medición de '+n+' respecto del instante pedido',m);
  verificar(E,n+': el clip termina en el instante pedido, no 40 s después',m.fin>=-2&&m.fin<=2,m.fin+' s','entre -2 y 2 s');
  verificar(E,n+': cubre los 15 s previos',m.cubre>=13.5&&m.cubre<=16.5,m.cubre+' s','15 s');}
 fs.rmSync(r.carpeta,{recursive:true,force:true});
}
// Un receptor de una sesión anterior ya ocupa el puerto del iPhone 1: el Director debe usar ese (uno solo escuchando),
// sin relanzar el suyo una y otra vez, y el VAR debe funcionar igual.
async function huerfano(){const E='receptor de una sesión anterior';
 const n=await escuchan(8090);verificar(E,'un solo proceso escucha en el puerto del iPhone 1',n===1,n+' procesos','1');
 await sesionSimulada();await esperar(()=>grabando(),20000,'grabando').then(()=>verificar(E,'graban los dos iPhones (uno por el receptor que ya estaba)',true),x=>verificar(E,'graban los dos iPhones (uno por el receptor que ya estaba)',false,x.message));
 await sleep(22000);
 const {r}=await pedirVar(E,15);verificar(E,'el VAR funciona con las dos cámaras',r.http===200&&!r.d.error&&r.d.hechos?.length===2,r.d.error||r.d.hechos);
 await api('/var/reanudar',{});
 const log=fs.readFileSync(resolve(DIR,'cerritos.log'),'utf8').split('===== arranque').at(-1),caidas=(log.match(/iPhone 1 se detuvo/g)||[]).length;
 verificar(E,'el Director no relanza su receptor una y otra vez',caidas<=1,caidas+' veces','0 o 1');
 verificar(E,'el registro dice que usa el receptor que ya estaba',/ya lo atiende un receptor/.test(log),(log.match(/iPhone 1[^\n]*/g)||[]).slice(0,3));
}
// Cuánto se atrasa el bucle del Director mientras graba (y copia cada trozo de 10 s del búfer a la carpeta del partido).
async function bucle(){const E='bucle del Director al grabar';
 await sesionSimulada();await esperar(()=>grabando(),20000,'grabando');const desde=Date.now();await sleep(75000);
 const ms=fs.readFileSync(resolve(DIR,'bucle.jsonl'),'utf8').trim().split('\n').map(l=>JSON.parse(l)).filter(x=>x.t>=desde+4000),maxs=ms.map(x=>x.max).sort((a,b)=>b-a);
 let trozos=0;const contar=d=>{for(const f of fs.readdirSync(d,{withFileTypes:true})){if(f.isDirectory())contar(resolve(d,f.name));else if(/[\\/]\.cerritos[\\/]pc[\\/]/.test(resolve(d,f.name))&&f.name.endsWith('.ts'))trozos++;}};contar(resolve(DIR,'clips'));
 nota(E,'trozos del búfer copiados a la carpeta del partido',trozos);
 nota(E,'atraso máximo del bucle en cada ventana de 2 s, de mayor a menor (ms)',maxs.slice(0,14));
 verificar(E,'se copiaron trozos durante la medición',trozos>=6,trozos,'6 o más');
 // Lo que se verifica es que no vuelva el bloqueo PERIÓDICO: antes (22-11) el Director guardaba completo.json con fsync
 // en cada lectura del cronómetro, así que casi todas las ventanas de 2 s traían una pausa. Se mira la mediana de los
 // máximos, no el máximo: un guardado suelto por un evento real (abrir o cerrar un tramo) sí bloquea un momento, depende
 // de cuán ocupado esté el disco y se anota solo como dato.
 const mediana=maxs[Math.floor(maxs.length/2)];
 nota(E,'ventanas de 2 s con más de 100 ms de atraso (pausas sueltas, por eventos reales)',maxs.filter(x=>x>100).length+' de '+maxs.length+' (máximo '+maxs[0]+' ms)');
 verificar(E,'grabar no deja pegado al Director cada 2 s (mediana del atraso máximo por ventana)',mediana<=40,mediana+' ms','40 ms o menos');
}
// VAR pedido justo después de que se cae el ffmpeg del búfer de una cámara: lo ya guardado en disco debe servir igual.
async function caida(){const E='búfer recién caído';
 if(!grabando()){await sesionSimulada();await esperar(()=>grabando(),15000,'grabando');}
 await esperar(async()=>(await estado()).var===2,70000,'los dos búferes arriba');await sleep(20000);
 const pids=await pidsFfmpeg('iPhone1');if(!verificar(E,'se encontró el ffmpeg del búfer del iPhone 1',pids.length===1,pids))return;
 try{process.kill(pids[0]);}catch{}const tCaida=Date.now();await sleep(5000);
 const {t0,r}=await pedirVar(E,15);
 if(!verificar(E,'el VAR se guarda con un búfer recién caído',r.http===200&&!r.d.error&&!!r.d.bibliotecaId,r.d.error||r.http)){await api('/var/reanudar',{});return;}
 verificar(E,'el clip trae las dos cámaras (también la del búfer caído)',r.d.hechos?.length===2,r.d.hechos);
 const av=(await estado()).flujo.aviso||'';verificar(E,'se avisa que el video de esa cámara termina antes del pedido',/iPhone 1: su video termina \d+ s antes del pedido/.test(av),av);
 const c=await clipDe(r.d.bibliotecaId);
 for(const a of c.archivos){const m=await analizar(resolve(c.carpeta,a.archivo),camaraDe(a.camara).estado.emitido,t0);nota(E,'medición de '+a.camara,m);
  if(a.camara==='iPhone 1')verificar(E,'iPhone 1: no se pierde lo grabado hasta la caída',m.fin>=(tCaida-t0)/1000-2.5&&m.cubre>=12,{fin:m.fin,cubre:m.cubre,caida:Math.round((tCaida-t0)/100)/10},'termina cerca de la caída y cubre 12 s o más');
  else verificar(E,a.camara+': el clip termina en el instante del pedido',m.fin>=-2&&m.fin<=2,m.fin+' s','entre -2 y 2 s');}
 await api('/var/reanudar',{});
}
// OBS abierto (falso). 1) El director de cámaras no está: el VAR no puede depender de él. 2) El director está al pedir
// y se cae antes de resolver: las cámaras tienen que volver a grabar igual.
async function conobs(){const E='OBS abierto';
 await sesionSimulada();await esperar(()=>grabando(),15000,'grabando');
 await esperar(async()=>(await estado()).obs===true,25000,'el Director ve OBS');await sleep(22000);
 let e=await estado();nota(E,'grabación de OBS antes del VAR',e.obsGrabacion);
 let {t0,r}=await pedirVar(E,15);
 if(verificar(E,'OBS abierto y director de cámaras caído: el VAR se guarda igual',r.http===200&&!r.d.error&&!!r.d.bibliotecaId,r.d.error||r.http)){
  const c=await clipDe(r.d.bibliotecaId);verificar(E,'el clip trae las cámaras y el ángulo «Al aire» de OBS',c.archivos.length===3&&c.archivos.some(a=>a.camara==='Al aire'),c.archivos.map(a=>a.camara));
  const fines={};
  for(const a of c.archivos){const m=await analizar(resolve(c.carpeta,a.archivo),camaraDe(a.camara==='Al aire'?'iPhone 1':a.camara).estado.emitido,t0);nota(E,'medición de '+a.camara,m);fines[a.camara]=m.fin;
   if(a.camara!=='Al aire')verificar(E,a.camara+': el clip termina en el instante del pedido',m.fin>=-2&&m.fin<=2,m.fin+' s','entre -2 y 2 s');}
  // La ventana cambia de ángulo conservando la posición respecto del FINAL: si «Al aire» termina más tarde, al cambiar de pestaña se salta en el tiempo.
  // 2,5 s: el OBS falso arma la repetición con ffmpeg, que con el PC cargado parte tarde (OBS real la saca de memoria).
  // Sin el ancla la diferencia es todo lo que tardó el pedido (1,8 s en vacío, 10 s con el PC ocupado).
  verificar(E,'«Al aire» y las cámaras terminan en el mismo instante (para comparar ángulos)',Math.abs(fines['Al aire']-fines['iPhone 1'])<=2.5,{alAire:fines['Al aire'],camara:fines['iPhone 1']},'2,5 s o menos de diferencia');
  e=await estado();verificar(E,'la grabación de OBS queda en pausa durante el VAR',e.obsGrabacion?.estado==='pausado',e.obsGrabacion?.estado);}
 const can=await api('/var/reanudar',{});nota(E,'cancelar',can.d);
 await esperar(async()=>(await estado()).flujo.fase==='normal'&&grabando(),10000,'reanuda tras cancelar').then(()=>verificar(E,'tras cancelar se reanuda la grabación',true),x=>verificar(E,'tras cancelar se reanuda la grabación',false,x.message));
 // 2) ahora sí hay director de cámaras; se cae a mitad del VAR
 director=await crearDirector();await sleep(8000);
 ({t0,r}=await pedirVar(E,15));
 if(!verificar(E,'con director de cámaras: el VAR se guarda',r.http===200&&!r.d.error&&!!r.d.bibliotecaId,r.d.error||r.http))return;
 verificar(E,'se suspende el director automático durante el VAR',director.modos.at(-1)===false,director.modos);
 const aire=await api('/var/reproducir?aire=1',{});verificar(E,'«Poner al aire» cambia OBS a la escena VAR',aire.http===200&&obs.estado.programa==='VAR',obs.estado.programa);
 const eq=await api('/var/equipo',{lado:'local'});verificar(E,'se elige el equipo',eq.http===200,eq.d);
 await director.cerrar();director=null;nota(E,'el director de cámaras (8096) se cae a mitad del VAR');
 const fin=await api('/var/reanudar',{tenia_razon:true});nota(E,'respuesta al resolver',fin.d);
 const volvio=await esperar(()=>grabando(),8000,'vuelven a grabar').then(()=>true,()=>false);e=await estado();
 verificar(E,'aunque el director de cámaras no responda, al resolver vuelven a grabar los iPhones',volvio,volvio?undefined:e.flujo.error||e.flujo.fase);
 verificar(E,'OBS vuelve a la escena que estaba al aire',obs.estado.programa==='Partido',obs.estado.programa);
 verificar(E,'el VAR queda cerrado',e.flujo.fase==='normal',{fase:e.flujo.fase,error:e.flujo.error});
}
// La ventana real del Director en un navegador sin ventana (el mismo CDP que usa la app para el marcador): se pulsa VAR,
// se elige equipo, se resuelve, y se provocan los estados con problemas para ver qué botones quedan.
async function ventana(){const E='ventana del VAR';
 const exe=navegadorInstalado();if(!exe){nota(E,'no hay Chrome ni Edge instalados: la ventana no se prueba');return;}
 const tempAntes=[process.env.TEMP,process.env.TMP];process.env.TEMP=process.env.TMP=resolve(DIR,'tmp');let cdp;
 // Con el PC muy cargado el navegador puede no alcanzar a arrancar en los 10 s que le da abrirCDP: se reintenta.
 try{for(let i=0;;i++){try{cdp=await abrirCDP(exe);break;}catch(x){if(i>=3)throw x;nota(E,'el navegador no arrancó ('+x.message+'); reintento '+(i+1));await sleep(5000);}}}finally{[process.env.TEMP,process.env.TMP]=tempAntes;}
 const js=async expr=>{const r=await cdp.pedir('Runtime.evaluate',{expression:expr,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
 const leer=()=>js(`(()=>{const d=document.getElementById('revision'),b={};for(const x of d.querySelectorAll('button'))b[x.textContent.trim()]={visible:!x.hidden&&!x.closest('[hidden]'),activo:!x.disabled,on:x.classList.contains('on')};
  return {abierto:d.open,mensaje:d.querySelector('.estado-var')?.textContent||'',pregunta:!!d.querySelector('.pedido-var')&&!d.querySelector('.pedido-var').hidden,video:d.querySelector('video')?.getAttribute('src')||'',botones:b,fase:document.getElementById('fase')?.textContent||''};})()`);
 const pulsar=texto=>js(`(()=>{const x=[...document.getElementById('revision').querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(texto)});if(!x)return 'no existe';if(x.disabled||x.hidden)return 'no disponible';x.click();return 'ok';})()`);
 const hasta=(fn,ms,que)=>esperar(async()=>{const v=await leer();return fn(v)?v:null;},ms,que);
 const util=(v,...nombres)=>Object.fromEntries(nombres.map(n=>[n,v.botones[n]?(v.botones[n].visible?(v.botones[n].activo?'activo':'deshabilitado'):'oculto'):'no existe']));
 try{
  await sesionSimulada();await esperar(()=>grabando(),15000,'grabando');
  await cdp.pedir('Page.enable');await cdp.pedir('Page.navigate',{url:`http://127.0.0.1:${PUERTO}/`});
  await esperar(()=>js(`!!document.getElementById('pedirVar')&&!document.getElementById('pedirVar').disabled&&/Listo/.test(document.getElementById('fase').textContent)`),30000,'la página del Director cargó');await sleep(15000);
  // 1) flujo normal
  await js(`document.getElementById('pedirVar').click()`);
  let v=await hasta(v=>v.abierto&&!!v.video&&/fps|FPS/.test(v.mensaje),30000,'la revisión abre con el clip');
  verificar(E,'al pulsar VAR se abre la revisión con el video y pregunta quién lo pidió',v.pregunta&&/clips\/archivo\//.test(v.video),{mensaje:v.mensaje,pregunta:v.pregunta});
  verificar(E,'sin equipo: MANTIENE/PIERDE apagados, Cancelar disponible, sin botones de emergencia',JSON.stringify(util(v,'MANTIENE VAR','PIERDE VAR','Cancelar revisión y reanudar','Reintentar guardar el clip','Volver a grabar sin avisar a la liga'))===JSON.stringify({'MANTIENE VAR':'deshabilitado','PIERDE VAR':'deshabilitado','Cancelar revisión y reanudar':'activo','Reintentar guardar el clip':'oculto','Volver a grabar sin avisar a la liga':'oculto'}),util(v,'MANTIENE VAR','PIERDE VAR','Cancelar revisión y reanudar','Reintentar guardar el clip','Volver a grabar sin avisar a la liga'));
  verificar(E,'hay una pestaña por cámara',!!v.botones['iPhone 1']&&!!v.botones['iPhone 2'],Object.keys(v.botones).filter(k=>/iPhone/.test(k)));
  verificar(E,'se elige el equipo en la ventana',await pulsar('3 Leches')==='ok');
  v=await hasta(v=>/VAR pedido por 3 Leches/.test(v.mensaje),10000,'la ventana muestra quién lo pidió').catch(()=>leer());
  verificar(E,'la ventana muestra el equipo que lo pidió y habilita la decisión',/VAR pedido por 3 Leches/.test(v.mensaje)&&v.botones['PIERDE VAR']?.activo&&v.botones['3 Leches']?.on,{mensaje:v.mensaje,...util(v,'MANTIENE VAR','PIERDE VAR','Cancelar revisión y reanudar')});
  verificar(E,'PIERDE VAR cierra la revisión',await pulsar('PIERDE VAR')==='ok');
  await hasta(v=>!v.abierto,10000,'la revisión se cierra').then(()=>verificar(E,'al resolver la ventana se cierra sola',true),x=>verificar(E,'al resolver la ventana se cierra sola',false,x.message));
  await esperar(()=>grabando(),8000,'vuelven a grabar');
  // 2) un iPhone no confirma la pausa: el clip está igual y la ventana lo avisa
  iphones[1].estado.ignorarDetener=true;await sleep(3000);
  await js(`document.getElementById('pedirVar').click()`);
  v=await hasta(v=>v.abierto&&!!v.video&&/fps|FPS/.test(v.mensaje),40000,'la revisión abre con el clip aunque un iPhone no pause').catch(()=>leer());
  verificar(E,'con un iPhone que no pausa: hay video y la ventana lo avisa (⚠)',!!v.video&&/⚠.*no confirmaron la pausa/.test(v.mensaje),v.mensaje);
  iphones[1].estado.ignorarDetener=false;iphones[1].estado.grabando=false;
  verificar(E,'Cancelar revisión y reanudar',await pulsar('Cancelar revisión y reanudar')==='ok');await hasta(v=>!v.abierto,10000,'se cierra');await esperar(()=>grabando(),10000,'vuelven a grabar');
  // 3) no hay video (los iPhones dejaron de mandar imagen 25 s): error visible, Reintentar y Cancelar
  for(const i of iphones)i.estado.congelado=true;await sleep(25000);
  // sin búfer vivo la ventana deshabilita el botón VAR (correcto); el pedido entra por la API local, como desde la planilla
  const sinBufer=await js(`document.getElementById('pedirVar').disabled`);nota(E,'botón VAR con las cámaras sin imagen: '+(sinBufer?'deshabilitado':'habilitado'));
  const pe=await api('/var/clip?min=0.25',{});nota(E,'pedido sin video',pe.d);
  v=await hasta(v=>v.abierto&&/VAR: /.test(v.mensaje)&&!/guardando/.test(v.mensaje),30000,'la revisión muestra el error').catch(()=>leer());
  verificar(E,'sin video: el error queda a la vista y se puede reintentar o cancelar',/búfer se detuvo|no hay video/.test(v.mensaje)&&v.botones['Reintentar guardar el clip']?.visible&&v.botones['Cancelar revisión y reanudar']?.activo,{mensaje:v.mensaje,...util(v,'Reintentar guardar el clip','Cancelar revisión y reanudar','Volver a grabar sin avisar a la liga')});
  for(const i of iphones)i.estado.congelado=false;
  verificar(E,'«Reintentar guardar el clip» responde',await pulsar('Reintentar guardar el clip')==='ok');await sleep(4000);v=await leer();
  verificar(E,'el reintento corta la MISMA ventana (sigue sin video de ese instante) y no rompe la revisión',v.abierto&&/VAR: /.test(v.mensaje),v.mensaje);
  verificar(E,'se cancela desde el error',await pulsar('Cancelar revisión y reanudar')==='ok');await hasta(v=>!v.abierto,10000,'se cierra');
  await esperar(async()=>(await estado()).flujo.fase==='normal',8000,'fase normal');
  // 4) VAR de la página (equipo ya marcado) con error de captura: antes no quedaba ningún botón
  await api('/liga/logout',{});const base={fixture_id:901,equipo_local:'Cuervos',equipo_visitante:'3 Leches',periodo:1,updated_at:new Date().toISOString()};
  timer={...base,segundos_base:0,estado:'corriendo',ultimo_cambio:new Date().toISOString(),var_equipo_activo:null};
  await esperar(async()=>/Cuervos vs 3 Leches · corriendo/.test((await estado()).partido||''),20000,'el Director sigue el partido de la página');
  await esperar(async()=>(await estado()).var===2,70000,'los búferes del VAR vuelven a estar arriba');await sleep(3000);
  for(const i of iphones)i.estado.congelado=true;await sleep(25000);
  timer={...base,segundos_base:60,estado:'var',ultimo_cambio:null,var_equipo_activo:'Cuervos'};
  v=await hasta(v=>v.abierto&&/VAR: /.test(v.mensaje)&&!/guardando/.test(v.mensaje),40000,'la revisión se abre sola con el error').catch(()=>leer());
  for(const i of iphones)i.estado.congelado=false;
  verificar(E,'VAR de la página sin video: quedan MANTIENE/PIERDE, Reintentar y la salida de emergencia',v.botones['MANTIENE VAR']?.activo&&v.botones['Reintentar guardar el clip']?.visible&&v.botones['Volver a grabar sin avisar a la liga']?.visible&&v.botones['Cuervos']?.on,{mensaje:v.mensaje,...util(v,'MANTIENE VAR','PIERDE VAR','Cancelar revisión y reanudar','Reintentar guardar el clip','Volver a grabar sin avisar a la liga')});
  verificar(E,'«Volver a grabar sin avisar a la liga» responde',await pulsar('Volver a grabar sin avisar a la liga')==='ok');
  await hasta(v=>!v.abierto,10000,'se cierra').then(()=>verificar(E,'la salida de emergencia cierra la revisión',true),x=>verificar(E,'la salida de emergencia cierra la revisión',false,x.message));
  await esperar(()=>grabando(),12000,'vuelven a grabar').then(()=>verificar(E,'y los iPhones vuelven a grabar aunque la página siga en VAR',true),x=>verificar(E,'y los iPhones vuelven a grabar aunque la página siga en VAR',false,x.message));
  await sleep(7000);const e=await estado();verificar(E,'la página aún en VAR no vuelve a abrir otro VAR',e.flujo.fase==='normal',e.flujo.fase);
  timer={...base,segundos_base:60,estado:'finalizado',ultimo_cambio:null,var_equipo_activo:null};await sleep(4000);
 }finally{cdp.cerrar();}
}
async function sinpartido(){const E='sin partido en el cronómetro';
 await api('/liga/logout',{});timer=null;
 await esperar(async()=>{const e=await estado();return e.flujo.fase==='normal'&&/sin partido/.test(e.partido||'');},20000,'el Director ve que no hay partido al aire');
 await sleep(7000);
 const {r}=await pedirVar(E,6);if(!verificar(E,'el VAR se guarda sin partido al aire',r.http===200&&!r.d.error,r.d.error||r.http))return;
 let fases=[];for(let i=0;i<12;i++){await sleep(1000);fases.push((await estado()).flujo.fase);}
 verificar(E,'la revisión sigue abierta a los 12 s (no se cierra sola)',fases.every(f=>f!=='normal'),fases.join(','),'siempre «listo»');
 if((await estado()).flujo.fase!=='normal')await api('/var/reanudar',{});
}
async function pagina(){const E='VAR marcado en la página';
 await api('/liga/logout',{});await api('/var/config?min=0.5',{});
 const base={fixture_id:900,equipo_local:'Cuervos',equipo_visitante:'3 Leches',updated_at:new Date().toISOString()};
 // 1T en el minuto 10, entretiempo y 2T: el VAR se marca al 1:35 del SEGUNDO tiempo.
 timer={...base,periodo:1,segundos_base:0,estado:'corriendo',ultimo_cambio:new Date(Date.now()-600000).toISOString(),var_equipo_activo:null};
 await esperar(()=>grabando(),20000,'graban al ver el partido corriendo en la página').then(()=>verificar(E,'partido corriendo en la página: graban los iPhones',true),x=>verificar(E,'partido corriendo en la página: graban los iPhones',false,x.message));
 await sleep(6000);
 timer={...base,periodo:1,segundos_base:1380,estado:'entretiempo',ultimo_cambio:null,var_equipo_activo:null};
 await esperar(()=>!iphones.some(i=>i.estado.grabando),20000,'pausa del entretiempo').then(()=>verificar(E,'entretiempo: los iPhones dejan de grabar',true),x=>verificar(E,'entretiempo: los iPhones dejan de grabar',false,x.message));
 // (sin sesión de la liga el Director no manda contexto al iPhone: ese contrato se revisa en el escenario básico)
 timer={...base,periodo:2,segundos_base:0,estado:'corriendo',ultimo_cambio:new Date().toISOString(),var_equipo_activo:null};
 await esperar(()=>grabando(),20000,'graban el 2T').then(()=>verificar(E,'segundo tiempo: vuelven a grabar',true),x=>verificar(E,'segundo tiempo: vuelven a grabar',false,x.message));
 await sleep(14000);
 // el sitio guarda en var_equipo_activo el NOMBRE del equipo (partido-detalle.html: pedirVARTimer)
 const t0=Date.now();timer={...base,periodo:2,segundos_base:95,estado:'var',ultimo_cambio:null,var_equipo_activo:'Cuervos'};
 const e=await esperar(async()=>{const e=await estado();return ['listo','error'].includes(e.flujo.fase)?e:null;},90000,'el Director saca el VAR solo');
 nota(E,'VAR automático listo a los '+((Date.now()-t0)/1000).toFixed(1)+' s de marcarlo en la página',{fase:e.flujo.fase,lado:e.flujo.lado,error:e.flujo.error});
 verificar(E,'el VAR de la página se guarda solo',e.flujo.fase==='listo'&&e.flujo.origen==='pagina',{fase:e.flujo.fase,origen:e.flujo.origen,error:e.flujo.error});
 verificar(E,'el Director sabe que lo pidió el LOCAL (la ventana muestra ese equipo)',e.flujo.lado==='local',e.flujo.lado,'local');
 if(e.flujo.clip?.bibliotecaId){const c=await clipDe(e.flujo.clip.bibliotecaId);verificar(E,'el archivo lleva el nombre del equipo que lo pidió',/VAR \d+' Cuervos/.test(c?.archivo||''),c?.archivo);
  verificar(E,'el clip queda en el 2º tiempo y con el minuto del reloj (1\')',c?.periodo===2&&c?.minuto===1,{periodo:c?.periodo,minuto:c?.minuto},'periodo 2, minuto 1');
  for(const a of c.archivos){const m=await analizar(resolve(c.carpeta,a.archivo),camaraDe(a.camara).estado.emitido,t0);nota(E,'medición de '+a.camara+' (respecto del instante en que se marcó en la página)',m);
   verificar(E,a.camara+': la jugada previa a la marca está en el clip',m.inicio<=-20,m.inicio+' s','empieza 20 s o más antes de la marca');}}
 timer={...base,periodo:2,segundos_base:95,estado:'corriendo',ultimo_cambio:new Date().toISOString(),var_equipo_activo:null};
 await esperar(async()=>(await estado()).flujo.fase==='normal'&&grabando(),15000,'al resolver en la página se reanuda').then(()=>verificar(E,'al resolver en la página el Director reanuda y vuelve a grabar',true),x=>verificar(E,'al resolver en la página el Director reanuda y vuelve a grabar',false,x.message));
 timer={...base,periodo:2,segundos_base:200,estado:'finalizado',ultimo_cambio:null,var_equipo_activo:null};await sleep(5000);
}
async function nopausa(){const E='un iPhone no confirma la pausa';
 await sesionSimulada();await esperar(()=>grabando(),15000,'grabando');await sleep(20000);
 const {t0,r}=await pedirVar(E,15);const e=await estado();
 nota(E,'estado tras el pedido',{fase:e.flujo.fase,error:e.flujo.error,clip:!!e.flujo.clip});
 verificar(E,'el clip del VAR se guarda aunque un iPhone no confirme la pausa',!!e.flujo.clip?.bibliotecaId,e.flujo.error||e.flujo.fase,'clip guardado');
 if(e.flujo.clip?.bibliotecaId)await revisarClip(E,e.flujo.clip.bibliotecaId,t0,15);
 // El ciclo que lee el cronómetro (cada 2 s) no debe quedar esperando al iPhone que no confirma: se mide cuánto tarda
 // el Director en mostrar en /estado un cambio del cronómetro mientras el VAR sigue abierto.
 const tc=Date.now();await api('/var/equipo',{lado:'local'});
 const visto=await esperar(async()=>(await estado()).datosPartido?.estado==='var',40000,'el Director ve el cronómetro en VAR').then(()=>(Date.now()-tc)/1000,()=>40);
 verificar(E,'con un iPhone que no pausa, el Director sigue leyendo el cronómetro a su ritmo',visto<=4.5,visto.toFixed(1)+' s','4,5 s o menos');
 const can=await api('/var/reanudar',{tenia_razon:false});nota(E,'resolver con el iPhone aún sin pausar',can.d);
 const r2=await pedirVar(E,15);const e2=await estado();nota(E,'segundo intento',{fase:e2.flujo.fase,error:e2.flujo.error,clip:!!e2.flujo.clip});
 if(e2.flujo.clip?.bibliotecaId){const c=await clipDe(e2.flujo.clip.bibliotecaId);for(const a of c.archivos){const m=await analizar(resolve(c.carpeta,a.archivo),camaraDe(a.camara).estado.emitido,t0);nota(E,'segundo intento, '+a.camara+' respecto del PRIMER pedido',m);}}
 if((await estado()).flujo.fase!=='normal')await api('/var/reanudar',{});
}
async function vuelta(){const E='búfer circular (da la vuelta)';
 await sesionSimulada();await esperar(()=>grabando(),15000,'grabando');
 nota(E,'búfer de 1 minuto (8 tramos de 10 s): se espera 100 s para que reescriba los primeros');await sleep(100000);
 const {t0,r}=await pedirVar(E,30);
 if(!verificar(E,'el VAR se guarda con el búfer ya reescrito',r.http===200&&!r.d.error&&!!r.d.bibliotecaId,r.d.error||r.http)){await api('/var/reanudar',{});return;}
 await revisarClip(E,r.d.bibliotecaId,t0,30);await api('/var/reanudar',{});
}

// ---------- ejecución ----------
let codigo=0;
try{
 const comunes=ESCENARIOS.filter(e=>['basico','ancla','reinicio','caida','sinpartido','pagina'].includes(e));
 if(comunes.length){console.log('== Director real + 2 iPhones falsos (búfer de 10 min)');await levantar();
  for(const e of comunes){try{await ({basico,ancla,reinicio,caida,sinpartido,pagina})[e]();}catch(x){verificar(e,'el escenario terminó',false,x.message);}}
  await bajar();}
 if(ESCENARIOS.includes('conobs')){console.log('== Director real + OBS falso');await levantar({conObs:true});try{await conobs();}catch(x){verificar('conobs','el escenario terminó',false,x.message);}await bajar();}
 if(ESCENARIOS.includes('ventana')){console.log('== Director real + la ventana en un navegador');await levantar();try{await ventana();}catch(x){verificar('ventana','el escenario terminó',false,x.message);}await bajar();}
 if(ESCENARIOS.includes('huerfano')){console.log('== Director real con un receptor de una sesión anterior en el puerto');try{await levantar({huerfano:true});await huerfano();}catch(x){verificar('huerfano','el escenario terminó',false,x.message);}await bajar();}
 if(ESCENARIOS.includes('bucle')){console.log('== Director real midiendo el atraso de su bucle');await levantar({medirBucle:true});try{await bucle();}catch(x){verificar('bucle','el escenario terminó',false,x.message);}await bajar();}
 if(ESCENARIOS.includes('nopausa')){console.log('== Director real + un iPhone que no confirma la pausa');await levantar({ignorarDetener:true});try{await nopausa();}catch(x){verificar('nopausa','el escenario terminó',false,x.message);}await bajar();}
 if(ESCENARIOS.includes('vuelta')){console.log('== Director real con búfer de 1 minuto');await levantar({varMin:1});try{await vuelta();}catch(x){verificar('vuelta','el escenario terminó',false,x.message);}await bajar();}
}catch(e){console.error('La prueba no pudo correr: '+e.message);codigo=2;}
finally{await bajar().catch(()=>{});servidorLiga.close();}
const fallas=resultados.filter(r=>!r.ok);
fs.writeFileSync(resolve(DIR,'resultado.json'),JSON.stringify({fecha:new Date().toISOString(),escenarios:ESCENARIOS,total:resultados.length,fallas:fallas.length,resultados,notas},null,2));
console.log(`\n${resultados.length-fallas.length} de ${resultados.length} verificaciones correctas. Informe: ${resolve(DIR,'resultado.json')} · registro del Director: ${resolve(DIR,'cerritos.log')}`);
process.exit(codigo||(fallas.length?1:0));
