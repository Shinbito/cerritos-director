import fs from 'node:fs';import {resolve} from 'node:path';import {argsPreparar,ejecutar,sondear} from './media.mjs';import {fuentesClip} from './angulos.mjs';
import {velocidadDe} from './linea-modelo.mjs';
import {fuentesExportacion,avisoRespaldo} from './originales-clips.mjs';
import {sondearCompleto} from './partido-media.mjs';
import {tasa,medirCalidad} from './calidad.mjs';
export function encuadreInstagram(formato='vertical',pelota=[]){
 if(!['vertical','cuadrado'].includes(formato))throw Error('Formato de Instagram inválido.');const H=formato==='vertical'?1920:1080;
 const puntos=pelota.filter(p=>Number.isFinite(p.seg)&&Number.isFinite(p.x)&&p.x>=0&&p.x<=1).sort((a,b)=>a.seg-b.seg).filter((p,i,a)=>i===0||p.seg-a[i-1].seg>=.2).slice(0,400);
 let centro='0.5';if(puntos.length){centro=String(puntos.at(-1).x);for(let i=puntos.length-2;i>=0;i--){const p=puntos[i],q=puntos[i+1],x=`${p.x}+(${q.x-p.x})*(t-${p.seg})/${q.seg-p.seg}`;centro=`if(lt(t,${q.seg}),${x},${centro})`;}centro=`if(lt(t,${puntos[0].seg}),${puntos[0].x},${centro})`;}
 return `scale=1080:${H}:force_original_aspect_ratio=increase,crop=1080:${H}:x='max(0,min(iw-ow,iw*(${centro})-ow/2))':y='(ih-oh)/2'`;
}
export async function exportarInstagram(b,{formato='vertical',correr=ejecutar,sonda=sondearCompleto,signal,resolverFuentes=fuentesExportacion}={}){
 const plan=b.lista().clips.filter(c=>c.incluir).sort((a,b)=>a.orden-b.orden);if(!plan.length)throw Error('Incluye al menos un gol o una jugada.');
 const dir=resolve(b.dir,'.cerritos/instagram-'+formato);fs.mkdirSync(dir,{recursive:true});let restante=90;const archivos=[];const revis=b.lista().revision;
 const fuentes=new Map(plan.map(c=>[c.id,resolverFuentes(b,c)])),origenes=[...fuentes.values()].flat();for(const f of origenes)f.info||=await sonda(f.ruta||b.archivo(f.archivo));const videos=origenes.map(f=>f.info.streams.find(s=>s.codec_type==='video'));const calidad=videos.find(v=>v.codec_name==='hevc')||videos[0],fps=Math.max(60,...videos.map(v=>tasa(v.r_frame_rate)||60));
 let datos={};const detecciones=resolve(b.dir,'.cerritos/pelota.json');if(fs.existsSync(detecciones))datos=JSON.parse(fs.readFileSync(detecciones,'utf8'));
 try{for(const c of plan){for(const f of fuentes.get(c.id)){if(restante<.1)break;signal?.throwIfAborted();const vel=velocidadDe(c.velocidad),duracion=Math.min(f.duracion,restante*vel/(c.lenta?2:1)),largo=(duracion+(c.lenta?Math.min(5,duracion):0))/vel,n=archivos.length,rotulo=`rotulo-${n}.txt`,out=resolve(dir,`clip-${n}.mp4`);
   // Datos normalizados por clip/cámara; seg se mide desde el inicio del archivo original.
   const posiciones=f.pelota||c.pelota||datos[c.id]?.[f.camara]||datos[c.id]||[];
   const normal=Math.max(0,duracion-Math.min(5,duracion));
   const puntos=(Array.isArray(posiciones)?posiciones:[]).map(p=>{const seg=p.seg-(c.recorte?.inicio||0);return {...p,seg:c.lenta&&seg>normal?normal+2*(seg-normal):seg};});
   const palabras=String(c.rotulo||'Jugada').split(/\s+/),lineas=[];let linea='';for(const p of palabras){if((linea+' '+p).trim().length>35&&linea){lineas.push(linea);linea=p;}else linea=(linea+' '+p).trim();}if(linea)lineas.push(linea);fs.writeFileSync(resolve(dir,rotulo),lineas.slice(0,3).join('\n'));
   archivos.push(out);await correr(argsPreparar(f.ruta||b.archivo(f.archivo),out,{inicio:f.inicio,duracion,lenta:c.lenta,fps,calidad,audio:f.info.streams.some(s=>s.codec_type==='audio')?'original':'silencio',rotulo,encuadre:encuadreInstagram(formato,puntos),velocidad:c.velocidad,volumen_db:c.volumen_db}),{cwd:dir,signal});restante-=largo;
  }if(restante<.1)break;}
  const lista=resolve(dir,'concat.txt'),nombre=formato==='vertical'?'Instagram Reel.mp4':'Instagram Cuadrado.mp4',salida=resolve(b.dir,nombre),tmp=resolve(dir,'exportando.mp4');
  fs.writeFileSync(lista,archivos.map(f=>`file '${f.replaceAll('\\','/').replaceAll("'","'\\''")}'`).join('\n'));
  await correr(['-f','concat','-safe','0','-i',lista,'-t','90','-c','copy','-movflags','+faststart',tmp],{signal});const info=await sonda(tmp),duracion=Number(info.format?.duration||info.duracion);if(!Number.isFinite(duracion)||duracion<=0||duracion>90.001)throw Error('El Reel no tiene una duración válida de hasta 90 segundos.');fs.renameSync(tmp,salida);
  return {archivo:nombre,ruta:salida,formato,revision:revis,duracion,fps,calidad:{originales:origenes.map(f=>medirCalidad(f.info)),exportado:medirCalidad(info)},aviso:avisoRespaldo(origenes),fuentes:origenes.map(f=>f.origen||'original'),obsoleto:b.lista().revision!==revis,creado:new Date().toISOString()};
 }finally{for(const f of archivos)fs.rmSync(f,{force:true});}
}
