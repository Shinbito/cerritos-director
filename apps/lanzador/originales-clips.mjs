import fs from 'node:fs';
import {resolve} from 'node:path';
import {Transferencias} from './transferencias.mjs';
import {fuentesClip} from './angulos.mjs';
export function grabacionesOriginales(b){
 const p=b.lista().partido;if(!fs.existsSync(resolve(b.dir,'.cerritos/transferencias.json')))return [];
 return new Transferencias(b.dir,p.fixture_id).lista().filter(a=>a.completo&&a.duracion>0);
}
export function fuentesOriginales(b,c){
 const archivos=grabacionesOriginales(b),t=new Transferencias(b.dir,b.lista().partido.fixture_id);
 return fuentesClip(c).map(f=>{
  // "Al aire" es el clip del Replay Buffer de OBS (ya con marcador y gráficas): no tiene original del iPhone.
  if(f.camara==='Al aire')return {...f,origen:'aire'};
  let a,inicio;const manual=c.origenes?.[f.camara],principal=f.camara===(c.archivos?.[0]?.camara||c.camara),desplazamiento=principal?(c.recorte?.inicio||0):(f.inicio||0);
  if(manual){a=archivos.find(a=>a.id===manual.id);inicio=manual.inicio+desplazamiento;}
  else if(Number.isFinite(c.capturaHasta)){
   const duracionOriginal=c.archivos?.find(a=>a.camara===f.camara)?.duracion||c.duracionOriginal||c.recorte?.fin||c.duracion;
   const comienzo=c.capturaHasta-duracionOriginal*1000+desplazamiento*1000;
   const candidatos=archivos.filter(a=>a.camara===f.camara&&a.periodo===c.periodo&&Number.isFinite(a.inicio_unix_ms)&&comienzo>=a.inicio_unix_ms-5&&comienzo+f.duracion*1000<=a.inicio_unix_ms+a.duracion*1000+5);
   if(candidatos.length===1){a=candidatos[0];inicio=(comienzo-a.inicio_unix_ms)/1000;}
  }
  if(!a||!Number.isFinite(inicio)||inicio<0||inicio+f.duracion>a.duracion+.02)throw Error(`Falta vincular el original de «${c.rotulo||c.id}» (${f.camara}). Copia el video y asigna su segundo de inicio en Highlight.`);
  return {...f,archivo:a.nombre,ruta:t.ruta(a),inicio,info:a.info,origen_id:a.id};
 });
}
export function vincularOriginal(b,c,{camara,id,inicio}){
 const a=grabacionesOriginales(b).find(a=>a.id===id);if(!a||!(c.archivos||[{camara:c.camara}]).some(f=>f.camara===camara)||!Number.isFinite(inicio)||inicio<0||inicio+(c.duracionOriginal||c.recorte?.fin||c.duracion)>a.duracion+.02)throw Error('El original no cubre la jugada. Indica el inicio del clip completo, antes de recortarlo.');
 return {...c.origenes,[camara]:{id,inicio}};
}
// Exportar: original del iPhone si esta copiado y vinculado; si no, el clip del bufer (respaldo, con aviso).
// Asi el highlight automatico del final del partido no falla antes de recibir los videos.
export function fuentesExportacion(b,c){
 try{return fuentesOriginales(b,c).map(f=>({...f,origen:f.origen||'original'}));}
 catch(e){if(!/Falta vincular/.test(e.message))throw e;return fuentesClip(c).map(f=>({...f,origen:'bufer',aviso:e.message}));}
}
export function avisoRespaldo(fuentes){const n=new Set(fuentes.filter(f=>f.origen==='bufer').map(f=>f.clip||f.archivo)).size;return n?`${n} clip(s) salieron del búfer de la transmisión (menor calidad): copia los videos del iPhone en YouTube y vincúlalos para exportar desde el original.`:null;}
