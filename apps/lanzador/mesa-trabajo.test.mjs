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
