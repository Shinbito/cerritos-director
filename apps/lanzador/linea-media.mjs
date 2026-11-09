// Compilación de una línea de tiempo (partido o highlight) con ffmpeg y progreso real (-progress de ffmpeg).
// Partido: cada clip se corta por COPIA (sin recomprimir; corte exacto opcional) y las animaciones se convierten al
// formato del partido; después se une todo por copia (unirPartido). Nada carga un video entero en memoria.
// Highlight: los clips son cortos y de cámaras distintas: se recomprimen a un formato común con sus transiciones.
import fs from 'node:fs';import os from 'node:os';import {spawn} from 'node:child_process';import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {FFMPEG} from './var.mjs';
import {sondearCompleto,unirPartido} from './partido-media.mjs';
import {prepararParte} from './partes-media.mjs';
import {argsSalida,normalizarPieza,buscarAnimacion,carpetaAnimaciones} from './partido-edicion.mjs';
import {Progreso,posiciones,duracionItem,validarLinea,TRANSICIONES} from './linea-modelo.mjs';
import {LOGO_LIGA} from './animacion-resumen.mjs';
import {registrar} from './procesos.mjs';
const AQUI=dirname(fileURLToPath(import.meta.url));
export const LOGO_CERRITOS=[resolve(AQUI,'escudo-cerritos-pro.png'),resolve(AQUI,'../escritorio/build/icon.png')].find(f=>fs.existsSync(f))||null;
export const LOGO=LOGO_CERRITOS;
// GPU ocupada por el análisis (D:\futbol-bot\gpu.lock): todo en CPU.
export const gpuOcupada=()=>[process.env.CERRITOS_GPU_LOCK,'D:/futbol-bot/gpu.lock'].filter(Boolean).some(f=>{try{return fs.existsSync(f);}catch{return false;}});
// ffmpeg con prioridad baja que informa avance (0..1) según out_time sobre la duración esperada.
export function ffmpegProgreso(args,{signal,duracion=0,alAvance=()=>{},cwd}={}){
 return new Promise((ok,fallo)=>{
  const p=registrar(spawn(FFMPEG,['-hide_banner','-loglevel','error','-nostats','-progress','pipe:1','-y',...args],{cwd,signal,windowsHide:true,stdio:['ignore','pipe','pipe']}));
  try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}
  let e='',resto='';p.stderr.on('data',b=>e=(e+b).slice(-1800));
  p.stdout.on('data',b=>{resto+=b;const l=resto.split(/\r?\n/);resto=l.pop();for(const x of l){const m=/^out_time_us=(\d+)/.exec(x);if(m&&duracion>0)alAvance(Math.min(1,Number(m[1])/1e6/duracion));}});
  p.on('error',fallo);p.on('exit',c=>c?fallo(Error(e.trim()||'ffmpeg '+c)):(alAvance(1),ok()));
 });
}
function fuenteTexto(){const f=[resolve(process.env.WINDIR||'C:/Windows','Fonts/arialbd.ttf'),resolve(process.env.WINDIR||'C:/Windows','Fonts/arial.ttf'),'/System/Library/Fonts/Supplemental/Arial Bold.ttf','/System/Library/Fonts/Supplemental/Arial.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'].find(f=>fs.existsSync(f));return f?"fontfile='"+f.replaceAll('\\','/').replaceAll(':','\\:')+"':":'';}
// Pieza de respaldo con el logo de Cerritos (entretiempo sin archivo, o transición base). 1920x1080 30 c/s con audio mudo.
export async function piezaLogo(salida,{texto='',duracion=4,correr=ffmpegProgreso,signal,alAvance,logo:LOGO=LOGO_CERRITOS}={}){
 fs.mkdirSync(dirname(salida),{recursive:true});const tmp=salida+'.parcial.mp4',txt=salida+'.txt';
 const fo=Math.max(.1,Math.min(.5,duracion/4)),entradas=['-f','lavfi','-i',`color=c=0x0d1117:s=1920x1080:r=30:d=${duracion}`,...(LOGO?['-loop','1','-framerate','30','-i',LOGO]:[]),'-f','lavfi','-i','anullsrc=r=48000:cl=stereo'];
 let filtro=LOGO?`[1:v]scale=-1:${texto?420:560},format=rgba[logo];[0:v][logo]overlay=(W-w)/2:(H-h)/2-${texto?70:0}:shortest=1`:'[0:v]null';
 if(texto){fs.writeFileSync(txt,texto);filtro+=`,drawtext=${fuenteTexto()}textfile='${basename(txt)}':fontcolor=0xF7B618:fontsize=84:x=(w-text_w)/2:y=h*0.78`;}
 filtro+=`,fade=t=in:st=0:d=${fo},fade=t=out:st=${Math.max(0,duracion-fo)}:d=${fo},format=yuv420p[v]`;
 try{await correr([...entradas,'-filter_complex',filtro,'-map','[v]','-map',(LOGO?2:1)+':a:0','-t',String(duracion),'-c:v','libx264','-preset','veryfast','-crf','18','-c:a','aac','-b:a','192k','-movflags','+faststart',tmp],{signal,duracion,alAvance,cwd:dirname(salida)});fs.renameSync(tmp,salida);}
 finally{fs.rmSync(tmp,{force:true});fs.rmSync(txt,{force:true});}
 return salida;
}
// Dónde está cada pieza: archivo del usuario (animaciones/…) o respaldo con logo generado y guardado en cache.
export function piezasDisponibles(dir=carpetaAnimaciones()){
 const tr=resolve(dir,'transiciones'),r={};
 for(const k of ['inicio','final','entretiempo'])r[k]=buscarAnimacion(dir,k);
 r.transiciones=Array.from({length:TRANSICIONES},(_,i)=>buscarAnimacion(tr,'transicion_'+(i+1)));
 return r;
}
export async function rutaPieza(item,{animaciones=carpetaAnimaciones(),cache,correr,signal,alAvance,resumenes={}}={}){
 const p=piezasDisponibles(animaciones);
 // Resúmenes (highlight del 1T / final): archivos del partido, no de la carpeta de animaciones.
 if(item.tipo==='animacion'&&/^resumen/.test(item.animacion)){const f=resumenes[item.animacion];if(!f||!fs.existsSync(f))throw Error('Falta el '+(item.animacion==='resumen1T'?'highlight del 1T':'highlight final')+': compílalo en la pestaña Highlight o quita la pieza.');return f;}
 if(item.tipo==='animacion'){if(p[item.animacion])return p[item.animacion];if(item.animacion!=='entretiempo')throw Error('Falta la animación '+item.animacion+' en '+animaciones);
  // Entretiempo de respaldo (sin animación con estadísticas ni entretiempo.*): logo de LIGA CERRITOS, no el de Cerritos Pro.
  const f=resolve(cache,`entretiempo-liga-${duracionItem(item)}.mp4`);if(!fs.existsSync(f))await piezaLogo(f,{texto:'ENTRETIEMPO',duracion:duracionItem(item),correr,signal,alAvance,logo:fs.existsSync(LOGO_LIGA)?LOGO_LIGA:LOGO});return f;}
 if(item.tipo==='transicion'){const propia=p.transiciones[item.numero-1];if(propia)return propia;const f=resolve(cache,`transicion-base-${duracionItem(item)}.mp4`);if(!fs.existsSync(f))await piezaLogo(f,{duracion:duracionItem(item),correr,signal,alAvance});return f;}
 throw Error('No es una pieza.');
}
export const QUEMAR_PARALELO=Math.max(1,Number(process.env.CERRITOS_QUEMAR_PARALELO)||2);
const PESO={copia:.012,exacto:.5,codificar:1.2,marcador:1.6,pieza:1.5,unir:.012};
// Placa oficial (la misma de Kick: resumen del 1T o del partido, PNG transparente de gol-obs.html) sobre el último
// cuadro del clip anterior desenfocado y oscurecido, con fundido de entrada y salida. 1920x1080 30 c/s, audio mudo.
export const PLACA_S=8;
export async function piezaPlaca(png,salida,{fondo=null,duracion=PLACA_S,correr=ffmpegProgreso,signal,alAvance}={}){
 fs.mkdirSync(dirname(salida),{recursive:true});const tmp=salida+'.parcial.mp4',cuadro=salida+'.fondo.png';
 try{let base=['-f','lavfi','-i',`color=c=0x0d1117:s=1920x1080:r=30:d=${duracion}`];
  if(fondo){try{await correr(['-sseof','-2','-i',fondo,'-an','-vf','scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,boxblur=12:2,eq=brightness=-0.25','-update','1',cuadro],{signal});if(fs.existsSync(cuadro))base=['-loop','1','-framerate','30','-t',String(duracion),'-i',cuadro];}catch{}}
  const fo=Math.min(.6,duracion/5);
  await correr([...base,'-loop','1','-framerate','30','-t',String(duracion),'-i',png,'-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-filter_complex',
   `[0:v]scale=1920:1080,setsar=1,format=yuv420p[f];[1:v]scale=1920:1080:force_original_aspect_ratio=decrease,format=rgba[p];[f][p]overlay=(W-w)/2:(H-h)/2:shortest=1,fade=t=in:st=0:d=${fo},fade=t=out:st=${Math.max(0,duracion-fo)}:d=${fo},format=yuv420p[v]`,
   '-map','[v]','-map','2:a:0','-t',String(duracion),'-r','30','-c:v','libx264','-preset','veryfast','-crf','18','-c:a','aac','-b:a','192k','-movflags','+faststart',tmp],{signal,duracion,alAvance});
  fs.renameSync(tmp,salida);}
 finally{fs.rmSync(tmp,{force:true});fs.rmSync(cuadro,{force:true});}
 return salida;
}
// items: línea validada; medios: [{id,ruta,nombre,duracion}]; quemar(medio,{periodo,correr,signal}) => ruta con marcador (opcional).
// placas: {entretiempo, final} PNG oficiales (renderOficial con resumenes): el entretiempo sin animación propia muestra
// el resumen del 1T y antes de la animación final se agrega «Resumen del partido», como en la transmisión de Kick.
export async function compilarLinea({items,medios,salida,modo='partido',exacto=false,quemar=null,animaciones=carpetaAnimaciones(),signal,alProgreso=()=>{},sonda=sondearCompleto,correr=ffmpegProgreso,preparar=prepararParte,unir=unirPartido,periodos={},resumenes={},placas={}}){
 items=validarLinea(items,medios);if(!items.some(it=>it.tipo==='clip'))throw Error('La línea de tiempo no tiene clips.');
 // Un MP4 en placas (animación de resumen con estadísticas, animacion-resumen.mjs) manda sobre entretiempo.* de la carpeta;
 // una placa PNG (respaldo) sólo se usa si no hay entretiempo.* propio.
 const esVideo=f=>/\.(mp4|mov|m4v|mkv)$/i.test(String(f||''));
 const conPlaca=it=>it.tipo==='animacion'&&(it.animacion==='resumenPartido'||(it.animacion==='entretiempo'&&placas.entretiempo&&fs.existsSync(placas.entretiempo)&&(esVideo(placas.entretiempo)||!piezasDisponibles(animaciones).entretiempo)));
 // El resumen del partido es un bloque de la línea (resumenPartido). Sin animación generada ni placa, se omite.
 if(!(placas.final&&fs.existsSync(placas.final)))items=items.filter(it=>it.animacion!=='resumenPartido');
 const porId=new Map(medios.map(m=>[m.id,m])),dir=resolve(dirname(salida),'.cerritos/linea/trabajo-'+Date.now().toString(36)),cache=resolve(dirname(salida),'.cerritos/linea/piezas');
 fs.mkdirSync(dir,{recursive:true});fs.mkdirSync(cache,{recursive:true});const aux=[];
 const usados=[...new Set(items.filter(it=>it.tipo==='clip').map(it=>it.medio))];
 const quemados=modo==='partido'&&quemar?usados:[];
 const etapas=[{etapa:'preparando',nombre:'Revisando los videos',peso:1},...(quemados.length?[{etapa:'codificando',nombre:'Marcador en '+(quemados.length===1?porId.get(quemados[0]).nombre:quemados.length+' videos (de a '+Math.min(QUEMAR_PARALELO,quemados.length)+' a la vez)'),peso:quemados.reduce((s,id)=>s+porId.get(id).duracion*PESO.marcador,0)/Math.min(QUEMAR_PARALELO,quemados.length)}]:[]),
  ...items.map(it=>it.tipo==='clip'?{etapa:modo==='partido'?'uniendo':'codificando',nombre:(modo==='partido'?'Cortando ':'Codificando ')+it.nombre,peso:modo==='partido'?(exacto?3:0)+1+duracionItem(it)*(PESO.copia):duracionItem(it)*PESO.codificar}:{etapa:'animaciones',nombre:it.nombre,peso:1+duracionItem(it)*PESO.pieza}),
  {etapa:'uniendo',nombre:'Uniendo el video final',peso:2+items.reduce((s,it)=>s+duracionItem(it),0)*PESO.unir}];
 const prog=new Progreso(etapas);let paso=0;const avisar=f=>alProgreso(prog.avance(paso,f));
 const correrPaso=dur=>(args,o={})=>correr(args,{...o,signal,duracion:o.duracion??dur,alAvance:f=>avisar(f)});
 try{
  avisar(0);
  const info=new Map();for(const id of usados){signal?.throwIfAborted();const m=porId.get(id);if(!fs.existsSync(m.ruta))throw Error('No encuentro el video '+m.nombre+' ('+m.ruta+'). ¿Se movió o se desconectó el disco?');info.set(id,await sonda(m.ruta));}
  const rutas=new Map(usados.map(id=>[id,porId.get(id).ruta]));const durQuemado=new Map();
  // Marcador: varios videos A LA VEZ (el codificador de la tarjeta rinde más con 2 sesiones); avance combinado.
  if(quemados.length){paso++;avisar(0);const total=quemados.reduce((s,id)=>s+porId.get(id).duracion,0)||1,frac=new Map(),cola=[...quemados];
   const uno=async id=>{signal?.throwIfAborted();const periodo=Object.entries(periodos).find(([k])=>items.find(it=>it.id===k)?.medio===id)?.[1]||1,m=porId.get(id);
    const q=await quemar(m,{periodo,signal,correr:(args,o={})=>correr(args,{...o,signal,duracion:o.duracion??m.duracion,alAvance:f=>{frac.set(id,f);avisar([...frac].reduce((s,[k,v])=>s+v*porId.get(k).duracion,0)/total);}})});rutas.set(id,q);frac.set(id,1);
    // recomprimir puede acortar el video unos cuadros (iPhone VFR): el recorte no debe quedar fuera de la parte
    if(q!==m.ruta){const iq=await sonda(q);info.set(id,iq);const d=Number(iq.format?.duration);if(d>0)durQuemado.set(id,d);}};
   await Promise.all(Array.from({length:Math.min(QUEMAR_PARALELO,cola.length)},async()=>{while(cola.length)await uno(cola.shift());}));}
  // Formato de destino = el del primer clip TAL COMO SE UNE (con marcador quemado es el del video quemado, p. ej. H.264
  // aunque el original del iPhone sea HEVC): las animaciones se convierten a ese formato.
  // Aviso TEMPRANO (antes de animaciones y unión): en el partido todos los videos se unen por copia, así que tienen que
  // venir con el mismo codec/tamaño/fps. Si no, se dice cuál y por qué ahora, no al 98 %.
  if(modo==='partido'){const firma=id=>{const v=info.get(id)?.streams?.find(s=>s.codec_type==='video')||{};return [v.codec_name,v.width,v.height,v.pix_fmt,Math.round((([n,d=1])=>n/d)(String(v.r_frame_rate||'0').split('/').map(Number))||0)].join(' ');};
   const f0=firma(usados[0]),malo=usados.find(id=>firma(id)!==f0);if(malo)throw Error(`Los videos del partido no tienen el mismo formato y no se pueden unir sin recomprimir: ${porId.get(usados[0]).nombre} (${f0}) ≠ ${porId.get(malo).nombre} (${firma(malo)}).`);}
  const ref=info.get(items.find(it=>it.tipo==='clip').medio),v0=ref.streams.find(s=>s.codec_type==='video'),a0=ref.streams.find(s=>s.codec_type==='audio');if(!v0)throw Error('El primer clip no tiene video.');
  // Highlight: formato común 1080p 60 c/s H.264 + AAC (los clips vienen de cámaras y cortes distintos).
  const vh={codec_name:'h264',width:1920,height:1080,r_frame_rate:'60/1',pix_fmt:'yuv420p',time_base:'1/60000',color_space:'bt709',color_primaries:'bt709',color_transfer:'bt709'},ah={codec_name:'aac',sample_rate:48000,channels:2,bit_rate:192000};
  const destino=modo==='partido'?{v:v0,a:a0}:{v:vh,a:ah};
  const archivos=[],piezas=new Map();
  for(const it of items){paso++;avisar(0);signal?.throwIfAborted();const dur=duracionItem(it);
   if(it.tipo==='clip'){
    if(modo==='partido'){const out=resolve(dir,`${archivos.length}-clip.mp4`);const tope=durQuemado.get(it.medio)??Infinity,fin=Math.min(it.fin,tope),inicio=Math.min(it.inicio,Math.max(0,fin-.05));
     // Clip = el video quemado entero (lo normal con el iPhone): se une tal cual, sin copiarlo antes (evita leer y escribir GB de más).
     const durArchivo=durQuemado.get(it.medio)??Number(info.get(it.medio)?.format?.duration);
     if(!exacto&&durQuemado.has(it.medio)&&inicio<=.05&&Number.isFinite(durArchivo)&&fin>=durArchivo-.05){archivos.push({archivo:rutas.get(it.medio),item:it});continue;}
     const r=await preparar(rutas.get(it.medio),out,{inicio,fin,exacto,quitar:[]},{signal,correr:correrPaso(dur),sonda});
     if(r.archivo!==rutas.get(it.medio))aux.push(r.archivo);archivos.push({archivo:r.archivo,item:it});}
    else{const out=resolve(dir,`${archivos.length}-clip.mp4`);aux.push(out);const tieneAudio=info.get(it.medio).streams.some(s=>s.codec_type==='audio');
     await correrPaso(dur)(['-ss',String(it.inicio),'-i',rutas.get(it.medio),...(tieneAudio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']),'-t',String(dur),'-map','0:v:0','-map',tieneAudio?'0:a:0':'1:a:0','-vf','scale=1920:1080:force_original_aspect_ratio=decrease:out_color_matrix=bt709:out_range=tv,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=60,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv','-af','aresample=48000,asetpts=PTS-STARTPTS,apad','-c:v','libx264','-preset','faster','-crf','18','-threads','4','-c:a','aac','-b:a','192k','-ar','48000','-ac','2','-video_track_timescale','60000','-movflags','+faststart',out]);
     archivos.push({archivo:out,item:it});}
   }else{
    const placa=conPlaca(it),clave=placa?'placa:'+it.id:it.tipo+':'+(it.animacion||it.numero)+':'+dur;
    if(!piezas.has(clave)){const previo=[...archivos].reverse().find(a=>a.item.tipo==='clip')?.archivo||null;
     let fuente;const png=it.animacion==='entretiempo'?placas.entretiempo:placas.final;if(placa&&esVideo(png))fuente=png;else if(placa){fuente=resolve(dir,`placa-${piezas.size}.mp4`);aux.push(fuente);await piezaPlaca(it.animacion==='entretiempo'?placas.entretiempo:placas.final,fuente,{fondo:previo,duracion:dur,correr:correrPaso(dur),signal,alAvance:f=>avisar(f*.3)});}
     else fuente=await rutaPieza(it,{animaciones,cache,correr:correrPaso(dur),signal,alAvance:f=>avisar(f*.3),resumenes});const out=resolve(dir,`pieza-${piezas.size}.mp4`);aux.push(out);
     await normalizarPieza(fuente,out,{v:destino.v,a:destino.a,signal,sonda,correr:correrPaso(dur)});
     piezas.set(clave,out);}
    archivos.push({archivo:piezas.get(clave),item:it});}
  }
  paso++;avisar(0);signal?.throwIfAborted();
  const total=items.reduce((s,it)=>s+duracionItem(it),0);let resultado;
  if(archivos.length===1){fs.copyFileSync(archivos[0].archivo,salida);const d=await sonda(salida);resultado={archivo:salida,duracion:Number(d.format.duration),duraciones:[Number(d.format.duration)]};}
  else resultado=await unir(archivos.map(a=>a.archivo),salida,{signal,sonda,compatibles:true,correr:correrPaso(total)});
  let t=0;const marcas=archivos.map((a,i)=>{const d=resultado.duraciones?.[i]??duracionItem(a.item);const m={nombre:a.item.nombre,tipo:a.item.tipo,inicio:t,duracion:d};t+=d;return m;});
  alProgreso({...prog.avance(etapas.length-1,1),porcentaje:100});
  return {...resultado,marcas,modo,exacto,items:items.length};
 }finally{for(const f of aux)fs.rmSync(f,{force:true});fs.rmSync(dir,{recursive:true,force:true});}
}
// Proxy liviano para la vista previa (360p H.264, GOP corto: se mueve rápido el cabezal). Mismo tiempo que el original.
export async function crearProxy(entrada,salida,{duracion,signal,alAvance,correr=ffmpegProgreso}={}){
 const tmp=salida+'.parcial.mp4';fs.mkdirSync(dirname(salida),{recursive:true});
 try{await correr(['-i',entrada,'-map','0:v:0','-map','0:a?','-vf','scale=-2:360,format=yuv420p','-c:v','libx264','-preset','ultrafast','-crf','30','-g','30','-threads','2','-c:a','aac','-b:a','96k','-ac','2','-movflags','+faststart',tmp],{signal,duracion,alAvance});fs.renameSync(tmp,salida);}
 finally{fs.rmSync(tmp,{force:true});}return salida;
}
// Miniatura de un instante (búsqueda rápida por fotograma clave, 160 px de alto). No lee el video entero.
export async function miniatura(entrada,salida,t,{correr=ffmpegProgreso}={}){
 fs.mkdirSync(dirname(salida),{recursive:true});const tmp=salida+'.parcial.jpg';
 try{await correr(['-ss',String(Math.max(0,t)),'-i',entrada,'-frames:v','1','-vf','scale=-2:90','-q:v','6','-f','image2',tmp]);fs.renameSync(tmp,salida);}finally{fs.rmSync(tmp,{force:true});}return salida;
}
export {posiciones};
