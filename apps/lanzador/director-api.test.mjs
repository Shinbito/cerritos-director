import '../seguridad-pruebas.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {atenderDirector} from './director-api.mjs';import {Liga} from './liga.mjs';import {Grabacion} from './flujo.mjs';
test('HTTP local: login, planteles, gol/asistencia, tarjetas, MVP y deshacer',async()=>{
 const liga=new Liga({mock:true}),grabacion=new Grabacion();const ordenes=[];
 const servidor=http.createServer(async(q,r)=>{if(!await atenderDirector(q,r,{liga,grabacion,iphones:{puertos:()=>[8090],individuales:new Map(),estado:async()=>[],aplicar:async f=>ordenes.push(f())},flujo:{activo:false},aplicar:async()=>ordenes.push(grabacion.deseado()),log:()=>{}})){r.writeHead(404);r.end();}});
 await new Promise(r=>servidor.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+servidor.address().port;
 async function pedir(ruta,d){const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1'},body:JSON.stringify(d)});const j=await r.json();assert.equal(r.status,200,JSON.stringify(j));return j;}
 try{
  const denegado=await fetch(base+'/liga/login',{method:'POST',body:'{}'});assert.equal(denegado.status,403);
  const s=await pedir('/liga/login',{email:'demo@ejemplo.cl',clave:'clave-no-exponer'});assert.equal(s.simulado,true);assert.ok(!JSON.stringify(s).includes('clave-no-exponer'));
  const p=await pedir('/liga/planilla'),fixture_id=p.partido.fixture_id;assert.equal(Object.keys(p.planilla.equipos).length,2);
  const g=await pedir('/liga/gol',{fixture_id,jugador_id:'l7',asistencia_id:'l10'});await pedir('/liga/deshacerGol',{id:g.id});
  const t=await pedir('/liga/tarjeta',{fixture_id,jugador_id:'v9',tipo:'amarilla'});await pedir('/liga/deshacerTarjeta',{id:t.id});
  await pedir('/liga/mvp',{fixture_id,jugador_id:'v9'});assert.equal((await pedir('/liga/planilla')).planilla.mvp,'v9');
  await pedir('/grabacion/orden',{orden:'grabar'});await pedir('/grabacion/orden',{orden:'pausar'});assert.deepEqual(ordenes,[true,false]);
  const desconocida=await fetch(base+'/control/gimbal/no-existe');assert.equal(desconocida.status,400);
  const malMetodo=await fetch(base+'/control/gimbal/mover');assert.equal(malMetodo.status,405);
 }finally{await new Promise(r=>servidor.close(r));}
});
