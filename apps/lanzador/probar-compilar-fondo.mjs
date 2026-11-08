// Prueba (instancia AISLADA en Simulación, nunca el 8099; no sube nada):
//  - 3 videos seguidos en el 2T: el reloj del marcador sigue de un video al otro (no vuelve a 0:00);
//  - compilar en segundo plano: se guarda la línea mientras compila, se encola otra compilación y la caché del
//    marcador por video hace rápida la segunda.
// Servidor: CERRITOS_CLIPS_DIR=<temporal> node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos
// Uso: node apps/lanzador/probar-compilar-fondo.mjs <video h264> <carpeta capturas>
import fs from 'node:fs';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {crearClip,crearAnimacion} from './linea-modelo.mjs';
import {FFMPEG} from './var.mjs';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199';if(new URL(base).port==='8099')throw Error('Usa una instancia aislada (no el 8099).');
const [video,dir]=process.argv.slice(2);if(!video||!dir)throw Error('Uso: probar-compilar-fondo.mjs <video> <carpeta>');fs.mkdirSync(dir,{recursive:true});
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(r.status!==200)throw Error(ruta+': '+j.error);return j;};
const pausa=ms=>new Promise(r=>setTimeout(r,ms));const t0=Date.now(),seg=()=>((Date.now()-t0)/1000).toFixed(1)+' s';
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});
const fixture=(await api('/liga/partidos'))[0];await api('/partido-completo/elegir',{fixture_id:fixture.id,fecha:'2026-11-08'});const fx=String(fixture.id);
const copias=['2T-a.mp4','2T-b.mp4','2T-c.mp4'].map(n=>{const f=resolve(dir,'..',n);if(!fs.existsSync(f))fs.copyFileSync(video,f);return f;});
const ag=await api('/partido-completo/linea/agregar',{fixture_id:fx,rutas:[resolve(video),...copias]});let e=await api('/partido-completo/linea/estado?fixture='+fx);
const [A,B,C,D]=ag.agregados.map(id=>e.medios.find(x=>x.id===id));for(const m of [A,B,C,D])await api('/partido-completo/linea/ajuste-reloj',{fixture_id:fx,medio:m.id,reloj_s:null});
const linea=finD=>[crearAnimacion('inicio',e.piezas.inicio.duracion),crearClip(A,{fin:5}),crearAnimacion('entretiempo',8),crearClip(B,{fin:10}),crearClip(C,{inicio:5,fin:15}),crearClip(D,{fin:finD}),crearAnimacion('final',e.piezas.final.duracion)];
const items=linea(8);await api('/partido-completo/linea/guardar',{fixture_id:fx,tipo:'partido',items,opciones:{inicio:true,final:true,exacto:false,marcador:true}});
const previa=await api('/partido-completo/linea/marcador?fixture='+fx);const informe={previa:Object.fromEntries([B,C,D].map(m=>[m.nombre,{periodo:previa.porMedio[m.id].periodo,saque:previa.porMedio[m.id].saque,base:previa.porMedio[m.id].base}]))};console.log(seg(),'vista previa (reloj al inicio de cada video del 2T):',JSON.stringify(informe.previa));
// 1. compilar y, mientras compila, guardar otro cambio y encolar otra compilación
const c1=await api('/partido-completo/linea/compilar',{fixture_id:fx,tipo:'partido'});await pausa(1500);
const g=await api('/partido-completo/linea/guardar',{fixture_id:fx,tipo:'partido',items:linea(6),opciones:{inicio:true,final:true,exacto:false,marcador:true}});
e=await api('/partido-completo/linea/estado?fixture='+fx);informe.guardarMientrasCompila={ok:g.ok,compilacion:e.compilacion.estado};console.log(seg(),'guardar mientras compila:',JSON.stringify(informe.guardarMientrasCompila));
const c2=await api('/partido-completo/linea/compilar',{fixture_id:fx,tipo:'partido'});informe.encolado=!!c2.encolado;console.log(seg(),'segunda compilación encolada:',c2.encolado);
let primera=null,muestras=[];for(;;){await pausa(2000);e=await api('/partido-completo/linea/estado?fixture='+fx);muestras.push([seg(),e.compilacion.estado,e.compilacion.porcentaje,e.cola]);
 if(!primera&&e.compilacion.estado==='trabajando'&&!e.cola&&muestras.some(m=>m[3]))primera=seg();if(e.compilacion.estado!=='trabajando'&&!e.cola)break;}
if(e.compilacion.estado!=='listo')throw Error('Compilación: '+e.compilacion.mensaje);
informe.segundaEmpezo=primera;informe.fin=seg();informe.cambiadoAlFinal=e.unido.cambiado;console.log(seg(),'listo; segunda empezó',primera,'cambiado:',e.unido.cambiado);
const clips=e.unido.marcas.filter(m=>m.tipo==='clip');informe.marcas=e.unido.marcas;
const salida=execFileSync('powershell',['-NoProfile','-Command',`(Get-ChildItem -Recurse -Filter '${e.unido.nombre}' '${process.env.CERRITOS_CLIPS_DIR}' | Select-Object -First 1).FullName`]).toString().trim();
for(const [i,n] of [[1,'14-2T-video1-inicio'],[2,'15-2T-video2-sigue'],[3,'16-2T-video3-sigue']]){const f=resolve(dir,n+'.jpg');execFileSync(FFMPEG,['-v','error','-y','-ss',String(clips[i].inicio+.5),'-i',salida,'-frames:v','1','-vf','crop=640:200:0:0','-q:v','2',f]);}
informe.video=salida;fs.writeFileSync(resolve(dir,'compilar-fondo.json'),JSON.stringify(informe,null,1));console.log('marcas:',clips.map(m=>m.nombre+' '+m.duracion.toFixed(1)).join(' | '));
