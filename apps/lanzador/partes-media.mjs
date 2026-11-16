import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {FFMPEG} from './var.mjs';
import {ejecutar} from './media.mjs';
import {registrar} from './procesos.mjs';
import {sondearCompleto,unirPartido} from './partido-media.mjs';
import {codecMaximo,colorOriginal,tasa,medirCalidad} from './calidad.mjs';
export function tramosConservados(duracion,{inicio=0,fin=duracion,quitar=[],exacto=false}={}){
 if(!Number.isFinite(duracion)||duracion<=0||!Number.isFinite(inicio)||!Number.isFinite(fin)||inicio<0||fin>duracion+.001||fin<=inicio||!Array.isArray(quitar)||quitar.length>100)throw Error('Recorte fuera de la parte.');
 const cortes=quitar.map(q=>{if(!Number.isFinite(q.inicio)||!Number.isFinite(q.fin)||q.inicio<inicio||q.fin>fin||q.fin<=q.inicio)throw Error('Tramo a quitar inválido.');return {...q};}).sort((a,b)=>a.inicio-b.inicio);
 const tramos=[];let cursor=inicio;for(const q of cortes){if(q.inicio<cursor)throw Error('Los tramos a quitar se superponen.');if(q.inicio>cursor)tramos.push({inicio:cursor,fin:q.inicio});cursor=q.fin;}if(cursor<fin)tramos.push({inicio:cursor,fin});if(!tramos.length)throw Error('El recorte quita toda la parte.');
 return {inicio,fin,quitar:cortes,exacto:!!exacto,tramos};
}
// Escanear todos los fotogramas clave de un tiempo de 45 min lee el archivo entero (~2 min por 2 GB en disco mecánico).
// Con `cerca` solo se leen ventanas de ±12 s alrededor de cada corte; si alguna ventana no trae clave, se escanea todo.
const VENTANA=12;
export async function fotogramasClave(archivo,{cerca=null,duracion=Infinity,probar=sondearClaves}={}){
 if(Array.isArray(cerca)&&cerca.length){const puntos=[...new Set(cerca.map(Number).filter(Number.isFinite))].sort((a,b)=>a-b);
  const k=await probar(archivo,puntos.map(t=>`${Math.max(0,t-VENTANA).toFixed(3)}%+${2*VENTANA}`).join(','),60000);
  const cubierto=puntos.every(t=>(t<=VENTANA||k.some(x=>x<=t+1e-4&&x>=t-VENTANA))&&(t>=duracion-VENTANA||k.some(x=>x>=t-1e-4&&x<=t+VENTANA)));
  if(cubierto)return k;}
 return probar(archivo,null,15*60000);
}
// Registrado en procesos.mjs: al Salir de la app se mata (antes quedaba vivo hasta su timeout de 15 min).
export function sondearClaves(archivo,intervalos,timeout){const exe=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');return new Promise((ok,no)=>registrar(execFile(exe,['-v','error','-select_streams','v:0',...(intervalos?['-read_intervals',intervalos]:[]),'-skip_frame','nokey','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',archivo],{windowsHide:true,maxBuffer:64*1024**2,timeout},(e,s)=>{if(e)return no(e);try{ok([...new Set(JSON.parse(s).frames.map(f=>Number(f.best_effort_timestamp_time)).filter(Number.isFinite))].sort((a,b)=>a-b));}catch(e){no(e);}})));}
export function ajustarClaves(tramos,claves,duracion){
 const k=[...new Set([0,...claves,duracion])].sort((a,b)=>a-b),ajustados=[];
 for(const t of tramos){const inicio=k.filter(x=>x<=t.inicio+.0001).at(-1)??0,fin=k.find(x=>x>=t.fin-.0001)??duracion,prev=ajustados.at(-1);if(prev&&inicio<=prev.fin)prev.fin=Math.max(prev.fin,fin);else ajustados.push({inicio,fin});}
 return ajustados;
}
// bordesRapidos (editor de línea): los bordes HEVC del corte exacto van con x265 «faster» en vez de «slow» (medido con
// HEVC 1080p60: 14,3 s → 4,6 s por corte; son < 1 s de video por borde, CRF 16 igual). Las exportaciones siguen en «slow».
export async function prepararParte(entrada,salida,edicion,{correr=ejecutar,sonda=sondearCompleto,claves=fotogramasClave,signal,bordesRapidos=false}={}){
 const d=await sonda(entrada),v=d.streams.find(s=>s.codec_type==='video'),a=d.streams.find(s=>s.codec_type==='audio'),duracion=Number(v?.duration||d.format?.duration),plan=tramosConservados(duracion,edicion);
 if(plan.tramos.length===1&&plan.inicio===0&&Math.abs(plan.fin-duracion)<.001&&!plan.quitar.length)return {archivo:entrada,tramos:plan.tramos,duracion,metodo:'original',original:medirCalidad(d),bordes_s:0};
 const k=[...new Set([0,...await claves(entrada,{cerca:plan.tramos.flatMap(t=>[t.inicio,t.fin]),duracion}),duracion])].sort((a,b)=>a-b),tramos=plan.exacto?plan.tramos:ajustarClaves(plan.tramos,k,duracion),archivos=[],aux=[],largos=[];let bordes=0;
 let fuente=entrada;
 const dir=dirname(salida);fs.mkdirSync(dir,{recursive:true});
 const escribir=async(inicio,fin,copia)=>{if(fin-inicio<.0001)return;const out=salida+`.trozo-${archivos.length}.mp4`;aux.push(out);
  if(!copia&&!['h264','hevc'].includes(v.codec_name))throw Error('El corte exacto requiere H.264 o HEVC; usa cortes por fotogramas clave.');
  const encoder=copia?['-map','0:v:0','-map','0:a?','-c','copy']:['-map','0:v:0','-map','0:a?',...codecMaximo(v).map(x=>bordesRapidos&&v.codec_name==='hevc'&&x==='slow'?'faster':x),'-pix_fmt',v.pix_fmt||'yuv420p','-r',v.r_frame_rate||v.avg_frame_rate,...colorOriginal(v),...(v.codec_name==='h264'&&v.profile?['-profile:v',v.profile.toLowerCase().replace('constrained ','')]:[]),...(v.level?['-level:v',v.codec_name==='hevc'?String(v.level/30):String(v.level/10)]:[]),...(a?['-c:a',a.codec_name,'-ar',String(a.sample_rate),'-ac',String(a.channels),'-b:a',String(a.bit_rate||192000)]:['-an'])];
  await correr(['-ss',String(inicio),'-i',fuente,'-t',String(fin-inicio),...encoder,...(copia?['-bsf:v',`noise=drop='lt(pts*tb,0)+gte(pts*tb,${fin-inicio})'`,...(a?['-bsf:a',`noise=drop='lt(pts*tb,0)+gte(pts*tb,${fin-inicio})'`]:[])]:[]),...(copia?[]:['-frames:v',String(Math.max(1,Math.round((fin-inicio)*(tasa(v.r_frame_rate)||60))))]),'-video_track_timescale',String(Number(v.time_base?.split('/')[1])||60000),'-avoid_negative_ts','disabled',out],{signal});archivos.push(out);largos.push(fin-inicio);if(!copia)bordes+=fin-inicio;
 };
 try{
  // Copia: cada tramo se copia leyendo el original directo (sin remux previo) y, si hay varios, se unen sin faststart.
  // -ss con copia deja ~1 s de audio previo (y B-frames) ocultos por la edit list; el demuxer concat ignora las edit lists
  // y desfasaba el video 1,005 s respecto del audio (medido con IMG_1720). Se descartan esos paquetes (pts<0 o >= largo)
  // y la unión usa la duración exacta de cada tramo.
  // Antes se escribía la parte ~5 veces (remux+faststart, trozos, unión+faststart): >10 min para un 1T de 2 GB en disco
  // mecánico. El demuxer concat con inpoint/outpoint se descartó: con los MOV del iPhone agregaba ~1,1 s por tramo.
  // Corte exacto: los MOV de iPhone traen pistas de metadatos con índices de búsqueda distintos; un remux previo
  // reconstruye el índice audiovisual sin cambiar un solo cuadro.
  if(plan.exacto&&d.streams.some(s=>s.codec_type==='data')){fuente=salida+'.fuente.mp4';aux.push(fuente);await correr(['-i',entrada,'-map','0:v:0','-map','0:a?','-c','copy','-video_track_timescale',String(Number(v.time_base?.split('/')[1])||60000),fuente],{signal});}
  for(const t of tramos){if(!plan.exacto){await escribir(t.inicio,t.fin,true);continue;}
   const primero=k.find(x=>x>=t.inicio-.0001),ultimo=k.filter(x=>x<=t.fin+.0001).at(-1);
   if(primero>=ultimo){await escribir(t.inicio,t.fin,false);continue;}
   // El GOP copiado termina INCLUYENDO el fotograma clave `ultimo`: sus imágenes iniciales (RASL, se decodifican después
   // de él pero se muestran antes) lo referencian; si se cortaba justo antes de `ultimo` quedaban ~3 cuadros dañados
   // («Could not find ref with POC», medido con IMG_1722). La cola recomprimida empieza un cuadro después.
   const cuadro=1/(tasa(v.r_frame_rate)||60),corte=Math.min(t.fin,ultimo+cuadro);
   await escribir(t.inicio,primero,false);await escribir(primero,corte,true);await escribir(corte,t.fin,false);
  }
  let resultado;if(archivos.length===1){fs.renameSync(archivos[0],salida);resultado={archivo:salida,duracion:Number((await sonda(salida)).format.duration)};}else{// Corte exacto (bordes de otro codificador): queda en MPEG-TS para que el montaje final no reconvierta sus cabeceras.
   const destino=plan.exacto&&v.codec_name==='hevc'?salida.replace(/\.mp4$/i,'')+'.ts':salida;resultado=await unirPartido(archivos,destino,{correr,sonda,signal,compatibles:true,duraciones:largos,faststart:false});}
  const esperado=tramos.reduce((s,t)=>s+t.fin-t.inicio,0),tolerancia=plan.exacto?Math.max(.03,2/(tasa(v.r_frame_rate)||30)):Math.max(.5,Math.max(1,tramos.length)*.25);
  // Copia: cada tramo puede durar ~5 cuadros más (último cuadro y reordenamiento B; medido con IMG_1720: +0,083 s por corte).
  if(Math.abs(resultado.duracion-esperado)>tolerancia)throw Error(`El recorte no coincide con el intervalo (esperado ${esperado.toFixed(3)} s, resultado ${resultado.duracion.toFixed(3)} s); no se usará en el partido.`);
  // Decodificar verifica los cambios de parámetros entre bordes y GOP originales.
  if(plan.exacto)await correr(['-xerror','-i',resultado.archivo,'-f','null','-'],{signal});
  return {...resultado,tramos,metodo:plan.exacto?'bordes exactos':'copia por fotogramas clave',bordes_s:bordes,original:medirCalidad(d),exportado:medirCalidad(await sonda(resultado.archivo)),aviso:plan.exacto?'Solo se recomprimieron los bordes de cada corte.':'Inicio/fin ajustados hacia fuera a fotogramas clave; los tramos muy cortos pueden conservarse. Revisa los tiempos efectivos.'};
 }catch(e){fs.rmSync(salida,{force:true});fs.rmSync(salida.replace(/\.mp4$/i,'')+'.ts',{force:true});throw e;}finally{for(const f of aux)fs.rmSync(f,{force:true});}
}
