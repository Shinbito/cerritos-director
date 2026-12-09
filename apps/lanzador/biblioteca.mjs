// Clips permanentes: videos legibles; indice, miniaturas y respaldos en .cerritos/.
import fs from 'node:fs';
import os from 'node:os';
import {resolve,basename,sep,dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {fuentesClip} from './angulos.mjs';
import {vincularOriginal} from './originales-clips.mjs';
import {limpiarNombre} from './partes-modelo.mjs';
import {velocidadDe,volumenDbDe} from './linea-modelo.mjs';
export const RAIZ_CLIPS=process.env.CERRITOS_CLIPS_DIR||resolve(os.homedir(),process.platform==='darwin'?'Movies':'Videos','Cerritos');
export function nombreSeguro(s){
 return String(s??'').normalize('NFC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'').replace(/\s+/g,' ').trim().replace(/[. ]+$/,'').slice(0,110)||'Sin nombre';
}
// "<fecha> <local> vs <visita> - GOL 13' Diego Soto" (misma convención que las grabaciones, partes-modelo.mjs; sin "1T parte n"
// para que la importación no lo tome por una parte del partido). Sin fecha o sin equipos: solo el evento, como antes.
export function nombreClip(meta,partido={}){
 if(meta.desdeCamara){
  const fecha=/^\d{4}-\d{2}-\d{2}$/.test(partido.fecha?.slice(0,10)||'')?partido.fecha.slice(0,10):new Date().toLocaleDateString('sv-SE');
  const limpiar=(s,max)=>Array.from(String(s).normalize('NFC').replace(/[<>:"/\\|?*%#\u0000-\u001f\u007f-\u009f]/g,' ').replace(/\s+/g,' ').trim()).slice(0,max).join('').replace(/[. ]+$/,'');
  const equipos=[partido.equipo_local||'Local',partido.equipo_visitante||'Visita'].map(s=>limpiar(s,50));
  const titulo=meta.tipo==='gol'?'Gol '+(meta.jugador?.nombre||'Autor por definir'):meta.tipo==='var'?'VAR':'Jugada';
  return `${fecha} ${equipos[0]} vs ${equipos[1]} - ${meta.periodo===2?2:1}T ${meta.minuto??0} - ${limpiar(titulo,70)}`;
 }
 const tipo=meta.tipo==='gol'?'GOL':meta.tipo==='var'?'VAR':'Jugada';
 const minuto=Number.isFinite(meta.minuto)?meta.minuto:Math.floor((meta.seg||0)/60);
 const equipo=meta.equipo==='local'?partido.equipo_local:meta.equipo==='visita'?partido.equipo_visitante:meta.equipo;
 const evento=nombreSeguro(`${tipo} ${minuto}'${tipo==='GOL'?' '+(meta.jugador?.nombre||'Autor sin anotar'):tipo==='VAR'?' '+(equipo||'Equipo por elegir'):''}`);
 const fecha=String(partido?.fecha||'').slice(0,10),local=limpiarNombre(partido?.equipo_local),visita=limpiarNombre(partido?.equipo_visitante);
 return /^\d{4}-\d{2}-\d{2}$/.test(fecha)&&local&&visita?`${fecha} ${local} vs ${visita} - ${evento}`:evento;
}
// Un highlight o Instagram «armando» guardado en el disco es de una sesión anterior que se cerró a medias: nadie lo va a
// terminar y dejaba el partido bloqueado para siempre (no se podía borrar, recortar ni editar clips). Se revisa sólo la primera
// vez que este proceso abre cada partido, así nunca toca un armado de esta misma sesión.
const revisados=new Set(),INTERRUMPIDO={estado:'error',mensaje:'Se interrumpió al cerrar la app. Vuelve a armarlo.'};
export function interrumpidos(indice){const h=indice.highlight;if(!h)return false;let hubo=false;
 if(h.estado==='armando'){Object.assign(h,INTERRUMPIDO);hubo=true;}if(h.instagram?.estado==='armando'){h.instagram={...h.instagram,...INTERRUMPIDO};hubo=true;}return hubo;}
export class Biblioteca {
 constructor({raiz=RAIZ_CLIPS}={}){this.raiz=resolve(raiz);this.dir=null;this.indice=null;}
 abrir(partido){
  if(this.indice&&String(this.indice.partido.fixture_id)===String(partido.fixture_id))return this.lista();
  let encontrado=null;
  const viejo=s=>String(s??'sin-dato').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]+/g,'_').slice(0,90)||'sin-dato';
  const candidatos=[resolve(this.raiz,viejo(partido.edicion||'liga'),'fixture_'+viejo(partido.fixture_id||'sin-partido'))];
  try{for(const d of fs.readdirSync(this.raiz,{withFileTypes:true}))if(d.isDirectory()&&!d.name.startsWith('.'))candidatos.push(resolve(this.raiz,d.name));}catch(e){if(e.code!=='ENOENT')throw e;}
  for(const dir of candidatos){
   const archivo=[resolve(dir,'.cerritos/indice.json'),resolve(dir,'indice.json')].find(f=>fs.existsSync(f));
   if(!archivo)continue;
   let indice;try{indice=JSON.parse(fs.readFileSync(archivo,'utf8'));if(!Array.isArray(indice.clips))throw Error('Formato inválido.');}catch(e){throw Error('No se puede abrir el índice del partido: '+e.message);}
   if(String(indice.partido.fixture_id)===String(partido.fixture_id)){if(!revisados.has(dir)){revisados.add(dir);interrumpidos(indice);}encontrado={dir,indice};break;}
  }
  const fecha=partido.fecha?.slice(0,10)||encontrado?.indice.partido.fecha?.slice(0,10)||encontrado?.indice.clips[0]?.creado?.slice(0,10)||new Date().toLocaleDateString('sv-SE');
  const base=nombreSeguro(`${fecha} ${partido.equipo_local||'Local'} vs ${partido.equipo_visitante||'Visita'}`);
  let dir=resolve(this.raiz,base),n=2;
  while(fs.existsSync(dir)&&dir!==encontrado?.dir)dir=resolve(this.raiz,base+` (${n++})`);
  if(encontrado){
   // Una carpeta antigua se mueve solo dentro de la biblioteca del operador.
   if(encontrado.dir!==dir){fs.mkdirSync(this.raiz,{recursive:true});fs.renameSync(encontrado.dir,dir);}
   this.dir=dir;this.indice=encontrado.indice;
   if(this.indice.version!==2)this.#migrar();
  }else{this.dir=dir;this.indice={version:2,partido:structuredClone(partido),clips:[],highlight:null};}
  return this.lista();
 }
 #guardar(){
  if(!this.dir)throw Error('Elige un partido.');
  fs.mkdirSync(resolve(this.dir,'.cerritos'),{recursive:true});
  const tmp=resolve(this.dir,'.cerritos/indice.tmp'),fd=fs.openSync(tmp,'w');try{fs.writeFileSync(fd,JSON.stringify(this.indice,null,2));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,resolve(this.dir,'.cerritos/indice.json'));
 }
 #cambio(){this.indice.revision=(this.indice.revision||0)+1;if(this.indice.highlight)this.indice.highlight.obsoleto=true;}
 archivo(nombre){
  if(!this.dir||typeof nombre!=='string'||nombre.includes('\\')||nombre.split('/').some(x=>!x||x==='..'||x==='.')||nombre.includes(':')||(nombre.includes('/')&&!nombre.startsWith('.cerritos/')))throw Error('Archivo inválido.');
  const p=resolve(this.dir,nombre);if(!p.startsWith(this.dir+sep))throw Error('Archivo fuera del partido.');return p;
 }
 auxiliar(nombre){const ruta='.cerritos/'+nombre;const p=this.archivo(ruta);fs.mkdirSync(dirname(p),{recursive:true});return ruta;}
 #unico(base,extension='.mp4'){let nombre=base+extension,n=2;while(fs.existsSync(this.archivo(nombre)))nombre=base+` (${n++})`+extension;return nombre;}
 #mover(origen,destino){if(origen===destino)return;const a=this.archivo(origen),b=this.archivo(destino);fs.mkdirSync(dirname(b),{recursive:true});if(fs.existsSync(a))fs.renameSync(a,b);}
 #migrar(){
  for(const c of this.indice.clips){
   const antes=c.archivo,originalAntes=c.original;
   const nombre=this.#unico(nombreClip(c,this.indice.partido));this.#mover(antes,nombre);c.archivo=nombre;
   const movidos=new Map([[antes,nombre]]);
   if(originalAntes&&originalAntes!==antes){const respaldo=this.auxiliar('respaldo/'+c.id+'.mp4');this.#mover(originalAntes,respaldo);movidos.set(originalAntes,respaldo);c.original=respaldo;}
   else c.original=nombre;
   for(const [i,a] of c.archivos.entries()){
    if(i===0){a.archivo=nombre;continue;}
    const nuevo=this.#unico(nombreClip(c,this.indice.partido)+' - '+nombreSeguro(a.camara));this.#mover(a.archivo,nuevo);movidos.set(a.archivo,nuevo);a.archivo=nuevo;
   }
   c.derivados=(c.derivados||[]).map((d,i)=>{
    if(movidos.has(d))return movidos.get(d);
    const nuevo=this.auxiliar('respaldo/'+c.id+'-anterior-'+i+'.mp4');this.#mover(d,nuevo);movidos.set(d,nuevo);return nuevo;
   }).filter(d=>d!==nombre);
   if(c.propuesta){const nuevo=this.auxiliar('recortes/'+c.id+'.mp4');this.#mover(c.propuesta.archivo,nuevo);c.propuesta.archivo=nuevo;}
   if(c.miniatura){const nuevo=this.auxiliar('miniaturas/'+c.id+'.jpg');this.#mover(c.miniatura,nuevo);c.miniatura=nuevo;}
  }
  for(const f of fs.readdirSync(this.dir)){
   if(/^(?:aire-|highlight-|lenta-)[a-f0-9-]+\.mp4$/.test(f)||/^[a-f0-9-]{36}\.txt$/.test(f)||['placa.mp4','final.mp4','placa.txt','final.txt','concat.txt','graficas'].includes(f))this.#mover(f,this.auxiliar(f));
  }
  this.indice.version=2;this.#guardar();fs.rmSync(resolve(this.dir,'indice.json'),{force:true});
 }
 lista(){return this.indice?structuredClone(this.indice):{clips:[],highlight:null};}
 clip(id){const c=this.indice?.clips.find(c=>c.id===id);if(!c)throw Error('Clip no encontrado.');return c;}
 reclasificarCamara(id,meta){
  const c=this.clip(id);if(!c.desdeCamara||c.archivos.length!==1)throw Error('La revisión de cámara requiere su clip original.');
  const anterior=structuredClone(c),nuevo={...structuredClone(c),...structuredClone(meta),incluir:meta.tipo!=='var'};
  const antes=c.archivos[0].archivo,base=nombreClip(nuevo,this.indice.partido),nombre=base+'.mp4'===antes?antes:this.#unico(base);
  this.#mover(antes,nombre);nuevo.archivos[0].archivo=nombre;if(nuevo.archivo===antes)nuevo.archivo=nombre;if(nuevo.original===antes)nuevo.original=nombre;
  try{Object.assign(c,nuevo);this.#cambio();this.#guardar();}catch(e){Object.assign(c,anterior);this.#mover(nombre,antes);throw e;}
  return structuredClone(c);
 }
 guardar(origen,meta){
  if(!this.indice)throw Error('Elige el partido antes de guardar un clip.');if(!origen.length)throw Error('No hay video para guardar.');
  const id=randomUUID(),archivos=[];fs.mkdirSync(this.dir,{recursive:true});
  try{for(const [i,entrada] of origen.entries()){
   const archivo=this.#unico(nombreClip(meta,this.indice.partido)+(i?' - '+nombreSeguro(entrada.camara):''));fs.copyFileSync(entrada.ruta,this.archivo(archivo));archivos.push({camara:entrada.camara,archivo,fps:entrada.fps||meta.fps||null,duracion:entrada.duracion||meta.duracion});
  }}catch(e){for(const a of archivos)fs.rmSync(this.archivo(a.archivo),{force:true});throw e;}
  const clip={...structuredClone(meta),id,creado:new Date().toISOString(),orden:meta.orden??(meta.periodo||1)*100000+(meta.seg??this.indice.clips.length),incluir:meta.tipo!=='var',archivos,archivo:archivos[0].archivo,original:archivos[0].archivo,recorte:null,propuesta:null,lenta:!!meta.lenta};
  this.indice.clips.push(clip);this.#cambio();this.#guardar();return structuredClone(clip);
 }
 actualizar(id,cambios){const c=this.clip(id);if('origen' in cambios)c.origenes=vincularOriginal(this,c,cambios.origen);if('angulo' in cambios){fuentesClip(c,cambios.angulo);c.angulo=cambios.angulo;}for(const k of ['incluir','orden','lenta'])if(k in cambios){if(k==='orden'&&!Number.isFinite(cambios[k]))throw Error('Orden inválido.');c[k]=k==='orden'?cambios[k]:!!cambios[k];}this.#cambio();this.#guardar();return structuredClone(c);}
 equipoVar(id,lado){
  const c=this.clip(id);c.equipo=lado;
  for(const [i,a] of c.archivos.entries()){
   const nombre=this.#unico(nombreClip(c,this.indice.partido)+(i?' - '+nombreSeguro(a.camara):''));const antes=a.archivo;this.#mover(antes,nombre);a.archivo=nombre;if(c.archivo===antes)c.archivo=nombre;if(c.original===antes)c.original=nombre;
  }
  this.#guardar();return structuredClone(c);
 }
 rotularGol(gol_id,meta){
  for(const c of this.indice.clips.filter(c=>String(c.gol_id)===String(gol_id))){
   Object.assign(c,structuredClone(meta));
   for(const [i,a] of c.archivos.entries()){
    const antes=a.archivo,nombre=this.#unico(nombreClip(c,this.indice.partido)+(i?' - '+nombreSeguro(a.camara):''));this.#mover(antes,nombre);a.archivo=nombre;if(c.archivo===antes)c.archivo=nombre;if(c.original===antes)c.original=nombre;
   }
  }
  this.#cambio();this.#guardar();return {ok:true};
 }
 // velocidad y volumen_db NO se hornean: se guardan como atributos del clip (se aplican en cada compilado). Aquí
 // viajan en la propuesta (saneados) para que al confirmar queden en el clip y se muestren si se reabre el editor.
 proponer(id,{archivo,inicio,fin,velocidad=1,volumen_db=0}){
  const c=this.clip(id);this.archivo(archivo);if(!Number.isFinite(inicio)||!Number.isFinite(fin)||inicio<0||fin<=inicio||fin>c.duracion)throw Error('Recorte inválido.');
  this.cancelar(id);c.propuesta={archivo,inicio,fin,velocidad:velocidadDe(velocidad),volumen_db:volumenDbDe(volumen_db)};this.#guardar();return structuredClone(c);
 }
 cancelar(id){const c=this.clip(id);if(c.propuesta){fs.rmSync(this.archivo(c.propuesta.archivo),{force:true});c.propuesta=null;this.#guardar();}return {ok:true};}
 confirmar(id){
  const c=this.clip(id);if(!c.propuesta)throw Error('No hay recorte para confirmar.');
  const propuesta=c.propuesta,archivo=c.archivo,base=c.recorte?.inicio||0;
  if(!fs.existsSync(this.archivo(propuesta.archivo)))throw Error('El recorte no está disponible. Vuelve a probar.');
  const respaldo=this.auxiliar('respaldo/'+c.id+'-'+randomUUID()+'.mp4');this.#mover(archivo,respaldo);
  try{this.#mover(propuesta.archivo,archivo);}catch(e){this.#mover(respaldo,archivo);throw e;}
  c.derivados=[...(c.derivados||[]),respaldo];if(!c.recorte)c.original=respaldo;
  // Sin hornear: la duración del clip vuelve a ser la de la FUENTE (fin-inicio). La velocidad y el volumen quedan como
  // atributos del clip y se aplican en cada compilado (línea de tiempo, highlight horizontal e Instagram).
  c.recorte={inicio:base+propuesta.inicio,fin:base+propuesta.fin};c.duracion=Math.round((propuesta.fin-propuesta.inicio)*1000)/1000;
  c.velocidad=velocidadDe(propuesta.velocidad);c.volumen_db=volumenDbDe(propuesta.volumen_db);c.propuesta=null;this.#cambio();this.#guardar();return structuredClone(c);
 }
 rutasClip(id){const c=this.clip(id);return [...new Set([c.archivo,c.original,c.miniatura,c.propuesta?.archivo,...(c.derivados||[]),...c.archivos.map(a=>a.archivo)].filter(Boolean))].map(n=>this.archivo(n)).concat(this.archivo(this.auxiliar('aire-'+id+'.mp4')));}
 // En Windows un archivo abierto no se borra (EPERM/EBUSY): el clip queda en la lista con un aviso claro y lo ya borrado no
 // molesta al reintentar (force ignora lo que falta). clips-api reintenta solo unos segundos (vista previa, miniatura).
 borrar(id){
  const fallos=[];for(const r of this.rutasClip(id))try{fs.rmSync(r,{force:true});}catch(e){fallos.push(r);}
  if(fallos.length)throw Error('No se pudo borrar «'+fallos.map(f=>f.split(/[\\/]/).pop()).join('», «')+'»: otro programa lo tiene abierto (OBS o una vista previa). Ciérralo e intenta de nuevo.');
  this.indice.clips=this.indice.clips.filter(c=>c.id!==id);this.#cambio();this.#guardar();return {ok:true};
 }
 miniatura(id,nombre){this.clip(id).miniatura=nombre;this.#guardar();}
 highlight(datos){this.indice.highlight=datos;this.#guardar();}
 finalizar(partido){this.indice.partido={...this.indice.partido,...structuredClone(partido)};this.#guardar();}
}
