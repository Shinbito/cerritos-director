// Recepción por bloques. Los nombres del teléfono nunca se usan como rutas.
import fs from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {Writable} from 'node:stream';
export const BLOQUE=4*1024*1024;
export function guardarJSON(ruta,datos){fs.mkdirSync(resolve(ruta,'..'),{recursive:true});const tmp=ruta+'.tmp';const fd=fs.openSync(tmp,'w',0o600);try{fs.writeFileSync(fd,JSON.stringify(datos,null,2));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,ruta);}
export async function sha256(ruta){const hash=createHash('sha256');await pipeline(fs.createReadStream(ruta),new Writable({write(b,e,cb){hash.update(b);cb();}}));return hash.digest('hex');}
export class Transferencias {
 constructor(dir,fixture,{ahora=Date.now}={}){
  this.dir=resolve(dir);this.fixture=String(fixture);this.ahora=ahora;this.cola=Promise.resolve();this.muestras=new Map();
  this.indice=resolve(this.dir,'.cerritos/transferencias.json');
  this.datos=fs.existsSync(this.indice)?JSON.parse(fs.readFileSync(this.indice,'utf8')):{archivos:[]};
  if(!Array.isArray(this.datos.archivos))throw Error('Índice de transferencias inválido.');
 }
 exclusiva(fn){const p=this.cola.then(fn);this.cola=p.catch(()=>{});return p;}
 ruta(a,parcial=false){return resolve(this.dir,'partido',a.id+(parcial?'.parcial':'.mp4'));}
 guardar(){guardarJSON(this.indice,this.datos);}
 buscar(id){const a=this.datos.archivos.find(a=>a.id===id);if(!a)throw Error('Transferencia desconocida.');return a;}
 anunciar(d){return this.exclusiva(async()=>{
  if(String(d.fixture)!==this.fixture||![1,2].includes(d.periodo)||!Number.isSafeInteger(d.bytes)||d.bytes<=0||d.bytes>64*1024**3||!/^\w[\w .()-]{0,160}$/.test(d.camara||'')||!/^[a-f0-9]{64}$/i.test(d.sha256||'')||!Number.isInteger(d.segmento??1)||(d.segmento??1)<1)throw Error('Anuncio de video inválido.');
  const hash=d.sha256.toLowerCase(),id=createHash('sha256').update([this.fixture,d.camara,d.periodo,d.segmento??1,hash].join('|')).digest('hex');
  let a=this.datos.archivos.find(a=>a.id===id);
  if(!a){a={id,nombre:String(d.nombre||'Video').slice(0,200),bytes:d.bytes,sha256:hash,fixture:this.fixture,periodo:d.periodo,camara:d.camara,segmento:d.segmento??1,recibidos:0,completo:false};this.datos.archivos.push(a);}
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
  const fd=await fs.promises.open(this.ruta(a,true),'r+');try{let escrito=0;while(escrito<bytes.length){const r=await fd.write(bytes,escrito,bytes.length-escrito,offset+escrito);if(!r.bytesWritten)throw Error('No se pudo escribir el video.');escrito+=r.bytesWritten;}await fd.sync();}finally{await fd.close();}
  a.recibidos+=bytes.length;this.muestras.set(id,{desde:this.muestras.get(id)?.desde??this.ahora(),base:this.muestras.get(id)?.base??offset});this.guardar();return this.ack(a);
 });}
 confirmar(id){return this.exclusiva(async()=>{
  const a=this.buscar(id);if(a.completo)return this.ack(a);
  if(a.recibidos!==a.bytes||fs.statSync(this.ruta(a,true)).size!==a.bytes)throw Error('Faltan bloques del video.');
  if(await sha256(this.ruta(a,true))!==a.sha256){a.recibidos=0;await fs.promises.truncate(this.ruta(a,true),0);this.guardar();throw Error('SHA-256 distinto: vuelve a enviar el video desde el byte 0.');}
  await fs.promises.rename(this.ruta(a,true),this.ruta(a));a.completo=true;this.guardar();return this.ack(a);
 });}
 lista(){return this.datos.archivos.map(a=>{const m=this.muestras.get(a.id),seg=m?Math.max(.001,(this.ahora()-m.desde)/1000):0,bps=m?(a.recibidos-m.base)/seg:0;return {...a,mb_s:bps/1024**2,minutos_restantes:bps?(a.bytes-a.recibidos)/bps/60:null};});}
}

// El receptor mantiene el mismo túnel USB; esta app sólo consulta su HTTP de loopback.
export async function recibirDeReceptor(puerto,transferencias,{fetchFn=fetch,esperar=async()=>{}}={}){
 if(!Number.isInteger(puerto)||puerto<8090||puerto>8098)throw Error('Puerto de cámara inválido.');
 const base=`http://127.0.0.1:${puerto}`;
 const peticion=async(ruta,opciones={})=>{const r=await fetchFn(base+ruta,{...opciones,redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Receptor '+puerto+': '+(r.status===404?'falta implementar el contrato TRANSFERENCIA.md':'HTTP '+r.status));return r;};
 const lista=await(await peticion('/grabaciones')).json();
 if(!Array.isArray(lista))throw Error('Lista de grabaciones inválida.');
 for(const d of lista.filter(d=>String(d.fixture)===transferencias.fixture)){
  if(!/^[A-Za-z0-9_-]{1,150}$/.test(d.id||''))throw Error('ID del receptor inválido.');
  await esperar();let ack=await transferencias.anunciar(d);
  while(ack.offset<ack.bytes){await esperar();const fin=Math.min(ack.bytes,ack.offset+BLOQUE)-1;
   const r=await peticion('/grabaciones/'+d.id,{headers:{Range:`bytes=${ack.offset}-${fin}`}});
   if(r.status!==206||r.headers.get('content-range')!==`bytes ${ack.offset}-${fin}/${ack.bytes}`)throw Error('El receptor no confirmó el rango.');
   const partes=[];let n=0;for await(const b of r.body){n+=b.length;if(n>fin-ack.offset+1)throw Error('El receptor excedió el bloque.');partes.push(Buffer.from(b));}
   if(n!==fin-ack.offset+1)throw Error('Bloque incompleto.');ack=await transferencias.bloque(ack.id,ack.offset,Buffer.concat(partes));
  }
  ack=await transferencias.confirmar(ack.id);
  await peticion('/grabaciones/'+d.id+'/copiado',{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(ack)});
 }
 return transferencias.lista();
}
