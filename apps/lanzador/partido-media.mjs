// Un partido usa una cámara elegida; los segmentos se ordenan por tiempo y número.
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {FFMPEG} from './var.mjs';
import {ejecutar} from './media.mjs';
import {medirCalidad,tasa} from './calidad.mjs';
export function sondearCompleto(archivo){const exe=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');return new Promise((ok,no)=>execFile(exe,['-v','error','-show_streams','-show_data','-show_format','-of','json',archivo],{windowsHide:true,timeout:15000},(e,s)=>{if(e)return no(e);try{ok(JSON.parse(s));}catch(e){no(e);}}));}
const firma=s=>JSON.stringify(s.streams.map(s=>[s.codec_type,s.codec_name,s.profile,s.level,s.width,s.height,s.pix_fmt,s.time_base,s.r_frame_rate,s.avg_frame_rate,s.sample_rate,s.sample_fmt,s.channels,s.channel_layout,s.extradata,s.color_space,s.color_transfer,s.color_primaries,s.tags?.rotate,s.side_data_list?.find(d=>d.rotation!=null)?.rotation]));
const escapar=s=>"file '"+resolve(s).replaceAll('\\','/').replaceAll("'","'\\''")+"'";
// fps nominal (redondeado): un corte exacto deja r_frame_rate=120/1 por el vaivén de marcas en las uniones aunque sea 60 c/s.
const compatible=d=>JSON.stringify(d.streams.filter(s=>['video','audio'].includes(s.codec_type)).map(s=>s.codec_type==='video'?[s.codec_type,s.codec_name,s.width,s.height,s.pix_fmt,Math.round(tasa(s.avg_frame_rate)||tasa(s.r_frame_rate)),s.color_space,s.color_transfer,s.color_primaries]:[s.codec_type,s.codec_name,s.sample_rate,s.channels]));
export async function unirPartido(entradas,salida,{correr=ejecutar,sonda=sondearCompleto,signal,compatibles=false,duraciones=null,faststart=true}={}){
 if(entradas.length<2)throw Error('Faltan 1T y 2T.');
 const datos=[];for(const ruta of entradas){signal?.throwIfAborted();const d=await sonda(ruta);if(!d.streams?.some(s=>s.codec_type==='video'))throw Error('El archivo no tiene video.');datos.push(d);}
 fs.mkdirSync(dirname(salida),{recursive:true});const esTs=f=>/\.ts$/i.test(String(f)),ts=esTs(salida),lista=salida+'.concat.txt',tmp=salida+(ts?'.parcial.ts':'.parcial.mp4'),aux=[];let metodo='copia';
 try{
  const iguales=datos.every(d=>firma(d)===firma(datos[0]))||(compatibles&&datos.every(d=>['h264','hevc'].includes(d.streams.find(s=>s.codec_type==='video')?.codec_name)&&compatible(d)===compatible(datos[0])));let fuentes=entradas;
  if(!iguales){const i=datos.findIndex(d=>compatible(d)!==compatible(datos[0]));const nombre=n=>String(entradas[n]).split(/[\\/]/).at(-1);throw Error('Las partes tienen formatos distintos. Para conservar los originales no se recomprime el partido. Usa partes de la misma cámara, codec, resolución, fps y audio.'+(i>0?` (${nombre(0)}: ${compatible(datos[0])} ≠ ${nombre(i)}: ${compatible(datos[i])})`:''));}
  // El demuxer concat exige la misma escala de tiempo. Remux no cambia los cuadros.
  const escala=String(Number((datos.find((d,i)=>!esTs(entradas[i]))||datos[0]).streams.find(s=>s.codec_type==='video')?.time_base?.split('/')[1])||60000);
  fuentes=[...fuentes];for(let i=0;i<fuentes.length;i++){const tb=String(Number(datos[i].streams.find(s=>s.codec_type==='video')?.time_base?.split('/')[1])||60000);if(tb===escala||esTs(fuentes[i]))continue;const out=salida+`.escala-${i}.mp4`;aux.push(out);await correr(['-i',fuentes[i],'-map','0:v:0','-map','0:a?','-c','copy','-video_track_timescale',escala,out],{signal});fuentes[i]=out;}
  const hevc=datos[0].streams.find(s=>s.codec_type==='video')?.codec_name==='hevc';
  if(hevc&&new Set(datos.map(d=>d.streams.find(s=>s.codec_type==='video')?.extradata)).size>1){
   // HEVC necesita sus VPS/SPS/PPS dentro del flujo al cambiar de codificador.
   // Concat directo en MP4 conserva solo la cabecera del primer archivo.
   // Un .ts (corte exacto ya unido) NO se reconvierte: hevc_mp4toannexb sobre un MP4 hev1 vuelve a insertar la cabecera
   // del primer codificador antes de cada clave y el decodificador descarta las RASL de cada GOP (969 errores en 5 min).
   for(let i=0;i<fuentes.length;i++){if(esTs(fuentes[i]))continue;const out=salida+`.cabeceras-${i}.ts`;aux.push(out);await correr(['-i',fuentes[i],'-map','0:v:0','-map','0:a?','-c','copy','-bsf:v','hevc_mp4toannexb','-muxdelay','0','-muxpreload','0','-f','mpegts',out],{signal});fuentes[i]=out;}
  }
  if(duraciones&&(duraciones.length!==fuentes.length||duraciones.some(d=>!Number.isFinite(d)||d<=0)))throw Error('Duraciones de montaje inválidas.');
  const esperado=duraciones?duraciones.reduce((s,n)=>s+n,0):datos.reduce((n,d)=>n+Number(d.format?.duration||0),0);
  fs.writeFileSync(lista,fuentes.map((f,i)=>escapar(f)+(duraciones?'\nduration '+duraciones[i]:'')).join('\n')+'\n');
  await correr(['-f','concat','-safe','0','-i',lista,'-map','0:v:0','-map','0:a?','-c','copy',...(duraciones?['-t',String(esperado)]:[]),...(ts?['-muxdelay','0','-muxpreload','0','-f','mpegts']:[...(hevc?['-tag:v','hev1']:[]),'-video_track_timescale',escala,...(faststart?['-movflags','+faststart']:[])]),tmp],{signal});
  const verificado=await sonda(tmp);if(!Number.isFinite(Number(verificado.format?.duration))||Number(verificado.format.duration)<=0)throw Error('El partido unido no tiene duración válida.');
  if(esperado&&Math.abs(Number(verificado.format.duration)-esperado)>Math.max(.5,entradas.length*.1))throw Error('La duración del partido unido no coincide con los tiempos.');
  fs.renameSync(tmp,salida);return {archivo:salida,metodo,duracion:Number(verificado.format.duration),duraciones:duraciones||datos.map(d=>Number(d.format?.duration||0)),calidad:{originales:datos.map(medirCalidad),exportado:medirCalidad(verificado)}};
 }finally{for(const f of [lista,tmp,...aux])fs.rmSync(f,{force:true});}
}
