// PowerShell ejecuta FFmpeg cuando el entorno restringe spawn desde Node.
import fs from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {prepararAngulos,argsRecorte} from './media.mjs';
const [modo,carpeta]=process.argv.slice(2),dir=resolve(carpeta);
if(modo==='plan') {
 const jobs=[{args:argsRecorte(resolve(dir,'uno.mp4'),resolve(dir,'recorte.mp4'),.5,2)}];
 const c={id:'prueba',archivo:'recorte.mp4',duracion:1.5,duracionOriginal:3,recorte:{inicio:.5,fin:2},angulo:'ambas',fps:25,archivos:[{archivo:'uno.mp4',camara:'iPhone 1',duracion:3,fps:25},{archivo:'dos.mp4',camara:'iPhone 2',duracion:3,fps:60}]};
 const r=await prepararAngulos({archivo:n=>resolve(dir,n)},c,resolve(dir,'ambas.mp4'),{fps:60,correr:async args=>{
  const concat=args.includes('concat')?args[args.indexOf('-i')+1]:null;
  jobs.push({args,...(concat?{concat,contenido:fs.readFileSync(concat,'utf8')}:{})});
 }});
 assert.equal(r.duracion,3);fs.writeFileSync(resolve(dir,'plan.json'),JSON.stringify(jobs,null,2));
}else if(modo==='verificar') {
 const d=JSON.parse(fs.readFileSync(resolve(dir,'resultado.json'),'utf8').replace(/^\uFEFF/,'')),v=d.streams[0];
 assert.equal(v.width,1920);assert.equal(v.height,1080);assert.equal(v.avg_frame_rate,'60/1');assert.ok(Math.abs(Number(d.format.duration)-3)<.1);
 fs.writeFileSync(resolve('tareas/VALIDACION_ANGULOS_DIRECTOR5.json'),JSON.stringify({fecha:new Date().toISOString(),entrada:'Dos fuentes sintéticas CPU de 3 s, 25/60 fps; recorte común 0,5–2 s',salida:d,resultado:'Correcto: dos ángulos seguidos, 1,5 s cada uno, 1080p60'},null,2)+'\n');console.log('Ambas cámaras verificadas: 1920×1080, 60 fps, '+d.format.duration+' s.');
}else throw Error('Usa plan o verificar y una carpeta.');
