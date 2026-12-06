import {destinoSubidaPrueba} from './subida-pruebas.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {RegistroVivo,armarLineaPartido,armarHighlight,huecosTramo,rolesCamaras,CORTE_MS} from './en-vivo.mjs';
import {CopiaBuffer,videoTramo,subirFirmado,linkPara,highlightAlAire,volverDelHighlight} from './en-vivo-media.mjs';
import {servidorSubidaFalso,obsFalso,simularPartido} from './en-vivo-simulacion.mjs';
import {validarLinea} from './linea-modelo.mjs';
let ffmpeg=true;try{execFileSync('ffmpeg',['-version'],{stdio:'ignore'});}catch{ffmpeg=false;}
const M=60000,T0=1_800_000_000_000;
const cams=(g=true,f=true)=>[{nombre:'iPhone 1',rol:'gimbal',conectado:g},{nombre:'iPhone 2',rol:'fija',conectado:f}];
const t=(estado,periodo=1,fixture_id=50)=>({fixture_id,estado,periodo,equipo_local:'A',equipo_visitante:'B'});

test('en vivo: tramos por cámara según la planilla (inicio, VAR, entretiempo, 2T, final)',()=>{
 const r=new RegistroVivo();let ev;
 ev=r.paso({t:t('no_iniciado'),grabar:false,camaras:cams(),ahora:T0});assert.equal(r.d.fixture_id,null,'no empieza sin INICIO');
 ev=r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0+1000});assert.deepEqual(ev.map(e=>e.tipo),['nuevo','capsula']);
 assert.equal(r.abiertos.length,2,'graban los DOS celulares');
 ev=r.paso({t:t('var'),grabar:false,camaras:cams(),ahora:T0+5*M});assert.deepEqual(ev.filter(e=>e.tipo==='tramo-cerrado').map(e=>e.motivo),['var','var']);
 r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0+6*M});
 ev=r.paso({t:t('entretiempo'),grabar:false,camaras:cams(),ahora:T0+20*M});assert.ok(ev.some(e=>e.tipo==='entretiempo'));assert.ok(ev.some(e=>e.motivo==='entretiempo'));
 r.paso({t:t('corriendo',2),grabar:true,camaras:cams(),ahora:T0+30*M});
 ev=r.paso({t:t('finalizado',2),grabar:false,camaras:cams(),ahora:T0+50*M});assert.ok(ev.some(e=>e.tipo==='finalizado'));
 assert.equal(r.d.estado,'finalizado');assert.equal(r.d.final.pregunta,true);
 assert.deepEqual(r.tramos({rol:'gimbal'}).map(x=>[x.periodo,x.capsula,x.motivo]),[[1,1,'var'],[1,2,'entretiempo'],[2,3,'final']]);
 assert.deepEqual(r.d.pausas.map(p=>p.tipo),['var','entretiempo']);assert.ok(r.d.pausas.every(p=>p.hasta));
 // otro partido no pisa uno en curso, sí uno terminado
 ev=r.paso({t:t('corriendo',1,51),grabar:true,camaras:cams(),ahora:T0+60*M});assert.equal(r.d.fixture_id,51);
});
test('en vivo: aviso de corte a los 7 min, "Ahora no" vuelve en 1 min y "Sí" abre otra cápsula al tiro',()=>{
 const r=new RegistroVivo();r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0});
 assert.equal(r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0+CORTE_MS-1000}).length,0);
 assert.ok(r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0+CORTE_MS}).some(e=>e.tipo==='corte-aviso'));assert.equal(r.resumen(T0+CORTE_MS).corte,true);
 r.posponer(T0+CORTE_MS+5000);assert.equal(r.resumen().corte,false);
 assert.equal(r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0+CORTE_MS+60000}).length,0);
 assert.ok(r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0+CORTE_MS+65000}).some(e=>e.tipo==='corte-aviso'));
 const c=r.cortar({camaras:cams(),ahora:T0+8*M});assert.equal(c.cerrados.length,2);assert.equal(c.capsula,2);
 const [a,b]=[r.tramos({rol:'fija'})[0],r.tramos({rol:'fija'})[1]];assert.equal(a.fin_ms,b.inicio_ms,'sin hueco entre cápsulas');assert.equal(a.motivo,'corte');
 assert.equal(r.resumen(T0+8*M).corte,false);assert.throws(()=>new RegistroVivo().cortar(),/no hay nada que cortar/);
});
test('en vivo: un celular se cae y el otro sigue; huecos y recuperación tras cerrar la app',()=>{
 const r=new RegistroVivo();r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0});
 const ev=r.paso({t:t('corriendo'),grabar:true,camaras:cams(true,false),ahora:T0+M});assert.ok(ev.some(e=>e.tipo==='desconectada'&&e.camara==='iPhone 2'));
 r.paso({t:t('corriendo'),grabar:true,camaras:cams(true,true),ahora:T0+M+30000});
 const fija=r.tramos({rol:'fija'})[0];assert.deepEqual(fija.desconexiones,[{desde:T0+M,hasta:T0+M+30000}]);assert.equal(r.tramos({rol:'gimbal'})[0].desconexiones.length,0,'el gimbal siguió');
 // recuperación: se reabre desde el JSON y sigue el mismo tramo
 const r2=new RegistroVivo(JSON.parse(JSON.stringify(r.d)));r2.paso({t:t('entretiempo'),grabar:false,camaras:cams(),ahora:T0+2*M});
 assert.equal(r2.tramos().length,2);assert.ok(r2.tramos().every(x=>x.fin_ms===T0+2*M));
 assert.deepEqual(huecosTramo({inicio_ms:0,fin_ms:60000},[{desde_ms:0,inicio:0,fin:20},{desde_ms:50000,inicio:0,fin:10}]),[{desde:20,segundos:30}]);
 assert.deepEqual(rolesCamaras([{puerto:8090,nombre:'Gimbal',gimbal:true,conectado:true},{puerto:8091,nombre:'Fija',gimbal:false,conectado:true}],[{puerto:8090,conectado:true}]).map(c=>[c.nombre,c.rol,c.conectado]),[['iPhone 1','gimbal',true],['iPhone 2','fija',false]]);
});
test('en vivo: línea de tiempo armada sola (sólo gimbal, entretiempo + resumen 1T, resumen final, faltantes)',()=>{
 const r=new RegistroVivo();r.paso({t:t('corriendo'),grabar:true,camaras:cams(),ahora:T0});r.cortar({camaras:cams(),ahora:T0+7*M});
 r.paso({t:t('entretiempo'),grabar:false,camaras:cams(),ahora:T0+10*M});r.paso({t:t('corriendo',2),grabar:true,camaras:cams(),ahora:T0+20*M});r.paso({t:t('finalizado',2),grabar:false,camaras:cams(),ahora:T0+30*M});
 const medio=(n,d)=>({id:'m'+n,duracion:d,nombre:'m'+n});
 const piezasDe=tr=>tr.rol!=='gimbal'?[{medio:{id:'x'},inicio:0,fin:1,desde_ms:0}]:tr.capsula===2?[]:[{medio:medio(tr.n,(tr.fin_ms-tr.inicio_ms)/1000),inicio:0,fin:(tr.fin_ms-tr.inicio_ms)/1000,desde_ms:tr.inicio_ms}];
 const {items,faltan,huecos}=armarLineaPartido(r,piezasDe,{inicio:3,final:3,entretiempo:4,resumen1T:20,resumenFinal:30});
 assert.deepEqual(items.map(i=>i.tipo==='clip'?'clip:'+i.periodo:i.animacion),['inicio','clip:1','entretiempo','resumen1T','clip:2','resumenFinal','final']);
 assert.equal(faltan.length,1);assert.equal(faltan[0].capsula,2);assert.equal(huecos.length,0);
 validarLinea(items,[medio(1,420),medio(5,600)]);
 const hl=armarHighlight([{id:'a',tipo:'gol',duracion:2,periodo:1,incluir:true,orden:2},{id:'b',tipo:'var',duracion:2,periodo:1,incluir:true,orden:1},{id:'c',tipo:'jugada',duracion:2,periodo:2,incluir:true,orden:3},{id:'d',tipo:'jugada',duracion:2,periodo:1,incluir:true,orden:0}],{periodo:1});
 assert.deepEqual(hl.map(i=>i.tipo==='clip'?i.medio:'tr'+i.numero),['d','tr1','a'],'1T sin VAR, con transición');
});
test('en vivo: subida con link firmado (reanuda tras un corte) y OBS «Pasar highlight al aire»',async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-envivo-'));const s=await servidorSubidaFalso();
 try{const f=resolve(dir,'capsula.mp4');fs.writeFileSync(f,Buffer.alloc(300000,7));
  const r=await subirFirmado(linkPara(s.link,'901-capsula.mp4'),f,{validarDestino:destinoSubidaPrueba(s.link),trozo:100000,esperar:async()=>{}});
  assert.equal(r.bytes,300000);assert.equal(s.archivos.get('901-capsula.mp4').cerrado,true);
  await assert.rejects(subirFirmado(s.link.replace('firma=ok','firma=no'),f,{validarDestino:destinoSubidaPrueba(s.link),esperar:async()=>{}}),/no sirve \(403\)/);
  const o=obsFalso();await assert.rejects(highlightAlAire(o.pedir,resolve(dir,'no.mp4')),/no hay highlight/);
  const antes=await highlightAlAire(o.pedir,f);assert.equal(antes,'Partido');assert.equal(o.programa,'Highlight');assert.equal(o.entradas.get('Cerritos Highlight').kind,'ffmpeg_source');
  await volverDelHighlight(o.pedir,antes);assert.equal(o.programa,'Partido');
 }finally{await s.cerrar();fs.rmSync(dir,{recursive:true,force:true});}
});
test('en vivo: copia del búfer en el PC y video del tramo (ffmpeg CPU), con hueco por corte de señal',{skip:!ffmpeg&&'sin ffmpeg',timeout:120000},async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-envivo-'));
 try{const buf=resolve(dir,'buf'),plantilla=resolve(dir,'p.ts');fs.mkdirSync(buf);
  execFileSync('ffmpeg',['-v','error','-y','-f','lavfi','-i','testsrc2=s=160x90:r=30:d=10','-c:v','libx264','-preset','ultrafast','-g','30','-f','mpegts',plantilla]);
  const escribir=(i,fin)=>{const f=resolve(buf,`seg${String(i).padStart(3,'0')}.ts`);fs.copyFileSync(plantilla,f);fs.utimesSync(f,new Date(fin),new Date(fin));};
  for(let i=0;i<4;i++)escribir(i,T0+(i+1)*10000);escribir(4,T0+70000);// señal cortada de 40 a 60 s
  const c=new CopiaBuffer({origen:buf,destino:resolve(dir,'pc'),ahora:()=>T0+71000});
  assert.equal(await c.barrer([{desde_ms:T0+5000,hasta_ms:T0+68000}]),4,'el último trozo sigue abierto');
  assert.equal(await c.barrer([{desde_ms:T0+5000,hasta_ms:T0+68000}]),0,'no copia dos veces');
  c.ahora=()=>T0+200000;assert.equal(await c.barrer([{desde_ms:T0+5000,hasta_ms:T0+68000}]),1);
  const tr={n:1,inicio_ms:T0+5000,fin_ms:T0+68000};const ps=await videoTramo(c,tr,resolve(dir,'tramos'));
  assert.equal(ps.length,2,'dos rachas por el corte de señal');assert.ok(Math.abs(ps[0].duracion-35)<1.5,'dur '+ps[0].duracion);assert.ok(Math.abs(ps[1].duracion-8)<1.5,'dur '+ps[1].duracion);
  const h=huecosTramo(tr,ps.map(p=>({...p,inicio:0,fin:p.duracion})));assert.equal(h.length,1);assert.ok(Math.abs(h[0].segundos-20)<2);
  const ps2=await videoTramo(c,tr,resolve(dir,'tramos'));assert.deepEqual(ps2,ps,'reusa lo ya hecho');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('en vivo: simulación de partido completo (cronómetro simulado y medios sintéticos)',{skip:!ffmpeg&&'sin ffmpeg',timeout:600000},async()=>{
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-sim-'));
 try{const s=await simularPartido({dir});
  assert.equal(s.aviso1,true);assert.equal(s.aviso2,true);assert.equal(s.cortes,1);
  assert.equal(s.h1.estado,'listo',s.h1.error);assert.equal(s.lineaH1.alcance,'1T');assert.deepEqual(s.lineaH1.items.filter(i=>i.tipo==='clip').map(i=>i.medio),['clip-g1','clip-j1'],'highlight 1T sin VAR ni 2T');
  assert.equal(s.programa,'Highlight');assert.equal(s.vuelta,'Partido');
  const tipos=s.lineaFinal.items.map(i=>i.tipo==='clip'?'clip:'+i.periodo:i.animacion);
  assert.deepEqual(tipos.filter((x,i)=>x!==tipos[i-1]),['inicio','clip:1','entretiempo','resumen1T','clip:2','resumenFinal','final'],tipos.join(','));
  assert.equal(s.lineaFinal.opciones.marcador,true,'marcador quemado');assert.equal(s.lineaFinal.faltan.length,0);
  assert.equal(s.pregunta.final.pregunta,true);assert.equal(s.pregunta.armado.estado,'listo');
  assert.equal(s.compilacion.estado,'listo',s.compilacion.mensaje);assert.ok(s.pedidos.includes('subir'));assert.ok(s.quemados.length>0);
  // cápsulas de la cámara fija subidas con su .json; la del 2T tiene la desconexión
  const nombres=[...s.subidas.keys()];assert.equal(nombres.filter(n=>n.endsWith('.json')).length,4,nombres.join(' '));
  assert.ok([...s.subidas.values()].every(a=>a.cerrado));
  // nombres con el partido: "<fecha> Cuervos vs 3 Leches - 2T parte 1 - camara fija iPhone 2.json" (cápsula 4 = 1ª del 2T)
  const capsulas=resolve(dir,'partido/camara_fija/capsulas'),leer=f=>JSON.parse(fs.readFileSync(resolve(capsulas,f),'utf8'));
  const jsons=fs.readdirSync(capsulas).filter(f=>f.endsWith('.json')&&!f.endsWith('.mp4.json'));assert.equal(jsons.length,4,jsons.join(' | '));
  assert.ok(jsons.every(f=>/^\d{4}-\d\d-\d\d Cuervos vs 3 Leches - [12]T parte \d - camara fija iPhone 2\.json$/.test(f)),jsons.join(' | '));
  const j4=leer(jsons.find(f=>/ - 2T parte 1 /.test(f)));assert.equal(j4.capsula_archivo,'capsula-004-2T');assert.equal(j4.desconexiones.length,1);assert.equal(j4.archivos.length,2);
  assert.ok(j4.archivos.every(a=>fs.existsSync(resolve(capsulas,a.archivo))&&nombres.includes(a.vps)),'el .json apunta a los videos locales y a sus nombres en el VPS');
  assert.ok(fs.readdirSync(capsulas).filter(f=>f.endsWith('.mp4')).every(f=>/Cuervos vs 3 Leches - [12]T parte \d - camara fija iPhone 2( pieza \d)?\.mp4$/.test(f)),'videos de cápsulas con el nombre del partido');
  const j2=leer(jsons.find(f=>/ - 1T parte 2 /.test(f)));assert.equal(j2.capsula_archivo,'capsula-002-1T');assert.equal(j2.motivo_fin,'var');
  assert.ok(fs.existsSync(s.bot.video));const cf=JSON.parse(fs.readFileSync(resolve(dir,'partido/camara_fija/camara_fija.json'),'utf8'));
  assert.equal(cf.fixture_id,901);assert.equal(cf.tramos.length,4);assert.equal(cf.pausas_var,1);assert.match(cf.bot.comando,/analizar\.py/);
  assert.equal(s.recuperado.fixture_id,901);assert.equal(s.recuperado.estado,'finalizado');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
