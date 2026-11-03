// Prueba en CPU. Los originales de fecha 3 solo se leen y se copian a la biblioteca aislada.
import fs from 'node:fs';import assert from 'node:assert/strict';import {resolve,basename} from 'node:path';
import {Transferencias,BLOQUE,sha256} from './transferencias.mjs';
import {prepararParte,fotogramasClave} from './partes-media.mjs';
import {editarPartido} from './partido-edicion.mjs';
import {ejecutar as ejecutarReal,armarHighlight} from './media.mjs';
import {sondearCompleto as sondaReal,unirPartido} from './partido-media.mjs';
import {exportarInstagram} from './instagram.mjs';import {Biblioteca} from './biblioteca.mjs';import {medirCalidad} from './calidad.mjs';
const puente=process.argv[2];let secuencia=0;
if(puente)process.on('exit',codigo=>fs.writeFileSync(resolve(puente,'terminado.json'),JSON.stringify({codigo})));
async function pedir(exe,args,cwd){const id=++secuencia,ruta=resolve(puente,'respuesta-'+id+'.json');fs.writeFileSync(resolve(puente,'solicitud-'+id+'.json'),JSON.stringify({exe,args,cwd}));const limite=Date.now()+600000;while(!fs.existsSync(ruta)){if(Date.now()>limite)throw Error('El puente FFmpeg no respondió.');await new Promise(r=>setTimeout(r,100));}const d=JSON.parse(fs.readFileSync(ruta,'utf8').replace(/^\uFEFF/,''));if(d.codigo||String(d.error||'').trim())throw Error(d.error||'FFmpeg falló');return d.stdout;}
const correr=puente?(args,o={})=>pedir('ffmpeg',['-hide_banner','-loglevel','error','-y',...args],o.cwd):ejecutarReal;
const sonda=puente?async f=>JSON.parse(await pedir('ffprobe',['-v','error','-show_streams','-show_data','-show_format','-of','json',f])):sondaReal;
const claves=puente?async f=>JSON.parse(await pedir('ffprobe',['-v','error','-select_streams','v:0','-skip_frame','nokey','-show_frames','-show_entries','frame=best_effort_timestamp_time','-of','json',f])).frames.map(f=>Number(f.best_effort_timestamp_time)):fotogramasClave;
const dir=resolve(process.env.CERRITOS_QA_MEDIA_DIR||('.cache/director8-media-'+(puente?basename(puente):Date.now())));fs.mkdirSync(dir,{recursive:true});
const p={fixture_id:'qa-director8',fecha:'2026-11-01',edicion:9,etapa:'Prueba local sin publicar',equipo_local:'Cuervos',equipo_visitante:'3 Leches',estado:'finalizado',es_prueba:true};
const b=new Biblioteca({raiz:resolve(dir,'biblioteca')});b.abrir(p);b.finalizar(p);const t=new Transferencias(b.dir,p.fixture_id,{partido:p});
let entradas=puente?JSON.parse(fs.readFileSync(resolve(puente,'entradas.json'),'utf8')):process.argv.slice(3);
if(!entradas.length){entradas=[];for(const n of [1,2]){const f=resolve(dir,`sintetico-${n}.mp4`);await correr(['-f','lavfi','-i','testsrc2=s=320x180:r=60:d=4','-f','lavfi','-i','sine=sample_rate=44100:duration=4','-c:v','libx264','-preset','fast','-g','30','-keyint_min','30','-sc_threshold','0','-threads','2','-pix_fmt','yuv420p','-video_track_timescale','600','-c:a','aac','-ac','2','-t','4',f]);entradas.push(f);}}
const soloExportar=process.env.CERRITOS_QA_SOLO_EXPORTAR==='1';let informe={fecha:new Date().toISOString(),entradas:[],copia:[],recortes:[],gpu:false,subidas:0};
if(process.env.CERRITOS_QA_SOLO_EXACTO==='1'){
 const fuente=resolve(dir,'limpio.mp4'),k=await claves(fuente),inicio=.1,fin=k[2]+.15;const r=await prepararParte(fuente,resolve(dir,'exacto-nuevo.mp4'),{inicio,fin,exacto:true},{correr,sonda,claves:async()=>k});console.log(JSON.stringify({pedido:fin-inicio,...r},null,2));fs.writeFileSync(resolve('tareas/VALIDACION_DIRECTOR8_EXACTO.json'),JSON.stringify({pedido:fin-inicio,...r},null,2));process.exit(0);
}
if(soloExportar)informe=JSON.parse(fs.readFileSync('tareas/VALIDACION_DIRECTOR8_MEDIA.json','utf8'));
if(!soloExportar){
for(const [i,f] of entradas.slice(0,2).entries()){
 console.log('Importando '+basename(f));const st=fs.statSync(f),ack=await t.importar({nombre:basename(f),bytes:st.size,modificado:st.mtimeMs,periodo:i+1,segmento:1,camara:'iPhone prueba',ultimo_del_periodo:true});let offset=0;
 if(!ack.completo){for await(const bloque of fs.createReadStream(f,{highWaterMark:BLOQUE})){if(offset+ bloque.length<=ack.offset){offset+=bloque.length;continue;}await t.bloque(ack.id,offset,bloque);offset+=bloque.length;}}
 await t.confirmar(ack.id);const a=t.buscar(ack.id),d=await sonda(t.ruta(a));a.info=d;a.duracion=Number(d.streams.find(s=>s.codec_type==='video').duration||d.format.duration);a.calidad=medirCalidad(d);t.guardar();assert.equal(await sha256(f),a.sha256);informe.entradas.push({nombre:basename(f),bytes:st.size,calidad:a.calidad});informe.copia.push({nombre:a.nombre,sha256:a.sha256,bytes:a.bytes});
}
const fuentes=t.lista().sort((a,b)=>a.periodo-b.periodo),preparadas=[];
for(const [i,a] of fuentes.entries()){
 console.log('Recortando '+a.nombre);const k=await claves(t.ruta(a));const hasta=Math.min(k[3]||3,a.duracion);const edicion={inicio:.1,fin:hasta,quitar:i===0&&k[2]? [{inicio:k[1],fin:k[2]}]:[],exacto:false};const out=resolve(dir,`recorte-${i}.mp4`),r=await prepararParte(t.ruta(a),out,edicion,{correr,sonda,claves:async()=>k});preparadas.push(r.archivo);informe.recortes.push(r);
}
console.log('Corte exacto de bordes');const a=fuentes[0],k=await claves(t.ruta(a)),inicio=.1,fin=Math.min((k[2]||1)+.15,a.duracion),exacto=await prepararParte(t.ruta(a),resolve(dir,'exacto.mp4'),{inicio,fin,exacto:true},{correr,sonda,claves:async()=>k});informe.exacto=exacto;assert.ok(exacto.bordes_s<fin-inicio);
const anim=resolve(dir,'animaciones');fs.mkdirSync(anim,{recursive:true});for(const n of ['inicio','final'])await correr(['-f','lavfi','-i','color=c=yellow:s=320x180:r=30:d=0.15','-c:v','libx264','-threads','2','-t','0.15',resolve(anim,n+'.mp4')]);
const png=resolve(dir,'placa-prueba.png');await correr(['-f','lavfi','-i','color=c=black@0.5:s=1920x1080,format=rgba','-frames:v','1',png]);
console.log('Montaje con animaciones y dos placas de prueba');const completo=await editarPartido(preparadas,resolve(dir,'partido.mp4'),{biblioteca:b,periodos:[1,2],animaciones:anim,resumenSegundos:.15,renderizar:async()=>({ok:true,entretiempo:png,final:png}),correr,sonda});assert.equal(completo.metodo,'copia');assert.deepEqual(completo.orden,['animación inicio','tiempo 1','resumen 1T','tiempo 2','resumen final','animación final']);await correr(['-xerror','-i',completo.archivo,'-f','null','-']);informe.partido=completo;
}
// Un clip del búfer sintético se vincula al original real; exportar jamás abre ese búfer.
const a=t.lista().sort((a,b)=>a.periodo-b.periodo)[0];const clip=b.lista().clips.find(c=>c.rotulo==='GOL \u00b7 prueba local')||b.guardar([{ruta:resolve(dir,'recorte-0.mp4'),camara:'iPhone prueba',duracion:.3,fps:60}],{tipo:'gol',periodo:1,duracion:.3,duracionOriginal:.3,incluir:true,rotulo:'GOL · prueba local',seg:10,fps:60});b.actualizar(clip.id,{origen:{camara:'iPhone prueba',id:a.id,inicio:.2}});
informe.exportaciones_revalidadas=new Date().toISOString();informe.instagram=[];for(const formato of ['vertical','cuadrado']){console.log('Exportando '+formato);const r=await exportarInstagram(b,{formato,correr,sonda});assert.ok(r.calidad.exportado.fps>=59.9);assert.equal(r.calidad.exportado.codec,a.calidad.codec);await correr(['-xerror','-i',r.ruta,'-f','null','-']);informe.instagram.push(r);}
console.log('Highlight desde original');informe.highlight=await armarHighlight(b,{correr,sonda,renderizar:async()=>({ok:false,mensaje:'Placas simples solo para esta prueba de medios'})});await correr(['-xerror','-i',informe.highlight.ruta,'-f','null','-']);
fs.writeFileSync(resolve('tareas/VALIDACION_DIRECTOR8_MEDIA.json'),JSON.stringify(informe,null,2));console.log(JSON.stringify(informe,null,2));
