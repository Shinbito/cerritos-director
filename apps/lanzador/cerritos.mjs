// Cerritos: TODO en una ventana (Windows y Mac). Arranca y vigila:
//   - un receptor por iPhone conectado por USB (recibir_iphone.py, puertos 8090, 8091, ...)
//   - el control del gimbal por Bluetooth (solo Windows: gimbal_ble.py; en el Mac lo hace la app TOKQI)
//   - el panel del gimbal (prueba_gimbal.mjs, 8095) y el director de OBS (main.mjs, 8096, cuando OBS responde)
// y sirve la ventana principal en http://127.0.0.1:8099/ con pestanas Gimbal / Director y el selector Dia / Noche
// (cambia el modelo reiniciando solo el gimbal y el director).
// Uso: node cerritos.mjs [--abrir]   (--abrir: abre la ventana y apaga todo cuando se cierra)
import {spawn,execFile} from 'node:child_process';import http from 'node:http';import net from 'node:net';import fs from 'node:fs';
import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const APPS=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const LIVE=resolve(APPS,'gimbal-director/live'),RECEPTOR=resolve(APPS,'iphone-obs/windows-python/recibir_iphone.py');
const WIN=process.platform==='win32';
const PY=WIN&&fs.existsSync('D:/futbol-bot/venv/Scripts/python.exe')?'D:/futbol-bot/venv/Scripts/python.exe':(WIN?'python':'python3');
// contrasena de OBS: la guardada con setx OBS_PASSWORD (si el programa se abrio sin ella en el entorno)
if(WIN&&!process.env.OBS_PASSWORD){try{const {execFileSync}=await import('node:child_process');
 const m=execFileSync('reg',['query','HKCU\\Environment','/v','OBS_PASSWORD'],{windowsHide:true}).toString().match(/OBS_PASSWORD\s+REG_\w+\s+(.*)/);
 if(m)process.env.OBS_PASSWORD=m[1].trim();}catch{}}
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
 if(iphones.length&&!hijos.has('gimbal'))lanzarGimbal();
 await sleep(5000);}}
const puertosCam=()=>iphones.map((_,i)=>8090+i).join(',');
function lanzarGimbal(){if(!iphones.length)return;lanzar('gimbal','node',['prueba_gimbal.mjs','--modelo',modelo,'--fuente','http://127.0.0.1:8090','--camaras',puertosCam(),'--puerto','8095'],LIVE);}
function lanzarDirector(){lanzar('director','node',['main.mjs','--modelo',modelo,'--config','config.dos.json'],LIVE);}
async function vigilarObs(){while(true){obsListo=await abierto(4455);
 if(obsListo&&!hijos.has('director')&&iphones.length)lanzarDirector();
 await sleep(4000);}}
function cambiarModelo(m){if(m===modelo)return;modelo=m;log('modelo '+m+(m==='v2'?' (noche)':' (día)'));
 if(hijos.has('gimbal'))lanzarGimbal();if(hijos.has('director'))lanzarDirector();}

const PAGINA=`<!doctype html><html lang="es"><meta charset="utf-8"><title>Cerritos</title><style>
html,body{margin:0;height:100%;background:#111315;color:#F7F5EF;font:14px Arial;overflow:hidden}
header{display:flex;align-items:center;gap:10px;padding:8px 14px;background:#1F2328;border-bottom:1px solid #3A4047}
h1{margin:0 14px 0 0;font:800 20px Arial;letter-spacing:.03em}button{font:600 14px Arial;border:0;border-radius:8px;padding:8px 14px;cursor:pointer;background:#292E34;color:#F7F5EF}
button.on{background:#B08A2E;color:#111315}.sep{width:1px;height:26px;background:#3A4047;margin:0 6px}#est{margin-left:auto;font:12px monospace;color:#8D9295;text-align:right}
iframe{border:0;width:100%;height:calc(100% - 51px);display:none;background:#111315}iframe.on{display:block}
#aviso{display:none;padding:40px;font-size:16px;line-height:1.6}#aviso.on{display:block}</style>
<header><h1>CERRITOS</h1><button data-t="gimbal" class="on">Gimbal</button><button data-t="director">Director</button><span class="sep"></span>
<button data-m="v3">☀ Día</button><button data-m="v2">☾ Noche</button><span id="est"></span></header>
<iframe id="f_gimbal" class="on" src="about:blank"></iframe><iframe id="f_director" src="about:blank"></iframe><div id="aviso"></div>
<script>let pest='gimbal',ultimo={};const url={gimbal:'http://127.0.0.1:8095/',director:'http://127.0.0.1:8096/'};
function mostrar(){const e=ultimo,listo=pest==='gimbal'?e.gimbal:e.director;document.querySelectorAll('[data-t]').forEach(b=>b.classList.toggle('on',b.dataset.t===pest));
 for(const t of ['gimbal','director']){const f=document.getElementById('f_'+t);const ver=t===pest&&listo;f.classList.toggle('on',ver);
  if(ver&&f.src==='about:blank')f.src=url[t]+'?'+Date.now();if(!(t===pest?listo:true))f.src='about:blank';}
 const a=document.getElementById('aviso');a.classList.toggle('on',!listo);
 a.textContent=!e.iphones?'Esperando iPhones por USB: conéctalos, desbloquéalos y abre Cerritos Camera.':
  pest==='director'&&!e.obs?'OBS no responde: abre OBS y activa Herramientas > Configuración del servidor WebSocket. El director arranca solo.':'Arrancando… (unos segundos)';}
document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{pest=b.dataset.t;mostrar();});
document.querySelectorAll('[data-m]').forEach(b=>b.onclick=async()=>{await fetch('/modelo?m='+b.dataset.m,{method:'POST',headers:{'X-Cerritos':'1'}});
 for(const t of ['gimbal','director'])document.getElementById('f_'+t).src='about:blank';});
async function tick(){try{const e=await (await fetch('/estado')).json();
 // al reiniciarse un panel (cambio de modelo) se recarga su pestana
 for(const t of ['gimbal','director'])if(ultimo[t]&&!e[t])document.getElementById('f_'+t).src='about:blank';ultimo=e;
 document.querySelectorAll('[data-m]').forEach(b=>b.classList.toggle('on',b.dataset.m===e.modelo));
 document.getElementById('est').innerHTML='modelo '+e.modelo+(e.modelo==='v2'?' (noche)':' (día)')+' · iPhones '+e.iphones+' · OBS '+(e.obs?'conectado':'no')+'<br>'+(e.registro[0]||'');
 mostrar();}catch(err){}setTimeout(tick,1000);}tick();</script>`;
http.createServer(async (q,r)=>{
 if(q.url.startsWith('/estado')){const [g,d]=await Promise.all([abierto(8095),abierto(8096)]);
  r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({modelo,iphones:iphones.length,obs:obsListo,gimbal:g&&hijos.has('gimbal'),director:d&&hijos.has('director'),registro}));}
 if(q.method==='POST'&&q.url.startsWith('/modelo')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const m=new URL(q.url,'http://x').searchParams.get('m');if(m==='v2'||m==='v3')cambiarModelo(m);r.writeHead(200);return r.end('ok');}
 r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(PAGINA);
}).listen(PUERTO,'127.0.0.1');

await limpiarViejos();
log('Cerritos listo: http://127.0.0.1:'+PUERTO+'/');
if(WIN)lanzar('control gimbal (Bluetooth)',PY,['-u',resolve(APPS,'gimbal-director/windows/gimbal_ble.py')],resolve(APPS,'gimbal-director/windows'));
vigilarIphones();vigilarObs();
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{pararTodo();process.exit(0);});
process.on('exit',pararTodo);
if(process.argv.includes('--abrir')){await sleep(1500);const url='http://127.0.0.1:'+PUERTO+'/';
 if(WIN){const edge=(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)')+'/Microsoft/Edge/Application/msedge.exe';
  // perfil propio: el proceso de Edge termina cuando se cierra la ventana, y entonces se apaga todo
  const v=spawn(edge,['--app='+url,'--user-data-dir='+resolve(process.env.LOCALAPPDATA||'.','CerritosApp'),'--window-size=1500,980','--no-first-run'],{stdio:'ignore'});
  v.on('exit',()=>{log('ventana cerrada: apagando');pararTodo();setTimeout(()=>process.exit(0),500);});}
 else spawn('open',[url],{stdio:'ignore'});}
