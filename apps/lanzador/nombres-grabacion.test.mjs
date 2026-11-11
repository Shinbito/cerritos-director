// Nombres de las grabaciones del partido en vivo: "<fecha> <local> vs <visita> - <1T|2T> parte <n> - <camara>.mp4".
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {nombreGrabacion,nombreLibre,limpiarNombre,sugerirPartes,nombreParte} from './partes-modelo.mjs';
import {nombreTramo} from './en-vivo-media.mjs';
import {nombreSegmento} from './obs-grabacion.mjs';
import {Transferencias} from './transferencias.mjs';
import {Iphones} from './iphones.mjs';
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
