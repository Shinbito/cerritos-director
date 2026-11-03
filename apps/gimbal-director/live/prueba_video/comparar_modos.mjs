// Preciso vs Suave (y variantes) con la prueba de video: node prueba_video/comparar_modos.mjs --cache D:/futbol-bot/cache/<partido>
// Escribe <resultados>/<partido>/comparacion_modos.json. No escribe senales ni clips (usar correr.mjs --modo suave).
import fs from 'node:fs/promises';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {correr} from './gimbal_en_video.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const cache=arg('--cache');const salida=resolve(arg('--salida',resolve(here,'../../../../resultados_prueba_video',basename(cache))));
const variantes=JSON.parse(arg('--variantes','null'))||[
 {nombre:'Preciso',modo:'preciso'},
 {nombre:'Preciso + filtros',modo:'preciso',ajustes:{filtroCancha:true,filtroEstaticos:true}},
 {nombre:'Suave',modo:'suave'},
];
const filas=[];
for(const v of variantes){const r=await correr({cache,salida,config:resolve(here,'../config.json'),modo:v.modo,ajustes:v.ajustes,escribir:false,margenCancha:arg('--margen')?+arg('--margen'):undefined});const g=r.global,h=g.pan_orden;
 const f={variante:v.nombre,modo:v.modo,ajustes:v.ajustes||{},rapidez_humano:h.rapidez_humano,rapidez_gimbal:h.rapidez_gimbal,jerk_humano:h.jerk_humano,jerk_gimbal:h.jerk_gimbal,
  corr_pan:h.correlacion,retardo_s:h.retardo_s,mismo_sentido:h.mismo_sentido,rms_pan:h.rms_dps,corr_tilt:g.tilt_orden.correlacion,rapidez_tilt_humano:g.tilt_orden.rapidez_humano,rapidez_tilt_gimbal:g.tilt_orden.rapidez_gimbal,
  jerk_tilt_gimbal:g.tilt_orden.jerk_gimbal,dentro_zona:g.seguimiento.dentro_zona,dentro_zona_humano:g.humano.dentro_zona,error_medio:g.seguimiento.error_medio,fuera:g.seguimiento.fuera,sin_pelota:g.seguimiento.sin_pelota,descartadas:g.seguimiento.descartadas,zoom_abierto:g.zoom.gimbal_zoomeando};
 filas.push(f);console.log(JSON.stringify(f,(k,x)=>typeof x==='number'?+x.toFixed(3):x));}
await fs.writeFile(resolve(salida,arg('--json','comparacion_modos.json')),JSON.stringify(filas,null,1));
