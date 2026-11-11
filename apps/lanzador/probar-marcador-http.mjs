// Punta a punta por HTTP contra la instancia AISLADA 8199 (Simulación): compila el partido de prueba de
// capturas-final.mjs CON el marcador quemado y saca un cuadro antes y después de cada gol para revisar el marcador.
// Uso: node apps/lanzador/probar-marcador-http.mjs [http://127.0.0.1:8199] [carpeta de clips]
import fs from 'node:fs';import {resolve} from 'node:path';import {correr,probe,FFMPEG,esperarRam} from './qa-sinteticos.mjs';
const base=process.argv[2]||'http://127.0.0.1:8199';if(new URL(base).port==='8099')throw Error('Usa una instancia aislada.');
const clips=process.argv[3]||'D:/pruebas-director-final/clips',salida=resolve(import.meta.dirname,'../../tareas/capturas');
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(r.status!==200)throw Error(ruta+': '+(j.error||r.status));return j;};
const fx='demo-cerritos';let e=await api('/partido-completo/linea/estado?fixture='+fx);
await api('/partido-completo/linea/guardar',{fixture_id:fx,tipo:'partido',items:e.linea.items,opciones:{...e.linea.opciones,marcador:true,exacto:false}});
const m=await api('/partido-completo/linea/marcador?fixture='+fx);console.log('goles:',m.goles.map(g=>`${g.periodo}T ${g.minuto}:${g.segundo} -> ${g.t}`).join(' · '));
await esperarRam(3);const t0=Date.now();await api('/partido-completo/linea/compilar',{fixture_id:fx,tipo:'partido'});const muestras=[];
for(;;){await new Promise(r=>setTimeout(r,2000));e=await api('/partido-completo/linea/estado?fixture='+fx);const c=e.compilacion;muestras.push(c.porcentaje);
 process.stdout.write(`\r${(c.porcentaje||0).toFixed(1)}% ${c.etapa||''} · ${c.detalle||''} · faltan ${c.restante??'?'} s          `);if(!['trabajando','en_cola'].includes(c.estado))break;}
console.log();if(e.compilacion.estado!=='listo')throw Error('Compilación: '+e.compilacion.estado+' '+(e.compilacion.mensaje||''));
const retro=muestras.filter((p,i)=>i&&p<muestras[i-1]-.01).length;
const carpeta=fs.readdirSync(clips).map(d=>resolve(clips,d)).find(d=>fs.existsSync(resolve(d,e.compilacion.archivo)));const mp4=resolve(carpeta,e.compilacion.archivo);const p=await probe(mp4);
const esperado=e.linea.items.reduce((s,it)=>s+(it.fin-it.inicio),0);
console.log(`listo en ${((Date.now()-t0)/1000).toFixed(0)} s · ${p.duracion.toFixed(2)} s (línea ${esperado.toFixed(2)} s; el resumen del partido se agrega solo) · A-V ${(p.dv-p.da).toFixed(3)} s · progreso retrocedió ${retro} vez/veces`);
const marcas=e.unido?.marcas||[];console.log('marcas:',marcas.map(x=>`${x.nombre} ${x.inicio.toFixed(1)}+${x.duracion.toFixed(1)}`).join(' | '));
// la línea compilada puede llevar el «Resumen del partido» antes de la final: los goles quedan donde estaban (van antes)
const fotos=[];for(const [i,g] of m.goles.entries())for(const [cual,dt] of [['antes',-3],['despues',4]]){const t=g.t+dt;const f=resolve(salida,`final-marcador-gol${i+1}-${cual}.jpg`);
 await correr(FFMPEG,['-hide_banner','-loglevel','error','-y','-ss',String(t),'-i',mp4,'-frames:v','1','-vf','scale=960:-2','-q:v','4',f]);fotos.push(f);}
console.log(fotos.join('\n'));
