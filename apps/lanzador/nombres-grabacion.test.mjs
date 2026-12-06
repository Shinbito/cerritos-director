// Nombres de las grabaciones del partido en vivo: "<fecha> <local> vs <visita> - <1T|2T> parte <n> - <camara>.mp4".
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve,sep} from 'node:path';
import {nombreGrabacion,nombreLibre,limpiarNombre,sugerirPartes,nombreParte} from './partes-modelo.mjs';
import {nombreTramo} from './en-vivo-media.mjs';
import {nombreSegmento} from './obs-grabacion.mjs';
import {Transferencias} from './transferencias.mjs';
import {Iphones,partidoContexto} from './iphones.mjs';
import {textoContexto,estadoCabina} from './cabina.mjs';

const P={fixture_id:901,equipo_local:'Pulmone Sucio',equipo_visitante:'Cuervos',fecha:'2026-11-10'};

test('nombres: formato del pedido, tildes, Ñ, espacios y 2T',()=>{
 assert.equal(nombreGrabacion(P,{periodo:1,parte:1,camara:'gimbal'}),'2026-11-10 Pulmone Sucio vs Cuervos - 1T parte 1 - gimbal.mp4');
 assert.equal(nombreGrabacion({...P,equipo_local:'Pulmón  Sucio ',equipo_visitante:'Ñuñoa'},{periodo:2,parte:3,camara:'iPhone 2'}),'2026-11-10 Pulmón Sucio vs Ñuñoa - 2T parte 3 - iPhone 2.mp4');
 // tilde descompuesta (NFD, como la manda macOS) queda compuesta (NFC)
 assert.equal(nombreGrabacion({...P,equipo_local:'Pulmón'},{camara:'x'}),'2026-11-10 Pulmón vs Cuervos - 1T parte 1 - x.mp4');
});
test('nombres: caracteres problemáticos, nombres largos y sin partido',()=>{
 assert.equal(limpiarNombre('  A/B: "x" %20 #1\t?* '),'A B x 20 1');
 const largo=nombreGrabacion({...P,equipo_local:'X'.repeat(120)},{camara:'C'.repeat(90)});
 assert.equal(largo,`2026-11-10 ${'X'.repeat(50)} vs Cuervos - 1T parte 1 - ${'C'.repeat(40)}.mp4`);assert.ok(largo.length<160);
 assert.equal(nombreGrabacion(null,{}),null,'sin partido elegido: se deja el nombre de siempre');
 assert.equal(nombreGrabacion({fixture_id:901},{}),null,'sin equipos');
 assert.equal(nombreGrabacion({...P,fecha:null},{fecha:new Date(2026,10,9,23,59)}),'2026-11-09 Pulmone Sucio vs Cuervos - 1T parte 1.mp4','sin fecha del fixture: el día que se graba');
});
test('nombres: colisión agrega sufijo y la importación reconoce tiempo y orden',()=>{
 const usados=new Set(['a.mp4','a (2).mp4']);assert.equal(nombreLibre('a.mp4',n=>usados.has(n)),'a (3).mp4');assert.equal(nombreLibre('b.mp4',n=>usados.has(n)),'b.mp4');
 const l=sugerirPartes(['2026-11-10 A vs B - 2T parte 1 - gimbal.mp4','2026-11-10 A vs B - 1T parte 10 - gimbal.mp4','2026-11-10 A vs B - 1T parte 2 - gimbal (2).mp4',
  'Cerritos 901 - 1T parte 3 - iPhone 1.mp4','X - 1T (4).mp4','X - 2T.mp4','IMG_1721.MOV','2026-11-10 A vs B - 1T parte 1 - OBS programa.mkv']);
 const m=Object.fromEntries(l.map(x=>[x.nombre,[x.periodo,x.segmento]]));
 assert.deepEqual(m['2026-11-10 A vs B - 2T parte 1 - gimbal.mp4'],[2,1]);assert.deepEqual(m['2026-11-10 A vs B - 1T parte 10 - gimbal.mp4'],[1,10]);
 assert.deepEqual(m['2026-11-10 A vs B - 1T parte 2 - gimbal (2).mp4'],[1,2]);assert.deepEqual(m['Cerritos 901 - 1T parte 3 - iPhone 1.mp4'],[1,3]);
 assert.deepEqual(m['X - 1T (4).mp4'],[1,4],'formato antiguo');assert.deepEqual(m['X - 2T.mp4'],[2,1]);assert.deepEqual(m['IMG_1721.MOV'],[null,null]);
 assert.deepEqual(m['2026-11-10 A vs B - 1T parte 1 - OBS programa.mkv'],[1,1]);
 assert.ok(l.findIndex(x=>/1T parte 2 /.test(x.nombre))<l.findIndex(x=>/1T parte 10/.test(x.nombre)),'orden natural');
 assert.equal(nombreParte(P,{periodo:2,segmento:1,camara:'iPhone 1'}),'2026-11-10 Pulmone Sucio vs Cuervos - 2T parte 1 - iPhone 1.mp4');
});
test('nombres: tramos y cápsulas del vivo, VAR (pieza) y sin partido',()=>{
 const tr={n:7,camara:'iPhone 2',rol:'fija',periodo:2,inicio_ms:Date.UTC(2026,10,10,23)};
 assert.equal(nombreTramo(P,tr,{parte:2}),'2026-11-10 Pulmone Sucio vs Cuervos - 2T parte 2 - camara fija iPhone 2.mp4');
 assert.equal(nombreTramo(P,{...tr,rol:'gimbal',camara:'iPhone 1'},{parte:1,pieza:2}),'2026-11-10 Pulmone Sucio vs Cuervos - 2T parte 1 - gimbal iPhone 1 pieza 2.mp4','corte de señal: segunda pieza del tramo');
 assert.equal(nombreTramo(null,tr,{parte:2}),'tramo-007-1.mp4');assert.equal(nombreTramo({fixture_id:901},tr,{pieza:3}),'tramo-007-3.mp4');
 assert.deepEqual(sugerirPartes([nombreTramo(P,tr,{parte:2})]).map(x=>[x.periodo,x.segmento]),[[2,2]]);
});
test('nombres: OBS con el mismo formato (limpio / programa)',()=>{
 assert.equal(nombreSegmento(P,{periodo:2,n:2,modo:'programa',fecha:new Date(2026,10,10)}),'2026-11-10 Pulmone Sucio vs Cuervos - 2T parte 2 - OBS programa');
 assert.equal(nombreSegmento(null,{fecha:new Date(2026,10,10)}),'2026-11-10 Local vs Visita - 1T parte 1 - OBS limpio','sin partido: como antes, Local vs Visita');
});
test('nombres: la copia del iPhone al PC no pisa un archivo suelto con el mismo nombre',async t=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-nombres-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const tr=new Transferencias(dir,901,{partido:P});
 const suelto=resolve(dir,'partido/iPhone 1/2026-11-10 Pulmone Sucio vs Cuervos - 1T parte 1 - iPhone 1.mp4');fs.mkdirSync(resolve(suelto,'..'),{recursive:true});fs.writeFileSync(suelto,'otro');
 const ack=await tr.importar({nombre:'Cerritos-2026-11-10_20-00-00.mp4',bytes:4,modificado:1,camara:'iPhone 1',periodo:1,segmento:1,ultimo_del_periodo:true});
 await tr.bloque(ack.id,0,Buffer.from('vide'));await tr.confirmar(ack.id);
 const a=tr.buscar(ack.id);assert.equal(a.archivo,'iPhone 1/2026-11-10 Pulmone Sucio vs Cuervos - 1T parte 1 - iPhone 1 (2).mp4');
 assert.equal(fs.readFileSync(suelto,'utf8'),'otro','no se pisa');assert.equal(fs.readFileSync(tr.ruta(a),'utf8'),'vide');
 await tr.confirmar(ack.id);assert.equal(tr.buscar(ack.id).archivo,a.archivo,'confirmar de nuevo no cambia el nombre');
});
test('contexto del partido: se envía al elegir, al reconectar y al cambiar de tiempo, con reintentos y estado en la cabina',async()=>{
 let actual={...P,estado:'corriendo',periodo:1},conectado=true,falla=1,reloj=1000;const enviados=[];
 const i=new Iphones(()=>[8090],{esperar:async()=>{},contexto:()=>actual,alAviso:()=>{},fetchFn:async(url,op)=>{const u=new URL(url);
  if(u.pathname==='/estado'){if(!conectado)throw Error('sin cable');return {ok:true,json:async()=>({conectado:true,grabando:false})};}
  if(u.pathname==='/contexto'){if(falla>0){falla--;return {ok:false,status:502};}enviados.push(JSON.parse(op.body));return {ok:true,status:200};}
  return {ok:true};}});
 i.ahora=()=>reloj;await i.estado();await i.sincronizarContexto();
 assert.equal(enviados.length,0);let [e]=await i.estado();assert.equal(e.contexto.ok,false,'falló: la cabina lo muestra');
 await i.sincronizarContexto();assert.equal(enviados.length,0,'espera antes de reintentar (no frena las órdenes de grabar)');
 reloj+=5000;await i.sincronizarContexto();
 assert.equal(enviados.length,1,'reintento');assert.equal(enviados[0].camara,'iPhone 1');assert.equal(enviados[0].equipo_local,'Pulmone Sucio');assert.equal(enviados[0].cerrar_periodo,false);
 [e]=await i.estado();assert.equal(e.contexto.ok,true);assert.match(textoContexto(e),/contexto OK: Pulmone Sucio vs Cuervos 1T/);
 await i.sincronizarContexto();assert.equal(enviados.length,1,'sin cambios no se repite');
 actual={...actual,periodo:2};await i.sincronizarContexto();assert.equal(enviados.at(-1).periodo,2,'cambio de tiempo');
 conectado=false;await i.estado();conectado=true;await i.estado();await i.sincronizarContexto();assert.equal(enviados.length,3,'al reconectar se vuelve a mandar');
 actual={...actual,estado:'entretiempo'};await i.estado();i.contextosEnviados.clear();await i.sincronizarContexto();assert.equal(enviados.length,3,'en entretiempo no se manda (cerraría o reabriría el tiempo)');
 // falla siempre: queda marcado en la cabina y se reintenta más tarde
 actual={...actual,estado:'corriendo',fixture_id:902};falla=99;await i.sincronizarContexto();reloj+=60000;await i.sincronizarContexto();[e]=await i.estado();
 assert.equal(e.contexto.ok,false);assert.equal(e.contexto.intentos,2);assert.match(textoContexto(e),/SIN CONTEXTO/);assert.ok(estadoCabina({camaras:[e],obs:true}).avisos.some(a=>/sin contexto del partido/.test(a)));
});

// ---- Correcciones de la revisión de Codex (GPT_REVISION_NOMBRES_CAMARA.md) ----
test('revisión 1: la barra invertida y ".." no crean carpetas ni salen de la carpeta del partido',async t=>{
 assert.equal(limpiarNombre('Club\\Barrio'),'Club Barrio');assert.equal(limpiarNombre('..\\..\\x'),'.. .. x');assert.equal(limpiarNombre('..'),'');
 const n=nombreGrabacion({...P,equipo_local:'Club\\Barrio/Norte',equipo_visitante:'..\\Sur'},{camara:'iPhone\\1'});
 assert.ok(!/[\\/]/.test(n),n);assert.equal(n,'2026-11-10 Club Barrio Norte vs .. Sur - 1T parte 1 - iPhone 1.mp4');
 assert.equal(nombreGrabacion({...P,equipo_visitante:'..'},{}),null,'un equipo que queda vacío: nombre de siempre');
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-nombres-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const tr=new Transferencias(dir,901,{partido:P}),base=resolve(dir,'partido');
 // ".." como cámara ya lo rechaza el anuncio; una cámara que termina en punto queda en una carpeta sin el punto
 for(const camara of ['..','.','../x','..\\x'])await assert.rejects(tr.importar({nombre:'x.mp4',bytes:2,modificado:1,camara,periodo:1,segmento:1}),/inválido/,camara);
 const ack=await tr.importar({nombre:'x.mp4',bytes:2,modificado:1,camara:'iPhone 1..',periodo:1,segmento:1,ultimo_del_periodo:false});
 await tr.bloque(ack.id,0,Buffer.from('ok'));await tr.confirmar(ack.id);const a=tr.buscar(ack.id);
 assert.equal(a.archivo,'iPhone 1/2026-11-10 Pulmone Sucio vs Cuervos - 1T parte 1 - iPhone 1.mp4');assert.ok(tr.ruta(a).startsWith(base+sep));assert.ok(fs.existsSync(tr.ruta(a)));
});
test('revisión 2: OBS (programa) recibe un nombre libre ANTES de grabar y sin "Sobrescribir si existe"',async()=>{
 const {crearObsFalso}=await import('./obs-falso.mjs');const {GrabacionOBS}=await import('./obs-grabacion.mjs');
 const obs=crearObsFalso({plugin:false,perfil:{Output:{Mode:'Simple',FilenameFormatting:'%CCYY-%MM-%DD %hh-%mm-%ss',OverwriteIfExists:'true'}}});
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-obs-'));
 try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,esperar:()=>Promise.resolve()});await g.detectar();
  const pedido=nombreSegmento({...P,estado:'corriendo',periodo:1},{periodo:1,n:1,modo:'programa',fecha:new Date()});
  fs.mkdirSync(resolve(dir,'obs'),{recursive:true});fs.writeFileSync(resolve(dir,'obs',pedido+'.mkv'),'de antes');fs.writeFileSync(resolve(dir,'obs',pedido+' (2).mp4'),'otro');
  const original=obs.pedir;let pisarAlArrancar;g.pedir=async(t,d)=>{if(t==='StartRecord')pisarAlArrancar=obs.estado.perfil.Output.OverwriteIfExists;return original(t,d);};
  await g.aplicar(true,{...P,estado:'corriendo',periodo:1});
  assert.equal(g.seg.nombre,pedido+' (3)','se salta los nombres ocupados con cualquier extensión');
  assert.match(obs.estado.grabacion.archivo,/ - 1T parte 1 - OBS programa \(3\)\.mkv$/,'OBS graba con el nombre libre');
  assert.equal(pisarAlArrancar,'false','OBS arranca sin sobrescribir');assert.equal(obs.estado.perfil.Output.OverwriteIfExists,'true','y se restaura el ajuste del usuario');
  assert.equal(fs.readFileSync(resolve(dir,'obs',pedido+'.mkv'),'utf8'),'de antes');
  assert.deepEqual(sugerirPartes([g.seg.nombre+'.mkv']).map(x=>[x.periodo,x.segmento]),[[1,1]],'la importación lo sigue reconociendo');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
// receptor falso: /estado con conectado configurable y /contexto con respuestas en cola (por defecto 200)
function receptor({puertos=[8090],respuestas=[]}={}){
 const r={puertos,conectado:true,grabando:false,respuestas,enviados:[],ordenes:[],reloj:1000};
 r.i=new Iphones(()=>r.puertos,{esperar:async()=>{},intentos:2,contexto:()=>r.actual,alAviso:()=>{},fetchFn:async(url,op)=>{const u=new URL(url);
  if(u.pathname==='/estado')return {ok:true,json:async()=>({conectado:r.conectado,grabando:r.grabando})};
  if(u.pathname==='/contexto'){const s=r.respuestas.length?r.respuestas.shift():200;if(s===200)r.enviados.push(JSON.parse(op.body));return {ok:s<400,status:s};}
  r.ordenes.push(u.pathname);r.grabando=u.pathname==='/grabar';return {ok:true};}});
 r.i.ahora=()=>r.reloj;r.actual={...P,estado:'corriendo',periodo:1};return r;
}
test('revisión 4: el contexto se vuelve a mandar si el receptor dice conectado:false, si el puerto desaparece y cada 30 min',async()=>{
 const r=receptor(),{i}=r;await i.estado();await i.sincronizarContexto();assert.equal(r.enviados.length,1);
 await i.estado();await i.sincronizarContexto();assert.equal(r.enviados.length,1,'sin cambios no se repite');
 r.conectado=false;let [e]=await i.estado();assert.equal(e.contexto,null,'desconectado: la cabina no muestra un OK viejo');
 r.conectado=true;await i.estado();await i.sincronizarContexto();assert.equal(r.enviados.length,2,'HTTP 200 con conectado:false y luego vuelve: se manda de nuevo');
 r.puertos=[];await i.estado();r.puertos=[8090];await i.estado();await i.sincronizarContexto();assert.equal(r.enviados.length,3,'el puerto desapareció de la lista y volvió');
 r.reloj+=29*60000;await i.estado();await i.sincronizarContexto();assert.equal(r.enviados.length,3);
 r.reloj+=2*60000;await i.estado();await i.sincronizarContexto();assert.equal(r.enviados.length,4,'se renueva antes de que venzan las 4 h del iPhone');
 r.reloj+=31*60000;r.grabando=true;await i.estado();await i.sincronizarContexto();assert.equal(r.enviados.length,4,'a un iPhone que está grabando no se le manda nada pasivo');
});
test('revisión 5: un 404 no queda como contexto enviado y se reintenta después',async()=>{
 const r=receptor({respuestas:[404,404]}),{i}=r;let [e]=await i.estado();
 assert.equal(await i.enviarContexto(e,null,{reintentos:2}),false,'404: no se da por enviado');assert.equal(r.enviados.length,0);
 [e]=await i.estado();assert.equal(e.contexto.ok,false);assert.match(e.contexto.error,/versión vieja/);
 await i.sincronizarContexto();assert.equal(r.respuestas.length,1,'espera antes de volver a probar');
 r.reloj+=5000;await i.sincronizarContexto();assert.equal(r.enviados.length,0);r.reloj+=10000;await i.sincronizarContexto();
 assert.equal(r.enviados.length,1,'con la app nueva se manda');[e]=await i.estado();assert.equal(e.contexto.ok,true);
});
test('revisión 6: sin sesión (o con el partido demo en modo real) no se manda contexto; al cerrar sesión grabando se cierra el tramo guardado',async()=>{
 const demo={fixture_id:'demo-cerritos',equipo_local:'Cuervos',equipo_visitante:'3 Leches'},vivo={...P,estado:'corriendo',periodo:1};
 assert.equal(partidoContexto({sesion:{conectado:false},partido:null,actual:demo}),null,'sin sesión');
 assert.equal(partidoContexto({sesion:{conectado:false,simulado:true},partido:vivo,actual:demo}),null,'sin sesión, aunque el timer público tenga partido');
 assert.equal(partidoContexto({sesion:{conectado:true,simulado:false},partido:null,actual:demo}),null,'modo real recién iniciado: nunca el demo');
 assert.equal(partidoContexto({sesion:{conectado:true,simulado:true},partido:null,actual:demo}),demo,'sesión simulada: el demo sí');
 assert.equal(partidoContexto({sesion:{conectado:true,simulado:false},partido:vivo,actual:demo}),vivo);
 const r=receptor(),{i}=r;let sesion={conectado:true,simulado:false};r.i.contexto=()=>partidoContexto({sesion,partido:vivo,actual:demo});
 await i.aplicar(()=>true);assert.deepEqual(r.ordenes,['/grabar']);assert.equal(r.enviados.at(-1).fixture,901);
 sesion={conectado:false};await i.aplicar(()=>false);assert.deepEqual(r.ordenes,['/grabar','/detener']);
 assert.equal(r.enviados.at(-1).fixture,901);assert.equal(r.enviados.at(-1).cerrar_periodo,true,'el tramo que estaba grabando se cierra con su partido');
 const antes=r.enviados.length;await i.estado();await i.sincronizarContexto();await i.aplicar(()=>true);
 // Cámara pro (06-12): sin sesión se retira UNA vez el contexto que el iPhone guarda 4 h, y nunca se manda uno con partido.
 assert.deepEqual(r.enviados.slice(antes),[{limpiar:true}],'sin sesión no se manda contexto nuevo: solo se retira el anterior');
});
test('revisión 7: las piezas por corte de señal tienen su propio orden y van después de su parte',()=>{
 const tr={n:3,camara:'iPhone 1',rol:'gimbal',periodo:1,inicio_ms:Date.UTC(2026,10,10,23)};
 const nombres=[nombreTramo(P,tr,{parte:2}),nombreTramo(P,tr,{parte:1,pieza:2}),nombreTramo(P,tr,{parte:1}),nombreTramo(P,tr,{parte:1,pieza:3}),nombreTramo(P,{...tr,periodo:2},{parte:1})];
 const l=sugerirPartes(nombres);
 assert.deepEqual(l.map(x=>[x.nombre.replace(/^.* - (\dT parte \d).*?( pieza \d)?\.mp4$/,'$1$2'),x.periodo,x.segmento]),[
  ['1T parte 1',1,1],['1T parte 1 pieza 2',1,2],['1T parte 1 pieza 3',1,3],['1T parte 2',1,4],['2T parte 1',2,1]]);
 assert.deepEqual(Object.keys(l[0]).sort(),['nombre','periodo','segmento'],'misma forma que antes para la importación');
 assert.deepEqual(sugerirPartes(['X - 1T parte 1 - g pieza 2 (2).mp4','X - 1T parte 1 - g.mp4']).map(x=>x.segmento),[1,2],'pieza con sufijo de colisión');
 assert.deepEqual(sugerirPartes(['X - 1T parte 10 - g.mp4','X - 1T parte 2 - g.mp4']).map(x=>x.segmento),[2,10],'sin piezas no cambia nada');
});
test('revisión 9: los clips de goles, VAR y jugadas llevan el partido delante; sin fecha o sin equipos, como antes',async t=>{
 const {Biblioteca,nombreClip}=await import('./biblioteca.mjs');
 assert.equal(nombreClip({tipo:'gol',minuto:13,jugador:{nombre:'Diego Soto'}},P),"2026-11-10 Pulmone Sucio vs Cuervos - GOL 13' Diego Soto");
 assert.equal(nombreClip({tipo:'var',minuto:20,equipo:'visita'},{...P,equipo_local:'Club\\Ñuñoa'}),"2026-11-10 Club Ñuñoa vs Cuervos - VAR 20' Cuervos");
 assert.equal(nombreClip({tipo:'jugada',minuto:5},{...P,fecha:null}),"Jugada 5'");assert.equal(nombreClip({tipo:'jugada',minuto:5},{}),"Jugada 5'");
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-clips-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const src=resolve(dir,'src.mp4');fs.writeFileSync(src,'v');const b=new Biblioteca({raiz:resolve(dir,'clips')});b.abrir(P);
 const c=b.guardar([{ruta:src,camara:'iPhone 1'},{ruta:src,camara:'iPhone 2'}],{tipo:'gol',minuto:13,jugador:{nombre:'Diego Soto'},duracion:10});
 assert.deepEqual(c.archivos.map(a=>a.archivo),["2026-11-10 Pulmone Sucio vs Cuervos - GOL 13' Diego Soto.mp4","2026-11-10 Pulmone Sucio vs Cuervos - GOL 13' Diego Soto - iPhone 2.mp4"]);
 assert.equal(c.rotulo,undefined);assert.ok(c.archivos.every(a=>fs.existsSync(b.archivo(a.archivo))));
 assert.deepEqual(sugerirPartes(c.archivos.map(a=>a.archivo)).map(x=>x.periodo),[null,null],'la importación no lo confunde con una parte');
});
