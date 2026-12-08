import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve,basename} from 'node:path';import {execFileSync} from 'node:child_process';
import {EditorLinea,validarMarcas} from './linea-editor.mjs';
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
test('marcas highlight: validarMarcas limpia, pone id y rechaza lo inválido',()=>{
 const r=validarMarcas([{medio:'pc-1',tv:12.34,protagonista:'local'},{medio:'pc-1',tv:30,protagonista:'ambos',nombre:'  Golazo  '},{id:'fija',medio:'pc-2',tv:0,protagonista:'visita'}]);
 assert.equal(r.length,3);assert.ok(r[0].id,'genera id si falta');assert.equal(r[0].tv,12.3,'redondea tv a un decimal');assert.equal(r[1].nombre,'Golazo','recorta el nombre');assert.equal(r[2].id,'fija','conserva el id dado');
 assert.throws(()=>validarMarcas([{medio:'pc-1',tv:1,protagonista:'arbitro'}]),/protagonista/i);
 assert.throws(()=>validarMarcas([{medio:'pc-1',tv:-1,protagonista:'local'}]),/tiempo|tv/i);
 assert.throws(()=>validarMarcas([{medio:'',tv:1,protagonista:'local'}]),/video|medio/i);
 assert.throws(()=>validarMarcas('x'),/lista/i);
 assert.throws(()=>validarMarcas(Array.from({length:201},()=>({medio:'pc-1',tv:1,protagonista:'local'}))),/máximo|200/i);
});
test('editor: guardarMarcas guarda en d.linea.marcasHighlight y estado las devuelve',async()=>{
 const j={b:{dir:'',lista:()=>({highlight:null,clips:[]})},d:{partido:{fixture_id:9,equipo_local:'A',equipo_visitante:'B'},config:{},linea:{medios:[],items:[],opciones:{}},lineaHighlight:{items:[],opciones:{}},youtube:{},highlightYoutube:{}},t:{lista:()=>[]}};
 let guardados=0;const ed=new EditorLinea({completos:{trabajos:new Map([['9',j]]),abrir:()=>j,guardar(){guardados++;},actual:null,ocupado:false,oauth:{estado:()=>({configurado:false,conectado:false})}}});
 const r=ed.guardarMarcas(9,{marcasHighlight:[{medio:'pc-1',tv:12,protagonista:'local'},{medio:'pc-1',tv:40,protagonista:'ambos'}]});
 assert.equal(r.ok,true);assert.equal(r.marcasHighlight.length,2);assert.ok(guardados>0,'persiste con completos.guardar');
 assert.equal(j.d.linea.marcasHighlight.length,2,'quedan en d.linea.marcasHighlight');
 const e=await ed.estado(9);assert.equal(e.linea.marcasHighlight.length,2,'estado incluye las marcas');
 assert.equal(ed.guardarMarcas(9,{marcasHighlight:[]}).marcasHighlight.length,0,'borrar todas = guardar lista vacía');
 assert.deepEqual((await ed.estado(9)).linea.marcasHighlight,[]);
});
test('editor: «Armar highlight de <equipo>» compila sólo los clips del equipo (y «ambos») a un archivo propio, sin tocar el highlight completo',async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-equipo-'));
 try{for(const f of ['a.mp4','b.mp4','c.mp4'])fs.writeFileSync(resolve(dir,f),'x');
  // Línea del highlight ya armada: 3 clips con protagonista (a=local, b=visita, c=ambos) y transiciones.
  const mk=(id,prot)=>{const cl=crearClip({id:'clip-'+id,duracion:30,nombre:id});cl.protagonista=prot;return cl;};
  const hitems=conTransiciones([mk('a','local'),mk('b','visita'),mk('c','ambos')],1);const hitemsCopia=JSON.parse(JSON.stringify(hitems));
  let hl=null;const b={dir,archivo:n=>resolve(dir,n),highlight:h=>{hl=h;},lista:()=>({highlight:hl,clips:[
   {id:'a',tipo:'gol',archivo:'a.mp4',duracion:30,incluir:true,orden:0,rotulo:'A'},
   {id:'b',tipo:'gol',archivo:'b.mp4',duracion:30,incluir:true,orden:1,rotulo:'B'},
   {id:'c',tipo:'jugada',archivo:'c.mp4',duracion:30,incluir:true,orden:2,rotulo:'C'}]})};
  const j={b,d:{partido:{fixture_id:7,equipo_local:'Cuervos',equipo_visitante:'3 Leches'},config:{animaciones:resolve(dir,'sin-anim')},
   linea:{medios:[],items:[],opciones:{}},lineaHighlight:{items:hitems,opciones:{}},youtube:{},highlightYoutube:{},pedidos:{}},t:{lista:()=>[]}};
  const captura=[];const compilarFn=async({items,salida,modo})=>{captura.push({modo,salida:basename(salida),clips:items.filter(i=>i.tipo==='clip').map(i=>i.medio)});return {duracion:5,duraciones:[],marcas:[],calidad:null};};
  const ed=new EditorLinea({completos:{trabajos:new Map([['7',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,actual:null,oauth:{estado:()=>({configurado:false,conectado:false})}},compilarFn});
  await ed.compilarHighlightEquipo(7,{equipo:'local'});await ed.ultimo;
  assert.equal(j.compilacion.estado,'listo',j.compilacion.mensaje);assert.equal(captura.length,1);
  assert.equal(captura[0].modo,'highlight');assert.deepEqual(captura[0].clips,['clip-a','clip-c'],'local = su clip + el de «ambos»');
  assert.equal(captura[0].salida,'Highlight Cuervos.mp4');assert.equal(j.compilacion.archivo,'Highlight Cuervos.mp4');
  assert.equal(hl,null,'no marca el highlight completo (j.b.highlight)');
  assert.deepEqual(j.d.lineaHighlight.items,hitemsCopia,'no cambia d.lineaHighlight guardado');
  // Visita: su clip + el de «ambos», a otro archivo.
  await ed.compilarHighlightEquipo(7,{equipo:'visita'});await ed.ultimo;
  assert.deepEqual(captura[1].clips,['clip-b','clip-c']);assert.equal(captura[1].salida,'Highlight 3 Leches.mp4');
  // Sin clips del equipo: error claro (y no compila).
  j.d.lineaHighlight.items=conTransiciones([mk('a','local')],1);
  await assert.rejects(ed.compilarHighlightEquipo(7,{equipo:'visita'}),/No hay clips de 3 Leches/);
  await assert.rejects(ed.compilarHighlightEquipo(7,{equipo:'ambos'}),/local o visita|local.*visita/i);
  assert.equal(captura.length,2,'los casos de error no llaman a compilar');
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
