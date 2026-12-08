import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';import http from 'node:http';
import {Biblioteca} from './biblioteca.mjs';import {atenderClips} from './clips-api.mjs';import {elegirVar} from './var-vista.mjs';
test('clips HTTP: recortar sin sustituir, confirmar, ordenar, emitir y borrar con confirmación',async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-clips-http-')),b=new Biblioteca({raiz:dir});b.abrir({fixture_id:2});const src=join(dir,'src.mp4');fs.writeFileSync(src,'0123456789');
 const c=b.guardar([{ruta:src,camara:'iPhone 1'}],{tipo:'gol',duracion:15,rotulo:'GOL'}),v=b.guardar([{ruta:src,camara:'iPhone 2'}],{tipo:'var',duracion:30}),llamadas=[];
 const a={biblioteca:()=>b,config:{diseno:'A'},repeticion:{resumen:()=>({fase:'normal'}),pedir:x=>{llamadas.push(x);return {ok:true};}},correr:async args=>fs.writeFileSync(args.at(-1),'recortado')};
 const server=http.createServer((q,r)=>atenderClips(q,r,a));await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const post=async(ruta,d={},status=200)=>{const r=await fetch(base+'/clips/'+ruta,{method:'POST',headers:{'X-Cerritos':'1'},body:JSON.stringify(d)});assert.equal(r.status,status);return r.json();};
 try{
  const r=await fetch(base+'/clips/editar',{method:'POST',body:'{}'});assert.equal(r.status,403);
  await post('editar',{id:c.id,inicio:12,fin:4},400);await post('editar',{id:c.id,inicio:2,fin:8});assert.equal(b.clip(c.id).archivo,c.original);
  await post('confirmar',{id:c.id});assert.equal(b.clip(c.id).duracion,6);assert.ok(fs.existsSync(b.archivo(c.original)));
  await post('actualizar',{id:c.id,lenta:true,orden:1});await post('aire',{id:c.id,diseno:'B'});assert.equal(llamadas[0].archivo,b.clip(c.id).archivo);assert.equal(llamadas[0].diseno,'B');assert.equal(llamadas[0].lenta,true);
  assert.equal(elegirVar(b.lista().clips,v.id).id,v.id);assert.throws(()=>elegirVar(b.lista().clips,c.id));
  const sufijo=await fetch(base+'/clips/archivo/'+encodeURIComponent(b.clip(c.id).original),{headers:{Range:'bytes=-3'}});assert.equal(sufijo.status,206);assert.equal(await sufijo.text(),'789');
  assert.equal((await fetch(base+'/clips/archivo/'+encodeURIComponent(b.clip(c.id).original),{headers:{Range:'bytes=100-'}})).status,416);
  assert.equal((await fetch(base+'/clips/archivo/indice.json')).status,400);
  await post('borrar',{id:c.id},400);await post('borrar',{id:c.id,confirmado:true});assert.equal(b.lista().clips.length,1);
 }finally{await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
test('clips HTTP: editar guarda velocidad/volumen como atributos (recorte simple, sin hornear, duración = fuente)',async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-clips-vel-')),b=new Biblioteca({raiz:dir});b.abrir({fixture_id:5});const src=join(dir,'src.mp4');fs.writeFileSync(src,'0123456789');
 const c=b.guardar([{ruta:src,camara:'1'}],{tipo:'jugada',duracion:20});let args=null;
 const a={biblioteca:()=>b,config:{diseno:'A'},repeticion:{resumen:()=>({fase:'normal'}),actual:null},correr:async x=>{args=x;fs.writeFileSync(x.at(-1),'recortado');}};
 const server=http.createServer((q,r)=>atenderClips(q,r,a));await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const post=async(ruta,d={})=>{const r=await fetch(base+'/clips/'+ruta,{method:'POST',headers:{'X-Cerritos':'1'},body:JSON.stringify(d)});assert.equal(r.status,200);return r.json();};
 try{
  // velocidad fuera de rango (99) se limita a 4. El recorte es SIMPLE: el archivo NO cambia de velocidad ni volumen.
  await post('editar',{id:c.id,inicio:2,fin:10,velocidad:99,volumen_db:6});
  const linea=args.join(' ');assert.ok(linea.includes('-an')&&!linea.includes('setpts')&&!linea.includes('atempo')&&!linea.includes('volume='));
  // Confirmar: la duración es la de la fuente (8 s); velocidad/volumen quedan como atributos del clip (saneados).
  await post('confirmar',{id:c.id});assert.equal(b.clip(c.id).duracion,8);assert.equal(b.clip(c.id).velocidad,4);assert.equal(b.clip(c.id).volumen_db,6);
 }finally{await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
