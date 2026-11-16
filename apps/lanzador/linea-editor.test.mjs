import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {EditorLinea} from './linea-editor.mjs';
import {crearClip,conTransiciones} from './linea-modelo.mjs';
let ffmpeg=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});}catch{ffmpeg=false;}
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
function entorno(dir){
 const gen=(f,d,s)=>execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i',`testsrc2=s=${s}:r=30:d=${d}`,'-f','lavfi','-i',`sine=f=500:d=${d}`,'-c:v','libx264','-preset','ultrafast','-c:a','aac','-shortest',resolve(dir,f)]);
 gen('GOL 3.mp4',2,'640x360');gen('Jugada 9.mp4',2,'320x180');gen('VAR 12.mp4',2,'320x180');gen('largo.mp4',3,'320x180');
 let highlight=null;
 const b={dir,archivo:n=>resolve(dir,n),highlight:h=>{highlight=h;},lista:()=>({highlight,clips:[{id:'g',tipo:'gol',archivo:'GOL 3.mp4',duracion:2,incluir:true,orden:2,rotulo:'GOL 3'},{id:'j',tipo:'jugada',archivo:'Jugada 9.mp4',duracion:2,incluir:true,orden:1,rotulo:'Jugada 9'},{id:'v',tipo:'var',archivo:'VAR 12.mp4',duracion:2,incluir:true,orden:0}]})};
 const j={b,d:{partido:{fixture_id:7,equipo_local:'Cuervos',equipo_visitante:'3 Leches'},config:{animaciones:resolve(dir,'anim')},youtube:{},highlightYoutube:{},pedidos:{}},t:{lista:()=>[],ruta:()=>null}};
 const subidas=[];
 const completos={trabajos:new Map([['7',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,oauth:{estado:()=>({configurado:true,conectado:true})},planillaDe:async()=>({goles:[]}),
  subidor:{progreso(){},async subir(archivo,meta,estado,{guardar}){const total=fs.statSync(archivo).size;for(let k=1;k<=4;k++){await pausa(30);this.progreso({bytes:Math.round(total*k/4),total});}estado.video={id:'abc',url:'https://youtu.be/abc',privacidad:'unlisted'};guardar();subidas.push(meta);return estado.video;}}};
 return {j,completos,subidas};
}
test('editor: highlight sin VAR, compilar con transiciones y subir con progreso (YouTube simulado)',{skip:!ffmpeg&&'sin ffmpeg',timeout:180000},async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-editor-'));
 try{const {j,completos,subidas}=entorno(dir);const ed=new EditorLinea({completos});
  const e=await ed.estado();assert.deepEqual(e.mediosHighlight.map(m=>m.id),['clip-g','clip-j'],'el VAR no aparece');
  assert.equal(e.piezas.transiciones.length,5);assert.ok(e.piezas.transiciones.every(t=>t.archivo===null&&t.duracion===1),'sin archivos: transición base de 1 s');
  const [g,jj]=e.mediosHighlight;const items=conTransiciones([crearClip(jj,{fin:1.5}),crearClip(g)],1);
  ed.guardar(7,{tipo:'highlight',items});assert.throws(()=>ed.guardar(7,{tipo:'highlight',items:[{...items[0],medio:'clip-v'}]}),/Falta el video/);
  await ed.compilar(7,'highlight');assert.equal(j.compilacion.estado,'trabajando');await ed.ultimo;
  assert.equal(j.compilacion.estado,'listo',j.compilacion.mensaje);assert.equal(j.compilacion.porcentaje,100);
  const h=j.b.lista().highlight;assert.equal(h.estado,'listo');const dur=Number(execFileSync('ffprobe',['-v','error','-show_entries','format=duration','-of','csv=p=0',h.ruta]).toString());assert.ok(Math.abs(dur-4.5)<.2,'duración '+dur);
  const s=ed.subirHighlight(7);assert.equal(s.estado,'subiendo');while(j.progresoHighlight.activo)await pausa(20);
  assert.equal(j.progresoHighlight.estado,'listo');assert.equal(j.progresoHighlight.video.url,'https://youtu.be/abc');assert.match(subidas[0].snippet.title,/Highlight/);
  assert.equal(completos.ocupado,false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('editor: rutas del PC, errores claros, cancelar y videos que no existen',{skip:!ffmpeg&&'sin ffmpeg',timeout:120000},async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-editor-'));
 try{const {j,completos}=entorno(dir);const ed=new EditorLinea({completos});
  const r=await ed.agregarRutas(7,[resolve(dir,'largo.mp4'),resolve(dir,'nada.mov'),resolve(dir,'texto.txt')]);assert.equal(r.agregados.length,1);assert.equal(r.errores.length,2);
  const again=await ed.agregarRutas(7,[resolve(dir,'largo.mp4')]);assert.equal(again.agregados[0],r.agregados[0]);assert.equal(ed.medios(j).length,1,'no se duplica');
  const m=ed.medios(j)[0];assert.ok(Math.abs(m.duracion-3)<.1);
  const foto=await ed.miniatura(7,m.id,1);assert.ok(fs.statSync(foto).size>500);
  assert.throws(()=>ed.archivoVideo(7,'pc-otro'),/desconocido/);
  ed.guardar(7,{tipo:'partido',items:[crearClip(m)]});assert.throws(()=>ed.quitarMedio(7,m.id),/línea de tiempo/);
  await ed.compilar(7,'partido');assert.equal((await ed.compilar(7,'partido')).encolado,true,'la segunda se encola');assert.equal(j.cola,'partido');await ed.cancelar(7);await ed.ultimo;assert.ok(['cancelado','listo'].includes(j.compilacion.estado));
  fs.renameSync(m.ruta,m.ruta+'.movido');await ed.compilar(7,'partido');await ed.ultimo;assert.equal(j.compilacion.estado,'error');assert.match(j.compilacion.mensaje,/No encuentro el video/);
  assert.equal(completos.ocupado,false);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('editor: importar por bloques valida el total y no pisa otro video con el mismo nombre',async()=>{
 const fs=(await import('node:fs')).default,os=(await import('node:os')).default,{resolve}=await import('node:path'),{EditorLinea}=await import('./linea-editor.mjs');
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-bloque-'));
 try{const j={b:{dir},d:{partido:{fixture_id:1},config:{},linea:{medios:[],items:[],opciones:{}}},t:{lista:()=>[]}};
  const ed=new EditorLinea({completos:{trabajos:new Map([['1',j]]),guardar(){}},sonda:async()=>({format:{duration:'5'},streams:[{codec_type:'video',duration:'5'}]})});
  await assert.rejects(ed.bloque(1,'a.mp4',0,NaN,Buffer.from('xx')),/Bloque inválido/,'sin total no se cierra el archivo con el primer bloque');
  const r1=await ed.bloque(1,'a.mp4',0,4,Buffer.from('AAAA'));assert.equal(r1.listo,true);
  const r2=await ed.bloque(1,'a.mp4',0,6,Buffer.from('BBBBBB'));assert.equal(r2.listo,true);assert.notEqual(r2.id,r1.id,'otro video con el mismo nombre');
  const imp=resolve(dir,'.cerritos/linea/importados');assert.deepEqual(fs.readdirSync(imp).sort(),['a (2).mp4','a.mp4']);assert.equal(fs.readFileSync(resolve(imp,'a.mp4'),'utf8'),'AAAA','no se pisó');
  const r3=await ed.bloque(1,'a.mp4',0,4,Buffer.from('AAAA'));assert.equal(r3.id,r1.id,'volver a importar el mismo reusa el que estaba');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('vista liviana: la segunda (p. ej. el 2T) queda en cola y parte sola al terminar la primera, una a la vez',async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-proxy-'));
 try{for(const f of ['1t.mov','2t.mov','3t.mov'])fs.writeFileSync(resolve(dir,f),'x');
  const medios=['1t','2t','3t'].map(n=>({id:'pc-'+n,ruta:resolve(dir,n+'.mov'),nombre:n+'.mov',duracion:2700,origen:'pc'}));
  const j={b:{dir,lista:()=>({clips:[]})},d:{partido:{fixture_id:5},config:{},linea:{medios,items:[],opciones:{}}},t:{lista:()=>[]}};
  const fin={},activos=new Set(),maxActivos=[];const proxy=(e,s,{alAvance})=>new Promise((ok,no)=>{activos.add(e);maxActivos.push(activos.size);alAvance(.5);fin[e]={ok:()=>{fs.mkdirSync(resolve(s,'..'),{recursive:true});fs.writeFileSync(s,'p');activos.delete(e);ok();},no:m=>{activos.delete(e);no(Error(m));}};});
  const ed=new EditorLinea({completos:{trabajos:new Map([['5',j]]),guardar(){}},proxy});
  assert.equal(ed.pedirProxy(5,'pc-1t').estado,'trabajando');
  assert.equal(ed.pedirProxy(5,'pc-2t').estado,'en_cola','antes se rechazaba con «espera que termine»');assert.equal(ed.pedirProxy(5,'pc-3t').estado,'en_cola');
  assert.equal(ed.pedirProxy(5,'pc-2t').estado,'en_cola','pedirla de nuevo no la duplica');
  assert.deepEqual(Object.fromEntries(Object.entries(ed.proxys(5)).map(([k,v])=>[k,v.estado])),{'pc-1t':'trabajando','pc-2t':'en_cola','pc-3t':'en_cola'});
  assert.equal(ed.proxys(5)['pc-1t'].porcentaje,50);
  fin[medios[0].ruta].ok();await pausa(20);assert.equal(ed.proxys(5)['pc-1t'].estado,'listo');assert.equal(ed.proxys(5)['pc-2t'].estado,'trabajando','la siguiente partió sola');
  fin[medios[1].ruta].no('disco lleno');await pausa(20);assert.equal(ed.proxys(5)['pc-2t'].estado,'error');assert.equal(ed.proxys(5)['pc-3t'].estado,'trabajando','un error no frena la cola');
  fin[medios[2].ruta].ok();await pausa(20);assert.equal(ed.proxys(5)['pc-3t'].estado,'listo');
  assert.equal(Math.max(...maxActivos),1,'nunca dos a la vez');assert.equal(ed.archivoVideo(5,'pc-3t',true).includes('proxy'),true,'la vista previa usa la liviana');assert.equal(ed.archivoVideo(5,'pc-3t',false),medios[2].ruta,'el original sigue para compilar');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
