import test from 'node:test';import assert from 'node:assert/strict';
import {armarHighlight,ventana,marcaDe,elegibles,filtroVertical,MIN_ANTES,MIN_DESPUES} from './highlight-auto.mjs';import {duracionTotal} from './linea-modelo.mjs';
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
