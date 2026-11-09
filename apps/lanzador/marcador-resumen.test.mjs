import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {estadoMarcador,textoRelojEn,destelloGol,claveEstado} from './marcador-estado.mjs';
import {tramosMarcador,tramosCorriendo,latido,argsMarcadorHtml} from './marcador-html.mjs';
import {contenidoResumen,filasEstadisticas,buscarEstadisticas,htmlResumen,firmaResumen} from './animacion-resumen.mjs';
import {compilarLinea} from './linea-media.mjs';
import {relojEn} from './marcador-nativo.mjs';
import {periodos,periodosPorMedio,validarLinea} from './linea-modelo.mjs';
import {EditorLinea} from './linea-editor.mjs';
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
   {id:'e',tipo:'animacion',animacion:'entretiempo',nombre:'Entretiempo',inicio:0,fin:8,max:8},{id:'b',tipo:'clip',medio:'m',nombre:'v',inicio:10,fin:20,max:20},{id:'r',tipo:'animacion',animacion:'resumenPartido',nombre:'Resumen del partido (estadísticas)',inicio:0,fin:8,max:8},{id:'f',tipo:'animacion',animacion:'final',nombre:'Animación final',inicio:0,fin:2,max:2}];
  const fuentes=[];const sonda=async()=>({format:{duration:'10'},streams:[{codec_type:'video',codec_name:'h264',width:1920,height:1080,r_frame_rate:'60/1',pix_fmt:'yuv420p'},{codec_type:'audio',codec_name:'aac',sample_rate:48000,channels:2}]});
  const correr=async args=>{const i=args.indexOf('-i');if(i>=0)fuentes.push(args[i+1]);fs.writeFileSync(args.at(-1),'x');};
  let orden=null;const r=await compilarLinea({items,medios,salida:resolve(dir,'salida.mp4'),animaciones:anim,sonda,correr,placas:{entretiempo:et,final:fi},
   preparar:async(e,out)=>{fs.writeFileSync(out,'x');return {archivo:out};},unir:async(lista,salida)=>{orden=lista;fs.writeFileSync(salida,'x');return {archivo:salida,duraciones:lista.map(()=>1)};}});
  assert.deepEqual(r.marcas.map(m=>m.nombre),['Animación inicial','v','Entretiempo','v','Resumen del partido (estadísticas)','Animación final']);
  assert.ok(fuentes.includes(et),'entretiempo = la animación generada (no entretiempo.* de la carpeta)');assert.ok(fuentes.includes(fi),'resumen final = la animación generada');
  assert.ok(!fuentes.includes(resolve(anim,'entretiempo.mp4')));assert.equal(orden.length,6);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('periodo del marcador: manual por video manda; entretiempo al inicio no pasa todo a 2T; reloj sigue del video anterior del mismo tiempo',()=>{
 const A=(id,an)=>({id,tipo:'animacion',animacion:an,nombre:an,inicio:0,fin:3,max:3}),C=(id,medio,extra={})=>({id,tipo:'clip',medio,nombre:medio,inicio:0,fin:10,max:600,...extra});
 assert.deepEqual(periodos([A('i','inicio'),C('a','m1'),A('e','entretiempo'),C('b','m2')]),{a:1,b:2});
 assert.deepEqual(periodos([A('i','inicio'),A('e','entretiempo'),C('a','m1')]),{a:1},'entretiempo sin clips antes');
 assert.deepEqual(periodos([A('i','inicio'),C('a','m1'),A('e','entretiempo'),C('b','m2',{periodoManual:1})]),{a:1,b:1},'manual manda');
 const medios=[{id:'m1',duracion:600},{id:'m2',duracion:600},{id:'m3',duracion:600}];
 assert.equal(validarLinea([C('b','m2',{periodoManual:2})],medios)[0].periodoManual,2,'se guarda');
 const items=[C('a','m1'),A('e','entretiempo'),C('b','m2',{periodoManual:1}),C('c','m3')];assert.deepEqual(periodosPorMedio(items),{m1:1,m2:1,m3:2});
 const j={b:{dir:'.'},d:{partido:{equipo_local:'L',equipo_visitante:'V'},linea:{medios,items,opciones:{}}},t:{lista:()=>[]}};const ed=new EditorLinea({completos:{}});
 const {cfg}=ed.cfgMarcador(j,items,{goles:[]},[],medios[1],1);assert.equal(cfg.periodo,1);assert.equal(cfg.base,10,'sigue donde terminó lo usado (10 s) del video anterior del 1T');
 assert.equal(ed.cfgMarcador(j,items,{goles:[]},[],medios[2],2).cfg.base,0,'el primer video del 2T parte en 0');
});
test('2T con 3 videos seguidos: el reloj sigue desde donde terminó lo usado del anterior (recortes y ajuste manual)',()=>{
 const A=(id,an)=>({id,tipo:'animacion',animacion:an,nombre:an,inicio:0,fin:3,max:3}),C=(id,medio,inicio,fin)=>({id,tipo:'clip',medio,nombre:medio,inicio,fin,max:600});
 const medios=[{id:'m1',duracion:600},{id:'m2',duracion:600},{id:'m3',duracion:600},{id:'m4',duracion:600}];
 // m2: usa 10-100 y 120-300 (se cortaron 20 s); m3: usa 30-200; m4: usa 0-50
 const items=[C('a','m1',0,600),A('e','entretiempo'),C('b','m2',10,100),C('b2','m2',120,300),C('c','m3',30,200),C('d','m4',0,50)];
 const j={b:{dir:'.'},d:{partido:{equipo_local:'L',equipo_visitante:'V'},linea:{medios,items,opciones:{}}},t:{lista:()=>[]}};const ed=new EditorLinea({completos:{}});
 const cfg=id=>ed.cfgMarcador(j,items,{goles:[]},[],medios.find(m=>m.id===id),2).cfg;
 assert.equal(Math.round(relojEn(10,cfg('m2'))),0,'el 2T parte en 0 al inicio de lo usado');assert.equal(Math.round(relojEn(300,cfg('m2'))),270,'90 + 180 s usados (lo cortado no cuenta)');
 assert.equal(Math.round(relojEn(30,cfg('m3'))),270,'m3 sigue donde terminó m2');assert.equal(Math.round(relojEn(200,cfg('m3'))),440);
 assert.equal(Math.round(relojEn(0,cfg('m4'))),440,'m4 sigue donde terminó m3');
 j.d.linea.ajustesReloj={m2:{video_s:10,reloj_s:300}};
 assert.equal(Math.round(relojEn(30,cfg('m3'))),570,'respeta el ajuste manual del video anterior');assert.equal(Math.round(relojEn(0,cfg('m4'))),740);
});
test('marcador: argumentos de codificación por tarjeta (AMF en Windows, VideoToolbox en Mac) en una sola pasada',async()=>{
 const {argsCodec,elegirCodificador}=await import('./marcador-nativo.mjs');
 const amf=argsCodec('hevc_amf',{bitrate:12e6});assert.deepEqual(amf.slice(0,2),['-c:v','hevc_amf']);assert.ok(amf.includes('balanced'));assert.ok(amf.includes('20000k'),'mínimo 20 Mbps');
 const vt=argsCodec('hevc_videotoolbox',{bitrate:40e6});assert.deepEqual(vt.slice(0,2),['-c:v','hevc_videotoolbox']);assert.ok(vt.includes('40000k'));assert.ok(!vt.includes('-threads'),'sin limitar hilos');
 const probadas=[];assert.equal(await elegirCodificador({plataforma:'darwin',correr:async a=>{probadas.push(a[a.indexOf('-c:v')+1]);}}),'hevc_videotoolbox');
 assert.equal(await elegirCodificador({plataforma:'win32',correr:async a=>{if(!/amf/.test(a[a.indexOf('-c:v')+1]))throw Error('x');}}),'hevc_amf');
 const a=argsMarcadorHtml('in.mov','out.mp4',{lista:'l.txt',duracion:60,codec:'hevc_videotoolbox',decodificar:'videotoolbox'});const args=a.args('f.txt');
 assert.deepEqual(args.slice(0,4),['-hwaccel','videotoolbox','-i','in.mov']);assert.equal(args.filter(x=>x==='-c:v').length,1,'una sola codificación');assert.ok(args.includes('copy'),'audio por copia');
});
test('línea: el resumen del partido es un bloque antes de la final (también en líneas viejas) y el entretiempo se pega solo entre 1T y 2T',async()=>{
 const {conAnimaciones}=await import('./linea-modelo.mjs');
 const C=(id,extra)=>({id,tipo:'clip',medio:id,nombre:id,inicio:0,fin:10,max:10,...extra});
 const vieja=[C('a',{periodo:1}),C('b',{periodoManual:2})];
 const l=conAnimaciones(vieja,{inicio:{duracion:3},final:{duracion:3},resumen:{duracion:8},entretiempo:{duracion:8}});
 assert.deepEqual(l.map(i=>i.animacion||i.id),['inicio','a','entretiempo','b','resumenPartido','final']);
 const sin=conAnimaciones(l,{inicio:{duracion:3},final:{duracion:3},resumen:null});assert.ok(!sin.some(i=>i.animacion==='resumenPartido'),'casilla desmarcada: se quita');
 const otro=conAnimaciones(l,{inicio:{duracion:3},final:{duracion:3}});assert.ok(otro.some(i=>i.animacion==='resumenPartido'),'sin la opción no se toca');
});
test('cola entre partidos: si compila OTRO partido (o una unión), «Compilar» queda en cola, muestra su avance y parte solo',async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-cola-'));
 try{const video=resolve(dir,'v.mp4');fs.writeFileSync(video,'x');
  const nuevo=(fx)=>{const d={partido:{fixture_id:fx,equipo_local:'L'+fx,equipo_visitante:'V'+fx},config:{},youtube:{},highlightYoutube:{},pedidos:{},linea:{medios:[{id:'m',ruta:video,nombre:'v.mp4',duracion:10}],items:[{id:'a',tipo:'clip',medio:'m',nombre:'v',inicio:0,fin:10,max:10}],opciones:{marcador:false,resumen:false}}};
   return {b:{dir,archivo:n=>resolve(dir,n),highlight(){},lista:()=>({clips:[],highlight:null})},d,t:{lista:()=>[],ruta:()=>null}};};
  const j1=nuevo(820),j2=nuevo(821);j1.compilacion={tipo:'partido',estado:'trabajando',porcentaje:85,detalle:'Marcador en 4 videos'};
  const completos={trabajos:new Map([['820',j1],['821',j2]]),abrir:()=>j2,guardar(){},editable(){},ocupado:true,actual:j1,planillaDe:async()=>({goles:[]}),oauth:{estado:()=>({})}};
  let compilados=0;const ed=new EditorLinea({completos,compilarFn:async({salida})=>{compilados++;fs.writeFileSync(salida,'x');return {duracion:10,duraciones:[10],marcas:[]};},renderizar:async()=>({ok:false}),generarResumenFn:async(c,f)=>{fs.mkdirSync(resolve(f,'..'),{recursive:true});fs.writeFileSync(f,'x');return f;},obsFn:async()=>null});
  const r=await ed.compilar(821,'partido');assert.equal(r.encolado,true);assert.equal(j2.compilacion.estado,'en_cola');assert.match(j2.compilacion.detalle,/L820 vs V820/);
  const e=await ed.estado(821);assert.equal(e.otraCompilacion.porcentaje,85,'se ve el avance del otro partido');
  completos.ocupado=false;completos.actual=null;j1.compilacion={...j1.compilacion,estado:'listo'};
  for(let i=0;i<40&&compilados===0;i++)await new Promise(r=>setTimeout(r,250));await ed.ultimo;
  assert.equal(compilados,1,'la compilación en cola partió sola');assert.equal(j2.d.ultimaCompilacion.estado,'listo');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('formato del partido: el respaldo por CPU conserva HEVC/H.264 y el audio/fps se ajustan sólo si difieren',async()=>{
 const {familiaCodec}=await import('./marcador-html.mjs');const {argsCodec}=await import('./marcador-nativo.mjs');
 assert.equal(familiaCodec('hevc_amf'),'hevc');assert.equal(familiaCodec('libx265'),'hevc');assert.equal(familiaCodec('h264_amf'),'h264');assert.equal(familiaCodec('hevc'),'hevc');
 assert.deepEqual(argsCodec('libx265').slice(0,2),['-c:v','libx265']);
 const igual=argsMarcadorHtml('in.mov','o.mp4',{lista:'l.txt',duracion:10,codec:'hevc_amf'}).args('f');assert.ok(igual.includes('copy'),'audio por copia si calza');
 const otro=argsMarcadorHtml('in.mov','o.mp4',{lista:'l.txt',duracion:10,codec:'hevc_amf',fps:60,audio:{ar:44100,ac:2}});assert.match(otro.filtro,/fps=60/);const a=otro.args('f');assert.equal(a[a.indexOf('-ar')+1],'44100');
 // Video sin audio (cámara del iPhone sin micrófono): pista de silencio del largo del video, mapeada desde esa entrada.
 const mudo=argsMarcadorHtml('in.mov','o.mp4',{lista:'l.txt',duracion:10,codec:'hevc_amf',audio:{ar:44100,ac:2,silencio:true}}).args('f');
 assert.ok(mudo.some(x=>/^anullsrc=r=44100:cl=stereo$/.test(x)),'entrada de silencio');assert.equal(mudo[mudo.lastIndexOf('-map')+1],'2:a');assert.ok(!mudo.includes('0:a?'));
});
test('compilar: doble clic mientras se lee la planilla no arranca dos compilaciones (la segunda queda encolada)',async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-doble-'));
 try{const video=resolve(dir,'v.mp4');fs.writeFileSync(video,'x');
  const d={partido:{fixture_id:830,equipo_local:'L',equipo_visitante:'V'},config:{},youtube:{},highlightYoutube:{},pedidos:{},linea:{medios:[{id:'m',ruta:video,nombre:'v.mp4',duracion:10}],items:[{id:'a',tipo:'clip',medio:'m',nombre:'v',inicio:0,fin:10,max:10}],opciones:{marcador:true,resumen:false}}};
  const j={b:{dir,archivo:n=>resolve(dir,n),highlight(){},lista:()=>({clips:[],highlight:null})},d,t:{lista:()=>[],ruta:()=>null}};
  // la planilla tarda: antes los dos clics pasaban los chequeos durante esta espera
  let soltar;const espera=new Promise(r=>soltar=r);
  const completos={trabajos:new Map([['830',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,actual:null,planillaDe:async()=>{await espera;return {goles:[]};},oauth:{estado:()=>({})}};
  let compilados=0;const ed=new EditorLinea({completos,compilarFn:async({salida})=>{compilados++;fs.writeFileSync(salida,'x');return {duracion:10,duraciones:[10],marcas:[]};},renderizar:async()=>({ok:false}),generarResumenFn:async(c,f)=>{fs.mkdirSync(resolve(f,'..'),{recursive:true});fs.writeFileSync(f,'x');return f;},obsFn:async()=>null});
  const p1=ed.compilar(830,'partido');const p2=ed.compilar(830,'partido');
  assert.equal(completos.ocupado,true,'el trabajo queda reservado enseguida');
  soltar();await p1;const r2=await p2;assert.equal(r2.encolado,true,'el segundo clic se encola');
  await ed.ultimo;for(let i=0;i<40&&compilados<2;i++)await new Promise(r=>setTimeout(r,50));await ed.ultimo;
  assert.equal(compilados,2,'una compilación y luego la encolada, nunca dos a la vez');assert.equal(completos.ocupado,false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
