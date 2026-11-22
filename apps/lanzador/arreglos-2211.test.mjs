// Arreglos del 22-11-2026 fuera del VAR (tareas/ARREGLOS_2211.md). Cada prueba falla sobre ebcae39.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve,join} from 'node:path';
import {Biblioteca} from './biblioteca.mjs';import {PartidosCompletos} from './partido-completo.mjs';import {guardarJSONAsinc} from './transferencias.mjs';import {EnVivo} from './en-vivo-director.mjs';
test('el cronómetro sin novedades no reescribe completo.json en cada lectura (antes: una escritura con fsync cada 2 s)',()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-2211-'));
 try{
  const p={fixture_id:77,equipo_local:'A',equipo_visitante:'B',fecha:'2026-11-22',estado:'corriendo',periodo:1,segundos_base:0,ultimo_cambio:'2026-11-22T20:00:00Z'};
  const b=new Biblioteca({raiz:resolve(dir,'clips')});b.abrir(p);
  const c=new PartidosCompletos({produccion:{biblioteca:()=>b},liga:{actual:null},oauth:{estado:()=>({})},partido:()=>p,puertos:()=>[],dir:resolve(dir,'local')});
  const j=c.abrir(p);c.paso({...p});assert.ok(fs.existsSync(j.ruta));
  fs.writeFileSync(j.ruta,'MARCA');                                  // si paso() vuelve a escribir, la marca desaparece
  for(let i=0;i<5;i++)c.paso({...p});
  assert.equal(fs.readFileSync(j.ruta,'utf8'),'MARCA','cinco lecturas iguales del cronómetro no tocan el disco');
  c.paso({...p,estado:'var',var_equipo_activo:'A'});
  assert.equal(JSON.parse(fs.readFileSync(j.ruta,'utf8')).partido.estado,'var','un cambio del cronómetro sí se guarda');
  fs.rmSync(j.ruta);c.paso({...p,estado:'var',var_equipo_activo:'A'});
  assert.ok(fs.existsSync(j.ruta),'si el archivo desapareció se vuelve a escribir aunque no haya cambios');
  // lo que guardan las demás acciones sigue llegando al disco
  j.d.config.camara='iPhone 1';c.guardar(j);assert.equal(JSON.parse(fs.readFileSync(j.ruta,'utf8')).config.camara,'iPhone 1');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('el registro en vivo no se guarda dos veces seguidas con lo mismo (antes: dos o tres fsync seguidos al cerrar un tramo)',()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-2211-'));
 try{const e=new EnVivo({completos:{trabajos:new Map()},editor:null,dir});
  e.guardar();assert.ok(fs.existsSync(e.archivo));fs.writeFileSync(e.archivo,'MARCA');
  e.guardar();assert.equal(fs.readFileSync(e.archivo,'utf8'),'MARCA','sin cambios no se vuelve a escribir');
  e.d.subidas={1:{estado:'guardada'}};e.guardar();assert.equal(JSON.parse(fs.readFileSync(e.archivo,'utf8')).subidas[1].estado,'guardada','un cambio sí se guarda');
  fs.rmSync(e.archivo);e.guardar();assert.ok(fs.existsSync(e.archivo),'si el archivo desapareció se vuelve a escribir');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('guardarJSONAsinc: igual que guardarJSON (completo, sin temporal) y con el estado del momento de la llamada',async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-2211-')),f=resolve(dir,'sub','indice.json');
 try{const d={segmentos:[{archivo:'1.ts'}]},pr=guardarJSONAsinc(f,d);d.segmentos.push({archivo:'2.ts'});await pr;
  assert.deepEqual(JSON.parse(fs.readFileSync(f,'utf8')),{segmentos:[{archivo:'1.ts'}]});assert.ok(!fs.existsSync(f+'.tmp'));
  await guardarJSONAsinc(f,d);assert.equal(JSON.parse(fs.readFileSync(f,'utf8')).segmentos.length,2);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
