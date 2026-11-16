// Reloj y tiempo (1T/2T) por CLIP (bug del 16-11): un mismo video trae el final del 1T y el comienzo del 2T; el usuario
// lo divide y a la PARTE 2 le pone «Ajustar reloj aquí» = 2T 00:00. Antes todo iba por archivo (un ancla por video que
// corría hacia atrás hasta 0:00 y el tiempo del primer clip) y la PARTE 1 quedaba congelada en 00:00.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {EditorLinea} from './linea-editor.mjs';import {crearClip,dividir,gruposReloj,validarLinea} from './linea-modelo.mjs';
import {relojEn} from './marcador-estado.mjs';import {relojEnLinea} from './goles-linea.mjs';
const planilla={goles:[{id:1,minuto:20,segundo:0,periodo:1,lado:'local'},{id:2,minuto:28,segundo:0,periodo:2,lado:'visita'}],equipos:{}};
function entorno(dir,items,{ajustesReloj}={}){const ruta=resolve(dir,'IMG_0042.MOV');fs.writeFileSync(ruta,'x');
 const A={id:'A',ruta,nombre:'IMG_0042.MOV',duracion:1800,origen:'pc'};
 const j={b:{dir,lista:()=>({clips:[]}),highlight(){}},d:{partido:{fixture_id:77,equipo_local:'Pulpos',equipo_visitante:'Cuervos'},planilla,config:{},youtube:{},highlightYoutube:{},pedidos:{},
  linea:{medios:[A],items,opciones:{marcador:true,resumen:false},...(ajustesReloj?{ajustesReloj}:{})}},t:{lista:()=>[]}};
 const quemados=[];
 const completos={trabajos:new Map([['77',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,planillaDe:async x=>x.d.planilla,oauth:{estado:()=>({})},
  marcador:async(entrada,parcial,cfg)=>{quemados.push({entrada,cfg});fs.writeFileSync(parcial,'q');return {motor:'html'};}};
 return {A,j,completos,quemados};}
// Un video de 30 min dividido en el 900: parte 1 = final del 1T, parte 2 = comienzo del 2T.
const dividido=A=>{const [p1,p2]=dividir([{...crearClip(A),id:'p1'}],900);return [p1,{...p2,id:'p2'}];};
const conTmp=async fn=>{const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-reloj-clip-'));const eds=[];try{await fn(dir,eds);}finally{for(const e of eds)e.cerrar();fs.rmSync(dir,{recursive:true,force:true});}};

test('reloj por clip: dividir y «Ajustar reloj aquí» en la parte 2 (2T 00:00) NO congela la parte 1',()=>conTmp(async(dir,eds)=>{
 const {A,j,completos,quemados}=entorno(resolve(dir),[]);j.d.linea.items=dividido(A);
 const ed=new EditorLinea({completos,sonda:async()=>({format:{duration:'1800'},streams:[{codec_type:'video',r_frame_rate:'60/1'},{codec_type:'audio',codec_name:'aac',sample_rate:'48000',channels:2}]})});eds.push(ed);
 // parte 1: en el segundo 100 del video el reloj marca 15:00 del 1T
 ed.ajustarReloj(77,{item:'p1',video_s:100,reloj_s:900,periodo:1});
 // parte 2: en el segundo 960 (después del descanso) arranca el 2T: 00:00
 const r=ed.ajustarReloj(77,{item:'p2',video_s:960,reloj_s:0,periodo:2});
 assert.deepEqual(r.items.map(x=>[x.id,x.periodoManual,x.reloj]),[['p1',1,{video_s:100,reloj_s:900}],['p2',2,{video_s:960,reloj_s:0}]],'cada clip con lo suyo');
 assert.ok(!j.d.linea.ajustesReloj?.A,'nada por archivo');
 // Vista previa (marcadorPrevia): un marcador por clip.
 const prev=await ed.marcadorPrevia(77);assert.deepEqual(prev.grupos,{p1:'A~1',p2:'A~2'});
 const c1=prev.porMedio[prev.grupos.p1],c2=prev.porMedio[prev.grupos.p2];
 assert.equal(c1.periodo,1);assert.equal(c2.periodo,2);
 assert.equal(Math.round(relojEn(100,c1)),900);assert.equal(Math.round(relojEn(0,c1)),800,'antes del ancla sigue corriendo hacia atrás');
 assert.equal(Math.round(relojEn(899,c1)),1699,'la PARTE 1 sigue con su reloj del 1T hasta el final (no 00:00)');
 assert.equal(Math.round(relojEn(960,c2)),0);assert.equal(Math.round(relojEn(1260,c2)),300,'la PARTE 2 arranca en 2T 00:00');
 // Reloj de la liga en la línea (lo que usa «El gol fue aquí») y líneas amarillas de los goles.
 const items=gruposReloj(j.d.linea.items,[A]).items;
 const v1=relojEnLinea(items,prev.porMedio,800),v2=relojEnLinea(items,prev.porMedio,1260);
 assert.deepEqual([v1.periodo,v1.minuto,v1.segundo],[1,26,40]);assert.deepEqual([v2.periodo,v2.minuto,v2.segundo],[2,28,0]);
 assert.deepEqual(prev.goles.map(g=>[g.id,g.t]),[[1,400],[2,1260]],'1T 20:00 en la parte 1; 2T 28:00 (5:00 del 2T) en la parte 2');
 const corr=await ed.corregirGol(77,{gol_id:2,t:1265});assert.deepEqual(corr.cambio.nuevo,{periodo:2,minuto:28,segundo:5});
 // Marcador QUEMADO al compilar: un quemado por parte, cada uno con su reloj y su tiempo.
 let visto=null;ed.compilarFn=async({items,medios,quemar})=>{visto={items,medios};for(const id of [...new Set(items.filter(x=>x.tipo==='clip').map(x=>x.medio))]){const m=medios.find(x=>x.id===id);
   await quemar(m,{periodo:items.find(x=>x.medio===id).periodoManual,correr:async()=>{},signal:new AbortController().signal});}return {duracion:1800,duraciones:[900,900],marcas:[]};};
 ed.placas=async()=>({});await ed.compilar(77,'partido');await ed.ultimo;
 assert.equal(j.d.ultimaCompilacion.estado,'listo',j.d.ultimaCompilacion.mensaje);
 assert.deepEqual(visto.items.filter(x=>x.tipo==='clip').map(x=>x.medio),['A~1','A~2']);assert.ok(visto.medios.filter(m=>m.base==='A').every(m=>m.ruta===A.ruta),'mismo archivo');
 assert.equal(quemados.length,2);const [q1,q2]=quemados.map(q=>q.cfg);
 assert.deepEqual([q1.periodo,q2.periodo],[1,2]);assert.equal(Math.round(relojEn(899,q1)),1699);assert.equal(Math.round(relojEn(1260,q2)),300);
 assert.deepEqual([q1.periodo,Math.round(relojEn(100,q1))],[c1.periodo,Math.round(relojEn(100,c1))],'el quemado usa lo mismo que la vista previa');
}));

test('reloj por clip: al dividir, la parte nueva hereda el ajuste; después cada parte se ajusta por separado',()=>conTmp(async(dir,eds)=>{
 const {A,j,completos}=entorno(dir,[]);j.d.linea.items=[{...crearClip(A),id:'c'}];const ed=new EditorLinea({completos});eds.push(ed);
 ed.ajustarReloj(77,{item:'c',video_s:50,reloj_s:600,periodo:1});
 const [a,b]=dividir(j.d.linea.items,900);assert.deepEqual(b.reloj,a.reloj,'la parte nueva hereda');assert.equal(b.periodoManual,1);
 j.d.linea.items=validarLinea([a,{...b,id:'d'}],[A]);assert.deepEqual(j.d.linea.items[1].reloj,{video_s:50,reloj_s:600},'guardar la línea conserva el ajuste del clip');
 let prev=await ed.marcadorPrevia(77);assert.deepEqual(prev.grupos,{c:'A',d:'A'},'iguales = un solo marcador (mismo id de siempre)');
 ed.ajustarReloj(77,{item:'d',video_s:1000,reloj_s:0,periodo:2});prev=await ed.marcadorPrevia(77);assert.deepEqual(prev.grupos,{c:'A~1',d:'A~2'});
 assert.equal(Math.round(relojEn(850,prev.porMedio['A~1'])),1400,'la parte 1 no cambió');
 // «Automático» en un clip quita sólo su ajuste y su tiempo manual.
 ed.ajustarReloj(77,{item:'d',reloj_s:null,periodo:null});assert.ok(!j.d.linea.items[1].reloj&&!j.d.linea.items[1].periodoManual);assert.deepEqual(j.d.linea.items[0].reloj,{video_s:50,reloj_s:600});
}));

test('reloj por clip: proyecto viejo con ajuste por archivo se ve igual y al ajustar un clip se migra a los demás',()=>conTmp(async(dir,eds)=>{
 const {A,j,completos}=entorno(dir,[],{ajustesReloj:{A:{video_s:100,reloj_s:900}}});j.d.linea.items=dividido(A);const ed=new EditorLinea({completos});eds.push(ed);
 // Viejo: un solo marcador para el archivo, con su ajuste (como antes).
 let prev=await ed.marcadorPrevia(77);assert.deepEqual(prev.grupos,{p1:'A',p2:'A'});assert.ok(prev.porMedio.A.manual);
 assert.equal(Math.round(relojEn(100,prev.porMedio.A)),900);assert.equal(Math.round(relojEn(1200,prev.porMedio.A)),2000);
 // Ajustar la parte 2: la parte 1 se queda con el ajuste viejo (copiado a ella) y el ajuste por archivo desaparece.
 ed.ajustarReloj(77,{item:'p2',video_s:960,reloj_s:0,periodo:2});assert.ok(!j.d.linea.ajustesReloj.A);
 assert.deepEqual(j.d.linea.items[0].reloj,{video_s:100,reloj_s:900});
 prev=await ed.marcadorPrevia(77);assert.equal(Math.round(relojEn(899,prev.porMedio[prev.grupos.p1])),1699,'la parte 1 se ve igual que antes');
 assert.equal(Math.round(relojEn(960,prev.porMedio[prev.grupos.p2])),0);
 // El ajuste por archivo (API vieja, sin item) sigue funcionando.
 ed.ajustarReloj(77,{medio:'A',video_s:5,reloj_s:60});assert.deepEqual(j.d.linea.ajustesReloj.A,{video_s:5,reloj_s:60});
 assert.throws(()=>ed.ajustarReloj(77,{item:'no-existe',video_s:1,reloj_s:1}),/ya no está/);assert.throws(()=>ed.ajustarReloj(77,{item:'p1',video_s:1,reloj_s:1,periodo:3}),/inválido/);
}));

test('reloj por clip: el proyecto ya guardado con el bug (ancla 2T por archivo y 2T en las dos partes) se arregla ajustando la parte 1',()=>conTmp(async(dir,eds)=>{
 const {A,j,completos}=entorno(dir,[],{ajustesReloj:{A:{video_s:960,reloj_s:0}}});j.d.linea.items=dividido(A).map(x=>({...x,periodoManual:2}));const ed=new EditorLinea({completos});eds.push(ed);
 let prev=await ed.marcadorPrevia(77);assert.equal(Math.round(relojEn(500,prev.porMedio.A)),0,'así lo ve hoy el usuario: la parte 1 en 00:00');
 ed.ajustarReloj(77,{item:'p1',video_s:100,reloj_s:900,periodo:1});prev=await ed.marcadorPrevia(77);
 const c1=prev.porMedio[prev.grupos.p1],c2=prev.porMedio[prev.grupos.p2];
 assert.deepEqual([c1.periodo,Math.round(relojEn(500,c1))],[1,1300],'parte 1: 1T con su reloj');assert.deepEqual([c2.periodo,Math.round(relojEn(960,c2)),Math.round(relojEn(1060,c2))],[2,0,100],'parte 2: sigue en 2T 00:00');
}));
