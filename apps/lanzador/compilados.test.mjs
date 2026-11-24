// Carpeta común de compilados (compilados.mjs, pedido del 23-11-2026).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve,join} from 'node:path';
import {datosCompilado,nombreCompilado,carpetaCompilados,exportarCompilado,exportarTrabajo,partidoDe,mismoArchivo,BARRA} from './compilados.mjs';
import {EditorLinea} from './linea-editor.mjs';
const P={fixture_id:855,edicion:'9',etapa:'Jornada 6',fase:'Liga',equipo_local:'Cuervos CSD',equipo_visitante:'Unión la Villa',fecha:'2026-11-22'};
const conTmp=async fn=>{const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-compilados-'));try{await fn(dir);}finally{fs.rmSync(dir,{recursive:true,force:true});}};
const PROHIBIDOS=/[<>:"/\\|?*]/;

test('nombres: «Liga Cerritos 9°edición ｜ Fecha 6° ｜ A vs B» y «Highlight A vs B», en Edición 9 / Fecha 6',()=>{
 assert.equal(BARRA,'｜');
 assert.deepEqual(datosCompilado(P).carpetas,['Edición 9','Fecha 6']);
 assert.equal(nombreCompilado(P),'Liga Cerritos 9°edición ｜ Fecha 6° ｜ Cuervos CSD vs Unión la Villa.mp4');
 assert.equal(nombreCompilado(P,{tipo:'highlight'}),'Highlight Cuervos CSD vs Unión la Villa.mp4');
 assert.equal(nombreCompilado(P,{tipo:'highlight1T'}),'Highlight 1T Cuervos CSD vs Unión la Villa.mp4');
 assert.equal(nombreCompilado(P,{tipo:'highlight',vertical:true}),'Highlight Cuervos CSD vs Unión la Villa vertical 9x16.mp4');
 for(const t of ['partido','highlight','highlight1T'])assert.doesNotMatch(nombreCompilado(P,{tipo:t}),PROHIBIDOS,'válido como nombre de archivo en Windows');
 assert.equal(carpetaCompilados('/raiz',P),resolve('/raiz','Edición 9','Fecha 6'));
 // la edición puede venir como número; «Fecha 6» también se entiende
 assert.equal(nombreCompilado({...P,edicion:9,etapa:'Fecha 6'}),nombreCompilado(P));
 // una etapa que no es jornada va tal cual
 assert.equal(nombreCompilado({...P,etapa:'Semifinal'}),'Liga Cerritos 9°edición ｜ Semifinal ｜ Cuervos CSD vs Unión la Villa.mp4');
 assert.deepEqual(datosCompilado({...P,etapa:'Semifinal'}).carpetas,['Edición 9','Semifinal']);
 assert.deepEqual(datosCompilado({...P,etapa:''}).carpetas,['Edición 9','Sin fecha']);
 // nombres con caracteres que Windows no acepta
 assert.doesNotMatch(nombreCompilado({...P,equipo_local:'A/B: "FC"'}),PROHIBIDOS);
 // sin edición o sin equipos (partido de prueba): no se exporta
 assert.equal(datosCompilado({...P,edicion:''}),null);assert.equal(nombreCompilado({...P,equipo_visitante:''}),null);
});

test('exportar: enlace duro (mismo archivo, sin espacio extra) en la carpeta de la fecha, y anotado',()=>conTmp(async dir=>{
 const raiz=resolve(dir,'Cerritos'),partido=resolve(raiz,'2026-11-22 Cuervos CSD vs Unión la Villa'),origen=resolve(partido,'2026-11-22 Cuervos CSD vs Unión la Villa - Partido completo.mp4');
 fs.mkdirSync(partido,{recursive:true});fs.writeFileSync(origen,'video v1');
 const x=await exportarCompilado(origen,P,{raiz});
 assert.equal(x.ruta,resolve(raiz,'Edición 9','Fecha 6',nombreCompilado(P)));assert.equal(x.metodo,'enlace');assert.equal(x.relativa,'Edición 9 / Fecha 6 / '+nombreCompilado(P));
 assert.ok(mismoArchivo(origen,x.ruta),'es el mismo archivo');assert.equal(fs.readFileSync(x.ruta,'utf8'),'video v1');
 assert.ok(fs.existsSync(origen),'el video sigue en la carpeta del partido');
 const reg=JSON.parse(fs.readFileSync(resolve(raiz,'.cerritos','compilados.json'),'utf8'));assert.equal(reg.exportados['855|partido'].ruta,x.ruta);
 // exportar de nuevo sin compilar: no cambia nada
 assert.equal((await exportarCompilado(origen,P,{raiz})).metodo,'ya estaba');
 assert.deepEqual(fs.readdirSync(resolve(raiz,'Edición 9','Fecha 6')),[nombreCompilado(P)]);
}));

test('recompilar reemplaza la versión anterior (sin «(2)»); un archivo ajeno con el mismo nombre no se toca',()=>conTmp(async dir=>{
 const raiz=resolve(dir,'Cerritos'),carpeta=resolve(raiz,'partido'),origen=resolve(carpeta,'Highlight.mp4'),fecha=resolve(raiz,'Edición 9','Fecha 6');
 fs.mkdirSync(carpeta,{recursive:true});fs.writeFileSync(origen,'h1');await exportarCompilado(origen,P,{raiz,tipo:'highlight'});
 // la compilación escribe un temporal y lo renombra encima: el video de la carpeta del partido es otro archivo
 fs.writeFileSync(origen+'.parcial','h2');fs.renameSync(origen+'.parcial',origen);
 const x=await exportarCompilado(origen,P,{raiz,tipo:'highlight'});
 assert.deepEqual(fs.readdirSync(fecha),['Highlight Cuervos CSD vs Unión la Villa.mp4']);assert.equal(fs.readFileSync(x.ruta,'utf8'),'h2');assert.ok(mismoArchivo(origen,x.ruta));
 // un archivo puesto a mano con el nombre del partido completo: se respeta y el del Director va «(2)»
 const ajeno=resolve(fecha,nombreCompilado(P));fs.writeFileSync(ajeno,'copia a mano');const otro=resolve(carpeta,'completo.mp4');fs.writeFileSync(otro,'partido');
 const y=await exportarCompilado(otro,P,{raiz});
 assert.equal(fs.readFileSync(ajeno,'utf8'),'copia a mano');assert.match(y.ruta,/ \(2\)\.mp4$/);assert.ok(mismoArchivo(otro,y.ruta));
 // si la liga corrige la jornada, el archivo pasa a la carpeta nueva y no queda repetido en la vieja
 const z=await exportarCompilado(origen,{...P,etapa:'Jornada 7'},{raiz,tipo:'highlight'});
 assert.equal(z.ruta,resolve(raiz,'Edición 9','Fecha 7','Highlight Cuervos CSD vs Unión la Villa.mp4'));
 assert.ok(!fs.existsSync(resolve(fecha,'Highlight Cuervos CSD vs Unión la Villa.mp4')),'la versión con la fecha vieja se quitó');
}));

test('exportarTrabajo nunca frena una compilación: sin edición avisa, sin raíz no hace nada, un error vuelve como aviso',()=>conTmp(async dir=>{
 const raiz=resolve(dir,'Cerritos'),f=resolve(dir,'v.mp4');fs.writeFileSync(f,'v');
 assert.deepEqual(await exportarTrabajo({raiz:null,partido:P,archivo:f}),{exportado:null,aviso:null});
 const sinEd=await exportarTrabajo({raiz,partido:{...P,edicion:''},archivo:f});assert.equal(sinEd.exportado,null);assert.match(sinEd.aviso,/Sin edición/);
 const falta=await exportarTrabajo({raiz,partido:P,archivo:resolve(dir,'no-existe.mp4')});assert.equal(falta.exportado,null);assert.match(falta.aviso,/No se pudo dejar el video/);
 // partidoDe completa la edición y la etapa desde el índice de la biblioteca (el cronómetro no las trae)
 assert.deepEqual(partidoDe({b:{lista:()=>({partido:P})},d:{partido:{fixture_id:855,equipo_local:'Cuervos CSD',equipo_visitante:'Unión la Villa',estado:'finalizado',edicion:''}}}).etapa,'Jornada 6');
 assert.equal(partidoDe({b:{lista:()=>({partido:P})},d:{partido:{fixture_id:855,edicion:''}}}).edicion,'9');
}));

test('compilar con la línea de tiempo deja el partido en «Edición 9 / Fecha 6» y lo dice en la pantalla',()=>conTmp(async dir=>{
 const raiz=resolve(dir,'Cerritos'),pdir=resolve(raiz,'2026-11-22 Cuervos CSD vs Unión la Villa'),video=resolve(pdir,'v.mp4');fs.mkdirSync(pdir,{recursive:true});fs.writeFileSync(video,'x');
 const d={partido:{fixture_id:855,equipo_local:'Cuervos CSD',equipo_visitante:'Unión la Villa'},config:{},youtube:{},highlightYoutube:{},pedidos:{},
  linea:{medios:[{id:'m',ruta:video,nombre:'v.mp4',duracion:10}],items:[{id:'a',tipo:'clip',medio:'m',nombre:'v',inicio:0,fin:10,max:10}],opciones:{marcador:false,resumen:false}}};
 const j={b:{dir:pdir,raiz,archivo:n=>resolve(pdir,n),highlight(){},lista:()=>({clips:[],highlight:null,partido:P})},d,t:{lista:()=>[],ruta:()=>null}};
 const completos={dir:resolve(dir,'local'),trabajos:new Map([['855',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,actual:null,planillaDe:async()=>({goles:[]}),oauth:{estado:()=>({})}};fs.mkdirSync(completos.dir,{recursive:true});
 const e=new EditorLinea({completos,renderizar:async()=>({ok:false}),generarResumenFn:async(c,f)=>{fs.mkdirSync(resolve(f,'..'),{recursive:true});fs.writeFileSync(f,'x');return f;},obsFn:async()=>null,
  compilarFn:async({salida})=>{fs.writeFileSync(salida+'.parcial.mp4','partido compilado');fs.renameSync(salida+'.parcial.mp4',salida);return {duracion:10,duraciones:[10],marcas:[]};}});
 try{await e.compilar(855,'partido');await e.ultimo;
  assert.equal(j.compilacion.estado,'listo',j.compilacion.mensaje);
  const esperado=resolve(raiz,'Edición 9','Fecha 6',nombreCompilado(P));
  assert.ok(fs.existsSync(esperado),'quedó en la carpeta de la fecha');assert.ok(mismoArchivo(esperado,d.unido.archivo),'es el mismo archivo que usa el Director');
  assert.equal(j.compilacion.exportado,'Edición 9 / Fecha 6 / '+nombreCompilado(P));assert.equal(d.unido.exportado,j.compilacion.exportado);
  assert.ok(!(j.compilacion.avisos||[]).some(a=>/carpeta de la fecha|Sin edición/.test(a)),JSON.stringify(j.compilacion.avisos));
 }finally{e.cerrar();}
}));
