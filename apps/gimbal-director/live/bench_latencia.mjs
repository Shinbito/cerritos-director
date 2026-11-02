// Prueba del director completo, con ONNX real en CPU y receptores/OBS/puente simulados.
// No mide el retraso fisico del iPhone ni del motor. No conecta al OBS o gimbal del usuario.
// node bench_latencia.mjs --modelo v3 --resolucion 384 --duracion 10 --json bench-resultados/latencia.json
import fs from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import http from 'node:http';
import net from 'node:net';
import {WebSocketServer} from 'ws';
import sharp from 'sharp';
const argumentos=process.argv.slice(),here=dirname(fileURLToPath(import.meta.url)),arg=(n,d)=>{const i=argumentos.indexOf(n);return i>0?argumentos[i+1]:d;};
const dormir=ms=>new Promise(r=>setTimeout(r,ms)),duracion=+arg('--duracion',10);
const jpeg=arg('--imagen')?await fs.readFile(arg('--imagen')):await sharp({create:{width:960,height:540,channels:3,background:'#38753a'}}).jpeg().toBuffer();
const resultados=[];
for(const entrada of ['obs','mjpeg']){
 const sockets=new Set();let ordenes=0,pendiente=null;const latencias=[],reportes=[],paquetes=new Set(),horasOrden=[];
 const receptor=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=cuadro'});
  const enviar=()=>r.write(Buffer.concat([Buffer.from('--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: '+jpeg.length+'\r\n\r\n'),jpeg,Buffer.from('\r\n')]));
  enviar();const id=setInterval(enviar,1000/30);r.on('close',()=>clearInterval(id));
 });receptor.listen(0,'127.0.0.1');await once(receptor,'listening');
 const wss=new WebSocketServer({host:'127.0.0.1',port:0});await once(wss,'listening');
 wss.on('connection',ws=>{ws.send(JSON.stringify({op:0,d:{rpcVersion:1}}));ws.on('message',raw=>{const m=JSON.parse(raw);
  if(m.op===1)return ws.send(JSON.stringify({op:2,d:{negotiatedRpcVersion:1}}));if(m.op!==6)return;
  const {requestType,requestId}=m.d;const data=requestType==='GetSourceScreenshot'?{imageData:'data:image/jpeg;base64,'+Buffer.concat([jpeg,Buffer.from(String(Date.now()))]).toString('base64')}:{currentProgramSceneName:'Central'};
  setTimeout(()=>{if(ws.readyState===1)ws.send(JSON.stringify({op:7,d:{requestId,requestStatus:{result:true},responseData:data}}));},requestType==='GetSourceScreenshot'?+arg('--retardo-obs',0):0);
 });});
 const puente=net.createServer(c=>{sockets.add(c);c.on('close',()=>sockets.delete(c));let texto='';c.on('data',b=>{texto+=b;let k;while((k=texto.indexOf('\n'))>=0){JSON.parse(texto.slice(0,k));texto=texto.slice(k+1);ordenes++;horasOrden.push(Date.now());if(pendiente){latencias.push(Date.now()-pendiente.t_cuadro);pendiente=null;}}});});
 puente.listen(0,'127.0.0.1');await once(puente,'listening');
 const reserva=net.createServer();reserva.listen(0,'127.0.0.1');await once(reserva,'listening');const puerto=reserva.address().port;await new Promise(r=>reserva.close(r));
 const config={obsUrl:'ws://127.0.0.1:'+wss.address().port,modelo:arg('--modelo','v3'),resolucion:+arg('--resolucion',384),proveedor:'cpu',hiloInferencia:!argumentos.includes('--sin-hilo'),hilos:2,concurrenciaSharp:1,captureWidth:960,captureIntervalMs:120,maxFrameAge:1.5,panelPuerto:puerto,puentePuerto:puente.address().port,director:{maxAge:1.5},cameras:['izquierda','derecha','central'].map(id=>({id,source:id,scene:id==='central'?'Central':id,gimbal:id==='central',...(entrada==='mjpeg'?{url:'http://127.0.0.1:'+receptor.address().port}:{})}))};
 const archivo=resolve(here,'bench-resultados',`config-latencia-${entrada}.json`);await fs.mkdir(dirname(archivo),{recursive:true});await fs.writeFile(archivo,JSON.stringify(config));
 const logOriginal=console.log;console.log=(...xs)=>{logOriginal(...xs);try{const j=JSON.parse(xs[0]);if(j.latencia_orden)reportes.push(j);}catch{}};
 process.argv=[process.execPath,'main.mjs','--config',archivo,'--gimbal'];let errorDirector=null;
 const director=import('./main.mjs?bench='+entrada).catch(e=>{errorDirector=e;});
 const abort=new AbortController();let lector;
 try{
  let respuesta;for(let i=0;i<300;i++){if(errorDirector)throw errorDirector;try{respuesta=await fetch(`http://127.0.0.1:${puerto}/detecciones/stream?camara=central`,{signal:AbortSignal.timeout(300)});break;}catch{}await dormir(100);}
  if(!respuesta)throw Error('Director no inicio');
  // Nueva conexion sin timeout para todo el periodo medido.
  await respuesta.body.cancel();const sse=await fetch(`http://127.0.0.1:${puerto}/detecciones/stream?camara=central`,{signal:abort.signal});lector=sse.body.getReader();
  const leer=(async()=>{let texto='';try{for(;;){const r=await lector.read();if(r.done)return;texto+=new TextDecoder().decode(r.value);let fin;while((fin=texto.indexOf('\n\n'))>=0){const linea=texto.slice(0,fin);texto=texto.slice(fin+2);if(linea.startsWith('data: ')){const p=JSON.parse(linea.slice(6));paquetes.add(p.n);pendiente=p;}}}}catch(e){if(e.name!=='AbortError')throw e;}})();
  await dormir(duracion*1000);abort.abort();await leer;
  const estado=await (await fetch(`http://127.0.0.1:${puerto}/estado`)).json();
  if(!latencias.length||!paquetes.size)throw Error('Sin detecciones u ordenes');latencias.sort((a,b)=>a-b);
  resultados.push({entrada,modelo:config.modelo,resolucion:config.resolucion,proveedor:'cpu',hilo_inferencia:config.hiloInferencia,duracion_s:duracion,retardo_obs_simulado_ms:+arg('--retardo-obs',0),detecciones_gimbal:paquetes.size,ordenes,ordenes_por_s:horasOrden.length>1?+((horasOrden.length-1)*1000/(horasOrden.at(-1)-horasOrden[0])).toFixed(1):0,latencia_cuadro_a_orden_ms:latencias[latencias.length>>1],p90_ms:latencias[Math.floor(latencias.length*.9)],muestras:latencias.length,reportes:reportes.map(r=>({latencia:r.latencia_orden,por_camara:r.detecciones_por_camara})),estado_gimbal:estado.gimbal});
  console.log(JSON.stringify(resultados.at(-1)));
 }finally{abort.abort();process.emit('SIGINT');await director;process.argv=argumentos;console.log=logOriginal;for(const s of sockets)s.destroy();await new Promise(r=>puente.close(r));for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));receptor.closeAllConnections();await new Promise(r=>receptor.close(r));await fs.unlink(archivo);}
}
if(arg('--json'))await fs.writeFile(resolve(here,arg('--json')),JSON.stringify(resultados,null,2));
