// Capturas de las pestañas Director / YouTube / Highlight de una instancia AISLADA (no el 8099).
// Uso: node apps/lanzador/capturas8.mjs [http://127.0.0.1:8199]
import fs from 'node:fs';import {abrirCDP,navegadorInstalado} from './diseno.mjs';
const base=process.argv[2]||'http://127.0.0.1:8199';if(new URL(base).port==='8099')throw Error('Usa una instancia aislada.');
const c=await abrirCDP(process.env.CERRITOS_CHROME||navegadorInstalado());const espera=ms=>new Promise(r=>setTimeout(r,ms));
try{await c.pedir('Page.enable');await c.pedir('Emulation.setDeviceMetricsOverride',{width:1440,height:1300,deviceScaleFactor:1,mobile:false});
 for(const v of ['director','youtube','highlight']){await c.pedir('Page.navigate',{url:'about:blank'});await espera(300);await c.pedir('Page.navigate',{url:base+'/'+(v==='director'?'':'#'+v)});await espera(4000);
  if(v==='youtube')await c.pedir('Runtime.evaluate',{expression:"document.querySelector('[data-plan]')?.click()"});await espera(1500);
  const r=await c.pedir('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});fs.writeFileSync(`tareas/capturas/claude8-${v}.png`,Buffer.from(r.data,'base64'));console.log('tareas/capturas/claude8-'+v+'.png');}
}finally{c.cerrar();}
