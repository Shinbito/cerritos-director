// «Exportar highlight» (pedido del usuario, 16-11): con el partido ya compilado desde videos largos del iPhone (sin un
// clip por gol), arma el highlight con un clip por gol cortado del video compilado: 10 s antes y 5 s después (ajustable).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {highlightDeGoles,tiempoGolCompilado,elegibles,armarHighlight} from './highlight-auto.mjs';import {golesEnHighlight} from './goles-linea.mjs';
import {EditorLinea} from './linea-editor.mjs';import {duracionTotal} from './linea-modelo.mjs';
// Línea: inicio (5 s) | c1 = video A [0,600] | entretiempo (8 s) | c2 = video B [100,500] | final. En el archivo compilado:
const clips=[{id:'c1',tipo:'clip',medio:'A',inicio:0,fin:600},{id:'c2',tipo:'clip',medio:'B',inicio:100,fin:500}];
const marcas=[{tipo:'animacion',nombre:'Inicio',inicio:0,duracion:5},{tipo:'clip',id:'c1',desde:0,inicio:5,duracion:600},{tipo:'animacion',nombre:'Entretiempo',inicio:605,duracion:8},{tipo:'clip',id:'c2',desde:100,inicio:613,duracion:400},{tipo:'animacion',nombre:'Final',inicio:1013,duracion:6}];
const medio={id:'partido-x',nombre:'Partido compilado',duracion:1019,origen:'compilado'};
const gol=(id,item,tv,extra={})=>({id,item,tv,t:1,periodo:1,minuto:Math.floor(tv/60),segundo:tv%60,jugador:'J'+id,equipo:'Pulpos',...extra});
const tramos=r=>r.items.filter(i=>i.tipo==='clip').map(i=>[i.inicio,i.fin]);

test('exportar highlight: cada gol queda 10 s antes y 5 s después, en el tiempo del video compilado (animaciones descontadas)',()=>{
 const r=highlightDeGoles({goles:[gol(2,'c2',300),gol(1,'c1',120)],clips,marcas,medio});
 assert.deepEqual(tramos(r),[[115,130],[803,818]],'c1: 5+120=125; c2: 613+(300-100)=813; orden cronológico');
 assert.deepEqual(r.items.map(i=>i.tipo),['clip','transicion','clip']);assert.equal(r.clips,2);assert.equal(r.total,31);assert.equal(duracionTotal(r.items),31);
 assert.ok(r.items.every(i=>i.tipo!=='clip'||i.medio==='partido-x'));assert.match(r.items[0].nombre,/^Gol 2' J1 \(Pulpos\)$/);
 assert.deepEqual(r.goles.map(g=>[g.id,g.t]),[[1,125],[2,813]]);assert.deepEqual(r.omitidos,[]);
 // ventana configurable (y acotada)
 assert.deepEqual(tramos(highlightDeGoles({goles:[gol(1,'c1',120)],clips,marcas,medio,antes:6,despues:3})),[[119,128]]);
 assert.deepEqual(tramos(highlightDeGoles({goles:[gol(1,'c1',120)],clips,marcas,medio,antes:999,despues:-4})),[[65,125]]);
});

test('exportar highlight: goles cercanos = un solo clip sin repetir cuadros; cerca de un corte se recorta al borde de su clip',()=>{
 // 125 y 133 (8 s de diferencia): ventanas [115,130] y [123,138] -> una sola [115,138]
 let r=highlightDeGoles({goles:[gol(1,'c1',120),gol(2,'c1',128),gol(3,'c1',300)],clips,marcas,medio});
 assert.deepEqual(tramos(r),[[115,138],[295,310]]);assert.match(r.items[0].nombre,/J1.*\+.*J2/);assert.equal(r.goles.length,3);
 // gol a los 3 s del 1T: no entra la animación inicial; gol 2 s antes del entretiempo: termina en el corte
 r=highlightDeGoles({goles:[gol(1,'c1',3),gol(2,'c1',598)],clips,marcas,medio});assert.deepEqual(tramos(r),[[5,13],[593,605]]);
 // último segundo del 1T y primer segundo del 2T: dos clips (no se une por encima del entretiempo ni mete el entretiempo)
 r=highlightDeGoles({goles:[gol(1,'c1',599),gol(2,'c2',101)],clips,marcas,medio});assert.deepEqual(tramos(r),[[594,605],[613,619]]);
 // pegado al inicio y sin «después»: no alcanza para un clip -> se omite y se avisa
 r=highlightDeGoles({goles:[gol(1,'c1',.3),gol(2,'c1',300)],clips,marcas,medio,despues:0});assert.deepEqual(tramos(r),[[295,305]]);assert.match(r.omitidos[0].motivo,/pegado a un corte/);
});

test('exportar highlight: goles sin tiempo ubicable se omiten y se dice cuáles; compilados viejos sin corte exacto piden recompilar',()=>{
 let r=highlightDeGoles({goles:[gol(1,'c1',120),{id:9,t:null,item:null,tv:null,minuto:40,jugador:'Fuera',equipo:'Cuervos',motivo:'Ese momento del video quedó fuera de la línea (recortado).'}],clips,marcas,medio});
 assert.equal(r.clips,1);assert.deepEqual(r.omitidos,[{id:9,nombre:"Gol 40' Fuera (Cuervos)",motivo:'Ese momento del video quedó fuera de la línea (recortado).'}]);
 // Compilado viejo (marcas sin id ni desde): sirve si la pieza dura lo que el clip o si el clip parte en 0…
 const viejas=marcas.map(({id,desde,...m})=>m);r=highlightDeGoles({goles:[gol(1,'c1',120),gol(2,'c2',300)],clips,marcas:viejas,medio});assert.deepEqual(tramos(r),[[115,130],[803,818]]);
 // …pero si el corte se corrió al fotograma clave vecino (la pieza dura 9 s más que el clip) no se sabe dónde cae el gol
 const corridas=viejas.map(m=>m.inicio===613?{...m,duracion:409}:m);r=highlightDeGoles({goles:[gol(1,'c1',120),gol(2,'c2',300)],clips,marcas:corridas,medio});
 assert.deepEqual(tramos(r),[[115,130]]);assert.match(r.omitidos[0].motivo,/vuelve a compilar/);
 // con `desde` (compilados nuevos) ese mismo corte corrido se ubica exacto: la pieza empezó en el s 94 del video
 const nuevas=marcas.map(m=>m.id==='c2'?{...m,desde:94,duracion:409}:m);assert.equal(tiempoGolCompilado(gol(2,'c2',300),clips,nuevas).t,613+206);
 // el compilado no corresponde a la línea (otra cantidad de clips u otro clip)
 assert.match(tiempoGolCompilado(gol(1,'c1',120),clips,marcas.slice(0,2)).motivo,/no corresponde/);assert.match(tiempoGolCompilado(gol(1,'c1',120),clips,marcas.map(m=>m.id==='c1'?{...m,id:'otro'}:m)).motivo,/no corresponde/);
 assert.throws(()=>highlightDeGoles({goles:[],clips,marcas}),/Falta el video compilado/);
});

test('exportar highlight: el partido compilado no entra al armado automático de la pestaña Highlight y sus goles llevan línea amarilla',()=>{
 assert.deepEqual(elegibles([medio,{id:'clip-1',tipo:'gol',duracion:12,orden:1,nombre:'GOL'}]).map(m=>m.id),['clip-1']);assert.equal(armarHighlight([medio]).items.length,0);
 const r=highlightDeGoles({goles:[gol(1,'c1',120),gol(2,'c1',128),gol(3,'c2',300)],clips,marcas,medio});
 const lineas=golesEnHighlight(r.items,[{...medio,goles:r.goles}]);
 // clip 1 = [115,138] (23 s) + transición 1 s + clip 2 = [803,818]: goles a 10, 18 y 24+10 s del highlight
 assert.deepEqual(lineas.map(g=>g.t),[10,18,34]);assert.ok(lineas.every(g=>!g.aprox));assert.equal(new Set(lineas.map(g=>g.id)).size,3);
});

// ---------- en el editor: del partido compilado al highlight compilado ----------
const conTmp=async fn=>{const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-exph-'));const eds=[];try{await fn(dir,eds);}finally{for(const e of eds)e.cerrar();fs.rmSync(dir,{recursive:true,force:true});}};
function entorno(dir){const ruta=resolve(dir,'IMG_0038.MOV');fs.writeFileSync(ruta,'x');const A={id:'A',ruta,nombre:'IMG_0038.MOV',duracion:1800,origen:'pc'};let highlight=null;
 const planilla={equipos:{local:{jugadores:[{id:1,nombre:'Ana'}]},visita:{jugadores:[{id:2,nombre:'Beto'}]}},goles:[{id:1,lado:'local',jugador_id:1,minuto:2,segundo:0,periodo:1},{id:2,lado:'visita',jugador_id:2,minuto:28,segundo:0,periodo:2},{id:3,lado:'local',jugador_id:1,minuto:40,segundo:0,periodo:2}]};
 // un video con el final del 1T y el comienzo del 2T, dividido: p1 = [0,900] (1T desde 0:00), p2 = [960,1500] (2T 00:00 en el s 960)
 const items=[{id:'p1',tipo:'clip',medio:'A',nombre:'1T',inicio:0,fin:900,max:1800,periodoManual:1,reloj:{video_s:0,reloj_s:0}},{id:'p2',tipo:'clip',medio:'A',nombre:'2T',inicio:960,fin:1500,max:1800,periodoManual:2,reloj:{video_s:960,reloj_s:0}}];
 const j={b:{dir,archivo:n=>resolve(dir,n),lista:()=>({clips:[],highlight}),highlight:h=>{highlight=h;}},d:{partido:{fixture_id:77,equipo_local:'Pulpos',equipo_visitante:'Cuervos'},planilla,config:{},youtube:{},highlightYoutube:{},pedidos:{},linea:{medios:[A],items,opciones:{marcador:false,resumen:false,inicio:false,final:false}}},t:{lista:()=>[]}};
 const compilados=[];
 const completos={trabajos:new Map([['77',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,planillaDe:async x=>x.d.planilla,oauth:{estado:()=>({})}};
 // compilador falso: escribe el archivo y devuelve las marcas como el real (2 s de «inicio» antes del primer clip)
 const compilarFn=async({items,medios,salida,modo})=>{compilados.push({modo,items,medios});fs.mkdirSync(resolve(salida,'..'),{recursive:true});fs.writeFileSync(salida,'v');let t=modo==='partido'?2:0;
  const ms=items.map(it=>{const d=it.fin-it.inicio,m={nombre:it.nombre,tipo:it.tipo,inicio:t,duracion:d,id:it.id,...(it.tipo==='clip'?{desde:it.inicio}:{})};t+=d;return m;});
  return {duracion:t,duraciones:ms.map(m=>m.duracion),marcas:modo==='partido'?[{nombre:'Inicio',tipo:'animacion',inicio:0,duracion:2},...ms]:ms};};
 return {A,j,completos,compilados,compilarFn};}

test('exportar highlight en el editor: pide compilar primero, arma un clip por gol del video compilado y compila el highlight',()=>conTmp(async(dir,eds)=>{
 const {j,completos,compilados,compilarFn}=entorno(dir);const ed=new EditorLinea({completos,compilarFn});eds.push(ed);ed.placas=async()=>({});
 await assert.rejects(ed.exportarHighlight(77,{}),/Primero compila el video/);
 await ed.compilar(77,'partido');await ed.ultimo;assert.equal(j.d.ultimaCompilacion.estado,'listo',j.d.ultimaCompilacion.mensaje);
 const r=await ed.exportarHighlight(77,{});await ed.ultimo;
 assert.equal(r.ok,true);assert.deepEqual([r.clips,r.goles,r.antes,r.despues],[2,2,10,5]);
 // gol 1: 1T 2:00 = s 120 del video = 2+120 = 122 del compilado; gol 2: 2T 28:00 = 5:00 del 2T = s 1260 = 2+900+300 = 1202
 const h=j.d.lineaHighlight.items;assert.deepEqual(h.filter(i=>i.tipo==='clip').map(i=>[i.inicio,i.fin]),[[112,127],[1192,1207]]);
 assert.equal(r.omitidos.length,1,'el gol del minuto 40 (17:00 del 2T = s 1980) no está en el video');assert.match(r.avisos[0],/Gol 40' Ana/);
 const hc=compilados.at(-1);assert.equal(hc.modo,'highlight');const cm=hc.medios.find(m=>m.origen==='compilado');assert.equal(cm.ruta,j.d.unido.archivo,'se corta del video compilado');assert.match(j.d.unido.archivo,/Partido completo\.mp4$/,'compilar el highlight NO reemplaza el video del partido');
 assert.ok(hc.items.filter(i=>i.tipo==='clip').every(i=>i.medio===cm.id));assert.equal(j.d.ultimaCompilacion.tipo,'highlight');assert.equal(j.d.ultimaCompilacion.estado,'listo');
 const e=await ed.estado(77);assert.equal(e.lineaHighlight.revision,1);assert.equal(e.lineaHighlight.exportado.clips,2);assert.deepEqual(e.mediosHighlight.find(m=>m.origen==='compilado').goles.map(g=>g.t),[122,1202]);
 // ya hay un highlight armado: pregunta antes de reemplazar; con otra ventana y confirmado lo reemplaza (sin compilar)
 const q=await ed.exportarHighlight(77,{antes:6,despues:3});assert.equal(q.confirmar,true);assert.match(q.mensaje,/Ya hay un highlight armado \(2 clips\)/);assert.deepEqual(j.d.lineaHighlight.items,h,'sin confirmar no cambia');
 const n=compilados.length,s=await ed.exportarHighlight(77,{antes:6,despues:3,confirmado:true,compilar:false});assert.equal(s.ok,true);assert.equal(compilados.length,n);
 assert.deepEqual(j.d.lineaHighlight.items.filter(i=>i.tipo==='clip').map(i=>[i.inicio,i.fin]),[[116,125],[1196,1205]]);assert.equal(j.d.lineaHighlight.revision,2);
 // la línea del partido cambió después de compilar: no se exporta de un video que ya no corresponde
 j.d.linea.items=[{...j.d.linea.items[0],fin:800},j.d.linea.items[1]];await assert.rejects(ed.exportarHighlight(77,{confirmado:true}),/cambió después de compilar/);
 // se borró el archivo compilado
 j.d.linea.items=[{...j.d.linea.items[0],fin:900},j.d.linea.items[1]];fs.rmSync(j.d.unido.archivo);await assert.rejects(ed.exportarHighlight(77,{confirmado:true}),/No encuentro el video compilado/);
}));
