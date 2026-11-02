import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {crearVivo} from './vivo.mjs';
test('vista: proxy MJPEG transmite sin recomprimir y rechaza puertos ajenos',async()=>{
 const camara=http.createServer((q,r)=>{assert.equal(q.url,'/stream.mjpg');r.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=cuadro'});r.end('--cuadro\r\nContent-Type: image/jpeg\r\n\r\nJPEG-DE-PRUEBA');});await new Promise(r=>camara.listen(0,'127.0.0.1',r));const puerto=camara.address().port;
 const vivo=crearVivo({puertos:()=>[puerto],tomar:async()=>({})}),servidor=http.createServer((q,r)=>vivo.atender(q,r));await new Promise(r=>servidor.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+servidor.address().port;
 try{const r=await fetch(base+'/vivo/camara/'+puerto);assert.match(r.headers.get('content-type'),/multipart/);assert.ok((await r.text()).includes('JPEG-DE-PRUEBA'));assert.equal((await fetch(base+'/vivo/camara/1')).status,404);}finally{vivo.cerrar();await Promise.all([new Promise(r=>servidor.close(r)),new Promise(r=>camara.close(r))]);}
});
test('vista: SSE lleva solo metadatos JSON con timestamp de envio',async()=>{
 const vivo=crearVivo({puertos:()=>[],tomar:async()=>({director:{camaras:[{id:'iphone1',balon:{x:.5,y:.5}}]},gimbal:null})}),servidor=http.createServer((q,r)=>vivo.atender(q,r));await new Promise(r=>servidor.listen(0,'127.0.0.1',r));const a=new AbortController();
 try{const r=await fetch('http://127.0.0.1:'+servidor.address().port+'/vivo/eventos',{signal:a.signal});assert.match(r.headers.get('content-type'),/event-stream/);let texto='';for await(const b of r.body){texto+=Buffer.from(b);if(texto.includes('data: ')){const d=JSON.parse(texto.split('data: ')[1].split('\n\n')[0]);assert.equal(d.director.camaras[0].id,'iphone1');assert.ok(Number.isFinite(d.enviado_ms));assert.ok(!texto.includes('base64'));break;}}}finally{a.abort();vivo.cerrar();await new Promise(r=>servidor.close(r));}
});
