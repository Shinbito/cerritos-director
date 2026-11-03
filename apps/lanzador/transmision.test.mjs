import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {AvisoTransmision} from './transmision.mjs';import {Liga} from './liga.mjs';
const esperar=a=>a.cola.then(()=>{});
test('aviso de transmision: solo cambios, termina el anterior y nunca lanza',async()=>{
 const enviados=[],logs=[];let fallar=false;
 const a=new AvisoTransmision({enviar:async b=>{enviados.push(b);if(fallar)throw Error('HTTP 404');},log:t=>logs.push(t)});
 assert.deepEqual(a.paso({partido_id:900,en_vivo:false}),[]);           // sin transmision previa: nada
 assert.deepEqual(a.paso({partido_id:'demo-cerritos',en_vivo:true}),[]); // partido demo: nunca
 a.paso({partido_id:900,en_vivo:true,url_youtube:'https://youtu.be/x'});a.paso({partido_id:900,en_vivo:true});
 a.paso({partido_id:901,en_vivo:true});fallar=true;a.paso({partido_id:901,en_vivo:false});await esperar(a);
 assert.deepEqual(enviados,[{partido_id:900,en_vivo:true,url_youtube:'https://youtu.be/x'},{partido_id:900,en_vivo:false},{partido_id:901,en_vivo:true},{partido_id:901,en_vivo:false}]);
 assert.match(logs.at(-1),/se sigue sin él.*404/);
});
test('liga: POST transmision/estado con Bearer admin; 404 sin JSON no rompe',async()=>{
 const pedidos=[];let estado=200;
 const srv=http.createServer(async(q,r)=>{let b='';for await(const c of q)b+=c;pedidos.push({url:q.url,metodo:q.method,auth:q.headers.authorization,body:b});
  if(q.url==='/api/app/yo'){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({usuario:{email:'a@b.cl',admin:true}}));}
  if(estado===404){r.writeHead(404,{'Content-Type':'text/html'});return r.end('<h1>Not found</h1>');}
  r.writeHead(200,{'Content-Type':'application/json'});r.end('{"ok":true}');});
 await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));const puerto=srv.address().port;
 const liga=new Liga({mock:false,fetchFn:(url,op)=>{const u=new URL(url);return fetch(`http://127.0.0.1:${puerto}${u.pathname}${u.search}`,op);}});
 try{
  await liga.aceptarSesion({access_token:'tok-admin',refresh_token:'r',expires_in:3600});
  assert.deepEqual(await liga.transmisionEstado({partido_id:900,en_vivo:true}),{ok:true});
  const p=pedidos.at(-1);assert.equal(p.url,'/api/app/transmision/estado');assert.equal(p.metodo,'POST');assert.equal(p.auth,'Bearer tok-admin');assert.deepEqual(JSON.parse(p.body),{partido_id:900,en_vivo:true});
  estado=404;const logs=[];const a=new AvisoTransmision({enviar:b=>liga.transmisionEstado(b),log:t=>logs.push(t)});
  a.paso({partido_id:900,en_vivo:true});await esperar(a);
  assert.match(logs[0],/HTTP 404/);
 }finally{srv.close();}
});
test('liga simulada no envia nada',async()=>{assert.deepEqual(await new Liga({mock:true,fetchFn:()=>{throw Error('no debe llamar');}}).transmisionEstado({partido_id:1,en_vivo:true}),{simulado:true});});
