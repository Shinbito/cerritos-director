import test from 'node:test';import assert from 'node:assert/strict';
import {golesEnLinea,relojEnLinea,relojGol,minutoDeReloj,cambioGol,golesEnHighlight,LARGO_1T} from './goles-linea.mjs';
import {configMarcador} from './fuente-partido.mjs';
// Línea: inicio(5 s) · 1T video A [10,300] (saque en 10 s) · 1T video B [0,400] · entretiempo(8 s) · 2T video C [20,600]
const items=[{id:'ini',tipo:'animacion',animacion:'inicio',inicio:0,fin:5},{id:'a',tipo:'clip',medio:'A',inicio:10,fin:300},{id:'b',tipo:'clip',medio:'B',inicio:0,fin:400},{id:'et',tipo:'animacion',animacion:'entretiempo',inicio:0,fin:8},{id:'c',tipo:'clip',medio:'C',inicio:20,fin:600}];
// A: saque a los 10 s, pausa de 30 s en 100-130 (reloj quieto). B: sigue en el reloj donde terminó A (300-10-30=260 s),
// con un VAR de 60 s entre 200 y 260. C: 2T, saque en 20 s.
const porMedio={A:{periodo:1,saque:10,base:0,pausas:[{desde:100,hasta:130,tipo:'pausa'}]},B:{periodo:1,saque:0,base:260,pausas:[{desde:200,hasta:260,tipo:'var'}]},C:{periodo:2,saque:20,base:0,pausas:[]}};
const g=(id,minuto,segundo,periodo,extra={})=>({id,minuto,segundo,periodo,equipo:'local',...extra});
test('goles en la línea: 1T con pausa, 2.º video del 1T con VAR, 2T acumulado, recorte y fuera de línea',()=>{
 const goles=[g(1,1,0,1),g(2,2,0,1),g(3,9,0,1),g(4,24,30,2,{equipo:'visita'}),g(5,40,0,2),g(6,null,null,1)];
 const r=golesEnLinea(items,porMedio,goles);
 // gol 1: reloj 60 s -> video A 70 s -> línea 5 + (70-10) = 65
 assert.equal(r[0].t,65);assert.equal(r[0].medio,'A');
 // gol 2: reloj 120 s -> A: 130 + pausa de 30 = 160 s -> línea 5+150 = 155
 assert.equal(r[1].t,155);
 // gol 3: reloj 540 s -> B: 540-260=280 s de juego desde 0, VAR 200-260 suma 60 -> 340 s -> línea 5+290+340 = 635
 assert.equal(r[2].medio,'B');assert.equal(r[2].t,635);
 // gol 4 (2T, 24:30 acumulado = 90 s del 2T) -> C 110 s -> línea 5+290+400+8+(110-20) = 793
 assert.equal(r[3].periodo,2);assert.equal(r[3].t,793);assert.equal(r[3].lado,'visita');
 // gol 5: 40:00 = 1020 s del 2T -> C 1040 s, pero el clip termina en 600 -> fuera de la línea
 assert.equal(r[4].t,null);assert.match(r[4].motivo,/fuera de la línea/);
 assert.equal(r[5].t,null);assert.match(r[5].motivo,/minuto/);});
test('goles en la línea: ida y vuelta minuto -> línea -> minuto (incluido el 2T y lo recortado)',()=>{
 for(const [m,s,p] of [[0,5,1],[1,0,1],[4,59,1],[5,20,1],[9,30,1],[23,1,2],[25,0,2],[32,10,2]]){
  const [x]=golesEnLinea(items,porMedio,[g('x',m,s,p)]);assert.ok(x.t!=null,`${m}:${s} debe caer en la línea`);
  const v=relojEnLinea(items,porMedio,x.t);assert.deepEqual([v.periodo,v.minuto,v.segundo],[p,m,s],`${m}:${s} ${p}T`);assert.equal(v.corre,true);}
 // y al revés: instantes de la línea -> minuto -> línea (±1 s por el redondeo al segundo)
 for(const t of [6,40,154.4,300,500,700,710,795.6,1200]){const v=relojEnLinea(items,porMedio,t);if(!v?.corre)continue;
  const [x]=golesEnLinea(items,porMedio,[g('x',v.minuto,v.segundo,v.periodo)]);assert.ok(Math.abs(x.t-t)<=1,`t=${t} -> ${x.t}`);}});
test('goles en la línea: reloj en animaciones, pausas, VAR y antes del saque',()=>{
 assert.equal(relojEnLinea(items,porMedio,2),null);// animación inicial
 assert.equal(relojEnLinea(items,porMedio,5+290+400+3),null);// entretiempo
 const pausa=relojEnLinea(items,porMedio,5+(115-10));assert.equal(pausa.corre,false);assert.equal(pausa.minuto,1);assert.equal(pausa.segundo,30);// en la pausa el reloj quedó en 1:30
 const varB=relojEnLinea(items,porMedio,5+290+230);assert.equal(varB.corre,false);
 const c=relojEnLinea(items,porMedio,5+290+400+8);assert.equal(c.periodo,2);assert.equal(c.minuto,23);assert.equal(c.segundo,0);});
test('goles en la línea: el orden de los clips cambia el instante (video B antes que A)',()=>{
 const otra=[items[0],items[2],items[1],...items.slice(3)];const [x]=golesEnLinea(otra,porMedio,[g(1,1,0,1)]);assert.equal(x.t,5+400+60);});
test('goles en la línea: con la config real de configMarcador (cronómetro de la liga con VAR)',()=>{
 const I=Date.parse('2026-11-08T13:00:00Z'),en=s=>new Date(I+s*1000).toISOString();
 const eventos=[{periodo:1,estado:'corriendo',segundos_base:0,ultimo_cambio:en(12)},{periodo:1,estado:'var',segundos_base:100,ultimo_cambio:en(112)},{periodo:1,estado:'corriendo',segundos_base:100,ultimo_cambio:en(172)},{periodo:1,estado:'entretiempo',segundos_base:1380,ultimo_cambio:en(1452)}];
 const goles=[g('a',1,30,1),g('b',3,0,1)];
 const cfg=configMarcador({id:'V',periodo:1,segmento:1,duracion:1500,inicio_unix_ms:I},{partido:{},planilla:{goles},eventos,previas:[]});
 const l=[{id:'v',tipo:'clip',medio:'V',inicio:0,fin:1500}];const r=golesEnLinea(l,{V:cfg},goles);
 assert.equal(r[0].t,102);// 90 s de reloj + saque 12
 assert.equal(r[1].t,12+180+60);// 3:00 + VAR de 60 s
 // los mismos segundos que usa el marcador quemado
 assert.deepEqual(cfg.goles.map(x=>Math.round(x.t)),[102,252]);
 const v=relojEnLinea(l,{V:cfg},252);assert.deepEqual([v.minuto,v.segundo],[3,0]);});
test('goles en la línea: conversión minuto <-> reloj del tiempo y cambio para confirmar',()=>{
 assert.deepEqual(relojGol({minuto:25,segundo:10,periodo:2}),{periodo:2,s:130});assert.deepEqual(relojGol({minuto:24,segundo:0}),{periodo:2,s:60});
 assert.deepEqual(minutoDeReloj(2,130),{periodo:2,minuto:25,segundo:10});assert.deepEqual(minutoDeReloj(1,59.6),{periodo:1,minuto:1,segundo:0});assert.equal(LARGO_1T,1380);
 const c=cambioGol({id:7,minuto:10,segundo:5,periodo:1},{periodo:1,minuto:10,segundo:40});assert.deepEqual(c.antes,{periodo:1,minuto:10,segundo:5});assert.equal(c.igual,false);});
test('highlight: línea amarilla en los clips de gol (cerca del final, o marca_gol)',()=>{
 const l=[{id:'h1',tipo:'clip',medio:'g1',inicio:0,fin:20},{id:'tr',tipo:'transicion',numero:1,inicio:0,fin:1},{id:'h2',tipo:'clip',medio:'j1',inicio:0,fin:10},{id:'h3',tipo:'clip',medio:'g2',inicio:2,fin:12}];
 const r=golesEnHighlight(l,[{id:'g1',tipo:'gol',nombre:'GOL 5\''},{id:'j1',tipo:'jugada'},{id:'g2',tipo:'gol',marca_gol:6}]);
 assert.deepEqual(r.map(x=>x.t),[16,21+10+4]);assert.equal(r[0].aprox,true);assert.equal(r[1].aprox,false);});
