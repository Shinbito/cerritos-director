// Capturas reales de Chromium; no genera imágenes que imiten una captura.
// Primero: npm install --prefix apps/lanzador/qa
// Servidor: node apps/lanzador/cerritos.mjs --sin-dispositivos --puerto 8199
import fs from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {abrirNavegadorQA} from './navegador-qa.mjs';
import {ejecutar} from './media.mjs';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199';
const dir=resolve('tareas/capturas');fs.mkdirSync(dir,{recursive:true});
const informe={fecha:new Date().toISOString(),capturas:[],fallos:[],referencias:[]};
let browser;
try {
 const video=resolve('apps/lanzador/demo.mp4');
 if(!fs.existsSync(video))await ejecutar(['-f','lavfi','-i','testsrc2=s=640x360:r=30:d=12','-c:v','libx264','-preset','ultrafast','-threads','2','-pix_fmt','yuv420p','-movflags','+faststart',video]);
 browser=await abrirNavegadorQA();
 for(const [width,height] of [[1280,800],[1920,1080]]) {
  const page=await browser.newPage();await page.setViewport({width,height});
  page.on('pageerror',e=>informe.fallos.push({pantalla:page.url(),error:e.message}));
  const click=async selector=>{await page.waitForSelector(selector,{visible:true});await page.click(selector);};
  const texto=async(selector,t)=>page.waitForFunction((s,t)=>document.querySelector(s)?.textContent.includes(t),{},selector,t);
  const inicio=async()=>{await page.goto(base+'/?demo=1',{waitUntil:'networkidle2'});await page.waitForSelector('.cam');await page.evaluate(()=>document.fonts.ready);};
  const login=async()=>{await page.type('#email','operador@ejemplo.cl');await page.type('#clave','demo');await click('#entrar');await page.waitForSelector('#sesion:not([hidden])');};
  async function foto(nombre) {
   const auditoria=await page.evaluate(()=>({ancho:innerWidth,alto:innerHeight,desbordeHorizontal:document.documentElement.scrollWidth>innerWidth,dialogos:[...document.querySelectorAll('dialog[open]')].map(d=>({nombre:d.getAttribute('aria-label')||d.id,scroll:d.scrollHeight-d.clientHeight})),videos:[...document.querySelectorAll('dialog[open] video')].map(v=>({ancho:v.clientWidth,alto:v.clientHeight,estado:v.readyState,error:v.error?.message}))}));
   const archivo=`${width}x${height}-${nombre}.png`;await page.screenshot({path:resolve(dir,archivo),fullPage:false});informe.capturas.push({archivo,...auditoria});
   if(auditoria.desbordeHorizontal)informe.fallos.push({archivo,error:'Desborde horizontal'});
  }
  await inicio();await foto('login');await click('#verPlanilla');await foto('principal');
  await click('#verPlanilla');await login();await foto('planilla');
  await click('#pedirVar');await page.waitForSelector('#revision[open] .pedido-var:not([hidden])');await foto('var-quien-pidio');
  await click('.equipo-var');await page.waitForSelector('#revision .pedido-var[hidden]');await foto('var-reproductor');
  await page.evaluate(()=>document.querySelector('.decisiones-var').scrollIntoView({block:'end'}));await foto('var-mantiene-pierde');
  await click('.decisiones-var .principal');await page.waitForSelector('#revision:not([open])');await foto('var-resuelto-mantiene');
  await texto('#fase','Listo');await click('#pedirVar');await click('.equipo-var');await click('.decisiones-var .rojo');await page.waitForSelector('#revision:not([open])');await foto('var-resuelto-pierde');
  await page.evaluate(()=>document.querySelector('#biblioteca').scrollIntoView({block:'start'}));await foto('jugadas');
  await click('.clip button:last-of-type');await page.waitForSelector('.editor-clip[open]');await foto('editor-recorte');
  await page.evaluate(()=>document.querySelector('.editor-clip').close());
  for(const diseno of ['A','B']) {
   await page.select('#disenoRepeticion',diseno);
   await click('.clip .emitir-clip');await page.waitForSelector('.preview-clip[open]');await foto('al-aire-'+diseno);
   await click('.preview-clip > button');
  }
  await click('#highlight');await texto('#highlightEstado','Highlight listo');await foto('highlight');
  await click('.ajustes summary');await page.evaluate(()=>document.querySelector('.ajustes').scrollIntoView({block:'start'}));await foto('ajustes');
  await page.evaluate(()=>scrollTo(0,0));await click('#verAyuda');await foto('ayuda');
  await page.close();
  for(const [nombre,url] of [['sitio','https://ligacerritos.cl/'],['partido','https://ligacerritos.cl/partido-detalle.html'],['local-inicio',pathToFileURL(resolve('tareas/diseno_ligacerritos/index.html')).href],['local-partido',pathToFileURL(resolve('tareas/diseno_ligacerritos/partido-detalle.html')).href]]) {
   const ref=await browser.newPage();await ref.setViewport({width,height});
   try {await ref.goto(url,{waitUntil:'networkidle2',timeout:20000});await ref.screenshot({path:resolve(dir,`${width}x${height}-referencia-${nombre}.png`)});informe.referencias.push({url,width,height,ok:true});}
   catch(e){informe.referencias.push({url,width,height,ok:false,error:e.message});}finally{await ref.close();}
  }
 }
}catch(e){informe.fallos.push({error:e.message});process.exitCode=1;}
finally {
 await browser?.close();fs.writeFileSync(resolve(dir,'informe.json'),JSON.stringify(informe,null,2)+'\n');
 fs.writeFileSync(resolve(dir,'index.html'),'<!doctype html><meta charset="utf-8"><title>Capturas del Director</title><style>body{background:#141414;color:#eee;font:16px sans-serif;padding:24px}img{width:100%;border:1px solid #555}figure{margin:24px 0}a{color:#f7b618}</style><h1>Capturas reales del Director</h1>'+informe.capturas.map(c=>`<figure><figcaption>${c.archivo}</figcaption><a href="${c.archivo}"><img src="${c.archivo}" loading="lazy"></a></figure>`).join(''));
 console.log(JSON.stringify({capturas:informe.capturas.length,fallos:informe.fallos},null,2));if(informe.fallos.length)process.exitCode=1;
}
