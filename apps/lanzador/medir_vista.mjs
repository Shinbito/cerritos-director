// Medicion local reproducible, sin camaras, OBS, GPU ni escrituras en la liga.
// Compara sondeo JPEG cada 300 ms con MJPEG a 30 fps, pasando por el proxy real.
import http from 'node:http';import fs from 'node:fs';import {crearVivo} from './vivo.mjs';
const jpeg=Buffer.from('/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAkAEADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAH/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCbgFQAAAAAAAAAAAAAAAAAAAAAB//Z','base64');
const pausa=ms=>new Promise(r=>setTimeout(r,ms)),DURACION=4000;
let captura=Date.now();const reloj=setInterval(()=>captura=Date.now(),1000/30);
const camara=http.createServer((q,r)=>{
 if(q.url==='/foto.jpg'){r.writeHead(200,{'Content-Type':'image/jpeg','X-Cerritos-Capturado-Ms':String(captura)});r.end(jpeg);return;}
 r.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=cuadro'});
 const emitir=()=>r.write(Buffer.concat([Buffer.from('--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: '+jpeg.length+'\r\nX-Cerritos-Capturado-Ms: '+captura+'\r\n\r\n'),jpeg,Buffer.from('\r\n')]));
 emitir();const t=setInterval(emitir,1000/30);r.on('close',()=>clearInterval(t));
});
await new Promise(r=>camara.listen(0,'127.0.0.1',r));const puerto=camara.address().port;
const vivo=crearVivo({puertos:()=>[puerto],tomar:async()=>({director:{camaras:[{id:'sintetica',edad:Date.now()-captura}]},gimbal:null})});
const servidor=http.createServer((q,r)=>vivo.atender(q,r));await new Promise(r=>servidor.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+servidor.address().port;
function resumen(a){const s=[...a].sort((a,b)=>a-b);return {media_ms:+(s.reduce((a,b)=>a+b,0)/s.length).toFixed(2),p95_ms:s[Math.min(s.length-1,Math.floor(s.length*.95))],muestras:s.length};}
function muestrear(){let mostrado=null,frames=0;const edades=[],llegadas=[];const inicio=Date.now();const t=setInterval(()=>{if(mostrado!==null)edades.push(Date.now()-mostrado);},10);return {cuadro:capturado=>{mostrado=capturado;frames++;llegadas.push(Date.now()-capturado);},fin:()=>{clearInterval(t);return {fps:+(frames*1000/(Date.now()-inicio)).toFixed(2),edad_cuadro_mostrado:resumen(edades),captura_a_llegada:resumen(llegadas)};}};}
try{
 const antes=muestrear(),hasta=Date.now()+DURACION;while(Date.now()<hasta){const r=await fetch('http://127.0.0.1:'+puerto+'/foto.jpg');await r.arrayBuffer();antes.cuadro(Number(r.headers.get('x-cerritos-capturado-ms')));await pausa(300);}const sondeo=antes.fin();
 const despues=muestrear(),abortar=new AbortController(),jsonLlegadas=[];let eventos=0,bytesJson=0;const inicio=Date.now();const t=setTimeout(()=>abortar.abort(),DURACION);
 const leer=async(path,procesar)=>{try{const r=await fetch(base+path,{signal:abortar.signal});for await(const b of r.body)procesar(Buffer.from(b).toString('latin1'));}catch(e){if(!abortar.signal.aborted)throw e;}};
 let pendienteVideo='',pendienteJson='';await Promise.all([
  leer('/vivo/camara/'+puerto,texto=>{pendienteVideo+=texto;const re=/X-Cerritos-Capturado-Ms: (\d+)\r\n/g;let m,fin=0;while((m=re.exec(pendienteVideo))){despues.cuadro(Number(m[1]));fin=re.lastIndex;}pendienteVideo=pendienteVideo.slice(fin).slice(-5000);}),
  leer('/vivo/eventos',texto=>{pendienteJson+=texto;let fin;while((fin=pendienteJson.indexOf('\n\n'))>=0){const bloque=pendienteJson.slice(0,fin);pendienteJson=pendienteJson.slice(fin+2);if(!bloque.startsWith('data: '))continue;const raw=bloque.slice(6),d=JSON.parse(raw);eventos++;bytesJson+=raw.length;jsonLlegadas.push(Date.now()-d.enviado_ms);}})
 ]);clearTimeout(t);const mjpeg=despues.fin();
 const resultado={fecha:new Date().toISOString(),entorno:'Node '+process.version+' / '+process.platform,fuente:'JPEG sintetico 64x36 a 30 fps; sin OBS, GPU ni decodificacion en navegador',duracion_por_ruta_ms:DURACION,antes_sondeo_300ms:sondeo,despues_mjpeg_proxy:mjpeg,sse:{eventos,fps:+(eventos*1000/(Date.now()-inicio)).toFixed(2),bytes_por_evento:+(bytesJson/eventos).toFixed(1),envio_a_llegada:resumen(jsonLlegadas)},limite:'Mide transporte y edad del ultimo cuadro recibido, no latencia fisica ni fps renderizados por un navegador.'};
 if(process.argv.includes('--guardar'))fs.writeFileSync(new URL('../../tareas/MEDICION_VISTA_DIRECTOR.json',import.meta.url),JSON.stringify(resultado,null,2)+'\n');console.log(JSON.stringify(resultado,null,2));
}finally{vivo.cerrar();clearInterval(reloj);servidor.closeAllConnections();camara.closeAllConnections();await Promise.all([new Promise(r=>servidor.close(r)),new Promise(r=>camara.close(r))]);}
