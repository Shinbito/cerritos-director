import {BLOQUE} from './transferencias.mjs';
export async function atenderCompleto(q,r,{completos,oauth,abrir}){
 const u=new URL(q.url,'http://127.0.0.1');if(!/^\/(partido-completo|youtube)(\/|$)/.test(u.pathname))return false;
 const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{
  if(q.method==='GET'&&u.pathname==='/youtube/callback'){await oauth.terminar(u.searchParams);r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer'});r.end('<meta charset="utf-8"><p>Canal de YouTube conectado. Puedes volver al Director.</p>');return true;}
  if(q.method==='GET'&&u.pathname==='/partido-completo/estado'){json(completos.estado());return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1'){json({error:'Orden local no autorizada.'},403);return true;}
  const bloques=u.pathname==='/partido-completo/bloque';let n=0,partes=[];for await(const b of q){n+=b.length;if(n>(bloques?BLOQUE:16000))throw Error('Solicitud demasiado grande.');partes.push(b);}const body=Buffer.concat(partes),d=bloques?{}:body.length?JSON.parse(body.toString()):{};
  if(u.pathname==='/youtube/conectar'){const url=oauth.iniciar({playlist:!!d.playlist});let abierto=false;try{await abrir(url);abierto=true;}catch{}json({url,abierto});}
  else if(u.pathname==='/youtube/desconectar')json(oauth.desconectar());
  else if(u.pathname==='/partido-completo/config')json(completos.configurar(d));
  else if(u.pathname==='/partido-completo/accion')json(completos.pedir(d.accion));
  else if(u.pathname==='/partido-completo/carpeta')json(completos.carpeta());
  else if(u.pathname==='/partido-completo/anuncio')json(await completos.abrir().t.anunciar(d));
  else if(bloques)json(await completos.abrir().t.bloque(u.searchParams.get('id'),Number(u.searchParams.get('offset')),body));
  else if(u.pathname==='/partido-completo/confirmar')json(await completos.abrir().t.confirmar(d.id));
  else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}return true;
}
