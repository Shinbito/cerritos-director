import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import fs from 'node:fs';import os from 'node:os';import {join,basename} from 'node:path';
import {FlujoVar,Grabacion} from './flujo.mjs';import {Liga} from './liga.mjs';import {Biblioteca,nombreSeguro} from './biblioteca.mjs';import {atenderVar} from './var-api.mjs';
test('VAR HTTP: pedido concurrente unico, elegir equipo despues, mantener/perder y volver a grabar',async()=>{
 for(const tenia_razon of [true,false]){
  const liga=new Liga({mock:true});await liga.login('prueba@ejemplo.cl','demo');await liga.cambiarEstado('corriendo');
  const g=new Grabacion();g.partido(true);let n=0,terminar,duracion;
  const f=new FlujoVar(g,{estaGrabando:async()=>true,aplicarGrabacion:async()=>{},sacarClip:async min=>{n++;duracion=min;return new Promise(r=>terminar=r);},avisarLiga:(e,d)=>liga.cambiarEstado(e,d),volver:async()=>{},reproducir:async()=>{}});f.timer(liga.actual);
  const server=http.createServer((q,r)=>atenderVar(q,r,{flujo:f,config:{minutos:.5,max:10}}));await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const pedir=async(ruta,d={})=>{const r=await fetch('http://127.0.0.1:'+server.address().port+'/var/'+ruta,{method:'POST',headers:{'X-Cerritos':'1'},body:JSON.stringify(d)});return {status:r.status,...await r.json()};};
  try{
   const primero=pedir('clip');while(!terminar)await new Promise(r=>setImmediate(r));
   assert.equal(g.deseado(),false);assert.equal((await pedir('clip')).existente,true);assert.equal(n,1);assert.equal(duracion,.5);assert.equal(liga.actual.estado,'corriendo');
   assert.equal((await pedir('reanudar',{tenia_razon})).status,400);
   await pedir('equipo',{lado:'visita'});assert.equal(liga.actual.estado,'var');assert.equal(liga.actual.var_equipo_activo,'visita');
   terminar({bibliotecaId:'unico',hechos:['iPhone 1']});await primero;assert.equal(f.fase,'listo');
   assert.equal((await pedir('clip')).existente,true);assert.equal((await pedir('equipo',{lado:'local'})).status,400);
   await pedir('reproducir');assert.equal(f.fase,'reproduciendo');await pedir('reanudar',{tenia_razon});assert.equal(f.fase,'normal');assert.equal(g.deseado(),true);assert.equal(liga.actual.estado,'corriendo');assert.equal(liga.actual.var_visitante_disponible,tenia_razon);assert.equal(n,1);
  }finally{await new Promise(r=>server.close(r));}
 }
});
test('nombres legibles, colisiones, renombrar VAR, reemplazar recorte y metadatos separados',()=>{
 const raiz=fs.mkdtempSync(join(os.tmpdir(),'cerritos-nombres-'));try{
  const src=join(raiz,'src.mp4');fs.writeFileSync(src,'original');const p={fixture_id:824,fecha:'2026-11-02',equipo_local:'Cuervos',equipo_visitante:'3 Leches'};
  const b=new Biblioteca({raiz:join(raiz,'clips')});b.abrir(p);assert.equal(basename(b.dir),'2026-11-02 Cuervos vs 3 Leches');
  const meta={tipo:'gol',minuto:23,jugador:{nombre:'Nombre Apellido'},duracion:30};const c=b.guardar([{ruta:src,camara:'iPhone 1'}],meta);const c2=b.guardar([{ruta:src,camara:'iPhone 1'}],meta);
  assert.equal(c.archivo,"2026-11-02 Cuervos vs 3 Leches - GOL 23' Nombre Apellido.mp4");assert.equal(c2.archivo,"2026-11-02 Cuervos vs 3 Leches - GOL 23' Nombre Apellido (2).mp4");
  const v=b.guardar([{ruta:src,camara:'iPhone 1'}],{tipo:'var',minuto:12,duracion:30});b.equipoVar(v.id,'local');assert.equal(b.clip(v.id).archivo,"2026-11-02 Cuervos vs 3 Leches - VAR 12' Cuervos.mp4");
  const rec=b.auxiliar('recortes/test.mp4');fs.writeFileSync(b.archivo(rec),'recortado');b.proponer(c.id,{archivo:rec,inicio:2,fin:9});b.confirmar(c.id);
  assert.equal(b.clip(c.id).archivo,c.archivo);assert.equal(fs.readFileSync(b.archivo(c.archivo),'utf8'),'recortado');assert.equal(fs.readFileSync(b.archivo(b.clip(c.id).original),'utf8'),'original');assert.ok(b.clip(c.id).original.startsWith('.cerritos/respaldo/'));
  const otra=new Biblioteca({raiz:b.raiz});otra.abrir({...p,fecha:undefined});assert.equal(otra.dir,b.dir);assert.equal(otra.clip(c.id).duracion,7);assert.ok(fs.existsSync(join(b.dir,'.cerritos/indice.json')));assert.ok(fs.readdirSync(b.dir).every(x=>x==='.cerritos'||x.endsWith('.mp4')));
  assert.equal(nombreSeguro('A:/B?*<>|"'), 'AB');assert.throws(()=>b.archivo('.cerritos/../../fuera.mp4'));
 }finally{fs.rmSync(raiz,{recursive:true,force:true});}
});
