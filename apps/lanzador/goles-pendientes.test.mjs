// Goles corregidos en el proyecto que la liga todavía no acepta (409 «Ese gol ya tiene autor»): quedan anotados como
// pendientes, sobreviven a cualquier relectura de la planilla y se envían cuando la liga acepte (solos o con el botón).
// Todo contra un SERVIDOR DE LIGA FALSO local (HTTP real en 127.0.0.1): nunca se toca la liga real.
import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';
import {Liga} from './liga.mjs';import {EditorLinea} from './linea-editor.mjs';import {PartidosCompletos} from './partido-completo.mjs';
import {deducirPendientes,aplicarPendientes,listaPendientes} from './goles-pendientes.mjs';
// rechaza: 'todos' | Set de ids que la liga rechaza con 409 | null (acepta). falla500: responde 500 (otro tipo de error).
function ligaFalsa(){const goles=[{id:3126,lado:'local',equipo:'Pulpos FC',jugador:'ana',nombre:'Ana',minuto:0,segundo:0,periodo:1,en_contra:false},{id:3127,lado:'visita',equipo:'Paltas FC',jugador:'bea',nombre:'Bea',minuto:12,segundo:0,periodo:1,en_contra:false},{id:3128,lado:'local',equipo:'Pulpos FC',jugador:'ana',nombre:'Ana',minuto:25,segundo:0,periodo:2,en_contra:false}];
 const f={goles,pedidos:[],rechaza:'todos',falla500:false};
 f.srv=http.createServer(async(q,r)=>{let raw='';for await(const b of q)raw+=b;const u=new URL(q.url,'http://x'),cuerpo=raw?JSON.parse(raw):null;f.pedidos.push({metodo:q.method,ruta:u.pathname,cuerpo});
  const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(d));};
  if(u.pathname==='/api/app/login')return json({access_token:'tok',refresh_token:'ref',expires_in:3600,usuario:{email:'qa@falso.cl',admin:true,puede_planillar:true}});
  if(q.headers.authorization!=='Bearer tok')return json({error:'no',mensaje:'Sin sesión'},401);
  if(u.pathname==='/api/app/partido')return json({fixture:{id:+u.searchParams.get('fixture_id')||831,edicion:9,fecha_hora:'2026-11-08T11:30:00',estado_partido:'finalizado'},local:{equipo:'Pulpos FC',plantel:[{id:1,jugador:'ana',nombre:'Ana'}]},visita:{equipo:'Paltas FC',plantel:[{id:2,jugador:'bea',nombre:'Bea'}]},goles,timer:{estado:'finalizado',periodo:2}});
  const m=/^\/api\/app\/gol\/(\d+)$/.exec(u.pathname);if(m&&q.method==='PATCH'){const g=goles.find(g=>String(g.id)===m[1]);if(!g)return json({error:'no',mensaje:'Gol no existe'},404);
   if(f.falla500)return json({error:'interno',mensaje:'Error interno del servidor'},500);
   if(f.rechaza==='todos'||f.rechaza?.has?.(g.id))return json({error:'conflicto',mensaje:'Ese gol ya tiene autor'},409);
   Object.assign(g,{minuto:cuerpo.minuto,segundo:cuerpo.segundo,periodo:cuerpo.periodo});return json({gol:g,marcador:{local:2,visita:1}});}
  json({error:'ruta',mensaje:'Ruta desconocida'},404);});
 return new Promise(ok=>f.srv.listen(0,'127.0.0.1',()=>{const base=`http://127.0.0.1:${f.srv.address().port}`;f.fetchFn=(url,o)=>{const u=new URL(url);return fetch(base+u.pathname+u.search,o);};ok(f);}));}
const tiempo=g=>[g.minuto,g.segundo,g.periodo];const parches=f=>f.pedidos.filter(p=>p.metodo==='PATCH');
async function entorno(f){const liga=new Liga({mock:false,fetchFn:f.fetchFn});await liga.login('qa@falso.cl','clave-de-prueba-123');const {partido,planilla}=await liga.consultarPartido(831);
 const j={d:{partido,planilla,config:{},youtube:{},highlightYoutube:{},pedidos:{},linea:{medios:[],items:[],opciones:{}}},b:{dir:'.',lista:()=>({clips:[]})},t:{lista:()=>[]}};let guardados=0;
 const completos={trabajos:new Map([['831',j]]),abrir:()=>j,guardar:()=>guardados++,liga,planillaDe:async x=>x.d.planilla};const logs=[];
 // relectura de la planilla como al volver a cargar el partido del fixture (PartidosCompletos.elegir -> ponerPlanilla)
 const releer=async()=>PartidosCompletos.prototype.ponerPlanilla.call({log:m=>logs.push(m)},j,(await liga.consultarPartido(831)).planilla);
 return {liga,j,completos,ed:new EditorLinea({completos,log:m=>logs.push(m)}),releer,logs,guardados:()=>guardados};}
const gol=(j,id)=>j.d.planilla.goles.find(g=>g.id===id);

test('pendientes (datos): deducir, aplicar sobre una planilla releída y lista «liga → proyecto»',()=>{
 const liga=[{id:1,minuto:0,segundo:0,periodo:1,lado:'local',jugador_id:7},{id:2,minuto:30,segundo:0,periodo:2,lado:'visita'},{id:3,minuto:5,segundo:0,periodo:1,lado:'local'}];
 const proyecto=[{...liga[0],minuto:10,segundo:58},{...liga[1]},{...liga[2],minuto:6}];
 // proyecto viejo: se deducen las diferencias (una vez)
 const reg=deducirPendientes(proyecto,liga,{},{deducir:true,ahora:()=>'t'});assert.deepEqual(Object.keys(reg),['1','3']);assert.deepEqual(reg[1],{minuto:10,segundo:58,periodo:1,antes:{minuto:0,segundo:0,periodo:1},cuando:'t',deducido:true});
 // con registro: una diferencia NO anotada es un cambio de la liga (no se inventa un pendiente)
 assert.deepEqual(deducirPendientes(proyecto,liga,{}),{});
 // releer: los pendientes conservan su tiempo, el resto llega de la liga
 const releida=aplicarPendientes({goles:liga.map(g=>g.id===2?{...g,minuto:31}:g)},reg);assert.deepEqual(releida.goles.map(g=>[g.id,g.minuto,g.segundo]),[[1,10,58],[2,31,0],[3,6,0]]);
 // la liga ya tiene el tiempo corregido, o el gol ya no existe: deja de estar pendiente
 assert.deepEqual(Object.keys(deducirPendientes(proyecto,[{...liga[0],minuto:10,segundo:58},liga[1]],reg)),[]);
 const l=listaPendientes(reg,{goles:proyecto,equipos:{local:{jugadores:[{id:7,nombre:'Ana'}]}}},{local:'Pulpos',visita:'Paltas'});
 assert.deepEqual(l.map(x=>x.texto),["Gol sin autor (Pulpos): liga 5:00 1T → proyecto 6:00 1T","Gol de Ana (Pulpos): liga 0:00 1T → proyecto 10:58 1T"]);
});

test('pendientes: la liga rechaza (409) -> queda anotado; releer la planilla NO deshace la corrección',async()=>{
 const f=await ligaFalsa();try{const {j,ed,releer,guardados}=await entorno(f);
  const r=await ed.corregirGol(831,{gol_id:3126,minuto:10,segundo:58,periodo:1,confirmado:true});
  assert.equal(r.solo_local,true);assert.equal(r.pendientes,1);assert.deepEqual(j.d.golesPendientes[3126].antes,{minuto:0,segundo:0,periodo:1});assert.ok(guardados()>0,'se guarda en el proyecto');
  assert.deepEqual(tiempo(gol(j,3126)),[10,58,1]);assert.deepEqual(tiempo(f.goles[0]),[0,0,1],'la liga sigue con el tiempo viejo');
  assert.deepEqual(ed.pendientesGoles(j).map(p=>p.texto),['Gol de Ana (Pulpos FC): liga 0:00 1T → proyecto 10:58 1T']);
  // se vuelve a cargar el partido (planilla fresca de la liga): el gol corregido conserva su tiempo y sigue pendiente
  await releer();assert.deepEqual(tiempo(gol(j,3126)),[10,58,1]);assert.equal(Object.keys(j.d.golesPendientes).length,1);
  // corregirlo de nuevo: «antes» sigue siendo lo que tiene la liga, no la corrección anterior
  await ed.corregirGol(831,{gol_id:3126,minuto:11,segundo:2,periodo:1,confirmado:true});assert.deepEqual(j.d.golesPendientes[3126].antes,{minuto:0,segundo:0,periodo:1});assert.deepEqual(tiempo(gol(j,3126)),[11,2,1]);
  // alguien lo arregló en la liga con el mismo tiempo: al releer deja de estar pendiente
  Object.assign(f.goles[0],{minuto:11,segundo:2});await releer();assert.deepEqual(j.d.golesPendientes,{});
 }finally{f.srv.close();}});

test('pendientes: cuando una corrección nueva SÍ entra, la relectura no pisa las otras y los pendientes se envían solos',async()=>{
 const f=await ligaFalsa();try{const {j,ed}=await entorno(f);j.d.unido={fuente:{tipo:'linea'},archivo:'x'};
  await ed.corregirGol(831,{gol_id:3126,minuto:10,segundo:58,periodo:1,confirmado:true});await ed.corregirGol(831,{gol_id:3127,minuto:12,segundo:40,periodo:1,confirmado:true});
  assert.equal(Object.keys(j.d.golesPendientes).length,2);
  // el servidor se actualiza: acepta. Se corrige un TERCER gol.
  f.rechaza=null;const r=await ed.corregirGol(831,{gol_id:3128,minuto:25,segundo:30,periodo:2,confirmado:true});
  assert.equal(r.solo_local,undefined);assert.equal(r.pendientes,0);assert.equal(r.reenviados.length,2,'los dos pendientes entraron sin preguntar');
  assert.deepEqual(f.goles.map(tiempo),[[10,58,1],[12,40,1],[25,30,2]],'la liga quedó igual que el proyecto');
  assert.deepEqual(j.d.planilla.goles.map(tiempo),[[10,58,1],[12,40,1],[25,30,2]],'el proyecto conserva TODAS sus correcciones (antes las viejas volvían al tiempo de la liga)');
  assert.deepEqual(j.d.golesPendientes,{});
 }finally{f.srv.close();}});

test('pendientes: botón «Enviar goles corregidos a la liga»: lista, confirmación, envío parcial y sin invalidar el video',async()=>{
 const f=await ligaFalsa();try{const {j,ed}=await entorno(f);
  for(const [id,m,s,p] of [[3126,10,58,1],[3127,12,40,1],[3128,25,30,2]])await ed.corregirGol(831,{gol_id:id,minuto:m,segundo:s,periodo:p,confirmado:true});
  const unido={fuente:{tipo:'linea'},archivo:'Partido completo.mp4',firma:'abc'};j.d.unido=unido;j.d.youtube={video:{id:'yt'}};// ya publicado en YouTube: enviar a la liga se permite igual
  const n0=parches(f).length,q=await ed.enviarGolesPendientes(831,{});
  assert.equal(q.confirmar,true);assert.deepEqual(q.lista.map(x=>x.texto),['Gol de Ana (Pulpos FC): liga 0:00 1T → proyecto 10:58 1T','Gol de Bea (Paltas FC): liga 12:00 1T → proyecto 12:40 1T','Gol de Ana (Pulpos FC): liga 25:00 2T → proyecto 25:30 2T']);
  assert.equal(parches(f).length,n0,'sin confirmar no se envía nada');
  // la liga todavía no lo permite: no entra ninguno, se dice por qué y no se pierde nada
  let r=await ed.enviarGolesPendientes(831,{confirmado:true});assert.deepEqual([r.enviados.length,r.fallidos.length,r.pendientes],[0,3,3]);assert.match(r.fallidos[0].motivo,/la liga todavía no permite.*ya tiene autor/);assert.equal(r.fallidos[0].la_liga_no_permite,true);
  assert.deepEqual(j.d.planilla.goles.map(tiempo),[[10,58,1],[12,40,1],[25,30,2]]);
  // envío parcial: la liga acepta todos menos el 3127
  f.rechaza=new Set([3127]);r=await ed.enviarGolesPendientes(831,{confirmado:true});
  assert.deepEqual(r.enviados.map(x=>x.id),[3126,3128]);assert.deepEqual(r.fallidos.map(x=>x.id),[3127]);assert.equal(r.pendientes,1);assert.deepEqual(Object.keys(j.d.golesPendientes),['3127']);
  assert.deepEqual(f.goles.map(tiempo),[[10,58,1],[12,0,1],[25,30,2]]);
  assert.equal(j.d.unido,unido,'el video compilado NO se invalida: los tiempos del proyecto no cambiaron');assert.deepEqual(j.d.planilla.goles.map(tiempo),[[10,58,1],[12,40,1],[25,30,2]]);
  // otro tipo de error (no un 409): se corta, se informa y sigue pendiente
  f.rechaza=null;f.falla500=true;r=await ed.enviarGolesPendientes(831,{confirmado:true});assert.equal(r.enviados.length,0);assert.equal(r.pendientes,1);assert.equal(r.fallidos[0].la_liga_no_permite,false);assert.match(r.fallidos[0].motivo,/Error interno|500/);
  // acepta después: entra y ya no hay pendientes; apretar de nuevo dice que no hay nada
  f.falla500=false;r=await ed.enviarGolesPendientes(831,{confirmado:true});assert.deepEqual([r.enviados.length,r.pendientes],[1,0]);assert.deepEqual(tiempo(f.goles[1]),[12,40,1]);
  r=await ed.enviarGolesPendientes(831,{confirmado:true});assert.equal(r.nada,true);
  // corregir un gol (cambia el video) sigue bloqueado en un partido ya publicado
  await assert.rejects(ed.corregirGol(831,{gol_id:3126,minuto:1,segundo:0,periodo:1,confirmado:true}),/YouTube/);
 }finally{f.srv.close();}});

test('pendientes: proyecto ANTERIOR al registro -> se deducen comparando con la liga (y sobreviven a recargar el partido)',async()=>{
 const f=await ligaFalsa();try{const {j,ed,releer,completos}=await entorno(f);
  // proyecto viejo: 3126 y 3127 corregidos sólo en el proyecto, sin registro
  j.d.planilla.goles=j.d.planilla.goles.map(g=>g.id===3126?{...g,minuto:10,segundo:58}:g.id===3127?{...g,minuto:12,segundo:40}:g);assert.equal(j.d.golesPendientes,undefined);
  j.d.linea={medios:[],items:[],opciones:{}};const prev=await ed.marcadorPrevia(831);
  assert.deepEqual(prev.pendientes.map(p=>p.texto),['Gol de Ana (Pulpos FC): liga 0:00 1T → proyecto 10:58 1T','Gol de Bea (Paltas FC): liga 12:00 1T → proyecto 12:40 1T'],'el botón aparece con los 2 goles');
  assert.equal(j.d.golesDeducidos,true);assert.deepEqual(j.d.planilla.goles.map(tiempo),[[10,58,1],[12,40,1],[25,0,2]],'deducir no cambia el proyecto');
  await releer();assert.deepEqual(j.d.planilla.goles.map(tiempo),[[10,58,1],[12,40,1],[25,0,2]]);
  f.rechaza=null;const r=await ed.enviarGolesPendientes(831,{confirmado:true});assert.equal(r.enviados.length,2);assert.deepEqual(f.goles.map(tiempo),[[10,58,1],[12,40,1],[25,0,2]]);
  // ya deducido: un cambio hecho después EN LA LIGA (otro planillero) no es un pendiente: al recargar manda la liga
  Object.assign(f.goles[2],{minuto:26,segundo:5});const n=f.pedidos.length;const otra=await ed.marcadorPrevia(831);assert.deepEqual(otra.pendientes,[]);assert.equal(f.pedidos.length,n,'no se vuelve a consultar la liga en cada vista');
  await releer();assert.deepEqual(tiempo(gol(j,3128)),[26,5,2]);
  // el otro camino del proyecto viejo: recargar el partido antes de abrir el editor (elegir -> ponerPlanilla) también deduce
  const j2={d:{partido:j.d.partido,planilla:{...j.d.planilla,goles:j.d.planilla.goles.map(g=>g.id===3128?{...g,minuto:27,segundo:0}:g)}}};
  PartidosCompletos.prototype.ponerPlanilla.call({log(){}},j2,(await completos.liga.consultarPartido(831)).planilla);
  assert.deepEqual(Object.keys(j2.d.golesPendientes),['3128']);assert.deepEqual(tiempo(j2.d.planilla.goles.find(g=>g.id===3128)),[27,0,2]);
  // partido nuevo (sin planilla previa): nada que deducir, la planilla de la liga entra tal cual; en vivo (deducir:false) manda la liga
  const j3={d:{partido:j.d.partido}};PartidosCompletos.prototype.ponerPlanilla.call({log(){}},j3,{goles:f.goles.map(g=>({...g}))});assert.deepEqual(j3.d.golesPendientes,{});assert.equal(j3.d.golesDeducidos,true);
  const j4={d:{partido:j.d.partido,planilla:{goles:[{id:3128,minuto:1,segundo:0,periodo:2}]}}};PartidosCompletos.prototype.ponerPlanilla.call({log(){}},j4,{goles:f.goles.map(g=>({...g}))},{deducir:false});assert.deepEqual(j4.d.golesPendientes,{});assert.deepEqual(tiempo(j4.d.planilla.goles[2]),[26,5,2]);
 }finally{f.srv.close();}});
