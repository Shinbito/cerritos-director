import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {estadoMarcador,textoRelojEn,destelloGol,claveEstado} from './marcador-estado.mjs';
import {tramosMarcador,tramosCorriendo,latido,argsMarcadorHtml} from './marcador-html.mjs';
import {contenidoResumen,filasEstadisticas,buscarEstadisticas,htmlResumen,firmaResumen} from './animacion-resumen.mjs';
import {compilarLinea} from './linea-media.mjs';
import {relojEn} from './marcador-nativo.mjs';
const cfg={periodo:1,saque:2,base:690,pausas:[{desde:30,hasta:34,tipo:'pausa'},{desde:40,hasta:44,tipo:'var'}],goles:[{lado:'local',t:24}],previos:{local:0,visita:1},fin:48,textoFin:'ENTRETIEMPO'};
test('marcador: estado igual al de gol-obs.html (goles, reloj, pausa, VAR, final y destello GOL)',()=>{
 assert.equal(relojEn(10,cfg),698,'marcador-nativo reusa el mismo reloj');
 let e=estadoMarcador(1,cfg);assert.deepEqual([e.gl,e.gv,e.texto,e.quieto,e.var,e.gol],[0,1,'1T 11:30',true,false,0]);
 e=estadoMarcador(10.5,cfg);assert.deepEqual([e.texto,e.quieto],['1T 11:38',false]);
 e=estadoMarcador(24.1,cfg);assert.equal(e.gl,1);assert.ok(e.gol>0&&e.gol<1,'el destello entra');assert.equal(estadoMarcador(25,cfg).gol,1);assert.equal(estadoMarcador(27.5,cfg).gol,0);
 e=estadoMarcador(32,cfg);assert.deepEqual([e.texto,e.quieto,e.var],['1T 11:58 · PAUSA',true,false]);
 e=estadoMarcador(42,cfg);assert.deepEqual([e.texto,e.quieto,e.var],['VAR',true,true]);
 e=estadoMarcador(49,cfg);assert.deepEqual([e.texto,e.quieto],['ENTRETIEMPO',true]);
 assert.ok(Math.abs(destelloGol(2.8)-.5)<1e-9);assert.equal(textoRelojEn(46,cfg),'1T 12:06');
});
test('marcador: un PNG por estado distinto (cada segundo del reloj, pausa en un solo tramo, destello a 30 c/s)',()=>{
 const tr=tramosMarcador(cfg,50);
 assert.equal(tr[0].desde,0);assert.equal(tr.at(-1).hasta,50);for(let i=1;i<tr.length;i++){assert.ok(Math.abs(tr[i].desde-tr[i-1].hasta)<1e-6,'sin huecos');assert.notEqual(tr[i].clave,tr[i-1].clave,'tramos iguales unidos');}
 const pausa=tr.filter(t=>/PAUSA/.test(t.estado.texto));assert.equal(pausa.length,1);assert.equal(pausa[0].desde,30);assert.equal(pausa[0].hasta,34);
 assert.ok(tr.filter(t=>t.desde>=24&&t.hasta<=24.26).length>=7,'entrada del destello cuadro a cuadro');assert.ok(tr.filter(t=>t.desde>=26.6&&t.hasta<=27.01).length>=11,'salida cuadro a cuadro');
 assert.equal(new Set(tr.map(t=>t.clave)).size,tr.length);assert.equal(claveEstado(tr[0].estado),tr[0].clave);
 assert.deepEqual(tramosCorriendo(tr).map(i=>[i.desde,i.hasta]),[[2,30],[34,40],[44,48]]);
 assert.ok(latido(0).spread<1e-6&&Math.abs(latido(0).alfa-.7)<1e-6);assert.equal(latido(.8).alfa,0);assert.ok(latido(.35).spread>0&&latido(.35).spread<6);
 const a=argsMarcadorHtml('in.mov','out.mp4',{lista:'l.txt',pulso:{patron:'p/%03d.png',x:60,y:186,intervalos:[{desde:2,hasta:30}]},barras:[{patron:'b/%05d.png',desde:24,hasta:34.1}],duracion:50});
 assert.match(a.filtro,/overlay=0:0:eof_action=repeat/);assert.match(a.filtro,/overlay=60:186:eof_action=pass:enable='between\(t,2.000,29.999\)'/);assert.ok(a.ins.includes('concat'));assert.equal(a.args('f.txt').at(-1),'out.mp4');
});
const obs={ok:true,fixture_id:824,local:'Don Héctor FC',visitante:'Unión la Villa',local_corto:'Don Héctor',etapa:'Jornada 3',fase:'Liga',goles_local:4,goles_visitante:3,logo_local:'https://x/l.webp',
 goles:[{id:1,equipo:'Unión la Villa',jugador:'Gonzalo Ibanez',asistencia:'Jonathan Hervitt',minuto:4,segundo:55,periodo:1},{id:2,equipo:'Don Héctor FC',jugador:'Erick Soto',minuto:24,segundo:5,periodo:1},
  {id:3,equipo:'Unión la Villa',jugador:null,autogol:true,minuto:43,segundo:23,periodo:2},{id:4,equipo:'Don Héctor FC',jugador:'Victor Estrada',asistencia:'Erick Soto',minuto:26,segundo:51,periodo:2}],
 tarjetas:[{equipo:'Don Héctor FC',jugador:'Alvaro Brito',amarillas:1,roja:false}],tarjetas_eventos:[{tipo:'amarilla',equipo:'Don Héctor FC',jugador:'Alvaro Brito',periodo:2,minuto:42}]};
test('resumen: entretiempo sólo con el 1T, final con todo (goles, asistencias, tarjetas, figura)',()=>{
 const et=contenidoResumen(obs,{modo:'entretiempo'});
 assert.equal(et.titulo,'ENTRETIEMPO');assert.deepEqual([et.local.goles,et.visita.goles],[1,1]);assert.equal(et.local.nombre,'Don Héctor');
 assert.deepEqual(et.local.lineas.map(l=>l.min),["23+2'"],'tiempo extra del 1T como en gol-obs');assert.equal(et.visita.lineas[0].asistencia,'Jonathan Hervitt');
 assert.equal(et.local.tarjetas.length,0,'la amarilla fue en el 2T');
 const fi=contenidoResumen(obs,{modo:'final',mvp:'Erick Soto'});
 assert.deepEqual([fi.local.goles,fi.visita.goles],[4,3],'resultado oficial');assert.equal(fi.visita.lineas.at(-1).autogol,true);assert.equal(fi.local.tarjetas[0].jugador,'Alvaro Brito');assert.equal(fi.mvp,'Erick Soto');
 const html=htmlResumen(fi);assert.match(html,/FINAL DEL PARTIDO/);assert.match(html,/logo-liga-cerritos\.png/);assert.doesNotMatch(html,/cerritos-pro/);assert.match(html,/window\.pintar/);
 assert.notEqual(firmaResumen(et,8),firmaResumen(fi,8));
});
test('resumen: estadísticas del bot (equipo1/equipo2 -> local/visita) y búsqueda en la carpeta',()=>{
 const est={posesion:{equipo1:47,equipo2:53},remates:{equipo1:{atajado:1,bloqueado:1},equipo2:{desviado:3}},pases:{equipo1:{completos:120},equipo2:{completos:140}}};
 assert.deepEqual(filasEstadisticas(est).map(f=>[f.nombre,f.local,f.visita]),[['Posesión',47,53],['Remates',2,3],['Pases completos',120,140]]);
 assert.deepEqual(filasEstadisticas({...est,equipos:{equipo1:{lado:'visita'},equipo2:{lado:'local'}}})[0],{nombre:'Posesión',local:53,visita:47,pct:true});
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-est-'));try{fs.mkdirSync(resolve(dir,'.cerritos'));fs.writeFileSync(resolve(dir,'.cerritos/estadisticas.json'),JSON.stringify(est));
  assert.equal(buscarEstadisticas(dir,'final').datos.posesion.equipo1,47);assert.equal(buscarEstadisticas(dir,'entretiempo'),null,'el entretiempo sólo usa datos del 1T');}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('compilar: la animación de entretiempo generada manda sobre entretiempo.* y el resumen final va justo antes de final',async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-compilar-'));
 try{const anim=resolve(dir,'anim');fs.mkdirSync(anim);for(const n of ['inicio.mp4','final.mp4','entretiempo.mp4'])fs.writeFileSync(resolve(anim,n),'x');
  const et=resolve(dir,'et.mp4'),fi=resolve(dir,'fi.mp4'),video=resolve(dir,'v.mp4');for(const f of [et,fi,video])fs.writeFileSync(f,'x');
  const medios=[{id:'m',ruta:video,nombre:'v.mp4',duracion:20}];
  const items=[{id:'i',tipo:'animacion',animacion:'inicio',nombre:'Animación inicial',inicio:0,fin:2,max:2},{id:'a',tipo:'clip',medio:'m',nombre:'v',inicio:0,fin:10,max:20},
   {id:'e',tipo:'animacion',animacion:'entretiempo',nombre:'Entretiempo',inicio:0,fin:8,max:8},{id:'b',tipo:'clip',medio:'m',nombre:'v',inicio:10,fin:20,max:20},{id:'f',tipo:'animacion',animacion:'final',nombre:'Animación final',inicio:0,fin:2,max:2}];
  const fuentes=[];const sonda=async()=>({format:{duration:'10'},streams:[{codec_type:'video',codec_name:'h264',width:1920,height:1080,r_frame_rate:'60/1',pix_fmt:'yuv420p'},{codec_type:'audio',codec_name:'aac',sample_rate:48000,channels:2}]});
  const correr=async args=>{const i=args.indexOf('-i');if(i>=0)fuentes.push(args[i+1]);fs.writeFileSync(args.at(-1),'x');};
  let orden=null;const r=await compilarLinea({items,medios,salida:resolve(dir,'salida.mp4'),animaciones:anim,sonda,correr,placas:{entretiempo:et,final:fi},
   preparar:async(e,out)=>{fs.writeFileSync(out,'x');return {archivo:out};},unir:async(lista,salida)=>{orden=lista;fs.writeFileSync(salida,'x');return {archivo:salida,duraciones:lista.map(()=>1)};}});
  assert.deepEqual(r.marcas.map(m=>m.nombre),['Animación inicial','v','Entretiempo','v','Resumen del partido (estadísticas)','Animación final']);
  assert.ok(fuentes.includes(et),'entretiempo = la animación generada (no entretiempo.* de la carpeta)');assert.ok(fuentes.includes(fi),'resumen final = la animación generada');
  assert.ok(!fuentes.includes(resolve(anim,'entretiempo.mp4')));assert.equal(orden.length,6);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
