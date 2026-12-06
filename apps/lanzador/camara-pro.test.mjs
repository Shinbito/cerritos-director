import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {Biblioteca} from './biblioteca.mjs';
import {ClipsCamara,metadatosClipCamara} from './clips-camara.mjs';
import {Transferencias,recibirDeReceptor} from './transferencias.mjs';
import {RepeticionOBS} from './obs-repeticion.mjs';
import {ColaRepeticion} from './repeticion.mjs';
import {planHighlight} from './media.mjs';
import {Iphones,RENOVAR_CONTEXTO_MS} from './iphones.mjs';
import {atenderClips} from './clips-api.mjs';
import {Readable} from 'node:stream';

const partido={fixture_id:824,fecha:'2026-11-11',equipo_local:'Cuervos',equipo_visitante:'Don Héctor',periodo:1};
const bytes=Buffer.from('mp4 simulado: las pruebas de transporte no codifican video');
function anuncio(tipo='jugada',id='clip-prueba'){
 return {id,fixture:824,camara:'iPhone 1',periodo:1,segmento:1,bytes:bytes.length,
  sha256:createHash('sha256').update(bytes).digest('hex'),nombre:'../../nombre-no-confiable.mp4',
  clip:{id,tipo,contexto:{fixture:'824',periodo:1},minuto:8,segundo:32,jugador:tipo==='gol'?'Diego Soto':null,duracion:30,fps:30}};
}
function carpeta(t){const dir=fs.mkdtempSync(resolve(os.tmpdir(),'camara-pro-'));t.after(()=>{assert.ok(dir.startsWith(resolve(os.tmpdir())+requireSep()));fs.rmSync(dir,{recursive:true,force:true});});return dir;}
const requireSep=()=>process.platform==='win32'?'\\':'/';
function receptor(lista,{alBloque=()=>{},alCopiar=()=>{}}={}){
 return async(url,o={})=>{
  assert.match(url,/^http:\/\/127\.0\.0\.1:8090\/grabaciones/);assert.equal(o.redirect,'error');
  if(/\/grabaciones(\?clips=1)?$/.test(url))return Response.json(lista);
  if(url.endsWith('/copiado')){alCopiar(JSON.parse(o.body));return Response.json({ok:true});}
  alBloque();const rango=/^bytes=(\d+)-(\d+)$/.exec(o.headers.Range);assert.ok(rango);
  const a=Number(rango[1]),b=Number(rango[2]);return new Response(bytes.subarray(a,b+1),{status:206,headers:{'content-range':`bytes ${a}-${b}/${bytes.length}`}});
 };
}
test('cámara pro: importa por SHA, prioriza y confirma después de biblioteca y JSON',async t=>{
 const b=new Biblioteca({raiz:carpeta(t)});b.abrir(partido);let copiado=false;let c;
 c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,fetchFn:receptor([anuncio('gol')],{
  alBloque:()=>assert.equal(c.prioridad,true),alCopiar:ack=>{assert.equal(b.lista().clips.length,1);assert.equal(ack.verificado,true);copiado=true;}})});
 await c.tick();assert.ok(copiado);assert.equal(c.prioridad,false);
 const clip=b.lista().clips[0];assert.equal(clip.tipo,'gol');assert.equal(clip.incluir,true);assert.deepEqual(fs.readFileSync(b.archivo(clip.archivo)),bytes);
 assert.match(clip.archivo,/^2026-11-11 Cuervos vs Don Héctor - 1T 8 - Gol Diego Soto\.mp4$/);
 assert.ok(fs.existsSync(b.archivo('.cerritos/clips-camara/'+clip.origenCamara+'.json')));
});
test('cámara pro: respuesta de copiado perdida y reinicio no duplican clip',async t=>{
 const raiz=carpeta(t);let b=new Biblioteca({raiz});b.abrir(partido);let intentos=0;
 const fetchFn=receptor([anuncio()],{alCopiar:()=>{if(++intentos===1)throw Error('respuesta perdida');}});
 let c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,fetchFn});await c.tick();assert.equal(b.lista().clips.length,1);
 b=new Biblioteca({raiz});b.abrir(partido);c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,fetchFn});await c.tick();
 assert.equal(intentos,2);assert.equal(b.lista().clips.length,1);
});
test('cámara pro: VAR nunca entra al plan del highlight, aunque se marque incluir',async t=>{
 const b=new Biblioteca({raiz:carpeta(t)});b.abrir(partido);
 const c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,fetchFn:receptor([anuncio('var')])});await c.tick();
 const clip=b.lista().clips[0];assert.equal(clip.incluir,false);assert.match(clip.archivo,/ - VAR\.mp4$/);
 assert.deepEqual(planHighlight([{...clip,incluir:true}]),[]);
});
test('cámara pro: metadatos y fixture ajenos se rechazan antes de descargar',()=>{
 const d=anuncio();for(const cambio of [{tipo:'otro'},{minuto:-1},{segundo:60},{duracion:NaN},{duracion:91},{fps:0},{id:'../x'},{contexto:{fixture:900,periodo:1}}]){
  assert.throws(()=>metadatosClipCamara({...d,clip:{...d.clip,...cambio}}),/inválidos/);
 }
});
test('cámara pro: un bloque corrupto no importa ni confirma al teléfono',async t=>{
 const b=new Biblioteca({raiz:carpeta(t)});b.abrir(partido);let ack=false;
 const base=receptor([anuncio()],{alCopiar:()=>{ack=true;}});
 const fetchFn=async(u,o)=>{const r=await base(u,o);if(o?.headers?.Range)return new Response(Buffer.alloc(bytes.length),{status:206,headers:r.headers});return r;};
 const c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,fetchFn});await c.tick();
 assert.equal(ack,false);assert.equal(b.lista().clips.length,0);assert.equal(c.prioridad,false);
});
test('cámara pro: recepción normal omite clips y no mezcla sus segmentos',async t=>{
 const tr=new Transferencias(carpeta(t),824);await recibirDeReceptor(8090,tr,{fetchFn:receptor([anuncio()])});assert.equal(tr.lista().length,0);
});
test('cámara pro: receptor antiguo y fixture distinto no descargan ni crean biblioteca',async()=>{
 for(const lista of [null,[{...anuncio(),fixture:999}]]){
  const c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>{throw Error('No debe abrirse');},
   fetchFn:async u=>{assert.ok(u.endsWith('/grabaciones?clips=1'),'los clips se piden con ?clips=1');return lista===null?new Response('',{status:404}):Response.json(lista);}});
  await c.tick();assert.equal(c.errores.size,0);
 }
});
test('cámara pro: polling superpuesto comparte un trabajo y libera prioridad al fallar',async()=>{
 let liberar;const espera=new Promise(r=>{liberar=r;});let llamadas=0;
 const c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>{},fetchFn:async()=>{llamadas++;await espera;throw Error('sin USB');}});
 const a=c.tick();await c.tick();assert.equal(llamadas,1);liberar();await a;assert.equal(c.trabajando,false);assert.equal(c.prioridad,false);
});
test('cámara pro: OBS usa 50/100 por ciento y vuelve al vivo sin recompresión',async()=>{
 const llamadas=[];let actual='Cancha';
 const pedirFn=async(t,d={})=>{llamadas.push({t,d});if(t==='GetCurrentProgramScene')return {currentProgramSceneName:actual};if(t==='GetSceneList')return {scenes:[{sceneName:'Repeticion'}]};
  if(t==='GetInputList')return {inputs:[{inputName:'Cerritos Repeticion',inputKind:'ffmpeg_source'},{inputName:'Cerritos Rotulo',inputKind:'text_ft2_source_v2'}]};
  if(t==='GetInputKindList')return {inputKinds:['text_ft2_source_v2']};if(t==='GetSceneItemList')return {sceneItems:[{sourceName:'Cerritos Repeticion',sceneItemId:1},{sourceName:'Cerritos Rotulo',sceneItemId:2},{sourceName:'Cancha',sceneItemId:3}]};
  if(t==='GetVideoSettings')return {baseWidth:1920,baseHeight:1080};if(t==='SetCurrentProgramScene')actual=d.sceneName;if(t==='GetMediaInputStatus')return {mediaState:'OBS_MEDIA_STATE_ENDED'};return {};};
 const obs=new RepeticionOBS({pedirFn});
 for(const velocidad of [0.5,1]){await obs.mostrar({archivo:'clip.mp4',velocidad});assert.equal(actual,'Repeticion');
  assert.equal(llamadas.filter(c=>c.t==='SetInputSettings'&&c.d.inputName==='Cerritos Repeticion').at(-1).d.inputSettings.speed_percent,velocidad*100);
  await obs.esperar({duracion:30,velocidad},new AbortController().signal);await obs.volver();assert.equal(actual,'Cancha');}
 await assert.rejects(obs.mostrar({archivo:'clip.mp4',velocidad:0}),/Velocidad/);
});
test('cámara pro: fallo de OBS conserva el clip y ejecuta retorno por la cola existente',async()=>{
 let vueltas=0;const cola=new ColaRepeticion({enVar:()=>false,pausa:async()=>{},mostrar:async()=>{throw Error('OBS desconectado');},esperar:async()=>{},volver:async()=>{vueltas++;}});
 cola.pedir({id:'clip-1'});await cola.trabajo;assert.equal(vueltas,1);assert.equal(cola.resumen().error,'OBS desconectado');assert.equal(cola.resumen().fase,'normal');
});

test('cámara pro: contexto se renueva, reintenta 404 y se invalida ante desconexión o puerto ausente',async()=>{
 let puertos=[8090],conectado=true,ahora=0,fallar=true,posts=0;
 const i=new Iphones(()=>puertos,{ahora:()=>ahora,contexto:()=>partido,alAviso:()=>{},fetchFn:async(u,o)=>{
  if(o?.method==='POST'){posts++;return {ok:!fallar,status:fallar?404:200};}
  return {ok:true,json:async()=>({conectado,grabando:false})};
 }});
 const e={puerto:8090,nombre:'iPhone 1'};
 await i.enviarContexto(e,true);await i.enviarContexto(e,true);assert.equal(posts,2);assert.equal(i.contextosEnviados.size,0);
 fallar=false;await i.enviarContexto(e,true);await i.enviarContexto(e,true);assert.equal(posts,3);
 ahora=RENOVAR_CONTEXTO_MS+1;await i.enviarContexto(e,true);assert.equal(posts,4);
 conectado=false;await i.estado();conectado=true;await i.enviarContexto(e,true);assert.equal(posts,5);
 puertos=[];await i.estado();puertos=[8090];await i.enviarContexto(e,true);assert.equal(posts,6);
});
test('cámara pro: sin contexto autorizado retira el pasivo en el teléfono',async()=>{
 let enviado;const i=new Iphones(()=>[8090],{contexto:()=>null,fetchFn:async(u,o)=>{enviado=JSON.parse(o.body);return {ok:true};}});
 await i.enviarContexto({puerto:8090,nombre:'iPhone'},true);assert.deepEqual(enviado,{limpiar:true});
});

test('cámara pro: reclasificación posterior actualiza el mismo clip, nombre y acuse de revisión',async t=>{
 const b=new Biblioteca({raiz:carpeta(t)});b.abrir(partido);let d=anuncio('var'),acuse;
 const c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,fetchFn:async(u,o)=>receptor([d],{alCopiar:a=>{acuse=a;}})(u,o)});
 await c.tick();const id=b.lista().clips[0].id;assert.equal(acuse.clip_revision,1);
 d={...d,clip:{...d.clip,tipo:'gol',jugador:'Diego Soto',revision:2}};await c.tick();
 const lista=b.lista().clips;assert.equal(lista.length,1);assert.equal(lista[0].id,id);assert.equal(lista[0].tipo,'gol');assert.equal(lista[0].incluir,true);
 assert.match(lista[0].archivo,/Gol Diego Soto\.mp4$/);assert.equal(acuse.clip_revision,2);
 assert.deepEqual(fs.readFileSync(b.archivo(lista[0].archivo)),bytes);
 d={...d,clip:{...d.clip,tipo:'var',revision:3}};await c.tick();assert.equal(b.lista().clips[0].incluir,false);assert.equal(acuse.clip_revision,3);
});
test('cámara pro: huella estable aunque cambien las mayúsculas del SHA',()=>{
 const d=anuncio();assert.equal(metadatosClipCamara(d).origenCamara,metadatosClipCamara({...d,sha256:d.sha256.toUpperCase()}).origenCamara);
});
test('cámara pro: API de aire valida la velocidad y conserva la cola de repetición',async t=>{
 const dir=carpeta(t),entrada=resolve(dir,'fuente.mp4');fs.writeFileSync(entrada,bytes);
 const b=new Biblioteca({raiz:dir});b.abrir(partido);const c=b.guardar([{ruta:entrada,camara:'iPhone 1'}],{tipo:'jugada',rotulo:'Jugada',duracion:30});
 let recibido,veces=0;const app={biblioteca:()=>b,config:{diseno:'A'},repeticion:{pedir:c=>{recibido=c;veces++;return {ok:true};}}};
 async function post(velocidad){const q=Readable.from([Buffer.from(JSON.stringify({id:c.id,velocidad}))]);q.url='/clips/aire';q.method='POST';q.headers={'x-cerritos':'1'};
  let status,body;const r={writeHead:c=>{status=c;},end:d=>{body=JSON.parse(d);}};await atenderClips(q,r,app);return {status,body};}
 assert.equal((await post(0.5)).status,200);assert.equal(recibido.velocidad,0.5);assert.equal(recibido.biblioteca,b);
 assert.equal((await post(undefined)).status,200);assert.equal(recibido.velocidad,1);
 assert.equal((await post(0)).status,400);assert.equal(veces,2);
});

// ---- 06-12-2026: contrato con la Cámara pro revisado campo por campo (Transferencia.swift, ClipsModelo.swift) ----
// Anuncio tal como lo arma IndiceTransferencias.anuncios(): fixture numérico, contexto Codable completo (fixtureNumerico,
// recibido como número, cerrarPeriodo), fps de nominalFrameRate (29.97), sin "revision" (Optional nil se omite) y sin jugador.
function anuncioSwift(extra={}){
 const d=anuncio('var','clip-3f2a9c1e-0b7d-4c55-9e61-1a2b3c4d5e6f');
 return {...d,nombre:'2026-11-11 Cuervos vs Don Hector - 1T 8 - VAR.mp4',ultimo_del_periodo:false,prioridad:1,
  clip:{id:d.id,tipo:'var',contexto:{fixture:'824',fixtureNumerico:true,periodo:1,camara:'iPhone 1',cerrarPeriodo:false,equipoLocal:'Cuervos',equipoVisitante:'Don Hector',fecha:'2026-11-11',recibido:786000000.5},
   minuto:8,segundo:32,duracion:20.033,fps:29.97,creado:786000100.25,nombre:'2026-11-11 Cuervos vs Don Hector - 1T 8 - VAR.mp4',...extra}};
}
test('cámara pro 06-12: el anuncio real del Swift se acepta y el ACK cumple marcarCopiado()',async t=>{
 const d=anuncioSwift();const meta=metadatosClipCamara(d);assert.equal(meta.tipo,'var');assert.equal(meta.revisionCamara,1);assert.equal(meta.jugador,null);
 const b=new Biblioteca({raiz:carpeta(t)});b.abrir(partido);let acuse;
 const c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,fetchFn:receptor([d],{alCopiar:a=>{acuse=a;}})});await c.tick();
 // Mismas condiciones que IndiceTransferencias.marcarCopiado: revisión igual (nil = 1), completo y verificado booleanos,
 // bytes y offset = tamaño, sha256 igual en minúsculas.
 assert.equal(acuse.clip_revision,1);assert.equal(acuse.completo,true);assert.equal(acuse.verificado,true);
 assert.equal(acuse.bytes,d.bytes);assert.equal(acuse.offset,d.bytes);assert.equal(acuse.sha256,d.sha256.toLowerCase());
 assert.equal(b.lista().clips[0].incluir,false,'VAR fuera del highlight');
});
test('cámara pro 06-12: un clip con metadatos malos se salta (un aviso) y no frena el siguiente',async t=>{
 const b=new Biblioteca({raiz:carpeta(t)});b.abrir(partido);const avisos=[];const malo={...anuncioSwift({duracion:0}),id:'clip-malo'};malo.clip.id='clip-malo';
 const c=new ClipsCamara({puertos:()=>[8090],partido:()=>partido,biblioteca:()=>b,log:m=>avisos.push(m),fetchFn:receptor([malo,anuncio('gol','clip-bueno')])});
 await c.tick();await c.tick();
 assert.equal(b.lista().clips.length,1);assert.equal(b.lista().clips[0].tipo,'gol');
 assert.equal(avisos.filter(m=>/inválidos/.test(m)).length,1,'el aviso del clip malo sale una sola vez');
});
test('cámara pro 06-12: la copia del partido nunca toma clips aunque el receptor no entienda ?clips=1',async t=>{
 const tr=new Transferencias(carpeta(t),824);const pedidas=[];
 await recibirDeReceptor(8090,tr,{fetchFn:async(u,o)=>{pedidas.push(u);return receptor([anuncioSwift()])(u,o);}});
 assert.deepEqual(pedidas,['http://127.0.0.1:8090/grabaciones'],'la copia del partido pide la lista sin ?clips=1 y no descarga el clip');assert.equal(tr.lista().length,0);
});
test('cámara pro 06-12: sin partido se retira el contexto solo donde se mandó uno; app vieja (400) no se repite',async()=>{
 let actual=partido,respuesta=200;const posts=[];const avisos=[];
 const i=new Iphones(()=>[8090,8091],{contexto:()=>actual,alAviso:m=>avisos.push(m),fetchFn:async(u,o)=>{
  if(o?.method==='POST'){posts.push([new URL(u).port,JSON.parse(o.body)]);return {ok:respuesta<400,status:respuesta};}
  return {ok:true,json:async()=>({conectado:true,grabando:false})};}});
 await i.estado();await i.enviarContexto({puerto:8090,nombre:'iPhone 1'},null);assert.equal(posts.length,1);
 actual=null;await i.sincronizarContexto();await i.sincronizarContexto();
 assert.deepEqual(posts.slice(1),[['8090',{limpiar:true}]],'una vez y solo al iPhone que tenía contexto');
 respuesta=400;await i.enviarContexto({puerto:8091,nombre:'iPhone 2'},true);await i.enviarContexto({puerto:8091,nombre:'iPhone 2'},true);
 assert.equal(posts.filter(p=>p[0]==='8091').length,1,'la app vieja contesta 400 a "limpiar": se avisa y no se insiste');
 assert.ok(avisos.some(m=>/versión vieja/.test(m)));
});