// Prueba real de la pestaña YouTube contra una instancia AISLADA (nunca el 8099 del usuario) en modo simulación:
// importar crudos del iPhone -> nombres del fixture -> recortes (copia y corte exacto) -> vista previa unida. NO sube a YouTube.
// Uso: node apps/lanzador/probar-importar8.mjs <carpeta con los crudos> [1T.MOV 2T.MOV 2T-parte2.MOV]
// Servidor: CERRITOS_CLIPS_DIR=<temporal> node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos
import fs from 'node:fs';import assert from 'node:assert/strict';import {resolve} from 'node:path';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199';const url=new URL(base);
if(url.hostname!=='127.0.0.1'||url.port==='8099')throw Error('Usa una instancia aislada (no el 8099).');
const carpeta=process.argv[2];if(!carpeta||!fs.existsSync(carpeta))throw Error('Indica la carpeta de los videos crudos.');
const nombres=process.argv.length>3?process.argv.slice(3):['IMG_1720.MOV','IMG_1721.MOV','IMG_1722.MOV'];
const partes=[{periodo:1,segmento:1},{periodo:2,segmento:1},{periodo:2,segmento:2}].slice(0,nombres.length);
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(r.status!==200)throw Error(ruta+': '+j.error);return j;};
const t0=Date.now(),seg=()=>((Date.now()-t0)/1000).toFixed(1)+' s',informe={fecha:new Date().toISOString(),base,entradas:[],fases:{}};
const sesion=await api('/liga/sesion');if(!sesion.simulado)throw Error('La instancia de prueba debe estar en Simulación: no se escribe en la liga.');
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});
for(const estado of ['corriendo','entretiempo','corriendo','finalizado'])await api('/liga/estado',{estado}).catch(e=>console.log('estado '+estado+': '+e.message));
const lista=await api('/liga/partidos');const fixture=lista[0];console.log('Fixture elegido de la lista:',fixture);
let j=await api('/partido-completo/elegir',{fixture_id:fixture.id,fecha:'2026-11-01'});
await api('/partido-completo/config',{automatico:false,analizar:false,resumenSegundos:5});
// 1. Importar (misma ruta de bloques que usa el navegador)
for(const [i,n] of nombres.entries()){
 const ruta=resolve(carpeta,n),st=fs.statSync(ruta),inicio=Date.now();
 let ack=await api('/partido-completo/importar',{fixture_id:fixture.id,nombre:n,bytes:st.size,modificado:Math.round(st.mtimeMs),camara:'iPhone importado',...partes[i],ultimo_del_periodo:!partes.slice(i+1).some(p=>p.periodo===partes[i].periodo)});
 if(!ack.completo){const fd=fs.openSync(ruta,'r');try{while(ack.offset<st.size){const largo=Math.min(4*1024**2,st.size-ack.offset),buf=Buffer.alloc(largo);fs.readSync(fd,buf,0,largo,ack.offset);const r=await fetch(`${base}/partido-completo/bloque?fixture=${encodeURIComponent(fixture.id)}&id=${ack.id}&offset=${ack.offset}`,{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/octet-stream'},body:buf});ack=await r.json();if(r.status!==200)throw Error(ack.error);}}finally{fs.closeSync(fd);}
  await api('/partido-completo/confirmar',{id:ack.id,fixture_id:fixture.id});}
 informe.entradas.push({original:n,bytes:st.size,copia_s:(Date.now()-inicio)/1000});console.log(`Copiado ${n} (${(st.size/1024**3).toFixed(2)} GB) en ${((Date.now()-inicio)/1000).toFixed(1)} s`);
}
j=(await api('/partido-completo/estado')).actual;
const copias=j.archivos.filter(a=>a.completo).sort((a,b)=>a.periodo-b.periodo||a.segmento-b.segmento);
for(const a of copias){console.log(' ',a.nombre_original,'->',a.nombre,'·',a.duracion.toFixed(2),'s ·',a.calidad.codec,a.calidad.fps.toFixed(2),'fps ·',(a.calidad.bitrate/1e6).toFixed(2),'Mbps');assert.match(a.nombre,new RegExp('^2026-11-01 '+j.partido.equipo_local+' vs '+j.partido.equipo_visitante+' - [12]T( \\(\\d\\))?\\.mp4$'));}
informe.copias=copias.map(({nombre,nombre_original,duracion,calidad,sha256})=>({nombre,nombre_original,duracion,calidad,sha256}));informe.fases.importar=seg();
// 2. Recortes: 1T copia con inicio/fin y una pausa quitada; 2T(1) solo inicio; 2T(2) corte exacto (bordes recomprimidos)
const ediciones=[a=>({inicio:30,fin:a.duracion-20,quitar:[{inicio:Math.min(600,a.duracion/2),fin:Math.min(660,a.duracion/2+60)}],exacto:false}),a=>({inicio:10,fin:a.duracion,quitar:[],exacto:false}),a=>({inicio:5.3,fin:a.duracion-3.7,quitar:[],exacto:true})];
for(const [i,a] of copias.entries())await api('/partido-completo/editar-parte',{fixture_id:fixture.id,id:a.id,...ediciones[i](a)});
const plan=await api('/partido-completo/plan');console.log('Orden de montaje:');for(const it of plan.items)console.log('  ',it.tipo,it.nombre,it.tipo==='video'?`${it.inicio.toFixed(2)}–${it.fin.toFixed(2)}`:it.segundos);informe.plan=plan.items;
// 3. Vista previa final (une sin subir; el modo automático queda apagado)
await api('/partido-completo/accion',{accion:'previsualizar'});const unirDesde=Date.now();
for(;;){await new Promise(r=>setTimeout(r,3000));j=(await api('/partido-completo/estado')).actual;if(j.unido||j.error)break;process.stdout.write('\r'+j.estado+' '+((Date.now()-unirDesde)/1000).toFixed(0)+' s   ');}
console.log();if(j.error)throw Error('Unir: '+j.error);informe.fases.unir_s=(Date.now()-unirDesde)/1000;
assert.equal(j.youtube,null,'No debe subir a YouTube');assert.equal(j.config.automatico,false);
console.log('Unido:',j.unido.nombre,j.unido.duracion.toFixed(2),'s','método',j.unido.metodo);
for(const m of j.unido.marcas)console.log('   marca',m.nombre,m.inicio.toFixed(2),'+',m.duracion.toFixed(2));
for(const r of j.unido.recortes)console.log('   recorte',r.parte,r.metodo,'bordes recomprimidos',r.bordes_s.toFixed(2),'s',r.aviso||'');
const q=c=>`${c.codec} ${c.ancho}x${c.alto} ${c.fps.toFixed(2)} fps ${(c.bitrate/1e6).toFixed(2)} Mbps`;
console.log('Calidad originales:',j.unido.calidad.originales.map(q).join(' | '));console.log('Calidad exportado :',q(j.unido.calidad.exportado));
informe.unido={nombre:j.unido.nombre,duracion:j.unido.duracion,metodo:j.unido.metodo,marcas:j.unido.marcas,recortes:j.unido.recortes,calidad:j.unido.calidad,avisos:j.unido.avisos};
const esperado=plan.items.filter(i=>i.tipo==='video').reduce((s,i)=>s+i.fin-i.inicio,0);informe.duracion_videos_plan=esperado;
console.log('Fin',seg());fs.writeFileSync(process.env.CERRITOS_QA_INFORME||'tareas/VALIDACION_DIRECTOR8_CLAUDE_REAL.json',JSON.stringify(informe,null,2));
