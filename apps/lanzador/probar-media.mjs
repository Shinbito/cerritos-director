// El script PowerShell ejecuta los mismos argumentos de la app cuando Node tiene spawn restringido.
import fs from 'node:fs';import assert from 'node:assert/strict';import {resolve} from 'node:path';
import {Biblioteca} from './biblioteca.mjs';import {argsRecorte,armarHighlight} from './media.mjs';
const [modo,dir]=process.argv.slice(2);
if(modo==='plan'){
 const b=new Biblioteca({raiz:resolve(dir,'clips',String(Date.now()))});b.abrir({fixture_id:'prueba',equipo_local:'Local',equipo_visitante:'Visita',goles_local:1,goles_visitante:0,fecha:'02/11/2026'});
 const fuente=resolve(dir,'fuente.mp4'),c=b.guardar([{ruta:fuente,camara:'iPhone 1'}],{tipo:'gol',duracion:1,seg:10,fps:60,rotulo:'GOL de Ana, min 13'}),jobs=[];
 const origen=b.auxiliar('respaldo/fuente-prueba.mp4');fs.copyFileSync(fuente,b.archivo(origen));
 jobs.push({args:argsRecorte(b.archivo(origen),b.archivo(c.archivo),.2,.8),cwd:b.dir});
 Object.assign(b.clip(c.id),{duracion:.6,recorte:{inicio:.2,fin:.8}});b.actualizar(c.id,{lenta:true});
 b.guardar([{ruta:fuente,camara:'iPhone 2'}],{tipo:'jugada',duracion:1,seg:20,fps:60,rotulo:'Jugada'});
 await armarHighlight(b,{correr:async(args,opts={})=>jobs.push({args,cwd:opts.cwd||b.dir}),renderizar:async()=>({ok:false,mensaje:'Prueba sintética sin red.'})});
 fs.writeFileSync(resolve(dir,'plan.json'),JSON.stringify(jobs,null,2));fs.writeFileSync(resolve(dir,'salida.txt'),resolve(b.dir,'Highlight.mp4'));console.log(jobs.length+' pasos ffmpeg preparados.');
}else if(modo==='verificar'){
 const d=JSON.parse(fs.readFileSync(resolve(dir,'resultado.json'),'utf8').replace(/^\uFEFF/,'')),v=d.streams[0];assert.equal(v.width,1920);assert.equal(v.height,1080);const [n,q]=v.avg_frame_rate.split('/').map(Number);assert.ok(Math.abs(n/q-60)<.01);assert.ok(Math.abs(Number(d.format.duration)-8.2)<.15);console.log('Highlight real verificado: 1920×1080, 60 c/s, '+d.format.duration+' s; incluye recorte confirmado y lenta.');
}else throw Error('Usa plan o verificar y una carpeta de prueba.');
