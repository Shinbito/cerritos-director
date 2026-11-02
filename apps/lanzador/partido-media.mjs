// Un partido usa una cámara elegida; los segmentos se ordenan por tiempo y número.
import fs from 'node:fs';
import {execFile} from 'node:child_process';
import {resolve,dirname} from 'node:path';
import {FFMPEG} from './var.mjs';
import {ejecutar,codec} from './media.mjs';
export function sondearCompleto(archivo){const exe=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');return new Promise((ok,no)=>execFile(exe,['-v','error','-show_streams','-show_data','-show_format','-of','json',archivo],{windowsHide:true,timeout:15000},(e,s)=>{if(e)return no(e);try{ok(JSON.parse(s));}catch(e){no(e);}}));}
const firma=s=>JSON.stringify(s.streams.map(s=>[s.codec_type,s.codec_name,s.profile,s.level,s.width,s.height,s.pix_fmt,s.time_base,s.r_frame_rate,s.avg_frame_rate,s.sample_rate,s.sample_fmt,s.channels,s.channel_layout,s.extradata,s.color_space,s.color_transfer,s.color_primaries,s.tags?.rotate,s.side_data_list?.find(d=>d.rotation!=null)?.rotation]));
const escapar=s=>"file '"+s.replaceAll('\\','/').replaceAll("'","'\\''")+"'";
const compatible=d=>JSON.stringify(d.streams.filter(s=>['video','audio'].includes(s.codec_type)).map(s=>s.codec_type==='video'?[s.codec_type,s.codec_name,s.width,s.height,s.pix_fmt,s.r_frame_rate,s.time_base]:[s.codec_type,s.codec_name,s.sample_rate,s.channels]));
export async function unirPartido(entradas,salida,{correr=ejecutar,sonda=sondearCompleto,mac=process.platform==='darwin',signal,compatibles=false}={}){
 if(entradas.length<2)throw Error('Faltan 1T y 2T.');
 const datos=[];for(const ruta of entradas){signal?.throwIfAborted();const d=await sonda(ruta);if(!d.streams?.some(s=>s.codec_type==='video'))throw Error('El archivo no tiene video.');datos.push(d);}
 fs.mkdirSync(dirname(salida),{recursive:true});const lista=salida+'.concat.txt',tmp=salida+'.parcial.mp4',aux=[];let metodo='copia';
 try{
  const iguales=datos.every(d=>firma(d)===firma(datos[0]))||(compatibles&&datos.every(d=>d.streams.find(s=>s.codec_type==='video')?.codec_name==='h264'&&compatible(d)===compatible(datos[0])));let fuentes=entradas;
  if(!iguales){metodo=mac?'videotoolbox':'cpu';fuentes=[];const audio=datos.some(d=>d.streams.some(s=>s.codec_type==='audio'));
   for(let i=0;i<entradas.length;i++){const out=salida+`.normalizado-${i}.mp4`;aux.push(out);const tieneAudio=datos[i].streams.some(s=>s.codec_type==='audio'),duracion=Number(datos[i].streams.find(s=>s.codec_type==='video').duration||datos[i].format?.duration);if(!Number.isFinite(duracion)||duracion<=0)throw Error('No se pudo medir la duración del tiempo.');
    const args=['-i',entradas[i],...(audio&&!tieneAudio?['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']:[]),'-map','0:v:0',...(audio?['-map',tieneAudio?'0:a:0':'1:a:0','-af','asetpts=PTS-STARTPTS,apad','-c:a','aac','-ar','48000','-ac','2']:['-an']),'-vf','setpts=PTS-STARTPTS,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=60','-pix_fmt','yuv420p',...codec(mac),'-video_track_timescale','60000','-t',String(duracion),'-shortest',out];await correr(args,{signal});fuentes.push(out);
   }
  }
  fs.writeFileSync(lista,fuentes.map(escapar).join('\n')+'\n');
  await correr(['-f','concat','-safe','0','-i',lista,'-map','0:v:0','-map','0:a?','-c','copy','-movflags','+faststart',tmp],{signal});
  const verificado=await sonda(tmp);if(!Number.isFinite(Number(verificado.format?.duration))||Number(verificado.format.duration)<=0)throw Error('El partido unido no tiene duración válida.');
  const esperado=datos.reduce((n,d)=>n+Number(d.format?.duration||0),0);if(esperado&&Math.abs(Number(verificado.format.duration)-esperado)>Math.max(.5,entradas.length*.1))throw Error('La duración del partido unido no coincide con los tiempos.');
  fs.renameSync(tmp,salida);return {archivo:salida,metodo,duracion:Number(verificado.format.duration)};
 }finally{for(const f of [lista,tmp,...aux])fs.rmSync(f,{force:true});}
}
