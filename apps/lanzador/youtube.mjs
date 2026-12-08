// OAuth instalado + PKCE. Las credenciales y sesiones de subida quedan sólo en disco local.
import fs from 'node:fs';
import {datosCompilado,BARRA} from './compilados.mjs';
import {marcadorGoles} from './goles.mjs';
import {resolve} from 'node:path';
import {createHash,randomBytes} from 'node:crypto';
import {guardarJSON} from './transferencias.mjs';
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
export class YoutubeOAuth {
 // El cliente OAuth sale de la configuración LOCAL del usuario (nunca del repo), en este orden:
 // 1) CERRITOS_YOUTUBE_CLIENT_ID (+ CERRITOS_YOUTUBE_CLIENT_SECRET), 2) .local/youtube-client.json: el JSON
 // descargado de Google Cloud ({installed:{...}}) o {client_id, client_secret}. Sin client_id todo sigue como antes.
 constructor({dir=resolve('apps/lanzador/.local'),callback='http://127.0.0.1:8099/youtube/callback',fetchFn=fetch,ahora=Date.now,authURL='https://accounts.google.com/o/oauth2/v2/auth',tokenURL='https://oauth2.googleapis.com/token',env=process.env}={}){
  Object.assign(this,{dir,callback,fetch:fetchFn,ahora,authURL,tokenURL,env});this.pendiente=null;this.access=null;this.renovando=null;
 }
 cliente(){const id=this.env?.CERRITOS_YOUTUBE_CLIENT_ID?.trim();if(id)return validarCliente({client_id:id,client_secret:this.env.CERRITOS_YOUTUBE_CLIENT_SECRET?.trim()});
  let d;try{d=JSON.parse(fs.readFileSync(resolve(this.dir,'youtube-client.json'),'utf8'));}catch(e){throw Error(e.code==='ENOENT'?'Falta el client_id de YouTube: pégalo en «Cliente de Google» o ver USO.md.':'youtube-client.json no es un JSON válido.');}
  if(d?.web)throw Error('Ese cliente es «Aplicación web». Crea uno de tipo «App de escritorio» en Google Cloud.');return validarCliente(d?.installed||d);}
 sesion(){try{return JSON.parse(fs.readFileSync(resolve(this.dir,'youtube-token.json'),'utf8'));}catch{return {};}}
 estado(){let configurado=false,origen=null,aviso=null;try{this.cliente();configurado=true;origen=this.env?.CERRITOS_YOUTUBE_CLIENT_ID?.trim()?'variable':'archivo';}catch(e){if(fs.existsSync(resolve(this.dir,'youtube-client.json'))||this.env?.CERRITOS_YOUTUBE_CLIENT_ID)aviso=e.message;}
  const s=this.sesion(),permisos=String(s.scope||'').split(' ').filter(Boolean);return {configurado,origen,aviso,conectado:!!s.refresh_token,envivo:!!s.refresh_token&&permisos.some(p=>PERMISOS_VIVO.includes(p))};}
 // Guarda el client_id (y el secreto del cliente de escritorio, si Google lo dio) SOLO en .local/, con permisos privados.
 guardarCliente({client_id,client_secret}={}){const c=validarCliente({client_id:String(client_id||'').trim(),client_secret:String(client_secret||'').trim()||undefined});
  let antes=null;try{antes=this.cliente().client_id;}catch{}
  guardarJSON(resolve(this.dir,'youtube-client.json'),{installed:c});if(antes&&antes!==c.client_id)this.desconectar();return this.estado();}
 borrarCliente(){fs.rmSync(resolve(this.dir,'youtube-client.json'),{force:true});return this.desconectar();}
 iniciar({playlist=false,envivo=false}={}){const c=this.cliente(),verifier=randomBytes(32).toString('base64url'),state=randomBytes(32).toString('base64url');this.pendiente={verifier,state,vence:this.ahora()+300000};const u=new URL(this.authURL);u.search=new URLSearchParams({client_id:c.client_id,redirect_uri:this.callback,response_type:'code',scope:'https://www.googleapis.com/auth/youtube.upload'+(envivo?' '+PERMISO_VIVO:playlist?' https://www.googleapis.com/auth/youtube':''),access_type:'offline',prompt:'consent',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();return u.href;}
 async terminar(params){const p=this.pendiente;this.pendiente=null;if(!p||p.vence<this.ahora()||params.get('state')!==p.state)throw Error('La autorización venció o no corresponde a esta ventana.');if(params.get('error'))throw Error('Autorización de YouTube cancelada.');if(!params.get('code'))throw Error('Falta el código de autorización.');const c=this.cliente(),d=await this.canjear({...credenciales(c),grant_type:'authorization_code',code:params.get('code'),redirect_uri:this.callback,code_verifier:p.verifier});if(!d.refresh_token&&!this.sesion().refresh_token)throw Error('Google no entregó renovación. Vuelve a conectar el canal.');this.guardar(d);return this.estado();}
 async canjear(datos){const r=await this.fetch(this.tokenURL,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(datos)});const d=await r.json();if(!r.ok||!d.access_token)throw Error('YouTube: no se pudo renovar la sesión ('+r.status+'). Conecta el canal de nuevo.');return d;}
 guardar(d){const antes=this.sesion();this.access={token:d.access_token,vence:this.ahora()+(d.expires_in||3600)*1000};guardarJSON(resolve(this.dir,'youtube-token.json'),{refresh_token:d.refresh_token||antes.refresh_token,scope:typeof d.scope==='string'?d.scope:antes.scope||''});}
 async token(forzar=false){if(!forzar&&this.access?.vence>this.ahora()+60000)return this.access.token;if(!this.renovando)this.renovando=(async()=>{const c=this.cliente(),s=this.sesion();if(!s.refresh_token)throw Error('Conecta el canal de YouTube.');const d=await this.canjear({...credenciales(c),refresh_token:s.refresh_token,grant_type:'refresh_token'});this.guardar(d);return this.access.token;})().finally(()=>this.renovando=null);return this.renovando;}
 desconectar(){this.access=null;this.pendiente=null;fs.rmSync(resolve(this.dir,'youtube-token.json'),{force:true});return this.estado();}
}
// youtube.force-ssl (o el permiso completo youtube) permite crear transmisiones en vivo con liveBroadcasts/liveStreams.
export const PERMISO_VIVO='https://www.googleapis.com/auth/youtube.force-ssl';
const PERMISOS_VIVO=[PERMISO_VIVO,'https://www.googleapis.com/auth/youtube'];
export function validarCliente(c){const id=c?.client_id;
 if(typeof id!=='string'||!/^[\w.-]{3,200}$/.test(id))throw Error('El client_id de YouTube no es válido (termina en .apps.googleusercontent.com).');
 const secreto=c.client_secret;if(secreto!=null&&secreto!==''&&(typeof secreto!=='string'||!/^[\w.-]{3,200}$/.test(secreto)))throw Error('El secreto del cliente de YouTube no es válido.');
 return secreto?{client_id:id,client_secret:secreto}:{client_id:id};}
// Google exige el client_secret de los clientes «App de escritorio» (no es secreto de verdad: va en la app); si el
// usuario no lo tiene, el canje va solo con client_id + PKCE.
const credenciales=c=>c.client_secret?{client_id:c.client_id,client_secret:c.client_secret}:{client_id:c.client_id};
// estructura:true (partido completo que se sube): título «Liga Cerritos 9°edición | Fecha 6° | Local vs Visita», el mismo
// del archivo compilado (compilados.mjs). Sin edición o equipos (partido de prueba) queda el título de siempre.
export function metadatosYoutube(partido,planilla,{privacidad='unlisted',highlight=false,estructura=false}={}){
 if(!['unlisted','private','public'].includes(privacidad))throw Error('Privacidad inválida.');
 const local=partido.equipo_local||'Local',visita=partido.equipo_visitante||'Visita',goles=planilla?.goles||[];
 const nombre=id=>Object.values(planilla?.equipos||{}).flatMap(e=>e.jugadores).find(j=>j.id===id)?.nombre||'Autor desconocido';
 const liga=estructura&&!highlight?datosCompilado(partido)?.titulo.replaceAll(BARRA,'|'):null;
 const titulo=liga||`${local} vs ${visita} | ${partido.etapa||partido.fase||'Partido'} | Liga Cerritos ${partido.edicion||''}${highlight?' | Highlight':''}`;
 const contados=marcadorGoles(goles),marcador=planilla?.marcador_manual||{local:partido.goles_local??contados.local,visita:partido.goles_visitante??contados.visita};
 const descripcion=[`${local} ${marcador.local} - ${marcador.visita} ${visita}`,'Liga Cerritos',...goles.map(g=>`${g.periodo||1}T ${g.minuto??'?'}:${String(g.segundo??0).padStart(2,'0')} · ${nombre(g.jugador_id)}${g.en_contra?' (autogol)':''}${g.asistencia_id?' · Asistencia: '+nombre(g.asistencia_id):''}`)].join('\n');
 return {snippet:{title:Array.from(titulo).slice(0,100).join(''),description:Array.from(descripcion).slice(0,4900).join(''),categoryId:'17'},status:{privacyStatus:privacidad,selfDeclaredMadeForKids:false}};
}
export class SubidaYoutube {
 constructor({oauth,fetchFn=fetch,uploadURL='https://www.googleapis.com/upload/youtube/v3/videos',apiURL='https://www.googleapis.com/youtube/v3/',esperar=pausa,bloque=4*1024**2,progreso=()=>{}}={}){Object.assign(this,{oauth,fetch:fetchFn,uploadURL,apiURL,esperar,bloque,progreso});if(bloque%(256*1024))throw Error('El bloque de YouTube debe ser múltiplo de 256 KiB.');}
 validarURL(url){const u=new URL(url),base=new URL(this.uploadURL);if(!(u.protocol==='https:'&&['www.googleapis.com','youtube.googleapis.com'].includes(u.hostname))&&!(base.hostname==='127.0.0.1'&&u.origin===base.origin))throw Error('YouTube devolvió un destino de subida inválido.');return u.href;}
 async pedir(url,opciones,signal){signal?.throwIfAborted();let token=await this.oauth.token();let r=await this.fetch(url,{...opciones,headers:{...opciones.headers,Authorization:'Bearer '+token},redirect:'manual',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});if(r.status===401){token=await this.oauth.token(true);r=await this.fetch(url,{...opciones,headers:{...opciones.headers,Authorization:'Bearer '+token},redirect:'manual',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(60000)]):AbortSignal.timeout(60000)});}return r;}
 async subir(archivo,metadata,estado,{guardar=()=>{},signal,antesBloque=async()=>{},playlist=null}={}){
  const stat=await fs.promises.stat(archivo),firma=stat.size+':'+stat.mtimeMs;if(!stat.size)throw Error('El video está vacío.');
  if(estado.firma&&estado.firma!==firma)throw Error('El video cambió. Usa una nueva sesión de subida.');
  estado.firma=firma;
  const guardarEstado=()=>guardar(estado);
  const resultado=async r=>{const d=await r.json();if(!d.id)throw Error('YouTube no confirmó el ID del video.');estado.video={id:d.id,url:'https://youtu.be/'+d.id,privacidad:d.status?.privacyStatus||metadata.status.privacyStatus};estado.offset=stat.size;estado.sesion=null;guardarEstado();};
  let fallos=0,sinAvance=0,consultar=!!estado.sesion;
  while(!estado.video){
   await antesBloque();signal?.throwIfAborted();
   try{
    if(!estado.sesion){const u=new URL(this.uploadURL);u.search=new URLSearchParams({uploadType:'resumable',part:'snippet,status'}).toString();const r=await this.pedir(u.href,{method:'POST',headers:{'Content-Type':'application/json','X-Upload-Content-Type':'video/mp4','X-Upload-Content-Length':String(stat.size)},body:JSON.stringify(metadata)},signal);if(!r.ok)throw Object.assign(Error('YouTube no inició la subida: HTTP '+r.status),{status:r.status});estado.sesion=this.validarURL(r.headers.get('location'));estado.offset=0;guardarEstado();consultar=false;}
    let r;
    if(consultar){r=await this.pedir(this.validarURL(estado.sesion),{method:'PUT',headers:{'Content-Length':'0','Content-Range':`bytes */${stat.size}`}},signal);}
    else{const inicio=estado.offset,fin=Math.min(inicio+this.bloque,stat.size)-1;if(fin<inicio){consultar=true;continue;}const fd=await fs.promises.open(archivo,'r');const b=Buffer.alloc(fin-inicio+1);try{const {bytesRead}=await fd.read(b,0,b.length,inicio);if(bytesRead!==b.length)throw Error('El video cambió durante la subida.');}finally{await fd.close();}r=await this.pedir(this.validarURL(estado.sesion),{method:'PUT',headers:{'Content-Type':'video/mp4','Content-Length':String(b.length),'Content-Range':`bytes ${inicio}-${fin}/${stat.size}`},body:b},signal);}
    if(r.ok){await resultado(r);break;}
    if(r.status===308){const range=r.headers.get('range'),m=range&&/^bytes=0-(\d+)$/.exec(range);if(range&&!m)throw Object.assign(Error('ACK de YouTube inválido.'),{status:400});const offset=m?Number(m[1])+1:0;if(!Number.isSafeInteger(offset)||offset>stat.size)throw Object.assign(Error('ACK fuera del archivo.'),{status:400});if(!consultar&&offset<=estado.offset&&++sinAvance>3)throw Object.assign(Error('YouTube no confirma avance.'),{status:400});if(offset>estado.offset)sinAvance=0;estado.offset=offset;guardarEstado();this.progreso({bytes:offset,total:stat.size});consultar=false;fallos=0;continue;}
    if([404,410].includes(r.status)){estado.sesion=null;estado.offset=0;guardarEstado();throw Object.assign(Error('La sesión de subida venció; se abrirá otra.'),{status:503});}
    throw Object.assign(Error('Subida de YouTube: HTTP '+r.status),{status:r.status});
   }catch(e){if(signal?.aborted)throw e;if(e.status&&!([408,429].includes(e.status)||e.status>=500))throw e;if(++fallos>6)throw e;consultar=!!estado.sesion;await this.esperar(Math.min(32000,1000*2**(fallos-1)));}
  }
  this.progreso({bytes:stat.size,total:stat.size});
  if(playlist&&!estado.enPlaylist){await antesBloque();const r=await this.pedir(new URL('playlistItems?part=snippet',this.apiURL).href,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({snippet:{playlistId:playlist,resourceId:{kind:'youtube#video',videoId:estado.video.id}}})},signal);if(!r.ok)throw Error('Video subido; no se pudo añadir a la playlist (HTTP '+r.status+').');estado.enPlaylist=true;guardarEstado();}
  return estado.video;
 }
}
