import test from 'node:test';import assert from 'node:assert/strict';import {datosLocales,renderOficial} from './diseno.mjs';import {argsPreparar} from './media.mjs';
import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';
test('diseño oficial invierte equipo beneficiado solo en autogoles',()=>{const p={fixture_id:1,equipo_local:'Local',equipo_visitante:'Visita'};const d=datosLocales(p,[{tipo:'gol',gol_id:2,jugador:{lado:'local',nombre:'Ana'},en_contra:true,minuto:13,periodo:1}]);assert.equal(d.goles[0].equipo,'Visita');assert.equal(d.goles[0].equipo_jugador,'Local');assert.equal(d.goles[0].autogol,true);});
test('sin navegador hay fallback explícito; barra oficial se superpone con alpha',async()=>{const d=await renderOficial(null,[],{exe:null});assert.equal(d.ok,false);const args=argsPreparar('a.mp4','b.mp4',{duracion:2,rotulo:'gol.txt',barra:'graficas/%05d.png'});const f=args[args.indexOf('-filter_complex')+1];assert.ok(f.includes('[base][barra]overlay'));assert.ok(!f.includes('drawtext'));assert.ok(args.includes('graficas/%05d.png'));});
test('CDP oficial: viewport 1280×720, escala 1.5, alpha, placas y barra animada por cuadro',async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-cdp-test-')),calls=[];let cerrado=false;
 const c={id:'gol1',tipo:'gol',gol_id:2,jugador:{lado:'local',nombre:'Ana'},minuto:24,periodo:2,duracion:.1};
 const b={dir,lista:()=>({partido:{fixture_id:9,equipo_local:'Local',equipo_visitante:'Visita',fecha:'02/11/2026'},clips:[c]}),clip:()=>c};
 const conectar=async()=>({pedir:async(m,p)=>{calls.push({m,p});if(m==='Runtime.evaluate')return {result:{value:true}};if(m==='Page.captureScreenshot')return {data:Buffer.from('png sintético').toString('base64')};return {};},cerrar:()=>cerrado=true});
 try{const r=await renderOficial(b,[c],{exe:'chrome-simulado',conectar,anon:''});assert.equal(r.ok,true);assert.ok(cerrado);assert.ok(fs.existsSync(r.previa));assert.ok(fs.existsSync(r.final));assert.ok(r.goles.gol1.endsWith('%05d.png'));
  const viewport=calls.find(c=>c.m==='Emulation.setDeviceMetricsOverride').p;assert.equal(viewport.width,1280);assert.equal(viewport.height,720);assert.equal(viewport.deviceScaleFactor,1.5);assert.equal(calls.find(c=>c.m==='Emulation.setDefaultBackgroundColorOverride').p.color.a,0);
  assert.ok(calls.some(c=>c.p?.expression?.includes('document.fonts.ready')));assert.ok(calls.some(c=>c.p?.expression?.includes('window.cuadro(2,59)')));assert.equal(calls.filter(c=>c.m==='Page.captureScreenshot').length,5);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
