import {BLOQUE} from './transferencias.mjs';
import {servirVideo} from './clips-api.mjs';
import {atenderLinea} from './linea-editor.mjs';
import {abrirCarpeta} from './var.mjs';
import {configurarObsYoutube} from './youtube-vivo.mjs';
export async function atenderCompleto(q,r,{completos,oauth,abrir,editor,vivo=null,obs=null}){
 if(editor&&await atenderLinea(q,r,{editor,servirVideo,abrirCarpeta}))return true;
 const u=new URL(q.url,'http://127.0.0.1');if(!/^\/(partido-completo|youtube)(\/|$)/.test(u.pathname))return false;
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{
  if(q.method==='GET'&&u.pathname==='/youtube/callback'){await oauth.terminar(u.searchParams);r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});r.end('<meta charset="utf-8"><p>Canal de YouTube conectado. Puedes volver al Director.</p>');return true;}
  if(q.method==='GET'&&u.pathname==='/youtube/en-vivo/estado'){json(vivo?vivo.estado():{disponible:false});return true;}
  if(q.method==='GET'&&u.pathname==='/partido-completo/estado'){json(completos.estado());return true;}
  if(q.method==='GET'&&u.pathname==='/partido-completo/plan'){json(completos.plan());return true;}
  if(q.method==='GET'&&u.pathname==='/partido-completo/video'){const j=completos.trabajos.get(u.searchParams.get('fixture'));if(!j)throw Error('Partido desconocido.');const ruta=u.searchParams.get('unido')==='1'?j.d.unido?.archivo:j.t.ruta(j.t.buscar(u.searchParams.get('id')));if(!ruta)throw Error('Todavía no se ha unido el partido.');servirVideo(q,r,ruta);return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1'){json({error:'Orden local no autorizada.'},403);return true;}
  const bloques=u.pathname==='/partido-completo/bloque';let n=0,partes=[];for await(const b of q){n+=b.length;if(n>(bloques?BLOQUE:16000))throw Error('Solicitud demasiado grande.');partes.push(b);}const body=Buffer.concat(partes),d=bloques?{}:body.length?JSON.parse(body.toString()):{};
  const fixture=u.searchParams.get('fixture')||d.fixture_id;if(fixture&&u.pathname!=='/partido-completo/elegir'&&String(completos.abrir().d.partido.fixture_id)!==String(fixture))throw Error('Cambió el partido de YouTube; vuelve a seleccionarlo.');
  if(u.pathname==='/youtube/cliente')json(oauth.guardarCliente(d));
  else if(u.pathname==='/youtube/olvidar-cliente')json(oauth.borrarCliente());
  else if(u.pathname==='/youtube/en-vivo/preparar'){if(!vivo)throw Error('Transmisión por la API de YouTube no disponible.');const {publico,ingestion}=await vivo.preparar(completos.abrir().d.partido,{privacidad:d.privacidad||completos.abrir().d.config?.privacidad||'unlisted'});let obsListo=false,aviso=null;if(obs)try{await configurarObsYoutube(obs,ingestion);obsListo=true;}catch(e){aviso='OBS no recibió la dirección de YouTube ('+e.message+'). Abre OBS y vuelve a pulsar Preparar.';}else aviso='OBS no está conectado a Cerritos.';json({...publico,obsListo,aviso});}
  else if(u.pathname==='/youtube/en-vivo/terminar'){if(!vivo)throw Error('Transmisión por la API de YouTube no disponible.');json(await vivo.terminar());}
  else if(u.pathname==='/youtube/conectar'){const url=oauth.iniciar({playlist:!!d.playlist,envivo:!!d.envivo});let abierto=false;try{await abrir(url);abierto=true;}catch{}json({url,abierto});}
  else if(u.pathname==='/youtube/desconectar')json(oauth.desconectar());
  else if(u.pathname==='/partido-completo/config')json(completos.configurar(d));
  else if(u.pathname==='/partido-completo/elegir')json(await completos.elegir(d));
  else if(u.pathname==='/partido-completo/importar')json(await completos.importar(d));
  else if(u.pathname==='/partido-completo/editar-parte')json(await completos.editarParte(d));
  else if(u.pathname==='/partido-completo/ordenar')json(completos.ordenar(d));
  else if(u.pathname==='/partido-completo/accion')json(completos.pedir(d.accion));
  else if(u.pathname==='/partido-completo/carpeta')json(completos.carpeta());
  else if(u.pathname==='/partido-completo/anuncio')json(await completos.abrir().t.anunciar(d));
  else if(bloques)json(await completos.abrir().t.bloque(u.searchParams.get('id'),Number(u.searchParams.get('offset')),body));
  else if(u.pathname==='/partido-completo/confirmar')json(await completos.confirmar(d.id));
  else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}return true;
}
