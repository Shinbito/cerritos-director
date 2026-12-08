// Kick: OAuth (PKCE + secreto), categoría de deporte y título del partido siguiente, contra un Kick FALSO local.
// Ningún test sale a internet ni usa credenciales reales.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import http from 'node:http';import {resolve} from 'node:path';import {createHash} from 'node:crypto';
import {KickCanal,tituloKick} from './kick.mjs';import {atenderKick} from './kick-api.mjs';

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
   if(q.method==='PATCH'&&ruta==='v1/channels'){const b=JSON.parse(body);Object.assign(k.canal,b);r.writeHead(204);return r.end();}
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
 const t3=await c3.post('/kick/titulo');assert.equal(t3.status,400);assert.match(t3.d.error,/categoría de deportes/);assert.equal(k3.canal.stream_title,'viejo');
});

test('Kick: título con el mismo formato que YouTube y máximo 100 caracteres',()=>{
 assert.equal(tituloKick(PARTIDO),'Halcones vs Cóndores | Jornada 5 | Liga Cerritos 9');
 assert.equal(Array.from(tituloKick({...PARTIDO,equipo_local:'Ñ'.repeat(150)})).length,100);
});
