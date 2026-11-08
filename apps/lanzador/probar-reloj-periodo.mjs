// Prueba del diálogo «Ajustar reloj aquí» (tiempo 1T/2T + reloj) en la vista previa del editor y en el video quemado,
// contra una instancia AISLADA en Simulación (nunca el 8099). No sube nada.
// Caso: un video pegado DESPUÉS del entretiempo (quedaba en 2T) se corrige a 1T 11:30 desde el diálogo.
// Servidor: CERRITOS_CLIPS_DIR=<temporal> node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos
// Uso: node apps/lanzador/probar-reloj-periodo.mjs <video h264> <carpeta capturas>
import fs from 'node:fs';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {abrirCDP,navegadorInstalado} from './diseno.mjs';
import {crearClip,crearAnimacion} from './linea-modelo.mjs';
import {FFMPEG} from './var.mjs';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199';if(new URL(base).port==='8099')throw Error('Usa una instancia aislada (no el 8099).');
const [video,dir]=process.argv.slice(2);if(!video||!dir)throw Error('Uso: probar-reloj-periodo.mjs <video> <carpeta>');fs.mkdirSync(dir,{recursive:true});
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(r.status!==200)throw Error(ruta+': '+j.error);return j;};
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});
const fixture=(await api('/liga/partidos'))[0];await api('/partido-completo/elegir',{fixture_id:fixture.id,fecha:'2026-11-08'});const fx=String(fixture.id);
const b=resolve(dir,'..','video-b.mp4');if(!fs.existsSync(b))fs.copyFileSync(video,b);
const ag=await api('/partido-completo/linea/agregar',{fixture_id:fx,rutas:[resolve(video),b]});let e=await api('/partido-completo/linea/estado?fixture='+fx);
const A=e.medios.find(x=>x.id===ag.agregados[0]),B=e.medios.find(x=>x.id===ag.agregados[1]);
await api('/partido-completo/linea/ajuste-reloj',{fixture_id:fx,medio:B.id,reloj_s:null});
// línea: inicio | A (5 s) | entretiempo | B | final  -> B quedaba en 2T
const items=[crearAnimacion('inicio',e.piezas.inicio.duracion),crearClip(A,{fin:5}),crearAnimacion('entretiempo',8),crearClip(B),crearAnimacion('final',e.piezas.final.duracion)];
await api('/partido-completo/linea/guardar',{fixture_id:fx,tipo:'partido',items,opciones:{inicio:true,final:true,exacto:false,marcador:true}});
const antes=await api('/partido-completo/linea/marcador?fixture='+fx);console.log('antes: B periodo',antes.porMedio[B.id].periodo);
const c=await abrirCDP(navegadorInstalado());const informe={antes:antes.porMedio[B.id].periodo};
try{const ev=async x=>{const r=await c.pedir('Runtime.evaluate',{expression:x,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result?.value;};
 await c.pedir('Page.enable');await c.pedir('Emulation.setDeviceMetricsOverride',{width:1600,height:1000,deviceScaleFactor:1,mobile:false});await c.pedir('Page.navigate',{url:base+'/#youtube'});
 let ok=false;for(let i=0;i<150&&!ok;i++){await pausa(200);ok=await ev("!!document.querySelector('.linea-partido .el-marcador')?.contentWindow?.__estadoMarcador").catch(()=>false);}if(!ok)throw Error('No apareció el editor.');
 await ev("document.querySelector('.linea-partido .editor-linea').scrollIntoView()");await pausa(4000);
 // cabezal a 3,4 + 5 + 8 + 6 = 22,4 s (6 s dentro de B)
 for(let k=0;k<4;k++){await ev("document.querySelector('.linea-partido [data-a=adelante]').click()");await pausa(300);}
 await ev("(()=>{const r=document.querySelector('.linea-partido .editor-linea');r.focus();r.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));r.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));})()");await pausa(1500);
 const leer=()=>ev("(()=>{const w=document.querySelector('.linea-partido .el-marcador').contentWindow;return {visible:!document.querySelector('.linea-partido .el-marcador').hidden,texto:w.document.getElementById('m-txt').textContent,tiempo:document.querySelector('.linea-partido .el-tiempo').textContent};})()");
 informe.previaAntes=await leer();console.log('vista previa antes:',JSON.stringify(informe.previaAntes));
 // abrir el diálogo (botón «Ajustar reloj aquí»), elegir 1T y 11:30, Guardar
 await ev("document.querySelector('.linea-partido [data-a=reloj]').click()");await pausa(500);
 informe.dialogo=await ev("(()=>{const d=document.querySelector('.linea-partido dialog.el-reloj');return {abierto:d?.open,periodo:d?.querySelector('select').value,reloj:d?.querySelector('input').value};})()");console.log('diálogo:',JSON.stringify(informe.dialogo));
 const pant=async n=>{const r=await c.pedir('Page.captureScreenshot',{format:'png'});fs.writeFileSync(resolve(dir,n),Buffer.from(r.data,'base64'));};await pant('11-dialogo-ajustar-reloj.png');
 await ev("(()=>{const d=document.querySelector('.linea-partido dialog.el-reloj');d.querySelector('select').value='1';d.querySelector('input').value='11:30';d.querySelector('button[value=guardar]').click();})()");await pausa(3000);
 informe.previaDespues=await leer();console.log('vista previa después:',JSON.stringify(informe.previaDespues));
 const info=await ev("(()=>{const p=document.querySelector('.linea-partido .el-pantalla').getBoundingClientRect();return {x:p.x+scrollX,y:p.y+scrollY,w:p.width,h:p.height};})()");
 const r=await c.pedir('Page.captureScreenshot',{format:'png',clip:{x:info.x,y:info.y,width:info.w,height:info.h,scale:1}});fs.writeFileSync(resolve(dir,'12-vista-previa-1T-ajustado.png'),Buffer.from(r.data,'base64'));
}finally{c.cerrar();}
const despues=await api('/partido-completo/linea/marcador?fixture='+fx);const cb=despues.porMedio[B.id];informe.despues={periodo:cb.periodo,manual:cb.manual,base:cb.base,saque:cb.saque};console.log('después: B',JSON.stringify(informe.despues));
// compilar y mirar el video quemado en B
await api('/partido-completo/linea/compilar',{fixture_id:fx,tipo:'partido'});for(;;){await pausa(2000);e=await api('/partido-completo/linea/estado?fixture='+fx);if(e.compilacion.estado!=='trabajando')break;}
if(e.compilacion.estado!=='listo')throw Error('Compilación: '+e.compilacion.mensaje);
const mB=e.unido.marcas.filter(m=>m.tipo==='clip')[1],salida=resolve(process.env.CERRITOS_CLIPS_DIR||'',e.unido.nombre);
const archivo=fs.existsSync(salida)?salida:execFileSync('powershell',['-NoProfile','-Command',`(Get-ChildItem -Recurse -Filter '${e.unido.nombre}' '${process.env.CERRITOS_CLIPS_DIR}' | Select-Object -First 1).FullName`]).toString().trim();
execFileSync(FFMPEG,['-v','error','-y','-ss',String(mB.inicio+6),'-i',archivo,'-frames:v','1','-q:v','2',resolve(dir,'13-quemado-1T-ajustado.jpg')]);
informe.marcas=e.unido.marcas;informe.video=archivo;fs.writeFileSync(resolve(dir,'reloj-periodo.json'),JSON.stringify(informe,null,1));console.log('listo',dir);
