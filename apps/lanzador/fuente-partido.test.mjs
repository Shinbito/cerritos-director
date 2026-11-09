// Pestaña YouTube: de dónde sale el partido completo (OBS limpio / OBS programa / iPhone + marcador).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {fuentePartido,prepararSegmentoObs,relojParte,golesParte,configMarcador,relojTimer,datosBarras} from './fuente-partido.mjs';
import {relojEn} from './marcador-nativo.mjs';
import {Biblioteca} from './biblioteca.mjs';import {PartidosCompletos} from './partido-completo.mjs';
const p={fixture_id:'fx-obs',fecha:'2026-11-01',edicion:9,etapa:'Jornada 3',equipo_local:'Cuervos',equipo_visitante:'3 Leches',estado:'finalizado'};
const info={streams:[{codec_type:'video',codec_name:'hevc',width:1920,height:1080,r_frame_rate:'60/1',avg_frame_rate:'60/1',time_base:'1/600',pix_fmt:'yuv420p',duration:'600'}],format:{duration:'600'}};
function temporal(t){const d=fs.mkdtempSync(resolve(os.tmpdir(),'fuente-partido-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;}
function indice(dir,segmentos){fs.mkdirSync(resolve(dir,'.cerritos'),{recursive:true});fs.writeFileSync(resolve(dir,'.cerritos/obs-grabacion.json'),JSON.stringify({segmentos}));}
function segmento(dir,periodo,modo='limpia',extra={}){const archivo=resolve(dir,'obs',`${periodo}T ${modo}.mp4`).replaceAll('\\','/');fs.mkdirSync(resolve(dir,'obs'),{recursive:true});fs.writeFileSync(archivo,'obs');return {id:periodo+modo,modo,fixture:p.fixture_id,periodo,nombre:periodo+'T',inicio:`2026-11-01T1${periodo}:00:00.000Z`,fin:`2026-11-01T1${periodo}:30:00.000Z`,archivo,quitar:[],pausas:0,...extra};}

test('fuente: sin OBS usa el iPhone con marcador; con 1T y 2T limpios usa OBS sin recomprimir',t=>{
 const dir=temporal(t);assert.equal(fuentePartido(dir,p.fixture_id).tipo,'iphone');
 indice(dir,[segmento(dir,1),segmento(dir,2)]);const f=fuentePartido(dir,p.fixture_id);
 assert.equal(f.tipo,'obs');assert.equal(f.modo,'limpia');assert.match(f.texto,/LIMPIA/);assert.equal(f.segmentos.length,2);
 assert.equal(fuentePartido(dir,p.fixture_id,{preferir:'iphone'}).tipo,'iphone');
});
test('fuente: OBS todavía grabando espera; si falta el 2T cae al iPhone (o falla si se exige OBS)',t=>{
 const dir=temporal(t);indice(dir,[segmento(dir,1),{...segmento(dir,2),fin:null}]);assert.match(fuentePartido(dir,p.fixture_id).esperando,/2T/);
 indice(dir,[segmento(dir,1)]);const f=fuentePartido(dir,p.fixture_id);assert.equal(f.tipo,'iphone');assert.match(f.aviso,/2T/);
 assert.match(fuentePartido(dir,p.fixture_id,{preferir:'obs'}).faltan,/2T/);
 // archivo borrado del disco: no se intenta unir
 indice(dir,[segmento(dir,1),segmento(dir,2)]);fs.rmSync(resolve(dir,'obs','2T limpia.mp4'));assert.equal(fuentePartido(dir,p.fixture_id).tipo,'iphone');
});
test('fuente: programa sin Source Record quita repeticiones con concat por copia (inpoint/outpoint)',async t=>{
 const dir=temporal(t);const s={...segmento(dir,1,'programa'),quitar:[{desde:100,hasta:130,escena:'Repeticion'}]};const llamadas=[];
 const r=await prepararSegmentoObs({...s,nombre:'1T'},resolve(dir,'.cerritos'),{sonda:async()=>info,correr:async args=>{llamadas.push({args,lista:fs.readFileSync(args[args.indexOf('-i')+1],'utf8')});fs.writeFileSync(args.at(-1),'sin repeticiones');}});
 assert.equal(llamadas.length,1);assert.ok(llamadas[0].args.includes('copy'));assert.match(llamadas[0].lista,/outpoint 100\.000/);assert.match(llamadas[0].lista,/inpoint 132\.000/);
 assert.ok(r.temporal);assert.ok(fs.existsSync(r.archivo));
 const limpio=await prepararSegmentoObs(segmento(dir,2),resolve(dir,'.cerritos'),{sonda:()=>assert.fail('no mide'),correr:()=>assert.fail('no recomprime')});assert.equal(limpio.metodo,'original');
});
test('marcador del iPhone: reloj desde el timer guardado (pausa y entretiempo) y goles previos/en la parte',()=>{
 const I=1_000_000,ev=[{t:I-5000,estado:'corriendo',periodo:1,segundos_base:0,ultimo_cambio:new Date(I-5000).toISOString()},{t:I+60000,estado:'pausado',periodo:1,segundos_base:65},{t:I+90000,estado:'corriendo',periodo:1,segundos_base:65},{t:I+200000,estado:'entretiempo',periodo:1,segundos_base:175}];
 const r=relojParte({periodo:1,duracion:210,inicio_unix_ms:I},{eventos:ev});
 assert.equal(r.saque,0);assert.equal(r.base,5);assert.deepEqual(r.pausas,[{desde:60,hasta:90,tipo:'pausa'}]);assert.equal(r.fin,200);assert.equal(r.textoFin,'ENTRETIEMPO');assert.equal(r.estimado,false);
 assert.equal(Math.round(relojEn(150,r)),125);assert.equal(relojTimer(ev,1,I+70000).corre,false);
 const g=golesParte([{minuto:0,segundo:2,periodo:1,equipo:'visita'},{minuto:2,segundo:0,periodo:1,equipo:'local'},{minuto:30,periodo:2,equipo:'local'}],r,{duracion:210});
 assert.deepEqual(g.previos,{local:0,visita:1});assert.equal(g.goles.length,1);assert.equal(g.goles[0].lado,'local');assert.equal(Math.round(g.goles[0].t),145);
 // 2T: el reloj de la liga sigue desde el 23:00 y el marcador muestra el 2T desde 00:00; los goles del 1T van al inicial
 const r2=relojParte({periodo:2,duracion:100,inicio_unix_ms:I},{eventos:[{t:I+10000,estado:'corriendo',periodo:2,segundos_base:1380}]});assert.equal(r2.saque,10);assert.equal(r2.base,0);
 const cfg=configMarcador({periodo:2,duracion:100,inicio_unix_ms:I},{partido:p,planilla:{goles:[{minuto:3,periodo:1,equipo:'local'}]},eventos:[{t:I+10000,estado:'corriendo',periodo:2,segundos_base:1380}]});
 assert.deepEqual(cfg.previos,{local:1,visita:0});assert.equal(cfg.local,'Cuervos');assert.equal(cfg.golesPlanilla,undefined);
});
test('marcador del iPhone sin timer: saque al inicio del recorte y el reloj sigue la parte anterior (avisa estimado)',()=>{
 const r=relojParte({periodo:1,segmento:2,duracion:300,edicion:{inicio:4,fin:300}},{previas:[{duracion:500,edicion:{tramos:[{inicio:10,fin:400}]}}]});
 assert.equal(r.saque,4);assert.equal(r.base,390);assert.ok(r.estimado);
});

function trabajo(t,{opts={}}={}){const dir=temporal(t),b=new Biblioteca({raiz:dir});b.abrir(p);const llamadas={unir:[],marcador:[],preparar:[]};
 const c=new PartidosCompletos({produccion:{biblioteca:()=>b},liga:{actual:null},oauth:{estado:()=>({conectado:true})},partido:()=>p,puertos:()=>[],dir:resolve(dir,'local'),sonda:async()=>info,
  unir:async(e,out,o)=>{llamadas.unir.push({e,periodos:o.periodos});fs.writeFileSync(out,'unido');return {archivo:out,duracion:1200,avisos:[]};},
  preparar:async(archivo,salida,edicion)=>{llamadas.preparar.push({archivo,edicion});return {archivo,duracion:600,metodo:'original'};},
  marcador:async(entrada,salida,cfg)=>{llamadas.marcador.push({entrada,cfg});fs.writeFileSync(salida,'con marcador');return {codec:'hevc_falso'};},...opts});
 c.tick=c.tick.bind(c);const j=c.abrir();return {dir,b,c,j,llamadas};}
async function partes(j,c){for(const periodo of [1,2]){const bytes=Buffer.from('iphone '+periodo),a=await j.t.importar({nombre:`IMG_${periodo}.MOV`,modificado:periodo,bytes:bytes.length,camara:'iPhone 1',periodo,segmento:1,ultimo_del_periodo:true});await j.t.bloque(a.id,0,bytes);await c.confirmar(a.id,j);}}

test('YouTube: con la grabación limpia de OBS une esos archivos tal cual, sin marcador ni planilla',async t=>{
 const {j,c,llamadas}=trabajo(t);await partes(j,c);indice(j.b.dir,[segmento(j.b.dir,1),segmento(j.b.dir,2)]);
 assert.equal(c.estado().actual.fuente.tipo,'obs');assert.match(c.estado().actual.fuente.texto,/LIMPIA/);assert.equal(c.plan().items.filter(i=>i.tipo==='obs').length,2);
 j.d.pedidos.unir=true;await c.tick();
 assert.equal(j.d.error,undefined);assert.equal(llamadas.marcador.length,0);assert.equal(llamadas.preparar.length,0);
 assert.deepEqual(llamadas.unir[0].e.map(f=>f.split('/').at(-1)),['1T limpia.mp4','2T limpia.mp4']);assert.deepEqual(llamadas.unir[0].periodos,[1,2]);
 assert.equal(j.d.unido.fuente.tipo,'obs');assert.equal(c.estado().actual.unido.fuente.modo,'limpia');
});
test('YouTube: sin OBS quema el marcador en cada parte del iPhone antes de recortar y exige la planilla',async t=>{
 const {j,c,llamadas}=trabajo(t);await partes(j,c);j.d.pedidos.unir=true;await c.tick();
 assert.match(j.d.error,/planilla/);assert.equal(llamadas.unir.length,0);
 j.d.planilla={goles:[{minuto:5,segundo:0,periodo:1,equipo:'visita'}]};j.d.error=null;j.d.reintentos=0;j.d.proximo=0;j.d.pedidos.unir=true;await c.tick();
 assert.equal(llamadas.marcador.length,2);assert.equal(llamadas.marcador[0].cfg.local,'Cuervos');assert.equal(llamadas.marcador[0].cfg.goles[0].lado,'visita');assert.deepEqual(llamadas.marcador[1].cfg.previos,{local:0,visita:1});
 assert.ok(llamadas.preparar.every(x=>/[\\/]\.cerritos[\\/]marcador[\\/]/.test(x.archivo)),'se recorta el video CON marcador');
 assert.equal(llamadas.unir.length,1);assert.equal(j.d.unido.fuente.tipo,'iphone');assert.ok(j.d.unido.avisos.some(a=>/estimado/.test(a)));
 // otra unión con lo mismo reusa el marcador ya quemado
 j.d.unido=null;j.d.pedidos.unir=true;await c.tick();assert.equal(llamadas.marcador.length,2);assert.equal(llamadas.unir.length,2);
});
test('YouTube: la fuente se elige en la configuración y se muestra en la pestaña',async t=>{
 const {c}=trabajo(t);assert.throws(()=>c.configurar({fuente:'otra'}),/Fuente/);assert.equal(c.configurar({fuente:'iphone'}).config.fuente,'iphone');
 const vista=fs.readFileSync(new URL('./completo-vista.mjs',import.meta.url),'utf8');assert.ok(vista.includes('name="fuente"')&&vista.includes('fuente-video'));
});
test('highlight: el ángulo "Al aire" del Replay Buffer no pide original del iPhone',async t=>{
 const {fuentesExportacion}=await import('./originales-clips.mjs');const dir=temporal(t),b=new Biblioteca({raiz:dir});b.abrir(p);
 const c={id:'g',tipo:'gol',archivo:'aire.mp4',camara:'Al aire',duracion:5,archivos:[{archivo:'aire.mp4',camara:'Al aire'},{archivo:'cam.mp4',camara:'iPhone 1',duracion:5}]};
 const [f]=fuentesExportacion(b,c);assert.equal(f.origen,'aire');assert.equal(f.camara,'Al aire');
});
test('autogol: equipo = del jugador y suma al rival; el marcador quemado termina igual que el fixture',async()=>{
 const {marcadorGoles}=await import('./goles.mjs');const {metadatosYoutube}=await import('./youtube.mjs');const {Liga}=await import('./liga.mjs');
 // fixture 2-1: gol local, autogol de un jugador de 3 Leches (visita) que suma al local, gol de visita en el 2T
 const fixture={...p,goles_local:2,goles_visitante:1};
 const goles=[{id:'a',minuto:3,segundo:0,periodo:1,equipo:'local'},{id:'b',minuto:10,segundo:0,periodo:1,equipo:'visita',en_contra:true},{id:'c',minuto:30,segundo:0,periodo:2,equipo:'visita'}];
 assert.deepEqual(marcadorGoles(goles),{local:2,visita:1});
 const I=1_000_000,ev1=[{t:I,estado:'corriendo',periodo:1,segundos_base:0}],ev2=[{t:I,estado:'corriendo',periodo:2,segundos_base:1380}];
 const c1=configMarcador({periodo:1,duracion:23*60,inicio_unix_ms:I},{partido:fixture,planilla:{goles},eventos:ev1});
 assert.deepEqual(c1.goles.map(g=>g.lado),['local','local']);assert.deepEqual(c1.previos,{local:0,visita:0});
 const c2=configMarcador({periodo:2,duracion:23*60,inicio_unix_ms:I},{partido:fixture,planilla:{goles},eventos:ev2});
 const final={local:c2.previos.local+c2.goles.filter(g=>g.lado==='local').length,visita:c2.previos.visita+c2.goles.filter(g=>g.lado==='visita').length};
 assert.deepEqual(final,{local:fixture.goles_local,visita:fixture.goles_visitante});
 // barras de la página oficial: ahí equipo = beneficiado y equipo_jugador = el del autor
 const autogol=datosBarras(fixture,{goles}).goles.find(g=>g.id==='b');assert.equal(autogol.equipo,'Cuervos');assert.equal(autogol.equipo_jugador,'3 Leches');assert.ok(autogol.autogol);
 // descripción de YouTube sin marcador del fixture cuenta igual
 assert.match(metadatosYoutube({...p,goles_local:undefined,goles_visitante:undefined},{goles,equipos:{local:{jugadores:[]},visita:{jugadores:[]}}}).snippet.description,/Cuervos 2 - 1 3 Leches/);
 // liga simulada: el autogol queda con el equipo del jugador
 const l=new Liga({mock:true});await l.login('a@b.cl','x');const v=Object.values(l.equipos).find(e=>e.jugadores.length)&&l.equipos.visita.jugadores[0];
 if(v){const g=await l.gol({fixture_id:l.actual.fixture_id,jugador_id:v.id,en_contra:true,minuto:5,periodo:1});assert.equal(g.equipo,'visita');assert.deepEqual(marcadorGoles([g]),{local:1,visita:0});}
});
test('aviso al cerrar: trabajoActivo mira lo que corre en memoria y un «Compilando…» guardado tras un cierre forzado no queda pegado',t=>{
 const dir=temporal(t),b=new Biblioteca({raiz:dir});b.abrir(p);
 const nuevo=()=>new PartidosCompletos({produccion:{biblioteca:()=>b},liga:{actual:null},oauth:{estado:()=>({conectado:true})},partido:()=>p,puertos:()=>[],dir:resolve(dir,'local')});
 const c=nuevo(),j=c.abrir(p);assert.equal(c.estado().trabajos[0].trabajoActivo,null,'sin nada corriendo no avisa');
 j.compilacion={tipo:'partido',estado:'trabajando',porcentaje:42.4};assert.match(c.estado().trabajos[0].trabajoActivo,/compilando el partido \(42 %\)/);
 j.compilacion={tipo:'partido',estado:'en_cola'};assert.match(c.seguro(j).trabajoActivo,/en cola/);
 j.compilacion=null;j.progresoHighlight={activo:true};assert.match(c.seguro(j).trabajoActivo,/highlight/);
 j.progresoHighlight=null;c.actual=j;j.d.estado='Quemando marcador · 1T parte 1';assert.match(c.seguro(j).trabajoActivo,/quemando marcador/,'la unión del partido también avisa');c.actual=null;
 // la app se cerró a medias compilando: al reabrir no queda «Compilando…» (que antes hacía avisar en cada cierre)
 j.d.estado='Compilando la línea de tiempo';c.guardar(j);
 const c2=nuevo(),j2=c2.abrir(p);assert.match(j2.d.estado,/interrumpida/);assert.equal(c2.seguro(j2).trabajoActivo,null);
 // sin partido elegido el estado igual lista los trabajos (antes respondía 400 y el aviso no veía nada)
 const c3=new PartidosCompletos({produccion:{biblioteca:()=>b},liga:{actual:null},oauth:{estado:()=>({})},partido:()=>null,puertos:()=>[],dir:resolve(dir,'local')});
 const e=c3.estado();assert.equal(e.actual,null);assert.match(e.error,/Elige un partido/);assert.equal(e.trabajos.length,1);
});
