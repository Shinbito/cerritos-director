#!/usr/bin/env node
// PRUEBA DE PUNTA A PUNTA DEL VAR, SIN HARDWARE.
// Levanta el Director REAL (cerritos.mjs, sin modificar) con dos iPhones falsos que pasan por el receptor REAL
// (recibir_iphone.py --directo) y el ffmpeg REAL del búfer del VAR; pide VAR por la misma API local que usa la ventana y
// mide qué instante cubre cada clip (cada cuadro lleva su número, pruebas-var/iphone-falso.mjs).
// Todo aislado: carpeta de usuario, TEMP, clips, datos locales y liga propios; nunca toca ligacerritos.cl, OBS, el
// gimbal ni el Bluetooth. Se niega a correr si hay un Director o un OBS abiertos (comparten puertos fijos).
//   node apps/lanzador/probar-var.mjs [--dir CARPETA] [--escenarios basico,reinicio,sinpartido,pagina,nopausa,vuelta]
// Sale con código 1 si alguna verificación falla. Informe en <dir>/resultado.json y registro en <dir>/cerritos.log.
import {spawn,execFile} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import net from 'node:net';import http from 'node:http';
import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import {crearIphoneFalso,crearTransferenciaFalsa,leerFila,ANCHO} from './pruebas-var/iphone-falso.mjs';
const AQUI=dirname(fileURLToPath(import.meta.url)),CERRITOS=resolve(AQUI,'cerritos.mjs');
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>=0?process.argv[i+1]:d;};
const FFMPEG=process.env.CERRITOS_FFMPEG||'ffmpeg',FFPROBE=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');
const PY=process.env.CERRITOS_PYTHON||(process.platform==='win32'&&fs.existsSync('D:/futbol-bot/venv/Scripts/python.exe')?'D:/futbol-bot/venv/Scripts/python.exe':process.platform==='win32'?'python':'python3');
const PUERTO=Number(arg('--puerto',8177)),FPS=30;
const ESCENARIOS=String(arg('--escenarios','basico,reinicio,sinpartido,pagina')).split(',').filter(Boolean);
// Salidas en .cache/ del repo (ignorada por git), como las demás pruebas del lanzador.
const DIR=resolve(arg('--dir',resolve(AQUI,'../../.cache/prueba-var')));
const UDID=['00000000-AAAAAAAAAAAAAA01','00000000-AAAAAAAAAAAAAA02'],PUERTOS_IPHONE=[23451,23452];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const abierto=p=>new Promise(r=>{const s=net.createConnection({host:'127.0.0.1',port:p});s.on('connect',()=>{s.destroy();r(true);});s.on('error',()=>r(false));s.setTimeout(700,()=>{s.destroy();r(false);});});
const resultados=[],notas=[];
function verificar(escenario,que,ok,obtenido,esperado){resultados.push({escenario,que,ok:!!ok,obtenido,esperado});console.log(`${ok?'  OK  ':'FALLA '} [${escenario}] ${que}${obtenido!==undefined?' -> '+JSON.stringify(obtenido):''}${!ok&&esperado!==undefined?' (esperado: '+esperado+')':''}`);return !!ok;}
function nota(escenario,texto,datos){notas.push({escenario,texto,datos});console.log(`  ..   [${escenario}] ${texto}${datos!==undefined?' '+JSON.stringify(datos):''}`);}
async function esperar(fn,ms,que){const fin=Date.now()+ms;let ultimo;while(Date.now()<fin){try{ultimo=await fn();if(ultimo)return ultimo;}catch(e){ultimo=e.message;}await sleep(250);}throw Error('No llegó a tiempo ('+ms/1000+' s): '+que);}
async function api(ruta,datos){const r=await fetch(`http://127.0.0.1:${PUERTO}${ruta}`,datos===undefined?{signal:AbortSignal.timeout(20000)}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(datos),signal:AbortSignal.timeout(120000)});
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
for(const d of ['home','tmp','local','clips'])fs.mkdirSync(resolve(DIR,d),{recursive:true});
fs.writeFileSync(resolve(DIR,'local','camaras.json'),JSON.stringify(UDID.map((udid,i)=>({udid,dispositivo:'iPhone falso '+(i+1),id:'iphone'+(i+1),nombre:'iPhone '+(i+1),escena:'Cámara '+(i+1),fuente:'IPhone '+(i+1),puerto:8090+i,gimbal:false}))));
let timer=null;const servidorLiga=http.createServer((q,r)=>{if(q.url.startsWith('/timer')){r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify(timer));}else{r.writeHead(404,{'Content-Type':'application/json'});r.end('{"error":"liga de prueba"}');}});
await new Promise(r=>servidorLiga.listen(0,'127.0.0.1',r));const pLiga=servidorLiga.address().port;
let iphones=[],transferencia=null,cerritos=null,registro=null;
async function levantar({varMin=null,ignorarDetener=false}={}){
 iphones=await Promise.all(PUERTOS_IPHONE.map((puerto,i)=>crearIphoneFalso({puerto,fps:FPS,ignorarDetener:ignorarDetener&&i===1})));transferencia=await crearTransferenciaFalsa({});
 const env={...process.env,USERPROFILE:resolve(DIR,'home'),HOME:resolve(DIR,'home'),TEMP:resolve(DIR,'tmp'),TMP:resolve(DIR,'tmp'),
  CERRITOS_LOCAL_DIR:resolve(DIR,'local'),CERRITOS_CLIPS_DIR:resolve(DIR,'clips'),CERRITOS_TIMER_URL:`http://127.0.0.1:${pLiga}/timer`,CERRITOS_LIGA_URL:`http://127.0.0.1:${pLiga}/api/app/`,
  CERRITOS_PYTHON:PY,PYTHONPATH:resolve(AQUI,'pruebas-var','python'),CERRITOS_PRUEBA_IPHONES:JSON.stringify(Object.fromEntries(UDID.map((u,i)=>[u,'127.0.0.1:'+PUERTOS_IPHONE[i]]))),
  CERRITOS_PUERTO:String(PUERTO),CERRITOS_GIMBAL_SALIDA:'iphone',CERRITOS_NODE:process.execPath,OBS_PASSWORD:'prueba',...(varMin?{CERRITOS_VAR_MIN:String(varMin)}:{})};
 delete env.CERRITOS_LIGA_MOCK;
 registro=fs.createWriteStream(resolve(DIR,'cerritos.log'),{flags:'a'});registro.write(`\n===== arranque ${new Date().toISOString()} varMin=${varMin} ignorarDetener=${ignorarDetener}\n`);
 cerritos=spawn(process.execPath,[CERRITOS],{cwd:AQUI,env,stdio:['ignore','pipe','pipe'],windowsHide:true});cerritos.stdout.pipe(registro,{end:false});cerritos.stderr.pipe(registro,{end:false});
 await esperar(async()=>(await estado()).modelo!==undefined,40000,'el Director no respondió en /estado');
 return esperar(async()=>{const e=await estado();return e.camaras?.filter(c=>c.conectado).length===2&&e.var===2?e:null;},70000,'dos cámaras con video y dos búferes del VAR');
}
async function bajar(){
 if(cerritos){const p=cerritos;cerritos=null;try{await api('/salir',{});}catch{}await Promise.race([new Promise(r=>p.once('exit',r)),sleep(4000)]);
  if(p.exitCode==null)await new Promise(r=>execFile('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true},()=>r()));}
 // ffmpeg o receptores que hayan quedado de ESTA prueba (su línea de órdenes nombra la carpeta de la prueba)
 await new Promise(r=>execFile('powershell',['-NoProfile','-Command',`Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${DIR.replace(/'/g,"''")}*' -and $_.ProcessId -ne ${process.pid} -and $_.Name -match 'ffmpeg|python' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`],{windowsHide:true},()=>r()));
 for(const i of iphones)await i.cerrar();iphones=[];if(transferencia){await transferencia.cerrar();transferencia=null;}registro?.end();await sleep(800);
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
async function revisarClip(esc,id,t0,segundos,{finMin=-2,finMax=1,cubreMin=segundos-1.5}={}){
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
 const eq=await api('/var/equipo',{lado:'visita'});verificar(E,'se elige el equipo (visita) y se avisa a la liga',eq.http===200&&eq.d.lado==='visita',eq.d);
 // datosPartido se refresca con la lectura del cronómetro (cada 2 s)
 e=await esperar(async()=>{const e=await estado();return e.datosPartido?.estado==='var'?e:null;},6000,'la liga en VAR').catch(()=>estado());
 verificar(E,'la liga queda en VAR con el equipo',e.datosPartido?.estado==='var'&&e.flujo.lado==='visita',{estado:e.datosPartido?.estado,lado:e.flujo.lado});
 const c2=await clipDe(r.d.bibliotecaId);verificar(E,'el archivo toma el nombre del equipo',/3 Leches/.test(c2?.archivo||''),c2?.archivo);
 const aire=await api('/var/reproducir?aire=1',{});verificar(E,'«Poner al aire» sin OBS no rompe la revisión',aire.http===200,aire.d);
 const fin=await api('/var/reanudar',{tenia_razon:false});verificar(E,'PIERDE VAR resuelve',fin.http===200&&fin.d.ok===true,fin.d);
 await esperar(()=>grabando(),8000,'los iPhones vuelven a grabar').then(()=>verificar(E,'al resolver vuelven a grabar los dos iPhones',true),x=>verificar(E,'al resolver vuelven a grabar los dos iPhones',false,x.message));
 e=await esperar(async()=>{const e=await estado();return e.datosPartido?.estado==='corriendo'?e:null;},6000,'la liga corriendo').catch(()=>estado());
 verificar(E,'fase normal y partido corriendo',e.flujo.fase==='normal'&&e.datosPartido?.estado==='corriendo',{fase:e.flujo.fase,estado:e.datosPartido?.estado});
 verificar(E,'la planilla marca USADO el VAR de la visita (var_visitante_disponible)',e.datosPartido?.var_visitante_disponible===false,{var_visitante_disponible:e.datosPartido?.var_visitante_disponible,var_visita_disponible:e.datosPartido?.var_visita_disponible},'false');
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
  verificar(E,a.camara+': el clip llega hasta el instante del pedido',m.fin>=-2&&m.fin<=1,m.fin+' s','entre -2 y 1 s');
  verificar(E,a.camara+': trae al menos lo grabado desde el reinicio',m.cubre>=7,m.cubre+' s','7 s o más');
  verificar(E,a.camara+': cuadros en orden',m.retrocesos===0,m.retrocesos+' retrocesos');}
 const can=await api('/var/reanudar',{});verificar(E,'«Cancelar revisión» (sin equipo) reanuda',can.http===200&&can.d.ok===true,can.d);
 await esperar(()=>grabando(),8000,'vuelven a grabar').then(()=>verificar(E,'tras cancelar vuelven a grabar',true),x=>verificar(E,'tras cancelar vuelven a grabar',false,x.message));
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
 const cierre=transferencia.contextos.filter(c=>c.fixture===900&&c.cerrar_periodo===true);verificar(E,'el entretiempo sí cierra el periodo en el iPhone',cierre.length>0,cierre.map(c=>c.camara+' P'+c.periodo));
 timer={...base,periodo:2,segundos_base:0,estado:'corriendo',ultimo_cambio:new Date().toISOString(),var_equipo_activo:null};
 await esperar(()=>grabando(),20000,'graban el 2T').then(()=>verificar(E,'segundo tiempo: vuelven a grabar',true),x=>verificar(E,'segundo tiempo: vuelven a grabar',false,x.message));
 await sleep(14000);
 // el sitio guarda en var_equipo_activo el NOMBRE del equipo (partido-detalle.html: pedirVARTimer)
 const t0=Date.now();timer={...base,periodo:2,segundos_base:95,estado:'var',ultimo_cambio:null,var_equipo_activo:'Cuervos'};
 const e=await esperar(async()=>{const e=await estado();return ['listo','error'].includes(e.flujo.fase)?e:null;},30000,'el Director saca el VAR solo');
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
 const can=await api('/var/reanudar',{});nota(E,'cancelar tras el error',can.d);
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
 const comunes=ESCENARIOS.filter(e=>['basico','reinicio','sinpartido','pagina'].includes(e));
 if(comunes.length){console.log('== Director real + 2 iPhones falsos (búfer de 10 min)');await levantar();
  for(const e of comunes){try{await ({basico,reinicio,sinpartido,pagina})[e]();}catch(x){verificar(e,'el escenario terminó',false,x.message);}}
  await bajar();}
 if(ESCENARIOS.includes('nopausa')){console.log('== Director real + un iPhone que no confirma la pausa');await levantar({ignorarDetener:true});try{await nopausa();}catch(x){verificar('nopausa','el escenario terminó',false,x.message);}await bajar();}
 if(ESCENARIOS.includes('vuelta')){console.log('== Director real con búfer de 1 minuto');await levantar({varMin:1});try{await vuelta();}catch(x){verificar('vuelta','el escenario terminó',false,x.message);}await bajar();}
}catch(e){console.error('La prueba no pudo correr: '+e.message);codigo=2;}
finally{await bajar().catch(()=>{});servidorLiga.close();}
const fallas=resultados.filter(r=>!r.ok);
fs.writeFileSync(resolve(DIR,'resultado.json'),JSON.stringify({fecha:new Date().toISOString(),escenarios:ESCENARIOS,total:resultados.length,fallas:fallas.length,resultados,notas},null,2));
console.log(`\n${resultados.length-fallas.length} de ${resultados.length} verificaciones correctas. Informe: ${resolve(DIR,'resultado.json')} · registro del Director: ${resolve(DIR,'cerritos.log')}`);
process.exit(codigo||(fallas.length?1:0));
