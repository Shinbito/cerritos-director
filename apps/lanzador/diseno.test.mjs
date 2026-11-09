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
test('Chrome sin ventana: el perfil temporal se borra al terminar Chrome (también si falló CDP) y los viejos al arrancar',async()=>{
 const {borrarPerfil,limpiarPerfilesViejos}=await import('./diseno.mjs');const {EventEmitter}=await import('node:events');
 const fs=(await import('node:fs')).default,os=(await import('node:os')).default,{resolve}=await import('node:path');
 const borrados=[];const proc=Object.assign(new EventEmitter(),{exitCode:null,signalCode:null,kill(){setTimeout(()=>{this.exitCode=1;this.emit('exit',1);},5);return true;}});
 borrarPerfil('perfil-a',proc,{rm:p=>borrados.push(p)});assert.deepEqual(borrados,[],'no se borra con Chrome vivo (en Windows falla y quedaba)');
 await new Promise(r=>setTimeout(r,20));assert.deepEqual(borrados,['perfil-a'],'se borra cuando Chrome sale');
 borrarPerfil('perfil-b',{exitCode:-4058},{rm:p=>borrados.push(p)});assert.equal(borrados.at(-1),'perfil-b','Chrome que no arrancó: enseguida');
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-tmp-'));try{for(const n of ['cerritos-chrome-viejo','cerritos-chrome-nuevo','otra-cosa'])fs.mkdirSync(resolve(dir,n));
  const viejo=new Date(Date.now()-7*3600e3);fs.utimesSync(resolve(dir,'cerritos-chrome-viejo'),viejo,viejo);fs.utimesSync(resolve(dir,'otra-cosa'),viejo,viejo);
  assert.equal(limpiarPerfilesViejos({dir}),1);assert.deepEqual(fs.readdirSync(dir).sort(),['cerritos-chrome-nuevo','otra-cosa'],'solo perfiles de Cerritos de más de 6 h');}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
});
