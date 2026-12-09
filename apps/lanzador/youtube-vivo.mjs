// Transmisión en vivo con la API de YouTube (liveBroadcasts + liveStreams), con la misma sesión OAuth/PKCE de
// youtube.mjs. Sólo funciona si el usuario configuró su client_id y conectó el canal «para transmitir»; si no,
// todo sigue como hoy (OBS con la clave que el operador haya puesto a mano).
// La clave RTMP nunca va al navegador ni a disco: se entrega directo a OBS (SetStreamServiceSettings).
import fs from 'node:fs';
import {resolve} from 'node:path';
import {guardarJSON} from './transferencias.mjs';
import {metadatosYoutube} from './youtube.mjs';

export const CATEGORIA_DEPORTES='17';
const ZONA='America/Santiago',TERMINADOS=['finalizado','suspendido','cancelado'],EN_VIVO=['en_vivo','corriendo','var','entretiempo','pausado'];
// 'AAAA-MM-DD HH:MM' en hora de Chile (la hora de la liga). fecha_hora sin zona ya es hora de Chile.
const horaChile=ms=>new Date(ms).toLocaleString('sv-SE',{timeZone:ZONA}).slice(0,16);
export function inicioDe(p){const s=String(p?.fecha_hora||'').trim();
 if(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)){if(/(Z|[+-]\d{2}:?\d{2})$/i.test(s)){const t=Date.parse(s);if(Number.isFinite(t))return horaChile(t);}return s.slice(0,10)+' '+s.slice(11,16);}
 for(const v of [p?.fecha_hora,p?.fecha,p?.dia])if(/^\d{4}-\d{2}-\d{2}/.test(String(v||'')))return String(v).slice(0,10)+' 99:99';// sólo día: al final de ese día
 return null;}
const estadoDe=p=>String(p?.estado_partido||p?.estado||'');
export const cerrado=p=>[p?.estado_partido,p?.estado].some(e=>TERMINADOS.includes(String(e)));
// ¿El partido es de hoy? (o empezó hace menos de 6 h, si ya pasó la medianoche). null = no se sabe su fecha.
export function vigente(p,ahora=Date.now()){const t=inicioDe(p),a=horaChile(ahora);if(!t)return null;return t.slice(0,10)===a.slice(0,10)||t<a&&t>=horaChile(ahora-6*3600000);}
// ¿Quedó atrás? (de un día anterior).
export const pasado=(p,ahora=Date.now())=>vigente(p,ahora)===false&&inicioDe(p)<horaChile(ahora);
// El cronómetro en juego vale si se movió hace menos de 12 h: uno olvidado en pausa de otra fecha no es un partido en vivo.
function enJuego(c,p,ahora){if(c?.fixture_id==null||!EN_VIVO.includes(String(c.estado)))return false;
 const m=String(c.ultimo_cambio||c.updated_at||''),t=/^\d{4}-/.test(m)?Date.parse(m):NaN;return Number.isFinite(t)?ahora-t<12*3600000:vigente(p,ahora)!==false;}
// El partido que se va a transmitir, en este orden (Kick y YouTube en vivo usan el mismo):
//  1. «en_vivo»: el del cronómetro en juego; si no, el que la liga marca en vivo (entre varios: el elegido, el que está en
//     juego y el que empezó último). De otra fecha no cuenta: suele ser uno que nadie cerró.
//  2. «elegido»: el que la persona eligió en el Director (`elegidos`, en orden), sólo si es de HOY y no está terminado.
//  3. «liga» (horario): el primero por jugar que empieza desde hace 30 min en adelante; si no, el último ya empezado de hoy.
// `terminado(id)`: partidos que el Director ya vio terminar (la liga los cierra después, a mano). Los partidos de la liga
// traen `id`; se devuelve con `fixture_id`. null si no hay ninguno.
export function elegirPartido({lista,ahora=Date.now(),cronometro=null,elegidos=[],terminado=()=>false}={}){
 const mismo=(a,b)=>String(a.fixture_id)===String(b.fixture_id);
 const todos=(Array.isArray(lista)?lista:[]).map(p=>({...p,fixture_id:p.fixture_id??p.id})).filter(p=>p.fixture_id!=null);
 const abierto=p=>!cerrado(p)&&!terminado(p.fixture_id),deLiga=p=>todos.find(x=>mismo(x,p))||p;
 const ps=todos.filter(abierto),manos=elegidos.filter(p=>p?.fixture_id!=null).map(deLiga).filter(abierto);
 const c=cronometro?.fixture_id!=null?deLiga(cronometro):null;
 if(c&&abierto(c)&&enJuego(cronometro,c,ahora))return {partido:c===cronometro?{...c}:{...cronometro,...c},origen:'en_vivo'};
 const peso=p=>[manos.some(e=>mismo(e,p))?1:0,EN_VIVO.includes(estadoDe(p))?1:0,inicioDe(p)||''].join(' ');
 const vivo=ps.filter(p=>(p.transmision_en_vivo||EN_VIVO.includes(estadoDe(p)))&&vigente(p,ahora)!==false).sort((a,b)=>peso(a)===peso(b)?0:peso(a)<peso(b)?1:-1)[0];
 if(vivo)return {partido:vivo,origen:'en_vivo'};
 const mano=manos.find(p=>vigente(p,ahora)===true);if(mano)return {partido:mano,origen:'elegido'};
 const con=ps.map(p=>({p,t:inicioDe(p)})).filter(x=>x.t).sort((a,b)=>a.t.localeCompare(b.t));
 const desde=horaChile(ahora-30*60000),hoy=horaChile(ahora).slice(0,10);
 const prox=con.find(x=>x.t>=desde)||con.filter(x=>x.t.startsWith(hoy)).at(-1);return prox?{partido:prox.p,origen:'liga'}:null;}
// Sólo con la lista de la liga (sin cronómetro ni elección).
export const siguientePartido=(lista,ahora=Date.now())=>elegirPartido({lista,ahora})?.partido||null;
export const tituloVivo=partido=>Array.from(metadatosYoutube(partido,null).snippet.title+' | En vivo').slice(0,100).join('');
export class TransmisionYoutube {
 constructor({oauth,dir=oauth?.dir,fetchFn=fetch,apiURL='https://www.googleapis.com/youtube/v3/',ahora=Date.now}={}){
  Object.assign(this,{oauth,dir,fetch:fetchFn,apiURL,ahora});this.ocupado=null;
 }
 archivo(){return resolve(this.dir,'youtube-vivo.json');}
 guardado(){try{return JSON.parse(fs.readFileSync(this.archivo(),'utf8'));}catch{return null;}}
 // Lo que se puede mostrar en la interfaz (sin clave de transmisión).
 estado(){const g=this.guardado(),s=this.oauth.estado();return {disponible:s.configurado&&s.envivo,configurado:s.configurado,envivo:s.envivo,actual:g&&{fixture_id:g.fixture_id,id:g.broadcastId,url:g.url,titulo:g.titulo,categoria:g.categoria||null,privacidad:g.privacidad,estado:g.estado}};}
 urlEnVivo(fixture_id){const g=this.guardado();return g&&g.estado!=='terminada'&&String(g.fixture_id)===String(fixture_id)?g.url:null;}
 async pedir(ruta,query,cuerpo,metodo='POST'){
  const u=new URL(ruta,this.apiURL);u.search=new URLSearchParams(query).toString();
  const una=async token=>this.fetch(u.href,{method:metodo,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token,...(cuerpo?{'Content-Type':'application/json'}:{})},body:cuerpo?JSON.stringify(cuerpo):undefined});
  let r=await una(await this.oauth.token());if(r.status===401)r=await una(await this.oauth.token(true));
  let d={};try{d=await r.json();}catch{}
  if(!r.ok){const motivo=d?.error?.errors?.[0]?.reason||'';const e=Error(motivo==='liveStreamingNotEnabled'?'El canal no tiene habilitada la transmisión en vivo (YouTube Studio → Emitir en vivo; tarda hasta 24 h la primera vez).':'YouTube en vivo: '+(d?.error?.message||'HTTP '+r.status));e.status=r.status;e.motivo=motivo;throw e;}
  return d;
 }
 async listar(ruta,query){
  const u=new URL(ruta,this.apiURL);u.search=new URLSearchParams(query).toString();
  const una=async token=>this.fetch(u.href,{redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+token}});
  let r=await una(await this.oauth.token());if(r.status===401)r=await una(await this.oauth.token(true));
  const d=await r.json().catch(()=>({}));if(!r.ok)throw Error('YouTube en vivo: '+(d?.error?.message||'HTTP '+r.status));return d;
 }
 static ingestion(stream){const i=stream?.cdn?.ingestionInfo;
  if(!i?.ingestionAddress||!i?.streamName)throw Error('YouTube no entregó la dirección de transmisión.');
  if(!/^rtmps?:\/\//.test(i.ingestionAddress))throw Error('YouTube entregó una dirección de transmisión inválida.');
  return {server:i.ingestionAddress,key:i.streamName};}
 // Crea (o reutiliza, si es el mismo partido) la transmisión programada, la enlaza a un stream RTMP y
 // entrega {publico, ingestion}. enableAutoStart/Stop: sale al aire cuando OBS empieza a enviar y termina al parar.
 preparar(partido,{privacidad='unlisted'}={}){if(this.ocupado)return this.ocupado;this.ocupado=this.#preparar(partido,{privacidad}).finally(()=>this.ocupado=null);return this.ocupado;}
 async #preparar(partido,{privacidad}){
  const s=this.oauth.estado();if(!s.configurado)throw Error('Falta el client_id de YouTube (ver USO.md, «Conectar YouTube una vez»).');
  if(!s.envivo)throw Error('Conecta el canal con «Conectar para transmitir» (permiso de transmisión en vivo).');
  if(!partido?.fixture_id)throw Error('Elige un partido antes de preparar la transmisión.');
  const g=this.guardado();
  if(g&&g.estado!=='terminada'&&String(g.fixture_id)===String(partido.fixture_id)){
   const d=await this.listar('liveStreams',{part:'cdn',id:g.streamId});const st=d.items?.[0];
   if(st)return {publico:this.estado().actual,ingestion:TransmisionYoutube.ingestion(st)};
  }
  const meta=metadatosYoutube(partido,null,{privacidad});const titulo=tituloVivo(partido);
  const b=await this.pedir('liveBroadcasts',{part:'snippet,status,contentDetails'},{snippet:{title:titulo,description:meta.snippet.description,scheduledStartTime:new Date(this.ahora()).toISOString()},status:{privacyStatus:privacidad,selfDeclaredMadeForKids:false},contentDetails:{enableAutoStart:true,enableAutoStop:true,enableDvr:true,latencyPreference:'normal'}});
  if(!b.id)throw Error('YouTube no confirmó la transmisión.');
  // liveBroadcasts no acepta categoría: se pone después con videos.update (17 = Deportes). Si falla, la emisión
  // sigue sirviendo (queda con la categoría por defecto del canal) y se avisa.
  let avisoCategoria=null;
  try{await this.pedir('videos',{part:'snippet'},{id:b.id,snippet:{title:titulo,description:meta.snippet.description,categoryId:CATEGORIA_DEPORTES}},'PUT');}
  catch(e){avisoCategoria='La transmisión quedó creada, pero YouTube no aceptó la categoría Deportes ('+e.message+').';}
  const st=await this.pedir('liveStreams',{part:'snippet,cdn,contentDetails'},{snippet:{title:'Cerritos '+partido.fixture_id},cdn:{ingestionType:'rtmp',resolution:'variable',frameRate:'variable'},contentDetails:{isReusable:false}});
  const ingestion=TransmisionYoutube.ingestion(st);
  await this.pedir('liveBroadcasts/bind',{id:b.id,part:'id,contentDetails',streamId:st.id});
  guardarJSON(this.archivo(),{fixture_id:String(partido.fixture_id),broadcastId:b.id,streamId:st.id,url:'https://youtu.be/'+b.id,titulo,categoria:avisoCategoria?null:CATEGORIA_DEPORTES,privacidad:b.status?.privacyStatus||privacidad,estado:'preparada',creada:new Date(this.ahora()).toISOString()});
  return {publico:this.estado().actual,ingestion,aviso:avisoCategoria};
 }
 // Cierra la transmisión en YouTube (por si OBS no la cerró sola). Si ya estaba cerrada no es error.
 async terminar(){const g=this.guardado();if(!g||g.estado==='terminada')return this.estado();
  try{await this.pedir('liveBroadcasts/transition',{broadcastStatus:'complete',id:g.broadcastId,part:'status'});}
  catch(e){if(!['redundantTransition','invalidTransition'].includes(e.motivo))throw e;}
  guardarJSON(this.archivo(),{...g,estado:'terminada'});return this.estado();}
 olvidar(){fs.rmSync(this.archivo(),{force:true});return this.estado();}
}
// Deja OBS listo para transmitir a esa dirección (servicio personalizado). `pedir` = OBS_CLI.pedir.
export async function configurarObsYoutube(pedir,{server,key}){await pedir('SetStreamServiceSettings',{streamServiceType:'rtmp_custom',streamServiceSettings:{server,key,use_auth:false}});}
