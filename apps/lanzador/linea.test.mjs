import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {posiciones,duracionTotal,duracionItem,itemEn,crearClip,mover,moverVarios,recortar,dividir,borrar,conAnimaciones,insertarEntretiempo,periodos,conTransiciones,validarLinea,Historial,Progreso,velocidadSubida,limite2T,reloj} from './linea-modelo.mjs';
import {planHighlight} from './media.mjs';
const A={id:'a',nombre:'IMG_1720 - 1T.MOV',duracion:1500,periodo:1},B={id:'b',nombre:'IMG_1721 - 2T.MOV',duracion:1400,periodo:2},C={id:'c',nombre:'IMG_1722.MOV',duracion:60};
const base=()=>[crearClip(A),crearClip(B)];
test('línea: posiciones, duración total e item bajo el cabezal',()=>{const l=base();const p=posiciones(l);assert.deepEqual(p.map(x=>[x.t0,x.t1]),[[0,1500],[1500,2900]]);assert.equal(duracionTotal(l),2900);const e=itemEn(l,1600);assert.equal(e.item.medio,'b');assert.equal(e.local,100);assert.equal(itemEn(l,99999).indice,1);assert.equal(itemEn([],3),null);});
test('línea: reordenar arrastrando conserva los clips',()=>{const l=[...base(),crearClip(C)];const m=mover(l,2,0);assert.deepEqual(m.map(x=>x.medio),['c','a','b']);assert.deepEqual(mover(l,0,9).map(x=>x.medio),['b','c','a']);assert.equal(mover(l,7,0),l);});
test('línea: recortar bordes respeta el video y el largo mínimo',()=>{const l=base(),id=l[0].id;let r=recortar(l,id,{inicio:-50});assert.equal(r[0].inicio,0);r=recortar(l,id,{fin:99999});assert.equal(r[0].fin,1500);r=recortar(l,id,{inicio:1600});assert.ok(r[0].fin-r[0].inicio>=0.1-1e-9);r=recortar(l,id,{inicio:30,fin:600});assert.deepEqual([r[0].inicio,r[0].fin],[30,600]);assert.equal(duracionTotal(r),570+1400);});
test('línea: dividir en el cabezal y borrar',()=>{const l=base();const d=dividir(l,700);assert.equal(d.length,3);assert.deepEqual([d[0].inicio,d[0].fin,d[1].inicio,d[1].fin],[0,700,700,1500]);assert.notEqual(d[0].id,d[1].id);assert.equal(duracionTotal(d),2900);assert.equal(dividir(l,0.02),l);assert.equal(borrar(d,d[1].id).length,2);});
test('animaciones: inicial y final solas, opcionales, sin duplicar',()=>{let l=conAnimaciones(base(),{inicio:{duracion:5},final:{duracion:6}});assert.equal(l[0].animacion,'inicio');assert.equal(l.at(-1).animacion,'final');const id=l[0].id;l=conAnimaciones(l,{inicio:{duracion:5},final:{duracion:6}});assert.equal(l.length,4);assert.equal(l[0].id,id);l=conAnimaciones(l,{inicio:null,final:{duracion:6}});assert.equal(l[0].tipo,'clip');assert.equal(l.length,3);});
test('entretiempo: entre 1T y 2T si se detectan; si no, en el cabezal (dividiendo); uno solo',()=>{let l=conAnimaciones(base(),{inicio:{duracion:5},final:{duracion:5}});assert.equal(limite2T(l),2);l=insertarEntretiempo(l,10,4);assert.deepEqual(l.map(x=>x.animacion||x.medio),['inicio','a','entretiempo','b','final']);
 const sinPeriodo=[crearClip(C),crearClip({...C,id:'d',nombre:'IMG_9.MOV'})];let m=insertarEntretiempo(sinPeriodo,30,4);assert.deepEqual(m.map(x=>x.animacion||x.medio),['c','entretiempo','c','d']);assert.equal(duracionTotal(m),124);
 m=insertarEntretiempo(m,120,4,{detectar:false});assert.equal(m.filter(x=>x.animacion==='entretiempo').length,1);assert.equal(m.at(-1).animacion,'entretiempo');
 const p=periodos(insertarEntretiempo(sinPeriodo,60,4));assert.deepEqual(Object.values(p),[1,2]);
 const conFinal=conAnimaciones(sinPeriodo,{inicio:{duracion:2},final:{duracion:2}});const f=insertarEntretiempo(conFinal,999,4);assert.equal(f.at(-1).animacion,'final');assert.equal(f.at(-2).animacion,'entretiempo');});
test('highlight: transición entre cada clip alternando 1,2,3,4,5,1',()=>{const clips=Array.from({length:7},(_,i)=>crearClip({id:'m'+i,nombre:'J'+i,duracion:10}));let l=conTransiciones(clips,1);const t=l.filter(x=>x.tipo==='transicion');assert.equal(t.length,6);assert.deepEqual(t.map(x=>x.numero),[1,2,3,4,5,1]);assert.equal(l[1].tipo,'transicion');l=conTransiciones(mover(l,0,8),n=>n);assert.equal(l.filter(x=>x.tipo==='transicion').length,6);assert.equal(l.find(x=>x.numero===3).fin,3);assert.equal(conTransiciones([clips[0]],1).length,1);});
test('validar: rechaza medios ausentes, recortes fuera y dos entretiempos',()=>{const l=base();assert.equal(validarLinea(l,[A,B]).length,2);assert.throws(()=>validarLinea(l,[A]),/Falta el video/);assert.throws(()=>validarLinea([{...l[0],fin:1600}],[A]),/pasa del final/);const e=insertarEntretiempo(l,0,4);assert.throws(()=>validarLinea([...e,{...e[1],id:'x'}],[A,B]),/más de una/);assert.throws(()=>validarLinea([{...l[0]},{...l[0]}],[A]),/inválido/);});
test('validar: preserva y limita velocidad, volumen_db y protagonista por clip',()=>{const base={...crearClip(A)};
 const v=validarLinea([{...base,velocidad:0.5,volumen_db:-6,protagonista:'local'}],[A])[0];
 assert.equal(v.velocidad,0.5);assert.equal(v.volumen_db,-6);assert.equal(v.protagonista,'local');
 const def=validarLinea([{...base,velocidad:1,volumen_db:0,protagonista:'nadie'}],[A])[0];
 assert.ok(!('velocidad' in def)&&!('volumen_db' in def)&&!('protagonista' in def),'los valores por defecto se omiten');
 const lim=validarLinea([{...base,velocidad:99,volumen_db:999,protagonista:'ambos'}],[A])[0];
 assert.equal(lim.velocidad,4);assert.equal(lim.volumen_db,30);assert.equal(lim.protagonista,'ambos');
 assert.equal(validarLinea([{...base,velocidad:0.01}],[A])[0].velocidad,0.25);});
test('velocidad: la duración en la línea y itemEn escalan con la velocidad del clip',()=>{
 assert.equal(duracionItem(crearClip(C)),60);
 assert.equal(duracionItem({...crearClip(C),velocidad:0.5}),120);
 assert.equal(duracionItem({...crearClip(C),velocidad:2}),30);
 const l=[{...crearClip(C),velocidad:2}];assert.equal(duracionTotal(l),30);
 assert.equal(itemEn(l,15).local,30);});
test('deshacer / rehacer',()=>{const h=new Historial([]);const l1=base(),l2=dividir(l1,10);h.hacer(l1);h.hacer(l2);assert.equal(h.actual,l2);assert.equal(h.deshacer(),l1);assert.equal(h.deshacer().length,0);assert.equal(h.deshacer(),null);assert.equal(h.rehacer(),l1);assert.ok(h.puedeRehacer);h.hacer(base());assert.ok(!h.puedeRehacer);assert.equal(h.hacer(h.actual),false);});
test('progreso: porcentaje por pesos, etapa y tiempo restante',()=>{let ahora=0;const p=new Progreso([{etapa:'preparando',nombre:'a',peso:1},{etapa:'uniendo',nombre:'b',peso:3},{etapa:'animaciones',nombre:'c',peso:6}],{ahora:()=>ahora});let e=p.avance(0,1);assert.equal(e.porcentaje,10);ahora=10000;e=p.avance(1,.5);assert.equal(e.porcentaje,25);assert.equal(e.etapa,'uniendo');assert.equal(e.restante,30);e=p.avance(0,0);assert.equal(e.porcentaje,25,'no retrocede');e=p.avance(2,1);assert.equal(e.porcentaje,100);assert.equal(e.paso,3);});
test('subida: MB, velocidad y tiempo restante',()=>{const M=1048576;const v=velocidadSubida([{bytes:0,t:0},{bytes:10*M,t:5000},{bytes:20*M,t:10000}],100*M);assert.equal(v.mb,20);assert.equal(v.total_mb,100);assert.equal(v.mb_s,2);assert.equal(v.restante,40);assert.equal(v.porcentaje,20);assert.equal(velocidadSubida([],5).restante,null);assert.equal(reloj(3725),'1:02:05');});
test('highlight sin VAR aunque esté marcado incluir',()=>{const p=planHighlight([{id:'1',tipo:'gol',incluir:true,orden:2},{id:'2',tipo:'var',incluir:true,orden:1},{id:'3',tipo:'jugada',incluir:false,orden:3}]);assert.deepEqual(p.map(c=>c.id),['1']);});
let ffmpeg=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});}catch{ffmpeg=false;}
test('compilar partido y highlight con ffmpeg real (CPU, medios sintéticos)',{skip:!ffmpeg&&'sin ffmpeg',timeout:180000},async()=>{
 const {compilarLinea}=await import('./linea-media.mjs');const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-linea-'));
 try{const gen=(f,d,extra=[])=>execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i',`testsrc2=s=320x180:r=30:d=${d}`,'-f','lavfi','-i',`sine=f=440:d=${d}`,...extra,'-c:v','libx264','-preset','ultrafast','-g','15','-c:a','aac','-shortest',resolve(dir,f)]);
  gen('1t.mp4',4);gen('2t.mp4',3);fs.mkdirSync(resolve(dir,'anim'));execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','color=c=blue:s=640x360:r=25:d=1','-c:v','libx264',resolve(dir,'anim/inicio.mp4')]);
  const medios=[{id:'a',ruta:resolve(dir,'1t.mp4'),nombre:'1T',duracion:4,periodo:1},{id:'b',ruta:resolve(dir,'2t.mp4'),nombre:'2T',duracion:3,periodo:2}];
  let items=insertarEntretiempo(conAnimaciones([crearClip(medios[0],{inicio:1,fin:4}),crearClip(medios[1])],{inicio:{duracion:1}}),0,1.5);
  const avances=[];const r=await compilarLinea({items,medios,salida:resolve(dir,'p.mp4'),animaciones:resolve(dir,'anim'),alProgreso:p=>avances.push(p.porcentaje)});
  assert.ok(Math.abs(r.duracion-8.5)<.35,'duración '+r.duracion);assert.deepEqual(r.marcas.map(m=>m.tipo),['animacion','clip','animacion','clip']);assert.equal(avances.at(-1),100);assert.ok(avances.every((x,i)=>!i||x>=avances[i-1]),'el progreso no retrocede');
  const h=conTransiciones([crearClip(medios[0],{inicio:0,fin:1}),crearClip(medios[1],{inicio:1,fin:2})],.5);const r2=await compilarLinea({items:h,medios,salida:resolve(dir,'h.mp4'),modo:'highlight',animaciones:resolve(dir,'anim')});
  assert.ok(Math.abs(r2.duracion-2.5)<.2,'highlight '+r2.duracion);
  const ctl=new AbortController();const p=compilarLinea({items,medios,salida:resolve(dir,'c.mp4'),animaciones:resolve(dir,'anim'),signal:ctl.signal});ctl.abort();await assert.rejects(p);assert.ok(!fs.existsSync(resolve(dir,'c.mp4')));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('highlight: clips del iPhone con color bt470bg y transiciones se unen (error "formatos distintos")',{skip:!ffmpeg&&'sin ffmpeg',timeout:180000},async()=>{
 const {compilarLinea}=await import('./linea-media.mjs');const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-color-'));
 try{const gen=f=>execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=s=1920x1080:r=60:d=2','-f','lavfi','-i','sine=f=440:d=2','-c:v','libx264','-preset','ultrafast','-colorspace','bt470bg','-color_primaries','bt470bg','-color_trc','smpte170m','-c:a','aac','-ar','48000','-ac','2','-shortest',resolve(dir,f)]);
  gen('a.mp4');gen('b.mp4');fs.mkdirSync(resolve(dir,'anim'));
  const medios=[{id:'a',ruta:resolve(dir,'a.mp4'),nombre:'Gol 1',duracion:2},{id:'b',ruta:resolve(dir,'b.mp4'),nombre:'Gol 2',duracion:2}];
  const h=conTransiciones([crearClip(medios[0],{inicio:0,fin:1}),crearClip(medios[1],{inicio:0,fin:1})],.5);
  const r=await compilarLinea({items:h,medios,salida:resolve(dir,'h.mp4'),modo:'highlight',animaciones:resolve(dir,'anim')});
  assert.ok(Math.abs(r.duracion-2.5)<.2,'highlight '+r.duracion);
  const v=JSON.parse(execFileSync('ffprobe',['-v','error','-select_streams','v:0','-show_entries','stream=color_space,color_primaries,color_transfer','-of','json',resolve(dir,'h.mp4')])).streams[0];
  assert.equal(v.color_space,'bt709');assert.equal(v.color_primaries,'bt709');assert.equal(v.color_transfer,'bt709');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('highlight: un clip con velocidad 2× dura la mitad (duracionItem = fuente/2) al compilar la línea',{skip:!ffmpeg&&'sin ffmpeg',timeout:180000},async()=>{
 const {compilarLinea}=await import('./linea-media.mjs');const {sondear}=await import('./media.mjs');const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-vel-comp-'));
 try{execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=s=320x180:r=30:d=4','-f','lavfi','-i','sine=f=440:d=4','-c:v','libx264','-preset','ultrafast','-g','15','-c:a','aac','-shortest',resolve(dir,'v.mp4')]);
  // El medio del highlight expone velocidad=2 (como mediosHighlight con un clip de biblioteca editado): crearClip la hereda.
  const medios=[{id:'v',ruta:resolve(dir,'v.mp4'),nombre:'Jugada',duracion:4,velocidad:2}];
  const it=crearClip(medios[0],{inicio:0,fin:4});assert.equal(it.velocidad,2);assert.equal(duracionItem(it),2);
  const r=await compilarLinea({items:[it],medios,salida:resolve(dir,'h.mp4'),modo:'highlight',animaciones:resolve(dir,'anim')});
  assert.ok(Math.abs(r.duracion-2)<.25,'duración acelerada '+r.duracion);
  const d=await sondear(resolve(dir,'h.mp4'));assert.ok(Math.abs(d.duracion-2)<.25,'sondear '+d.duracion);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('selección múltiple: arrastrar mueve todos los seleccionados como un bloque, sin huecos ni solapes',()=>{
 const M=n=>({id:'m'+n,nombre:'V'+n,duracion:10+n}),l=[0,1,2,3,4].map(n=>({...crearClip(M(n)),id:'c'+n})),orden=x=>x.map(it=>it.id);
 // Selección no contigua (c1 y c3) llevada al inicio, al final y entre medio: conservan su orden.
 assert.deepEqual(orden(moverVarios(l,['c3','c1'],0)),['c1','c3','c0','c2','c4']);
 assert.deepEqual(orden(moverVarios(l,['c1','c3'],5)),['c0','c2','c4','c1','c3']);
 assert.deepEqual(orden(moverVarios(l,['c0','c1'],4)),['c2','c3','c0','c1','c4'],'destino después del grupo');
 assert.deepEqual(orden(moverVarios(l,['c1','c3'],3)),['c0','c2','c1','c3','c4'],'destino dentro del grupo');
 assert.equal(moverVarios(l,['c1','c2'],2),l,'soltar en el mismo lugar no cambia nada (no ensucia el historial)');
 assert.equal(moverVarios(l,[],0),l);assert.equal(moverVarios(l,['nada'],0),l);
 // Misma duración total y posiciones contiguas: el bloque se pega en un corte.
 const m=moverVarios(l,['c1','c3'],0),p=posiciones(m);assert.equal(duracionTotal(m),duracionTotal(l));
 assert.ok(p.every((x,i)=>!i||x.t0===p[i-1].t1),'sin huecos ni solapes');
 // Los fijos (animación inicial/final del partido) y las transiciones no se arrastran.
 const conAnim=conAnimaciones(l,{inicio:{duracion:3},final:{duracion:3}}),fijo=it=>it.tipo==='animacion'&&it.animacion!=='entretiempo';
 const ini=conAnim[0].id,r=moverVarios(conAnim,[ini,'c4'],1,{fijo});assert.equal(r[0].id,ini,'la animación inicial queda al inicio');assert.deepEqual(orden(r).slice(1,3),['c4','c0']);
 // Highlight: las transiciones se rehacen solas entre los clips en su nuevo orden.
 const h=conTransiciones(l.slice(0,3),1),hm=conTransiciones(moverVarios(h,['c2','tr-c0'],0),1);
 assert.deepEqual(hm.map(it=>it.tipo==='transicion'?'T':it.id),['c2','T','c0','T','c1']);
});

test('corte exacto HEVC en el editor: los bordes van con x265 «faster» (las exportaciones siguen en «slow») y el corte queda exacto',{skip:!ffmpeg&&'sin ffmpeg',timeout:180000},async()=>{
 const {prepararParte}=await import('./partes-media.mjs');const {ejecutar}=await import('./media.mjs');const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-hevc-'));
 try{const v=resolve(dir,'h.mp4');execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=s=320x180:r=30:d=4','-f','lavfi','-i','sine=f=440:d=4','-c:v','libx265','-preset','ultrafast','-x265-params','keyint=30:min-keyint=30:log-level=error','-pix_fmt','yuv420p','-tag:v','hvc1','-c:a','aac','-shortest',v]);
  const corte=async(bordesRapidos,n)=>{const presets=[];const correr=(args,o)=>{const i=args.indexOf('-preset');if(i>=0)presets.push(args[i+1]);return ejecutar(args,o);};
   const r=await prepararParte(v,resolve(dir,`s${n}.mp4`),{inicio:.5,fin:3.3,exacto:true},{correr,bordesRapidos});return {r,presets};};
  const rapido=await corte(true,1),normal=await corte(false,2);
  assert.ok(rapido.presets.length>=2&&rapido.presets.every(p=>p==='faster'),'bordes rápidos: '+rapido.presets);
  assert.ok(normal.presets.length>=2&&normal.presets.every(p=>p==='slow'),'sin la opción sigue «slow»: '+normal.presets);
  for(const {r} of [rapido,normal]){assert.equal(r.metodo,'bordes exactos');assert.ok(Math.abs(r.duracion-2.8)<.1,'duración '+r.duracion);}
  // compilarLinea (editor) pide los bordes rápidos.
  const {compilarLinea}=await import('./linea-media.mjs');let opciones=null;
  await compilarLinea({items:[crearClip({id:'h',nombre:'h',duracion:4},{inicio:.5,fin:3.3})],medios:[{id:'h',ruta:v,nombre:'h',duracion:4}],salida:resolve(dir,'p.mp4'),exacto:true,animaciones:resolve(dir,'sin-anim'),
   preparar:async(e,s,ed,o)=>{opciones=o;fs.copyFileSync(rapido.r.archivo,s);return {archivo:s,duracion:2.8};}}).catch(()=>{});
  assert.equal(opciones?.bordesRapidos,true);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
