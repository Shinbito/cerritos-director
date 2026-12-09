// Revisión del VAR del 21-11-2026 (tareas/REVISION_VAR_2111.md). Cada prueba fija un bug visto con probar-var.mjs.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import http from 'node:http';import {join} from 'node:path';
import {Grabacion,FlujoVar,ladoVar} from './flujo.mjs';import {Liga} from './liga.mjs';import {crearProduccion} from './produccion.mjs';
import {reglasVar,textoPedido} from './var-vista.mjs';import {atenderVar} from './var-api.mjs';import {sobraCorte,tramosHasta,usarWs,obsSalvarRepeticion,obsGuardarRepeticion} from './var.mjs';import {argsUltimos} from './media.mjs';import {EventEmitter} from 'node:events';
const T=(estado,extra={})=>({fixture_id:'f1',estado,...extra});
function entorno(extra={}){const g=new Grabacion(),ordenes=[],registro=[];g.partido(true);
 const a={estaGrabando:async()=>true,aplicarGrabacion:async()=>{ordenes.push(g.deseado());},sacarClip:async()=>({momento:'demo',hechos:['iPhone 1']}),reproducir:async()=>ordenes.push('play'),volver:async()=>ordenes.push('volver'),avisarLiga:async e=>ordenes.push(e),...extra};
 return {g,a,ordenes,registro,f:new FlujoVar(g,a,t=>registro.push(t))};}

test('VAR pedido desde la app SIN partido en el cronómetro no se cierra solo',async()=>{
 const {f}=entorno();f.timer(null);await f.pedir('app');for(let i=0;i<6;i++)await f.timer(null);
 assert.equal(f.fase,'listo','la revisión sigue abierta hasta que el operador la resuelva o la cancele');
 await f.reanudar();assert.equal(f.fase,'normal');
});
test('si el partido que se seguía desaparece del cronómetro, tres lecturas vacías sí cierran el VAR',async()=>{
 const {f,g}=entorno();f.timer(T('corriendo'));await f.pedir('app');assert.equal(await f.timer(null),null);f.timer(null);g.partido(false);await f.timer(null);assert.equal(f.fase,'normal');
});
test('ladoVar: local/visita, «visitante» y el NOMBRE del equipo que guarda el sitio',()=>{
 const p={equipo_local:'Cuervos',equipo_visitante:'3 Leches'};
 assert.equal(ladoVar('local',p),'local');assert.equal(ladoVar('visita',p),'visita');assert.equal(ladoVar('visitante',p),'visita');
 assert.equal(ladoVar('Cuervos',p),'local');assert.equal(ladoVar('  3 leches ',p),'visita');
 assert.equal(ladoVar('Deportivo Ñuñoa',{equipo_local:'deportivo nunoa',equipo_visitante:'Otro'}),'local','sin tildes ni mayúsculas');
 assert.equal(ladoVar('Cuervos FC',p),'local','nombre canónico con sufijo');
 assert.equal(ladoVar('Otro equipo',p),null);assert.equal(ladoVar(null,p),null);assert.equal(ladoVar('',p),null);
 assert.equal(ladoVar('Real',{equipo_local:'Real A',equipo_visitante:'Real B'}),null,'ambiguo: lo elige el operador');
});
test('si un iPhone no confirma la pausa el clip se guarda igual y queda el aviso',async()=>{
 let extracciones=0;const {f,registro}=entorno({aplicarGrabacion:async()=>{throw Error('Los iPhones no confirmaron la pausa.');},sacarClip:async()=>{extracciones++;return {hechos:['iPhone 1']};}});
 const r=await f.pedir('app');assert.equal(extracciones,1);assert.equal(f.fase,'listo');assert.equal(r.error,undefined,'el aviso no viaja como error');
 assert.match(r.aviso,/no confirmaron la pausa/);assert.match(f.resumen().aviso,/no confirmaron la pausa/);assert.ok(registro.some(t=>/clip se guarda igual/.test(t)));
});
test('el clip se corta hasta el instante del pedido y un pedido tras un error SIN clip reintenta la misma ventana',async()=>{
 const pedidos=[];let n=0;const {f}=entorno({sacarClip:async(min,o)=>{pedidos.push({min,...o});return ++n===1?{error:'no hay video guardado todavía'}:{bibliotecaId:'c1',hechos:['iPhone 1']};}});
 const antes=Date.now(),r1=await f.pedir('app',.25);assert.equal(r1.error,'no hay video guardado todavía');assert.equal(f.fase,'error');
 assert.ok(pedidos[0].hasta>=antes&&pedidos[0].hasta<=Date.now());
 const r2=await f.pedir('app',.75);assert.equal(f.fase,'listo');assert.equal(r2.existente,undefined);assert.equal(r2.clip.bibliotecaId,'c1');
 assert.equal(pedidos.length,2);assert.equal(pedidos[1].hasta,pedidos[0].hasta,'misma ventana');assert.equal(pedidos[1].min,.25,'misma duración');
 assert.equal((await f.pedir('app')).existente,true,'con clip ya guardado otro pedido solo enfoca el mismo VAR');assert.equal(pedidos.length,2);
});
test('una cámara que falta o cuyo video quedó atrás se avisa, sin convertir el VAR en error',async()=>{
 const {f}=entorno({sacarClip:async()=>({bibliotecaId:'c1',hechos:['iPhone 2'],aviso:'Revisa las cámaras: iPhone 1: su búfer se detuvo 14 s antes del pedido.'})});
 const r=await f.pedir('app');assert.equal(f.fase,'listo');assert.equal(r.error,undefined);assert.match(r.aviso,/iPhone 1/);assert.match(f.resumen().aviso,/iPhone 1/);
 await f.reanudar();assert.equal(f.resumen().aviso,'','el aviso no sobrevive al VAR');
});
test('que OBS o el director no respondan al volver no deja las cámaras en pausa',async()=>{
 const {f,g,registro}=entorno({volver:async()=>{throw Error('director: fetch failed');}});
 await f.pedir('app');assert.equal(g.deseado(),false);const r=await f.reanudar();
 assert.deepEqual(r,{ok:true});assert.equal(f.fase,'normal');assert.equal(g.deseado(),true);assert.ok(registro.some(t=>/fetch failed/.test(t)));
});
test('si la liga no responde al resolver, el VAR sigue pendiente; «forzar» es una salida aparte que vuelve a grabar sin avisarle',async()=>{
 const avisos=[];const {f,g,a}=entorno();f.timer(T('corriendo'));await f.pedir('app');f.lado='local';a.avisarLiga=async e=>{avisos.push(e);throw Error('Sin red');};
 assert.equal((await f.reanudar('app',{tenia_razon:true})).error,'Sin red');assert.equal(f.fase,'error');assert.equal(g.deseado(),false);
 assert.deepEqual(await f.reanudar('app',{forzar:true}),{ok:true});assert.equal(f.fase,'normal');assert.equal(g.deseado(),true);assert.equal(avisos.length,1,'forzar no llama a la liga');
});
test('si la liga no responde al marcar el equipo junto con el pedido, el clip se guarda y el equipo se elige después',async()=>{
 const {f}=entorno({avisarLiga:async()=>{throw Error('Sin red');}});const r=await f.pedir('app',.5,{lado:'local'});
 assert.equal(f.fase,'listo');assert.equal(f.resumen().lado,null);assert.match(r.aviso,/equipo.*Sin red/);assert.equal(r.error,undefined);
});
test('simulación: el VAR perdido de la visita queda en var_visitante_disponible (el campo que lee la planilla)',async()=>{
 const liga=new Liga({mock:true});await liga.login('demo@ejemplo.cl','demo');await liga.cambiarEstado('corriendo');
 await liga.cambiarEstado('var',{lado:'visita'});await liga.cambiarEstado('corriendo',{tenia_razon:false});
 assert.equal(liga.actual.var_visitante_disponible,false);assert.equal(liga.actual.var_visita_disponible,undefined);
 await liga.cambiarEstado('var',{lado:'local'});await liga.cambiarEstado('corriendo',{tenia_razon:true});assert.equal(liga.actual.var_local_disponible,true);
});
test('clip de VAR o jugada: periodo y minuto salen del partido de AHORA, no de la copia que guardó la biblioteca',async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-var-rev-'));
 try{for(const n of ['iPhone 1','iPhone 2'])fs.writeFileSync(join(dir,n+'.mp4'),'video');
  let actual={fixture_id:77,equipo_local:'A',equipo_visitante:'B',estado:'corriendo',periodo:1,segundos_base:0,ultimo_cambio:new Date(Date.now()-600000).toISOString()};
  const p=crearProduccion({raiz:join(dir,'clips'),partido:()=>actual,observar:async()=>({camara:'iPhone 1'}),extraer:async()=>({carpeta:dir,hechos:['iPhone 1','iPhone 2'],segundos:15}),enVar:()=>false,log:()=>{},sonda:async()=>({duracion:15,fps:60}),correr:async a=>fs.writeFileSync(a.at(-1),'salida'),renderizar:async()=>({ok:false})});
  p.biblioteca();                                                    // se crea en el 1T, minuto 10
  actual={...actual,estado:'var',periodo:2,segundos_base:95,ultimo_cambio:null};   // VAR al 1:35 del 2T
  const v=await p.guardarResultado('var',{carpeta:dir,hechos:['iPhone 1','iPhone 2'],segundos:15,momento:'m'},{equipo:'local'});
  assert.equal(v.periodo,2);assert.equal(v.minuto,1);assert.equal(Math.round(v.seg),95);assert.match(v.archivo,/VAR 1' A/);
  actual={...actual,estado:'corriendo',ultimo_cambio:new Date(Date.now()-30000).toISOString()};
  const j=await p.guardar('jugada');assert.equal(j.periodo,2);assert.equal(j.minuto,2,'95 s + 30 s corridos');
  actual={...actual,estado:'corriendo',segundos_base:0,ultimo_cambio:'3'};  // simulación: contador, no fecha
  const s=await p.guardar('jugada');assert.equal(s.minuto,0,'un ultimo_cambio que no es fecha no inventa minutos');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('ventana del VAR: quién puede decidir, cancelar, reintentar y forzar según el estado',()=>{
 const clip={bibliotecaId:'c1'};
 // listo, sin equipo: se puede cancelar; decidir exige equipo
 assert.deepEqual(reglasVar({fase:'listo',lado:null,clip},{actualId:'c1'}),{activo:true,vigente:true,decidir:false,cancelar:true,reintentar:false,forzar:false,aire:true});
 // listo con equipo
 assert.deepEqual(reglasVar({fase:'listo',lado:'local',clip},{actualId:'c1'}),{activo:true,vigente:true,decidir:true,cancelar:false,reintentar:false,forzar:false,aire:true});
 // error de captura con equipo ya marcado (VAR de la página): antes no quedaba ningún botón
 assert.deepEqual(reglasVar({fase:'error',lado:'visita',clip:null,error:'ffmpeg'},{actualId:null}),{activo:true,vigente:false,decidir:true,cancelar:false,reintentar:true,forzar:true,aire:false});
 // error de captura sin equipo: reintentar o cancelar
 assert.deepEqual(reglasVar({fase:'error',lado:null,clip:null},{}),{activo:true,vigente:false,decidir:false,cancelar:true,reintentar:true,forzar:false,aire:false});
 // la liga no respondió al resolver (hay clip): se reintenta la decisión o se fuerza volver a grabar
 assert.deepEqual(reglasVar({fase:'error',lado:'local',clip},{actualId:'c1',puedeEmitir:false}),{activo:true,vigente:true,decidir:true,cancelar:false,reintentar:false,forzar:true,aire:false});
 assert.equal(reglasVar({fase:'reanudando',lado:'local',clip},{actualId:'c1'}).decidir,false);
 // VAR del sitio (equipo ya marcado) mientras el clip aún se guarda, o ya guardado pero sin cargar en la ventana:
 // no se puede resolver en la liga sin haber visto el video
 assert.equal(reglasVar({fase:'cortando',lado:'local',clip:null},{}).decidir,false);
 assert.equal(reglasVar({fase:'clip',lado:'local',clip:null},{}).decidir,false);
 assert.equal(reglasVar({fase:'listo',lado:'local',clip},{actualId:null}).decidir,false);
 assert.equal(reglasVar({fase:'normal',lado:null,clip:null},{}).activo,false);
 const p={equipo_local:'Cuervos',equipo_visitante:'3 Leches'};
 assert.equal(textoPedido('local',p),'Cuervos');assert.equal(textoPedido('visita',p),'3 Leches');assert.equal(textoPedido('Otro',p),'Otro','un valor desconocido se muestra tal cual, no como el visitante');
});
test('API local del VAR: el aviso viaja aparte del error y «forzar» llega al flujo',async()=>{
 const {f,g}=entorno({aplicarGrabacion:async()=>{if(g.deseado()===false)throw Error('Los iPhones no confirmaron la pausa.');}});
 const server=http.createServer((q,r)=>atenderVar(q,r,{flujo:f,config:{minutos:.5,max:10}}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const pedir=async(ruta,d={})=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/var/'+ruta,{method:'POST',headers:{'X-Cerritos':'1'},body:JSON.stringify(d)});return {status:r.status,...await r.json()};};
 try{const r=await pedir('clip');assert.equal(r.status,200);assert.equal(r.error,undefined);assert.match(r.aviso,/no confirmaron/);
  f.lado='local';f.a.avisarLiga=async()=>{throw Error('Sin red');};assert.equal((await pedir('reanudar',{tenia_razon:false})).status,400);
  assert.equal((await pedir('reanudar',{forzar:true})).status,200);assert.equal(f.fase,'normal');
 }finally{await new Promise(r=>server.close(r));}
});
test('«Al aire» del VAR: no se toma la repetición ANTERIOR de OBS si la nueva aún no está escrita (gol y enseguida VAR)',async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-var-obs-')),vieja=join(dir,'Replay del gol.mkv'),nueva=join(dir,'Replay del VAR.mkv');
 fs.writeFileSync(vieja,'gol');const hace=new Date(Date.now()-4000);fs.utimesSync(vieja,hace,hace);let consultas=0;
 class WS extends EventEmitter{
  constructor(){super();queueMicrotask(()=>this.emit('message',JSON.stringify({op:0,d:{}})));}
  send(raw){const m=JSON.parse(raw);if(m.op===1){queueMicrotask(()=>this.emit('message',JSON.stringify({op:2,d:{}})));return;}
   const {requestType:t,requestId}=m.d;let responseData={};
   // OBS tarda en escribir: las dos primeras consultas todavía devuelven la repetición del gol (de hace 4 s)
   if(t==='GetLastReplayBufferReplay'){if(++consultas>=3&&!fs.existsSync(nueva))fs.writeFileSync(nueva,'var');responseData={savedReplayPath:consultas>=3?nueva:vieja};}
   queueMicrotask(()=>this.emit('message',JSON.stringify({op:7,d:{requestId,requestStatus:{result:true},responseData}})));}
  close(){this.emit('close');}terminate(){this.emit('close');}
 }
 try{usarWs(null,WS);const r=await obsSalvarRepeticion();assert.equal(r.archivo,nueva);assert.equal(consultas,3);assert.ok(r.pedido<=Date.now());}
 finally{usarWs('.');fs.rmSync(dir,{recursive:true,force:true});}
});
test('corte hasta el instante del pedido: cuánto sobra al final del búfer',()=>{
 const T0=1_700_000_000_000;
 assert.equal(sobraCorte({hasta:null,ahora:T0,finBuffer:T0}),0,'sin instante (jugadas y goles): como siempre, hasta ahora');
 assert.equal(sobraCorte({hasta:T0,ahora:T0+800,finBuffer:T0+700}),0,'corte inmediato: nada que quitar');
 assert.equal(sobraCorte({hasta:T0,ahora:T0+5000,finBuffer:T0+4900}),3.9,'la pausa tardó 5 s: se quita lo grabado después del pedido (con 1 s de margen)');
 assert.equal(sobraCorte({hasta:T0,ahora:T0+5000,finBuffer:T0-3000}),0,'búfer caído antes del pedido: no se le quita video real');
 const a=argsUltimos('e.ts','s.mp4',15,40,3.9),i=a.indexOf('-ss');assert.equal(Number(a[i+1]),21.1);assert.ok(Math.abs(Number(a[a.indexOf('-t')+1])-15)<1e-6);
 const b=argsUltimos('e.ts','s.mp4',15,40);assert.equal(Number(b[b.indexOf('-ss')+1]),25,'sin sobra: igual que antes');
});
test('reintento tardío: solo se juntan los tramos hasta el que contiene el instante pedido',()=>{
 const T0=1_700_000_000_000,l=[10,20,30,40,50].map(s=>({f:'seg'+s,t:T0+s*1000}));   // cada tramo termina a esa hora
 const r=tramosHasta(l,T0+24000);assert.deepEqual(r.lista.map(x=>x.f),['seg10','seg20','seg30']);assert.equal(r.fin,T0+30000);
 assert.equal(sobraCorte({hasta:T0+24000,ahora:T0+90000,finBuffer:r.fin}),5,'del tramo que contiene el instante sobran sus últimos 5 s');
 assert.equal(tramosHasta(l,T0+49500).lista.length,5,'pedido reciente: todos los tramos');
 assert.equal(tramosHasta(l,null).lista.length,5,'sin instante (jugadas y goles): todos');assert.deepEqual(tramosHasta([],T0),{lista:[],fin:0});
});
// 08-12-2026, Windows con OBS real: el búfer de OBS (~28 s) se pedía después de extraer los iPhones (23 s con la CPU cargada) y
// al quitarle la cola el gol de 15 s quedó de 5,6 s. Pedido al instante, sale entero y termina en el mismo punto.
test('«Al aire» de un gol: con la repetición de OBS pedida al instante sale entero; pedida 23 s tarde quedaba de 5,6 s',async t=>{const {execFileSync}=await import('node:child_process');const {sondear}=await import('./media.mjs');
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-obsrep-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const buf=join(dir,'Replay.mp4');
 execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=size=160x90:rate=30:duration=28','-c:v','libx264','-preset','ultrafast',buf]);
 const hasta=Date.now()-2000,dur=async(pedido,sub)=>{const d=join(dir,sub);fs.mkdirSync(d);await obsGuardarRepeticion(d,15,hasta,Promise.resolve({archivo:buf,pedido}));return (await sondear(join(d,'Al aire.mp4'))).duracion;};
 assert.ok(Math.abs(await dur(hasta+1500,'a')-15)<0.2,'pedida al instante: 15 s');assert.ok(await dur(hasta+23300,'b')<6,'pedida 23 s tarde: el defecto que se arregló');});
