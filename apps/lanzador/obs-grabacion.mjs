// Grabacion del partido desde OBS (TAREA_GPT_DIRECTOR_9):
//  - LIMPIA (preferida): filtro "Source Record" (plugin gratuito de Exeldro) sobre la escena "Partido". Graba la camara
//    elegida + marcador + barras de gol, SIN repeticiones ni VAR, aunque al aire haya una repeticion.
//    Se maneja por obs-websocket: CallVendorRequest vendor "source-record" (record_start/record_pause/record_unpause/
//    record_stop) con respaldo en SetSourceFilterSettings record_mode (0 ninguno, 1 siempre).
//  - PROGRAMA (respaldo si falta el plugin): StartRecord/PauseRecord/ResumeRecord/StopRecord de OBS. Guarda los instantes
//    (tiempo del archivo) en que estuvo al aire Repeticion/VAR para recortarlos despues: esos tramos del juego se pierden.
// Grabar -> grabar; Pausar / VAR -> pausa (mismo archivo); entretiempo / fin / otro partido -> detener (1T y 2T separados).
// Indice por partido: <carpeta del partido>/.cerritos/obs-grabacion.json
import fs from 'node:fs';import {resolve,dirname,basename,extname} from 'node:path';
import {ESCENA_PARTIDO} from './obs-escenas.mjs';
import {nombreGrabacion,nombreLibre} from './partes-modelo.mjs';
export const FILTRO=process.env.CERRITOS_FILTRO_LIMPIO||'Cerritos Grabación limpia';
export const ESCENA_REVISION='Revisión VAR';// cartel y análisis del VAR (var-aire.mjs)
export const ESCENAS_FUERA=['Repeticion','VAR',ESCENA_REVISION];
export const MODO_SR={ninguno:0,siempre:1};
const EXT={hybrid_mp4:'mp4',fragmented_mp4:'mp4',mp4:'mp4',hybrid_mov:'mov',fragmented_mov:'mov',mov:'mov',mkv:'mkv',ts:'ts',flv:'flv',m3u8:'m3u8'};
// Alias simples de OBS (los mismos de Ajustes > Salida simple y de Source Record) -> id del codificador en modo avanzado
export const ENCODER_ID={amd_hevc:'h265_texture_amf',amd:'h264_texture_amf',apple_hevc:'com.apple.videotoolbox.videoencoder.ave.hevc',apple_h264:'com.apple.videotoolbox.videoencoder.ave.avc',nvenc_hevc:'obs_nvenc_hevc_tex',nvenc:'obs_nvenc_h264_tex',qsv:'obs_qsv11_v2',x264:'obs_x264',
 intel_h264:'com.apple.videotoolbox.videoencoder.h264.gva',intel_h264_sw:'com.apple.videotoolbox.videoencoder.h264'};
// Orden de preferencia en el Mac. Apple Silicon: HEVC del motor de medios. Mac Intel: no existe ese HEVC (OBS lo acepta en el
// perfil pero no graba) y el HEVC de Intel (hevc.vcp) es por software: medido en un MacBook Air 2015 codifica ~5 s por minuto.
// Por eso Intel usa H.264 por hardware (h264.gva) y, si falla, H.264 por software de VideoToolbox. Windows no cambia.
export function candidatosEncoder({plataforma=process.platform,arch=process.arch}={}){
 if(plataforma!=='darwin')return [];
 return (arch==='arm64'?['apple_hevc','apple_h264']:['intel_h264','intel_h264_sw']).map(k=>ENCODER_ID[k]);
}
const aliasDe=id=>Object.keys(ENCODER_ID).find(k=>ENCODER_ID[k]===id)||id;
const HARDWARE=new Set(Object.keys(ENCODER_ID).filter(k=>!['x264','intel_h264_sw'].includes(k)));
// Calidad del filtro Source Record (sus ajustes de codificador van en los mismos ajustes del filtro). Los valores por
// defecto del codificador serian CBR 2500 kb/s: muy bajo. Alta calidad independiente del stream:
export function calidadLimpia(encoder){
 if(/^(apple|intel)|videotoolbox/.test(encoder))return {rate_control:'ABR',bitrate:40000,keyint_sec:2};          // VideoToolbox: 40 Mb/s
 if(/^(amd|nvenc|qsv)/.test(encoder))return {rate_control:'CQP',cqp:18,keyint_sec:2,preset:'quality'};
 return {rate_control:'CRF',crf:18,keyint_sec:2,preset:'veryfast'};
}
const limpio=s=>String(s??'').normalize('NFC').replace(/[\\/:*?"<>|%#\x00-\x1f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,60)||'Equipo';
const z=n=>String(n).padStart(2,'0');
export const fechaCorta=(d=new Date())=>`${d.getFullYear()}-${z(d.getMonth()+1)}-${z(d.getDate())}`;
// Misma convención que los iPhones (partes-modelo.mjs): "<fecha> <local> vs <visita> - 1T parte n - OBS limpio|programa".
// La fecha es la del día que se graba (no la del fixture), como siempre en OBS.
export function nombreSegmento(p,{periodo=1,n=1,modo='limpia',fecha=new Date()}={}){
 return nombreGrabacion({fixture_id:p?.fixture_id??0,equipo_local:limpio(p?.equipo_local||'Local'),equipo_visitante:limpio(p?.equipo_visitante||'Visita')},{periodo:periodo===2?2:1,parte:n,camara:'OBS '+(modo==='limpia'?'limpio':'programa'),fecha,ext:''});
}
const barras=p=>String(p).replace(/\\/g,'/');
export const horaArchivo=d=>`${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
// archivo real que escribio Source Record (nombre + hora que pone OBS)
export function archivoReciente(dir,nombre){try{const l=fs.readdirSync(dir).filter(f=>f.startsWith(nombre+' ')&&/\.(mp4|mkv|mov|ts)$/i.test(f)).map(f=>({f,t:fs.statSync(resolve(dir,f)).mtimeMs})).sort((a,b)=>b.t-a.t);return l[0]?barras(resolve(dir,l[0].f)):null;}catch{return null;}}

// ---------- Perfil de OBS: grabacion HQ por hardware + bufer de repeticion (sin tocar el stream) ----------
export function perfilHQ({plataforma=process.platform,arch=process.arch,actual=null,rbSeg=Number(process.env.CERRITOS_OBS_RB_SEG)||30,rbMB=2048}={}){
 const env=process.env.CERRITOS_OBS_ENCODER;
 const encoder=env||(plataforma==='darwin'?aliasDe(candidatosEncoder({plataforma,arch})[0]):HARDWARE.has(actual)?actual:'amd_hevc');
 return {encoder,formato:'hybrid_mp4',fps:60,rbSeg,rbMB};
}
// Devuelve {cambios, avisos, reiniciar}. reiniciar=true: OBS lee el codificador/bufer nuevo al reiniciar sus salidas
// (cerrar y abrir OBS una vez, sin transmitir). Claves del stream (VBitrate, StreamEncoder, servicio) no se tocan.
export async function configurarPerfil(pedir,{plataforma=process.platform,arch=process.arch,fps=true}={}){
 const cambios=[],avisos=[];const leer=async(c,n)=>(await pedir('GetProfileParameter',{parameterCategory:c,parameterName:n})).parameterValue;
 const poner=async(c,n,v)=>{const antes=await leer(c,n);if(String(antes)===String(v))return;await pedir('SetProfileParameter',{parameterCategory:c,parameterName:n,parameterValue:String(v)});cambios.push(`${c}.${n}: ${antes??'(vacío)'} → ${v}`);};
 const modo=(await leer('Output','Mode'))||'Simple';const avanzado=/^adv/i.test(modo);
 const p=perfilHQ({plataforma,arch,actual:await leer(avanzado?'AdvOut':'SimpleOutput','RecEncoder')});
 let activo=false;try{activo=(await pedir('GetRecordStatus')).outputActive;}catch{}
 if(activo)avisos.push('OBS está grabando: los ajustes de grabación se revisan la próxima vez.');
 else if(!avanzado){
  // La salida simple sólo conoce los HEVC/H.264 de Apple Silicon: en un Mac Intel no se toca su codificador
  const intel=/^intel/.test(p.encoder);if(intel)avisos.push('Mac Intel: usa Salida avanzada en Ajustes > Salida para grabar con H.264 por hardware (la salida simple no lo ofrece).');
  await poner('SimpleOutput','RecQuality','HQ');if(!intel)await poner('SimpleOutput','RecEncoder',p.encoder);await poner('SimpleOutput','RecFormat2',p.formato);
  await poner('SimpleOutput','RecRB','true');await poner('SimpleOutput','RecRBTime',p.rbSeg);await poner('SimpleOutput','RecRBSize',p.rbMB);
 }else{
  await poner('AdvOut','RecType','Standard');await poner('AdvOut','RecEncoder',ENCODER_ID[p.encoder]||p.encoder);await poner('AdvOut','RecFormat2',p.formato);
  await poner('AdvOut','RecRB','true');await poner('AdvOut','RecRBTime',p.rbSeg);await poner('AdvOut','RecRBSize',p.rbMB);
  avisos.push('Salida avanzada: revisa en Ajustes > Salida > Grabación que el control de frecuencia sea CQP/CRF o ≥ 40 Mb/s (no se puede fijar por WebSocket).');
 }
 if(fps){const v=await pedir('GetVideoSettings');const actual=v.fpsNumerator/(v.fpsDenominator||1);
  if(Math.round(actual)!==p.fps){let ocupado=activo;try{ocupado=ocupado||(await pedir('GetStreamStatus')).outputActive;}catch{}try{ocupado=ocupado||(await pedir('GetReplayBufferStatus')).outputActive;}catch{}
   if(ocupado)avisos.push(`OBS está a ${actual} c/s y hay salidas activas: cambia a ${p.fps} c/s en Ajustes > Video cuando no transmitas.`);
   else{await pedir('SetVideoSettings',{fpsNumerator:p.fps,fpsDenominator:1});cambios.push(`Video: ${actual} → ${p.fps} c/s`);}}}
 const reiniciar=cambios.some(c=>/Rec(Encoder|RB|Quality|Format)/.test(c));
 if(reiniciar)avisos.push('Perfil de OBS actualizado: cierra y abre OBS una vez (sin transmitir) para que use el codificador y el búfer de repetición nuevos.');
 return {modo,encoder:p.encoder,cambios,avisos,reiniciar};
}

// OBS lee el codificador de grabación al crear sus salidas: al abrir o al cambiar de perfil. Ir a otro perfil y volver
// lo aplica sin reiniciar OBS (probado en OBS 30.2). Sin otro perfil se crea uno temporal. Falla si hay salidas activas.
export async function refrescarPerfil(pedir,{esperar=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 const {currentProfileName:actual,profiles}=await pedir('GetProfileList');let otro=profiles.find(n=>n!==actual),temporal=null;
 if(!otro){temporal=otro='Cerritos temporal';await pedir('CreateProfile',{profileName:temporal});}else await pedir('SetCurrentProfile',{profileName:otro});
 await esperar(800);await pedir('SetCurrentProfile',{profileName:actual});await esperar(1200);
 if(temporal)await pedir('RemoveProfile',{profileName:temporal}).catch(()=>{});
}

// ---------- Tramos a quitar (modo programa) ----------
// quitar: [{desde,hasta}] en segundos del archivo. Devuelve los tramos que se conservan.
export function tramosConservados(duracion,quitar=[],{minimo=.5}={}){
 const q=quitar.map(t=>({desde:Math.max(0,t.desde),hasta:Math.min(duracion,t.hasta??duracion)})).filter(t=>t.hasta>t.desde).sort((a,b)=>a.desde-b.desde);
 const out=[];let t=0;for(const x of q){if(x.desde-t>=minimo)out.push({desde:t,hasta:x.desde});t=Math.max(t,x.hasta);}if(duracion-t>=minimo)out.push({desde:t,hasta:duracion});return out;
}
// Lista para el concat demuxer de ffmpeg (-f concat -safe 0 -i lista.txt -c copy): sin recomprimir.
// Con copia, los cortes caen en el cuadro clave anterior (OBS: cada 2 s), por eso se agrega un margen al final de cada tramo quitado.
export function listaConcat(segmentos,{margen=Number(process.env.CERRITOS_MARGEN_CORTE??2)}={}){
 const lineas=['ffconcat version 1.0'];const esc=f=>barras(f).replace(/'/g,"'\\''");
 for(const s of segmentos){if(!s.quitar?.length||!s.duracion){lineas.push(`file '${esc(s.archivo)}'`);continue;}
  for(const t of tramosConservados(s.duracion,s.quitar.map(q=>({desde:q.desde,hasta:(q.hasta??s.duracion)+margen})))){lineas.push(`file '${esc(s.archivo)}'`);if(t.desde>0)lineas.push('inpoint '+t.desde.toFixed(3));if(t.hasta<s.duracion)lineas.push('outpoint '+t.hasta.toFixed(3));}}
 return lineas.join('\n')+'\n';
}

// ---------- Controlador ----------
export class GrabacionOBS {
 constructor({pedir,carpeta,log=()=>{},ahora=()=>Date.now(),escena=ESCENA_PARTIDO,filtro=FILTRO,fuera=ESCENAS_FUERA,remuxar=null,encoders=candidatosEncoder(),esperar=ms=>new Promise(r=>setTimeout(r,ms)),reintentoMs=30000}={}){
  Object.assign(this,{pedir,carpeta,log,ahora,escena,filtro,fuera,remuxar,encoders,esperar,reintentoMs});this.error='';this.falloHasta=0;
  this.modo=null;this.estado='detenido';this.seg=null;this.aviso='';this.programa=null;this.cola=Promise.resolve();this.pausaVendor=true;this.preparada=null;this.formato='hybrid_mp4';
 }
 resumen(){return {modo:this.modo,estado:this.estado,archivo:this.seg?.archivo||null,periodo:this.seg?.periodo||null,aviso:this.error||this.aviso,error:this.error||null,tramosQuitados:this.seg?.quitar?.length||0};}
 #serie(fn){const r=this.cola.then(fn,fn);this.cola=r.catch(()=>{});return r;}
 // Source Record instalado? (GetSourceFilterKindList existe desde obs-websocket 5.4; si no, se prueba creando el filtro)
 async detectar(){
  let hay=null;try{hay=(await this.pedir('GetSourceFilterKindList')).sourceFilterKinds.includes('source_record_filter');}catch{}
  if(hay===null){try{const f=await this.pedir('GetSourceFilter',{sourceName:this.escena,filterName:this.filtro});hay=f.filterKind==='source_record_filter';}catch{hay=null;}}
  if(hay===null){try{await this.pedir('CreateSourceFilter',{sourceName:this.escena,filterName:this.filtro,filterKind:'source_record_filter',filterSettings:{record_mode:0}});hay=true;}catch(e){hay=!/kind|605/i.test(e.message+' '+e.code)?null:false;}}
  this.modo=hay===false?'programa':'limpia';
  this.aviso=hay===false?'FALTA el plugin Source Record en OBS: se graba el PROGRAMA y se recortan las repeticiones/VAR (esos tramos del juego se pierden). Instálalo: tareas/ENTREGA_OBS_LIMPIO.md':'';
  if(this.aviso)this.log(this.aviso);else this.log('Grabación limpia: Source Record en la escena '+this.escena+'.');
  return this.modo;
 }
 async #prepararFiltro(dir){
  let filtro=null;try{filtro=await this.pedir('GetSourceFilter',{sourceName:this.escena,filterName:this.filtro});}catch{}
  let encoder=process.env.CERRITOS_OBS_ENCODER||(process.platform==='darwin'?(process.arch==='arm64'?'apple_hevc':this.encoders[0]):null),formato='hybrid_mp4';
  try{const modo=(await this.pedir('GetProfileParameter',{parameterCategory:'Output',parameterName:'Mode'})).parameterValue||'Simple',cat=/^adv/i.test(modo)?'AdvOut':'SimpleOutput';
   const e=(await this.pedir('GetProfileParameter',{parameterCategory:'SimpleOutput',parameterName:'RecEncoder'})).parameterValue;if(!encoder&&HARDWARE.has(e))encoder=e;
   formato=(await this.pedir('GetProfileParameter',{parameterCategory:cat,parameterName:'RecFormat2'})).parameterValue||formato;}catch{}
  if(!EXT[formato]||formato==='m3u8'||formato==='flv')formato='hybrid_mp4';
  // sin un codificador por hardware conocido se deja el que Source Record toma del perfil (y se avisa)
  const calidad=encoder?{encoder,...calidadLimpia(encoder)}:{};if(!encoder)this.log('Grabación limpia: sin codificador por hardware en el perfil; revisa el filtro '+this.filtro+' en OBS.');
  // split_file en false: con él activo Source Record corta cada max_time_sec (15 min por defecto) o max_size_mb (2 GB)
  // y el segmento quedaría partido en archivos que el índice no conoce. Un tiempo de juego debe ser un solo archivo.
  const base={path:barras(dir),rec_format:formato,split_file:false};
  if(!filtro){await this.pedir('CreateSourceFilter',{sourceName:this.escena,filterName:this.filtro,filterKind:'source_record_filter',filterSettings:{record_mode:MODO_SR.ninguno,stream_mode:0,replay_buffer:false,...calidad,...base,cerritos:1}});}
  else{const s=filtro.filterSettings||{};const extra=s.cerritos?{}:{...calidad,cerritos:1};
   // un filtro hecho a mano se respeta salvo carpeta/formato/split_file; record_mode nunca "Recording"/"Streaming": lo maneja la app
   await this.pedir('SetSourceFilterSettings',{sourceName:this.escena,filterName:this.filtro,filterSettings:{...base,...extra,...(s.record_mode>1?{record_mode:0}:{})},overlay:true});
   if(filtro.filterEnabled===false)await this.pedir('SetSourceFilterEnabled',{sourceName:this.escena,filterName:this.filtro,filterEnabled:true});}
  this.formato=formato;return formato;
 }
 async #vendor(requestType,datos={}){const r=await this.pedir('CallVendorRequest',{vendorName:'source-record',requestType,requestData:{source:this.escena,filter:this.filtro,...datos}});
  const d=r.responseData||{};if(d.success===false)throw Error('Source Record: '+(d.error||requestType+' falló'));return d;}
 #indice(dir){return resolve(dir,'.cerritos/obs-grabacion.json');}
 #leer(dir){try{return JSON.parse(fs.readFileSync(this.#indice(dir),'utf8'));}catch{return {segmentos:[]};}}
 #guardar(dir,idx){const f=this.#indice(dir);fs.mkdirSync(dirname(f),{recursive:true});fs.writeFileSync(f+'.tmp',JSON.stringify(idx,null,1));fs.renameSync(f+'.tmp',f);}
 #registrar(){if(!this.seg)return;const idx=this.#leer(this.seg.dir);const i=idx.segmentos.findIndex(s=>s.id===this.seg.id);const {dir,...s}=this.seg;if(i>=0)idx.segmentos[i]=s;else idx.segmentos.push(s);this.#guardar(this.seg.dir,idx);}

 // quiere: GRABACION.deseado() (true/false/null); partido: timer de la liga {fixture_id,estado,periodo,...}
 aplicar(quiere,partido){return this.#serie(()=>this.#aplicar(quiere,partido));}
 async #aplicar(quiere,p){
  if(!this.modo)return this.resumen();if(quiere===null||quiere===undefined)return this.resumen();
  const fixture=p?.fixture_id??null,periodo=p?.periodo===2?2:1;
  const cierre=!p||['entretiempo','finalizado'].includes(p?.estado);
  if(this.seg&&(String(this.seg.fixture)!==String(fixture)||(quiere&&this.seg.periodo!==periodo)))await this.#detener('cambió el partido o el tiempo');
  if(quiere){if(this.estado==='pausado')await this.#reanudar();else if(this.estado==='detenido'&&this.ahora()>=this.falloHasta)await this.#iniciar(p,periodo);}
  else if(this.estado==='grabando'){if(cierre)await this.#detener(p?.estado||'sin partido');else await this.#pausar();}
  else if(this.estado==='pausado'&&cierre)await this.#detener(p?.estado||'sin partido');
  return this.resumen();
 }
 async #iniciar(p,periodo){
  const dir=resolve(this.carpeta(p),'obs');fs.mkdirSync(dir,{recursive:true});
  const previos=this.#leer(resolve(dir,'..')).segmentos.filter(s=>String(s.fixture)===String(p?.fixture_id)&&s.periodo===periodo&&s.modo===this.modo).length;
  // Nombre libre ANTES de grabar (con "Sobrescribir si existe" OBS pisaría un archivo de antes): se compara sin la
  // extensión, que todavía no se sabe; ocupado -> " (2)", " (3)"…
  const ocupados=new Set(fs.readdirSync(dir).map(f=>f.replace(/\.[^.]+$/,'').toLowerCase()));
  const pedido=nombreSegmento(p,{periodo,n:previos+1,modo:this.modo,fecha:new Date(this.ahora())});let nombre=pedido;
  for(let i=2;ocupados.has(nombre.toLowerCase());i++)nombre=`${pedido} (${i})`;
  const seg={id:String(this.ahora())+'-'+periodo,modo:this.modo,fixture:p?.fixture_id??null,periodo,nombre,dir:resolve(dir,'..'),inicio:new Date(this.ahora()).toISOString(),fin:null,archivo:null,quitar:[],pausas:0};
  if(this.modo==='limpia'){let formato;
   try{formato=await this.#prepararFiltro(dir);}
   catch(e){this.modo=seg.modo='programa';this.aviso='Source Record no respondió ('+e.message+'): se graba el PROGRAMA y se recortan repeticiones/VAR.';this.log(this.aviso);}
   if(formato){
    // la hora en el nombre evita pisar el archivo si OBS se reinicia con el filtro en "siempre"
    const patron=nombre+' %hh-%mm-%ss';
    try{await this.#vendor('record_start',{filename:patron,stop_existing:true});}
    catch(e){this.log('Source Record sin pedidos WebSocket ('+e.message+'): se usa record_mode.');await this.pedir('SetSourceFilterSettings',{sourceName:this.escena,filterName:this.filtro,filterSettings:{filename_formatting:patron,record_mode:MODO_SR.siempre},overlay:true});}
    seg.archivo=barras(resolve(dir,nombre+' '+horaArchivo(new Date(this.ahora()))+'.'+EXT[formato]));seg.carpeta=barras(dir);
   }
  }
  if(seg.modo==='programa'){
   let antes=null;try{await this.pedir('SetRecordDirectory',{recordDirectory:barras(dir)});}catch(e){this.log('OBS no permite elegir la carpeta ('+e.message+'): queda la de Ajustes > Salida.');}
   try{antes=(await this.pedir('GetProfileParameter',{parameterCategory:'Output',parameterName:'FilenameFormatting'})).parameterValue;await this.pedir('SetProfileParameter',{parameterCategory:'Output',parameterName:'FilenameFormatting',parameterValue:nombre});}catch{}
   // "Sobrescribir si existe" apagado mientras arranca (se restaura igual que el formato): si OBS no usa el nombre, no pisa.
   let pisar=null;try{const v=(await this.pedir('GetProfileParameter',{parameterCategory:'Output',parameterName:'OverwriteIfExists'})).parameterValue;if(v!=null&&String(v).toLowerCase()!=='false'){await this.pedir('SetProfileParameter',{parameterCategory:'Output',parameterName:'OverwriteIfExists',parameterValue:'false'});pisar=v;}}catch{}
   // El formato se restaura cuando la salida ya arrancó: OBS lee el nombre de forma asíncrona tras StartRecord.
   try{await this.#arrancarPrograma();}catch(e){this.falloHasta=this.ahora()+this.reintentoMs;this.error='OBS NO graba: '+e.message;this.log(this.error);throw e;}
   finally{if(antes!=null)await this.pedir('SetProfileParameter',{parameterCategory:'Output',parameterName:'FilenameFormatting',parameterValue:antes}).catch(()=>{});
    if(pisar!=null)await this.pedir('SetProfileParameter',{parameterCategory:'Output',parameterName:'OverwriteIfExists',parameterValue:pisar}).catch(()=>{});}
   this.error='';
   if(this.programa&&this.fuera.includes(this.programa))seg.quitar.push({desde:0,hasta:null,escena:this.programa});
  }
  this.seg=seg;this.estado='grabando';this.#registrar();this.log(`OBS graba ${this.modo==='limpia'?'LIMPIO (Partido)':'el PROGRAMA'}: ${nombre}`);
 }
 async #activa(ms=3000){for(let t=0;t<=ms;t+=100){try{if((await this.pedir('GetRecordStatus')).outputActive)return true;}catch{}await this.esperar(100);}return false;}
 // StartRecord puede responder bien aunque la salida no arranque (codificador inexistente): se verifica outputActive.
 // Si no graba: se reaplica el perfil (codificador recién cambiado sin reiniciar OBS) y luego se prueba el siguiente
 // codificador de candidatosEncoder (sólo en salida avanzada, la que usa ids completos).
 async #arrancarPrograma(){
  await this.pedir('StartRecord');if(await this.#activa())return;
  const leer=async(c,n)=>{try{return (await this.pedir('GetProfileParameter',{parameterCategory:c,parameterName:n})).parameterValue;}catch{return null;}};
  const avanzado=/^adv/i.test(await leer('Output','Mode')||''),actual=avanzado?await leer('AdvOut','RecEncoder'):null;
  const lista=avanzado?[actual,...this.encoders.filter(e=>e!==actual)]:[null];
  for(const e of lista){
   if(e&&e!==actual){await this.pedir('SetProfileParameter',{parameterCategory:'AdvOut',parameterName:'RecEncoder',parameterValue:e});this.log('OBS no grabó con '+(actual||'el codificador del perfil')+': se prueba '+e+'.');}
   try{await refrescarPerfil(this.pedir,{esperar:this.esperar});}catch(err){throw Error('no se pudo reaplicar el perfil ('+err.message+'); cierra y abre OBS');}
   await this.pedir('StartRecord');if(await this.#activa()){if(e&&e!==actual)this.log('OBS graba con '+e+' (este equipo no tiene '+actual+').');return;}
  }
  throw Error('la grabación no arranca'+(actual?' con el codificador '+actual:'')+'. Revisa Ajustes > Salida > Grabación en OBS');
 }
 // Respaldo del nombre: si OBS usó otro formato, el archivo se renombra al del segmento (sin pisar otro).
 #renombrar(seg,ruta){if(!ruta)return null;const nombre=basename(ruta);if(nombre.startsWith(seg.nombre))return barras(ruta);
  const destino=resolve(dirname(ruta),nombreLibre(seg.nombre+extname(ruta),n=>fs.existsSync(resolve(dirname(ruta),n))));
  try{fs.renameSync(ruta,destino);this.log('Grabación renombrada: '+nombre+' → '+basename(destino));return barras(destino);}catch(e){this.log('No se pudo renombrar '+nombre+': '+e.message);return barras(ruta);}}
 async #pausar(){
  if(this.seg.modo==='limpia'){
   if(this.pausaVendor)try{await this.#vendor('record_pause');this.estado='pausado';this.seg.pausas++;this.#registrar();return;}catch(e){this.pausaVendor=false;this.log('Source Record sin pausa ('+e.message+'): cada pausa cierra el archivo.');}
   return this.#detener('pausa');
  }
  await this.#cerrarTramo();await this.pedir('PauseRecord');this.estado='pausado';this.seg.pausas++;this.#registrar();
 }
 async #reanudar(){
  if(this.seg.modo==='limpia'){await this.#vendor('record_unpause');}
  else{await this.pedir('ResumeRecord');if(this.fuera.includes(this.programa))await this.#abrirTramo(this.programa);}
  this.estado='grabando';
 }
 async #detener(motivo){
  if(!this.seg){this.estado='detenido';return;}const seg=this.seg;
  try{if(seg.modo==='limpia'){try{await this.#vendor('record_stop');}catch{await this.pedir('SetSourceFilterSettings',{sourceName:this.escena,filterName:this.filtro,filterSettings:{record_mode:MODO_SR.ninguno},overlay:true});}}
   else{await this.#cerrarTramo();const r=await this.pedir('StopRecord');if(r.outputPath)seg.archivo=this.#renombrar(seg,r.outputPath);}}
  finally{if(seg.modo==='limpia'){const real=archivoReciente(seg.carpeta,seg.nombre);if(real)seg.archivo=real;}seg.fin=new Date(this.ahora()).toISOString();this.#registrar();this.seg=null;this.estado='detenido';}
  this.log('OBS detuvo la grabación ('+motivo+'): '+(seg.archivo?basename(seg.archivo):seg.nombre));
  if(this.remuxar&&seg.archivo&&/\.mkv$/i.test(seg.archivo))this.remuxar(seg.archivo).catch(e=>this.log('Remux a MP4: '+e.message));
 }
 async #segundos(){try{return (await this.pedir('GetRecordStatus')).outputDuration/1000;}catch{return null;}}
 async #abrirTramo(escena){if(this.modo!=='programa'||this.estado!=='grabando'||!this.seg)return;const t=await this.#segundos();if(t==null)return;if(!this.seg.quitar.some(q=>q.hasta==null))this.seg.quitar.push({desde:t,hasta:null,escena});this.#registrar();}
 async #cerrarTramo(){if(this.modo!=='programa'||!this.seg)return;const q=this.seg.quitar.find(q=>q.hasta==null);if(!q)return;const t=await this.#segundos();q.hasta=t??q.desde;this.#registrar();}
 // OBS volvio a conectar (pudo reiniciarse): el programa sigue si OBS sigue grabando; si no, se cierra el segmento y la
 // proxima orden abre otro. Source Record con record_mode "siempre" arranca solo al abrir OBS (archivo con otra hora):
 // se detiene y se reabre un segmento propio para que quede en el indice.
 reconectado(){return this.#serie(async()=>{if(!this.seg)return;
  if(this.seg.modo==='programa'){let activo=false;try{activo=(await this.pedir('GetRecordStatus')).outputActive;}catch{}if(activo)return;}
  try{await this.#detener('OBS se reconectó');}catch(e){this.log('OBS: '+e.message);}});}
 // Evento CurrentProgramSceneChanged (o la app que pone/quita Repeticion y VAR)
 alCambiarPrograma(escena){return this.#serie(async()=>{const antes=this.programa;this.programa=escena;
  if(this.modo!=='programa'||this.estado!=='grabando')return;
  if(this.fuera.includes(escena)&&!this.fuera.includes(antes))await this.#abrirTramo(escena);
  else if(!this.fuera.includes(escena))await this.#cerrarTramo();});}
}

// Segmentos grabados por OBS para un partido, por tiempo y en orden (para el partido completo / YouTube y los Reels).
export function segmentosPartido(dir,fixture){
 let idx={segmentos:[]};try{idx=JSON.parse(fs.readFileSync(resolve(dir,'.cerritos/obs-grabacion.json'),'utf8'));}catch{}
 const s=idx.segmentos.filter(s=>fixture==null||String(s.fixture)===String(fixture)).filter(s=>s.archivo&&s.fin).sort((a,b)=>a.periodo-b.periodo||a.inicio.localeCompare(b.inicio));
 const limpios=s.filter(x=>x.modo==='limpia'),usar=p=>{const l=limpios.filter(x=>x.periodo===p);return l.length?l:s.filter(x=>x.periodo===p&&x.modo==='programa');};
 return {1:usar(1),2:usar(2)};
}
