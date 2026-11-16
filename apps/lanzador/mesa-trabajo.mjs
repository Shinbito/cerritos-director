// Mesa de trabajo del editor (como el Media Pool de DaVinci): los videos importados quedan guardados en
// <datos locales>/mesa-trabajo.json y siguen ahí al cambiar de partido o al reiniciar la app. Desde la mesa se agregan
// a la línea de tiempo de cualquier partido. Sólo datos (sin ffmpeg): las miniaturas y el sondeo los pone el editor.
//  - quitar de la mesa NO borra el archivo, salvo que se pida «borrar archivo» y se confirme;
//  - si el video está en la línea de algún partido, se avisa (quitar de la mesa pide confirmación; borrar el archivo se
//    rechaza hasta que se quiten sus clips, porque rompería esa línea).
import fs from 'node:fs';import {basename,dirname} from 'node:path';import {createHash} from 'node:crypto';
import {guardarJSON} from './transferencias.mjs';
// Mismo id que usa el editor al registrar un video del PC: así un video de la mesa y el del partido son el mismo.
export const idMedio=ruta=>'pc-'+createHash('sha1').update(String(ruta).toLowerCase()).digest('hex').slice(0,14);
const CAMPOS=['duracion','bytes','modificado','origen','calidad','hevc','creado_ms'];
export class MesaTrabajo{
 constructor({archivo=null,log=()=>{},existe=fs.existsSync,borrar=ruta=>fs.rmSync(ruta)}={}){Object.assign(this,{archivo,log,existe,borrar});this.medios=[];this.nueva=true;this.cargar();}
 cargar(){if(!this.archivo||!fs.existsSync(this.archivo))return;this.nueva=false;
  try{const g=JSON.parse(fs.readFileSync(this.archivo,'utf8'));const l=Array.isArray(g?.medios)?g.medios:null;if(!l)throw Error('formato inválido');
   this.medios=l.filter(m=>m&&typeof m.ruta==='string'&&m.ruta).map(m=>({...m,id:m.id||idMedio(m.ruta)}));}
  catch(e){this.log('Mesa de trabajo dañada: se guarda aparte y se empieza vacía ('+e.message+').');try{fs.renameSync(this.archivo,this.archivo+'.danado');}catch{}this.medios=[];}}
 guardar(){if(!this.archivo)return;try{guardarJSON(this.archivo,{version:1,medios:this.medios});}catch(e){this.log('Mesa de trabajo: no se pudo guardar ('+e.message+').');}}
 buscar(id){return this.medios.find(m=>m.id===id)||null;}
 // falta = el archivo ya no está en el disco (se movió, se borró o el disco externo no está conectado).
 lista(){return this.medios.map(m=>({...m,falta:!this.existe(m.ruta)}));}
 entrada(m){const ruta=String(m.ruta),viejo=this.buscar(m.id||idMedio(ruta));
  const e={id:m.id||idMedio(ruta),ruta,nombre:m.nombre||basename(ruta),carpeta:basename(dirname(ruta)),agregado:viejo?.agregado||new Date().toISOString()};
  for(const k of CAMPOS)if(m[k]!==undefined)e[k]=m[k];else if(viejo?.[k]!==undefined)e[k]=viejo[k];return e;}
 agregar(m,{guardar=true}={}){if(!m?.ruta)throw Error('Video sin ruta.');const e=this.entrada(m),i=this.medios.findIndex(x=>x.id===e.id);
  if(i>=0)this.medios[i]=e;else this.medios.push(e);if(guardar)this.guardar();return e;}
 // Primera vez (no había archivo): se llena con los videos ya importados en los partidos guardados.
 sembrar(medios){if(!this.nueva)return 0;let n=0;for(const m of medios)if(m?.ruta&&!this.buscar(m.id||idMedio(m.ruta))){this.agregar(m,{guardar:false});n++;}this.nueva=false;this.guardar();return n;}
 // usadoEn = partidos cuya línea de tiempo usa este video (texto para el aviso).
 quitar(id,{usadoEn=[],confirmado=false,borrarArchivo=false}={}){const m=this.buscar(id);if(!m)throw Error('Ese video ya no está en la mesa de trabajo.');
  if(borrarArchivo&&usadoEn.length)throw Error(`No se borra el archivo: está en la línea de tiempo de ${usadoEn.join(', ')}. Quita primero sus clips.`);
  if(usadoEn.length&&!confirmado)return {ok:false,confirmar:true,usadoEn,mensaje:`«${m.nombre}» está en la línea de tiempo de ${usadoEn.join(', ')}. Se quita sólo de la mesa (la línea y el archivo no cambian).`};
  if(borrarArchivo&&!confirmado)return {ok:false,confirmar:true,usadoEn:[],mensaje:`Se borrará del disco el archivo ${m.ruta}. No se puede deshacer.`};
  let borrado=false;if(borrarArchivo&&this.existe(m.ruta)){this.borrar(m.ruta);borrado=true;}
  this.medios=this.medios.filter(x=>x.id!==id);this.guardar();return {ok:true,borrado};}
}
