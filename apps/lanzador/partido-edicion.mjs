import fs from 'node:fs';import {resolve,dirname,basename} from 'node:path';import {fileURLToPath} from 'node:url';
import {sondearCompleto,unirPartido} from './partido-media.mjs';import {ejecutar} from './media.mjs';import {renderOficial} from './diseno.mjs';
import {codecMaximo,colorOriginal} from './calidad.mjs';import {argsCodec} from './marcador-nativo.mjs';
export const carpetaAnimaciones=()=>resolve(process.env.CERRITOS_ANIMACIONES||fileURLToPath(new URL('./animaciones/',import.meta.url)));
export function buscarAnimacion(dir,nombre){if(!fs.existsSync(dir))return null;const lista=fs.readdirSync(dir).filter(n=>n.toLowerCase().startsWith(nombre+'.')&&!n.endsWith('.md')).sort();return lista.length?resolve(dir,lista[0]):null;}
// codificador: el de la tarjeta con que se hizo el video del partido (p. ej. hevc_amf del marcador quemado): mismos
// argumentos que el quemado (argsCodec), sin perfil/nivel forzados, para que la cabecera del video salga idéntica.
export function argsSalida(v,a,{codificador=null}={}){const fps=v.r_frame_rate||v.avg_frame_rate||'60',audio=!!a;return ['-r',fps,'-pix_fmt',v.pix_fmt||'yuv420p',...(codificador?[...argsCodec(codificador,{bitrate:Number(v.bit_rate)||0}),...colorOriginal(v)]:[...codecMaximo(v),...colorOriginal(v),...(v.codec_name==='h264'&&v.profile?['-profile:v',v.profile.toLowerCase().replace('constrained ','')]:[]),...(v.level?['-level:v',v.codec_name==='hevc'?String(v.level/30):String(v.level/10)]:[])]),'-video_track_timescale',String(Number(v.time_base?.split('/')[1])||60000),...(audio?['-c:a',a.codec_name||'aac','-b:a',String(a.bit_rate||192000),'-ar',String(a.sample_rate||48000),'-ac',String(a.channels||2)]:['-an'])];}
// Color de salida = el del partido. Los que el partido NO trae van en «unknown»: si no, la pieza heredaba los de la
// animación (bt709/bt709/bt709) y no se podía unir con un video que sólo marca la matriz (bt709/–/–).
export const paramsColor=v=>'setparams='+[['colorspace',v.color_space],['color_primaries',v.color_primaries],['color_trc',v.color_transfer]].map(([k,x])=>k+'='+(x&&x!=='reserved'?x:'unknown')).join(':');
// Animación o placa al formato exacto del partido (para unir por copia).
// 16-11: si el video del partido salió de un codificador de tarjeta (lo dice su etiqueta «encoder», p. ej. hevc_amf del
// marcador quemado), la pieza se codifica con ESE codificador: la cabecera del video (VPS/SPS/PPS) queda idéntica y la
// unión va por copia directa. Con libx265 la cabecera era otra y, por dos animaciones de 3 s, la unión convertía TODO el
// partido a .ts y lo reescribía (3 pasadas de 7 GB en el disco duro: 20 min). Si la tarjeta falla o la cabecera no
// coincide, se hace como siempre (y la unión usa su camino por .ts).
export const codificadorDe=v=>v?.extradata?(/(?:hevc|h264)_(?:amf|nvenc|qsv|videotoolbox)/.exec(String(v.tags?.encoder||''))?.[0]||null):null;
export async function normalizarPieza(ruta,out,{v,a,correr=ejecutar,sonda=sondearCompleto,signal}={}){const W=v.width,H=v.height,audio=!!a;const datos=await sonda(ruta),dur=Number(datos.format?.duration);if(!Number.isFinite(dur)||dur<=0)throw Error('Animación sin duración válida: '+ruta);const tieneAudio=datos.streams.some(s=>s.codec_type==='audio');
 const hacer=salidaArgs=>correr(['-i',ruta,...(audio&&!tieneAudio?['-f','lavfi','-i',`anullsrc=r=${a.sample_rate||48000}:cl=${a.channels===1?'mono':'stereo'}`]:[]),'-map','0:v:0',...(audio?['-map',tieneAudio?'0:a:0':'1:a:0','-af','asetpts=PTS-STARTPTS,apad']:[]),'-vf',`setpts=PTS-STARTPTS,scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,${paramsColor(v)}`,...salidaArgs,'-t',String(dur),out],{signal});
 const codificador=codificadorDe(v);
 if(codificador){try{await hacer(argsSalida(v,a,{codificador}));const hecho=(await sonda(out)).streams?.find(s=>s.codec_type==='video');if(hecho?.extradata&&hecho.extradata===v.extradata)return out;}catch(e){if(signal?.aborted)throw e;}fs.rmSync(out,{force:true});}
 await hacer(argsSalida(v,a));return out;}
export async function editarPartido(tiempos,salida,{biblioteca,periodos=[1,2],animaciones=carpetaAnimaciones(),resumenSegundos=5,signal,correr=ejecutar,sonda=sondearCompleto,renderizar=renderOficial,unir=unirPartido}={}){
 if(!Number.isFinite(+resumenSegundos)||resumenSegundos<0||resumenSegundos>30)throw Error('Duración de resumen inválida.');
 fs.mkdirSync(dirname(salida),{recursive:true});const dir=resolve(dirname(salida),'.cerritos/edicion');fs.mkdirSync(dir,{recursive:true});const aux=[],orden=[],avisos=[];
 const d=await sonda(tiempos[0]),v=d.streams.find(s=>s.codec_type==='video'),a=d.streams.find(s=>s.codec_type==='audio');if(!v)throw Error('El primer tiempo no tiene video.');
 // Las placas son siempre 1920x1080; se adaptan al formato del partido al concatenar.
 const fps=v.r_frame_rate||v.avg_frame_rate||'60',W=v.width,H=v.height,audio=!!a;
 const salidaArgs=argsSalida(v,a);
 async function normalizar(ruta,nombre){const out=resolve(dir,nombre+'.mp4');aux.push(out);await normalizarPieza(ruta,out,{v,a,correr,sonda,signal});return out;}
 let grafica={ok:false};if(biblioteca&&resumenSegundos>0){grafica=await renderizar(biblioteca,[],{resumenes:true,signal});if(!grafica.ok)throw Error(grafica.mensaje||'No se pudieron renderizar los resúmenes oficiales. Revisa Chrome y la conexión.');}
 async function placa(ultimo,tipo){const png=grafica[tipo];if(!png||resumenSegundos===0)return null;const fondo=resolve(dir,tipo+'-fondo.png'),out=resolve(dir,tipo+'.mp4');aux.push(fondo,out);
  // -sseof -0.1 no entrega cuadro en un .ts (corte exacto): se decodifican los últimos 2 s y queda el último cuadro.
  await correr(['-sseof','-2','-i',ultimo,'-an','-vf','scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,boxblur=12:2,eq=brightness=-0.25','-update','1',fondo],{signal});
  await correr(['-loop','1','-framerate',fps,'-i',fondo,'-loop','1','-framerate',fps,'-i',png,...(audio?['-f','lavfi','-i',`anullsrc=r=${a.sample_rate||48000}:cl=${a.channels===1?'mono':'stereo'}`]:[]),'-filter_complex',`[0:v][1:v]overlay=0:0,scale=${W}:${H},setsar=1[out]`,'-map','[out]',...(audio?['-map','2:a:0']:[]),...salidaArgs,'-t',String(resumenSegundos),out],{signal});return out;}
 try{const inicio=buscarAnimacion(animaciones,'inicio'),final=buscarAnimacion(animaciones,'final');if(inicio)orden.push(await normalizar(inicio,'inicio'));else avisos.push('Sin animación de inicio');
  for(const [i,f] of tiempos.entries()){orden.push(f);if(periodos[i]!==periodos[i+1]){const placaRuta=await placa(f,periodos[i]===1?'entretiempo':'final');if(placaRuta)orden.push(placaRuta);}}
  if(final)orden.push(await normalizar(final,'animacion-final'));else avisos.push('Sin animación final');
  const resultado=await unir(orden,salida,{signal,correr,sonda,compatibles:true});const nombres=orden.map(f=>tiempos.includes(f)?'tiempo '+periodos[tiempos.indexOf(f)]:basename(f)==='entretiempo.mp4'?'resumen 1T':basename(f)==='final.mp4'?'resumen final':basename(f)==='inicio.mp4'?'animación inicio':'animación final');
  // Marcas para saltar en la vista previa: dónde empieza cada pieza dentro del partido unido.
  let t=0;const marcas=Array.isArray(resultado.duraciones)&&resultado.duraciones.length===orden.length?nombres.map((nombre,i)=>{const m={nombre,inicio:t,duracion:resultado.duraciones[i]};t+=resultado.duraciones[i];return m;}):[];
  return {...resultado,avisos,orden:nombres,marcas};
 }finally{for(const f of aux)fs.rmSync(f,{force:true});}
}
