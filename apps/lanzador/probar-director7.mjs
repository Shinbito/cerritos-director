// Prueba real de FFmpeg en CPU, sin receptores ni escrituras a la liga.
import fs from 'node:fs';import assert from 'node:assert/strict';import {resolve} from 'node:path';
import {ejecutar as ejecutarReal} from './media.mjs';import {editarPartido} from './partido-edicion.mjs';import {sondearCompleto as sondaReal} from './partido-media.mjs';import {exportarInstagram} from './instagram.mjs';
const puente=process.argv[2];let secuencia=0;
if(puente)process.on('exit',codigo=>fs.writeFileSync(resolve(puente,'terminado.json'),JSON.stringify({codigo})));
async function pedir(exe,args,cwd){const id=++secuencia,salida=resolve(puente,'respuesta-'+id+'.json');fs.writeFileSync(resolve(puente,'solicitud-'+id+'.json'),JSON.stringify({exe,args,cwd}));const limite=Date.now()+120000;while(!fs.existsSync(salida)){if(Date.now()>limite)throw Error('El puente FFmpeg no respondió.');await new Promise(r=>setTimeout(r,50));}const d=JSON.parse(fs.readFileSync(salida,'utf8').replace(/^\uFEFF/,''));if(d.codigo)throw Error(d.error||'FFmpeg falló');return d.stdout;}
const ejecutar=puente?(args,opciones={})=>pedir('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],opciones.cwd):ejecutarReal;
const sondearCompleto=puente?async archivo=>JSON.parse(await pedir('ffprobe',['-v','error','-show_streams','-show_data','-show_format','-of','json',archivo])):sondaReal;
const dir=resolve('tareas/capturas/director7-media');fs.mkdirSync(resolve(dir,'animaciones'),{recursive:true});
async function video(nombre,color,tamano='320x180',fps=30,audio=true){const f=resolve(dir,nombre);await ejecutar(['-f','lavfi','-i',`color=c=${color}:s=${tamano}:r=${fps}:d=0.4`,...(audio?['-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=0.4']:[]),'-c:v','libx264','-preset','ultrafast','-threads','2','-pix_fmt','yuv420p','-video_track_timescale','15360',...(audio?['-c:a','aac','-ac','2']:['-an']),'-t','0.4',f]);return f;}
const t1=await video('1t.mp4','red'),t2=await video('2t.mp4','blue');
await video('animaciones/inicio.mov','green','180x320',24,false);await video('animaciones/final.mkv','yellow','640x360',25,true);
const placa=resolve(dir,'placa.png');await ejecutar(['-f','lavfi','-i','color=c=black@0.5:s=1920x1080,format=rgba','-frames:v','1',placa]);
const b={dir,lista:()=>({revision:1,partido:{fixture_id:855},clips:[{id:'gol',archivo:'1t.mp4',duracion:.4,orden:1,incluir:true,rotulo:'GOL de prueba',pelota:[{seg:0,x:.2},{seg:.4,x:.8}]}]}),archivo:n=>resolve(dir,n)};
const completo=await editarPartido([t1,t2],resolve(dir,'completo.mp4'),{correr:ejecutar,sonda:sondearCompleto,biblioteca:b,periodos:[1,2],resumenSegundos:.2,animaciones:resolve(dir,'animaciones'),renderizar:async()=>({ok:true,entretiempo:placa,final:placa})});
assert.equal(completo.metodo,'copia');assert.equal(completo.orden.length,6);assert.ok(Math.abs(completo.duracion-2)<.15);
const sin=await editarPartido([t1,t2],resolve(dir,'sin-animaciones.mp4'),{correr:ejecutar,sonda:sondearCompleto,resumenSegundos:0,animaciones:resolve(dir,'ausentes')});assert.equal(sin.metodo,'copia');
const ig=[];for(const formato of ['vertical','cuadrado']){const r=await exportarInstagram(b,{formato,correr:ejecutar,sonda:async f=>({duracion:Number((await sondearCompleto(f)).format.duration)})}),s=await sondearCompleto(r.ruta),v=s.streams.find(s=>s.codec_type==='video');assert.equal(v.width,1080);assert.equal(v.height,formato==='vertical'?1920:1080);assert.ok(r.duracion<=90);ig.push({...r,width:v.width,height:v.height});}
// Decodificar todo el resultado detecta problemas de concatenación y parámetros H.264.
await ejecutar(['-i',completo.archivo,'-f','null','-']);
fs.writeFileSync(resolve(dir,'resultado.json'),JSON.stringify({completo,sinAnimaciones:sin,instagram:ig},null,2));console.log(JSON.stringify({completo,sinAnimaciones:sin,instagram:ig},null,2));
