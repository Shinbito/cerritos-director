// VAR: guarda siempre los ultimos minutos de cada camara (iPhone por USB -> receptor MJPEG) y saca clips al pedirlo.
// Cada camara: un ffmpeg lee http://127.0.0.1:PUERTO/stream.mjpg y graba tramos de 10 s en una carpeta temporal,
// reescribiendo los mas viejos (buffer circular de MAX_MIN minutos). Un clip junta los tramos de los ultimos N minutos
// y los recorta con precision al largo pedido. Los originales mantienen su tasa de cuadros.
// Mac: comprime con la tarjeta (h264_videotoolbox). Windows: libx264 veryfast.
import {spawn,execFile} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import {resolve,basename} from 'node:path';
import {createRequire} from 'node:module';import {createHash} from 'node:crypto';
import {OPCIONES} from './opciones.mjs';import {registrar} from './procesos.mjs';
const WIN=process.platform==='win32',MAC=process.platform==='darwin';
export const SEG=10;
export const MAX_MIN=Math.max(1,Number(process.env.CERRITOS_VAR_MIN)||10);
export const BUFFER=resolve(os.tmpdir(),OPCIONES.buffer);
export const CLIPS=resolve(os.homedir(),MAC?'Movies':'Videos','Cerritos VAR');

// el .command del Mac no siempre trae el PATH de Homebrew
// ffmpeg-full primero: el normal de Homebrew no trae drawtext.
export const FFMPEG=process.env.CERRITOS_FFMPEG||['/opt/homebrew/opt/ffmpeg-full/bin/ffmpeg','/usr/local/opt/ffmpeg-full/bin/ffmpeg','/opt/homebrew/bin/ffmpeg','/usr/local/bin/ffmpeg'].find(p=>fs.existsSync(p))||'ffmpeg';
export const hayFfmpeg=()=>new Promise(r=>{try{execFile(FFMPEG,['-version'],{windowsHide:true,timeout:10000},e=>r(!e));}catch{r(false);}});

export const carpetaCam=n=>resolve(BUFFER,n.replace(/[^A-Za-z0-9]+/g,''));
export function limpiarBuffer(){fs.rmSync(BUFFER,{recursive:true,force:true});fs.mkdirSync(BUFFER,{recursive:true});}

// MJPEG crudo permite una base fina de tiempo. Wallclock + passthrough conserva la tasa que llega.
export function argsBuffer(puerto,dir,fps=60){fs.mkdirSync(dir,{recursive:true});
 const codec=MAC?['-c:v','h264_videotoolbox','-b:v','8M','-realtime','1']:['-c:v','libx264','-preset','veryfast','-crf','21'];
 return ['-hide_banner','-loglevel','error','-f','mjpeg','-framerate','1000','-use_wallclock_as_timestamps','1',
  // Con la CPU al 100% el ffmpeg del VAR puede atrasarse: pide al receptor 5 s de espera (OBS sigue con 0,75 s) y, si
  // igual se corta, se reconecta solo en vez de terminar (antes el lanzador lo relanzaba cada 15-20 s).
  '-reconnect','1','-reconnect_streamed','1','-reconnect_at_eof','1','-reconnect_delay_max','1',
  '-i',`http://127.0.0.1:${puerto}/stream.mjpg?espera=5`,
  '-an','-vf','scale=in_range=full:out_range=tv,format=yuv420p','-fps_mode','passthrough',...codec,'-enc_time_base','1:60000','-g',String(fps>=50?60:30),'-f','segment','-segment_time',String(SEG),
  '-segment_wrap',String(Math.ceil(MAX_MIN*60/SEG)+2),resolve(dir,'seg%03d.ts')];}

export const correr=args=>new Promise((ok,fail)=>{const p=registrar(spawn(FFMPEG,['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true,stdio:['ignore','ignore','pipe']}));
 let err='';p.stderr.on('data',d=>{err=(err+d).slice(-800);});p.on('error',fail);p.on('exit',c=>c?fail(Error(err.trim().split('\n').pop()||'ffmpeg '+c)):ok());});

// tramos que cubren los ultimos `seg` segundos, del mas viejo al mas nuevo (el ultimo se esta escribiendo: igual se lee)
// Con su hora de última escritura ({f,t}): el contenido de cada tramo va desde la hora del anterior hasta la suya.
export function tramosConHora(dir,seg){let fs_=[];try{fs_=fs.readdirSync(dir).filter(f=>/^seg\d+\.ts$/.test(f));}catch{return [];}
 const ahora=Date.now();return fs_.map(f=>({f:resolve(dir,f),t:fs.statSync(resolve(dir,f)).mtimeMs}))
  .filter(x=>ahora-x.t<=(seg+SEG+3)*1000&&fs.statSync(x.f).size>0).sort((a,b)=>a.t-b.t);}
export function tramos(dir,seg){return tramosConHora(dir,seg).map(x=>x.f);}
// VAR: de esos tramos solo hacen falta hasta el que contiene el instante pedido. Los posteriores (un reintento hecho
// mucho después) solo harían más lento el corte. Devuelve los tramos y la hora en que termina su contenido.
export function tramosHasta(lista,hasta){if(!hasta||!lista.length)return {lista,fin:lista.at(-1)?.t||0};
 const k=lista.findIndex(x=>x.t>hasta+2000),usados=k>=0?lista.slice(0,k+1):lista;return {lista:usados,fin:usados.at(-1).t};}

export const nombreMomento=(d=new Date())=>{const z=n=>String(n).padStart(2,'0');
 return `${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;};

// Un VAR se corta HASTA EL INSTANTE DEL PEDIDO (`hasta`, ms): si el corte parte tarde (la pausa de un iPhone demoró,
// había otra extracción en curso) se descarta lo que el búfer grabó después. finBuffer = hora del último tramo escrito:
// a un búfer que se cayó antes del pedido no se le quita video real. Margen de 1 s por el atraso normal del codificador.
// Precisión medida (probar-var.mjs, también con el PC al 93 % de CPU y pedidos de 17 s): el clip termina entre 0,7 s
// antes y 1,3 s después del instante pedido; la hora de escritura del tramo que ffmpeg aún escribe no es exacta.
// Sin `hasta` (jugadas y goles) no sobra nada: se corta hasta ahora, como siempre.
export const MARGEN_FIN=1;
export function sobraCorte({hasta,ahora=Date.now(),finBuffer=ahora}){return hasta?Math.max(0,Math.round(((Math.min(ahora,finBuffer)-hasta)/1000-MARGEN_FIN)*10)/10):0;}
export function finBuffer(dir){let t=0;try{for(const f of fs.readdirSync(dir))if(/^seg\d+\.ts$/.test(f))t=Math.max(t,fs.statSync(resolve(dir,f)).mtimeMs);}catch{}return t;}
// clip de los ultimos `minutos` de cada camara -> CLIPS/<momento>/<camara>.mp4
export async function sacarClip(camaras,minutos,hasta=null){const seg=Math.round(Math.min(Math.max(minutos,1/60),MAX_MIN)*60);
 let fecha=new Date(),momento=nombreMomento(fecha),dest=resolve(CLIPS,momento);while(fs.existsSync(dest)){fecha=new Date(fecha.getTime()+1000);momento=nombreMomento(fecha);dest=resolve(CLIPS,momento);}fs.mkdirSync(dest,{recursive:true});const hechos=[],errores=[],atrasos=[];
 await Promise.all(camaras.map(async n=>{const dir=carpetaCam(n),fin=finBuffer(dir);
  // VAR: un búfer que dejó de escribir antes de que empezara la ventana pedida no trae nada de ella (mostraría video
  // viejo como si fuera la jugada). Si se detuvo dentro de la ventana, sirve y se avisa cuánto le falta (más abajo).
  if(hasta&&fin&&fin<hasta-seg*1000){errores.push(n+': su búfer se detuvo '+Math.round((hasta-fin)/1000)+' s antes del pedido');return;}
  const atraso=hasta?Math.max(0,(Date.now()-hasta)/1000):0,{lista,fin:finUsado}=tramosHasta(tramosConHora(dir,seg+atraso),hasta);if(!lista.length){errores.push(n+': sin video guardado');return;}
  const ts=lista.map(x=>x.f);
  const junto=resolve(dest,'.'+basename(dir)+'.ts'),final=resolve(dest,n+'.mp4');
  try{await correr(['-i','concat:'+ts.join('|'),'-c','copy',junto]);
   // La hora del último tramo se mira después de leerlo: lo que ffmpeg alcanza a leer mientras parte también es cola.
   let finLeido=finUsado;try{finLeido=Math.max(finUsado,fs.statSync(ts.at(-1)).mtimeMs);}catch{}
   const sobra=sobraCorte({hasta,finBuffer:finLeido});
   const {sondear,argsUltimos}=await import('./media.mjs');await correr(argsUltimos(junto,final,seg,(await sondear(junto)).duracion,sobra));hechos.push(n);
   // el búfer había dejado de escribir (cámara sin imagen, ffmpeg caído): el clip sirve, pero no llega hasta el pedido
   if(hasta&&fin&&hasta-fin>3000)atrasos.push(n+': su video termina '+Math.round((hasta-fin)/1000)+' s antes del pedido');}
  catch(e){errores.push(n+': '+e.message);}finally{fs.rmSync(junto,{force:true});}}));
 return {momento,carpeta:dest,segundos:seg,hechos:hechos.sort(),errores,atrasos};}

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
export function usarWs(dirLive,proveedor){if(proveedor){WS=proveedor;return;}try{WS=createRequire(resolve(dirLive,'package.json'))('ws');}catch{WS=null;}}
export function obsPedir(pedidos){return new Promise((ok,fail)=>{if(!WS)return fail(Error('falta npm install en gimbal-director/live'));
 const ws=new WS('ws://127.0.0.1:4455');let n=0;const res=[];const t=setTimeout(()=>{ws.terminate();fail(Error('OBS no respondió'));},8000);
 const sig=()=>{if(n>=pedidos.length){clearTimeout(t);ws.close();return ok(res);}const [tipo,datos]=pedidos[n];
  ws.send(JSON.stringify({op:6,d:{requestType:tipo,requestId:String(n),requestData:datos||{}}}));};
 ws.on('error',e=>{clearTimeout(t);fail(e);});
 ws.on('close',()=>{if(n<pedidos.length){clearTimeout(t);fail(Error('OBS cerró la conexión. Revisa la contraseña WebSocket.'));}});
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
// Pide a OBS guardar el búfer de repetición y espera SU archivo. Mientras OBS no termina de escribirlo,
// GetLastReplayBufferReplay sigue apuntando a la repetición anterior (un gol y enseguida un VAR): antes se aceptaba
// cualquier archivo de menos de 15 s y el «Al aire» del VAR podía ser el clip del gol. Solo vale uno escrito tras el pedido.
export async function obsSalvarRepeticion(){const pedido=Date.now();const [g]=await obsPedir([['SaveReplayBuffer']]);if(!g.ok)throw Error(g.error);
 for(let i=0;i<20;i++){await new Promise(r=>setTimeout(r,500));const [u]=await obsPedir([['GetLastReplayBufferReplay']]);
  const f=u.ok&&u.datos.savedReplayPath;if(f&&fs.existsSync(f)&&fs.statSync(f).mtimeMs>=pedido-1000)return {archivo:f,pedido};}
 throw Error('OBS no entregó el archivo de la repetición');}
// guarda la repeticion y la copia al momento del VAR como "Al aire.<ext>"
// hasta (solo el VAR): la repetición se pide a OBS DESPUÉS de cortar las cámaras, así que trae unos segundos más; se le
// quita esa cola para que «Al aire» termine en el mismo instante que las cámaras (la ventana alinea los ángulos por el
// final). Medido con OBS simulado (probar-var.mjs, conobs); falta confirmarlo con OBS real.
// salvado: la repetición ya pedida a OBS en el instante del pedido (cerritos.mjs sacarVar). Si se pide recién después de
// extraer los iPhones, o tras esperar otro clip, el búfer de OBS (~30 s) ya no tiene el principio y al recortar la cola
// quedaba muy corto: un gol de 15 s salió de 5,6 s (08-12-2026, Windows con la CPU cargada).
export async function obsGuardarRepeticion(dest,segundos=30,hasta=null,salvado=null){const {archivo:f,pedido}=await (salvado||obsSalvarRepeticion());
 // OBS suele guardar .mkv: se pasa a .mp4 (sin recomprimir) para verlo en la pestana VAR
 const final=resolve(dest,'Al aire.mp4'),sobra=sobraCorte({hasta,ahora:pedido,finBuffer:pedido});
 const {sondear,argsUltimos}=await import('./media.mjs');await correr(argsUltimos(f,final,segundos,(await sondear(f)).duracion,sobra));
 return 'Al aire.mp4';}

// Fuente propia: nunca cambia una fuente multimedia del usuario. Se restaura la escena al reanudar.
let escenaVarAnterior=null;
async function obsUna(tipo,datos){const [r]=await obsPedir([[tipo,datos]]);if(!r.ok)throw Error(r.error);return r.datos;}
export async function obsReproducir(clip,anterior){
 const archivo=clip.archivo||(clip.obs?'Al aire.mp4':clip.hechos?.[0]+'.mp4');
 if(!archivo||!fs.existsSync(resolve(clip.carpeta,archivo)))throw Error('No hay video para OBS.');
 escenaVarAnterior=anterior||(await obsUna('GetCurrentProgramScene')).currentProgramSceneName;
 const escenas=await obsUna('GetSceneList');if(!escenas.scenes.some(s=>s.sceneName==='VAR'))await obsUna('CreateScene',{sceneName:'VAR'});
 const inputName='Cerritos VAR',sceneName='VAR';const entradas=await obsUna('GetInputList');
 const settings={is_local_file:true,local_file:resolve(clip.carpeta,archivo),looping:false,restart_on_activate:true,clear_on_media_end:false};
 const entrada=entradas.inputs.find(i=>i.inputName===inputName);
 if(entrada&&entrada.inputKind!=='ffmpeg_source')throw Error('La fuente Cerritos VAR ya existe y no es multimedia.');
 if(!entrada)await obsUna('CreateInput',{sceneName,inputName,inputKind:'ffmpeg_source',inputSettings:settings,sceneItemEnabled:true});
 else{await obsUna('SetInputSettings',{inputName,inputSettings:settings,overlay:true});const items=await obsUna('GetSceneItemList',{sceneName});
  if(!items.sceneItems.some(i=>i.sourceName===inputName))await obsUna('CreateSceneItem',{sceneName,sourceName:inputName});}
 const {sceneItems}=await obsUna('GetSceneItemList',{sceneName});const item=sceneItems.find(i=>i.sourceName===inputName);
 const video=await obsUna('GetVideoSettings');await obsUna('SetSceneItemTransform',{sceneName,sceneItemId:item.sceneItemId,sceneItemTransform:{boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:video.baseWidth,boundsHeight:video.baseHeight,positionX:0,positionY:0}});
 await obsUna('SetSceneItemEnabled',{sceneName,sceneItemId:item.sceneItemId,sceneItemEnabled:true});
 await obsUna('SetCurrentProgramScene',{sceneName});await obsUna('TriggerMediaInputAction',{inputName,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'});
}
export async function obsVolver(){if(!escenaVarAnterior)return;await obsUna('SetCurrentProgramScene',{sceneName:escenaVarAnterior});escenaVarAnterior=null;}

export function abrirCarpeta(dir){fs.mkdirSync(dir,{recursive:true});spawn(WIN?'explorer':MAC?'open':'xdg-open',[dir],{stdio:'ignore',detached:true}).unref();}
