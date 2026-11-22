// Solo para probar-var.mjs (escenario `bucle`): se carga en el Director con NODE_OPTIONS=--import y anota cada 2 s cuánto
// se atrasó su bucle de eventos (ms). Un trabajo síncrono largo en el hilo principal (un guardado con fsync, por ejemplo)
// deja al Director sin responder a la cabina ese rato, y aquí aparece como un máximo alto.
// Anota sin bloquear (fs.appendFile): con appendFileSync el propio medidor llegó a dejar pegado al Director 575 ms.
import {monitorEventLoopDelay} from 'node:perf_hooks';import fs from 'node:fs';
const archivo=process.env.CERRITOS_PRUEBA_BUCLE;
if(archivo&&/cerritos\.mjs$/.test(process.argv[1]||'')){
 const h=monitorEventLoopDelay({resolution:5});h.enable();
 setInterval(()=>{const l=JSON.stringify({t:Date.now(),max:Math.round(h.max/1e6),p99:Math.round(h.percentile(99)/1e6),media:Math.round(h.mean/1e6)})+'\n';h.reset();fs.appendFile(archivo,l,()=>{});},2000).unref();
}
