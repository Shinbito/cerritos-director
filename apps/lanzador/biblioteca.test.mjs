import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';import {Biblioteca} from './biblioteca.mjs';
test('recortes sucesivos acumulan posición y un índice corrupto nunca se sobrescribe',()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-indice-'));try{
  const src=join(dir,'src.mp4');fs.writeFileSync(src,'video');const b=new Biblioteca({raiz:dir});b.abrir({fixture_id:10});const c=b.guardar([{ruta:src,camara:'1'}],{tipo:'jugada',duracion:15});
  for(const [archivo,inicio,fin] of [['r1.mp4',2,12],['r2.mp4',1,8]]){fs.writeFileSync(b.archivo(archivo),'recorte');b.proponer(c.id,{archivo,inicio,fin});b.confirmar(c.id);}
  assert.deepEqual(b.clip(c.id).recorte,{inicio:3,fin:10});assert.equal(b.clip(c.id).duracion,7);b.borrar(c.id);assert.ok(!fs.existsSync(b.archivo('r1.mp4')));
  const indice=join(b.dir,'.cerritos','indice.json');fs.writeFileSync(indice,'JSON corrupto');assert.throws(()=>new Biblioteca({raiz:dir}).abrir({fixture_id:10}),/índice/);assert.equal(fs.readFileSync(indice,'utf8'),'JSON corrupto');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('velocidad/volumen_db se guardan como atributos del clip; la duración es la de la FUENTE (fin-inicio), sin hornear',()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-vel-'));try{
  const src=join(dir,'src.mp4');fs.writeFileSync(src,'video');const b=new Biblioteca({raiz:dir});b.abrir({fixture_id:77});const c=b.guardar([{ruta:src,camara:'1'}],{tipo:'jugada',duracion:20});
  // Acelerado 2× y +6 dB: 10 s recortados siguen durando 10 s (no se hornea); velocidad/volumen quedan como atributos.
  fs.writeFileSync(b.archivo('r1.mp4'),'recorte');b.proponer(c.id,{archivo:'r1.mp4',inicio:0,fin:10,velocidad:2,volumen_db:6});b.confirmar(c.id);
  assert.equal(b.clip(c.id).duracion,10);assert.equal(b.clip(c.id).velocidad,2);assert.equal(b.clip(c.id).volumen_db,6);
  // La propuesta conserva los valores (saneados): se muestran al reabrir el editor.
  fs.writeFileSync(b.archivo('r2.mp4'),'recorte');const prop=b.proponer(c.id,{archivo:'r2.mp4',inicio:1,fin:5,velocidad:0.5,volumen_db:-3});
  assert.deepEqual(prop.propuesta,{archivo:'r2.mp4',inicio:1,fin:5,velocidad:0.5,volumen_db:-3});
  b.confirmar(c.id);assert.equal(b.clip(c.id).duracion,4);assert.equal(b.clip(c.id).velocidad,0.5);assert.equal(b.clip(c.id).volumen_db,-3);
  // Fuera de rango: se sanea (99 => 4, 999 => 30). El recorte va dentro del clip actual (ahora dura 4 s).
  fs.writeFileSync(b.archivo('r3.mp4'),'recorte');b.proponer(c.id,{archivo:'r3.mp4',inicio:0,fin:3,velocidad:99,volumen_db:999});b.confirmar(c.id);
  assert.equal(b.clip(c.id).duracion,3);assert.equal(b.clip(c.id).velocidad,4);assert.equal(b.clip(c.id).volumen_db,30);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('biblioteca permanente: varios clips, recorte propuesto, confirmar y recargar indice',()=>{const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-bib-'));try{const src=join(dir,'origen.mp4');fs.writeFileSync(src,'video');const b=new Biblioteca({raiz:join(dir,'clips')});b.abrir({fixture_id:1,edicion:1});const c=b.guardar([{ruta:src,camara:'iPhone 1'}],{tipo:'gol',duracion:15,seg:20}),v=b.guardar([{ruta:src,camara:'iPhone 2'}],{tipo:'var',duracion:30,seg:30});assert.equal(b.lista().clips.length,2);assert.equal(v.incluir,false);fs.copyFileSync(src,b.archivo('recorte.mp4'));b.proponer(c.id,{archivo:'recorte.mp4',inicio:2,fin:8});assert.equal(b.clip(c.id).archivo,c.original);b.confirmar(c.id);assert.equal(b.clip(c.id).duracion,6);assert.ok(fs.existsSync(b.archivo(c.original)));const otra=new Biblioteca({raiz:join(dir,'clips')});otra.abrir({fixture_id:1,edicion:1});assert.equal(otra.clip(c.id).archivo,c.archivo);assert.throws(()=>b.archivo('../fuera.mp4'));b.borrar(c.id);assert.equal(b.lista().clips.length,1);assert.ok(!fs.existsSync(b.archivo(c.archivo)));}finally{fs.rmSync(dir,{recursive:true,force:true});}});
