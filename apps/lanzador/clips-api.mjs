import fs from 'node:fs';import {randomUUID} from 'node:crypto';import {argsRecorte,ejecutar} from './media.mjs';
import {fuentesClip} from './angulos.mjs';
import {abrirCarpeta} from './var.mjs';
import {grabacionesOriginales} from './originales-clips.mjs';
import {Transferencias} from './transferencias.mjs';
import {velocidadDe,volumenDbDe} from './linea-modelo.mjs';
// Range tambien acepta sufijos, para controles nativos y saltos en el video.
export function servirVideo(q,r,p){
 let size;try{size=fs.statSync(p).size;}catch{r.writeHead(404);r.end();return;}
 let a=0,b=size-1;const range=q.headers.range;
 if(range){const m=/^bytes=(\d*)-(\d*)$/.exec(range);if(!m||(!m[1]&&!m[2])){r.writeHead(416,{'Content-Range':`bytes */${size}`});r.end();return;}
  if(!m[1])a=Math.max(0,size-Number(m[2]));else{a=Number(m[1]);if(m[2])b=Math.min(b,Number(m[2]));}
  if(a>b||a>=size){r.writeHead(416,{'Content-Range':`bytes */${size}`});r.end();return;}
 }
 r.writeHead(range?206:200,{'Content-Type':p.endsWith('.jpg')?'image/jpeg':'video/mp4','Content-Length':b-a+1,'Cache-Control':'no-store','Accept-Ranges':'bytes',...(range?{'Content-Range':`bytes ${a}-${b}/${size}`}:{})});
 const stream=fs.createReadStream(p,{start:a,end:b});stream.on('error',()=>r.destroy());r.on('close',()=>stream.destroy());stream.pipe(r);
}
const ocupados=new WeakMap();
// Borrar con reintentos: en Windows un video recién abierto (vista previa, miniatura) queda tomado un momento. Antes, OBS suelta
// el video de la repetición si es de este clip (lo deja abierto al terminar y así no se podía borrar nunca).
async function borrarClip(b,id,soltar){await soltar?.(b.rutasClip(id));for(let i=0;;i++){try{return b.borrar(id);}catch(e){if(i>=15||!/otro programa/.test(e.message))throw e;await new Promise(r=>setTimeout(r,200));}}}
export async function atenderClips(q,r,a){const u=new URL(q.url,'http://127.0.0.1');if(!u.pathname.startsWith('/clips/'))return false;const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{const fixture=u.searchParams.get('fixture');const b=fixture?a.bibliotecaFixture?.(fixture):a.biblioteca();if(!b)throw Error('Partido de Highlight desconocido. Cárgalo en YouTube.');if(q.method==='GET'){
  if(u.pathname==='/clips/lista')json({...b.lista(),originales:grabacionesOriginales(b).map(({id,nombre,camara,periodo,duracion,calidad})=>({id,nombre,camara,periodo,duracion,calidad})),repeticion:a.repeticion.resumen(),config:a.config,carpeta:b.dir});
  else if(u.pathname.startsWith('/clips/archivo/')){const nombre=decodeURIComponent(u.pathname.slice('/clips/archivo/'.length));if(!/\.(mp4|jpg)$/i.test(nombre))throw Error('Archivo no permitido.');servirVideo(q,r,b.archivo(nombre));}else json({error:'Ruta desconocida.'},404);return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1'){json({error:'Orden no autorizada.'},403);return true;}
  let raw='';for await(const x of q){raw+=x;if(raw.length>12000)throw Error('Solicitud grande.');}const d=raw?JSON.parse(raw):{},ruta=u.pathname.slice(7);let resultado;
  const afecta=['desde-original','editar','confirmar','borrar','borrarGol','actualizar','cancelar'].includes(ruta);if(afecta&&(ocupados.has(b)||(b.lista().highlight?.estado==='armando'||b.lista().highlight?.instagram?.estado==='armando')))throw Error('Espera a que termine el recorte o el highlight.');
  if(afecta&&a.repeticion.actual?.id===d.id)throw Error('Espera a que termine la emisión del clip.');
  if(ruta==='desde-original'){
   if(ocupados.has(b))throw Error('Espera al recorte actual.');const original=grabacionesOriginales(b).find(a=>a.id===d.id),inicio=Number(d.inicio),fin=Number(d.fin);if(!original||!Number.isFinite(inicio)||!Number.isFinite(fin)||inicio<0||fin<=inicio||fin>original.duracion||fin-inicio>120)throw Error('Elige hasta 120 segundos dentro del original.');
   const t=new Transferencias(b.dir,b.lista().partido.fixture_id),temporal=b.archivo(b.auxiliar('recortes/importado-'+randomUUID()+'.mp4'));ocupados.set(b,true);
   try{await (a.correr||ejecutar)(argsRecorte(t.ruta(original),temporal,inicio,fin));const c=b.guardar([{ruta:temporal,camara:original.camara,duracion:fin-inicio,fps:original.calidad?.fps||60}],{tipo:'jugada',periodo:original.periodo,seg:inicio,duracion:fin-inicio,duracionOriginal:fin-inicio,fps:original.calidad?.fps||60,rotulo:String(d.rotulo||'Jugada del original').slice(0,160)});resultado=b.actualizar(c.id,{origen:{id:original.id,camara:original.camara,inicio}});}finally{ocupados.delete(b);fs.rmSync(temporal,{force:true});}
  }
  else if(ruta==='guardar')resultado=await a.guardar('jugada');
  else if(ruta==='aire'){const clip=b.clip(d.id);if(!['A','B'].includes(d.diseno||a.config.diseno))throw Error('Diseño inválido.');if(d.velocidad!==undefined&&![0.5,1].includes(d.velocidad))throw Error('Velocidad inválida.');fuentesClip(clip,d.angulo||clip.angulo);resultado=a.repeticion.pedir({...structuredClone(clip),angulo:d.angulo||clip.angulo,biblioteca:b,diseno:d.diseno||a.config.diseno,velocidad:d.velocidad??1});}
  else if(ruta==='editar'){const c=b.clip(d.id),inicio=Number(d.inicio),fin=Number(d.fin);if(fin>c.duracion||inicio<0)throw Error('Recorte fuera del clip.');const velocidad=velocidadDe(d.velocidad),volumen_db=volumenDbDe(d.volumen_db);const archivo=b.auxiliar('recortes/'+randomUUID()+'.mp4');ocupados.set(b,true);
   // El recorte es SIMPLE (sin hornear): velocidad/volumen_db viajan como atributos y se aplican al compilar.
   try{await (a.correr||ejecutar)(argsRecorte(b.archivo(c.archivo),b.archivo(archivo),inicio,fin));resultado=b.proponer(d.id,{archivo,inicio,fin,velocidad,volumen_db});}catch(e){fs.rmSync(b.archivo(archivo),{force:true});throw e;}finally{ocupados.delete(b);}}
  else if(ruta==='cancelar')resultado=b.cancelar(d.id);
  else if(ruta==='confirmar')resultado=b.confirmar(d.id);
  else if(ruta==='borrarGol'){if(d.confirmado!==true)throw Error('Confirma el borrado del clip del gol.');const afectados=b.lista().clips.filter(c=>String(c.gol_id)===String(d.gol_id));if(afectados.some(c=>a.repeticion.actual?.id===c.id))throw Error('Espera a que termine la emisión del gol.');a.anularGol(d.gol_id);for(const c of b.lista().clips.filter(c=>String(c.gol_id)===String(d.gol_id)))await borrarClip(b,c.id,a.soltarArchivos);resultado={ok:true};}
  else if(ruta==='actualizar')resultado=b.actualizar(d.id,d);
  else if(ruta==='borrar'){if(d.confirmado!==true)throw Error('Confirma que quieres borrar el clip.');if(a.repeticion.actual?.id===d.id||(b.lista().highlight?.estado==='armando'||b.lista().highlight?.instagram?.estado==='armando'))throw Error('Espera a que termine la emisión o el highlight.');resultado=await borrarClip(b,d.id,a.soltarArchivos);}
  else if(ruta==='highlight'){if(!b.lista().clips.some(c=>c.incluir))throw Error('Incluye al menos un gol o una jugada.');resultado=a.highlight(b);}
  else if(ruta==='instagram'){if(!['vertical','cuadrado'].includes(d.formato))throw Error('Formato inválido.');resultado=a.instagram(b,d.formato);}
  else if(ruta==='carpeta'){abrirCarpeta(b.dir);resultado={ok:true};}
  else if(ruta==='config'){for(const k of ['demora','segundos'])if(k in d){const n=Number(d[k]);if(!Number.isFinite(n)||n<0||n>120)throw Error('Configuración inválida.');a.config[k]=k==='segundos'?Math.max(3,n):n;}if('autoGoles'in d)a.config.autoGoles=!!d.autoGoles;if(['A','B'].includes(d.diseno))a.config.diseno=d.diseno;resultado=a.config;}
  else throw Error('Acción desconocida.');json(resultado||{ok:true});return true;
 }catch(e){json({error:e.message},400);return true;}
}
