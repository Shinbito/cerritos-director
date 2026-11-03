// Barrido chico: que parametros del seguidor acercan el gimbal al camarografo sin perder la pelota.
// node prueba_video/barrido.mjs --cache D:/futbol-bot/cache/<partido> [--salida carpeta]  (necesita movimiento_humano.parquet)
// Escribe <salida>/barrido.json. No cambia config.json.
import fs from 'node:fs/promises';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {correr} from './gimbal_en_video.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const cache=arg('--cache');const salida=resolve(arg('--salida',resolve(here,'../../../../resultados_prueba_video',basename(cache))));
const config=resolve(here,'../config.json');
const variantes=[
 {nombre:'config.json (actual)',ajustes:{}},
 {nombre:'respuesta 2',ajustes:{respuesta:2}},
 {nombre:'respuesta 1.5, maxAccel 3',ajustes:{respuesta:1.5,maxAccel:3}},
 {nombre:'zona muerta 8 %',ajustes:{deadzone:.08}},
 {nombre:'zona muerta 8 %, respuesta 2, maxAccel 3',ajustes:{deadzone:.08,respuesta:2,maxAccel:3}},
 {nombre:'feedforward 0.5',ajustes:{feedforward:.5}},
 {nombre:'feedforward 0.5, respuesta 2, maxAccel 3',ajustes:{feedforward:.5,respuesta:2,maxAccel:3}},
 {nombre:'zona muerta 12 %, respuesta 1.5, maxAccel 2, ff 0.5',ajustes:{deadzone:.12,respuesta:1.5,maxAccel:2,feedforward:.5}},
 {nombre:'sin busqueda (zoom fijo)',ajustes:{busqueda:false}},
 {nombre:'seguidor viejo (prediccion:false)',viejo:true},
];
const filas=[];
for(const v of variantes){let cfg=config;
 if(v.viejo){const c=JSON.parse(await fs.readFile(config,'utf8'));c.prediccion=false;cfg=resolve(salida,'_config_viejo.json');await fs.writeFile(cfg,JSON.stringify(c));}
 const r=await correr({cache,salida,config:cfg,ajustes:v.ajustes,escribir:false});const g=r.global;
 const fila={variante:v.nombre,ajustes:v.ajustes??{prediccion:false},corr_pan:g.pan_orden.correlacion,retardo_s:g.pan_orden.retardo_s,rms_pan:g.pan_orden.rms_dps,mismo_sentido:g.pan_orden.mismo_sentido,
  rapidez_humano:g.pan_orden.rapidez_humano,rapidez_gimbal:g.pan_orden.rapidez_gimbal,jerk_humano:g.pan_orden.jerk_humano,jerk_gimbal:g.pan_orden.jerk_gimbal,corr_tilt:g.tilt_orden.correlacion,
  error_medio:g.seguimiento.error_medio,fuera:g.seguimiento.fuera,sin_pelota:g.seguimiento.sin_pelota,dif_pan_grados:g.apuntado.dif_pan_media_abs_grados};
 filas.push(fila);console.log(JSON.stringify(fila,(k,x)=>typeof x==='number'?+x.toFixed(3):x));
 if(v.viejo)await fs.rm(cfg);}
await fs.writeFile(resolve(salida,'barrido.json'),JSON.stringify(filas,null,1));
