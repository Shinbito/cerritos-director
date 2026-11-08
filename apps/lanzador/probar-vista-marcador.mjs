// Captura de la VISTA PREVIA del editor (pestaña YouTube) con el marcador de Kick encima del video, contra una
// instancia AISLADA en Simulación (nunca el 8099). No sube nada.
// Servidor: CERRITOS_CLIPS_DIR=<temporal> node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos
// Uso: node apps/lanzador/probar-vista-marcador.mjs <video h264> <captura.png>
import fs from 'node:fs';import {resolve} from 'node:path';
import {abrirCDP,navegadorInstalado} from './diseno.mjs';
import {crearClip,conAnimaciones} from './linea-modelo.mjs';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199';if(new URL(base).port==='8099')throw Error('Usa una instancia aislada (no el 8099).');
const [video,captura]=process.argv.slice(2);if(!video||!captura)throw Error('Uso: probar-vista-marcador.mjs <video> <captura.png>');
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(r.status!==200)throw Error(ruta+': '+j.error);return j;};
const sesion=await api('/liga/sesion');if(!sesion.simulado)throw Error('La instancia de prueba debe estar en Simulación.');
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});
const fixture=(await api('/liga/partidos'))[0];await api('/partido-completo/elegir',{fixture_id:fixture.id,fecha:'2026-11-08'});const fx=String(fixture.id);
console.log('Fixture',fx,fixture.equipo_local,'vs',fixture.equipo_visitante);
const ag=await api('/partido-completo/linea/agregar',{fixture_id:fx,rutas:[resolve(video)]});
let e=await api('/partido-completo/linea/estado?fixture='+fx);const m=e.medios.find(x=>x.id===ag.agregados[0]);
const items=conAnimaciones([crearClip(m)],{inicio:{duracion:e.piezas.inicio.duracion},final:{duracion:e.piezas.final.duracion}});
await api('/partido-completo/linea/guardar',{fixture_id:fx,tipo:'partido',items,opciones:{inicio:true,final:true,exacto:false,marcador:true}});
await api('/partido-completo/linea/ajuste-reloj',{fixture_id:fx,medio:m.id,video_s:2,reloj_s:690});
const previa=await api('/partido-completo/linea/marcador?fixture='+fx);console.log('marcador previa:',previa.ok,previa.mensaje||'',Object.keys(previa.porMedio||{}));
const c=await abrirCDP(navegadorInstalado());
try{const ev=async x=>{const r=await c.pedir('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
 await c.pedir('Page.enable');await c.pedir('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});
 await c.pedir('Page.navigate',{url:base+'/#youtube'});
 let ok=false;for(let i=0;i<150&&!ok;i++){await new Promise(r=>setTimeout(r,200));ok=await ev("!!document.querySelector('.linea-partido .el-pantalla')&&!!document.querySelector('.linea-partido .el-marcador')?.contentWindow?.__estadoMarcador").catch(()=>false);}
 if(!ok)throw Error('No apareció el editor con el marcador.');
 await ev("document.querySelector('.linea-partido .editor-linea').scrollIntoView()");await new Promise(r=>setTimeout(r,4000));
 // cabezal al segundo 14 de la línea (inicio 3,4 s + 10,6 s del video): flechas -> 5 s cada una
 for(let k=0;k<3;k++){await ev("(()=>{document.querySelector('.linea-partido [data-a=adelante]').click()})()");await new Promise(r=>setTimeout(r,400));}
 await new Promise(r=>setTimeout(r,2500));
 const info=await ev("(()=>{const f=document.querySelector('.linea-partido .el-marcador'),p=document.querySelector('.linea-partido .el-pantalla').getBoundingClientRect();const w=f.contentWindow;return {visible:!f.hidden,texto:w.document.getElementById('m-txt')?.textContent,goles:w.document.getElementById('m-gl')?.textContent+'-'+w.document.getElementById('m-gv')?.textContent,nombres:[w.document.getElementById('m-loc')?.textContent,w.document.getElementById('m-vis')?.textContent],tiempo:document.querySelector('.linea-partido .el-tiempo')?.textContent,x:p.x+scrollX,y:p.y+scrollY,w:p.width,h:p.height};})()");
 console.log('vista previa:',JSON.stringify(info));
 const r=await c.pedir('Page.captureScreenshot',{format:'png',clip:{x:info.x,y:info.y,width:info.w,height:info.h,scale:1}});fs.writeFileSync(captura,Buffer.from(r.data,'base64'));
 fs.writeFileSync(captura.replace(/\.png$/,'.json'),JSON.stringify({fixture:fx,previa:{ok:previa.ok},vista:info},null,1));
 if(!info.visible)throw Error('El marcador no se ve en la vista previa.');
}finally{c.cerrar();}
console.log('captura',captura);
