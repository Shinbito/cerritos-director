// VAR: guarda siempre los ultimos minutos de cada camara (iPhone por USB -> receptor MJPEG) y saca clips al pedirlo.
// Cada camara: un ffmpeg lee http://127.0.0.1:PUERTO/stream.mjpg y graba tramos de 10 s en una carpeta temporal,
// reescribiendo los mas viejos (buffer circular de MAX_MIN minutos). Un clip junta los tramos de los ultimos N minutos
// y los recorta al largo pedido, sin volver a comprimir (tarda 1-2 s).
// Mac: comprime con la tarjeta (h264_videotoolbox). Windows: libx264 veryfast.
import {spawn,execFile} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import {resolve,basename} from 'node:path';
import {createRequire} from 'node:module';import {createHash} from 'node:crypto';
const WIN=process.platform==='win32',MAC=process.platform==='darwin';
export const SEG=10;
export const MAX_MIN=Math.max(1,Number(process.env.CERRITOS_VAR_MIN)||10);
export const BUFFER=resolve(os.tmpdir(),'cerritos-var');
export const CLIPS=resolve(os.homedir(),MAC?'Movies':'Videos','Cerritos VAR');

// el .command del Mac no siempre trae el PATH de Homebrew
export const FFMPEG=['/opt/homebrew/bin/ffmpeg','/usr/local/bin/ffmpeg'].find(p=>fs.existsSync(p))||'ffmpeg';
export const hayFfmpeg=()=>new Promise(r=>execFile(FFMPEG,['-version'],{windowsHide:true,timeout:10000},e=>r(!e)));

export const carpetaCam=n=>resolve(BUFFER,n.replace(/[^A-Za-z0-9]+/g,''));
export function limpiarBuffer(){fs.rmSync(BUFFER,{recursive:true,force:true});fs.mkdirSync(BUFFER,{recursive:true});}

// argumentos de ffmpeg para el buffer de una camara
export function argsBuffer(puerto,dir){fs.mkdirSync(dir,{recursive:true});
 const codec=MAC?['-c:v','h264_videotoolbox','-b:v','8M','-realtime','1']:['-c:v','libx264','-preset','veryfast','-crf','21'];
 return ['-hide_banner','-loglevel','error','-f','mpjpeg','-use_wallclock_as_timestamps','1','-i',`http://127.0.0.1:${puerto}/stream.mjpg`,
  '-an','-vf','fps=30,scale=in_range=full:out_range=tv,format=yuv420p',...codec,'-g','30','-f','segment','-segment_time',String(SEG),
  '-segment_wrap',String(Math.ceil(MAX_MIN*60/SEG)+2),resolve(dir,'seg%03d.ts')];}

const correr=args=>new Promise((ok,fail)=>{const p=spawn(FFMPEG,['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true,stdio:['ignore','ignore','pipe']});
 let err='';p.stderr.on('data',d=>{err=(err+d).slice(-800);});p.on('error',fail);p.on('exit',c=>c?fail(Error(err.trim().split('\n').pop()||'ffmpeg '+c)):ok());});

// tramos que cubren los ultimos `seg` segundos, del mas viejo al mas nuevo (el ultimo se esta escribiendo: igual se lee)
export function tramos(dir,seg){let fs_=[];try{fs_=fs.readdirSync(dir).filter(f=>/^seg\d+\.ts$/.test(f));}catch{return [];}
 const ahora=Date.now();return fs_.map(f=>({f:resolve(dir,f),t:fs.statSync(resolve(dir,f)).mtimeMs}))
  .filter(x=>ahora-x.t<=(seg+SEG+3)*1000&&fs.statSync(x.f).size>0).sort((a,b)=>a.t-b.t).map(x=>x.f);}

export const nombreMomento=(d=new Date())=>{const z=n=>String(n).padStart(2,'0');
 return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;};

// clip de los ultimos `minutos` de cada camara -> CLIPS/<momento>/<camara>.mp4
export async function sacarClip(camaras,minutos){const seg=Math.round(Math.min(Math.max(minutos,0.25),MAX_MIN)*60);
 const momento=nombreMomento(),dest=resolve(CLIPS,momento);fs.mkdirSync(dest,{recursive:true});const hechos=[],errores=[];
 await Promise.all(camaras.map(async n=>{const ts=tramos(carpetaCam(n),seg);if(!ts.length){errores.push(n+': sin video guardado');return;}
  const junto=resolve(dest,'.'+basename(carpetaCam(n))+'.ts'),final=resolve(dest,n+'.mp4');
  try{await correr(['-i','concat:'+ts.join('|'),'-c','copy',junto]);
   await correr(['-sseof',String(-seg),'-i',junto,'-c','copy','-movflags','+faststart',final]);hechos.push(n);}
  catch(e){errores.push(n+': '+e.message);}finally{fs.rmSync(junto,{force:true});}}));
 return {momento,carpeta:dest,segundos:seg,hechos:hechos.sort(),errores};}

export function listarClips(){let ms=[];try{ms=fs.readdirSync(CLIPS).filter(m=>/^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d$/.test(m));}catch{}
 return ms.sort().reverse().slice(0,40).map(m=>({momento:m,videos:fs.readdirSync(resolve(CLIPS,m)).filter(f=>/^[\w .-]+\.mp4$/i.test(f)&&!f.startsWith('.')).sort()}))
  .filter(x=>x.videos.length);}

// sirve un video con Range (el reproductor necesita poder saltar)
export function servirVideo(q,r,momento,archivo){
 if(!/^\d{4}-\d\d-\d\d_\d\d-\d\d-\d\d$/.test(momento)||!/^[\w .-]+\.mp4$/i.test(archivo)||archivo.startsWith('.')){r.writeHead(400);return r.end();}
 const f=resolve(CLIPS,momento,archivo);let tam;try{tam=fs.statSync(f).size;}catch{r.writeHead(404);return r.end();}
 const m=/bytes=(\d*)-(\d*)/.exec(q.headers.range||'');
 if(!m){r.writeHead(200,{'Content-Type':'video/mp4','Content-Length':tam,'Accept-Ranges':'bytes'});return fs.createReadStream(f).pipe(r);}
 let a=m[1]?Number(m[1]):Math.max(0,tam-Number(m[2])),b=m[1]&&m[2]?Number(m[2]):tam-1;b=Math.min(b,tam-1);
 if(a>b||a>=tam){r.writeHead(416,{'Content-Range':`bytes */${tam}`});return r.end();}
 r.writeHead(206,{'Content-Type':'video/mp4','Content-Length':b-a+1,'Accept-Ranges':'bytes','Content-Range':`bytes ${a}-${b}/${tam}`});
 fs.createReadStream(f,{start:a,end:b}).pipe(r);}

// --- OBS (lo que salio al aire): Busfer de repeticion por WebSocket v5. 'ws' viene del npm install de gimbal-director/live
let WS=null;
export function usarWs(dirLive){try{WS=createRequire(resolve(dirLive,'package.json'))('ws');}catch{WS=null;}}
function obsPedir(pedidos){return new Promise((ok,fail)=>{if(!WS)return fail(Error('falta npm install en gimbal-director/live'));
 const ws=new WS('ws://127.0.0.1:4455');let n=0;const res=[];const t=setTimeout(()=>{ws.terminate();fail(Error('OBS no respondió'));},8000);
 const sig=()=>{if(n>=pedidos.length){clearTimeout(t);ws.close();return ok(res);}const [tipo,datos]=pedidos[n];
  ws.send(JSON.stringify({op:6,d:{requestType:tipo,requestId:String(n),requestData:datos||{}}}));};
 ws.on('error',e=>{clearTimeout(t);fail(e);});
 ws.on('message',raw=>{const m=JSON.parse(raw);
  if(m.op===0){const d={rpcVersion:1,eventSubscriptions:0};if(m.d.authentication){const a=m.d.authentication,h=s=>createHash('sha256').update(s).digest('base64');
    d.authentication=h(h((process.env.OBS_PASSWORD||'')+a.salt)+a.challenge);}ws.send(JSON.stringify({op:1,d}));}
  else if(m.op===2)sig();
  else if(m.op===7){const s=m.d.requestStatus;res.push(s.result?{ok:true,datos:m.d.responseData||{}}:{ok:false,error:s.comment||String(s.code)});n++;sig();}});});}
// enciende el bufer de repeticion si OBS lo tiene habilitado (Ajustes > Salida > Bufer de repeticion)
export async function obsActivarRepeticion(){const [e]=await obsPedir([['GetReplayBufferStatus']]);
 if(!e.ok)return 'Búfer de repetición de OBS apagado en Ajustes > Salida (solo se guardan las cámaras)';
 if(e.datos.outputActive)return 'Búfer de repetición de OBS activo';
 const [s]=await obsPedir([['StartReplayBuffer']]);return s.ok?'Búfer de repetición de OBS encendido':'OBS: '+s.error;}
// guarda la repeticion y la copia al momento del VAR como "Al aire.<ext>"
export async function obsGuardarRepeticion(dest){const [g]=await obsPedir([['SaveReplayBuffer']]);if(!g.ok)throw Error(g.error);
 for(let i=0;i<20;i++){await new Promise(r=>setTimeout(r,500));const [u]=await obsPedir([['GetLastReplayBufferReplay']]);
  const f=u.ok&&u.datos.savedReplayPath;if(f&&fs.existsSync(f)&&Date.now()-fs.statSync(f).mtimeMs<15000){
   // OBS suele guardar .mkv: se pasa a .mp4 (sin recomprimir) para verlo en la pestana VAR
   const final=resolve(dest,'Al aire.mp4');
   if(/\.mp4$/i.test(f))fs.copyFileSync(f,final);else await correr(['-i',f,'-map','0:v:0','-map','0:a?','-c','copy','-movflags','+faststart',final]);
   return 'Al aire.mp4';}}
 throw Error('OBS no entregó el archivo de la repetición');}

export function abrirCarpeta(dir){fs.mkdirSync(dir,{recursive:true});spawn(WIN?'explorer':MAC?'open':'xdg-open',[dir],{stdio:'ignore',detached:true}).unref();}

// pagina de la pestana VAR: momentos guardados, angulos lado a lado con reproduccion sincronizada
export const PAGINA_VAR=`<!doctype html><html lang="es"><meta charset="utf-8"><title>VAR</title><style>
html,body{margin:0;background:#111315;color:#D9D9D4;font:14px Arimo,Arial,sans-serif}
.barra{display:flex;gap:8px;align-items:center;padding:10px 14px;border-bottom:1px solid #292E34;flex-wrap:wrap}
.k{font:700 11px "Space Mono",monospace;letter-spacing:.14em;text-transform:uppercase;color:#D2B273}
button,select{font:700 14px Arimo,Arial;border:1px solid #3A4047;border-radius:8px;padding:7px 12px;background:#1F2328;color:#F7F5EF;cursor:pointer}
button.oro{background:#B08A2E;border-color:#B08A2E;color:#111315}#msg{color:#8D9295;font:12px monospace;margin-left:6px}
#lista{display:flex;gap:6px;flex-wrap:wrap;padding:8px 14px}#lista button.on{border-color:#D2B273;color:#D2B273}
#angulos{display:grid;gap:8px;padding:8px 14px;grid-template-columns:repeat(auto-fit,minmax(420px,1fr))}
figure{margin:0;background:#000;border:1px solid #292E34;border-radius:8px;overflow:hidden}figure.grande{grid-column:1/-1}
video{width:100%;display:block;max-height:calc(100vh - 230px);background:#000}figcaption{padding:6px 10px;font:700 11px "Space Mono",monospace;letter-spacing:.12em;color:#D2B273;cursor:pointer}
#vacio{padding:30px 14px;color:#8D9295}</style>
<div class="barra"><span class="k">VAR</span><select id="min"><option value="0.5">últimos 30 s</option><option value="1" selected>último 1 min</option>
<option value="2">últimos 2 min</option><option value="3">últimos 3 min</option><option value="5">últimos 5 min</option></select>
<button class="oro" id="sacar" title="Tecla V">⏪ Sacar clip (V)</button><span class="sep"></span>
<button id="atras">−5 s</button><button id="play">▶ / ❚❚</button><button id="adel">+5 s</button><button id="lento">Lento ½</button><button id="cuadro">Cuadro ▸</button>
<button id="carpeta">Abrir carpeta</button><span id="msg"></span></div>
<div id="lista"></div><div id="angulos"></div><div id="vacio">Todavía no hay clips. Aprieta «Sacar clip» o la tecla V justo después de la jugada.</div>
<script>let actual=null;const $=id=>document.getElementById(id);
const vids=()=>[...document.querySelectorAll('video')];const maestro=()=>vids()[0];
function msg(t){$('msg').textContent=t;}
async function cargar(elegir){const l=await (await fetch('/var/lista')).json();$('vacio').style.display=l.length?'none':'block';
 if(elegir||!actual||!l.some(x=>x.momento===actual))actual=l[0]?.momento||null;
 $('lista').innerHTML=l.map(x=>'<button data-m="'+x.momento+'" class="'+(x.momento===actual?'on':'')+'">'+x.momento.slice(11).replace(/-/g,':')+' · '+x.videos.length+' cám.</button>').join('');
 document.querySelectorAll('#lista button').forEach(b=>b.onclick=()=>{actual=b.dataset.m;cargar();});
 const m=l.find(x=>x.momento===actual);const ya=$('angulos').dataset.m;if(!m||ya===actual)return;$('angulos').dataset.m=actual;
 $('angulos').innerHTML=m.videos.map(v=>'<figure><video preload="auto" muted playsinline src="/var/video/'+m.momento+'/'+encodeURIComponent(v)+'"></video><figcaption>'+v.replace(/\\.mp4$/i,'')+' · clic para agrandar</figcaption></figure>').join('');
 document.querySelectorAll('figcaption').forEach(c=>c.onclick=()=>c.parentNode.classList.toggle('grande'));}
// todos los angulos siguen al primero (mismo reloj de pared: terminan juntos, se alinean por el final)
function alinear(){const v0=maestro();if(!v0||!v0.duration)return;for(const v of vids().slice(1)){if(!v.duration)continue;
 const t=v0.currentTime-(v0.duration-v.duration);if(Math.abs(v.currentTime-t)>0.15)v.currentTime=Math.max(0,t);v.playbackRate=v0.playbackRate;}}
setInterval(alinear,500);
function todos(f){for(const v of vids())f(v);alinear();}
$('play').onclick=()=>{const p=maestro()?.paused;todos(v=>p?v.play():v.pause());};
$('atras').onclick=()=>todos(v=>v.currentTime=Math.max(0,v.currentTime-5));
$('adel').onclick=()=>todos(v=>v.currentTime=Math.min(v.duration||0,v.currentTime+5));
$('lento').onclick=()=>{const r=maestro()?.playbackRate===1?0.5:1;todos(v=>v.playbackRate=r);$('lento').textContent=r===1?'Lento ½':'Normal';};
$('cuadro').onclick=()=>todos(v=>{v.pause();v.currentTime+=1/30;});
$('carpeta').onclick=()=>fetch('/var/carpeta',{method:'POST',headers:{'X-Cerritos':'1'}});
async function sacar(){const min=$('min').value;msg('sacando clip…');$('sacar').disabled=true;
 try{const r=await (await fetch('/var/clip?min='+min,{method:'POST',headers:{'X-Cerritos':'1'}})).json();
  msg(r.error||(r.hechos.length+' cámara(s)'+(r.obs?' + al aire (OBS)':'')+(r.errores.length?' · fallas: '+r.errores.join('; '):'')));await cargar(true);}
 catch(e){msg('error: '+e.message);}$('sacar').disabled=false;}
$('sacar').onclick=sacar;
$('min').value=localStorage.varMin||'1';$('min').onchange=()=>{localStorage.varMin=$('min').value;};
addEventListener('keydown',e=>{if(e.key==='v'||e.key==='V')sacar();if(e.key===' '){e.preventDefault();$('play').click();}});
addEventListener('message',e=>{const d=e.data||{};if(d.tipo==='tecla'&&d.evento==='keydown'){if(d.key===' ')$('play').click();}
 if(d.tipo==='var-hecho')cargar(true);});
cargar();setInterval(()=>cargar(),5000);</script>`;
