import {BLOQUE} from './transferencias.mjs';
import {servirVideo} from './clips-api.mjs';
import {atenderLinea} from './linea-editor.mjs';
import {abrirCarpeta} from './var.mjs';
import {cerrado,configurarObsYoutube,elegirPartido,pasado,tituloVivo} from './youtube-vivo.mjs';
// Partido de la transmisión en vivo (Kick y YouTube). Prioridad en elegirPartido (youtube-vivo.mjs): en vivo → elegido en
// el Director si es de hoy y no terminó (primero el de la planilla, después el de «Partido completo») → horario. Sin
// sesión o lista de la liga queda el partido cargado, como antes, salvo que sea de otra fecha ya pasada o esté terminado.
export async function partidoVivo(completos,ahora=Date.now()){const liga=completos.liga;let lista=null;try{lista=await liga?.partidos?.();}catch{}
 const c=completos.cronometro?.()||null,mismo=(p,id)=>p?.fixture_id!=null&&String(p.fixture_id)===String(id);
 const trabajo=id=>completos.trabajos?.get(String(id))?.d.partido;
 const local=id=>{const r={fixture_id:id};for(const p of [trabajo(id),liga?.actual,completos.elegido])if(mismo(p,id))for(const [k,v] of Object.entries(p))if(v!=null)r[k]=v;return r;};
 const terminado=id=>mismo(c,id)?c.estado==='finalizado':trabajo(id)?.estado==='finalizado';
 const elegidos=[liga?.fixtureElegido,completos.elegido?.fixture_id].filter(id=>id!=null).map(local);
 const s=elegirPartido({lista,ahora,cronometro:c,elegidos,terminado});if(s)return {partido:{...s.partido,...local(s.partido.fixture_id)},origen:s.origen};
 const p=completos.abrir().d.partido,enLiga=(Array.isArray(lista)?lista:[]).find(x=>String(x.fixture_id??x.id)===String(p.fixture_id))||p;
 // El cronómetro sin partido elegido a mano muestra el que le toca a la liga: ese sirve aunque su carpeta sea de otro día.
 const toca=mismo(c,p.fixture_id)&&liga?.fixtureElegido==null;
 if(terminado(p.fixture_id)||cerrado(enLiga)||!toca&&pasado(enLiga,ahora))throw Error('No hay partido siguiente en la liga y el partido elegido ya pasó o terminó. Elige el partido de hoy.');
 return {partido:p,origen:'elegido'};}
export async function atenderCompleto(q,r,{completos,oauth,abrir,editor,vivo=null,obs=null}){
 if(editor&&await atenderLinea(q,r,{editor,servirVideo,abrirCarpeta}))return true;
 const u=new URL(q.url,'http://127.0.0.1');if(!/^\/(partido-completo|youtube)(\/|$)/.test(u.pathname))return false;
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{
  if(q.method==='GET'&&u.pathname==='/youtube/callback'){await oauth.terminar(u.searchParams);r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});r.end('<meta charset="utf-8"><p>Canal de YouTube conectado. Puedes volver al Director.</p>');return true;}
  if(q.method==='GET'&&u.pathname==='/youtube/en-vivo/estado'){json(vivo?vivo.estado():{disponible:false});return true;}
  if(q.method==='GET'&&u.pathname==='/youtube/en-vivo/siguiente'){const {partido,origen}=await partidoVivo(completos,vivo?.ahora?.());json({fixture_id:partido.fixture_id,equipo_local:partido.equipo_local||null,equipo_visitante:partido.equipo_visitante||null,fecha_hora:partido.fecha_hora||null,titulo:tituloVivo(partido),categoria:'Deportes',origen});return true;}
  if(q.method==='GET'&&u.pathname==='/partido-completo/estado'){json(completos.estado());return true;}
  if(q.method==='GET'&&u.pathname==='/partido-completo/plan'){json(completos.plan());return true;}
  if(q.method==='GET'&&u.pathname==='/partido-completo/video'){const j=completos.trabajos.get(u.searchParams.get('fixture'));if(!j)throw Error('Partido desconocido.');const ruta=u.searchParams.get('unido')==='1'?j.d.unido?.archivo:j.t.ruta(j.t.buscar(u.searchParams.get('id')));if(!ruta)throw Error('Todavía no se ha unido el partido.');servirVideo(q,r,ruta);return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1'){json({error:'Orden local no autorizada.'},403);return true;}
  const bloques=u.pathname==='/partido-completo/bloque';let n=0,partes=[];for await(const b of q){n+=b.length;if(n>(bloques?BLOQUE:16000))throw Error('Solicitud demasiado grande.');partes.push(b);}const body=Buffer.concat(partes),d=bloques?{}:body.length?JSON.parse(body.toString()):{};
  const fixture=u.searchParams.get('fixture')||d.fixture_id;if(fixture&&u.pathname!=='/partido-completo/elegir'&&String(completos.abrir().d.partido.fixture_id)!==String(fixture))throw Error('Cambió el partido de YouTube; vuelve a seleccionarlo.');
  if(u.pathname==='/youtube/cliente')json(oauth.guardarCliente(d));
  else if(u.pathname==='/youtube/olvidar-cliente')json(oauth.borrarCliente());
  else if(u.pathname==='/youtube/en-vivo/preparar'){if(!vivo)throw Error('Transmisión por la API de YouTube no disponible.');const {partido}=await partidoVivo(completos,vivo.ahora?.());let config={};try{config=completos.abrir().d.config||{};}catch{}const {publico,ingestion,aviso:avisoYT}=await vivo.preparar(partido,{privacidad:d.privacidad||config.privacidad||'unlisted'});let obsListo=false,aviso=avisoYT||null;if(obs)try{await configurarObsYoutube(obs,ingestion);obsListo=true;}catch(e){aviso=(aviso?aviso+' ':'')+'OBS no recibió la dirección de YouTube ('+e.message+'). Abre OBS y vuelve a pulsar Preparar.';}else aviso=(aviso?aviso+' ':'')+'OBS no está conectado a Cerritos.';json({...publico,obsListo,aviso});}
  else if(u.pathname==='/youtube/en-vivo/terminar'){if(!vivo)throw Error('Transmisión por la API de YouTube no disponible.');json(await vivo.terminar());}
  else if(u.pathname==='/youtube/conectar'){const url=oauth.iniciar({playlist:!!d.playlist,envivo:!!d.envivo});let abierto=false;try{await abrir(url);abierto=true;}catch{}json({url,abierto});}
  else if(u.pathname==='/youtube/desconectar')json(oauth.desconectar());
  else if(u.pathname==='/partido-completo/config')json(completos.configurar(d));
  else if(u.pathname==='/partido-completo/elegir')json(await completos.elegir(d));
  else if(u.pathname==='/partido-completo/importar')json(await completos.importar(d));
  else if(u.pathname==='/partido-completo/editar-parte')json(await completos.editarParte(d));
  else if(u.pathname==='/partido-completo/ordenar')json(completos.ordenar(d));
  else if(u.pathname==='/partido-completo/accion')json(completos.pedir(d.accion));
  else if(u.pathname==='/partido-completo/subir-fecha')json(completos.pedirFecha());
  else if(u.pathname==='/partido-completo/carpeta')json(completos.carpeta());
  else if(u.pathname==='/partido-completo/anuncio')json(await completos.abrir().t.anunciar(d));
  else if(bloques)json(await completos.abrir().t.bloque(u.searchParams.get('id'),Number(u.searchParams.get('offset')),body));
  else if(u.pathname==='/partido-completo/confirmar')json(await completos.confirmar(d.id));
  else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}return true;
}
