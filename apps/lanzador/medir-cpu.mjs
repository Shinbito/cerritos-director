// CPU expresada como porcentaje de UN núcleo. No equivale a medir un Mac.
import fs from 'node:fs';
import {resolve} from 'node:path';
import {abrirNavegadorQA} from './navegador-qa.mjs';
const soloNode=process.argv.includes('--solo-node'),lento=process.argv.includes('--lento');
const duracion=Number(process.env.CERRITOS_MEDIR_SEGUNDOS||300);
if(!process.argv.includes('--puerto'))process.argv.push('--puerto','8199');
const puerto=Number(process.argv[process.argv.indexOf('--puerto')+1]);
if(!Number.isFinite(duracion)||duracion<1)throw Error('Duración inválida.');
if(!process.argv.includes('--sin-dispositivos'))process.argv.push('--sin-dispositivos');
process.env.CERRITOS_CLIPS_DIR=resolve('apps/lanzador/.prueba-director5/clips-cpu');
await import('./cerritos.mjs');
const base='http://127.0.0.1:'+puerto;
let browser,cdp,bc,metricasAntes,procesosAntes;
try {
 if(!soloNode){browser=await abrirNavegadorQA();const page=await browser.newPage();await page.setViewport({width:1280,height:800});
  cdp=await page.createCDPSession();await cdp.send('Performance.enable');if(lento)await cdp.send('Emulation.setCPUThrottlingRate',{rate:6});
  await page.goto(base+'/?demo=1',{waitUntil:'networkidle2'});
  metricasAntes=await cdp.send('Performance.getMetrics');bc=await browser.target().createCDPSession();procesosAntes=await bc.send('SystemInfo.getProcessInfo');
 }
 const inicio=performance.now(),cpu=process.cpuUsage(),muestras=[];
 const pausa=ms=>new Promise(r=>setTimeout(r,ms));
 const timer=setInterval(()=>{Promise.all(['/estado','/clips/lista','/liga/planilla'].map(p=>fetch(base+p).then(r=>r.arrayBuffer()).catch(()=>{})));},1500);
 try {while(performance.now()-inicio<duracion*1000){await pausa(Math.min(10000,duracion*1000-(performance.now()-inicio)));muestras.push({segundos:+((performance.now()-inicio)/1000).toFixed(1),rss_mb:+(process.memoryUsage().rss/1048576).toFixed(1)});if(muestras.length%3===0)console.log('Medición: '+muestras.at(-1).segundos+' s');}}
 finally {clearInterval(timer);}
 const segundos=(performance.now()-inicio)/1000,uso=process.cpuUsage(cpu),resultado={fecha:new Date().toISOString(),entorno:process.platform+' '+process.arch+' Node '+process.version,duracion_s:segundos,modo:soloNode?'Solo servidor con sondeo HTTP sintético':lento?'Demo navegador con CPU limitada 6×':'Demo navegador',node_cpu_porcentaje_un_nucleo:(uso.user+uso.system)/1e6/segundos*100,muestras,limite:'Este PC Windows no permite afirmar rendimiento ni memoria en Mac M1 de 8 GB.'};
 if(cdp){const despues=await cdp.send('Performance.getMetrics'),valor=(d,n)=>d.metrics.find(m=>m.name===n)?.value||0;resultado.renderizador_cpu_porcentaje_un_nucleo=(valor(despues,'TaskDuration')-valor(metricasAntes,'TaskDuration'))/segundos*100;
  const despuesProcesos=await bc.send('SystemInfo.getProcessInfo');resultado.navegador_cpu_porcentaje_un_nucleo=despuesProcesos.processInfo.reduce((s,p)=>s+Math.max(0,p.cpuTime-(procesosAntes.processInfo.find(a=>a.id===p.id)?.cpuTime||p.cpuTime)),0)/segundos*100;
 }
 const archivo=resolve('tareas/MEDICION_CPU_DIRECTOR5'+(soloNode?'_NODE':lento?'_LENTO':'')+'.json');fs.writeFileSync(archivo,JSON.stringify(resultado,null,2)+'\n');console.log(JSON.stringify(resultado,null,2));
} catch(e){console.error(e.message);process.exitCode=1;} finally {await browser?.close();process.exit(process.exitCode||0);}
