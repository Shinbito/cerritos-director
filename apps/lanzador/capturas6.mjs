// Capturas reales y comparación. No escribe en la liga: las mutaciones de referencia se bloquean.
import fs from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';import {abrirNavegadorQA} from './navegador-qa.mjs';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199',dir=resolve('tareas/capturas');fs.mkdirSync(dir,{recursive:true});
const informe={fecha:new Date().toISOString(),capturas:[],errores:[],limites:[]};let browser;
let fuente=fs.readFileSync(resolve('tareas/diseno_ligacerritos/partido-detalle.html'),'utf8');
fuente=fuente.replace('<head>','<head><base href="https://ligacerritos.cl/"><script>const lecturaFetch=window.fetch.bind(window);window.fetch=(u,o={})=>{const m=o.method||(u instanceof Request?u.method:"GET");return ["GET","HEAD","OPTIONS"].includes(m.toUpperCase())?lecturaFetch(u,o):Promise.reject(new Error("Referencia de solo lectura"));};</script>').replace('let ES_ADMIN = false;','let ES_ADMIN = true;').replace("ES_ADMIN = params.get('modo') === 'editar' && await comprobarAdmin();",'ES_ADMIN = true;');
const referencia=resolve(dir,'director6-admin-referencia.html');fs.writeFileSync(referencia,fuente);
try{
 browser=await abrirNavegadorQA();
 for(const [width,height] of [[1280,800],[1920,1080]]){
  const page=await browser.newPage();await page.setViewport({width,height});page.on('pageerror',e=>informe.errores.push(e.message));
  const foto=async(nombre,fullPage=false)=>{await page.evaluate(()=>document.fonts.ready);const archivo=`director6-${width}-${nombre}.png`;await page.screenshot({path:resolve(dir,archivo),fullPage});informe.capturas.push(archivo);};
  await page.goto(base+'/?demo=1',{waitUntil:'networkidle2'});await page.type('#email','qa@ejemplo.cl');await page.type('#clave','prueba');await page.click('#entrar');await page.waitForSelector('#sesion:not([hidden])');await foto('cabina');
  await page.click('#abrirAlineacion');await page.waitForSelector('#modalAlineacion[open]');await foto('alineacion');await page.click('[data-cerrar="modalAlineacion"]');
  await page.click('[data-gol]');await page.waitForSelector('#modalAsistencia[open]');await foto('asistencia');await page.click('[data-cerrar="modalAsistencia"]');
  await page.click('[data-detalle]');await page.waitForSelector('#modalJugador[open]');await foto('tarjetas');await page.click('[data-cerrar="modalJugador"]');
  await page.evaluate(()=>document.querySelector('#podioMvp').scrollIntoView({block:'center'}));await foto('mvp');
  await page.goto(base+'/?demo=1&planilla=1',{waitUntil:'networkidle2'});await page.type('#email','qa@ejemplo.cl');await page.type('#clave','prueba');await page.click('#entrar');await page.waitForSelector('#sesion:not([hidden])');await foto('planilla-completa',true);
  await page.close();
  const ref=await browser.newPage();await ref.setViewport({width,height});await ref.setRequestInterception(true);ref.on('request',req=>{if(!['GET','HEAD','OPTIONS'].includes(req.method()))req.abort();else req.continue();});
  try{await ref.goto('https://ligacerritos.cl/partido-detalle.html?fixture=824',{waitUntil:'networkidle2',timeout:20000});const archivo=`director6-${width}-sitio-publico.png`;await ref.screenshot({path:resolve(dir,archivo),fullPage:true});informe.capturas.push(archivo);
   await ref.goto(pathToFileURL(referencia).href+'?fixture=824&modo=editar',{waitUntil:'networkidle2',timeout:20000});await ref.waitForSelector('.jugador-card',{timeout:20000});
   for(const [nombre,abrir,cerrar] of [['admin',null,null],['admin-alineacion','#btn-abrir-alineacion','#cerrar-modal-alineacion'],['admin-asistencia','.btn-gol-plus','#cerrar-modal-asistencia']]){if(abrir)await ref.click(abrir);const archivo=`director6-${width}-${nombre}.png`;await ref.screenshot({path:resolve(dir,archivo),fullPage:!abrir});informe.capturas.push(archivo);if(cerrar)await ref.click(cerrar);}
  }catch(e){informe.limites.push('Referencia: '+e.message);}finally{await ref.close();}
 }
}catch(e){informe.errores.push(e.message);process.exitCode=1;}
finally{await browser?.close();fs.writeFileSync(resolve(dir,'director6-informe.json'),JSON.stringify(informe,null,2)+'\n');
 const imagenes=['../capturas_admin/admin-824-escritorio.png',...informe.capturas.filter(n=>n.includes('planilla-completa'))];fs.writeFileSync(resolve(dir,'director6-comparacion.html'),'<!doctype html><meta charset="utf-8"><title>Director 6 · Comparación</title><style>body{background:#eee;color:#111;font:14px sans-serif;margin:24px}main{display:flex;gap:24px;align-items:start}figure{flex:1;margin:0;min-width:0}img{width:100%}figcaption{padding:12px}p{color:#a33}</style><h1>Referencia admin y capturas reales de la app</h1>'+(!informe.capturas.length?'<p>No se pudo iniciar Chromium. No hay capturas nuevas para comparar.</p>':'')+'<main>'+imagenes.map(n=>`<figure><figcaption>${n}</figcaption><img src="${n}"></figure>`).join('')+'</main>');console.log(JSON.stringify(informe,null,2));}
