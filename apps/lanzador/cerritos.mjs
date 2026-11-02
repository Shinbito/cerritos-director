// Cerritos: TODO en una ventana (Windows y Mac). Arranca y vigila:
//   - un receptor por iPhone conectado por USB (recibir_iphone.py, puertos 8090, 8091, ...)
//   - el control del gimbal por Bluetooth (solo Windows: gimbal_ble.py; en el Mac lo hace la app TOKQI)
//   - el panel del gimbal (prueba_gimbal.mjs, 8095) y el director de OBS (main.mjs, 8096, cuando OBS responde)
// y sirve la ventana principal en http://127.0.0.1:8099/ con pestanas Gimbal / Director y el selector Dia / Noche
// (cambia el modelo reiniciando solo el gimbal y el director).
// Uso: node cerritos.mjs [--abrir]   (--abrir: abre la ventana y apaga todo cuando se cierra)
import {spawn,execFile} from 'node:child_process';import http from 'node:http';import net from 'node:net';import fs from 'node:fs';
import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';import * as VAR from './var.mjs';import {Partido,texto as textoPartido} from './partido.mjs';
import {perfilesModelo,argumentosModelo} from '../gimbal-director/live/perfiles_modelo.mjs';
import {rutaModelo} from '../gimbal-director/live/detector.mjs';
const APPS=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const LIVE=resolve(APPS,'gimbal-director/live'),RECEPTOR=resolve(APPS,'iphone-obs/windows-python/recibir_iphone.py');
VAR.usarWs(LIVE);let ffmpegOk=false,varOcupado=false;
const WIN=process.platform==='win32';
const PY=WIN&&fs.existsSync('D:/futbol-bot/venv/Scripts/python.exe')?'D:/futbol-bot/venv/Scripts/python.exe':(WIN?'python':'python3');
// contrasena de OBS: la guardada con setx OBS_PASSWORD (si el programa se abrio sin ella en el entorno)
if(WIN&&!process.env.OBS_PASSWORD){try{const {execFileSync}=await import('node:child_process');
 const m=execFileSync('reg',['query','HKCU\\Environment','/v','OBS_PASSWORD'],{windowsHide:true}).toString().match(/OBS_PASSWORD\s+REG_\w+\s+(.*)/);
 if(m)process.env.OBS_PASSWORD=m[1].trim();}catch{}}
// Mac (o si falta): archivo obs_password.txt junto a este programa (no se sube a git)
if(!process.env.OBS_PASSWORD){try{process.env.OBS_PASSWORD=fs.readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'obs_password.txt'),'utf8').trim();}catch{}}
const PUERTO=8099;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const hijos=new Map();let modelo='v3',iphones=[],obsListo=false;const registro=[];
function log(t){const l=new Date().toLocaleTimeString('es-CL')+' '+t;registro.unshift(l);registro.length=Math.min(registro.length,60);console.log(l);}
function lanzar(nombre,cmd,args,cwd){parar(nombre);const p=spawn(cmd,args,{cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});
 const fin=t=>{if(hijos.get(nombre)===p){hijos.delete(nombre);log(`${nombre} se detuvo${t?': '+t:''}`);}};
 // del error se muestra la linea util (no "Node.js v22...")
 let err='';p.stderr.on('data',d=>{err=(err+d).slice(-1500);});p.stdout.on('data',()=>{});
 p.on('exit',c=>fin(c?(err.split('\n').map(l=>l.trim()).filter(l=>/error|OBS|cerr/i.test(l)).pop()||err.trim().split('\n').pop()):''));p.on('error',e=>fin(e.message));
 hijos.set(nombre,p);log('arranca '+nombre);return p;}
function parar(nombre){const p=hijos.get(nombre);if(p){hijos.delete(nombre);try{p.kill();}catch{}}}
function pararTodo(){for(const n of [...hijos.keys()])parar(n);}
const abierto=puerto=>new Promise(r=>{const s=net.createConnection({host:'127.0.0.1',port:puerto});s.on('connect',()=>{s.destroy();r(true);});s.on('error',()=>r(false));s.setTimeout(800,()=>{s.destroy();r(false);});});
const listar=()=>new Promise(r=>execFile(PY,[RECEPTOR,'--listar'],{windowsHide:true,timeout:15000},(e,out)=>r(((out||'').match(/^[0-9A-Fa-f-]{20,}/gm))||[])));
// quedaron procesos de una sesion anterior (o de los .exe viejos): se cierran para que esta ventana los maneje
function limpiarViejos(){if(!WIN)return Promise.resolve();return new Promise(r=>execFile('powershell',['-NoProfile','-Command',
 "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'recibir_iphone|gimbal_ble|prueba_gimbal|main.mjs|cerritos.mjs|iniciar.ps1' -and $_.ProcessId -ne "+process.pid+" } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"],{windowsHide:true},()=>r()));}

async function vigilarIphones(){while(true){const ahora=await listar();
 for(const u of ahora)if(!iphones.includes(u)){iphones.push(u);}  // el orden queda fijo: iPhone 1 = primero que se vio
 iphones.forEach((u,i)=>{const n='iPhone '+(i+1);if(ahora.includes(u)&&!hijos.has(n))lanzar(n,PY,['-u',RECEPTOR,'--udid',u,'--puerto',String(8090+i)],dirname(RECEPTOR));});
 // VAR: un ffmpeg por camara guarda los ultimos minutos (cuando su receptor ya esta sirviendo)
 if(ffmpegOk)for(const [i] of iphones.entries()){const n='iPhone '+(i+1);
  if(hijos.has(n)&&!hijos.has('VAR '+n)&&await abierto(8090+i))lanzar('VAR '+n,VAR.FFMPEG,VAR.argsBuffer(8090+i,VAR.carpetaCam(n)),APPS);}
 if(iphones.length&&!hijos.has('gimbal'))lanzarGimbal();
 await sleep(5000);}}
const puertosCam=()=>iphones.map((_,i)=>8090+i).join(',');
function lanzarGimbal(){if(!iphones.length)return;lanzar('gimbal','node',['prueba_gimbal.mjs',...argumentosModelo(modelo),'--fuente','http://127.0.0.1:8090','--camaras',puertosCam(),'--puerto','8095'],LIVE);}
function lanzarDirector(){lanzar('director','node',['main.mjs',...argumentosModelo(modelo),'--config','config.dos.json'],LIVE);}
async function vigilarObs(){while(true){const antes=obsListo;obsListo=await abierto(4455);
 if(obsListo&&!hijos.has('director')&&iphones.length)lanzarDirector();
 // al conectar OBS se enciende su bufer de repeticion (lo que sale al aire, para el VAR)
 if(obsListo&&!antes)VAR.obsActivarRepeticion().then(log,e=>log('VAR: OBS '+e.message));
 await sleep(4000);}}
// clip del VAR: las camaras (siempre) + lo que salio al aire (si OBS tiene el bufer de repeticion encendido)
async function sacarVar(min){if(varOcupado)return {error:'ya se está sacando un clip'};varOcupado=true;
 try{const camaras=[...hijos.keys()].filter(n=>n.startsWith('VAR ')).map(n=>n.slice(4));
  if(!ffmpegOk)return {error:'falta ffmpeg (Mac: brew install ffmpeg)'};
  const r=await VAR.sacarClip(camaras,min);r.obs=false;
  if(obsListo){try{await VAR.obsGuardarRepeticion(r.carpeta);r.obs=true;}catch(e){r.errores.push('al aire: '+e.message);}}
  if(!r.hechos.length&&!r.obs){fs.rmSync(r.carpeta,{recursive:true,force:true});
   return {error:'no hay video guardado todavía'+(r.errores.length?' ('+r.errores.join('; ')+')':'')};}
  log(`VAR ${r.momento}: ${r.hechos.length} cámara(s)${r.obs?' + al aire':''}, ${r.segundos} s`);return r;}
 finally{varOcupado=false;}}
// --- Partido en vivo (pagina de la liga): el iPhone graba solo segun el cronometro (reglas en partido.mjs).
const TIMER_URL=process.env.CERRITOS_TIMER_URL||'https://liga-web.srv1727399.hstgr.cloud/api/en-vivo/timer';
const auto={grabar:true,var:true};const PARTIDO=new Partido();let partido=null,partidoErr='',varMin=1;
async function ordenIphones(grabar){for(const [i] of iphones.entries()){const n='iPhone '+(i+1),port=8090+i;if(!hijos.has(n))continue;
 try{const e=await (await fetch(`http://127.0.0.1:${port}/estado`,{signal:AbortSignal.timeout(2000)})).json();
  // se repite en cada consulta hasta que el iPhone confirme (por si se reconecta o no tenia imagen todavia)
  if(e.conectado&&e.grabando!==grabar){const r=await fetch(`http://127.0.0.1:${port}/${grabar?'grabar':'detener'}`,{method:'POST',headers:{'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});
   if(r.ok)log(`${n}: ${grabar?'empieza a grabar':'deja de grabar'} (partido)`);}}catch{}}}
async function vigilarPartido(){while(true){let t;
 try{const r=await fetch(TIMER_URL,{signal:AbortSignal.timeout(4000),headers:{'Cache-Control':'no-store'}});if(!r.ok)throw Error('HTTP '+r.status);
  t=await r.json();partido=t;partidoErr='';}
 catch(e){partidoErr=e.message;await sleep(2000);continue;} // sin respuesta de la pagina: no se cambia nada
 const d=PARTIDO.paso(t,Date.now(),{autoGrabar:auto.grabar,autoVar:auto.var});d.eventos.forEach(log);
 if(d.grabar!==null&&(auto.grabar||d.grabar===false))ordenIphones(d.grabar);
 if(d.var)sacarVar(varMin).then(r=>r&&r.error&&log('VAR: '+r.error));
 await sleep(2000);}}
function cambiarModelo(m){if(m===modelo)return;modelo=m;log('modelo '+m+' ('+perfilesModelo[m]+')');
 if(hijos.has('gimbal'))lanzarGimbal();if(hijos.has('director'))lanzarDirector();}

const PAGINA=`<!doctype html><html lang="es"><meta charset="utf-8"><link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700;800&family=Space+Mono:wght@400;700&family=Arimo:wght@400;600;700&display=swap" rel="stylesheet"><title>Cerritos</title><style>
:root{--pro-bg:#111315;--pro-surface:#1F2328;--pro-surface-alt:#181B1F;--pro-border:#3A4047;--pro-divider:#292E34;--pro-text:#F7F5EF;
 --pro-text-secondary:#D9D9D4;--pro-text-muted:#8D9295;--pro-gold-300:#D2B273;--pro-gold-500:#B08A2E;--pro-success:#39705A;--pro-danger:#9B4545}
body{background:var(--pro-bg)!important;color:var(--pro-text-secondary)!important;font-family:"Helvetica Neue",Helvetica,Arimo,Arial,sans-serif!important}
h1{font-family:'Barlow Condensed',Arimo,sans-serif!important;font-weight:800!important;text-transform:uppercase;letter-spacing:.01em;color:var(--pro-text)!important}
h3,.k,.tag,.lbl{font-family:'Space Mono',monospace!important;font-weight:700;letter-spacing:.14em!important;text-transform:uppercase}
h3,.k,.lbl{color:var(--pro-gold-300)!important}
button{font-family:Arimo,Arial,sans-serif!important;font-weight:700!important;border-radius:8px!important;transition:filter .15s}button:hover:not(:disabled){filter:brightness(1.12)}
header{background:var(--pro-surface)!important;border-bottom:1px solid var(--pro-border)!important}
header{gap:8px!important}.escudo{height:34px;margin-right:6px}h1 small{font:700 11px "Space Mono",monospace;letter-spacing:.14em;color:var(--pro-gold-300);margin-left:8px}
button[data-t]{background:transparent!important;border:1px solid var(--pro-border)!important;color:var(--pro-text-secondary)!important}button[data-t].on{background:var(--pro-gold-500)!important;border-color:var(--pro-gold-500)!important;color:var(--pro-bg)!important}
#aviso{font-family:"Barlow Condensed";font-size:26px!important;color:var(--pro-text)}

html,body{margin:0;height:100%;background:#111315;color:#F7F5EF;font:14px Arial;overflow:hidden}
header{display:flex;align-items:center;gap:10px;padding:8px 14px;background:#1F2328;border-bottom:1px solid #3A4047}
h1{margin:0 14px 0 0;font:800 20px Arial;letter-spacing:.03em}button{font:600 14px Arial;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;background:#292E34;color:#F7F5EF}
button.on{background:#B08A2E;color:#111315}button[data-a].on{background:#39705A!important;border-color:#39705A!important;color:#F7F5EF!important}.sep{width:1px;height:26px;background:#3A4047;margin:0 6px}#est{margin-left:auto;font:12px monospace;color:#8D9295;text-align:right}
iframe{border:0;width:100%;height:calc(100% - 51px);display:none;background:#111315}iframe.on{display:block}
#aviso{display:none;padding:40px;font-size:16px;line-height:1.6}#aviso.on{display:block}</style>
<header><img class="escudo" src="/escudo.png" alt=""><h1>CERRITOS PRO<small>TRANSMISIÓN</small></h1><button data-t="gimbal" class="on">Gimbal</button><button data-t="director">Director</button><button data-t="var" title="Tecla V: saca un clip de los últimos minutos">⏪ VAR</button><span class="sep"></span>
<label>Modelo <select id="modelo"><option value="v3">Día (Medium)</option><option value="v2">Noche (Medium)</option><option value="v4_nano">Nano (gimbal, 448)</option><option value="v4_small">Small (448)</option></select></label><span class="sep"></span><button data-a="grabar" title="El iPhone graba solo desde Iniciar 1er tiempo hasta Finalizar (página de la liga)">● Auto-grabar</button><button data-a="var" title="Cuando se marca VAR en la página, saca el clip solo">Auto-VAR</button><span id="est"></span><button id="salir" title="Apaga cámaras, gimbal y director">Salir</button></header>
<iframe id="f_gimbal" class="on" src="about:blank"></iframe><iframe id="f_director" src="about:blank"></iframe><iframe id="f_var" src="about:blank"></iframe><div id="aviso"></div>
<script>let pest='gimbal',ultimo={};const url={gimbal:'http://127.0.0.1:8095/',director:'http://127.0.0.1:8096/',var:'/var'};
function mostrar(){const e=ultimo,listo=pest==='var'?true:pest==='gimbal'?e.gimbal:e.director;document.querySelectorAll('[data-t]').forEach(b=>b.classList.toggle('on',b.dataset.t===pest));
 for(const t of ['gimbal','director','var']){const f=document.getElementById('f_'+t);const ver=t===pest&&listo;f.classList.toggle('on',ver);
  if(ver&&f.src==='about:blank')f.src=url[t]+'?'+Date.now();if(!(t===pest?listo:true))f.src='about:blank';}
 const a=document.getElementById('aviso');a.classList.toggle('on',!listo);
 a.textContent=!e.iphones?'Esperando iPhones por USB: conéctalos, desbloquéalos y abre Cerritos Camera.':
  pest==='director'&&!e.obs?'OBS no responde: abre OBS y activa Herramientas > Configuración del servidor WebSocket. El director arranca solo.':'Arrancando… (unos segundos)';}
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{pest=b.dataset.t;mostrar();enfocar();});
// teclado: flechas, A, 1, 2... funcionan siempre (aunque el foco este en la barra de arriba): se reenvian a la pestana activa
const activa=()=>document.getElementById('f_'+pest);
function enfocar(){try{activa().contentWindow.focus();}catch(e){}}
for(const f of document.querySelectorAll('iframe'))f.addEventListener('load',()=>{if(f.classList.contains('on'))enfocar();});
// VAR: tecla V en cualquier pestana (los paneles avisan con postMessage cuando el foco esta adentro)
let varMsg='';async function sacarVar(){varMsg='VAR: sacando clip…';
 try{const r=await (await fetch('/var/clip?min='+(localStorage.varMin||'1'),{method:'POST',headers:{'X-Cerritos':'1'}})).json();
  varMsg=r.error?'VAR: '+r.error:'VAR listo: '+r.hechos.length+' cámara(s)'+(r.obs?' + al aire':'')+' (pestaña VAR)';
  try{document.getElementById('f_var').contentWindow.postMessage({tipo:'var-hecho'},'*');}catch(err){}}catch(err){varMsg='VAR: '+err.message;}}
addEventListener('message',e=>{const desde=[...document.querySelectorAll('iframe')].some(f=>f.contentWindow===e.source);
 if(desde&&e.data&&e.data.tipo==='var')sacarVar();});
for(const tipo of ['keydown','keyup'])addEventListener(tipo,e=>{if(e.key==='v'||e.key==='V'){if(tipo==='keydown'&&!e.repeat)sacarVar();return;}
 if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key))e.preventDefault();
 try{activa().contentWindow.postMessage({tipo:'tecla',evento:tipo,key:e.key},'*');}catch(err){}});
document.getElementById('salir').onclick=async()=>{if(!confirm('¿Apagar Cerritos? Se detienen las cámaras, el gimbal y el director.'))return;
 await fetch('/salir',{method:'POST',headers:{'X-Cerritos':'1'}}).catch(()=>{});document.body.innerHTML='<h1 style="padding:40px">Cerritos apagado. Ya puedes cerrar esta ventana.</h1>';};
document.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>fetch('/auto?'+b.dataset.a+'='+(b.classList.contains('on')?0:1),{method:'POST',headers:{'X-Cerritos':'1'}}));
document.getElementById('modelo').onchange=async e=>{const r=await fetch('/modelo?m='+encodeURIComponent(e.target.value),{method:'POST',headers:{'X-Cerritos':'1'}});
 if(!r.ok){varMsg=await r.text();return;}for(const t of ['gimbal','director'])document.getElementById('f_'+t).src='about:blank';};
async function tick(){try{const e=await (await fetch('/estado')).json();
 // al reiniciarse un panel (cambio de modelo) se recarga su pestana
 for(const t of ['gimbal','director'])if(ultimo[t]&&!e[t])document.getElementById('f_'+t).src='about:blank';ultimo=e;
 document.getElementById('modelo').value=e.modelo;
 document.querySelectorAll('[data-a]').forEach(b=>b.classList.toggle('on',!!(e.auto&&e.auto[b.dataset.a])));
 document.getElementById('est').innerHTML='modelo '+e.modelo+' · iPhones '+e.iphones+' · OBS '+(e.obs?'conectado':'no')+' · VAR '+(e.var?e.var+' cám.':'no')+'<br>'+(e.grabando?'● GRABANDO · ':'')+e.partido+'<br>'+(varMsg||e.registro[0]||'');
 mostrar();}catch(err){}setTimeout(tick,1000);}tick();</script>`;
// ventana propia (sin barra del navegador) con perfil propio: el navegador termina al cerrarla y entonces se apaga todo.
// Windows: Edge (viene con Windows). Mac: Chrome o Edge si estan instalados; si no, el navegador normal (cerrar con Salir).
function abrirVentana(apagarAlCerrar){const url='http://127.0.0.1:'+PUERTO+'/';
 const candidatos=WIN?[(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)')+'/Microsoft/Edge/Application/msedge.exe']
  :['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
 const nav=candidatos.find(c=>fs.existsSync(c));
 const perfil=WIN?resolve(process.env.LOCALAPPDATA||'.','CerritosApp'):resolve(process.env.HOME||'/tmp','Library/Application Support/CerritosApp');
 if(!nav){spawn(WIN?'explorer':'open',[url],{stdio:'ignore'});return;}
 const t0=Date.now();const v=spawn(nav,['--app='+url,'--user-data-dir='+perfil,'--window-size=1500,980','--no-first-run'],{stdio:'ignore'});
 v.on('exit',()=>{if(!apagarAlCerrar)return;
  // si termina enseguida, la ventana ya estaba abierta y el navegador solo la trajo al frente: no se apaga nada
  if(Date.now()-t0<5000){log('la ventana ya estaba abierta (usa Salir para apagar)');return;}
  log('ventana cerrada: apagando');pararTodo();setTimeout(()=>process.exit(0),500);});}
// Cerritos ya estaba abierto (doble clic otra vez): solo se muestra su ventana
if(await abierto(PUERTO)){if(process.argv.includes('--abrir'))abrirVentana(false);console.log('Cerritos ya estaba abierto');process.exit(0);}
http.createServer(async (q,r)=>{
 if(q.url.startsWith('/estado')){const [g,d]=await Promise.all([abierto(8095),abierto(8096)]);
  r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({modelo,iphones:iphones.length,obs:obsListo,gimbal:g&&hijos.has('gimbal'),director:d&&hijos.has('director'),
   var:[...hijos.keys()].filter(n=>n.startsWith('VAR ')).length,auto,partido:partidoErr?'página de la liga no responde: '+partidoErr:textoPartido(partido),grabando:PARTIDO.grabando,registro}));}
 // VAR: pagina, lista de clips, videos (con Range), sacar clip, abrir carpeta
 if(q.url==='/var'||q.url.startsWith('/var?')){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return r.end(VAR.PAGINA_VAR);}
 if(q.url.startsWith('/var/lista')){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(VAR.listarClips()));}
 if(q.url.startsWith('/var/video/')){const [m,f]=q.url.slice(11).split('?')[0].split('/').map(decodeURIComponent);return VAR.servirVideo(q,r,m,f||'');}
 if(q.method==='POST'&&q.url.startsWith('/var/')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  if(q.url.startsWith('/var/carpeta')){VAR.abrirCarpeta(VAR.CLIPS);r.writeHead(200);return r.end('ok');}
  if(q.url.startsWith('/var/clip')){const min=Number(new URL(q.url,'http://x').searchParams.get('min'))||1;varMin=min;
   const res=await sacarVar(min).catch(e=>({error:e.message}));r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(res));}}
 if(q.method==='POST'&&q.url.startsWith('/salir')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  r.writeHead(200);r.end('ok');log('Salir: apagando');pararTodo();setTimeout(()=>process.exit(0),500);return;}
 if(q.method==='POST'&&q.url.startsWith('/auto')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const sp=new URL(q.url,'http://x').searchParams;for(const k of ['grabar','var'])if(sp.has(k))auto[k]=sp.get(k)==='1';
  if(!auto.grabar&&PARTIDO.fixture){log('grabación automática apagada (el iPhone sigue como está)');PARTIDO.soltar();}
  log(`automático: grabar ${auto.grabar?'sí':'no'} · VAR ${auto.var?'sí':'no'}`);r.writeHead(200);return r.end('ok');}
 if(q.method==='POST'&&q.url.startsWith('/modelo')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const m=new URL(q.url,'http://x').searchParams.get('m');
  if(!Object.hasOwn(perfilesModelo,m)){r.writeHead(400);return r.end('Modelo desconocido');}
  if(m.startsWith('v4_')){try{rutaModelo(LIVE,{modelo:m,resolucion:448});}catch(e){r.writeHead(400);return r.end(e.message);}}
  cambiarModelo(m);r.writeHead(200);return r.end('ok');}
 if(q.url.startsWith('/escudo.png')){r.writeHead(200,{'Content-Type':'image/png','Cache-Control':'max-age=86400'});return r.end(fs.readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'escudo-cerritos-pro.png')));}
 r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(PAGINA);
}).listen(PUERTO,'127.0.0.1');

await limpiarViejos();
log('Cerritos listo: http://127.0.0.1:'+PUERTO+'/');
VAR.limpiarBuffer();ffmpegOk=await VAR.hayFfmpeg();
log(ffmpegOk?`VAR: guarda los últimos ${VAR.MAX_MIN} min de cada cámara; clips en ${VAR.CLIPS}`:'VAR apagado: falta ffmpeg (Mac: brew install ffmpeg)');
if(WIN)lanzar('control gimbal (Bluetooth)',PY,['-u',resolve(APPS,'gimbal-director/windows/gimbal_ble.py')],resolve(APPS,'gimbal-director/windows'));
vigilarIphones();vigilarObs();vigilarPartido();
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{pararTodo();process.exit(0);});
process.on('exit',pararTodo);
if(process.argv.includes('--abrir')){await sleep(1500);abrirVentana(true);}
