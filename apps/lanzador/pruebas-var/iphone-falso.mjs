// iPhone FALSO para probar el VAR de punta a punta sin teléfono (lo usa probar-var.mjs).
// Habla CCAM v1 por TCP como Cerritos Cámara (cabecera de 24 bytes + JPEG, ACK de 4 bytes, órdenes 0xC0DE0001 grabar y
// 0xC0DE0002 detener), para que el receptor REAL (recibir_iphone.py --directo) lo trate como un iPhone por USB.
// Cada cuadro lleva su número en una tira de barras blancas/negras (16 bits + paridad): así, de un clip ya recortado y
// recomprimido se puede leer qué cuadros contiene y, con la hora en que salió cada uno, qué instante real cubre.
import net from 'node:net';import {createRequire} from 'node:module';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const AQUI=dirname(fileURLToPath(import.meta.url));
const sharp=createRequire(resolve(AQUI,'../../gimbal-director/live/package.json'))('sharp');
export const ANCHO=640,ALTO=360,BANDAS=20,PASO=ANCHO/BANDAS;
// bandas: 0 blanca, 1 negra (marcas), 2..17 = número (bit alto primero), 18 = paridad, 19 = blanca
export function bitsDe(n){const b=[1,0];let p=0;for(let i=15;i>=0;i--){const v=(n>>i)&1;b.push(v);p^=v;}b.push(p,1);return b;}
export function leerFila(fila){ // fila: ANCHO bytes de gris. Devuelve el número o null si la tira no es válida.
 const b=[];for(let i=0;i<BANDAS;i++){let s=0;for(let x=i*PASO+12;x<i*PASO+20;x++)s+=fila[x];b.push(s/8>128?1:0);}
 if(b[0]!==1||b[1]!==0||b[19]!==1)return null;let n=0,p=0;for(let i=2;i<18;i++){n=n*2+b[i];p^=b[i];}return p===b[18]?n:null;}
// La tira va en el tercio central; arriba y abajo hay ruido que cambia en cada cuadro, para que el video pese como uno
// real (varios Mb/s): con una imagen lisa ffmpeg casi no escribe a disco y la prueba mediría un atraso que no existe.
import {randomFillSync} from 'node:crypto';
const RUIDOS=Array.from({length:6},()=>randomFillSync(Buffer.alloc(ANCHO*ALTO)));
async function cuadro(n){const fila=Buffer.alloc(ANCHO),b=bitsDe(n&0xffff);for(let i=0;i<BANDAS;i++)fila.fill(b[i]?255:0,i*PASO,(i+1)*PASO);
 const img=Buffer.from(RUIDOS[n%RUIDOS.length]);for(let y=ALTO/3;y<2*ALTO/3;y++)fila.copy(img,y*ANCHO);
 return sharp(img,{raw:{width:ANCHO,height:ALTO,channels:1}}).jpeg({quality:85}).toBuffer();}
const ORDENES=new Map([[0xC0DE0001,0],[0xC0DE0002,0],[0xC0DE0003,8],[0xC0DE0004,4],[0xC0DE0005,4],[0xC0DE0006,4],[0xC0DE0007,4]]);
// puerto: el "2345" de este iPhone. ignorarDetener: nunca confirma la pausa (falla a simular). demoraOrdenMs: lo que tarda en obedecer.
export function crearIphoneFalso({puerto,fps=30,ignorarDetener=false,demoraOrdenMs=150}={}){
 const e={puerto,fps,grabando:false,ordenes:[],emitido:[],n:0,ignorarDetener,demoraOrdenMs,congelado:false,conexiones:0};
 const servidor=net.createServer(s=>{e.conexiones++;s.setNoDelay(true);let vivos=true,enVuelo=0,seq=0,pend=Buffer.alloc(0),saltar=0,ocupado=false;
  s.on('error',()=>{});s.on('close',()=>{vivos=false;});
  s.on('data',d=>{pend=Buffer.concat([pend,d]);
   while(true){if(saltar){const k=Math.min(saltar,pend.length);pend=pend.subarray(k);saltar-=k;if(saltar)return;}
    if(pend.length<4)return;const w=pend.readUInt32BE(0);pend=pend.subarray(4);
    if(ORDENES.has(w)){saltar=ORDENES.get(w);
     if(w===0xC0DE0001||w===0xC0DE0002){const grabar=w===0xC0DE0001;e.ordenes.push({orden:grabar?'grabar':'detener',t:Date.now()});
      if(grabar||!e.ignorarDetener)setTimeout(()=>{e.grabando=grabar;},e.demoraOrdenMs);}}
    else enVuelo=Math.max(0,enVuelo-1);}});
  const t0=Date.now(),n0=e.n;
  const tic=async()=>{if(!vivos)return;const debe=n0+Math.floor((Date.now()-t0)*fps/1000);
   if(!e.congelado&&!ocupado&&enVuelo<3&&e.n<=debe){ocupado=true;try{const n=e.n=Math.max(e.n,debe),jpeg=await cuadro(n),cab=Buffer.alloc(24);
     cab.write('CCAM',0,'latin1');cab.writeUInt8(1,4);cab.writeUInt8(e.grabando?1:0,5);cab.writeUInt16BE(24,6);cab.writeUInt32BE(jpeg.length,8);cab.writeUInt32BE(++seq,12);cab.writeBigUInt64BE(BigInt(Date.now()),16);
     if(vivos){e.emitido[n]=Date.now();s.write(Buffer.concat([cab,jpeg]));enVuelo++;e.n=n+1;}}catch{}finally{ocupado=false;}}
   setTimeout(tic,Math.max(2,1000/fps/2));};
  tic();});
 return new Promise((ok,fallo)=>{servidor.once('error',fallo);servidor.listen(puerto,'127.0.0.1',()=>ok({estado:e,cerrar:()=>new Promise(r=>{servidor.close(()=>r());servidor.closeAllConnections?.();})}));});
}
// Canal de archivos del iPhone (puerto 2346 real; 23461 con --directo): contexto del partido y lista de grabaciones.
// Guarda cada contexto recibido para revisar el contrato (p. ej. que la pausa del VAR NO cierre el periodo).
export function crearTransferenciaFalsa({puerto=23461}={}){
 const contextos=[];
 const servidor=net.createServer(s=>{let b=Buffer.alloc(0);s.on('error',()=>{});
  s.on('data',d=>{b=Buffer.concat([b,d]);const i=b.indexOf('\r\n\r\n');if(i<0)return;const cab=b.subarray(0,i).toString('latin1'),largo=Number(/content-length:\s*(\d+)/i.exec(cab)?.[1]||0);
   if(b.length<i+4+largo)return;const [metodo,ruta]=cab.split('\r\n')[0].split(' '),cuerpo=b.subarray(i+4,i+4+largo).toString('utf8');
   let codigo=200,res='{"ok":true}';
   if(metodo==='POST'&&ruta==='/contexto'){try{contextos.push({t:Date.now(),...JSON.parse(cuerpo)});}catch{codigo=400;res='{"ok":false}';}}
   else if(metodo==='GET'&&ruta.startsWith('/grabaciones'))res='[]';
   else if(metodo==='GET'&&ruta.startsWith('/transferencia/estado'))res='{}';
   else{codigo=404;res='{"ok":false,"error":"ruta desconocida"}';}
   s.end(`HTTP/1.1 ${codigo} ${codigo===200?'OK':'Error'}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(res)}\r\nConnection: close\r\n\r\n${res}`);});});
 return new Promise((ok,fallo)=>{servidor.once('error',fallo);servidor.listen(puerto,'127.0.0.1',()=>ok({contextos,cerrar:()=>new Promise(r=>{servidor.close(()=>r());servidor.closeAllConnections?.();})}));});
}
