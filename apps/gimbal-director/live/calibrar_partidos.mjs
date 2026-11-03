// Barrido SOLO en Cuervos (22 min); parametros congelados antes de leer Whisky e IMG.
// node calibrar_partidos.mjs --json bench-resultados/calibracion.json
import fs from 'node:fs/promises';
import {datosReales,simular} from './simulacion_gimbal.mjs';
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const raiz=arg('--cache','D:/futbol-bot/cache'),calibracion='cuervos_vs_3_leches_0s-1315s__v3';
const real={latencia:.15,campoPan:.9,campoTilt:.9,tau:.12,latenciaCamara:.06};
const antes={latencia:.15};
const resumir=r=>Object.fromEntries(['media','mediana','p90','fuera','muestras','cobertura','reencuentros','reencontrar_s','busqueda_sin_resolver'].map(k=>[k,r[k]]));
const ejecutar=(datos,opciones,fps=20,zoom=false,latencia=.15)=>resumir(simular({...datos,real:{...real,latencia},fps,retrasoDeteccion:Math.min(.9/fps,.1),desde:1,opciones,zoom,guardarRegistro:false,paso:.01}));
const datos=await datosReales(raiz+'/'+calibracion);
// Los bordes del video son limites del recorte virtual, no topes mecanicos del gimbal.
// Se mantienen iguales en todas las variantes para comparar con el ensayo anterior.
const candidatos=[];
for(const confMin of [.3,.45,.5])for(const respuesta of [3,6,10])for(const perdidaMax of [.35,.7,1.2]){
 const opciones={...real,tauGimbal:real.tau,confMin,respuesta,perdidaMax,robarTras:.1,confInmediata:.7,deadzone:.015,ruidoAcel:8,feedforward:.7,transicion:.2};
 const r=ejecutar(datos,opciones);candidatos.push({opciones,...r});
 console.log(JSON.stringify({calibrando:candidatos.length,fuera:r.fuera,confMin,respuesta,perdidaMax}));
}
candidatos.sort((a,b)=>a.fuera-b.fuera||a.media-b.media);const mejor=candidatos[0].opciones;
const candidatosZoom=[];
for(const zoomRate of [2,4,6])for(const buscarTras of [.15,.2,.3])for(const angularMin of [3,6,10]){
 const opciones={latencia:.15,campoPan:.9,campoTilt:.9,tauGimbal:.12,latenciaCamara:.06,
  respuesta:6,confMin:.45,robarTras:.1,busqueda:true,busquedaJugadores:true,perdidaTras:.1,
  zoomRate,buscarTras,angularMin};
 const r=ejecutar(datos,opciones,25,true);candidatosZoom.push({opciones,...r});
}
candidatosZoom.sort((a,b)=>a.fuera-b.fuera||a.media-b.media);const mejorZoom=candidatosZoom[0].opciones;
console.log(JSON.stringify({mejorZoom}));
const filas=[];
for(const partido of [calibracion,'whisky_vs_union_la_villa_400s-890s','img_1679']){
 const d=partido===calibracion?datos:await datosReales(raiz+'/'+partido);
 for(const latencia of [.1,.2])for(const fps of [10,15,20,25,30]){
  const fila={partido,uso:partido===calibracion?'calibracion':'validacion',duracion_s:d.duracion,cuadro_inicio:d.cuadro_inicio,fps,latencia,
   antes:ejecutar(d,antes,fps,false,latencia),despues:ejecutar(d,{...mejor,latencia},fps,false,latencia),
   zoom:ejecutar(d,{...mejorZoom,latencia},fps,true,latencia)};
  filas.push(fila);console.log(JSON.stringify(fila));
 }
}
await fs.writeFile(arg('--json','bench-resultados/calibracion.json'),JSON.stringify({calibracion,mejor,mejorZoom,candidatos,candidatosZoom,filas,advertencia:'Verdad refinada del pipeline, no anotacion humana. Solo se puntuan cuadros con posicion valida dentro del video. Zoom simula cobertura geometrica, no recall al achicar el balon.'},null,2));
