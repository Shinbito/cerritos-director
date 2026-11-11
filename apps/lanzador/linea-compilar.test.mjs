// Compilado sin bugs (Director final): formatos mezclados, color, espacio en disco, doble compilación, video borrado.
// Sin ffmpeg real: correr/sonda falsos. La batería con ffmpeg real está en probar-compilar-real.mjs.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {compilarLinea,firmaUnion,estimarEspacio,adaptarClip,borrarConReintentos} from './linea-media.mjs';import {paramsColor} from './partido-edicion.mjs';
const sondaDe=(v={},a={codec_name:'aac',sample_rate:'48000',channels:2})=>({format:{duration:'20'},streams:[{codec_type:'video',codec_name:'h264',width:1280,height:720,pix_fmt:'yuv420p',r_frame_rate:'30/1',avg_frame_rate:'30/1',color_space:'bt709',time_base:'1/15360',...v},...(a?[{codec_type:'audio',...a}]:[])]});
test('firmaUnion: cambia con resolución, fps, giro, color y audio; no con detalles que no impiden unir',()=>{
 const f=firmaUnion(sondaDe());assert.equal(f,firmaUnion(sondaDe({time_base:'1/90000',r_frame_rate:'30/1',avg_frame_rate:'2997/100'})));
 for(const v of [{width:1920,height:1080},{avg_frame_rate:'60/1'},{codec_name:'hevc'},{color_space:'bt470bg'},{color_primaries:'bt709'},{side_data_list:[{rotation:-90}]},{tags:{rotate:'90'}}])assert.notEqual(firmaUnion(sondaDe(v)),f,JSON.stringify(v));
 assert.notEqual(firmaUnion(sondaDe({},null)),f,'sin audio');assert.notEqual(firmaUnion(sondaDe({},{codec_name:'aac',sample_rate:'44100',channels:2})),f);
 assert.equal(firmaUnion(sondaDe({side_data_list:[{rotation:-90}]})),firmaUnion(sondaDe({side_data_list:[{rotation:270}]})),'-90 = 270');});
test('paramsColor: los colores que el partido no trae van en unknown (la pieza no hereda los de la animación)',()=>{
 assert.equal(paramsColor({color_space:'bt709'}),'setparams=colorspace=bt709:color_primaries=unknown:color_trc=unknown');
 assert.equal(paramsColor({color_space:'bt709',color_primaries:'bt709',color_transfer:'bt709'}),'setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709');
 assert.equal(paramsColor({}),'setparams=colorspace=unknown:color_primaries=unknown:color_trc=unknown');});
const preparar=()=>{const dir=fs.mkdtempSync(resolve(import.meta.dirname,'.prueba-comp-'));const ruta=n=>{const f=resolve(dir,n);fs.writeFileSync(f,Buffer.alloc(1000));return f;};
 return {dir,medios:[{id:'a',ruta:ruta('a.mp4'),nombre:'a.mp4',duracion:20},{id:'b',ruta:ruta('b.mov'),nombre:'b.mov',duracion:20}],salida:resolve(dir,'out','Partido.mp4')};};
const items=[{id:'1',tipo:'clip',medio:'a',nombre:'a',inicio:0,fin:10,max:20},{id:'2',tipo:'clip',medio:'b',nombre:'b',inicio:5,fin:15,max:20}];
test('espacio: sin espacio suficiente avisa ANTES de empezar, con cuánto queda y qué hacer',async()=>{const {dir,medios,salida}=preparar();
 try{let llamadas=0;await assert.rejects(compilarLinea({items,medios,salida,espacioLibre:()=>10*1024**2,sonda:async()=>{llamadas++;return sondaDe();}}),/No hay espacio suficiente.*quedan 10 MB.*Libera espacio/s);assert.equal(llamadas,0);
  assert.ok(estimarEspacio(items,new Map(medios.map(m=>[m.id,m])),'partido')>=200*1024**2);
  // disco lleno a mitad: el error de ffmpeg se traduce
  await assert.rejects(compilarLinea({items,medios,salida,exacto:true,espacioLibre:()=>1e12,sonda:async()=>sondaDe(),preparar:async()=>{throw Error('av_interleaved_write_frame(): No space left on device');}}),/Se llenó el disco.*Libera espacio/s);
  assert.equal(fs.readdirSync(resolve(dir,'out','.cerritos/linea')).filter(x=>x.startsWith('trabajo-')).length,0,'sin carpetas de trabajo');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('doble compilación sobre el mismo archivo: la segunda se rechaza y la primera sigue',async()=>{const {dir,medios,salida}=preparar();
 try{let soltar;const espera=new Promise(r=>soltar=r);const sonda=async()=>sondaDe();
  const unir=async(_e,s)=>{fs.writeFileSync(s,'x');return {archivo:s,duracion:20,duraciones:[10,10]};};
  const prep=async(e,out)=>{await espera;fs.writeFileSync(out,'x');return {archivo:out};};
  const p1=compilarLinea({items,medios,salida,espacioLibre:()=>1e12,sonda,preparar:prep,unir});await new Promise(r=>setTimeout(r,20));
  await assert.rejects(compilarLinea({items,medios,salida,espacioLibre:()=>1e12,sonda,preparar:prep,unir}),/ya se está compilando/);
  soltar();const r=await p1;assert.equal(r.duracion,20);
  // terminada la primera, se puede volver a compilar
  const r2=await compilarLinea({items,medios,salida,espacioLibre:()=>1e12,sonda,preparar:async(e,out)=>{fs.writeFileSync(out,'x');return {archivo:out};},unir});assert.equal(r2.duracion,20);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('video borrado a mitad: mensaje claro con el nombre y qué hacer',async()=>{const {dir,medios,salida}=preparar();
 try{const prep=async(e,out)=>{fs.rmSync(medios[1].ruta);fs.writeFileSync(out,'x');return {archivo:out};};
  await assert.rejects(compilarLinea({items,medios,salida,espacioLibre:()=>1e12,sonda:async()=>sondaDe(),preparar:prep,unir:async()=>({})}),/No encuentro el video b\.mov.*a mitad de la compilación/s);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('formatos mezclados en el partido: el que más dura manda y SOLO el distinto se recomprime (girado, sin audio)',async()=>{const {dir,medios,salida}=preparar();
 try{const llamadas=[];const sonda=async r=>r.endsWith('b.mov')?sondaDe({codec_name:'hevc',side_data_list:[{rotation:-90}]},null):sondaDe();
  const correr=async(args)=>{llamadas.push(args);fs.writeFileSync(args.at(-1),'x');};
  const its=[{...items[0],fin:20},items[1]];
  await compilarLinea({items:its,medios,salida,exacto:false,espacioLibre:()=>1e12,sonda,correr,preparar:async(e,out)=>{llamadas.push(['copia',e]);fs.writeFileSync(out,'x');return {archivo:out};},unir:async(_e,s)=>({archivo:s,duracion:20,duraciones:[20,10]})});
  const copias=llamadas.filter(a=>a[0]==='copia'),adaptado=llamadas.find(a=>a.includes(medios[1].ruta));
  assert.equal(copias.length,1);assert.equal(copias[0][1],medios[0].ruta,'el de más duración va por copia');
  assert.ok(adaptado,'b.mov se recomprime');const vf=adaptado[adaptado.indexOf('-vf')+1];assert.match(vf,/scale=1280:720:force_original_aspect_ratio=decrease/);assert.match(vf,/pad=1280:720/);assert.match(vf,/colorspace=bt709:color_primaries=unknown/);
  assert.ok(adaptado.join(' ').includes('anullsrc'),'sin audio -> silencio');assert.equal(adaptado[adaptado.indexOf('-c:v')+1],'libx264');assert.equal(adaptado[adaptado.indexOf('-ss')+1],'5');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('borrarConReintentos: borra carpetas y no falla si no existen',async()=>{const d=fs.mkdtempSync(resolve(import.meta.dirname,'.prueba-comp-'));fs.writeFileSync(resolve(d,'x'),'1');await borrarConReintentos([d,resolve(d,'no-existe')]);assert.equal(fs.existsSync(d),false);});
test('recorte hasta el final: se ajusta al largo real de la pista de video (audio más largo que el video)',async()=>{const {dir,medios,salida}=preparar();
 try{const sonda=async()=>{const d=sondaDe();d.format.duration='20.0188';d.streams[0].duration='20.0';d.streams[0].start_time='0.0119';return d;};const pedidos=[];
  await compilarLinea({items:[{id:'1',tipo:'clip',medio:'a',nombre:'a',inicio:3,fin:20.0188,max:20.0188},{id:'2',tipo:'clip',medio:'b',nombre:'b',inicio:0,fin:5,max:20}],medios:medios.map(m=>({...m,duracion:20.0188})),salida,espacioLibre:()=>1e12,sonda,
   preparar:async(e,out,ed)=>{pedidos.push(ed);fs.writeFileSync(out,'x');return {archivo:out};},unir:async(_e,s)=>({archivo:s,duracion:22,duraciones:[17,5]})});
  assert.ok(pedidos[0].fin<=20-0.0119+1e-9,'fin '+pedidos[0].fin);assert.equal(pedidos[0].inicio,3);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}});
