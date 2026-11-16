// Mesa de trabajo del editor (pedido del usuario: como el Media Pool de DaVinci).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve,basename} from 'node:path';
import {MesaTrabajo,idMedio} from './mesa-trabajo.mjs';import {EditorLinea} from './linea-editor.mjs';
const conTmp=async fn=>{const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-mesa-'));const editores=[];try{await fn(dir,editores);}finally{for(const e of editores)e.cerrar();fs.rmSync(dir,{recursive:true,force:true});}};

test('mesa: los videos quedan guardados en disco y siguen al reiniciar; muestra si el archivo ya no existe',()=>conTmp(async dir=>{
 const archivo=resolve(dir,'local','mesa-trabajo.json'),v1=resolve(dir,'IMG_1.MOV'),v2=resolve(dir,'sub','IMG_2.mp4');fs.mkdirSync(resolve(dir,'sub'));fs.writeFileSync(v1,'a');fs.writeFileSync(v2,'b');
 const a=new MesaTrabajo({archivo});assert.equal(a.nueva,true);
 const e=a.agregar({ruta:v1,duracion:2700,bytes:5,calidad:{alto:1080}});a.agregar({ruta:v2,duracion:30});a.agregar({ruta:v1,duracion:2701});
 assert.equal(e.id,idMedio(v1),'mismo id que el editor');assert.equal(a.lista().length,2,'sin duplicados');
 const b=new MesaTrabajo({archivo});assert.equal(b.nueva,false);const l=b.lista();
 assert.deepEqual(l.map(m=>[m.nombre,m.carpeta,m.duracion,m.falta]),[['IMG_1.MOV',basename(dir),2701,false],['IMG_2.mp4','sub',30,false]]);assert.equal(l[0].calidad.alto,1080,'conserva lo anterior al actualizar');
 fs.rmSync(v2);assert.equal(new MesaTrabajo({archivo}).lista().find(m=>m.nombre==='IMG_2.mp4').falta,true,'archivo faltante: queda en la mesa, marcado');
}));

test('mesa: quitar no borra el archivo; «borrar archivo» pide confirmación; si está en una línea, avisa',()=>conTmp(async dir=>{
 const archivo=resolve(dir,'mesa.json'),v=resolve(dir,'v.mov'),w=resolve(dir,'w.mov');fs.writeFileSync(v,'a');fs.writeFileSync(w,'b');
 const m=new MesaTrabajo({archivo});const a=m.agregar({ruta:v}),b=m.agregar({ruta:w});
 assert.deepEqual(m.quitar(a.id),{ok:true,borrado:false});assert.ok(fs.existsSync(v),'el original sigue en el disco');assert.equal(m.lista().length,1);
 assert.throws(()=>m.quitar(a.id),/ya no está/);
 const usado=m.quitar(b.id,{usadoEn:['Pulpos vs Paltas']});assert.equal(usado.ok,false);assert.equal(usado.confirmar,true);assert.match(usado.mensaje,/Pulpos vs Paltas/);assert.equal(m.lista().length,1,'sin confirmar no se quita');
 assert.throws(()=>m.quitar(b.id,{usadoEn:['Pulpos vs Paltas'],borrarArchivo:true,confirmado:true}),/Quita primero sus clips/);assert.ok(fs.existsSync(w));
 const pide=m.quitar(b.id,{borrarArchivo:true});assert.equal(pide.confirmar,true);assert.match(pide.mensaje,/No se puede deshacer/);assert.ok(fs.existsSync(w),'sin confirmar no se borra');
 assert.deepEqual(m.quitar(b.id,{borrarArchivo:true,confirmado:true}),{ok:true,borrado:true});assert.ok(!fs.existsSync(w));assert.equal(new MesaTrabajo({archivo}).lista().length,0,'persistido');
 // Quitar uno que ya no tiene archivo funciona igual.
 const c=m.agregar({ruta:resolve(dir,'no-existe.mov')});assert.deepEqual(m.quitar(c.id,{borrarArchivo:true,confirmado:true}),{ok:true,borrado:false});
}));

test('mesa: archivo dañado no rompe el arranque; sin carpeta de datos queda en memoria',()=>conTmp(async dir=>{
 const archivo=resolve(dir,'mesa.json');fs.writeFileSync(archivo,'{roto');const logs=[];const m=new MesaTrabajo({archivo,log:x=>logs.push(x)});
 assert.equal(m.lista().length,0);assert.ok(fs.existsSync(archivo+'.danado'));assert.ok(logs.some(x=>/dañada/.test(x)));
 const mem=new MesaTrabajo();mem.agregar({ruta:resolve(dir,'x.mov')});assert.equal(mem.lista().length,1);
}));

test('mesa en el editor: lo importado en un partido aparece en la mesa del otro, se agrega a su línea y sobrevive al reinicio',()=>conTmp(async(dir,editores)=>{
 const v=resolve(dir,'IMG_7.MOV'),viejo=resolve(dir,'viejo.mp4');fs.writeFileSync(v,'x');fs.writeFileSync(viejo,'y');
 const sonda=async()=>({format:{duration:'12'},streams:[{codec_type:'video',codec_name:'h264',duration:'12',width:1280,height:720,r_frame_rate:'30/1'}]});
 const nuevo=(fx,medios=[])=>({b:{dir,lista:()=>({clips:[]})},d:{partido:{fixture_id:fx,equipo_local:'L'+fx,equipo_visitante:'V'+fx},config:{},linea:{medios,items:[],opciones:{}}},t:{lista:()=>[]}});
 const entorno=()=>{const j1=nuevo(1,[{id:idMedio(viejo),ruta:viejo,nombre:'viejo.mp4',duracion:5,origen:'pc'}]),j2=nuevo(2);
  return {j1,j2,completos:{dir:resolve(dir,'local'),trabajos:new Map([['1',j1],['2',j2]]),guardar(){},abrir:()=>j1}};};
 let {j1,j2,completos}=entorno();const ed=new EditorLinea({completos,sonda});editores.push(ed);
 assert.deepEqual(ed.mesaEstado().map(m=>m.nombre),['viejo.mp4'],'la primera vez se llena con lo ya importado en los partidos');
 await ed.agregarRutas(1,[v]);const id=idMedio(v);
 assert.equal(ed.mesaEstado(j2).find(m=>m.id===id).enPartido,false,'en la mesa del partido 2 aunque se importó en el 1');
 const r=await ed.agregarDesdeMesa(2,[id]);assert.deepEqual(r,{agregados:[id],errores:[]});assert.ok(j2.d.linea.medios.some(m=>m.id===id));
 j2.d.linea.items=[{id:'c',tipo:'clip',medio:id,inicio:0,fin:12,max:12}];
 assert.deepEqual(ed.mesaEstado(j2).find(m=>m.id===id).usadoEn,['L2 vs V2']);
 const q=ed.quitarDeMesa({id});assert.equal(q.confirmar,true,'avisa que está en una línea');assert.throws(()=>ed.quitarDeMesa({id,borrarArchivo:true,confirmado:true}),/Quita primero/);
 // Reinicio: otra instancia del editor con la misma carpeta de datos.
 ({j1,j2,completos}=entorno());const ed2=new EditorLinea({completos,sonda});editores.push(ed2);
 assert.deepEqual(ed2.mesaEstado().map(m=>m.nombre).sort(),['IMG_7.MOV','viejo.mp4']);
 fs.rmSync(v);const f=await ed2.agregarDesdeMesa(2,[id]);assert.deepEqual(f.agregados,[]);assert.match(f.errores[0],/ya no existe/);assert.equal(ed2.mesaEstado().find(m=>m.id===id).falta,true);
 assert.equal(await ed2.miniaturaMesa(id),null,'sin archivo no hay miniatura');assert.deepEqual(ed2.quitarDeMesa({id}),{ok:true,borrado:false});
 // «Borrar archivo» de un video que está en «Videos del partido» pero en ninguna línea: sale también de ahí y el
 // editor de ese partido sigue funcionando (antes proxys() fallaba con statSync del archivo borrado).
 const otro=resolve(dir,'IMG_9.MOV');fs.writeFileSync(otro,'z');await ed2.agregarRutas(1,[otro]);const id9=idMedio(otro);
 assert.equal(ed2.quitarDeMesa({id:id9,borrarArchivo:true}).confirmar,true);assert.deepEqual(ed2.quitarDeMesa({id:id9,borrarArchivo:true,confirmado:true}),{ok:true,borrado:true});
 assert.ok(!fs.existsSync(otro));assert.ok(!completos.trabajos.get('1').d.linea.medios.some(m=>m.id===id9));assert.doesNotThrow(()=>ed2.proxys(1));
}));

test('mesas guardadas: guardar como, nombre activo y cambios sin guardar; nombre inválido y duplicado',()=>conTmp(async dir=>{
 const archivo=resolve(dir,'local','mesa-trabajo.json'),v=n=>{const f=resolve(dir,n);fs.writeFileSync(f,'x');return f;};
 const m=new MesaTrabajo({archivo});m.agregar({ruta:v('a.mov'),duracion:10});m.agregar({ruta:v('b.mov'),duracion:20});
 assert.deepEqual(m.estado(),{nombre:null,clave:null,cambios:true,videos:2},'sin nombre y con videos = sin guardar');
 assert.equal(m.guardarActiva().pedirNombre,true,'«Guardar» sin nombre pide «Guardar mesa como…»');
 for(const malo of ['','   ','a/b','dos:puntos','x'.repeat(81),'..'])assert.throws(()=>m.guardarComo(malo),/nombre|caracteres|largo|inválido/i,JSON.stringify(malo));
 const r=m.guardarComo('  Fecha 3   Pulpos vs Cuervos ');assert.deepEqual([r.ok,r.nombre,r.clave,r.videos],[true,'Fecha 3 Pulpos vs Cuervos','fecha-3-pulpos-vs-cuervos',2]);
 assert.ok(fs.existsSync(resolve(dir,'local','mesas','fecha-3-pulpos-vs-cuervos.json')),'un JSON por mesa en mesas/');
 assert.deepEqual(m.estado(),{nombre:'Fecha 3 Pulpos vs Cuervos',clave:'fecha-3-pulpos-vs-cuervos',cambios:false,videos:2});
 m.agregar({ruta:v('c.mov')});assert.equal(m.estado().cambios,true,'agregar marca cambios');assert.equal(m.guardarActiva().ok,true);assert.equal(m.estado().cambios,false,'Ctrl+S guarda la activa');
 m.agregar({ruta:resolve(dir,'a.mov'),duracion:11});assert.equal(m.estado().cambios,false,'actualizar un video que ya estaba no es un cambio');
 // Duplicado: «goles DEL més» = «Goles del mes» (sin tildes ni mayúsculas): pide confirmar antes de sobrescribir.
 m.guardarComo('Goles del mes');const d=m.guardarComo('goles DEL més');assert.equal(d.ok,true,'re-guardar la activa con otro formato del nombre no pregunta');
 m.guardarComo('Otra');const dup=m.guardarComo('Goles del mes');assert.equal(dup.confirmar,true);assert.match(dup.mensaje,/Ya hay una mesa guardada/);
 assert.equal(m.guardarComo('Goles del mes',{sobrescribir:true}).ok,true);
 // El nombre activo y los cambios sobreviven al reinicio.
 m.agregar({ruta:v('d.mov')});const m2=new MesaTrabajo({archivo});assert.deepEqual([m2.estado().nombre,m2.estado().cambios,m2.estado().videos],['Goles del mes',true,4]);
}));

test('mesas guardadas: cargar reemplazando (pregunta si hay cambios) y uniendo; archivos faltantes se cargan marcados',()=>conTmp(async dir=>{
 const archivo=resolve(dir,'mesa-trabajo.json'),v=n=>{const f=resolve(dir,n);fs.writeFileSync(f,'x');return f;};
 const m=new MesaTrabajo({archivo});const a=v('a.mov'),b=v('b.mov'),c=v('c.mov');
 m.agregar({ruta:a});m.agregar({ruta:b});m.guardarComo('Uno');
 m.quitar(idMedio(a));m.quitar(idMedio(b));m.agregar({ruta:c});m.guardarComo('Dos');
 const lista=m.guardadas();assert.deepEqual(lista.map(g=>[g.nombre,g.videos,g.activa]).sort(),[['Dos',1,true],['Uno',2,false]]);assert.ok(lista.every(g=>g.modificado));
 // Sin cambios: reemplaza directo.
 let r=m.cargarMesa('uno');assert.deepEqual([r.ok,r.videos],[true,2]);assert.deepEqual(m.lista().map(x=>x.nombre).sort(),['a.mov','b.mov']);assert.equal(m.estado().nombre,'Uno');
 // Con cambios sin guardar: pregunta; «descartar» reemplaza; la mesa guardada «Uno» no cambió.
 m.agregar({ruta:c});r=m.cargarMesa('dos');assert.equal(r.confirmar,true);assert.match(r.mensaje,/cambios sin guardar/);assert.equal(m.lista().length,3,'sin confirmar no se toca');
 r=m.cargarMesa('dos',{descartar:true});assert.equal(r.ok,true);assert.deepEqual(m.lista().map(x=>x.nombre),['c.mov']);assert.equal(m.guardadas().find(g=>g.clave==='uno').videos,2);
 // Unir: agrega los de «Uno» a la actual sin duplicar, sin preguntar, y la deja con cambios.
 r=m.cargarMesa('uno',{modo:'unir'});assert.deepEqual([r.ok,r.agregados],[true,2]);assert.equal(m.lista().length,3);assert.equal(m.estado().nombre,'Dos');assert.equal(m.estado().cambios,true);
 assert.equal(m.cargarMesa('uno',{modo:'unir'}).agregados,0,'unir dos veces no duplica');
 // Archivo que ya no existe: se carga igual, marcado.
 fs.rmSync(b);m.cargarMesa('uno',{descartar:true});assert.deepEqual(m.lista().map(x=>[x.nombre,x.falta]),[['a.mov',false],['b.mov',true]]);
 assert.throws(()=>m.cargarMesa('no-existe'),/ya no existe/);assert.throws(()=>m.cargarMesa('uno',{modo:'raro'}),/desconocido/);
}));

test('mesas guardadas: renombrar y borrar (nunca borra videos); duplicados al renombrar',()=>conTmp(async dir=>{
 const archivo=resolve(dir,'mesa-trabajo.json'),a=resolve(dir,'a.mov');fs.writeFileSync(a,'x');
 const m=new MesaTrabajo({archivo});m.agregar({ruta:a});m.guardarComo('Fecha 3');m.guardarComo('Goles');
 assert.throws(()=>m.renombrarMesa('fecha-3','GOLES'),/Ya hay una mesa guardada «Goles»/);assert.throws(()=>m.renombrarMesa('fecha-3','a|b'),/caracteres/);
 const r=m.renombrarMesa('goles','Goles del mes');assert.deepEqual([r.nombre,r.clave],['Goles del mes','goles-del-mes']);
 assert.ok(!fs.existsSync(resolve(dir,'mesas','goles.json')));assert.ok(fs.existsSync(resolve(dir,'mesas','goles-del-mes.json')));
 assert.equal(m.estado().nombre,'Goles del mes','renombrar la activa cambia el nombre del panel');
 assert.equal(m.renombrarMesa('fecha-3','Fecha 3 (Pulpos)').ok,true);assert.equal(m.renombrarMesa('goles-del-mes','goles del MES').clave,'goles-del-mes','sólo cambiar mayúsculas se permite');
 assert.deepEqual(m.borrarMesa('goles-del-mes'),{ok:true,nombre:'goles del MES'});assert.ok(fs.existsSync(a),'el video NO se borra');
 assert.deepEqual(m.estado(),{nombre:null,clave:null,cambios:true,videos:1},'la mesa actual queda sin nombre y con sus videos');
 assert.deepEqual(m.guardadas().map(g=>g.nombre),['Fecha 3 (Pulpos)']);assert.throws(()=>m.borrarMesa('goles-del-mes'),/ya no existe/);
 // Mesa guardada dañada: no aparece en la lista ni rompe nada.
 fs.writeFileSync(resolve(dir,'mesas','rota.json'),'{x');assert.deepEqual(m.guardadas().map(g=>g.nombre),['Fecha 3 (Pulpos)']);
}));
test('mesa: «Nueva mesa» la deja vacía y sin nombre; pide confirmar si hay cambios; no toca archivos ni mesas guardadas',()=>conTmp(async dir=>{
 const archivo=resolve(dir,'local','mesa-trabajo.json'),v1=resolve(dir,'A.mp4'),v2=resolve(dir,'B.mp4');fs.writeFileSync(v1,'a');fs.writeFileSync(v2,'b');
 const m=new MesaTrabajo({archivo});m.agregar({ruta:v1});m.agregar({ruta:v2});
 let r=m.nuevaMesa();assert.equal(r.confirmar,true,'sin nombre y con videos = cambios sin guardar');assert.equal(m.lista().length,2,'sin confirmar no cambia nada');
 m.guardarComo('Fecha 3');r=m.nuevaMesa();assert.equal(r.ok,true,'ya guardada: no pregunta');
 assert.deepEqual([m.lista().length,m.estado().nombre,m.estado().cambios],[0,null,false]);
 assert.ok(fs.existsSync(v1)&&fs.existsSync(v2),'los videos siguen en el disco');assert.equal(m.guardadas().length,1,'la mesa guardada sigue');
 const otra=new MesaTrabajo({archivo});assert.equal(otra.lista().length,0,'queda vacía al reiniciar');assert.equal(otra.nueva,false,'no se vuelve a llenar sola');
 m.agregar({ruta:v1});r=m.nuevaMesa({descartar:true});assert.equal(r.ok,true);assert.equal(m.lista().length,0);
}));
