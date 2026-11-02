// Ajustar SOLO con un partido. La validacion no participa en la seleccion.
// Los clips de validacion ya se consultaron en la pasada anterior: son regresion, no prueba ciega.
// node calibrar_vivo_3.mjs --json bench-resultados/calibracion-tercera.json
import fs from 'node:fs/promises';
import path from 'node:path';
import {datosReales,simular} from './simulacion_gimbal.mjs';
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const raiz=arg('--cache','D:/futbol-bot/cache');
const calibracion=arg('--calibracion','cuervos_vs_3_leches_0s-1315s__v3');
const validacion=arg('--validacion','whisky_vs_union_la_villa_400s-890s,img_1679').split(',');
// Variantes y tramos de un mismo partido siempre pertenecen al mismo grupo.
export const partidoBase=n=>n.replace(/__.*$/,'').replace(/_\d+s-(?:\d+s|fin)$/,'');
if(validacion.some(n=>partidoBase(n)===partidoBase(calibracion)))throw Error('Calibracion y validacion comparten partido');
const cfg=JSON.parse(await fs.readFile(new URL('./config.json',import.meta.url)));
const real={latencia:.15,campoPan:.9,campoTilt:.9,tau:.12,latenciaCamara:.06};
const base={...real,tauGimbal:real.tau,busqueda:true};
const resumen=r=>Object.fromEntries(['media','p90','fuera','muestras','cobertura','reencuentros','reencontrar_s'].map(k=>[k,r[k]]));
const ejecutar=(d,opciones,fps=25,latencia=.15)=>resumen(simular({...d,real:{...real,latencia},fps,
 retrasoDeteccion:Math.min(.9/fps,.1),desde:1,opciones:{...opciones,latencia},zoom:true,guardarRegistro:false,paso:.01}));
// Inventario sin cargar datos pesados ni fabricar trayectorias ausentes.
const inventario=[];
for(const n of await fs.readdir(raiz)){
 try{const m=JSON.parse(await fs.readFile(path.join(raiz,n,'meta.json')));
  const pelota=await fs.stat(path.join(raiz,n,'pelota.parquet')).then(s=>s.size>100).catch(()=>false);
  inventario.push({carpeta:n,partido:partidoBase(n),inicio:m.cuadro_inicio,fin:m.cuadro_fin,fps:m.fps,pelota,completo:m.completo});
 }catch{/* Logs y carpetas sin meta no son partidos evaluables. */}
}
const d=await datosReales(path.join(raiz,calibracion));
const candidatos=[];
// Repetir el ajuste anterior como control y buscar alternativas mas conservadoras.
const anterior=JSON.parse(await fs.readFile(new URL('./bench-resultados/calibracion.json',import.meta.url))).mejorZoom;
const opciones=[{nombre:'config',opciones:{...cfg.prediccion}}, {nombre:'segunda',opciones:anterior}];
for(const confMin of [.3,.45])for(const respuesta of [3,6])for(const buscarTras of [.2,.5])for(const angularMin of [1.2,3]){
 opciones.push({nombre:`c${opciones.length}`,opciones:{...base,confMin,respuesta,buscarTras,angularMin,
  zoomRate:2,compensarVisual:true,robarTras:.1,perdidaTras:.1}});
}
for(const ruidoAcel of [1,4,12])for(const feedforward of [0,.5,1])for(const velMax of [.8,1.5])for(const respuesta of [3,6]){
 opciones.push({nombre:`filtro${opciones.length}`,opciones:{...anterior,ruidoAcel,feedforward,velMax,respuesta,compensarVisual:true}});
}
for(const c of opciones){
 const r=ejecutar(d,c.opciones);candidatos.push({...c,...r});
 console.log(JSON.stringify({candidato:c.nombre,fuera:r.fuera}));
}
candidatos.sort((a,b)=>a.fuera-b.fuera||a.media-b.media);
// Finalistas elegidos en 25 det/s; desempatar por el peor caso 20/25/30 del MISMO partido.
const finalistas=[];
for(const c of candidatos.slice(0,6)){
 const ritmos=[20,30].map(fps=>({fps,...ejecutar(d,c.opciones,fps)}));
 finalistas.push({...c,ritmos,peor_fuera:Math.max(c.fuera,...ritmos.map(r=>r.fuera))});
}
finalistas.sort((a,b)=>a.peor_fuera-b.peor_fuera||a.fuera-b.fuera);
const mejor=finalistas[0];
// Congelar antes de abrir los archivos de validacion. Nunca seleccionar con sus resultados.
const salida=arg('--json','bench-resultados/calibracion-tercera.json');
const reporte={calibracion,validacion,inventario,candidatos,finalistas,mejor,filas:[],
 advertencia:'Referencia refinada del bot, sin anotacion humana. Solo Cuervos tiene un tiempo completo con pelota. Whisky e IMG son clips conocidos de regresion. Fuente a 24/60 fps; det/s simulado no es velocidad medida. Zoom geometrico no mide recall del detector. No certifica <3% en cancha.'};
await fs.writeFile(salida,JSON.stringify(reporte,null,2));
for(const partido of [calibracion,...validacion]){
 const datos=partido===calibracion?d:await datosReales(path.join(raiz,partido));
 for(const latencia of [.1,.2])for(const fps of [20,25,30]){
  const fila={partido,uso:partido===calibracion?'calibracion':'validacion',duracion_s:datos.duracion,
   cuadro_inicio:datos.cuadro_inicio,cuadro_fin:datos.cuadro_fin,fps,latencia,
   config:ejecutar(datos,cfg.prediccion,fps,latencia),segunda:ejecutar(datos,anterior,fps,latencia),
   tercera:ejecutar(datos,mejor.opciones,fps,latencia)};
  reporte.filas.push(fila);console.log(JSON.stringify(fila));
 }
 await fs.writeFile(salida,JSON.stringify(reporte,null,2));
}
reporte.meta_cumplida=reporte.filas.filter(f=>f.uso==='validacion').every(f=>f.tercera.muestras>0&&f.tercera.fuera<.03);
reporte.validado_en_partidos_completos=false;
await fs.writeFile(salida,JSON.stringify(reporte,null,2));
