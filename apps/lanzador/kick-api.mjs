// Rutas locales de Kick (título y categoría del directo). Mismas reglas que completo-api: los GET sólo leen y las
// órdenes POST exigen X-Cerritos: 1 (otra página del navegador no puede dispararlas).
import {partidoVivo} from './completo-api.mjs';
import {tituloKick} from './kick.mjs';
export async function atenderKick(q,r,{kick,completos,abrir}){
 const u=new URL(q.url,'http://127.0.0.1');if(!kick||!/^\/kick(\/|$)/.test(u.pathname))return false;
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{
  if(q.method==='GET'&&u.pathname==='/kick/callback'){await kick.terminar(u.searchParams);r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});r.end('<meta charset="utf-8"><p>Canal de Kick conectado. Puedes volver al Director.</p>');return true;}
  if(q.method==='GET'&&u.pathname==='/kick/estado'){let siguiente=null;try{const {partido,origen}=await partidoVivo(completos,kick.ahora());siguiente={fixture_id:partido.fixture_id,titulo:tituloKick(partido),origen};}catch{}json({...kick.estado(),siguiente});return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1'){json({error:'Orden local no autorizada.'},403);return true;}
  let n=0,partes=[];for await(const b of q){n+=b.length;if(n>16000)throw Error('Solicitud demasiado grande.');partes.push(b);}const body=Buffer.concat(partes),d=body.length?JSON.parse(body.toString()):{};
  if(u.pathname==='/kick/cliente')json(kick.guardarCliente(d));
  else if(u.pathname==='/kick/olvidar-cliente')json(kick.borrarCliente());
  else if(u.pathname==='/kick/conectar'){const url=kick.iniciar();let abierto=false;try{await abrir(url);abierto=true;}catch{}json({url,abierto});}
  else if(u.pathname==='/kick/desconectar')json(kick.desconectar());
  else if(u.pathname==='/kick/titulo'){const {partido}=await partidoVivo(completos,kick.ahora());json(await kick.ponerTitulo(partido));}
  else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}return true;
}
