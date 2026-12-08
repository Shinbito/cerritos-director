// Título y categoría del canal de Kick, directo con la API pública de Kick (docs.kick.com). El VIDEO lo sigue
// mandando OBS con su clave de Kick: aquí sólo se cambia lo que se ve del directo (PATCH /public/v1/channels).
// OAuth 2.1 de Kick: código + PKCE S256 + client_secret (Kick lo exige). Cliente, sesión y categoría quedan SOLO en
// .local/ (nunca en el repo ni en el navegador). Sin cliente configurado todo sigue como antes.
import fs from 'node:fs';
import {resolve} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {guardarJSON} from './transferencias.mjs';
import {metadatosYoutube} from './youtube.mjs';

export const PERMISOS_KICK='user:read channel:read channel:write';
// Categoría de deporte: la primera que exista en Kick con ese nombre exacto. Se puede fijar otra con
// CERRITOS_KICK_CATEGORIA (id numérico o nombre exacto).
export const CATEGORIAS_DEPORTE=['Sports','Soccer','Football'];
// Mismo título que YouTube: «Local vs Visita | Jornada | Liga Cerritos N».
export const tituloKick=partido=>Array.from(metadatosYoutube(partido,null).snippet.title).slice(0,100).join('');
const valido=(v,nombre)=>{if(typeof v!=='string'||!/^[\w.-]{3,200}$/.test(v))throw Error(nombre+' de Kick no es válido.');return v;};

export class KickCanal {
 constructor({dir=resolve('apps/lanzador/.local'),callback='http://localhost:8099/kick/callback',fetchFn=fetch,ahora=Date.now,authURL='https://id.kick.com/oauth/authorize',tokenURL='https://id.kick.com/oauth/token',apiURL='https://api.kick.com/public/',env=process.env}={}){
  Object.assign(this,{dir,callback,fetch:fetchFn,ahora,authURL,tokenURL,apiURL,env});this.pendiente=null;this.access=null;this.renovando=null;this.ocupado=null;
  this.puesto=null;// partido del último título puesto mientras el Director está abierto (a mano o solo)
 }
 ruta(n){return resolve(this.dir,'kick-'+n+'.json');}
 leer(n){try{return JSON.parse(fs.readFileSync(this.ruta(n),'utf8'));}catch{return null;}}
 // 1) CERRITOS_KICK_CLIENT_ID + CERRITOS_KICK_CLIENT_SECRET, 2) .local/kick-client.json {client_id, client_secret}.
 cliente(){const id=this.env?.CERRITOS_KICK_CLIENT_ID?.trim();
  const c=id?{client_id:id,client_secret:this.env.CERRITOS_KICK_CLIENT_SECRET?.trim()}:this.leer('client');
  if(!c?.client_id)throw Error('Falta el cliente de Kick: pega el Client ID y el Client Secret de tu app de Kick (kick.com → Configuración → Desarrollador).');
  return {client_id:valido(c.client_id,'El Client ID'),client_secret:valido(c.client_secret,'El Client Secret')};}
 estado(){let configurado=false,aviso=null;try{this.cliente();configurado=true;}catch(e){if(fs.existsSync(this.ruta('client'))||this.env?.CERRITOS_KICK_CLIENT_ID)aviso=e.message;}
  const s=this.leer('token')||{};return {configurado,aviso,conectado:!!s.refresh_token,callback:this.callback,categoria:this.leer('categoria'),ultimo:this.leer('ultimo')};}
 guardarCliente({client_id,client_secret}={}){const c={client_id:valido(String(client_id||'').trim(),'El Client ID'),client_secret:valido(String(client_secret||'').trim(),'El Client Secret')};
  let antes=null;try{antes=this.cliente().client_id;}catch{}guardarJSON(this.ruta('client'),c);if(antes&&antes!==c.client_id)this.desconectar();return this.estado();}
 borrarCliente(){fs.rmSync(this.ruta('client'),{force:true});return this.desconectar();}
 iniciar(){const c=this.cliente(),verifier=randomBytes(32).toString('base64url'),state=randomBytes(32).toString('base64url');this.pendiente={verifier,state,vence:this.ahora()+300000};
  const u=new URL(this.authURL);u.search=new URLSearchParams({client_id:c.client_id,response_type:'code',redirect_uri:this.callback,scope:PERMISOS_KICK,state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();return u.href;}
 async terminar(params){const p=this.pendiente;this.pendiente=null;
  if(!p||p.vence<this.ahora()||params.get('state')!==p.state)throw Error('La autorización de Kick venció o no corresponde a esta ventana.');
  if(params.get('error'))throw Error('Autorización de Kick cancelada.');if(!params.get('code'))throw Error('Falta el código de autorización de Kick.');
  const c=this.cliente(),d=await this.canjear({grant_type:'authorization_code',code:params.get('code'),client_id:c.client_id,client_secret:c.client_secret,redirect_uri:this.callback,code_verifier:p.verifier});
  if(!d.refresh_token)throw Error('Kick no entregó renovación. Vuelve a conectar.');this.guardar(d);return this.estado();}
 async canjear(datos){const r=await this.fetch(this.tokenURL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(datos)});
  const d=await r.json().catch(()=>({}));if(!r.ok||!d.access_token)throw Error('Kick: no se pudo iniciar la sesión ('+r.status+'). Conecta Kick de nuevo.');return d;}
 guardar(d){const antes=this.leer('token')||{};this.access={token:d.access_token,vence:this.ahora()+(d.expires_in||3600)*1000};guardarJSON(this.ruta('token'),{refresh_token:d.refresh_token||antes.refresh_token,scope:d.scope||antes.scope||''});}
 async token(forzar=false){if(!forzar&&this.access?.vence>this.ahora()+60000)return this.access.token;
  if(!this.renovando)this.renovando=(async()=>{const c=this.cliente(),s=this.leer('token')||{};if(!s.refresh_token)throw Error('Conecta el canal de Kick.');
   this.guardar(await this.canjear({grant_type:'refresh_token',refresh_token:s.refresh_token,client_id:c.client_id,client_secret:c.client_secret}));return this.access.token;})().finally(()=>this.renovando=null);
  return this.renovando;}
 desconectar(){this.access=null;this.pendiente=null;fs.rmSync(this.ruta('token'),{force:true});return this.estado();}
 async api(metodo,ruta,{query,cuerpo}={}){const u=new URL(ruta,this.apiURL);if(query)u.search=query.toString();
  const una=async t=>this.fetch(u.href,{method:metodo,redirect:'error',signal:AbortSignal.timeout(15000),headers:{Authorization:'Bearer '+t,Accept:'application/json',...(cuerpo?{'Content-Type':'application/json'}:{})},body:cuerpo?JSON.stringify(cuerpo):undefined});
  let r=await una(await this.token());if(r.status===401)r=await una(await this.token(true));
  const d=r.status===204?{}:await r.json().catch(()=>({}));
  if(!r.ok)throw Object.assign(Error('Kick: '+(d?.message||'HTTP '+r.status)+(r.status===403?' (falta el permiso channel:write: conecta Kick de nuevo).':'')),{status:r.status});return d;}
 // Categoría de deporte (se busca una vez y queda guardada en .local/kick-categoria.json).
 async categoria(){const fija=this.env?.CERRITOS_KICK_CATEGORIA?.trim();const g=this.leer('categoria');
  if(g?.id&&(!fija||String(g.id)===fija||g.name===fija))return g;
  const nombres=fija?[fija]:CATEGORIAS_DEPORTE;
  if(fija&&/^\d+$/.test(fija)){const d=await this.api('GET','v2/categories',{query:new URLSearchParams({id:fija})});const c=d.data?.[0];if(!c)throw Error('Kick no tiene la categoría '+fija+'.');return this.#guardarCategoria(c);}
  for(const n of nombres){const d=await this.api('GET','v2/categories',{query:new URLSearchParams({name:n,limit:'100'})});
   const c=(d.data||[]).find(x=>String(x.name).toLowerCase()===n.toLowerCase());if(c)return this.#guardarCategoria(c);}
  throw Error('No encontré la categoría de deportes en Kick ('+nombres.join(', ')+'). Fíjala con CERRITOS_KICK_CATEGORIA.');}
 #guardarCategoria(c){const v={id:Number(c.id),name:String(c.name)};guardarJSON(this.ruta('categoria'),v);return v;}
 // Pone el título del partido y la categoría de deporte en el canal. Devuelve {titulo, categoria, fixture_id, aviso}.
 // Dos pedidos del mismo partido a la vez son uno solo; si es otro partido, espera su turno.
 ponerTitulo(partido){const id=String(partido?.fixture_id),antes=this.ocupado;if(antes?.id===id)return antes.promesa;
  const yo={id};yo.promesa=(antes?antes.promesa.catch(()=>{}):Promise.resolve()).then(()=>this.#poner(partido)).finally(()=>{if(this.ocupado===yo)this.ocupado=null;});this.ocupado=yo;return yo.promesa;}
 async #poner(partido){if(!partido?.fixture_id)throw Error('No hay partido siguiente en la liga ni partido elegido.');
  // El título no depende de la categoría: si no se encuentra (o Kick ya no la acepta) va sólo el título y se avisa.
  const titulo=tituloKick(partido),poner=c=>this.api('PATCH','v1/channels',{cuerpo:{stream_title:titulo,...(c?{category_id:c.id}:{})}});let categoria=null,motivo='';
  try{categoria=await this.categoria();}catch(e){motivo=e.message;}
  try{await poner(categoria);}catch(e){if(!categoria||![400,404,422].includes(e.status))throw e;
   await poner(null);motivo='Kick no aceptó la categoría '+categoria.name+' ('+e.message+').';categoria=null;fs.rmSync(this.ruta('categoria'),{force:true});}
  const ultimo={fixture_id:String(partido.fixture_id),titulo,categoria:categoria?.name||null,aviso:categoria?null:'Falta la categoría: el título quedó puesto, pero el canal sigue con la categoría que tenía. '+motivo,cuando:new Date(this.ahora()).toISOString()};
  this.puesto=ultimo.fixture_id;guardarJSON(this.ruta('ultimo'),ultimo);return ultimo;}
}
