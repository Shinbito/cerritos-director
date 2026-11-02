// Plan reproducible para ejecutar FFmpeg desde PowerShell cuando Node no puede crear procesos.
import fs from 'node:fs';import {resolve} from 'node:path';import assert from 'node:assert/strict';import {unirPartido} from './partido-media.mjs';
const [modo,carpeta]=process.argv.slice(2),dir=resolve(carpeta);
if(modo==='plan'){
 const jobs=[];
 for(const variante of ['copia','normalizado']){
  const entradas=[resolve(dir,'uno.mp4'),resolve(dir,variante==='copia'?'dos.mp4':'distinto.mp4')],salida=resolve(dir,variante+'.mp4');
  const datos=JSON.parse(fs.readFileSync(resolve(dir,'sondeos.json'),'utf8').replace(/^\uFEFF/,''));
  datos.salida={...datos.uno,format:{duration:'2'}};
  const resultado=await unirPartido(entradas,salida,{mac:false,sonda:async f=>datos[f.endsWith('distinto.mp4')?'distinto':f.endsWith('.parcial.mp4')?'salida':'uno'],correr:async args=>{const lista=args.includes('concat')?args[args.indexOf('-i')+1]:null;jobs.push({args,...(lista?{lista,contenido:fs.readFileSync(lista,'utf8')}:{})});fs.writeFileSync(args.at(-1),'auxiliar');}});
  assert.equal(resultado.metodo,variante==='copia'?'copia':'cpu');
 }
 fs.writeFileSync(resolve(dir,'plan.json'),JSON.stringify(jobs,null,2));
}else if(modo==='verificar'){
 const salidas={};for(const variante of ['copia','normalizado']){const d=JSON.parse(fs.readFileSync(resolve(dir,variante+'.json'),'utf8').replace(/^\uFEFF/,'')),v=d.streams.find(s=>s.codec_type==='video');assert.ok(d.streams.some(s=>s.codec_type==='audio'));assert.ok(Math.abs(+d.format.duration-2)<.15);if(variante==='normalizado'){assert.equal(v.width,1920);assert.equal(v.height,1080);assert.equal(v.avg_frame_rate,'60/1');}salidas[variante]=d;}
 fs.writeFileSync(resolve('tareas/VALIDACION_PARTIDO_DIRECTOR6.json'),JSON.stringify({fecha:new Date().toISOString(),entorno:'FFmpeg real en Windows, CPU, fuentes sintéticas de 1 s',salidas},null,2)+'\n');console.log('Partido completo: copia y normalización con audio verificadas.');
}else throw Error('Usa plan/verificar y carpeta de prueba.');
