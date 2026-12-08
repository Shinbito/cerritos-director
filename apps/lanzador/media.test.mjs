import {fuentesClip} from './angulos.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';import {argsPreparar,argsRecorte,planHighlight,armarHighlight,filtrosEdicion,cadenaAtempo} from './media.mjs';import {argsBuffer} from './var.mjs';import {Biblioteca} from './biblioteca.mjs';
test('buffer conserva cuadros originales; lenta solo en el remate sin interpolar',()=>{const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-args-'));try{const b=argsBuffer(8090,dir,60).join(' ');assert.ok(!b.includes('fps=30'));assert.ok(b.includes('passthrough'));const a=argsPreparar('a.mp4','b.mp4',{duracion:15,lenta:true,fps:60}).join(' ');assert.ok(a.includes('trim=start=10'));assert.ok(a.includes('setpts=2*'));assert.ok(!a.includes('minterpolate'));assert.throws(()=>argsRecorte('a','b',5,2));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
test('filtros de edición: cadena de atempo, volumen en dB y copia sin cambios',()=>{
 // Cadena de atempo: cada factor dentro de 0.5–2.0 y su producto = la velocidad pedida.
 assert.deepEqual(cadenaAtempo(0.25),[0.5,0.5]);
 assert.deepEqual(cadenaAtempo(0.5),[0.5]);
 assert.deepEqual(cadenaAtempo(1),[]);
 assert.deepEqual(cadenaAtempo(2),[2]);
 assert.deepEqual(cadenaAtempo(4),[2,2]);
 // Volumen en dB (+ y −); sin cambio de velocidad => sin filtro de video.
 assert.equal(filtrosEdicion({velocidad:1,volumen_db:6}).vf,null);
 assert.equal(filtrosEdicion({velocidad:1,volumen_db:6}).af,'volume=6dB');
 assert.equal(filtrosEdicion({velocidad:1,volumen_db:-6}).af,'volume=-6dB');
 // Velocidad + volumen juntos: setpts en video, atempo encadenado + volume en audio.
 const f=filtrosEdicion({velocidad:0.25,volumen_db:-3});
 assert.equal(f.vf,'setpts=PTS/0.25');assert.equal(f.af,'atempo=0.5,atempo=0.5,volume=-3dB');
 assert.equal(filtrosEdicion({velocidad:4,volumen_db:0}).af,'atempo=2,atempo=2');
 // velocidad 1 y 0 dB => sin filtros.
 assert.equal(filtrosEdicion({velocidad:1,volumen_db:0}).vf,null);
 assert.equal(filtrosEdicion({velocidad:1,volumen_db:0}).af,null);
 // El recorte es SIMPLE (mudo, por copia) e IGUAL siempre: YA NO hornea velocidad/volumen (los ignora si se los pasan).
 const simple=argsRecorte('a.mp4','b.mp4',2,8);
 assert.ok(simple.includes('-an')&&!simple.join(' ').includes('setpts')&&!simple.join(' ').includes('atempo')&&!simple.join(' ').includes('volume='));
 assert.deepEqual(argsRecorte('a.mp4','b.mp4',2,8,{velocidad:2,volumen_db:6}),simple);
});
test('argsPreparar aplica la velocidad (setpts) y el volumen (atempo+volume) del clip, sin romper el caso normal',()=>{
 // Clip normal (velocidad 1, 0 dB): el filtro de siempre, sin atempo ni volume.
 const normal=argsPreparar('a.mp4','b.mp4',{duracion:6,audio:'original'}).join(' ');
 assert.ok(normal.includes('setpts=1*(PTS-STARTPTS)')&&!normal.includes('atempo')&&!normal.includes('volume='));
 // Acelerado 2× con +6 dB: setpts dividido por la velocidad (0.5×PTS), atempo=2 y volume=6dB en el audio.
 const rapido=argsPreparar('a.mp4','b.mp4',{duracion:6,audio:'original',velocidad:2,volumen_db:6}).join(' ');
 assert.ok(rapido.includes('setpts=0.5*(PTS-STARTPTS)')&&rapido.includes('atempo=2')&&rapido.includes('volume=6dB'));
 // Cámara lenta 0.25×: cadena de atempo encadenada (0.5,0.5) y setpts ×4.
 const lento=argsPreparar('a.mp4','b.mp4',{duracion:6,audio:'original',velocidad:0.25}).join(' ');
 assert.ok(lento.includes('setpts=4*(PTS-STARTPTS)')&&lento.includes('atempo=0.5,atempo=0.5'));
});
test('highlight respeta inclusion, orden, recortes confirmados y lista concat',async()=>{const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-highlight-'));try{const src=join(dir,'s.mp4');fs.writeFileSync(src,'sintetico');const b=new Biblioteca({raiz:join(dir,'clips')});b.abrir({fixture_id:8,equipo_local:'Local',equipo_visitante:'Visita',goles_local:2,goles_visitante:1});const a=b.guardar([{ruta:src,camara:'1'}],{tipo:'gol',duracion:2,seg:20,rotulo:'GOL de Ana',fps:60}),c=b.guardar([{ruta:src,camara:'2'}],{tipo:'jugada',duracion:2,seg:10});b.guardar([{ruta:src,camara:'2'}],{tipo:'var',duracion:2});b.actualizar(c.id,{lenta:true});assert.deepEqual(planHighlight(b.lista().clips).map(c=>c.id),[c.id,a.id]);const llamadas=[];const r=await armarHighlight(b,{resolverFuentes:(b,c)=>fuentesClip(c),sonda:async()=>({streams:[{codec_type:'video',codec_name:'h264',width:1920,height:1080,r_frame_rate:'60/1'}]}),renderizar:async()=>({ok:false,mensaje:'prueba'}),correr:async(args)=>{llamadas.push(args);fs.writeFileSync(args.at(-1),'mp4');}});assert.equal(r.clips,2);assert.equal(r.fps,60);assert.equal(llamadas.length,5);assert.ok(fs.readFileSync(join(b.dir,'.cerritos/concat.txt'),'utf8').includes(c.id));assert.ok(!fs.readFileSync(join(b.dir,'.cerritos/concat.txt'),'utf8').includes('undefined'));assert.equal(b.lista().highlight.estado,'listo');}finally{fs.rmSync(dir,{recursive:true,force:true});}});
