import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';
import {Biblioteca} from './biblioteca.mjs';import {crearEscudos} from './escudos.mjs';import {FlujoVar,Grabacion} from './flujo.mjs';
test('migracion de un clip ya recortado conserva el original y los otros angulos',()=>{
 const raiz=fs.mkdtempSync(join(os.tmpdir(),'cerritos-migrar-'));try{
  const dir=join(raiz,'9','fixture_824');fs.mkdirSync(dir,{recursive:true});
  const c={id:'a',tipo:'gol',minuto:23,jugador:{nombre:'Diego Soto'},archivo:'recortado.mp4',original:'a-0.mp4',archivos:[{archivo:'a-0.mp4',camara:'1'},{archivo:'a-1.mp4',camara:'2'}],derivados:['recortado.mp4'],recorte:{inicio:1,fin:9},duracion:8,miniatura:'a.jpg'};
  for(const [f,texto] of [['recortado.mp4','recorte'],['a-0.mp4','original'],['a-1.mp4','otro angulo'],['a.jpg','miniatura']])fs.writeFileSync(join(dir,f),texto);
  const partido={fixture_id:824,edicion:9,fecha:'2026-11-01',equipo_local:'Cuervos',equipo_visitante:'3 Leches'};fs.writeFileSync(join(dir,'indice.json'),JSON.stringify({version:1,partido,clips:[c]}));
  const b=new Biblioteca({raiz});b.abrir(partido);const nuevo=b.clip('a');
  assert.equal(fs.readFileSync(b.archivo(nuevo.archivo),'utf8'),'recorte');assert.equal(fs.readFileSync(b.archivo(nuevo.original),'utf8'),'original');assert.equal(fs.readFileSync(b.archivo(nuevo.archivos[1].archivo),'utf8'),'otro angulo');assert.equal(nuevo.archivos[0].archivo,nuevo.archivo);assert.ok(nuevo.miniatura.startsWith('.cerritos/'));
 }finally{fs.rmSync(raiz,{recursive:true,force:true});}
});
test('no confirma ni pierde el video si desaparecio una propuesta',()=>{
 const raiz=fs.mkdtempSync(join(os.tmpdir(),'cerritos-no-perder-'));try{
  const b=new Biblioteca({raiz});b.abrir({fixture_id:1});const src=join(raiz,'src');fs.writeFileSync(src,'original');const c=b.guardar([{ruta:src,camara:'1'}],{tipo:'gol',duracion:10});b.proponer(c.id,{archivo:'faltante.mp4',inicio:1,fin:9});assert.throws(()=>b.confirmar(c.id),/disponible/);assert.equal(fs.readFileSync(b.archivo(c.archivo),'utf8'),'original');
 }finally{fs.rmSync(raiz,{recursive:true,force:true});}
});
test('escudos: obtiene solo URLs publicas, normaliza nombres y cachea sin sesiones',async()=>{
 const peticiones=[];const escudos=crearEscudos({anon:'publica',fetchFn:async(u,o)=>{peticiones.push({u,o});return {ok:true,json:async()=>[{equipo:'Unión la Villa',logo_url:'https://liga.cl/villa.png'},{equipo:'Invalido',logo_url:'javascript:foo'}]};}});
 assert.equal((await escudos()).unionlavilla,'https://liga.cl/villa.png');assert.equal((await escudos()).invalido,undefined);assert.equal(peticiones.length,1);assert.equal(peticiones[0].o.headers.Authorization,undefined);
});
test('VAR: fallo de equipo no consume la eleccion y permite reintento; resolucion vuelve a grabar',async()=>{
 const g=new Grabacion();g.pausar();let falla=true;
 const f=new FlujoVar(g,{estaGrabando:async()=>false,aplicarGrabacion:async()=>{},sacarClip:async()=>({hechos:['1']}),avisarLiga:async()=>{if(falla)throw Error('sin red');},volver:async()=>{}});
 await f.pedir('app');await assert.rejects(f.elegirEquipo('local'),/red/);assert.equal(f.resumen().lado,null);falla=false;await f.elegirEquipo('local');await f.reanudar('app',{tenia_razon:true});assert.equal(g.deseado(),true);
});
test('fuentes de cabina locales y estructura separada, sin dependencia de Google Fonts',()=>{
 const fuentes=fs.readFileSync(new URL('./fuentes.css',import.meta.url),'utf8');for(const match of fuentes.matchAll(/url\(([^)]+)\)/g)){assert.ok(match[1].startsWith('/fuentes/'));assert.ok(fs.existsSync(new URL('.'+match[1],import.meta.url)));}
 const html=fs.readFileSync(new URL('./director.html',import.meta.url),'utf8');assert.ok(!html.includes('<style>'));assert.match(html,/src="\/director.mjs"/);assert.ok(!html.includes('fonts.googleapis'));assert.match(html,/<dialog id="revision"/);
});
