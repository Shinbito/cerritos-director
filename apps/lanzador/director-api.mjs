import {cabecerasControl} from '../seguridad-local.mjs';
// Puente local con lista cerrada de rutas. El navegador nunca recibe sesiones de la liga.
export async function atenderDirector(q,r,{liga,escudos,iphones,grabacion,flujo,aplicar,log,alResetear,alCerrarSesion,alGol,alCompletarGol,cortarCamara}){
 const u=new URL(q.url,'http://127.0.0.1');const json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 if(!/^\/(liga|control|grabacion)(\/|$)/.test(u.pathname))return false;
 try{
  if(q.method==='POST'&&q.headers['x-cerritos']!=='1'){json({error:'Orden local no autorizada.'},403);return true;}
  if(u.pathname.startsWith('/control/')){
   const [, ,panel,...resto]=u.pathname.split('/');const path='/'+resto.join('/');
   const permitidas=panel==='gimbal'?['/estado','/gimbal','/camaras','/foto.jpg','/mover','/seguir','/fuente']:panel==='director'?['/estado','/foto','/cortar','/modo']:[];
   const clave=path.startsWith('/foto/')?'/foto':path;
   if(!permitidas.includes(clave))throw Error('Control desconocido.');
   const escritura=['/mover','/seguir','/fuente','/cortar','/modo'].includes(clave);
   if(q.method!==(escritura?'POST':'GET')){json({error:'Método inválido.'},405);return true;}
   if(flujo.activo&&panel==='director'&&escritura)throw Error('Reanuda el partido antes de cambiar el director.');
   if(panel==='director'&&path==='/cortar'&&cortarCamara){json(await cortarCamara(u.searchParams.get('id')));return true;}
   const res=await fetch(`http://127.0.0.1:${panel==='gimbal'?8095:8096}${path}${u.search}`,{method:q.method,headers:{...cabecerasControl(),...(q.method==='POST'?{'X-Cerritos':'1'}:{})},signal:AbortSignal.timeout(2500)});
   r.writeHead(res.status,{'Content-Type':res.headers.get('content-type')||'text/plain','Cache-Control':'no-store'});r.end(Buffer.from(await res.arrayBuffer()));return true;
  }
  if(q.method==='GET'){
   if(u.pathname==='/liga/escudos')json(await escudos?.()||{});
   else if(u.pathname==='/grabacion/camaras')json(await iphones.estado());
   else if(u.pathname==='/liga/sesion')json(liga.estadoSesion());
   else if(u.pathname==='/liga/partidos')json(await liga.partidos({pruebas:u.searchParams.get('pruebas')==='1'}));
   else if(u.pathname==='/liga/planilla'){const sesion=liga.estadoSesion();if(!sesion.simulado&&!sesion.conectado)json({sesion,partido:null,planilla:null});else{const partido=await liga.partidoActual();json({sesion,partido,planilla:partido?await liga.plantel(partido.fixture_id):null});}}
   else json({error:'Ruta desconocida.'},404);
   return true;
  }
  if(q.method!=='POST'){json({error:'Método inválido.'},405);return true;}
  let raw='';for await(const b of q){raw+=b;if(raw.length>16000)throw Error('Solicitud demasiado grande.');}const d=raw?JSON.parse(raw):{};
  if(u.pathname==='/grabacion/orden'){
   if(!['grabar','pausar'].includes(d.orden))throw Error('Orden inválida.');
   if(flujo.activo)throw Error('Reanuda el partido para salir del VAR.');
   if(d.puerto){if(!iphones.puertos().includes(d.puerto))throw Error('Cámara desconocida.');await iphones.aplicar(()=>d.orden==='grabar',d.puerto);}
   else{iphones.individuales.clear();grabacion[d.orden]();await aplicar();}
   json({ok:true});return true;
  }
  const nombre=u.pathname.slice('/liga/'.length);let resultado;
  if(flujo.activo&&['modo','elegir','reset'].includes(nombre))throw Error('Reanuda el partido antes de cambiar la sesión o el fixture.');
  if(nombre==='login')resultado=await liga.login(d.email,d.clave);
  else if(nombre==='logout'){alCerrarSesion?.();resultado=liga.logout();}
  else if(nombre==='modo'){alCerrarSesion?.();resultado=liga.usarModo(d.simulado);}
  else if(nombre==='elegir')resultado=await liga.elegirPartido(d.id);
  else if(nombre==='reset'){resultado=await liga.resetPrueba(d.fixture_id);await alResetear?.();}
  else if(['gol','tarjeta','mvp'].includes(nombre)){resultado=await liga[nombre](d);if(nombre==='gol')await alGol?.(d,resultado);}
  else if(nombre==='completarGol'){resultado=await liga.completarGol(d);await alCompletarGol?.(resultado,await liga.plantel(d.fixture_id));}
  else if(nombre==='datosLocales')resultado=await liga.datosLocales(d);
  else if(['deshacerGol','deshacerTarjeta'].includes(nombre))resultado=await liga[nombre](d.id);
  else if(nombre==='estado'){
   if(d.estado==='var')resultado=await flujo.pedir('app',d.minutos||.5,d);
   else if(flujo.activo&&['corriendo','pausado'].includes(d.estado))resultado=await flujo.reanudar('app',d);
   else resultado=await liga.cambiarEstado(d.estado,d);
  }else{json({error:'Ruta desconocida.'},404);return true;}
  json(resultado);return true;
 }catch(e){log('Director: '+e.message);json({error:e.message},400);return true;}
}
