import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {sesionEnHilo} from './sesion_hilo.mjs';
import {clasesDe,crearDetector} from './detector.mjs';
import sharp from 'sharp';
import {crearSeguidor,SeguidorPredictivo} from './prediccion.mjs';
import {elegirCamara,ejecutarInferencias,LatenciaOrden} from './flujo_live.mjs';
import {FuenteMJPEG} from './fuente_mjpeg.mjs';
import {Publicador,paquete} from './publicar.mjs';
const dormir=ms=>new Promise(r=>setTimeout(r,ms));
const abrir=async s=>{s.listen(0,'127.0.0.1');await once(s,'listening');return 'http://127.0.0.1:'+s.address().port;};
const cerrar=async s=>{s.closeAllConnections();await new Promise(r=>s.close(r));};
export async function runLiveTests(){let n=0;const ok=(v,m)=>{assert.ok(v,m);n++;};
 assert.deepEqual(clasesDe(['arbitro','arquero_a','arquero_b','balon','banca','espectador','jugador_a','jugador_b']).personas,[1,2,6,7]);n++;
 assert.deepEqual(clasesDe(['arbitro','arquero','balon','banca','espectador','jugador']).balon,[2]);n++;
 assert.throws(()=>clasesDe(null),/Falta clases.json/);n++;
 ok(await crearSeguidor({}) instanceof SeguidorPredictivo,'el director usa prediccion por defecto');
 // ONNX minimo real: valida el protocolo del hilo sin cargar pesos ni usar GPU.
 const ruta=resolve('prueba-hilo-'+process.pid+'.onnx');
 await fs.writeFile(ruta,Buffer.from('CAg6PAoQCgF4EgF5IghJZGVudGl0eRIGcHJ1ZWJhWg8KAXgSCgoICAESBAoCCAJiDwoBeRIKCggIARIECgIIAkIECgAQEQ==','base64'));
 let sesion;try{sesion=await sesionEnHilo(ruta,{proveedor:'cpu',hilos:1});
  const salida=await sesion.session.run({x:{type:'float32',data:new Float32Array([3,7]),dims:[2]}});
  assert.deepEqual([...salida.y.data],[3,7]);n++;ok(sesion.proveedor==='cpu','el hilo respeta proveedor CPU');
 }finally{await sesion?.session.release();await fs.unlink(ruta);}
 const carpeta=resolve('prueba-detector-'+process.pid);await fs.mkdir(carpeta,{recursive:true});let detector;
 try{
  await fs.writeFile(resolve(carpeta,'modelo.onnx'),Buffer.from('CAg6ngIKSBIEZGV0cyIIQ29uc3RhbnQqNgoFdmFsdWUqKggBCAIIBBABSiAAAAA/zczMPs3MTD3NzEw9AAAAP5qZGT/NzMw9zcxMPqABBApqEgZsYWJlbHMiCENvbnN0YW50KlYKBXZhbHVlKkoIAQgCCAgQAUpAAAAgwQAAIMEAACDBAAAgQQAAIMEAACDBAAAgwQAAIMEAACDBAAAgwQAAIMEAACDBAAAgwQAAIMEAACBBAAAgwaABBBIPZGV0ZWN0b3JfcHJ1ZWJhWhsKAXgSFgoUCAESEAoCCAEKAggDCgIIIAoCCCBiGgoEZGV0cxISChAIARIMCgIIAQoCCAIKAggEYhwKBmxhYmVscxISChAIARIMCgIIAQoCCAIKAggIQgQKABAR','base64'));
  await fs.writeFile(resolve(carpeta,'clases.json'),JSON.stringify(['arbitro','arquero_a','arquero_b','balon','banca','espectador','jugador_a','jugador_b']));
  detector=await crearDetector({ruta:resolve(carpeta,'modelo.onnx'),proveedor:'cpu',hilos:1});
  const jpeg=await sharp({create:{width:90,height:160,channels:3,background:'#333'}}).jpeg().toBuffer();
  const preparado=await detector.preparar(jpeg);assert.deepEqual(preparado.tensor.dims,[1,3,32,32]);n++;
  const d=await detector.inferir(preparado);ok(d.players.length===1&&d.balls.length===1,'decodifica jugador_a (indice 6) y balon');
  ok(Math.abs(d.players[0].y-.7)<.001,'personas usan los pies');
  ok(Math.abs(d.balls[0].x-.5)<.001&&d.balls[0].w>.1,'deshace los bordes negros en imagen vertical');
 }finally{await detector?.session.release();await fs.unlink(resolve(carpeta,'modelo.onnx'));await fs.unlink(resolve(carpeta,'clases.json'));await fs.rmdir(carpeta);}
 const c=id=>({id,latest:{n:1,time:1},lastUsed:-1,ultimaDeteccion:1});
 const g=c('gimbal'),a=c('izquierda'),b=c('derecha');
 ok(elegirCamara([a,b,g],g,1.1)===g,'prioridad al gimbal con fijas vigentes');
 a.ultimaDeteccion=0;b.ultimaDeteccion=.1;
 ok(elegirCamara([a,b,g],g,1.1)===a,'atender primero la fija mas vieja');
 ok(elegirCamara([a,b,g],g,1.1,{anterior:a})===g,'gimbal entre fijas vencidas');
 a.latest.time=0;b.latest.time=0;g.lastUsed=1;
 ok(elegirCamara([a,b,g],g,1.1)===null,'no repetir cuadros ni inferir imagenes viejas');
 g.latest.time=1;g.lastUsed=-1;a.latest.time=1;
 ok(elegirCamara([a,b],null,1.1)===a,'tambien funciona sin camara de gimbal');
 const lat=new LatenciaOrden();lat.observar({time:1});lat.registrar(1.05);lat.registrar(1.1);
 assert.deepEqual(lat.resumen(),{n:1,mediana_ms:50,p90_ms:50});n++;
 ok(lat.resumen().n===0,'latencia solo una vez por deteccion');
 // Flujo real con modelo falso: preparacion en paralelo, inferencia estrictamente serial.
 const cam={id:'g',latest:{n:1,time:performance.now()/1000,image:1},lastUsed:-1};let correr=true,activas=0,max=0,solapada=false,procesadas=0;
 const timer=setInterval(()=>{cam.latest={n:cam.latest.n+1,time:performance.now()/1000,image:cam.latest.n+1};},5);
 try{await ejecutarInferencias({det:{preparar:async image=>{if(activas)solapada=true;await dormir(2);return image;},inferir:async()=>{activas++;max=Math.max(max,activas);await dormir(25);activas--;return {balls:[],players:[],msInferencia:25};}},camaras:[cam],gimbal:cam,cfg:{maxAge:.65,maxFrameAge:.65},seguir:()=>correr,procesar:async()=>{if(++procesadas===5)correr=false;}});
 }finally{correr=false;clearInterval(timer);}
 ok(max===1&&procesadas===5,'una sola inferencia activa para todas las camaras');ok(solapada,'preparar mientras infiere');
 // MJPEG fragmentado, sin consumir cuadros intermedios, y desconexion con reconexion.
 let conexion=0;const jpg=Buffer.from([255,216,1,2,3,255,217]);
 const receptor=http.createServer((q,r)=>{conexion++;r.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=cuadro'});
  const parte=Buffer.concat([Buffer.from('--cuadro\r\nContent-Type: image/jpeg\r\nContent-Length: '+jpg.length+'\r\n\r\n'),jpg,Buffer.from('\r\n')]);
  r.write(parte.subarray(0,17));setTimeout(()=>{if(!r.destroyed){r.write(parte.subarray(17));if(conexion===1)r.end();}},5);
 });const base=await abrir(receptor),fuente=new FuenteMJPEG(base);
 try{const f=await fuente.siguiente(0);assert.deepEqual(f.jpeg,jpg);n++;ok(f.epoch>0&&f.t>0&&f.n===1,'MJPEG conserva reloj y numero');
  const siguiente=await fuente.siguiente(f.n,2000);ok(siguiente.n>f.n&&conexion===2,'reconexion sin repetir cuadro');
  const espera=fuente.siguiente(siguiente.n);fuente.cerrar();await assert.rejects(espera,/cerrada/);n++;
 }finally{fuente.cerrar();await cerrar(receptor);}
 const pub=new Publicador(),servidor=http.createServer((q,r)=>{if(!pub.atender(q,r)){r.writeHead(404);r.end();}}),url=await abrir(servidor);
 try{ok(await (await fetch(url+'/detecciones')).json()===null,'sin detecciones devuelve null');
  const p=paquete({camara:'g',f:{t:1,epoch:123,n:7},d:{msInferencia:12,balls:[{box:[.1,.2,.3,.4],conf:.91}],players:[]},ahora:1.04});pub.publicar(p);pub.publicar({...p,camara:'fija'});
  const guardado=await (await fetch(url+'/detecciones?camara=g')).json();assert.deepEqual(guardado,p);n++;
  ok(p.v===1&&p.edad_ms===40&&p.n===7&&p.t_cuadro===123,'contrato v1 y edad de cuadro');
  const abort=new AbortController();const sse=await fetch(url+'/detecciones/stream?camara=g',{signal:abort.signal});
  const lector=sse.body.getReader(),texto=new TextDecoder().decode((await lector.read()).value);ok(texto.includes('"camara":"g"'),'SSE entrega paquete de la camara al conectar');abort.abort();
  ok((await fetch(url+'/detecciones/inexistente')).status===404,'rutas exactas');
 }finally{pub.cerrar();await cerrar(servidor);}
 return n;
}
