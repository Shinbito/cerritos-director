// Ensayo exploratorio posterior a la validacion: no es un segundo conjunto ciego.
import fs from 'node:fs/promises';
import {datosReales,simular} from './simulacion_gimbal.mjs';
const j=JSON.parse(await fs.readFile('bench-resultados/calibracion.json','utf8')),filas=[];
for(const partido of [j.calibracion,'whisky_vs_union_la_villa_400s-890s','img_1679']){
 const datos=await datosReales('D:/futbol-bot/cache/'+partido);
 for(const compensarVisual of [false,true]){
  const r=simular({...datos,fps:25,real:{latencia:.15,campoPan:.9,campoTilt:.9,tau:.12,latenciaCamara:.06},
   opciones:{...j.mejorZoom,compensarVisual},zoom:true,guardarRegistro:false,paso:.01});
  const fila={partido,compensarVisual,fuera:r.fuera,media:r.media};filas.push(fila);console.log(JSON.stringify(fila));
 }
}
await fs.writeFile('bench-resultados/compensacion-visual.json',JSON.stringify(filas,null,2));
