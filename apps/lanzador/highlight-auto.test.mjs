import test from 'node:test';import assert from 'node:assert/strict';
import {armarHighlight,ventana,marcaDe,elegibles,filtroVertical,MIN_ANTES,MIN_DESPUES,ventanasTraidas,traerDeOriginales,filtrarPorEquipo} from './highlight-auto.mjs';import {duracionTotal,crearClip,conTransiciones} from './linea-modelo.mjs';
const m=(id,tipo,duracion,orden,extra={})=>({id,tipo,duracion,orden,nombre:id,incluir:true,...extra});
const medios=[m('g2','gol',30,100300),m('var1','var',20,100100),m('j1','jugada',15,100050),m('g1','gol',30,100010,{marca_gol:20}),m('j2','jugada',8,200010),m('g3','gol',25,200400)];
test('highlight auto: nunca VAR, orden cronológico, ventana antes/después del gol',()=>{
 const r=armarHighlight(medios,{antes:8,despues:4,transicion:1});const clips=r.items.filter(i=>i.tipo==='clip');
 assert.deepEqual(clips.map(c=>c.medio),['g1','j1','g2','j2','g3']);assert.ok(!r.items.some(i=>i.medio==='var1'));
 assert.deepEqual([clips[0].inicio,clips[0].fin],[12,24]);// marca_gol 20
 assert.deepEqual([clips[2].inicio,clips[2].fin],[18,30]);// sin marca: 4 s antes del fin (26) -> 18..30 (tope)
 assert.deepEqual([clips[3].inicio,clips[3].fin],[0,8]);// jugada corta: el clip entero
 assert.equal(r.items.filter(i=>i.tipo==='transicion').length,4);assert.deepEqual(r.items.filter(i=>i.tipo==='transicion').map(t=>t.numero),[1,2,3,4]);});
test('highlight auto: duración objetivo corta -> primero quita jugadas, después acorta ventanas',()=>{
 const r=armarHighlight(medios,{antes:8,despues:4,objetivo:30,transicion:1});
 assert.ok(r.items.filter(i=>i.tipo==='clip').every(c=>c.medio.startsWith('g')),'sin jugadas');assert.ok(Math.abs(duracionTotal(r.items)-30)<=.5,'≈30 s: '+duracionTotal(r.items));
 assert.ok(r.avisos.some(a=>/jugada/.test(a)));
 const minimo=armarHighlight(medios,{objetivo:5,transicion:1});const c=minimo.items.filter(i=>i.tipo==='clip');
 assert.ok(c.every(x=>x.fin-x.inicio>=Math.min(MIN_ANTES+MIN_DESPUES,30)-.6),'nunca menos que el mínimo');assert.ok(minimo.avisos.some(a=>/mínimo/.test(a)));});
test('highlight auto: duración objetivo larga -> alarga ventanas hasta lo que dan los clips',()=>{
 const r=armarHighlight(medios,{antes:4,despues:2,objetivo:90,transicion:1});assert.ok(Math.abs(r.total-90)<=.5,'≈90 s: '+r.total);
 const max=armarHighlight(medios,{objetivo:600,transicion:1});assert.equal(max.total,30+15+30+8+25+4);assert.ok(max.avisos.some(a=>/alcanzan/.test(a)));});
test('highlight auto: sólo «Incluir» si hay alguno, sólo goles si se pide, sin nada da aviso',()=>{
 assert.deepEqual(elegibles([m('a','gol',10,1,{incluir:false}),m('b','gol',10,2)]).map(x=>x.id),['b']);
 assert.deepEqual(elegibles(medios,{jugadas:false}).map(x=>x.id),['g1','g2','g3']);
 assert.equal(armarHighlight([m('v','var',10,1)]).items.length,0);
 assert.equal(marcaDe({duracion:6}),4);assert.deepEqual(ventana({tipo:'gol',duracion:30,marca_gol:2},{antes:8,despues:4}),{inicio:0,fin:6});});
test('vertical 9:16: filtros de recorte y de fondo desenfocado',()=>{assert.match(filtroVertical('recorte'),/crop=1080:1920/);assert.match(filtroVertical(),/boxblur/);assert.match(filtroVertical(),/overlay/);});

// ---------- «Traer highlight»: ventanas por gol + marca desde los videos originales ----------
const origs=[{id:'A',duracion:1800,nombre:'A'},{id:'B',duracion:600,nombre:'B'}];
const goles=[{id:1,medio:'A',tv:120,lado:'local',nombre:"Gol 2' Ana (Pulpos)"},{id:2,medio:'A~2',tv:1260,lado:'visita',nombre:"Gol 28' Beto (Cuervos)"},{id:3,medio:'B',tv:1980,lado:'local',nombre:"Gol 40' fuera"}];
const marcas=[{id:'m1',medio:'A',tv:600,protagonista:'ambos',nombre:'Jugadón'}];
test('traer highlight: ventana por gol y por marca, protagonista asignado, orden cronológico, omitidos con su motivo',()=>{
 const r=ventanasTraidas({goles,marcas,medios:origs,antes:8,despues:4});
 // orden cronológico por (video, segundo): gol1 (120) · marca (600) · gol2 (1260); gol3 (B, s1980) queda fuera del video
 assert.deepEqual(r.ventanas.map(v=>[v.inicio,v.fin]),[[112,124],[592,604],[1252,1264]]);
 assert.deepEqual(r.ventanas.map(v=>v.protagonista),['local','ambos','visita']);
 assert.deepEqual(r.ventanas.map(v=>v.fuente),['gol','marca','gol']);
 assert.deepEqual(r.ventanas.map(v=>v.medio),['A','A','A'],'el grupo de reloj A~2 se resuelve al video original A');
 assert.equal(r.omitidos.length,1);assert.equal(r.omitidos[0].id,3);assert.match(r.omitidos[0].motivo,/pegado al borde/);
 // ventana acotada: antes enorme y «después» negativo quedan en 0..duración (60 antes como tope, 0 después)
 assert.deepEqual(ventanasTraidas({goles:[goles[0]],medios:origs,antes:999,despues:-4}).ventanas[0],{fuente:'gol',medio:'A',inicio:60,fin:120,protagonista:'local',nombre:"Gol 2' Ana (Pulpos)",orden:120});
 // sin el video original, o sin el segundo del video, se omite (no se cae)
 assert.match(ventanasTraidas({goles:[{id:9,medio:'Z',tv:10,lado:'local',nombre:'X'}],medios:origs}).omitidos[0].motivo,/no encuentro el video/);
 assert.match(ventanasTraidas({goles:[{id:9,medio:'A',tv:null,lado:'local',nombre:'X'}],medios:origs}).omitidos[0].motivo,/no tiene el segundo/);});
test('traer highlight: arma los items (un clip por ventana con su protagonista) y las transiciones',()=>{
 const r=traerDeOriginales({goles,marcas,medios:origs,antes:8,despues:4,transicion:1});
 const clips=r.items.filter(i=>i.tipo==='clip');
 assert.equal(r.clips,3);assert.deepEqual([r.goles,r.marcas],[3,1]);
 assert.deepEqual(clips.map(c=>c.protagonista),['local','ambos','visita']);
 assert.ok(clips.every(c=>c.medio==='A'&&c.max===1800),'los clips referencian el video original');
 assert.equal(r.items.filter(i=>i.tipo==='transicion').length,2,'una transición entre cada par de clips');
 assert.equal(r.total,duracionTotal(r.items));assert.equal(r.omitidos.length,1);});

// ---------- Highlight por equipo (fase B): filtrarPorEquipo ----------
test('filtrar por equipo: deja sólo clips del equipo y los de «ambos», rehace transiciones, conserva el orden',()=>{
 const med=id=>({id,duracion:100,nombre:id});
 const clips=[crearClip(med('A')),crearClip(med('B')),crearClip(med('C')),crearClip(med('D'))];
 clips[0].protagonista='local';clips[1].protagonista='visita';clips[2].protagonista='ambos';/* D sin protagonista */
 const linea=conTransiciones(clips,1);// con sus transiciones viejas
 assert.equal(linea.filter(i=>i.tipo==='transicion').length,3,'parte con 3 transiciones');
 const loc=filtrarPorEquipo(linea,'local');const cl=loc.filter(i=>i.tipo==='clip');
 assert.deepEqual(cl.map(c=>c.medio),['A','C'],'local: su clip + el de ambos (no visita ni sin protagonista)');
 assert.equal(loc.filter(i=>i.tipo==='transicion').length,1,'una transición entre los dos clips que quedan');
 const vis=filtrarPorEquipo(linea,'visita').filter(i=>i.tipo==='clip');
 assert.deepEqual(vis.map(c=>c.medio),['B','C'],'visita: su clip + el de ambos');
 assert.deepEqual(filtrarPorEquipo(linea,'local',n=>n*2).filter(i=>i.tipo==='transicion').map(t=>t.fin),[2],'la duración de la transición viene de `transicion`');});
test('filtrar por equipo: sin clips de ese equipo devuelve lista vacía; equipo inválido lanza error',()=>{
 const linea=conTransiciones([Object.assign(crearClip({id:'A',duracion:50,nombre:'A'}),{protagonista:'local'})],1);
 assert.deepEqual(filtrarPorEquipo(linea,'visita'),[],'nadie de visita -> vacío');
 assert.throws(()=>filtrarPorEquipo(linea,'ambos'),/equipo inv/i);
 assert.throws(()=>filtrarPorEquipo(linea,''),/equipo inv/i);
 assert.deepEqual(filtrarPorEquipo(null,'local'),[],'items nulos -> vacío');});
