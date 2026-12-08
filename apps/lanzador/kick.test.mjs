// Kick: OAuth (PKCE + secreto), categoría de deporte y título del partido siguiente, contra un Kick FALSO local.
// Ningún test sale a internet ni usa credenciales reales.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import http from 'node:http';import {resolve} from 'node:path';import {createHash} from 'node:crypto';
import {KickCanal,tituloKick} from './kick.mjs';import {atenderKick} from './kick-api.mjs';import {TituloKick,ESPERAS_KICK} from './kick-vivo.mjs';import {partidoVivo} from './completo-api.mjs';

const temporal=t=>{const d=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-kick-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;};
const escuchar=(t,fn)=>new Promise(ok=>{const s=http.createServer(fn).listen(0,'127.0.0.1',()=>{t.after(()=>new Promise(c=>{s.closeAllConnections?.();s.close(c);}));ok('http://127.0.0.1:'+s.address().port);});});
const leer=async q=>{let b='';for await(const c of q)b+=c;return b;};

async function kickFalso(t,{categorias={Sports:[{id:15,name:'Sports'},{id:99,name:'Sports Betting'}]}}={}){
 const k={auth:[],token:[],api:[],codigos:new Map(),n:0,canal:{stream_title:'viejo',category_id:1}};
 k.base=await escuchar(t,async(q,r)=>{const u=new URL(q.url,'http://x');const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(d));};
  if(u.pathname==='/oauth/authorize'){const p=u.searchParams;k.auth.push(p);const code='codigo-'+(++k.n);k.codigos.set(code,{challenge:p.get('code_challenge'),redirect:p.get('redirect_uri')});const v=new URL(p.get('redirect_uri'));v.search=new URLSearchParams({state:p.get('state'),code}).toString();r.writeHead(302,{Location:v.href});return r.end();}
  if(u.pathname==='/oauth/token'){const p=new URLSearchParams(await leer(q));k.token.push(p);if(p.get('client_secret')!=='secreto-kick')return json({error:'invalid_client'},401);
   if(p.get('grant_type')==='authorization_code'){const c=k.codigos.get(p.get('code'));k.codigos.delete(p.get('code'));
    if(!c||c.redirect!==p.get('redirect_uri')||createHash('sha256').update(p.get('code_verifier')||'').digest('base64url')!==c.challenge)return json({error:'invalid_grant'},400);
    return json({access_token:'acceso-'+k.n,refresh_token:'renovacion-kick',expires_in:7200,scope:'user:read channel:read channel:write',token_type:'Bearer'});}
   if(p.get('grant_type')==='refresh_token'&&p.get('refresh_token')==='renovacion-kick')return json({access_token:'acceso-renovado',refresh_token:'renovacion-kick',expires_in:7200});
   return json({error:'invalid_grant'},400);}
  if(u.pathname.startsWith('/public/')){const ruta=u.pathname.slice('/public/'.length),body=await leer(q);k.api.push({metodo:q.method,ruta,query:u.searchParams,auth:q.headers.authorization,body:body?JSON.parse(body):null});
   if(!/^Bearer acceso/.test(q.headers.authorization||'')||q.headers.authorization===k.vencido)return json({message:'Unauthorized'},401);
   if(q.method==='GET'&&ruta==='v2/categories')return json({data:u.searchParams.get('id')?[{id:Number(u.searchParams.get('id')),name:'Fútbol'}]:categorias[u.searchParams.get('name')]||[],message:'OK'});
   if(q.method==='PATCH'&&ruta==='v1/channels'){const b=JSON.parse(body);if(k.fallas>0){k.fallas--;return json({message:'Kick caído'},503);}if(b.category_id&&b.category_id===k.rechaza)return json({message:'Invalid category'},400);Object.assign(k.canal,b);r.writeHead(204);return r.end();}
   return json({message:'ruta falsa desconocida'},404);}
  r.writeHead(404);r.end();});
 return k;
}
const PARTIDO={fixture_id:'f22',equipo_local:'Halcones',equipo_visitante:'Cóndores',etapa:'Jornada 5',edicion:9};
async function director(t,dir,k,{env={},partidos=async()=>[{id:'f22',...PARTIDO,fecha_hora:'2999-01-01T11:00:00'}]}={}){
 const c={};c.base=await escuchar(t,(q,r)=>atenderKick(q,r,{kick:c.kick,completos:{liga:{partidos},abrir:()=>({d:{partido:{fixture_id:'f9',equipo_local:'Cuervos',equipo_visitante:'3 Leches'},config:{}}})},abrir:async url=>{const x=await fetch(url);c.vuelta=await x.text();}}).then(h=>{if(!h){r.writeHead(404);r.end();}}));
 c.kick=new KickCanal({dir,env,callback:c.base+'/kick/callback',authURL:k.base+'/oauth/authorize',tokenURL:k.base+'/oauth/token',apiURL:k.base+'/public/'});
 c.post=async(ruta,d={},h={'X-Cerritos':'1'})=>{const r=await fetch(c.base+ruta,{method:'POST',headers:{...h,'Content-Type':'application/json'},body:JSON.stringify(d)});return {status:r.status,d:await r.json()};};
 c.get=async ruta=>(await fetch(c.base+ruta)).json();return c;
}

test('Kick: sin app configurada no se llama a Kick y lo dice',async t=>{
 const k=await kickFalso(t),c=await director(t,temporal(t),k);
 const e=await c.get('/kick/estado');assert.equal(e.configurado,false);assert.equal(e.conectado,false);assert.equal(e.siguiente.fixture_id,'f22');
 const con=await c.post('/kick/conectar');assert.equal(con.status,400);assert.match(con.d.error,/cliente de Kick/);
 const tit=await c.post('/kick/titulo');assert.equal(tit.status,400);
 assert.equal(k.auth.length+k.token.length+k.api.length,0);
});

test('Kick: conectar con PKCE + secreto y poner título del partido siguiente con categoría Sports',async t=>{
 const k=await kickFalso(t),dir=temporal(t),c=await director(t,dir,k);
 assert.equal((await c.post('/kick/cliente',{client_id:'01KICKCLIENTE',client_secret:'secreto-kick'})).d.configurado,true);
 assert.ok(!JSON.stringify(await c.get('/kick/estado')).includes('secreto-kick'));// el secreto nunca vuelve al navegador
 const con=await c.post('/kick/conectar');assert.equal(con.status,200);assert.match(c.vuelta,/Kick conectado/);
 const a=k.auth[0];assert.equal(a.get('code_challenge_method'),'S256');assert.equal(a.get('scope'),'user:read channel:read channel:write');assert.equal(a.get('redirect_uri'),c.base+'/kick/callback');
 assert.equal(k.token[0].get('client_secret'),'secreto-kick');assert.ok(k.token[0].get('code_verifier'));
 assert.ok(!fs.readFileSync(resolve(dir,'kick-token.json'),'utf8').includes('acceso-'));
 const tit=await c.post('/kick/titulo');assert.equal(tit.status,200,JSON.stringify(tit.d));
 assert.equal(tit.d.titulo,'Halcones vs Cóndores | Jornada 5 | Liga Cerritos 9');assert.equal(tit.d.categoria,'Sports');assert.equal(tit.d.fixture_id,'f22');
 assert.deepEqual(k.canal,{stream_title:'Halcones vs Cóndores | Jornada 5 | Liga Cerritos 9',category_id:15});// exacto: no «Sports Betting»
 const e=await c.get('/kick/estado');assert.equal(e.conectado,true);assert.equal(e.categoria.id,15);assert.equal(e.ultimo.titulo,tit.d.titulo);
 // La categoría se busca una sola vez; token vencido → renueva con el refresh_token y reintenta.
 k.vencido='Bearer '+c.kick.access.token;await c.post('/kick/titulo');
 assert.equal(k.api.filter(x=>x.ruta==='v2/categories').length,1);assert.equal(k.token.at(-1).get('grant_type'),'refresh_token');assert.equal(k.api.at(-1).auth,'Bearer acceso-renovado');
 // Órdenes sin X-Cerritos (otra página del navegador) se rechazan.
 assert.equal((await c.post('/kick/titulo',{},{})).status,403);
 assert.equal((await c.post('/kick/desconectar')).d.conectado,false);
});

test('Kick: sin «Sports» usa la siguiente; CERRITOS_KICK_CATEGORIA fija otra; sin liga usa el partido elegido',async t=>{
 const k=await kickFalso(t,{categorias:{Soccer:[{id:31,name:'Soccer'}]}}),c=await director(t,temporal(t),k,{partidos:async()=>{throw Error('Inicia sesión.');}});
 await c.post('/kick/cliente',{client_id:'01KICKCLIENTE',client_secret:'secreto-kick'});await c.post('/kick/conectar');
 const tit=await c.post('/kick/titulo');assert.equal(tit.d.categoria,'Soccer');assert.equal(tit.d.fixture_id,'f9');assert.match(tit.d.titulo,/^Cuervos vs 3 Leches/);assert.equal(k.canal.category_id,31);
 const k2=await kickFalso(t,{categorias:{}}),c2=await director(t,temporal(t),k2,{env:{CERRITOS_KICK_CATEGORIA:'777'}});
 await c2.post('/kick/cliente',{client_id:'01KICKCLIENTE',client_secret:'secreto-kick'});await c2.post('/kick/conectar');
 const t2=await c2.post('/kick/titulo');assert.equal(t2.status,200,JSON.stringify(t2.d));assert.equal(k2.canal.category_id,777);
 const k3=await kickFalso(t,{categorias:{}}),c3=await director(t,temporal(t),k3);
 await c3.post('/kick/cliente',{client_id:'01KICKCLIENTE',client_secret:'secreto-kick'});await c3.post('/kick/conectar');
 // Sin categoría en Kick: el título se pone igual, no se toca la categoría del canal y se avisa.
 const t3=await c3.post('/kick/titulo');assert.equal(t3.status,200,JSON.stringify(t3.d));assert.equal(t3.d.categoria,null);assert.match(t3.d.aviso,/Falta la categoría.*No encontré la categoría de deportes/);
 assert.deepEqual(k3.canal,{stream_title:'Halcones vs Cóndores | Jornada 5 | Liga Cerritos 9',category_id:1});assert.match((await c3.get('/kick/estado')).ultimo.aviso,/Falta la categoría/);
});

test('Kick: si rechaza la categoría guardada pone sólo el título y la busca de nuevo la próxima vez',async t=>{
 const k=await kickFalso(t),c=await director(t,temporal(t),k);await c.post('/kick/cliente',{client_id:'01KICKCLIENTE',client_secret:'secreto-kick'});await c.post('/kick/conectar');
 k.rechaza=15;const a=await c.post('/kick/titulo');assert.equal(a.status,200);assert.match(a.d.aviso,/no aceptó la categoría Sports/);assert.equal(k.canal.category_id,1);assert.match(k.canal.stream_title,/^Halcones/);
 k.rechaza=null;const b=await c.post('/kick/titulo');assert.equal(b.d.categoria,'Sports');assert.equal(b.d.aviso,null);assert.equal(k.canal.category_id,15);
 // Un fallo de Kick al poner el título sí es error (no se confunde con la categoría).
 k.fallas=1;const f=await c.post('/kick/titulo');assert.equal(f.status,400);assert.match(f.d.error,/Kick caído/);
});

test('Kick: título con el mismo formato que YouTube y máximo 100 caracteres',()=>{
 assert.equal(tituloKick(PARTIDO),'Halcones vs Cóndores | Jornada 5 | Liga Cerritos 9');
 assert.equal(Array.from(tituloKick({...PARTIDO,equipo_local:'Ñ'.repeat(150)})).length,100);
});

// --- Qué partido se transmite (partidoVivo) ---
const chile=h=>Date.parse('2026-12-06T'+h+':00-03:00');
const P=(id,hora,x={})=>({id,equipo_local:'Local'+id,equipo_visitante:'Visita'+id,etapa:'Jornada 6',edicion:9,fecha_hora:'2026-12-06T'+hora+':00',estado_partido:'no_jugado',...x});
// Director de mentira: lista de la liga, elección de la planilla (fixtureElegido), de «Partido completo» y cronómetro.
const mesa=(lista,x={})=>{const m={trabajos:new Map(),crono:null,elegido:null,cronometro:()=>m.crono,liga:{fixtureElegido:null,partidos:async()=>{m.consultas++;return lista;}},consultas:0,abrir:()=>{if(!m.elegido)throw Error('Elige un partido.');return {d:{partido:m.elegido}};},...x};return m;};
const quien=async(m,hora)=>{const r=await partidoVivo(m,chile(hora));return [r.partido.fixture_id,r.origen];};

test('partido a transmitir: con 45 min de atraso manda el elegido de hoy; sin elección, el horario',async()=>{
 const m=mesa([P(1,'15:00'),P(2,'16:00')]);
 assert.deepEqual(await quien(m,'15:45'),[2,'liga']);
 m.liga.fixtureElegido=1;assert.deepEqual(await quien(m,'15:45'),[1,'elegido']);
 m.liga.fixtureElegido=null;m.elegido={fixture_id:1};assert.deepEqual(await quien(m,'15:45'),[1,'elegido']);// elegido en «Partido completo»
 m.liga.fixtureElegido=2;assert.deepEqual(await quien(m,'15:45'),[2,'elegido']);// la planilla va antes
});

test('partido a transmitir: una elección vieja o terminada no le gana al horario; uno en vivo les gana a todos',async()=>{
 const viejo=P(9,'15:00',{fecha_hora:'2026-11-29T15:00:00'});
 const m=mesa([viejo,P(1,'15:00'),P(2,'16:00'),P(3,'17:00')]);
 m.liga.fixtureElegido=9;assert.deepEqual(await quien(m,'15:10'),[1,'liga']);
 m.elegido={fixture_id:3};assert.deepEqual(await quien(m,'15:10'),[3,'elegido']);m.elegido=null;// la vieja no tapa a la de hoy
 // El Director marca «en transmisión» lo que tenga cargado: ni así gana uno de otra fecha, ni uno olvidado en vivo.
 Object.assign(viejo,{transmision_en_vivo:true,estado_partido:'en_vivo'});assert.deepEqual(await quien(m,'15:10'),[1,'liga']);
 m.crono={fixture_id:9,estado:'pausado',ultimo_cambio:'2026-11-29T19:00:00Z'};assert.deepEqual(await quien(m,'15:10'),[1,'liga']);
 // No está en la lista y es de otra fecha.
 m.crono=null;m.liga.fixtureElegido=77;m.liga.actual={fixture_id:77,fecha:'2026-11-29'};assert.deepEqual(await quien(m,'15:10'),[1,'liga']);
 // Elegido de hoy pero terminado: en la liga, o visto terminar por el Director aunque la liga lo siga mostrando en vivo.
 const n=mesa([P(1,'15:00',{estado_partido:'finalizado'}),P(2,'16:00')]);n.liga.fixtureElegido=1;assert.deepEqual(await quien(n,'15:50'),[2,'liga']);
 const o=mesa([P(1,'15:00',{estado_partido:'en_vivo',transmision_en_vivo:true}),P(2,'16:00')]);o.liga.fixtureElegido=1;assert.deepEqual(await quien(o,'15:50'),[1,'en_vivo']);
 o.crono={fixture_id:1,estado:'finalizado'};assert.deepEqual(await quien(o,'15:50'),[2,'liga']);
 o.crono=null;o.trabajos.set('1',{d:{partido:{fixture_id:1,estado:'finalizado'}}});assert.deepEqual(await quien(o,'15:50'),[2,'liga']);
 // En vivo en la liga, con otro elegido de hoy.
 const v=mesa([P(1,'15:00',{estado_partido:'en_vivo'}),P(2,'16:00')]);v.liga.fixtureElegido=2;assert.deepEqual(await quien(v,'15:45'),[1,'en_vivo']);
 v.crono={fixture_id:2,estado:'corriendo',ultimo_cambio:'2026-12-06T18:40:00Z'};assert.deepEqual(await quien(v,'15:45'),[2,'en_vivo']);// el cronómetro en juego
});

test('partido a transmitir: sin lista de la liga queda el elegido, salvo que sea viejo o esté terminado',async()=>{
 const m=mesa(null,{elegido:{fixture_id:5,equipo_local:'A',equipo_visitante:'B',fecha:'2026-12-06'}});assert.deepEqual(await quien(m,'15:00'),[5,'elegido']);
 m.elegido={fixture_id:5,fecha:'2026-11-29'};await assert.rejects(quien(m,'15:00'),/ya pasó o terminó/);
 m.elegido={fixture_id:5,fecha:'2026-12-06',estado:'finalizado'};await assert.rejects(quien(m,'15:00'),/ya pasó o terminó/);
 m.elegido=null;await assert.rejects(quien(m,'15:00'),/Elige un partido/);
});

// --- Título durante la transmisión (TituloKick) ---
async function alAire(t,lista,hora='15:00'){
 const k=await kickFalso(t),r={ms:chile(hora)},m=mesa(lista),logs=[],c=await director(t,temporal(t),k);c.kick.ahora=()=>r.ms;
 await c.post('/kick/cliente',{client_id:'01KICKCLIENTE',client_secret:'secreto-kick'});await c.post('/kick/conectar');
 const nuevo=()=>new TituloKick({kick:c.kick,elegir:()=>partidoVivo(m,r.ms),log:x=>logs.push(x),ahora:()=>r.ms});
 const v={k,m,c,logs,r,tk:nuevo(),nuevo,titulos:()=>k.api.filter(x=>x.metodo==='PATCH').map(x=>x.body.stream_title.split(' ')[0])};
 v.listo=async()=>{while(v.tk.ocupado)await v.tk.ocupado;};
 v.obs=async d=>{v.tk.obs(d);await v.listo();};v.empieza=()=>v.obs({outputActive:true,outputState:'OBS_WEBSOCKET_OUTPUT_STARTED'});v.corta=()=>v.obs({outputActive:false,outputState:'OBS_WEBSOCKET_OUTPUT_STOPPED'});
 // Vueltas del cronómetro, cada 2 s como en cerritos.mjs.
 v.vueltas=async(crono,segundos=10)=>{m.crono=crono&&{ultimo_cambio:new Date(r.ms).toISOString(),...crono};for(let i=0;i<segundos;i+=2){r.ms+=2000;v.tk.paso(m.crono);await v.listo();}};
 return v;
}

test('Kick al aire: dos partidos seguidos sin cortar OBS, un título por partido y sin pisar el que está en juego',async t=>{
 const lista=[P(1,'15:00'),P(2,'16:00'),P(3,'17:00')],v=await alAire(t,lista,'14:50');
 await v.vueltas({fixture_id:1,estado:'corriendo'});assert.deepEqual(v.titulos(),[],'sin OBS al aire no se toca');
 await v.vueltas({fixture_id:1,estado:'no_iniciado'});await v.empieza();assert.deepEqual(v.titulos(),['Local1']);
 await v.vueltas({fixture_id:1,estado:'corriendo'},60);await v.vueltas({fixture_id:1,estado:'entretiempo'});await v.vueltas({fixture_id:1,estado:'corriendo'});
 const consultas=v.m.consultas;
 // Mirar la planilla del siguiente, un corte de red de OBS o perder su conexión no cambian el título del partido en juego.
 await v.vueltas({fixture_id:2,estado:'no_iniciado'});v.r.ms=chile('15:45');
 await v.obs({outputActive:false,outputState:'OBS_WEBSOCKET_OUTPUT_RECONNECTING'});await v.obs({outputActive:true,outputState:'OBS_WEBSOCKET_OUTPUT_RECONNECTED'});
 v.tk.desconectado();await v.obs({outputActive:true,outputDuration:3300000});
 await v.vueltas({fixture_id:1,estado:'corriendo'},300);assert.deepEqual(v.titulos(),['Local1']);assert.equal(v.m.consultas,consultas,'con el título puesto no se consulta la liga');
 // Termina el 1 (la liga lo sigue mostrando en vivo) y empieza el 2 con 45 min de atraso.
 Object.assign(lista[0],{estado_partido:'en_vivo',transmision_en_vivo:true});await v.vueltas({fixture_id:1,estado:'finalizado'},60);assert.deepEqual(v.titulos(),['Local1']);
 v.r.ms=chile('16:45');await v.vueltas({fixture_id:2,estado:'no_iniciado'});assert.deepEqual(v.titulos(),['Local1']);
 await v.vueltas({fixture_id:2,estado:'corriendo'},120);assert.deepEqual(v.titulos(),['Local1','Local2']);assert.equal(v.k.canal.stream_title,'Local2 vs Visita2 | Jornada 6 | Liga Cerritos 9');
 // Volver a un partido ya titulado o a uno viejo que quedó corriendo no pisa el actual.
 await v.vueltas({fixture_id:1,estado:'corriendo'});await v.vueltas({fixture_id:99,estado:'corriendo',ultimo_cambio:'2026-11-29T19:00:00Z',fecha:'2026-11-29'},60);assert.deepEqual(v.titulos(),['Local1','Local2']);
 // OBS cortado: el 3 empieza y no se toca nada.
 await v.corta();await v.vueltas({fixture_id:3,estado:'corriendo'},60);assert.equal(v.titulos().length,2);
});

test('Kick al aire: si al salir se adivinó otro partido, se corrige cuando empieza el de verdad',async t=>{
 const v=await alAire(t,[P(1,'15:00'),P(2,'16:00')],'15:45');await v.empieza();assert.deepEqual(v.titulos(),['Local2']);
 await v.vueltas({fixture_id:1,estado:'corriendo'},20);assert.deepEqual(v.titulos(),['Local2','Local1']);
 await v.vueltas({fixture_id:1,estado:'finalizado'});await v.vueltas({fixture_id:2,estado:'corriendo'},20);assert.deepEqual(v.titulos(),['Local2','Local1','Local2']);
});

test('Kick al aire: si Kick falla se reintenta con espera y se recupera; nunca lanza',async t=>{
 const v=await alAire(t,[P(1,'15:00'),P(2,'16:00')]);v.k.fallas=2;await v.empieza();assert.equal(v.titulos().length,1);assert.equal(v.k.canal.stream_title,'viejo');assert.match(v.logs[0],/se sigue transmitiendo.*Kick caído.*15 s/);
 await v.vueltas({fixture_id:1,estado:'corriendo'},10);assert.equal(v.titulos().length,1,'espera antes de reintentar');
 await v.vueltas({fixture_id:1,estado:'corriendo'},10);assert.equal(v.titulos().length,2);
 await v.vueltas({fixture_id:1,estado:'corriendo'},70);assert.equal(v.titulos().length,3);assert.match(v.k.canal.stream_title,/^Local1/);
 await v.vueltas({fixture_id:1,estado:'corriendo'},400);assert.equal(v.titulos().length,3);
});

test('Kick al aire: con Kick caído deja de intentar, y el partido siguiente parte de cero',async t=>{
 const v=await alAire(t,[P(1,'15:00'),P(2,'16:00')]);await v.empieza();v.k.fallas=1000;
 await v.vueltas({fixture_id:2,estado:'corriendo'},1800);assert.equal(v.titulos().length,1+1+ESPERAS_KICK.length);assert.match(v.logs.at(-1),/No se intenta más/);
 v.k.fallas=0;await v.vueltas({fixture_id:2,estado:'corriendo'},60);assert.match(v.k.canal.stream_title,/^Local1/);
 // El botón sigue sirviendo y lo automático no repite lo que se puso a mano.
 const b=await v.c.kick.ponerTitulo({...P(2,'16:00'),fixture_id:2});assert.match(b.titulo,/^Local2/);const n=v.titulos().length;await v.vueltas({fixture_id:2,estado:'corriendo'},60);assert.equal(v.titulos().length,n);
 // Cortar OBS con un reintento pendiente lo cancela.
 v.k.fallas=1;await v.vueltas({fixture_id:1,estado:'corriendo'},4);assert.equal(v.titulos().length,n+1);await v.corta();await v.vueltas({fixture_id:1,estado:'corriendo'},60);assert.equal(v.titulos().length,n+1);
});

test('Kick al aire: Director reabierto a mitad de la transmisión respeta el título y sigue con el partido siguiente',async t=>{
 const v=await alAire(t,[P(1,'15:00'),P(2,'16:00')]);await v.empieza();v.r.ms=chile('15:45');v.c.kick.puesto=null;v.tk=v.nuevo();
 await v.obs({outputActive:true,outputDuration:46*60000});assert.deepEqual(v.titulos(),['Local1']);
 await v.vueltas({fixture_id:2,estado:'corriendo'});assert.deepEqual(v.titulos(),['Local1','Local2']);
});

test('Kick: dos pedidos a la vez del mismo partido son uno; de partidos distintos van en orden',async t=>{
 const v=await alAire(t,[]),a={...P(1,'15:00'),fixture_id:1},b={...P(2,'16:00'),fixture_id:2};
 const [x,y,z]=await Promise.all([v.c.kick.ponerTitulo(a),v.c.kick.ponerTitulo(a),v.c.kick.ponerTitulo(b)]);
 assert.equal(x,y);assert.equal(z.fixture_id,'2');assert.deepEqual(v.titulos(),['Local1','Local2']);
});
