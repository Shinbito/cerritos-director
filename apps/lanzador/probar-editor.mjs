// Prueba de punta a punta del editor con línea de tiempo contra una instancia AISLADA en Simulación (nunca el 8099).
// Importa videos del PC por ruta (como la app de escritorio), arma la línea (recorte, división, borrado, entretiempo,
// animaciones), compila con progreso, prueba cancelar y verifica el MP4 final con ffprobe. NO sube a YouTube.
// Uso: node apps/lanzador/probar-editor.mjs <video largo> <video corto> [salida-informe.json]
// Servidor: CERRITOS_CLIPS_DIR=<temporal> node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos
import fs from 'node:fs';import assert from 'node:assert/strict';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {crearClip,conAnimaciones,insertarEntretiempo,dividir,borrar,recortar,duracionTotal,posiciones} from './linea-modelo.mjs';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199';const url=new URL(base);
if(url.hostname!=='127.0.0.1'||url.port==='8099')throw Error('Usa una instancia aislada (no el 8099).');
const [largo,corto,informeRuta]=process.argv.slice(2);if(!largo||!corto)throw Error('Uso: probar-editor.mjs <video largo> <video corto>');
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(r.status!==200)throw Error(ruta+': '+j.error);return j;};
const pausa=ms=>new Promise(r=>setTimeout(r,ms));const t0=Date.now(),seg=()=>((Date.now()-t0)/1000).toFixed(1)+' s',informe={fecha:new Date().toISOString(),base,fases:{}};
const sesion=await api('/liga/sesion');if(!sesion.simulado)throw Error('La instancia de prueba debe estar en Simulación.');
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});
const fixture=(await api('/liga/partidos'))[0];await api('/partido-completo/elegir',{fixture_id:fixture.id,fecha:'2026-11-01'});
const fx=String(fixture.id);console.log('Fixture',fx,fixture.equipo_local,'vs',fixture.equipo_visitante);
// 1. importar del PC por ruta (sin copiar)
let t=Date.now();const ag=await api('/partido-completo/linea/agregar',{fixture_id:fx,rutas:[resolve(largo),resolve(corto),resolve('no-existe.mov')]});
informe.fases.importar={s:(Date.now()-t)/1000,agregados:ag.agregados.length,errores:ag.errores};assert.equal(ag.agregados.length,2);assert.equal(ag.errores.length,1);console.log(seg(),'importados',ag);
let e=await api('/partido-completo/linea/estado?fixture='+fx);const L=e.medios.find(m=>m.id===ag.agregados[0]),C=e.medios.find(m=>m.id===ag.agregados[1]);assert.ok(L.duracion>1200,'video largo');
// 2. miniatura y streaming con Range (no carga el video entero)
t=Date.now();const mini=await fetch(`${base}/partido-completo/linea/miniatura?fixture=${fx}&medio=${L.id}&t=900`);assert.equal(mini.status,200);assert.equal(mini.headers.get('content-type'),'image/jpeg');const jpg=Buffer.from(await mini.arrayBuffer());assert.ok(jpg.length>1000);informe.fases.miniatura={s:(Date.now()-t)/1000,bytes:jpg.length};
const rango=await fetch(`${base}/partido-completo/linea/video?fixture=${fx}&medio=${L.id}`,{headers:{Range:'bytes=1000000-1999999'}});assert.equal(rango.status,206);assert.equal((await rango.arrayBuffer()).byteLength,1000000);
// 3. línea: animaciones solas, recorte, división, borrado y entretiempo
const p=e.piezas;assert.ok(p.inicio&&p.final,'animaciones inicio/final en la carpeta');
let items=conAnimaciones([crearClip(L),crearClip(C)],{inicio:{duracion:p.inicio.duracion},final:{duracion:p.final.duracion}});
items=recortar(items,items[1].id,{inicio:30,fin:L.duracion-20});
const pos=posiciones(items)[1];items=dividir(items,pos.t0+600);items=dividir(items,pos.t0+640);const quitado=items[2];items=borrar(items,quitado.id);// se quitan 40 s (una pausa)
items=insertarEntretiempo(items,posiciones(items)[2].t1,p.entretiempo.duracion,{detectar:false});
const esperado=duracionTotal(items);console.log(seg(),'línea',items.map(i=>i.nombre+' '+i.inicio+'-'+i.fin).join(' | '),'=',esperado.toFixed(2),'s');
await api('/partido-completo/linea/guardar',{fixture_id:fx,tipo:'partido',items,opciones:{inicio:true,final:true,exacto:false,marcador:false}});
// 4. cancelar una compilación
await api('/partido-completo/linea/compilar',{fixture_id:fx,tipo:'partido'});await pausa(1500);await api('/partido-completo/linea/cancelar',{fixture_id:fx});
for(let i=0;i<60;i++){e=await api('/partido-completo/linea/estado?fixture='+fx);if(e.compilacion.estado!=='trabajando')break;await pausa(500);}assert.equal(e.compilacion.estado,'cancelado');console.log(seg(),'cancelada OK');informe.fases.cancelar='ok';
// 5. compilar con progreso
t=Date.now();await api('/partido-completo/linea/compilar',{fixture_id:fx,tipo:'partido'});const muestras=[];
for(;;){await pausa(1000);e=await api('/partido-completo/linea/estado?fixture='+fx);const c=e.compilacion;muestras.push({s:(Date.now()-t)/1000,porcentaje:c.porcentaje,etapa:c.etapa,detalle:c.detalle,restante:c.restante});
 process.stdout.write(`\r${c.porcentaje}% ${c.etapa} · ${c.detalle} · faltan ${c.restante??'?'} s      `);if(c.estado!=='trabajando')break;}
console.log();assert.equal(e.compilacion.estado,'listo',e.compilacion.mensaje);assert.ok(muestras.every((m,i)=>!i||m.porcentaje>=muestras[i-1].porcentaje),'el progreso no retrocede');
assert.ok(e.unido?.linea,'el partido queda listo para subir');
const ruta=resolve(process.env.CERRITOS_CLIPS_DIR||'.',fs.readdirSync(process.env.CERRITOS_CLIPS_DIR||'.').find(d=>d.includes(fixture.equipo_local)),e.unido.nombre);
const dur=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',ruta]).toString());
informe.fases.compilar={s:(Date.now()-t)/1000,esperado,resultado:dur,muestras:muestras.filter((m,i)=>i%5===0||i===muestras.length-1),marcas:e.unido.marcas};
console.log(seg(),'compilado',ruta,dur.toFixed(2),'s (esperado',esperado.toFixed(2),')');assert.ok(Math.abs(dur-esperado)<2,'duración del partido');
// 6. la subida queda habilitada pero NO se ejecuta (sin credenciales en la instancia de prueba)
informe.fases.youtube={oauth:e.oauth,subido:false};
informe.total_s=(Date.now()-t0)/1000;if(informeRuta)fs.writeFileSync(informeRuta,JSON.stringify(informe,null,1));console.log('OK',seg());
