// Ejecutar con OBS y un receptor en vivo: node probar-obs7.mjs horizontal.mp4 vertical.mp4
import fs from 'node:fs';import {resolve} from 'node:path';import {RepeticionOBS} from './obs-repeticion.mjs';import {pedirOBS} from './camaras.mjs';import {usarWs} from './var.mjs';
usarWs(resolve('apps/gimbal-director/live'));
const clips=process.argv.slice(2);if(clips.length!==2)throw Error('Indica un clip horizontal y otro vertical.');
const dir=resolve('tareas/capturas/obs7');fs.mkdirSync(dir,{recursive:true});const obs=new RepeticionOBS();
try{for(const [i,archivo] of clips.entries())for(const diseno of ['A','B']){await obs.mostrar({archivo:resolve(archivo),diseno,rotulo:'Prueba '+diseno});await new Promise(r=>setTimeout(r,1000));const r=await pedirOBS('GetSourceScreenshot',{sourceName:'Repeticion',imageFormat:'png',imageWidth:1920,imageHeight:1080});fs.writeFileSync(resolve(dir,(i?'vertical':'horizontal')+'-'+diseno+'.png'),Buffer.from(r.imageData.split(',')[1],'base64'));await obs.volver();}}finally{await obs.volver();}
console.log('Cuatro capturas de OBS guardadas en '+dir+'. Revisar que el vivo tenga imagen.');
