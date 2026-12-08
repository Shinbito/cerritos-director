// Carpeta común de compilados (pedido del usuario, 23-11-2026): todo lo compilado de una fecha queda junto en
//   <raíz de partidos>/Edición 9/Fecha 6/
//     Liga Cerritos 9°edición ｜ Fecha 6° ｜ Tres Leches FC vs Paltas FC.mp4     (partido completo)
//     Highlight Tres Leches FC vs Paltas FC.mp4                                  (highlight; también «Highlight 1T …»)
// La edición y la fecha salen de la liga (partido.edicion = "9", partido.etapa = "Jornada 6"). Una etapa que no es una
// jornada (Semifinal, Final…) va tal cual: «Edición 9/Semifinal/Liga Cerritos 9°edición ｜ Semifinal ｜ A vs B.mp4».
// Sin edición o sin equipos (partido de prueba) no se exporta: el video queda solo en la carpeta del partido.
// "|" no se puede usar en un nombre de archivo de Windows: va «｜» (U+FF5C), que se ve igual.
//
// El video SIGUE en la carpeta del partido (de ahí lo usan YouTube, OBS y la vista previa): en la carpeta común queda como
// ENLACE DURO, el mismo archivo con dos nombres, sin ocupar espacio extra. Si no se puede (otro disco, un sistema de
// archivos sin enlaces), se copia.
// Lo que exporta el Director queda anotado en <raíz>/.cerritos/compilados.json: al compilar de nuevo se reemplaza su
// versión anterior, y un archivo que el Director no puso (copiado a mano con el mismo nombre) no se toca nunca.
import fs from 'node:fs';import {resolve,sep,relative} from 'node:path';
import {limpiarNombre,nombreLibre} from './partes-modelo.mjs';
import {guardarJSON} from './transferencias.mjs';
export const BARRA='｜';
const NUMERO_FECHA=/^\s*(?:jornada|fecha)\s*n?°?\s*(\d+)\s*°?\s*$/i;
// Partes del nombre a partir del partido de la liga; null si falta la edición o un equipo.
export function datosCompilado(p){
 const ed=String(p?.edicion??'').trim(),local=limpiarNombre(p?.equipo_local),visita=limpiarNombre(p?.equipo_visitante);
 if(!ed||!local||!visita)return null;
 const numEd=/^\d+$/.test(ed)?Number(ed):null,edTexto=numEd!=null?String(numEd):limpiarNombre(ed,30);if(!edTexto)return null;
 const etapa=String(p?.etapa??'').trim(),m=NUMERO_FECHA.exec(etapa),fecha=m?Number(m[1]):null,etapaTexto=limpiarNombre(etapa,40);
 return {
  carpetas:[`Edición ${edTexto}`,fecha!=null?`Fecha ${fecha}`:etapaTexto||'Sin fecha'],
  titulo:`Liga Cerritos ${numEd!=null?numEd+'°edición':'edición '+edTexto} ${BARRA} ${fecha!=null?`Fecha ${fecha}° ${BARRA} `:etapaTexto?`${etapaTexto} ${BARRA} `:''}${local} vs ${visita}`,
  equipos:`${local} vs ${visita}`};
}
// tipo: 'partido' | 'highlight' | 'highlight1T'; vertical: la versión 9:16 del highlight.
export function nombreCompilado(p,{tipo='partido',vertical=false,equipo=null}={}){
 const d=datosCompilado(p);if(!d)return null;const v=vertical?' vertical 9x16':'';
 if(tipo==='partido')return d.titulo+v+'.mp4';
 if(equipo)return `Highlight ${limpiarNombre(equipo)} (${d.equipos})${v}.mp4`;
 return `Highlight${tipo==='highlight1T'?' 1T':''} ${d.equipos}${v}.mp4`;
}
export function carpetaCompilados(raiz,p){const d=datosCompilado(p);return raiz&&d?resolve(raiz,...d.carpetas):null;}
const registroDe=raiz=>resolve(raiz,'.cerritos','compilados.json');
function leerRegistro(raiz){try{const r=JSON.parse(fs.readFileSync(registroDe(raiz),'utf8'));return r&&typeof r==='object'&&r.exportados?r:{version:1,exportados:{}};}catch{return {version:1,exportados:{}};}}
const claveDe=(p,tipo,vertical)=>`${p?.fixture_id??'sin-fixture'}|${tipo}${vertical?'|vertical':''}`;
const adentro=(f,raiz)=>{const r=relative(resolve(raiz),resolve(f));return !!r&&!r.startsWith('..')&&!r.includes(':');};
export function mismoArchivo(a,b){try{const x=fs.statSync(a,{bigint:true}),y=fs.statSync(b,{bigint:true});return x.ino!==0n&&x.ino===y.ino&&x.dev===y.dev;}catch{return false;}}
const ENLACE_NO=new Set(['EXDEV','EPERM','ENOTSUP','EOPNOTSUPP','EMLINK','EACCES','EINVAL','ENOSYS']);
// Deja `origen` en la carpeta común. Devuelve {ruta, metodo:'enlace'|'copia'|'ya estaba', relativa} o null si el partido
// no tiene edición/equipos (o no hay raíz: partidos de prueba). Lanza si no se pudo (el que llama decide si avisa).
export async function exportarCompilado(origen,p,{raiz,tipo='partido',vertical=false,equipo=null,ahora=()=>new Date().toISOString()}={}){
 if(!raiz||!origen)return null;const dir=carpetaCompilados(raiz,p);if(!dir)return null;
 if(!fs.existsSync(origen))throw Error('No existe el video para la carpeta de la fecha: '+origen);
 const registro=leerRegistro(raiz),clave=claveDe(p,tipo,vertical),anterior=registro.exportados[clave]?.ruta||null,nombre=nombreCompilado(p,{tipo,vertical,equipo});
 fs.mkdirSync(dir,{recursive:true});let destino=resolve(dir,nombre),metodo='enlace';
 const relativa=()=>relative(resolve(raiz),destino).split(sep).join(' / ');
 // Lo que el Director exportó antes para este mismo video (según el registro); nunca fuera de la raíz.
 const nuestro=anterior&&adentro(anterior,raiz)?resolve(anterior):null;
 if(mismoArchivo(origen,destino))metodo='ya estaba';
 else{
  // Nombre ocupado: si es la versión anterior de este video se reemplaza; si no la puso el Director, no se pisa («(2)»).
  if(fs.existsSync(destino)){if(nuestro===destino)fs.rmSync(destino,{force:true});else destino=resolve(dir,nombreLibre(nombre,f=>fs.existsSync(resolve(dir,f))));}
  try{fs.linkSync(origen,destino);}
  catch(e){if(!ENLACE_NO.has(e.code))throw e;metodo='copia';const tmp=destino+'.parcial';
   try{await fs.promises.copyFile(origen,tmp);fs.renameSync(tmp,destino);}finally{fs.rmSync(tmp,{force:true});}}
 }
 // La versión anterior con otro nombre (cambió la fecha o un equipo) ya no hace falta: el video nuevo ya está en su lugar.
 if(nuestro&&nuestro!==destino&&fs.existsSync(nuestro))fs.rmSync(nuestro,{force:true});
 registro.exportados[clave]={ruta:destino,metodo:metodo==='ya estaba'?(registro.exportados[clave]?.metodo||'enlace'):metodo,origen:resolve(origen),fecha:ahora()};
 guardarJSON(registroDe(raiz),registro);
 return {ruta:destino,metodo,relativa:relativa()};
}
// Partido de un trabajo (PartidosCompletos): lo guardado en completo.json, completando la edición y la etapa con lo que
// trae el índice de la biblioteca (el cronómetro de la liga no las trae).
export function partidoDe(j){
 const base=(()=>{try{return j?.b?.lista?.()?.partido||{};}catch{return {};}})(),p={...base,...(j?.d?.partido||{})};
 for(const k of ['edicion','etapa','fase'])if((p[k]==null||p[k]==='')&&base[k])p[k]=base[k];return p;
}
// Para los que compilan (línea de tiempo, Unir partido, highlight de clips): nunca lanza. Devuelve {exportado, aviso}.
export async function exportarTrabajo({raiz,partido,archivo,tipo='partido',vertical=false,equipo=null,log=()=>{}}){
 if(!raiz)return {exportado:null,aviso:null};
 try{const x=await exportarCompilado(archivo,partido,{raiz,tipo,vertical,equipo});
  if(!x)return {exportado:null,aviso:'Sin edición o sin fecha de la liga: el video quedó solo en la carpeta del partido (carga el partido desde el fixture).'};
  if(x.metodo!=='ya estaba')log('Carpeta de la fecha: '+x.relativa+(x.metodo==='copia'?' (copia)':''));
  return {exportado:x,aviso:null};}
 catch(e){log('Carpeta de la fecha: '+e.message);return {exportado:null,aviso:'No se pudo dejar el video en la carpeta de la fecha: '+e.message};}
}
