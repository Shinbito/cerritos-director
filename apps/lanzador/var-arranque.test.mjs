import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {ArranqueVar,receptorConVideo,estadoReceptor,ESPERAS_VAR,SANO_MS} from './var-arranque.mjs';
const RECHAZO={conectado:false,grabando:false,fps:0,estado:'reconectando: el iPhone rechazó la conexión (¿app cerrada?)'};

test('VAR: con el iPhone por USB pero sin video en el receptor NO se lanza, y el motivo se registra una sola vez',()=>{
 const logs=[];let t=0;const a=new ArranqueVar({log:m=>logs.push(m),ahora:()=>t});
 for(let i=0;i<20;i++){assert.equal(a.decidir('VAR iPhone 1',{...RECHAZO,estado:i%2?RECHAZO.estado:'reconectando: [WinError 10061] conexión denegada'}).lanzar,false);t+=5000;}
 assert.equal(logs.length,1,'un solo aviso en 100 s: '+logs.join(' | '));assert.match(logs[0],/no se arranca hasta que llegue video del iPhone \(reconectando: /);
 assert.equal(a.decidir('VAR iPhone 1',null).lanzar,false,'receptor que no responde');assert.equal(logs.length,1,'misma categoría: no se repite aunque cambie el texto');
 // Llega video: se lanza y queda anotado que volvió.
 assert.equal(a.decidir('VAR iPhone 1',{conectado:true,fps:30}).lanzar,true);a.lanzado('VAR iPhone 1');assert.match(logs.at(-1),/llega video/);
 assert.ok(receptorConVideo({conectado:false,fps:12}),'fps > 0 también cuenta');assert.ok(!receptorConVideo({}));
});

test('VAR: si ffmpeg muere se reintenta con espera creciente hasta 60 s, sin llenar el registro',()=>{
 const logs=[];let t=0;const a=new ArranqueVar({log:m=>logs.push(m),ahora:()=>t});const ok={conectado:true,fps:30},n='VAR iPhone 2';
 const esperas=[];let lanzamientos=0;
 // Simula el lazo de vigilarIphones (cada 5 s) durante 10 min con un ffmpeg que muere al instante.
 for(;t<600000;t+=5000){if(a.decidir(n,ok).lanzar){lanzamientos++;a.lanzado(n);t+=200;esperas.push(a.murio(n,'Error opening output files: Invalid argument'));}}
 assert.deepEqual(esperas.slice(0,6),[...ESPERAS_VAR,60000]);assert.ok(esperas.every(e=>e<=60000));
 assert.ok(lanzamientos<=14,'antes eran ~120 relanzamientos en 10 min; ahora '+lanzamientos);
 assert.equal(logs.filter(m=>/se detuvo/.test(m)).length,1,'la misma falla se anota una vez');assert.ok(logs.length<=2,logs.join(' | '));
 // Un ffmpeg que corrió sano un buen rato vuelve a empezar desde 5 s; desconectar el iPhone también reinicia.
 t+=60000;a.decidir(n,ok);a.lanzado(n);t+=SANO_MS+1000;assert.equal(a.murio(n,'otra'),ESPERAS_VAR[0]);
 a.murio(n,'otra');a.olvidar(n);t+=1;assert.equal(a.decidir(n,ok).lanzar,true,'tras desconectar y volver no arrastra la espera');
});

test('VAR: estadoReceptor lee el /estado del receptor (y null si no responde)',async()=>{
 const s=http.createServer((q,r)=>{r.setHeader('Content-Type','application/json');r.end(JSON.stringify(q.url==='/estado'?RECHAZO:{}));});
 await new Promise(r=>s.listen(0,'127.0.0.1',r));const puerto=s.address().port;
 try{assert.deepEqual(await estadoReceptor(puerto),RECHAZO);}finally{await new Promise(r=>s.close(r));}
 assert.equal(await estadoReceptor(puerto,{timeout:300}),null);
});
