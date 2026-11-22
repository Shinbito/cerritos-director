import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';
import {Liga} from './liga.mjs';import {Grabacion,FlujoVar} from './flujo.mjs';import {Biblioteca} from './biblioteca.mjs';
test('VAR completo con mock: queda en biblioteca, árbitro reproduce y mantiene/pierde reanudan grabación',async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-var-bib-'));
 try{for(const tenia_razon of [true,false]){
  const liga=new Liga({mock:true});await liga.login('demo@ejemplo.cl','demo');await liga.cambiarEstado('corriendo');const g=new Grabacion();g.partido(true);const b=new Biblioteca({raiz:dir});b.abrir(liga.actual);let play=0;
  const f=new FlujoVar(g,{estaGrabando:async()=>g.deseado(),aplicarGrabacion:async()=>{},avisarLiga:(estado,d)=>liga.cambiarEstado(estado,d),sacarClip:async()=>{assert.equal(g.deseado(),false);const src=join(dir,'src.mp4');fs.writeFileSync(src,'sintético');const c=b.guardar([{ruta:src,camara:'iPhone 1'}],{tipo:'var',equipo:'visita',duracion:10});return {bibliotecaId:c.id,hechos:['iPhone 1']};},reproducir:async()=>play++,volver:async()=>{}});
  f.timer(liga.actual);await f.pedir('app',1,{lado:'visita'});assert.equal(play,0);assert.equal(b.clip(f.resumen().clip.bibliotecaId).equipo,'visita');await f.reproducir();assert.equal(play,1);await f.reanudar('app',{tenia_razon});assert.equal(g.deseado(),true);assert.equal(liga.actual.estado,'corriendo');assert.equal(liga.actual.var_visitante_disponible,tenia_razon);
 }}finally{fs.rmSync(dir,{recursive:true,force:true});}
});
