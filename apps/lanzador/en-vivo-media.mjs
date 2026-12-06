import {validarDestinoSubida} from './subida-destinos.mjs';
// FASE B: archivos del flujo en vivo (ffmpeg en CPU con prioridad baja, nada en memoria entero).
//  - CopiaBuffer: copia en el PC de cada celular. El búfer del VAR ya graba el video en vivo de cada iPhone en trozos
//    de 10 s que se reciclan; aquí se guardan los trozos que caen dentro de un tramo grabado, antes de que se pisen.
//    Así hay video del partido en el PC aunque el iPhone no entregue su archivo (y sin hueco en los cortes de 7 min).
//  - videoTramo: une por copia los trozos de un tramo (uno por cada racha sin cortes de señal).
//  - subirFirmado: sube un archivo con un link de subida firmado (mismo protocolo que compartir-subir.py).
//  - highlightAlAire / volverDelHighlight: escena «Highlight» de OBS con una fuente multimedia.
//  - prepararBot: cámara fija completa (sin marcador ni animaciones) + .json para pipeline/analizar.py.
import fs from 'node:fs';import {resolve,basename} from 'node:path';import {createHash} from 'node:crypto';
import {guardarJSON,guardarJSONAsinc} from './transferencias.mjs';
import {nombreGrabacion,nombreLibre} from './partes-modelo.mjs';
import {ejecutar} from './media.mjs';
import {sondearCompleto} from './partido-media.mjs';
const SEG_RE=/^seg\d{3}\.ts$/;
const duracionDe=info=>Number(info?.format?.duration)||Number(info?.streams?.find(s=>s.codec_type==='video')?.duration)||0;
export class CopiaBuffer{
 // origen: carpeta del búfer de la cámara (seg000.ts…); destino: <partido>/.cerritos/pc/<camara>
 constructor({origen,destino,sonda=sondearCompleto,ahora=Date.now,abiertoMs=30000}){Object.assign(this,{origen,destino,sonda,ahora,abiertoMs});this.indice=resolve(destino,'indice.json');
  this.datos=fs.existsSync(this.indice)?JSON.parse(fs.readFileSync(this.indice,'utf8')):{segmentos:[]};this.ocupado=false;}
 // intervalos: [{desde_ms,hasta_ms|null}] de los tramos de esta cámara. Copia los trozos cerrados que los tocan.
 async barrer(intervalos,margen=2000){if(this.ocupado||!fs.existsSync(this.origen))return 0;this.ocupado=true;let n=0;
  try{const lista=fs.readdirSync(this.origen).filter(f=>SEG_RE.test(f)).map(f=>{const st=fs.statSync(resolve(this.origen,f));return {f,fin:Math.round(st.mtimeMs),bytes:st.size};}).sort((a,b)=>a.fin-b.fin);
   const ahora=this.ahora();
   for(const [i,s] of lista.entries()){
    // el último trozo sigue abierto (lo está escribiendo ffmpeg) salvo que lleve rato sin cambiar
    if(i===lista.length-1&&ahora-s.fin<this.abiertoMs)continue;if(!s.bytes)continue;
    const clave=s.f+'@'+s.fin;if(this.datos.segmentos.some(x=>x.clave===clave))continue;
    const previo=lista[i-1];
    // inicio aproximado del trozo: el fin del anterior (si es contiguo); se corrige con la duración real
    let info;try{info=await this.sonda(resolve(this.origen,s.f));}catch{continue;}const dur=duracionDe(info);if(!(dur>0))continue;
    const inicio=previo&&s.fin-previo.fin<=dur*1000+1500?Math.max(previo.fin,s.fin-dur*1000-1500):s.fin-dur*1000;
    if(!intervalos.some(x=>s.fin+margen>=x.desde_ms&&inicio-margen<=(x.hasta_ms??Infinity)))continue;
    // Copia sin ocupar el hilo: con el disco libre copiar un trozo de 20 MB tarda 11 ms, pero grabando llegó a 144 ms
    // (perfil de CPU del 22-11). Si ffmpeg pisa el trozo mientras tanto, la comprobación de abajo lo descarta igual.
    fs.mkdirSync(this.destino,{recursive:true});const archivo=s.fin+'.ts';await fs.promises.copyFile(resolve(this.origen,s.f),resolve(this.destino,archivo));
    // si se pisó mientras se copiaba, el tamaño cambia: se descarta
    if(fs.statSync(resolve(this.origen,s.f)).mtimeMs>s.fin+1){fs.rmSync(resolve(this.destino,archivo),{force:true});continue;}
    this.datos.segmentos.push({clave,archivo,inicio_ms:Math.round(inicio),fin_ms:s.fin,duracion:dur});n++;
   }
   // El índice se guarda sin bloquear al Director: con guardarJSON (fsync en el hilo principal) cada trozo copiado lo
   // dejaba sin responder 40-300 ms en un disco mecánico (0,8 s de cada 82 s grabando, medido con un perfil de CPU).
   if(n){this.datos.segmentos.sort((a,b)=>a.inicio_ms-b.inicio_ms);await guardarJSONAsinc(this.indice,this.datos);}
  }finally{this.ocupado=false;}return n;}
 // Trozos que tocan [desde,hasta], agrupados en rachas contiguas (un corte de señal > 1,5 s abre otra racha).
 rachas(desde,hasta,tolerancia=1500){const seg=this.datos.segmentos.filter(s=>s.fin_ms>desde&&s.inicio_ms<hasta).sort((a,b)=>a.inicio_ms-b.inicio_ms),r=[];
  for(const s of seg){const u=r.at(-1);if(u&&s.inicio_ms-u.fin_ms<=tolerancia){u.segmentos.push(s);u.fin_ms=s.fin_ms;}else r.push({inicio_ms:s.inicio_ms,fin_ms:s.fin_ms,segmentos:[s]});}return r;}
}
// Video(s) de un tramo desde la copia del PC: una pieza por racha, recortada por copia a los bordes del tramo.
// Devuelve [{ruta, desde_ms, duracion}] (vacío si no hay nada copiado).
// Con partido en vivo: "<fecha> <local> vs <visita> - 1T parte <n> - gimbal iPhone 1.mp4" (n = orden del tramo de esa cámara
// en el tiempo; si el tramo tiene varias rachas por cortes de señal: "… pieza 2"). Sin partido: "tramo-001-1.mp4" como antes.
export function nombreTramo(partido,tramo,{parte=1,pieza=1}={}){
 const cam=[tramo.rol==='fija'?'camara fija':tramo.rol==='gimbal'?'gimbal':'',tramo.camara||''].filter(Boolean).join(' ');
 const n=nombreGrabacion(partido,{periodo:tramo.periodo===2?2:1,parte,camara:cam+(pieza>1?' pieza '+pieza:''),fecha:tramo.inicio_ms?new Date(tramo.inicio_ms):null});
 return n||`tramo-${String(tramo.n).padStart(3,'0')}-${pieza}.mp4`;
}
export async function videoTramo(copia,tramo,dir,{correr=ejecutar,sonda=sondearCompleto,signal,partido=null,parte=1}={}){
 const piezas=[],fin=tramo.fin_ms??Date.now();fs.mkdirSync(dir,{recursive:true});
 for(const [i,r] of copia.rachas(tramo.inicio_ms,fin).entries()){
  // otro archivo con ese nombre que no es de este tramo (copia a mano, otro partido el mismo día) no se pisa
  const propio=f=>{try{const m=JSON.parse(fs.readFileSync(resolve(dir,f)+'.json','utf8'));return m.tramo===tramo.n&&m.camara===(tramo.camara??null)&&m.pieza_n===i+1;}catch{return false;}};
  const salida=resolve(dir,nombreLibre(nombreTramo(partido,tramo,{parte,pieza:i+1}),f=>fs.existsSync(resolve(dir,f))&&!propio(f))),firma=r.segmentos.map(s=>s.clave).join('|')+'|'+tramo.inicio_ms+'-'+fin;
  const marca=salida+'.json';let previa=null;try{previa=JSON.parse(fs.readFileSync(marca,'utf8'));}catch{}
  if(previa?.firma===firma&&fs.existsSync(salida)){piezas.push(previa.pieza);continue;}
  const lista=salida+'.txt';fs.writeFileSync(lista,r.segmentos.map(s=>"file '"+resolve(copia.destino,s.archivo).replaceAll('\\','/').replaceAll("'","'\\''")+"'").join('\n'));
  const ss=Math.max(0,(tramo.inicio_ms-r.inicio_ms)/1000),hasta=(Math.min(fin,r.fin_ms)-r.inicio_ms)/1000;const tmp=salida+'.parcial.mp4';
  // 1) unir los trozos por copia; 2) recortar buscando en el MP4 (cae en fotograma clave: el demuxer concat no busca bien en TS)
  const unido=salida+'.unido.mp4';
  try{await correr(['-f','concat','-safe','0','-i',lista,'-map','0:v:0','-map','0:a?','-c','copy','-f','mp4',unido],{signal});
   await correr(['-ss',ss.toFixed(3),'-i',unido,'-t',Math.max(.1,hasta-ss).toFixed(3),'-map','0:v:0','-map','0:a?','-c','copy','-avoid_negative_ts','make_zero','-movflags','+faststart','-f','mp4',tmp],{signal});fs.renameSync(tmp,salida);}
  finally{fs.rmSync(tmp,{force:true});fs.rmSync(lista,{force:true});fs.rmSync(unido,{force:true});}
  const duracion=duracionDe(await sonda(salida));if(!(duracion>0)){fs.rmSync(salida,{force:true});continue;}
  const pieza={ruta:salida,desde_ms:Math.round(Math.max(tramo.inicio_ms,r.inicio_ms)),duracion};await guardarJSONAsinc(marca,{firma,pieza,tramo:tramo.n,camara:tramo.camara??null,pieza_n:i+1});piezas.push(pieza);
 }
 return piezas;
}
export async function sha256Archivo(ruta){const h=createHash('sha256');for await(const b of fs.createReadStream(ruta,{highWaterMark:1<<20}))h.update(b);return h.digest('hex');}
// Link firmado: GET => {recibidos}; PUT ?offset=N (octetos) => {recibidos} (409 trae el offset real); POST <ruta>/fin?sha256= => {nombre,bytes,sha256}.
// El link puede traer {nombre}: se reemplaza por el nombre del archivo (un link por partido sirve para todas las cápsulas).
export function linkPara(link,nombre){const n=encodeURIComponent(nombre);if(link.includes('{nombre}'))return link.replaceAll('{nombre}',n);const u=new URL(link);u.searchParams.set('nombre',nombre);return u.toString();}
export async function subirFirmado(link,archivo,{fetchFn=fetch,trozo=8*1024*1024,alAvance=()=>{},signal,intentos=5,esperar=ms=>new Promise(r=>setTimeout(r,ms)),validarDestino=validarDestinoSubida}={}){
 validarDestino(link);
 const total=fs.statSync(archivo).size,sha=await sha256Archivo(archivo);
 const pedir=async(metodo,url,cuerpo)=>{validarDestino(url);let ultimo;for(let i=0;i<intentos;i++){signal?.throwIfAborted();try{const r=await fetchFn(url,{method:metodo,body:cuerpo,headers:cuerpo?{'Content-Type':'application/octet-stream'}:{},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(120000)]):AbortSignal.timeout(120000),redirect:'error'});
   const d=await r.json().catch(()=>({}));if(r.status<500)return {codigo:r.status,d};ultimo=Error('HTTP '+r.status);}catch(e){if(signal?.aborted)throw e;ultimo=e;}await esperar(1000*(i+1));}throw Error('No se pudo conectar con el servidor de subida: '+(ultimo?.message||''));};
 const con=(extra)=>{const u=new URL(link);for(const [k,v] of Object.entries(extra))u.searchParams.set(k,v);return u.toString();};
 let {codigo,d}=await pedir('GET',link);if(codigo!==200)throw Error('El link de subida no sirve ('+codigo+'): '+(d.error||''));
 let hecho=Number(d.recibidos)||0;if(hecho>total)throw Error('En el servidor hay más bytes que en el archivo.');
 const fd=await fs.promises.open(archivo,'r');
 try{while(hecho<total){const n=Math.min(trozo,total-hecho),b=Buffer.alloc(n);await fd.read(b,0,n,hecho);const r=await pedir('PUT',con({offset:hecho}),b);
   if(r.codigo===409&&'recibidos'in r.d){hecho=Number(r.d.recibidos);continue;}if(r.codigo!==200)throw Error('Subida rechazada ('+r.codigo+'): '+(r.d.error||''));hecho=Number(r.d.recibidos);alAvance(hecho,total);}}
 finally{await fd.close();}
 const u=new URL(link);u.pathname=u.pathname.replace(/\/$/,'')+'/fin';u.searchParams.set('sha256',sha);
 const f=await pedir('POST',u.toString(),Buffer.alloc(0));if(f.codigo!==200)throw Error('Error al cerrar la subida ('+f.codigo+'): '+(f.d.error||''));
 if(f.d.sha256&&f.d.sha256!==sha)throw Error('El servidor recibió otro archivo (sha256 distinto).');
 return {...f.d,sha256:sha,bytes:total};
}
// OBS: escena «Highlight» con la fuente multimedia «Cerritos Highlight». Devuelve la escena que estaba al aire.
export const ESCENA_HIGHLIGHT='Highlight',FUENTE_HIGHLIGHT='Cerritos Highlight';
export async function highlightAlAire(pedir,archivo){
 if(!archivo||!fs.existsSync(archivo))throw Error('Todavía no hay highlight compilado.');
 const anterior=(await pedir('GetCurrentProgramScene')).currentProgramSceneName;
 const escenas=await pedir('GetSceneList');if(!escenas.scenes.some(s=>s.sceneName===ESCENA_HIGHLIGHT))await pedir('CreateScene',{sceneName:ESCENA_HIGHLIGHT});
 const settings={is_local_file:true,local_file:resolve(archivo),looping:false,restart_on_activate:true,clear_on_media_end:false};
 const entrada=(await pedir('GetInputList')).inputs.find(i=>i.inputName===FUENTE_HIGHLIGHT);
 if(entrada&&entrada.inputKind!=='ffmpeg_source')throw Error('La fuente '+FUENTE_HIGHLIGHT+' ya existe y no es multimedia.');
 if(!entrada)await pedir('CreateInput',{sceneName:ESCENA_HIGHLIGHT,inputName:FUENTE_HIGHLIGHT,inputKind:'ffmpeg_source',inputSettings:settings,sceneItemEnabled:true});
 else{await pedir('SetInputSettings',{inputName:FUENTE_HIGHLIGHT,inputSettings:settings,overlay:true});const items=await pedir('GetSceneItemList',{sceneName:ESCENA_HIGHLIGHT});if(!items.sceneItems.some(i=>i.sourceName===FUENTE_HIGHLIGHT))await pedir('CreateSceneItem',{sceneName:ESCENA_HIGHLIGHT,sourceName:FUENTE_HIGHLIGHT});}
 // que llene la pantalla
 try{const {sceneItems}=await pedir('GetSceneItemList',{sceneName:ESCENA_HIGHLIGHT}),it=sceneItems.find(i=>i.sourceName===FUENTE_HIGHLIGHT),v=await pedir('GetVideoSettings');
  if(it)await pedir('SetSceneItemTransform',{sceneName:ESCENA_HIGHLIGHT,sceneItemId:it.sceneItemId,sceneItemTransform:{boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:v.baseWidth,boundsHeight:v.baseHeight,positionX:0,positionY:0}});}catch{}
 await pedir('TriggerMediaInputAction',{inputName:FUENTE_HIGHLIGHT,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'}).catch(()=>{});
 await pedir('SetCurrentProgramScene',{sceneName:ESCENA_HIGHLIGHT});
 return anterior===ESCENA_HIGHLIGHT?null:anterior;
}
export async function volverDelHighlight(pedir,escena){if(!escena)return;await pedir('TriggerMediaInputAction',{inputName:FUENTE_HIGHLIGHT,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_STOP'}).catch(()=>{});await pedir('SetCurrentProgramScene',{sceneName:escena});}
// Cámara fija para el bot: una copia por tramo en <partido>/camara_fija/, el video completo unido por copia y el .json.
export function jsonCamaraFija(registro,archivos){const d=registro.d;
 return {fixture_id:d.fixture_id,partido:d.partido,creado:new Date().toISOString(),camara:registro.tramos({rol:'fija'})[0]?.camara||null,
  tramos:registro.tramos({rol:'fija'}).map(t=>({n:t.n,capsula:t.capsula,periodo:t.periodo,inicio:new Date(t.inicio_ms).toISOString(),fin:t.fin_ms?new Date(t.fin_ms).toISOString():null,inicio_ms:t.inicio_ms,fin_ms:t.fin_ms,motivo_fin:t.motivo,desconexiones:t.desconexiones,archivos:(archivos[t.n]||[]).map(a=>({archivo:basename(a.ruta),desde_ms:a.desde_ms,duracion:a.duracion}))})),
  pausas:d.pausas.map(p=>({...p,inicio:new Date(p.desde).toISOString(),fin:p.hasta?new Date(p.hasta).toISOString():null})),
  pausas_var:d.pausas.filter(p=>p.tipo==='var').length};}
export async function prepararBot({dir,nombre,registro,archivos,correr=ejecutar,sonda=sondearCompleto,cola=null}){
 const carpeta=resolve(dir,'camara_fija'),lista=registro.tramos({rol:'fija'}).flatMap(t=>(archivos[t.n]||[]).map(a=>({...a,tramo:t})));
 if(!lista.length)throw Error('No hay video de la cámara fija en este partido.');fs.mkdirSync(carpeta,{recursive:true});
 const salida=resolve(carpeta,nombre+' - camara fija.mp4'),txt=salida+'.txt',tmp=salida+'.parcial.mp4';
 fs.writeFileSync(txt,lista.map(a=>"file '"+resolve(a.ruta).replaceAll('\\','/').replaceAll("'","'\\''")+"'").join('\n'));
 try{await correr(['-f','concat','-safe','0','-i',txt,'-map','0:v:0','-map','0:a?','-c','copy','-movflags','+faststart',tmp]);fs.renameSync(tmp,salida);}finally{fs.rmSync(txt,{force:true});fs.rmSync(tmp,{force:true});}
 const info=jsonCamaraFija(registro,archivos);let t=0;info.video=basename(salida);info.duracion=duracionDe(await sonda(salida));
 for(const tr of info.tramos)for(const a of tr.archivos){a.en_video=Math.round(t*1000)/1000;t+=a.duracion;}
 info.bot={video:salida,nombre_partido:nombre,comando:`python pipeline/analizar.py "${salida}"`,listo:new Date().toISOString()};
 guardarJSON(resolve(carpeta,'camara_fija.json'),info);
 if(cola){let q=[];try{q=JSON.parse(fs.readFileSync(cola,'utf8'));}catch{}q=q.filter(x=>String(x.fixture_id)!==String(info.fixture_id));q.push({fixture_id:info.fixture_id,nombre_partido:nombre,video:salida,json:resolve(carpeta,'camara_fija.json'),listo:info.bot.listo});guardarJSON(cola,q);}
 return info;
}
