// Rutas HTTP del Director (main.mjs) para la camara fija y la calibracion del gimbal. Mismo estilo que Publicador.atender:
// atender(q, r) devuelve true si la ruta era suya.
//  POST /pelota_cancha            {t_ms,x_m,y_m,visible,conf} o [..]  (Content-Type: application/json y sesión de control)
//  POST /camara_fija/cuadro       bytes de un CUADRO del protocolo Cerritos Vivo (?fragmentado=1 si trae la cabecera BLE)
//  GET  /camara_fija              estado de la entrada y de la fusion (deriva)
//  GET  /calibracion_gimbal       puntos, modelo y barrido
//  POST /calibracion_gimbal/punto?nombre=centro  (o ?x_m=&y_m=; opcional &u=&v= si el punto no esta al centro de la imagen)
//  POST /calibracion_gimbal/borrar[?nombre=]   /ajustar[?tipo=angulos|homografia]   /reanclar?nombre=centro
//  POST /calibracion_gimbal/barrido            /detener   (todos los POST piden sesión de control)
import {sesionControl} from '../../seguridad-local.mjs';
const MAX=256*1024;
function leer(q){return new Promise((ok,mal)=>{const partes=[];let n=0;q.on('data',d=>{n+=d.length;if(n>MAX){mal(Error('Cuerpo muy grande'));q.destroy();}else partes.push(d);});q.on('end',()=>ok(Buffer.concat(partes)));q.on('error',mal);});}
const json=(r,codigo,d)=>{r.writeHead(codigo,{'Content-Type':'application/json','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
// ctx: {entrada, receptor, fusion, calibracion, barrido, ahora(), giro() -> {ox,oy,escala}, iniciarBarrido(), alCalibrar(modelo)}
export function crearRutasCamaraFija(ctx){
 const estadoCal=()=>({...ctx.calibracion.estado(),barrido:ctx.barrido?.resumen()??null,fusion:ctx.fusion?.estado()??null});
 const mundo=(u,v)=>{const g=ctx.giro();const e=g.escala??1;return {x:0.5+g.ox+(Number.isFinite(u)?(u-0.5)*e:0),y:0.5+g.oy+(Number.isFinite(v)?(v-0.5)*e:0)};};
 const MIAS=/^\/(pelota_cancha|camara_fija|camara_fija\/cuadro|calibracion_gimbal|calibracion_gimbal\/[a-z_]+)$/;
 // sincrona: true si la ruta es de este modulo (la respuesta puede terminar despues)
 return function atender(q,r){const ruta=new URL(q.url,'http://localhost').pathname;if(!MIAS.test(ruta))return false;manejar(q,r);return true;};
 async function manejar(q,r){const url=new URL(q.url,'http://localhost'),ruta=url.pathname,par=k=>url.searchParams.get(k);
  const permitido=sesionControl(q,ctx.tokenControl);
  if(q.method==='POST'&&!permitido){json(r,403,{error:'Sesión de control requerida'});return;}
  try{
   if(ruta==='/pelota_cancha'){if(q.method!=='POST'){r.writeHead(405);r.end();return true;}
    // MIME principal exacto, además de la sesión; los parámetros no cambian el tipo.
    if((q.headers['content-type']||'').split(';',1)[0].trim().toLowerCase()!=='application/json'){r.writeHead(415);r.end();return true;}
    const d=JSON.parse((await leer(q)).toString('utf8')||'null'),lista=Array.isArray(d)?d:[d];const t=ctx.ahora();
    for(const m of lista)ctx.entrada.recibir(m,t,'http');return json(r,200,{ok:true,n:lista.length}),true;}
   if(ruta==='/camara_fija/cuadro'){if(q.method!=='POST'){r.writeHead(405);r.end();return true;}
    if((q.headers['content-type']||'').split(';',1)[0].trim().toLowerCase()!=='application/octet-stream'){r.writeHead(415);r.end();return true;}
    if(!ctx.receptor)return json(r,503,{error:'Receptor de camara fija no configurado'}),true;
    const m=ctx.receptor.recibir(await leer(q),ctx.ahora(),{fragmentado:par('fragmentado')==='1'});return json(r,200,{ok:true,pelota:m?{x_m:m.x,y_m:m.y,visible:m.visible}:null}),true;}
   if(ruta==='/camara_fija'&&q.method==='GET')return json(r,200,{...ctx.entrada.estado(ctx.ahora()),fusion:ctx.fusion?.estado()??null,receptor:ctx.receptor?{cuadros:ctx.receptor.cuadros,calibrado:!!ctx.receptor.H,error:ctx.receptor.error}:null}),true;
   if(ruta==='/calibracion_gimbal'&&q.method==='GET')return json(r,200,estadoCal()),true;
   if(q.method!=='POST'){r.writeHead(405);r.end();return true;}
   if(!permitido){r.writeHead(403);r.end();return true;}
   const accion=ruta.slice('/calibracion_gimbal/'.length),cal=ctx.calibracion;
   if(accion==='punto'){const p=cal.agregar({nombre:par('nombre'),x_m:par('x_m'),y_m:par('y_m')},mundo(par('u')!=null?+par('u'):NaN,par('v')!=null?+par('v'):NaN));return json(r,200,{ok:true,punto:p,...estadoCal()}),true;}
   if(accion==='borrar'){cal.borrar(par('nombre'));return json(r,200,{ok:true,...estadoCal()}),true;}
   if(accion==='ajustar'){const m=cal.ajustar(par('tipo')||'auto');await cal.guardar();ctx.alCalibrar?.(m);return json(r,200,{ok:true,mensaje:`Modelo ${m.tipo} con ${m.n} puntos, error ${(m.rms*100).toFixed(1)} % del ancho. Guardado para la cancha ${cal.cancha}.`,...estadoCal()}),true;}
   if(accion==='reanclar'){if(!ctx.fusion?.listo())throw Error('Primero calibra el gimbal');const c=cal.conocidos()[par('nombre')||'centro'];if(!c)throw Error('Punto desconocido');
    const d=ctx.fusion.reanclar(c[0],c[1],mundo());return json(r,200,{ok:true,deriva:d,...estadoCal()}),true;}
   if(accion==='barrido'){await ctx.iniciarBarrido();return json(r,200,{ok:true,...estadoCal()}),true;}
   if(accion==='detener'){ctx.barrido?.detener();return json(r,200,{ok:true,...estadoCal()}),true;}
   r.writeHead(404);r.end();return true;
  }catch(e){if(!r.headersSent)json(r,400,{error:e.message});return true;}}
}
