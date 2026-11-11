// Capturas de lo nuevo del Director final (selector por fecha, goles en la línea, editor) contra una instancia AISLADA
// en Simulación (nunca el 8099). Arma un partido de prueba con 2 videos sintéticos y 3 goles en la planilla simulada.
// Uso: CERRITOS_CLIPS_DIR=D:\pruebas-director-final\clips node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos
//      node apps/lanzador/capturas-final.mjs [http://127.0.0.1:8199] [carpeta de medios]
import fs from 'node:fs';import {resolve} from 'node:path';import {abrirCDP,navegadorInstalado} from './diseno.mjs';
import {sintetico} from './qa-sinteticos.mjs';import {crearClip,conAnimaciones,insertarEntretiempo,posiciones} from './linea-modelo.mjs';
const base=process.argv[2]||'http://127.0.0.1:8199';if(new URL(base).port==='8099')throw Error('Usa una instancia aislada.');
const medios=process.argv[3]||'D:/pruebas-director-final/medios',salida=resolve(import.meta.dirname,'../../tareas/capturas');fs.mkdirSync(salida,{recursive:true});
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(r.status!==200)throw Error(ruta+': '+(j.error||r.status));return j;};
const espera=ms=>new Promise(r=>setTimeout(r,ms));
if(!(await api('/liga/sesion')).simulado)throw Error('La instancia de prueba debe estar en Simulación.');
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});
const fixture=(await api('/liga/partidos'))[0];await api('/liga/elegir',{id:fixture.id});
const pl=(await api('/liga/planilla')).planilla;if(!(pl.goles||[]).some(g=>g.minuto!=null)){
 const jl=pl.equipos.local.jugadores[0],jv=pl.equipos.visita.jugadores[0];
 await api('/liga/gol',{fixture_id:fixture.id,jugador_id:jl.id,minuto:1,segundo:30,periodo:1});
 await api('/liga/gol',{fixture_id:fixture.id,jugador_id:jv.id,minuto:3,segundo:5,periodo:1});
 await api('/liga/gol',{fixture_id:fixture.id,jugador_id:jl.id,minuto:24,segundo:10,periodo:2});}
await api('/partido-completo/elegir',{fixture_id:fixture.id,fecha:'2026-11-08'});const fx=String(fixture.id);
const v1=await sintetico(resolve(medios,'IMG_1T.mp4'),{dur:240,w:640,h:360,fps:30,etiqueta:'1T'}),v2=await sintetico(resolve(medios,'IMG_2T.mp4'),{dur:150,w:640,h:360,fps:30,etiqueta:'2T'});
let e=await api('/partido-completo/linea/estado?fixture='+fx);
if(!e.medios.length){await api('/partido-completo/linea/agregar',{fixture_id:fx,rutas:[v1,v2]});e=await api('/partido-completo/linea/estado?fixture='+fx);}
const [A,B]=e.medios,p=e.piezas||{};let items=conAnimaciones([crearClip(A),crearClip(B)],{inicio:p.inicio?{duracion:p.inicio.duracion}:null,final:p.final?{duracion:p.final.duracion}:null});
if(p.entretiempo)items=insertarEntretiempo(items,posiciones(items).find(x=>x.medio===A.id).t1,p.entretiempo.duracion,{detectar:false});
await api('/partido-completo/linea/guardar',{fixture_id:fx,tipo:'partido',items,opciones:{inicio:!!p.inicio,final:!!p.final,exacto:false,marcador:false}});
const m=await api('/partido-completo/linea/marcador?fixture='+fx);console.log('goles en la línea:',m.goles?.map(g=>`${g.minuto}:${g.segundo} -> ${g.t}`).join(' · '));
const c=await abrirCDP(process.env.CERRITOS_CHROME||navegadorInstalado());
const foto=async(nombre,expr,{alto=1300,clip}={})=>{await c.pedir('Emulation.setDeviceMetricsOverride',{width:1440,height:alto,deviceScaleFactor:1,mobile:false});if(expr)await c.pedir('Runtime.evaluate',{expression:expr,awaitPromise:true});await espera(1200);
 const r=await c.pedir('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,...(clip?{clip:{...clip,scale:1}}:{})});const ruta=resolve(salida,nombre);fs.writeFileSync(ruta,Buffer.from(r.data,'base64'));console.log(ruta);};
const caja=async sel=>(await c.pedir('Runtime.evaluate',{expression:`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return JSON.stringify({x:Math.max(0,r.x+scrollX-10),y:Math.max(0,r.y+scrollY-120),width:r.width+20,height:r.height+130});})()`,returnByValue:true})).result.value;
try{await c.pedir('Page.enable');await c.pedir('Page.navigate',{url:base+'/#youtube'});await espera(5000);
 await c.pedir('Runtime.evaluate',{expression:`document.querySelector('.importar-partido [data-sf="actualizar"]')?.click()`});await espera(2500);
 await c.pedir('Runtime.evaluate',{expression:'scrollTo(0,0)'});const sf=await caja('.importar-partido .selector-fecha');if(sf)await foto('final-selector-fecha-youtube.png',null,{clip:JSON.parse(sf)});else await foto('final-selector-fecha-youtube.png');
 const lp=await caja('.linea-partido');if(lp){const b=JSON.parse(lp);await foto('final-goles-linea-partido.png',null,{clip:{...b,height:Math.min(b.height,1400)}});}
 // clic en la línea amarilla del primer gol: el cabezal salta unos segundos antes y reproduce
 await c.pedir('Runtime.evaluate',{expression:`(()=>{const g=document.querySelector('.linea-partido .el-gol');if(!g)return;const r=g.getBoundingClientRect();for(const t of ['pointerdown','pointerup'])g.dispatchEvent(new PointerEvent(t,{bubbles:true,button:0,clientX:r.x+1,clientY:r.y+10,pointerId:1}));})()`});
 await espera(3000);if(lp)await foto('final-goles-clic.png',null,{clip:JSON.parse(await caja('.linea-partido .el-linea'))});
 // diálogo de confirmación de «El gol fue aquí» (se cancela: no se escribe)
 await c.pedir('Runtime.evaluate',{expression:`document.querySelector('.linea-partido .el-gol-fila button:nth-of-type(2)')?.click()`});await espera(1500);
 await foto('final-goles-confirmar.png',null,{alto:900});
 await c.pedir('Runtime.evaluate',{expression:`document.querySelector('dialog.el-dialogo-gol')?.close('cancelar')`});
 // Atajos del editor en el navegador real: C corta, Ctrl+Z deshace, I/O recortan, ↑/↓ saltan entre cortes, N imán, J/K/L
 const prueba=await c.pedir('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{const r=document.querySelector('.linea-partido .editor-linea'),esp=ms=>new Promise(x=>setTimeout(x,ms));
  const tecla=(key,o={})=>{document.body.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...o}));};const clips=()=>r.querySelectorAll('.el-pista .el-clip').length,tiempo=()=>r.querySelector('.el-tiempo').textContent,total=()=>r.querySelector('.el-resumen').textContent;
  const o={};tecla('k');tecla('Home');await esp(200);for(let i=0;i<4;i++)tecla('ArrowRight',{shiftKey:true});await esp(300);o.cabezal=tiempo();
  o.clips0=clips();tecla('c');await esp(300);o.clipsTrasC=clips();tecla('z',{ctrlKey:true});await esp(300);o.clipsTrasDeshacer=clips();
  o.total0=total();tecla('i');await esp(300);o.totalTrasI=total();tecla('z',{ctrlKey:true});await esp(300);o.totalTrasDeshacerI=total();
  tecla('ArrowDown');await esp(300);o.trasFlechaAbajo=tiempo();tecla('ArrowUp');await esp(300);o.trasFlechaArriba=tiempo();
  tecla('n');await esp(100);o.imanTrasN=r.querySelector('[data-a="iman"]').classList.contains('activo');tecla('n');
  tecla('l');await esp(400);tecla('l');await esp(200);o.velocidad=r.querySelector('video').playbackRate;tecla('k');await esp(200);o.pausado=r.querySelector('video').paused;r.querySelector('video').playbackRate=1;
  const a=r.querySelector('.el-tiempo').textContent;tecla('j');tecla('j');await esp(200);o.trasJJ=tiempo();
  return o;})()`});console.log('atajos:',JSON.stringify(prueba.result.value));
 await foto('final-editor-atajos.png',null,{clip:JSON.parse(await caja('.linea-partido .el-herramientas'))});
 // planilla (pestaña Director): el mismo selector por fecha
 await c.pedir('Page.navigate',{url:base+'/'});await espera(5000);
 await c.pedir('Runtime.evaluate',{expression:`(()=>{const e=document.getElementById('estructura');if(e?.classList.contains('sin-planilla'))document.getElementById('verPlanilla').click();document.querySelector('.planilla-admin [data-sf="actualizar"]')?.click();})()`});await espera(2500);const sp=await caja('.planilla-admin .selector-fecha');if(sp&&JSON.parse(sp).width>100)await foto('final-selector-fecha-planilla.png',null,{clip:JSON.parse(sp)});else console.log('planilla: selector no visible');
}finally{c.cerrar();}
