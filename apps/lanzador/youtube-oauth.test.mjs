// OAuth 2.0 de escritorio (loopback + PKCE) y transmisión en vivo con la API de YouTube, contra un Google FALSO
// (servidor HTTP local). Ningún test usa credenciales reales ni sale a internet.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import http from 'node:http';import {resolve} from 'node:path';import {createHash} from 'node:crypto';
import {YoutubeOAuth,PERMISO_VIVO} from './youtube.mjs';import {TransmisionYoutube,siguientePartido} from './youtube-vivo.mjs';import {atenderCompleto} from './completo-api.mjs';

const temporal=t=>{const d=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-yt-'));t.after(()=>fs.rmSync(d,{recursive:true,force:true}));return d;};
const escuchar=(t,fn)=>new Promise(ok=>{const s=http.createServer(fn).listen(0,'127.0.0.1',()=>{t.after(()=>new Promise(c=>{s.closeAllConnections?.();s.close(c);}));ok('http://127.0.0.1:'+s.address().port);});});
const leer=async q=>{let b='';for await(const c of q)b+=c;return b;};
const CLIENTE='123-prueba.apps.googleusercontent.com';

// Google falso: /auth redirige al loopback con code+state, /token verifica PKCE, /youtube/v3 imita liveBroadcasts/liveStreams.
async function googleFalso(t,{scope='https://www.googleapis.com/auth/youtube.upload '+PERMISO_VIVO,streaming=true}={}){
 const g={auth:[],token:[],api:[],codigos:new Map(),n:0};
 g.base=await escuchar(t,async(q,r)=>{const u=new URL(q.url,'http://x');const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(d));};
  if(u.pathname==='/auth'){const p=u.searchParams;g.auth.push(p);const code='codigo-'+(++g.n);g.codigos.set(code,{challenge:p.get('code_challenge'),redirect:p.get('redirect_uri'),client:p.get('client_id')});const v=new URL(p.get('redirect_uri'));v.search=new URLSearchParams({state:p.get('state'),code,scope:p.get('scope')}).toString();r.writeHead(302,{Location:v.href});return r.end();}
  if(u.pathname==='/token'){const p=new URLSearchParams(await leer(q));g.token.push(p);
   if(p.get('grant_type')==='authorization_code'){const c=g.codigos.get(p.get('code'));g.codigos.delete(p.get('code'));
    if(!c||c.client!==p.get('client_id')||c.redirect!==p.get('redirect_uri')||createHash('sha256').update(p.get('code_verifier')||'').digest('base64url')!==c.challenge)return json({error:'invalid_grant'},400);
    return json({access_token:'acceso-'+g.n,refresh_token:'renovacion-secreta',expires_in:3600,scope,token_type:'Bearer'});}
   if(p.get('grant_type')==='refresh_token'&&p.get('refresh_token')==='renovacion-secreta')return json({access_token:'acceso-renovado',expires_in:3600,scope});
   return json({error:'invalid_grant'},400);}
  if(u.pathname.startsWith('/youtube/v3/')){const ruta=u.pathname.slice('/youtube/v3/'.length),body=await leer(q);g.api.push({metodo:q.method,ruta,query:u.searchParams,auth:q.headers.authorization,body:body?JSON.parse(body):null});
   if(!/^Bearer acceso/.test(q.headers.authorization||''))return json({error:{message:'sin token'}},401);
   if(!streaming)return json({error:{message:'not enabled',errors:[{reason:'liveStreamingNotEnabled'}]}},403);
   if(q.method==='POST'&&ruta==='liveBroadcasts')return json({id:'emision1',status:{privacyStatus:JSON.parse(body).status.privacyStatus}});
   if(q.method==='POST'&&ruta==='liveStreams')return json({id:'stream1',cdn:{ingestionInfo:{ingestionAddress:'rtmp://a.rtmp.youtube.com/live2',streamName:'clave-rtmp-secreta'}}});
   if(q.method==='GET'&&ruta==='liveStreams')return json({items:[{id:'stream1',cdn:{ingestionInfo:{ingestionAddress:'rtmp://a.rtmp.youtube.com/live2',streamName:'clave-rtmp-secreta'}}}]});
   if(q.method==='PUT'&&ruta==='videos')return g.categoriaFalla?json({error:{message:'sin permiso'}},403):json({id:JSON.parse(body).id,snippet:JSON.parse(body).snippet});
   if(q.method==='POST'&&ruta==='liveBroadcasts/bind')return json({id:'emision1'});
   if(q.method==='POST'&&ruta==='liveBroadcasts/transition')return json({id:'emision1',status:{lifeCycleStatus:'complete'}});
   return json({error:{message:'ruta falsa desconocida'}},404);}
  r.writeHead(404);r.end();});
 return g;
}
// Cerritos mínimo: sólo las rutas de YouTube de completo-api, con el callback loopback en su propio puerto.
async function cerritos(t,dir,g,{env={},obs,liga}={}){
 const c={dir};const partido={fixture_id:'f9',equipo_local:'Cuervos',equipo_visitante:'3 Leches',etapa:'Jornada 4',edicion:9};
 c.base=await escuchar(t,(q,r)=>atenderCompleto(q,r,{completos:{liga,abrir:()=>({d:{partido,config:{privacidad:'unlisted'}}})},oauth:c.oauth,abrir:async url=>{const x=await fetch(url);c.vuelta=await x.text();},vivo:c.vivo,obs}));
 c.oauth=new YoutubeOAuth({dir,env,callback:c.base+'/youtube/callback',authURL:g.base+'/auth',tokenURL:g.base+'/token'});
 c.vivo=new TransmisionYoutube({oauth:c.oauth,apiURL:g.base+'/youtube/v3/'});
 c.post=async(ruta,d={})=>{const r=await fetch(c.base+ruta,{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});return {status:r.status,d:await r.json()};};
 c.get=async ruta=>(await fetch(c.base+ruta)).json();
 return c;
}

test('YouTube: sin client_id todo sigue como hoy y no se llama a Google',async t=>{
 const g=await googleFalso(t),dir=temporal(t),c=await cerritos(t,dir,g);
 assert.deepEqual(c.oauth.estado(),{configurado:false,origen:null,aviso:null,conectado:false,envivo:false});
 const con=await c.post('/youtube/conectar',{envivo:true});assert.equal(con.status,400);assert.match(con.d.error,/client_id/);
 const pre=await c.post('/youtube/en-vivo/preparar',{});assert.equal(pre.status,400);assert.match(pre.d.error,/client_id/);
 assert.equal((await c.get('/youtube/en-vivo/estado')).disponible,false);
 assert.equal(g.auth.length+g.token.length+g.api.length,0);
});

test('YouTube: client_id en la configuración → loopback + PKCE → transmisión lista en OBS sin exponer la clave',async t=>{
 const g=await googleFalso(t),dir=temporal(t),obs=[];const c=await cerritos(t,dir,g,{obs:async(tipo,datos)=>{obs.push({tipo,datos});return {};}});
 const cfg=await c.post('/youtube/cliente',{client_id:CLIENTE,client_secret:'GOCSPX-de_prueba'});assert.equal(cfg.status,200);assert.equal(cfg.d.configurado,true);assert.equal(cfg.d.conectado,false);
 assert.equal(JSON.parse(fs.readFileSync(resolve(dir,'youtube-client.json'),'utf8')).installed.client_id,CLIENTE);
 // Conectar para transmitir: abre el navegador (aquí fetch), Google falso redirige al loopback y Cerritos canjea el código.
 const con=await c.post('/youtube/conectar',{envivo:true});assert.equal(con.status,200);assert.match(c.vuelta,/Canal de YouTube conectado/);
 const a=g.auth[0];assert.equal(a.get('client_id'),CLIENTE);assert.equal(a.get('code_challenge_method'),'S256');assert.equal(a.get('redirect_uri'),c.base+'/youtube/callback');assert.ok(a.get('scope').includes(PERMISO_VIVO));assert.equal(a.get('access_type'),'offline');
 assert.equal(g.token[0].get('client_secret'),'GOCSPX-de_prueba');
 const est=c.oauth.estado();assert.equal(est.conectado,true);assert.equal(est.envivo,true);
 const token=fs.readFileSync(resolve(dir,'youtube-token.json'),'utf8');assert.ok(!token.includes('acceso-'));assert.ok(token.includes(PERMISO_VIVO));
 // Preparar: crea la emisión, el stream RTMP y los enlaza; la clave sólo llega a OBS.
 const pre=await c.post('/youtube/en-vivo/preparar',{privacidad:'unlisted'});assert.equal(pre.status,200,JSON.stringify(pre.d));
 assert.equal(pre.d.url,'https://youtu.be/emision1');assert.equal(pre.d.obsListo,true);assert.ok(!JSON.stringify(pre.d).includes('clave-rtmp-secreta'));
 assert.deepEqual(obs,[{tipo:'SetStreamServiceSettings',datos:{streamServiceType:'rtmp_custom',streamServiceSettings:{server:'rtmp://a.rtmp.youtube.com/live2',key:'clave-rtmp-secreta',use_auth:false}}}]);
 const ins=g.api.find(x=>x.ruta==='liveBroadcasts');assert.match(ins.body.snippet.title,/^Cuervos vs 3 Leches \| Jornada 4 .*En vivo$/);assert.equal(ins.body.status.privacyStatus,'unlisted');assert.equal(ins.body.contentDetails.enableAutoStart,true);assert.equal(ins.body.status.selfDeclaredMadeForKids,false);
 const cat=g.api.find(x=>x.metodo==='PUT'&&x.ruta==='videos');assert.equal(cat.body.id,'emision1');assert.equal(cat.body.snippet.categoryId,'17');assert.equal(cat.body.snippet.title,ins.body.snippet.title);assert.equal(cat.query.get('part'),'snippet');assert.equal(pre.d.categoria,'17');assert.equal(pre.d.aviso,null);
 const bind=g.api.find(x=>x.ruta==='liveBroadcasts/bind');assert.equal(bind.query.get('id'),'emision1');assert.equal(bind.query.get('streamId'),'stream1');
 assert.ok(!fs.readFileSync(resolve(dir,'youtube-vivo.json'),'utf8').includes('clave-rtmp-secreta'));
 assert.equal(c.vivo.urlEnVivo('f9'),'https://youtu.be/emision1');assert.equal(c.vivo.urlEnVivo('otro'),null);
 // Pulsar Preparar otra vez (p. ej. OBS se reinició) reutiliza la misma emisión: no crea otra.
 const otra=await c.post('/youtube/en-vivo/preparar',{});assert.equal(otra.d.url,'https://youtu.be/emision1');assert.equal(g.api.filter(x=>x.metodo==='POST'&&x.ruta==='liveBroadcasts').length,1);assert.equal(obs.length,2);
 const fin=await c.post('/youtube/en-vivo/terminar',{});assert.equal(fin.d.actual.estado,'terminada');assert.equal(g.api.at(-1).query.get('broadcastStatus'),'complete');assert.equal(c.vivo.urlEnVivo('f9'),null);
 // Token vencido: renueva con el refresh_token una sola vez y reintenta.
 c.oauth.access=null;const est2=await c.vivo.estado();assert.equal(est2.disponible,true);await c.post('/youtube/en-vivo/preparar',{});assert.equal(g.token.at(-1).get('grant_type'),'refresh_token');
});

test('YouTube: sin OBS conectado la emisión queda creada y avisa; código robado o vencido no conecta',async t=>{
 const g=await googleFalso(t),dir=temporal(t),c=await cerritos(t,dir,g);
 await c.post('/youtube/cliente',{client_id:CLIENTE});await c.post('/youtube/conectar',{envivo:true});
 assert.equal(g.token[0].get('client_secret'),null,'sin secreto: canje sólo con client_id + PKCE');assert.equal(c.oauth.estado().envivo,true);
 const pre=await c.post('/youtube/en-vivo/preparar',{});assert.equal(pre.d.obsListo,false);assert.match(pre.d.aviso,/OBS/);
 // Un callback sin autorización pendiente (o repetido) se rechaza.
 const r=await fetch(c.base+'/youtube/callback?state=x&code=codigo-1');assert.equal(r.status,400);assert.match((await r.json()).error,/venció|no corresponde/);
});

test('YouTube: canal conectado sólo para subir no puede transmitir; canal sin vivo habilitado da un aviso claro',async t=>{
 const g=await googleFalso(t,{scope:'https://www.googleapis.com/auth/youtube.upload',streaming:false}),dir=temporal(t),c=await cerritos(t,dir,g);
 await c.post('/youtube/cliente',{client_id:CLIENTE,client_secret:'GOCSPX-x'});await c.post('/youtube/conectar',{});
 assert.ok(!g.auth[0].get('scope').includes(PERMISO_VIVO));const e=c.oauth.estado();assert.equal(e.conectado,true);assert.equal(e.envivo,false);
 const pre=await c.post('/youtube/en-vivo/preparar',{});assert.equal(pre.status,400);assert.match(pre.d.error,/Conectar para transmitir/);assert.equal(g.api.length,0);
 // Google dio permiso de vivo pero el canal no tiene la transmisión habilitada.
 fs.writeFileSync(resolve(dir,'youtube-token.json'),JSON.stringify({refresh_token:'renovacion-secreta',scope:PERMISO_VIVO}));
 const pre2=await c.post('/youtube/en-vivo/preparar',{});assert.equal(pre2.status,400);assert.match(pre2.d.error,/YouTube Studio/);
});

test('YouTube: cliente por variable de entorno, JSON de Google, cliente web rechazado y cambio de client_id desconecta',async t=>{
 const dir=temporal(t);
 const env=new YoutubeOAuth({dir,env:{CERRITOS_YOUTUBE_CLIENT_ID:' '+CLIENTE+' '}});assert.deepEqual(env.cliente(),{client_id:CLIENTE});assert.equal(env.estado().origen,'variable');
 const o=new YoutubeOAuth({dir,env:{}});
 fs.writeFileSync(resolve(dir,'youtube-client.json'),JSON.stringify({web:{client_id:CLIENTE,client_secret:'x-y-z'}}));assert.throws(()=>o.cliente(),/App de escritorio/);assert.equal(o.estado().configurado,false);assert.match(o.estado().aviso,/App de escritorio/);
 fs.writeFileSync(resolve(dir,'youtube-client.json'),'{roto');assert.match(o.estado().aviso,/JSON/);
 fs.writeFileSync(resolve(dir,'youtube-client.json'),JSON.stringify({installed:{client_id:CLIENTE,client_secret:'GOCSPX-a',project_id:'p',auth_uri:'https://accounts.google.com/o/oauth2/auth',redirect_uris:['http://localhost']}}));assert.deepEqual(o.cliente(),{client_id:CLIENTE,client_secret:'GOCSPX-a'});
 assert.throws(()=>o.guardarCliente({client_id:'con espacios <script>'}),/no es válido/);assert.throws(()=>o.guardarCliente({client_id:CLIENTE,client_secret:'a"b'}),/secreto/);
 fs.writeFileSync(resolve(dir,'youtube-token.json'),JSON.stringify({refresh_token:'r'}));o.guardarCliente({client_id:CLIENTE,client_secret:'GOCSPX-a'});assert.equal(o.estado().conectado,true,'mismo client_id conserva la sesión');
 o.guardarCliente({client_id:'otro-'+CLIENTE});assert.equal(o.estado().conectado,false,'otro client_id obliga a reconectar');
 assert.equal(o.borrarCliente().configurado,false);
});

test('YouTube en vivo: siguientePartido elige el en vivo, si no el próximo por jugar (hora de Chile)',()=>{
 const ahora=Date.parse('2026-12-07T15:00:00-03:00');// 15:00 en Chile (verano, UTC−3)
 const lista=[{id:1,fecha_hora:'2026-12-07T13:00:00',estado_partido:'finalizado'},{id:2,fecha_hora:'2026-12-07T14:45:00',estado_partido:'no_jugado'},{id:3,fecha_hora:'2026-12-07T16:00:00',estado_partido:'no_jugado'},{id:4,fecha_hora:'2026-12-08T10:00:00'}];
 assert.equal(siguientePartido(lista,ahora).fixture_id,2);// empezó hace 15 min: sigue siendo el de ahora
 assert.equal(siguientePartido(lista,Date.parse('2026-12-07T15:40:00-03:00')).fixture_id,3);// 15:40: ya toca el de las 16:00
 assert.equal(siguientePartido([...lista,{id:5,fecha_hora:'2026-12-07T20:00:00',estado_partido:'en_vivo'}],ahora).fixture_id,5);
 assert.equal(siguientePartido([{id:6,fecha_hora:'2026-12-07T21:00:00Z'},{id:7,fecha_hora:'2026-12-07T18:30:00'}],ahora).fixture_id,6);// 21:00Z = 18:00 Chile
 assert.equal(siguientePartido([{id:8,fecha:'2026-12-07'}],ahora).fixture_id,8);// sólo día: cuenta hoy
 assert.equal(siguientePartido([{id:9,fecha_hora:'2026-12-01T10:00:00'},{id:10,estado_partido:'finalizado'}],ahora),null);
 assert.equal(siguientePartido(null,ahora),null);
});

test('YouTube en vivo: el título sale solo del partido siguiente de la liga, con categoría Deportes',async t=>{
 const g=await googleFalso(t),dir=temporal(t),obs=[];
 const manana=new Date(Date.now()+86400000).toLocaleDateString('sv-SE',{timeZone:'America/Santiago'});
 const liga={partidos:async()=>[{id:'f1',equipo_local:'Viejos',equipo_visitante:'Otros',estado_partido:'finalizado',fecha_hora:'2026-01-01T10:00:00'},{id:'f22',equipo_local:'Halcones',equipo_visitante:'Cóndores',etapa:'Jornada 5',edicion:9,fecha_hora:manana+'T11:00:00',estado_partido:'no_jugado'}]};
 const c=await cerritos(t,dir,g,{obs:async(tipo,datos)=>{obs.push({tipo,datos});return {};},liga});
 const sig=await c.get('/youtube/en-vivo/siguiente');assert.equal(sig.fixture_id,'f22');assert.equal(sig.origen,'liga');assert.equal(sig.categoria,'Deportes');assert.match(sig.titulo,/^Halcones vs Cóndores \| Jornada 5 \| Liga Cerritos 9 \| En vivo$/);
 await c.post('/youtube/cliente',{client_id:CLIENTE});await c.post('/youtube/conectar',{envivo:true});
 const pre=await c.post('/youtube/en-vivo/preparar',{});assert.equal(pre.status,200,JSON.stringify(pre.d));assert.equal(pre.d.fixture_id,'f22');assert.equal(pre.d.titulo,sig.titulo);assert.equal(pre.d.categoria,'17');
 assert.equal(g.api.find(x=>x.ruta==='liveBroadcasts').body.snippet.title,sig.titulo);assert.equal(g.api.find(x=>x.ruta==='videos').body.snippet.categoryId,'17');
 // Misma prioridad que Kick: el elegido de HOY va antes que el horario; uno elegido de otra fecha, no.
 const hoy=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Santiago'}),conHoy=[{id:40,equipo_local:'Atrasados',equipo_visitante:'Otros',fecha_hora:hoy+'T00:00:00',estado_partido:'no_jugado'},...await liga.partidos(),{id:41,equipo_local:'Antiguos',equipo_visitante:'Otros',fecha_hora:'2026-01-01T10:00:00',estado_partido:'no_jugado'}];
 const c3=await cerritos(t,temporal(t),g,{liga:{fixtureElegido:40,partidos:async()=>conHoy}});const s3=await c3.get('/youtube/en-vivo/siguiente');assert.equal(s3.fixture_id,40);assert.equal(s3.origen,'elegido');
 const c4=await cerritos(t,temporal(t),g,{liga:{fixtureElegido:41,partidos:async()=>conHoy.slice(1)}});assert.equal((await c4.get('/youtube/en-vivo/siguiente')).fixture_id,'f22');
 // Sin sesión en la liga: vuelve al partido elegido en «Partido completo», como antes.
 const c2=await cerritos(t,temporal(t),g,{liga:{partidos:async()=>{throw Error('Inicia sesión.');}}});const s2=await c2.get('/youtube/en-vivo/siguiente');assert.equal(s2.fixture_id,'f9');assert.equal(s2.origen,'elegido');
 // Si YouTube rechaza la categoría, la emisión igual queda lista y se avisa.
 g.categoriaFalla=true;fs.rmSync(resolve(dir,'youtube-vivo.json'));const pre2=await c.post('/youtube/en-vivo/preparar',{});assert.equal(pre2.status,200);assert.equal(pre2.d.categoria,null);assert.match(pre2.d.aviso,/categoría Deportes/);assert.equal(pre2.d.obsListo,true);
});
