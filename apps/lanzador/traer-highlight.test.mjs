// «Traer highlight» (fase A): sin compilar el partido, trae un clip por cada GOL de la planilla y cada MARCA manual,
// cortado de los VIDEOS ORIGINALES de la línea del partido. Cada clip queda con su protagonista (gol = lado que anotó;
// marca = el elegido). Comprueba el método del editor (la lógica pura está en highlight-auto.test.mjs).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {EditorLinea} from './linea-editor.mjs';

const conTmp=async fn=>{const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-traer-'));const eds=[];try{await fn(dir,eds);}finally{for(const e of eds)e.cerrar();fs.rmSync(dir,{recursive:true,force:true});}};
function entorno(dir,{marcas=[]}={}){const ruta=resolve(dir,'IMG_0038.MOV');fs.writeFileSync(ruta,'x');const A={id:'A',ruta,nombre:'IMG_0038.MOV',duracion:1800,origen:'pc'};let highlight=null;
 const planilla={equipos:{local:{jugadores:[{id:1,nombre:'Ana'}]},visita:{jugadores:[{id:2,nombre:'Beto'}]}},goles:[{id:1,lado:'local',jugador_id:1,minuto:2,segundo:0,periodo:1},{id:2,lado:'visita',jugador_id:2,minuto:28,segundo:0,periodo:2},{id:3,lado:'local',jugador_id:1,minuto:40,segundo:0,periodo:2}]};
 // un video con el final del 1T y el comienzo del 2T, dividido: p1 = [0,900] (1T desde 0:00), p2 = [960,1500] (2T 00:00 en el s 960)
 const items=[{id:'p1',tipo:'clip',medio:'A',nombre:'1T',inicio:0,fin:900,max:1800,periodoManual:1,reloj:{video_s:0,reloj_s:0}},{id:'p2',tipo:'clip',medio:'A',nombre:'2T',inicio:960,fin:1500,max:1800,periodoManual:2,reloj:{video_s:960,reloj_s:0}}];
 const j={b:{dir,archivo:n=>resolve(dir,n),lista:()=>({clips:[],highlight}),highlight:h=>{highlight=h;}},d:{partido:{fixture_id:77,equipo_local:'Pulpos',equipo_visitante:'Cuervos'},planilla,config:{},youtube:{},highlightYoutube:{},pedidos:{},linea:{medios:[A],items,marcasHighlight:marcas,opciones:{marcador:false,resumen:false,inicio:false,final:false}}},t:{lista:()=>[]}};
 const completos={trabajos:new Map([['77',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,planillaDe:async x=>x.d.planilla,oauth:{estado:()=>({})}};
 return {A,j,completos};}

test('traer highlight: un clip por gol y por marca, cortado de los originales, con su protagonista y en orden',()=>conTmp(async(dir,eds)=>{
 const marca={id:'m1',medio:'A',tv:600,protagonista:'ambos',nombre:'Jugadón'};
 const {j,completos}=entorno(dir,{marcas:[marca]});const ed=new EditorLinea({completos});eds.push(ed);
 const r=await ed.traerHighlight(77,{});// defaults 8/4
 assert.equal(r.ok,true);assert.deepEqual([r.clips,r.goles,r.marcas,r.antes,r.despues],[3,3,1,8,4]);
 // gol1 1T 2:00 = s120 de A · marca s600 · gol2 2T 28:00 = s1260 de A (orden cronológico); gol3 2T 40:00 = s1980 > 1800: fuera
 const clips=j.d.lineaHighlight.items.filter(i=>i.tipo==='clip');
 assert.deepEqual(clips.map(i=>[i.inicio,i.fin]),[[112,124],[592,604],[1252,1264]]);
 assert.deepEqual(clips.map(i=>i.protagonista),['local','ambos','visita']);
 assert.ok(clips.every(i=>i.medio==='A'),'los clips salen del video original A (grupo de reloj A~2 resuelto)');
 assert.equal(r.omitidos.length,1);assert.match(r.avisos[0],/Gol 40' Ana/);
 // los videos originales aparecen en mediosHighlight con origen 'partido' (para cortarlos al compilar el highlight)
 const e=await ed.estado(77);assert.equal(e.lineaHighlight.revision,1);assert.equal(e.lineaHighlight.exportado.origen,'traido');assert.equal(e.lineaHighlight.exportado.clips,3);
 const pm=e.mediosHighlight.find(m=>m.id==='A');assert.ok(pm&&pm.origen==='partido','el original A es un medio del highlight con origen partido');
 // ya hay highlight armado: sin confirmar pregunta; con otra ventana y confirmado lo reemplaza
 const q=await ed.traerHighlight(77,{antes:6,despues:3});assert.equal(q.confirmar,true);assert.match(q.mensaje,/Ya hay un highlight armado \(3 clips\)/);
 assert.deepEqual(j.d.lineaHighlight.items.filter(i=>i.tipo==='clip').map(i=>[i.inicio,i.fin]),[[112,124],[592,604],[1252,1264]],'sin confirmar no cambia');
 const s=await ed.traerHighlight(77,{antes:6,despues:3,confirmado:true});assert.equal(s.ok,true);
 assert.deepEqual(j.d.lineaHighlight.items.filter(i=>i.tipo==='clip').map(i=>[i.inicio,i.fin]),[[114,123],[594,603],[1254,1263]]);
 assert.equal(j.d.lineaHighlight.revision,2);
}));

test('traer highlight: sin goles ni marcas avisa claro; nunca pierde las marcas al traer',()=>conTmp(async(dir,eds)=>{
 const {j,completos}=entorno(dir);// sin marcas
 // sin planilla no hay goles: marcadorPrevia falla con mensaje claro
 const sinPlanilla={...completos,planillaDe:async()=>null};const ed0=new EditorLinea({completos:sinPlanilla});eds.push(ed0);
 await assert.rejects(ed0.traerHighlight(77,{}),/planilla/i);
 // con planilla (hay goles) sí trae; sólo goles (sin marcas)
 const ed=new EditorLinea({completos});eds.push(ed);
 const r=await ed.traerHighlight(77,{});assert.equal(r.ok,true);assert.equal(r.marcas,0);assert.equal(r.clips,2);
 assert.deepEqual(j.d.lineaHighlight.items.filter(i=>i.tipo==='clip').map(i=>i.protagonista),['local','visita']);
}));
