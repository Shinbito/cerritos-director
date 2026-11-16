// Mesa de trabajo del editor (como el Media Pool de DaVinci): los videos importados quedan guardados en
// <datos locales>/mesa-trabajo.json y siguen ahí al cambiar de partido o al reiniciar la app. Desde la mesa se agregan
// a la línea de tiempo de cualquier partido. Sólo datos (sin ffmpeg): las miniaturas y el sondeo los pone el editor.
//  - quitar de la mesa NO borra el archivo, salvo que se pida «borrar archivo» y se confirme;
//  - si el video está en la línea de algún partido, se avisa (quitar de la mesa pide confirmación; borrar el archivo se
//    rechaza hasta que se quiten sus clips, porque rompería esa línea).
// Mesas guardadas (como proyectos/colecciones de DaVinci): «Guardar mesa como…» deja el conjunto actual con un nombre en
// <datos locales>/mesas/<nombre>.json; «Cargar» la reemplaza o la une a la actual. Renombrar/borrar una mesa guardada sólo
// toca ese JSON: NUNCA los videos. La mesa activa (nombre) y si tiene cambios sin guardar viven en mesa-trabajo.json.
import fs from 'node:fs';import {basename,dirname,resolve} from 'node:path';import {createHash} from 'node:crypto';
import {guardarJSON} from './transferencias.mjs';
// Mismo id que usa el editor al registrar un video del PC: así un video de la mesa y el del partido son el mismo.
export const idMedio=ruta=>'pc-'+createHash('sha1').update(String(ruta).toLowerCase()).digest('hex').slice(0,14);
const CAMPOS=['duracion','bytes','modificado','origen','calidad','hevc','creado_ms'];
// Nombre de una mesa guardada: 1..80 caracteres, sin los que Windows no acepta en un archivo.
export function nombreMesa(n){const t=String(n??'').replace(/\s+/g,' ').trim();if(!t)throw Error('Escribe un nombre para la mesa.');if(t.length>80)throw Error('El nombre es muy largo (máximo 80 caracteres).');
 if(/[<>:"/\\|?*\u0000-\u001f]/.test(t))throw Error('El nombre no puede llevar estos caracteres: < > : " / \\ | ? *');if(/^\.+$/.test(t))throw Error('Nombre inválido.');return t;}
// Clave del archivo: sin tildes ni mayúsculas, así «Goles del mes» y «goles DEL més» son la misma mesa (duplicado).
export const claveMesa=n=>nombreMesa(n).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'')||'mesa';
export class MesaTrabajo{
 constructor({archivo=null,log=()=>{},existe=fs.existsSync,borrar=ruta=>fs.rmSync(ruta)}={}){Object.assign(this,{archivo,log,existe,borrar});this.medios=[];this.nueva=true;this.activa=null;this.cambios=false;
  this.carpeta=archivo?resolve(dirname(archivo),'mesas'):null;this.memoria=new Map();this.cargar();}
 cargar(){if(!this.archivo||!fs.existsSync(this.archivo))return;this.nueva=false;
  try{const g=JSON.parse(fs.readFileSync(this.archivo,'utf8'));const l=Array.isArray(g?.medios)?g.medios:null;if(!l)throw Error('formato inválido');
   this.medios=l.filter(m=>m&&typeof m.ruta==='string'&&m.ruta).map(m=>({...m,id:m.id||idMedio(m.ruta)}));
   this.activa=g.activa?.clave&&g.activa?.nombre?{clave:String(g.activa.clave),nombre:String(g.activa.nombre)}:null;this.cambios=!!g.cambios;}
  catch(e){this.log('Mesa de trabajo dañada: se guarda aparte y se empieza vacía ('+e.message+').');try{fs.renameSync(this.archivo,this.archivo+'.danado');}catch{}this.medios=[];}}
 guardar(){if(!this.archivo)return;try{guardarJSON(this.archivo,{version:1,activa:this.activa,cambios:this.cambios,medios:this.medios});}catch(e){this.log('Mesa de trabajo: no se pudo guardar ('+e.message+').');}}
 buscar(id){return this.medios.find(m=>m.id===id)||null;}
 // falta = el archivo ya no está en el disco (se movió, se borró o el disco externo no está conectado).
 lista(){return this.medios.map(m=>({...m,falta:!this.existe(m.ruta)}));}
 entrada(m){const ruta=String(m.ruta),viejo=this.buscar(m.id||idMedio(ruta));
  const e={id:m.id||idMedio(ruta),ruta,nombre:m.nombre||basename(ruta),carpeta:basename(dirname(ruta)),agregado:viejo?.agregado||new Date().toISOString()};
  for(const k of CAMPOS)if(m[k]!==undefined)e[k]=m[k];else if(viejo?.[k]!==undefined)e[k]=viejo[k];return e;}
 agregar(m,{guardar=true}={}){if(!m?.ruta)throw Error('Video sin ruta.');const e=this.entrada(m),i=this.medios.findIndex(x=>x.id===e.id);
  if(i>=0)this.medios[i]=e;else{this.medios.push(e);this.cambios=true;}if(guardar)this.guardar();return e;}
 // Primera vez (no había archivo): se llena con los videos ya importados en los partidos guardados.
 sembrar(medios){if(!this.nueva)return 0;let n=0;for(const m of medios)if(m?.ruta&&!this.buscar(m.id||idMedio(m.ruta))){this.agregar(m,{guardar:false});n++;}this.nueva=false;this.guardar();return n;}
 // usadoEn = partidos cuya línea de tiempo usa este video (texto para el aviso).
 quitar(id,{usadoEn=[],confirmado=false,borrarArchivo=false}={}){const m=this.buscar(id);if(!m)throw Error('Ese video ya no está en la mesa de trabajo.');
  if(borrarArchivo&&usadoEn.length)throw Error(`No se borra el archivo: está en la línea de tiempo de ${usadoEn.join(', ')}. Quita primero sus clips.`);
  if(usadoEn.length&&!confirmado)return {ok:false,confirmar:true,usadoEn,mensaje:`«${m.nombre}» está en la línea de tiempo de ${usadoEn.join(', ')}. Se quita sólo de la mesa (la línea y el archivo no cambian).`};
  if(borrarArchivo&&!confirmado)return {ok:false,confirmar:true,usadoEn:[],mensaje:`Se borrará del disco el archivo ${m.ruta}. No se puede deshacer.`};
  let borrado=false;if(borrarArchivo&&this.existe(m.ruta)){this.borrar(m.ruta);borrado=true;}
  this.medios=this.medios.filter(x=>x.id!==id);this.cambios=true;this.guardar();return {ok:true,borrado};}
 // ---------- mesas guardadas ----------
 // Sin nombre, la mesa «tiene cambios» si tiene algo (no está guardada en ninguna parte).
 estado(){return {nombre:this.activa?.nombre||null,clave:this.activa?.clave||null,cambios:this.activa?this.cambios:this.medios.length>0,videos:this.medios.length};}
 rutaMesa(clave){return resolve(this.carpeta,clave+'.json');}
 leerMesa(clave){if(!this.carpeta)return this.memoria.get(clave)||null;const f=this.rutaMesa(clave);if(!fs.existsSync(f))return null;
  try{const g=JSON.parse(fs.readFileSync(f,'utf8'));if(!g?.nombre||!Array.isArray(g.medios))throw Error('formato inválido');return {...g,clave,medios:g.medios.filter(m=>m&&typeof m.ruta==='string'&&m.ruta).map(m=>({...m,id:m.id||idMedio(m.ruta)}))};}
  catch(e){this.log('Mesa guardada dañada ('+basename(f)+'): '+e.message);return null;}}
 escribirMesa(clave,nombre,medios){const g={version:1,nombre,modificado:new Date().toISOString(),medios:medios.map(m=>({...m}))};
  if(this.carpeta)guardarJSON(this.rutaMesa(clave),g);else this.memoria.set(clave,g);return g;}
 guardadas(){const claves=this.carpeta?(fs.existsSync(this.carpeta)?fs.readdirSync(this.carpeta).filter(f=>f.endsWith('.json')).map(f=>f.slice(0,-5)):[]):[...this.memoria.keys()];
  return claves.map(c=>this.leerMesa(c)).filter(Boolean).map(g=>({clave:g.clave,nombre:g.nombre,videos:g.medios.length,modificado:g.modificado||null,activa:this.activa?.clave===g.clave}))
   .sort((a,b)=>String(b.modificado).localeCompare(String(a.modificado)));}
 // «Guardar mesa como…»: con un nombre que ya existe (otra mesa) pide sobrescribir.
 guardarComo(nombre,{sobrescribir=false}={}){const n=nombreMesa(nombre),clave=claveMesa(n),otra=this.leerMesa(clave);
  if(otra&&!sobrescribir&&this.activa?.clave!==clave)return {ok:false,confirmar:true,mensaje:`Ya hay una mesa guardada «${otra.nombre}». ¿Reemplazarla con la mesa actual?`};
  const g=this.escribirMesa(clave,n,this.medios);this.activa={clave,nombre:n};this.cambios=false;this.guardar();return {ok:true,nombre:n,clave,videos:g.medios.length};}
 // «Guardar» (Ctrl+S): la mesa activa; sin nombre hay que usar «Guardar mesa como…».
 guardarActiva(){if(!this.activa)return {ok:false,pedirNombre:true,mensaje:'Esta mesa todavía no tiene nombre: usa «Guardar mesa como…».'};return this.guardarComo(this.activa.nombre,{sobrescribir:true});}
 // modo 'reemplazar' (pregunta si hay cambios sin guardar, salvo descartar:true) o 'unir' (agrega a la actual; nada se pierde).
 cargarMesa(clave,{modo='reemplazar',descartar=false}={}){const g=this.leerMesa(String(clave));if(!g)throw Error('Esa mesa guardada ya no existe.');
  if(modo==='unir'){let n=0;for(const m of g.medios)if(!this.buscar(m.id)){this.agregar(m,{guardar:false});n++;}if(n)this.cambios=true;this.guardar();return {ok:true,modo,agregados:n,nombre:g.nombre};}
  if(modo!=='reemplazar')throw Error('Modo de carga desconocido.');
  const e=this.estado();if(e.cambios&&!descartar)
   return {ok:false,confirmar:true,mensaje:`La mesa actual${e.nombre?' «'+e.nombre+'»':''} tiene cambios sin guardar. ¿Guardarla antes de cargar «${g.nombre}»?`};
  this.medios=g.medios.map(m=>({...m}));this.activa={clave:g.clave,nombre:g.nombre};this.cambios=false;this.guardar();return {ok:true,modo,nombre:g.nombre,videos:this.medios.length};}
 // 16-11: «Nueva mesa de trabajo»: deja la mesa vacía y sin nombre (como un proyecto nuevo). No borra archivos ni mesas
 // guardadas. Si la actual tiene cambios sin guardar, pide confirmar (igual que al cargar otra).
 nuevaMesa({descartar=false}={}){const e=this.estado();
  if(e.cambios&&!descartar)return {ok:false,confirmar:true,mensaje:`La mesa actual${e.nombre?' «'+e.nombre+'»':''} tiene cambios sin guardar. ¿Guardarla antes de empezar una nueva?`};
  this.medios=[];this.activa=null;this.cambios=false;this.nueva=false;this.guardar();return {ok:true};}
 renombrarMesa(clave,nuevo){const g=this.leerMesa(String(clave));if(!g)throw Error('Esa mesa guardada ya no existe.');const n=nombreMesa(nuevo),c=claveMesa(n);
  if(c!==g.clave&&this.leerMesa(c))throw Error(`Ya hay una mesa guardada «${this.leerMesa(c).nombre}».`);
  this.escribirMesa(c,n,g.medios);if(c!==g.clave){if(this.carpeta)fs.rmSync(this.rutaMesa(g.clave),{force:true});else this.memoria.delete(g.clave);}
  if(this.activa?.clave===g.clave){this.activa={clave:c,nombre:n};this.guardar();}return {ok:true,nombre:n,clave:c};}
 // Borra SÓLO el JSON de la mesa guardada (nunca videos). Si era la activa, la mesa actual queda sin nombre.
 borrarMesa(clave){const g=this.leerMesa(String(clave));if(!g)throw Error('Esa mesa guardada ya no existe.');
  if(this.carpeta)fs.rmSync(this.rutaMesa(g.clave),{force:true});else this.memoria.delete(g.clave);
  if(this.activa?.clave===g.clave){this.activa=null;this.guardar();}return {ok:true,nombre:g.nombre};}
}
