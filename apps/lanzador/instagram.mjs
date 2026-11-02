import fs from 'node:fs';import {resolve} from 'node:path';import {argsPreparar,ejecutar,sondear} from './media.mjs';import {fuentesClip} from './angulos.mjs';
export function encuadreInstagram(formato='vertical',pelota=[]){
 if(!['vertical','cuadrado'].includes(formato))throw Error('Formato de Instagram inválido.');const H=formato==='vertical'?1920:1080;
 const puntos=pelota.filter(p=>Number.isFinite(p.seg)&&Number.isFinite(p.x)&&p.x>=0&&p.x<=1).sort((a,b)=>a.seg-b.seg).filter((p,i,a)=>i===0||p.seg-a[i-1].seg>=.2).slice(0,400);
 let centro='0.5';if(puntos.length){centro=String(puntos.at(-1).x);for(let i=puntos.length-2;i>=0;i--){const p=puntos[i],q=puntos[i+1],x=`${p.x}+(${q.x-p.x})*(t-${p.seg})/${q.seg-p.seg}`;centro=`if(lt(t,${q.seg}),${x},${centro})`;}centro=`if(lt(t,${puntos[0].seg}),${puntos[0].x},${centro})`;}
 return `scale=1080:${H}:force_original_aspect_ratio=increase,crop=1080:${H}:x='max(0,min(iw-ow,iw*(${centro})-ow/2))':y='(ih-oh)/2'`;
}
export async function exportarInstagram(b,{formato='vertical',correr=ejecutar,sonda=sondear,signal}={}){
 const plan=b.lista().clips.filter(c=>c.incluir).sort((a,b)=>a.orden-b.orden);if(!plan.length)throw Error('Incluye al menos un gol o una jugada.');
 const dir=resolve(b.dir,'.cerritos/instagram-'+formato);fs.mkdirSync(dir,{recursive:true});let restante=90;const archivos=[];const revis=b.lista().revision;
 let datos={};const detecciones=resolve(b.dir,'.cerritos/pelota.json');if(fs.existsSync(detecciones))datos=JSON.parse(fs.readFileSync(detecciones,'utf8'));
 try{for(const c of plan){for(const f of fuentesClip(c)){if(restante<.1)break;signal?.throwIfAborted();const duracion=Math.min(f.duracion,restante/(c.lenta?2:1)),largo=duracion+(c.lenta?Math.min(5,duracion):0),n=archivos.length,rotulo=`rotulo-${n}.txt`,out=resolve(dir,`clip-${n}.mp4`);
   // Datos normalizados por clip/cámara; seg se mide desde el inicio del archivo original.
   const posiciones=f.pelota||c.pelota||datos[c.id]?.[f.camara]||datos[c.id]||[];
   const normal=Math.max(0,duracion-Math.min(5,duracion));
   const puntos=(Array.isArray(posiciones)?posiciones:[]).map(p=>{const seg=p.seg-(f.archivo===c.archivo?(c.recorte?.inicio||0):f.inicio);return {...p,seg:c.lenta&&seg>normal?normal+2*(seg-normal):seg};});
   const palabras=String(c.rotulo||'Jugada').split(/\s+/),lineas=[];let linea='';for(const p of palabras){if((linea+' '+p).trim().length>35&&linea){lineas.push(linea);linea=p;}else linea=(linea+' '+p).trim();}if(linea)lineas.push(linea);fs.writeFileSync(resolve(dir,rotulo),lineas.slice(0,3).join('\n'));
   await correr(argsPreparar(b.archivo(f.archivo),out,{inicio:f.inicio,duracion,lenta:c.lenta,fps:30,rotulo,encuadre:encuadreInstagram(formato,puntos)}),{cwd:dir,signal});archivos.push(out);restante-=largo;
  }if(restante<.1)break;}
  const lista=resolve(dir,'concat.txt'),nombre=formato==='vertical'?'Instagram Reel.mp4':'Instagram Cuadrado.mp4',salida=resolve(b.dir,nombre),tmp=resolve(dir,'exportando.mp4');
  fs.writeFileSync(lista,archivos.map(f=>`file '${f.replaceAll('\\','/').replaceAll("'","'\\''")}'`).join('\n'));
  await correr(['-f','concat','-safe','0','-i',lista,'-t','90','-c','copy','-movflags','+faststart',tmp],{signal});const info=await sonda(tmp);if(!Number.isFinite(info.duracion)||info.duracion<=0||info.duracion>90.001)throw Error('El Reel no tiene una duración válida de hasta 90 segundos.');fs.renameSync(tmp,salida);
  return {archivo:nombre,ruta:salida,formato,revision:revis,duracion:info.duracion,obsoleto:b.lista().revision!==revis,creado:new Date().toISOString()};
 }finally{for(const f of archivos)fs.rmSync(f,{force:true});}
}
