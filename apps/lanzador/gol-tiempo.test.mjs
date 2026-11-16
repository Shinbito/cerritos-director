// Corregir el tiempo de un gol desde el editor ("el gol fue aquí") contra un SERVIDOR DE LIGA FALSO local (HTTP real en
// 127.0.0.1): nunca se toca la planilla real. Liga usa su URL de siempre; el fetch de prueba la redirige al falso.
import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {Liga} from './liga.mjs';import {EditorLinea} from './linea-editor.mjs';
function ligaFalsa({rechazaTiempo=false}={}){const goles=[{id:3051,lado:'local',equipo:'Pulpos FC',jugador:'ana',nombre:'Ana',minuto:5,segundo:10,periodo:1,en_contra:false},{id:3052,lado:'visita',equipo:'Paltas FC',jugador:'bea',nombre:'Bea',minuto:25,segundo:0,periodo:2,en_contra:false}];
 const pedidos=[];const srv=http.createServer(async(q,r)=>{let raw='';for await(const b of q)raw+=b;const u=new URL(q.url,'http://x'),cuerpo=raw?JSON.parse(raw):null;pedidos.push({metodo:q.method,ruta:u.pathname,cuerpo,auth:q.headers.authorization});
  const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(d));};
  if(u.pathname==='/api/app/login')return json({access_token:'tok',refresh_token:'ref',expires_in:3600,usuario:{email:'qa@falso.cl',admin:true,puede_planillar:true}});
  if(q.headers.authorization!=='Bearer tok')return json({error:'no',mensaje:'Sin sesión'},401);
  if(u.pathname==='/api/app/partido')return json({fixture:{id:+u.searchParams.get('fixture_id')||900,edicion:9,fecha_hora:'2026-11-08T11:30:00',estado_partido:'finalizado'},local:{equipo:'Pulpos FC',plantel:[{id:1,jugador:'ana',nombre:'Ana'}]},visita:{equipo:'Paltas FC',plantel:[{id:2,jugador:'bea',nombre:'Bea'}]},goles,timer:{estado:'finalizado',periodo:2}});
  const m=/^\/api\/app\/gol\/(\d+)$/.exec(u.pathname);if(m&&q.method==='PATCH'){const g=goles.find(g=>String(g.id)===m[1]);if(!g)return json({error:'no',mensaje:'Gol no existe'},404);if(rechazaTiempo&&g.jugador)return json({error:'conflicto',mensaje:'Ese gol ya tiene autor'},409);Object.assign(g,{minuto:cuerpo.minuto,segundo:cuerpo.segundo,periodo:cuerpo.periodo});return json({gol:g,marcador:{local:1,visita:1}});}
  json({error:'ruta',mensaje:'Ruta desconocida'},404);});
 return new Promise(ok=>srv.listen(0,'127.0.0.1',()=>{const base=`http://127.0.0.1:${srv.address().port}`;
  const fetchFn=(url,o)=>{const u=new URL(url);return fetch(base+u.pathname+u.search,o);};ok({srv,pedidos,goles,fetchFn});}));}
test('gol: tiempoGol escribe minuto/segundo/periodo por PATCH en la liga (servidor falso) y no toca el autor',async()=>{
 const f=await ligaFalsa();try{const l=new Liga({mock:false,fetchFn:f.fetchFn});await l.login('qa@falso.cl','clave-de-prueba-123');
  const r=await l.tiempoGol({fixture_id:900,id:3051,minuto:6,segundo:2,periodo:1});assert.equal(r.ok,true);
  const p=f.pedidos.find(x=>x.metodo==='PATCH');assert.equal(p.ruta,'/api/app/gol/3051');assert.deepEqual(p.cuerpo,{fixture_id:900,minuto:6,segundo:2,periodo:1});assert.equal(p.auth,'Bearer tok');
  assert.equal(f.goles[0].jugador,'ana');const leido=await l.consultarPartido(900);assert.deepEqual([leido.planilla.goles[0].minuto,leido.planilla.goles[0].segundo],[6,2]);
  await assert.rejects(l.tiempoGol({fixture_id:900,id:3051,minuto:6,segundo:75,periodo:1}),/inválido/);await assert.rejects(l.tiempoGol({fixture_id:900,id:3051,minuto:6,segundo:2,periodo:3}),/inválido/);
  await assert.rejects(l.tiempoGol({fixture_id:900,id:9999,minuto:1,segundo:0,periodo:1}),/Gol no existe/);
 }finally{f.srv.close();}});
test('gol: sin sesión no escribe; en Simulación cambia sólo la memoria',async()=>{
 const l=new Liga({mock:false,fetchFn:async()=>{throw Error('no debe llamar');}});await assert.rejects(l.tiempoGol({fixture_id:900,id:1,minuto:1,segundo:0,periodo:1}),/Inicia sesión/);
 const m=new Liga({mock:true});await m.login('qa@ejemplo.cl','x');const g=await m.gol({fixture_id:m.actual.fixture_id,lado:'local',minuto:3,segundo:0,periodo:1});
 const r=await m.tiempoGol({fixture_id:m.actual.fixture_id,id:g.id,minuto:4,segundo:30,periodo:1});assert.deepEqual([r.gol.minuto,r.gol.segundo],[4,30]);});
test('gol: el editor pide confirmar (anterior y nuevo), escribe en la liga falsa y el marcador usa el nuevo tiempo',async()=>{
 const f=await ligaFalsa(),dir=fs.mkdtempSync(resolve(import.meta.dirname,'.prueba-gol-'));
 try{const liga=new Liga({mock:false,fetchFn:f.fetchFn});await liga.login('qa@falso.cl','clave-de-prueba-123');const {partido,planilla}=await liga.consultarPartido(900);
  const video=resolve(dir,'1T.mp4');fs.writeFileSync(video,'x');
  const j={d:{partido,planilla,config:{},youtube:{},highlightYoutube:{},linea:{medios:[{id:'A',ruta:video,nombre:'1T.mp4',duracion:600,origen:'pc'}],items:[{id:'c1',tipo:'clip',medio:'A',nombre:'1T',inicio:20,fin:600,max:600,periodoManual:1}],opciones:{}},unido:{fuente:{tipo:'linea'}}},b:{dir,lista:()=>({clips:[]})},t:{lista:()=>[]}};
  let guardado=0;const completos={trabajos:new Map([['900',j]]),abrir:()=>j,guardar:()=>guardado++,liga,planillaDe:async x=>x.d.planilla};
  const ed=new EditorLinea({completos});
  // sin cronómetro: el reloj parte al inicio de lo usado (20 s del video) -> el gol de 5:10 está en 20+310 = 330 s del video = 310 de la línea
  const prev=await ed.marcadorPrevia('900');assert.equal(prev.goles[0].t,310);assert.equal(prev.goles[0].jugador,'Ana');assert.equal(prev.goles[0].equipo,'Pulpos FC');assert.equal(prev.goles[1].t,null);
  // el usuario ve el gol 4 s antes en el video: cabezal en 306 s de la línea -> 5:06
  const pregunta=await ed.corregirGol('900',{gol_id:3051,t:306});assert.equal(pregunta.confirmar,true);assert.deepEqual(pregunta.cambio.antes,{periodo:1,minuto:5,segundo:10});assert.deepEqual(pregunta.cambio.nuevo,{periodo:1,minuto:5,segundo:6});
  assert.equal(f.pedidos.filter(x=>x.metodo==='PATCH').length,0,'sin confirmar no escribe');
  const r=await ed.corregirGol('900',{gol_id:3051,t:306,confirmado:true});assert.equal(r.ok,true);
  assert.deepEqual(f.pedidos.find(x=>x.metodo==='PATCH').cuerpo,{fixture_id:900,minuto:5,segundo:6,periodo:1});
  assert.equal(j.d.planilla.goles.find(g=>g.id===3051).segundo,6);assert.equal(j.d.unido,null,'el video compilado queda viejo');assert.ok(guardado>0);
  const otra=await ed.marcadorPrevia('900');assert.equal(otra.goles[0].t,306);assert.deepEqual(otra.porMedio.A.goles.map(g=>Math.round(g.t)),[326]);
  // en una animación o con el reloj detenido no se puede
  j.d.linea.items=[{id:'ini',tipo:'animacion',animacion:'inicio',nombre:'Inicio',inicio:0,fin:5,max:5},...j.d.linea.items];
  await assert.rejects(ed.corregirGol('900',{gol_id:3051,t:2}),/animación/);
  await assert.rejects(ed.corregirGol('900',{gol_id:1,t:20}),/ya no está/);
  // ya publicado en YouTube: no se reescribe
  j.d.youtube.video={id:'x'};await assert.rejects(ed.corregirGol('900',{gol_id:3051,t:100,confirmado:true}),/YouTube/);
 }finally{f.srv.close();fs.rmSync(dir,{recursive:true,force:true});}});
test('gol: si la liga rechaza el cambio (servidor sin edición de tiempo: 409 "ya tiene autor"), queda corregido en el proyecto y avisa',async()=>{
 const f=await ligaFalsa({rechazaTiempo:true}),dir=fs.mkdtempSync(resolve(import.meta.dirname,'.prueba-gol-'));
 try{const liga=new Liga({mock:false,fetchFn:f.fetchFn});await liga.login('qa@falso.cl','clave-de-prueba-123');const {partido,planilla}=await liga.consultarPartido(900);
  const video=resolve(dir,'1T.mp4');fs.writeFileSync(video,'x');
  const j={d:{partido,planilla,config:{},youtube:{},highlightYoutube:{},linea:{medios:[{id:'A',ruta:video,nombre:'1T.mp4',duracion:600,origen:'pc'}],items:[{id:'c1',tipo:'clip',medio:'A',nombre:'1T',inicio:20,fin:600,max:600,periodoManual:1}],opciones:{}},unido:{fuente:{tipo:'linea'}}},b:{dir,lista:()=>({clips:[]})},t:{lista:()=>[]}};
  const completos={trabajos:new Map([['900',j]]),abrir:()=>j,guardar:()=>{},liga,planillaDe:async x=>x.d.planilla};
  const ed=new EditorLinea({completos});
  const r=await ed.corregirGol('900',{gol_id:3051,t:306,confirmado:true});
  assert.equal(r.ok,true);assert.equal(r.solo_local,true);assert.match(r.aviso,/ya tiene autor/);
  assert.equal(j.d.planilla.goles.find(g=>g.id===3051).segundo,6,'la copia del proyecto queda corregida');
  assert.equal(f.goles[0].segundo,10,'la liga no cambió');
  const otra=await ed.marcadorPrevia('900');assert.equal(otra.goles[0].t,306,'el marcador del video usa el tiempo corregido');
 }finally{f.srv.close();fs.rmSync(dir,{recursive:true,force:true});}});
