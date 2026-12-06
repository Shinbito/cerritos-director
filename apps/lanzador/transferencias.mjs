// Recepción por bloques. Los nombres del teléfono nunca se usan como rutas.
import fs from 'node:fs';
import {resolve,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Writable} from 'node:stream';
import {nombreParte,nombreLibre} from './partes-modelo.mjs';
import {cabecerasControl} from '../seguridad-local.mjs';
export const BLOQUE=4*1024*1024;
// Importar archivos locales: sincronizar cada 4 MiB en un disco mecánico deja la copia en ~7 MB/s. Se sincroniza cada 64 MiB y al terminar
// (la recepción del iPhone mantiene su contrato: cada bloque);
// el offset persistido nunca supera lo sincronizado (al reiniciar se reanuda desde ahí).
export const SINCRONIZAR=64*1024*1024;
export function guardarJSON(ruta,datos){fs.mkdirSync(resolve(ruta,'..'),{recursive:true});const tmp=ruta+'.tmp';const fd=fs.openSync(tmp,'w',0o600);try{fs.writeFileSync(fd,JSON.stringify(datos,null,2));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}renombrar(tmp,ruta);}
// Lo mismo (temporal + fsync + renombrar) sin ocupar el hilo del Director mientras el disco sincroniza: el fsync de un
// JSON chico tarda 40-80 ms en un disco mecánico libre y hasta 300 ms mientras se graba. Para lo que se guarda seguido
// en pleno partido. El texto se arma antes de la primera espera, así queda el estado del momento de la llamada.
export async function guardarJSONAsinc(ruta,datos){const texto=JSON.stringify(datos,null,2),tmp=ruta+'.tmp';await fs.promises.mkdir(resolve(ruta,'..'),{recursive:true});
 const h=await fs.promises.open(tmp,'w',0o600);try{await h.writeFile(texto);await h.sync();}finally{await h.close();}renombrar(tmp,ruta);}
// Windows: el antivirus o un lector simultáneo pueden bloquear un instante el índice (EPERM/EBUSY al renombrar).
export function renombrar(tmp,ruta,{intentos=20,espera=50,rename=fs.renameSync}={}){for(let i=1;;i++){try{return rename(tmp,ruta);}catch(e){if(i>=intentos||!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,espera);}}}
export async function sha256(ruta){const hash=createHash('sha256');await pipeline(fs.createReadStream(ruta),new Writable({write(b,e,cb){hash.update(b);cb();}}));return hash.digest('hex');}
export class Transferencias {
 constructor(dir,fixture,{ahora=Date.now,partido=null}={}){
  this.partido=partido;
  this.dir=resolve(dir);this.fixture=String(fixture);this.ahora=ahora;this.cola=Promise.resolve();this.muestras=new Map();
  this.indice=resolve(this.dir,'.cerritos/transferencias.json');
  this.datos=fs.existsSync(this.indice)?JSON.parse(fs.readFileSync(this.indice,'utf8')):{archivos:[]};
  if(!Array.isArray(this.datos.archivos))throw Error('Índice de transferencias inválido.');
 }
 exclusiva(fn){const p=this.cola.then(fn);this.cola=p.catch(()=>{});return p;}
 ruta(a,parcial=false){const base=resolve(this.dir,'partido'),ruta=resolve(base,!parcial&&a.archivo?a.archivo:a.id+(parcial?'.parcial':'.mp4'));if(!ruta.startsWith(base+sep))throw Error('Archivo fuera de la carpeta del partido.');return ruta;}
 // "<camara>/<fecha> <local> vs <visita> - 1T parte n - <camara>.mp4". Otra parte registrada en esa ruta = error de orden;
 // un archivo suelto (copia a mano, otro intento) nunca se pisa: se agrega " (2)".
 // La carpeta de la cámara no puede ser "." ni ".." ni terminar en punto o espacio (Windows los quita): se recortan.
 nombrar(a){if(!this.partido?.fecha)return;const camara=a.camara.replace(/[^\w .()-]/g,'').slice(0,80).replace(/^[. ]+|[. ]+$/g,'')||'Camara';const base=resolve(this.dir,'partido'),origen=this.ruta(a);
  const ocupado=n=>{const r=camara+'/'+n;if(this.datos.archivos.some(b=>b!==a&&b.archivo===r))throw Error('Ya existe esa parte de la cámara; cambia su orden.');const d=resolve(base,r);return d!==origen&&fs.existsSync(d);};
  const archivo=camara+'/'+nombreLibre(nombreParte(this.partido,a),ocupado);const destino=resolve(base,archivo);if(!destino.startsWith(base+sep))throw Error('Archivo fuera de la carpeta del partido.');fs.mkdirSync(resolve(destino,'..'),{recursive:true});if(destino!==origen)fs.renameSync(origen,destino);a.archivo=archivo;a.nombre=archivo.split('/').at(-1);}
 guardar(){guardarJSON(this.indice,{...this.datos,archivos:this.datos.archivos.map(a=>!a.completo&&Number.isFinite(a.persistido)&&a.persistido<a.recibidos?{...a,recibidos:a.persistido}:a)});}
 buscar(id){const a=this.datos.archivos.find(a=>a.id===id);if(!a)throw Error('Transferencia desconocida.');return a;}
 anunciar(d){return this.exclusiva(async()=>{
  if(String(d.fixture)!==this.fixture||![1,2].includes(d.periodo)||!Number.isSafeInteger(d.bytes)||d.bytes<=0||d.bytes>64*1024**3||!/^\w[\w .()-]{0,160}$/.test(d.camara||'')||!/^[a-f0-9]{64}$/i.test(d.sha256||'')||!Number.isInteger(d.segmento??1)||(d.segmento??1)<1)throw Error('Anuncio de video inválido.');
  const hash=d.sha256.toLowerCase(),id=createHash('sha256').update([this.fixture,d.camara,d.periodo,d.segmento??1,hash].join('|')).digest('hex');
  let a=this.datos.archivos.find(a=>a.id===id);
  if(!a){a={id,nombre:String(d.nombre||'Video').slice(0,200),nombre_original:String(d.nombre||'Video').slice(0,200),bytes:d.bytes,sha256:hash,fixture:this.fixture,periodo:d.periodo,camara:d.camara,segmento:d.segmento??1,recibidos:0,completo:false};for(const k of ['inicio_unix_ms','fin_unix_ms'])if(Number.isFinite(d[k]))a[k]=d[k];this.datos.archivos.push(a);}
  // Sin segmentos explícitos: contrato original, un archivo cerrado por tiempo.
  if(d.segmento===undefined||d.ultimo_del_periodo===true)a.ultimo_del_periodo=true;
  if(a.bytes!==d.bytes)throw Error('El tamaño cambió para el mismo video.');
  fs.mkdirSync(resolve(this.dir,'partido'),{recursive:true});
  if(!a.completo&&fs.existsSync(this.ruta(a))&&fs.statSync(this.ruta(a)).size===a.bytes&&await sha256(this.ruta(a))===a.sha256){a.completo=true;a.recibidos=a.bytes;}
  if(a.completo&&!fs.existsSync(this.ruta(a)))a.completo=false;
  if(!a.completo){const ruta=this.ruta(a,true);if(!fs.existsSync(ruta))fs.writeFileSync(ruta,'');a.recibidos=Math.min(a.recibidos,fs.statSync(ruta).size);await fs.promises.truncate(ruta,a.recibidos);}
  this.guardar();return this.ack(a);
 });}
 ack(a){return {id:a.id,offset:a.recibidos,bytes:a.bytes,completo:a.completo,verificado:a.completo,sha256:a.completo?a.sha256:null};}
 bloque(id,offset,bytes){return this.exclusiva(async()=>{
  const a=this.buscar(id);if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>BLOQUE||!Number.isSafeInteger(offset)||offset<0||offset+bytes.length>a.bytes)throw Error('Bloque inválido.');
  if(offset<a.recibidos){if(offset+bytes.length>a.recibidos)throw Error('Bloque solapado; consulta el offset.');const fd=await fs.promises.open(this.ruta(a,!a.completo),'r');try{const previo=Buffer.alloc(bytes.length);await fd.read(previo,0,previo.length,offset);if(!previo.equals(bytes))throw Error('El bloque repetido difiere.');}finally{await fd.close();}return this.ack(a);}
  if(a.completo||offset!==a.recibidos)throw Error('Offset incorrecto; consulta el ACK.');
  const sincronizar=!a.importado||offset+bytes.length===a.bytes||offset+bytes.length-(a.persistido??0)>=SINCRONIZAR;
  const fd=await fs.promises.open(this.ruta(a,true),'r+');try{let escrito=0;while(escrito<bytes.length){const r=await fd.write(bytes,escrito,bytes.length-escrito,offset+escrito);if(!r.bytesWritten)throw Error('No se pudo escribir el video.');escrito+=r.bytesWritten;}if(sincronizar)await fd.sync();}finally{await fd.close();}
  a.recibidos+=bytes.length;this.muestras.set(id,{desde:this.muestras.get(id)?.desde??this.ahora(),base:this.muestras.get(id)?.base??offset});if(sincronizar){a.persistido=a.recibidos;this.guardar();}return this.ack(a);
 });}
 confirmar(id){return this.exclusiva(async()=>{
  const a=this.buscar(id);if(a.completo){this.nombrar(a);this.guardar();return this.ack(a);}
  if(a.recibidos!==a.bytes||fs.statSync(this.ruta(a,true)).size!==a.bytes)throw Error('Faltan bloques del video.');
  const hash=await sha256(this.ruta(a,true));if(a.importado)a.sha256=hash;
  if(hash!==a.sha256){a.recibidos=0;await fs.promises.truncate(this.ruta(a,true),0);this.guardar();throw Error('SHA-256 distinto: vuelve a enviar el video desde el byte 0.');}
  await fs.promises.rename(this.ruta(a,true),this.ruta(a));a.completo=true;this.guardar();this.nombrar(a);this.guardar();return this.ack(a);
 });}
 async importar(d){
  if(!/\.(mov|mp4|m4v|mkv)$/i.test(d.nombre||'')||!Number.isFinite(d.modificado))throw Error('Archivo de video inválido.');
  const huella=createHash('sha256').update(JSON.stringify([d.nombre,d.bytes,d.modificado])).digest('hex');
  const ack=await this.anunciar({...d,fixture:this.fixture,sha256:huella});
  return this.exclusiva(async()=>{const a=this.buscar(ack.id);a.importado=true;a.ultimo_del_periodo=!!d.ultimo_del_periodo;this.guardar();return this.ack(a);});
 }
 lista(){return this.datos.archivos.map(a=>{const m=this.muestras.get(a.id),seg=m?Math.max(.001,(this.ahora()-m.desde)/1000):0,bps=m?(a.recibidos-m.base)/seg:0;return {...a,mb_s:bps/1024**2,minutos_restantes:bps?(a.bytes-a.recibidos)/bps/60:null};});}
}

// El receptor mantiene el mismo túnel USB; esta app sólo consulta su HTTP de loopback.
export async function copiarAnuncioDeReceptor(puerto,d,transferencias,{fetchFn=fetch,esperar=async()=>{},alConfirmar=async()=>{}}={}){
 if(!Number.isInteger(puerto)||puerto<8090||puerto>8098)throw Error('Puerto de cámara inválido.');
 const base=`http://127.0.0.1:${puerto}`;
 const peticion=async(ruta,opciones={})=>{const r=await fetchFn(base+ruta,{...opciones,redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Receptor '+puerto+': '+(r.status===404?'falta implementar el contrato TRANSFERENCIA.md':'HTTP '+r.status));return r;};
  if(!/^[A-Za-z0-9_-]{1,150}$/.test(d.id||''))throw Error('ID del receptor inválido.');
  await esperar();let ack=await transferencias.anunciar(d);
  while(ack.offset<ack.bytes){await esperar();const fin=Math.min(ack.bytes,ack.offset+BLOQUE)-1;
   const r=await peticion('/grabaciones/'+d.id,{headers:{Range:`bytes=${ack.offset}-${fin}`}});
   if(r.status!==206||r.headers.get('content-range')!==`bytes ${ack.offset}-${fin}/${ack.bytes}`)throw Error('El receptor no confirmó el rango.');
   const partes=[];let n=0;for await(const b of r.body){n+=b.length;if(n>fin-ack.offset+1)throw Error('El receptor excedió el bloque.');partes.push(Buffer.from(b));}
   if(n!==fin-ack.offset+1)throw Error('Bloque incompleto.');ack=await transferencias.bloque(ack.id,ack.offset,Buffer.concat(partes));
  }
  ack=await transferencias.confirmar(ack.id);
  // Importar el clip en la biblioteca antes del ACK: un cierre entre ambos pasos se reconcilia.
  await alConfirmar(transferencias.buscar(ack.id),ack);
  const acuse=d.clip?{...ack,clip_revision:d.clip.revision??1}:ack;
  await peticion('/grabaciones/'+d.id+'/copiado',{method:'POST',headers:{...cabecerasControl(),'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(acuse)});
  return ack;
}
export async function recibirDeReceptor(puerto,transferencias,{fetchFn=fetch,esperar=async()=>{}}={}){
 if(!Number.isInteger(puerto)||puerto<8090||puerto>8098)throw Error('Puerto de cámara inválido.');
 const r=await fetchFn(`http://127.0.0.1:${puerto}/grabaciones`,{redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!r.ok)throw Error('Receptor '+puerto+': '+(r.status===404?'falta implementar el contrato TRANSFERENCIA.md':'HTTP '+r.status));
 const lista=await r.json();if(!Array.isArray(lista))throw Error('Lista de grabaciones inválida.');
 // Los clips tienen su receptor prioritario; nunca se mezclan con las partes de 1T/2T.
 for(const d of lista.filter(d=>!d.clip&&String(d.fixture)===transferencias.fixture)){
  await copiarAnuncioDeReceptor(puerto,d,transferencias,{fetchFn,esperar});
 }
 return transferencias.lista();
}
