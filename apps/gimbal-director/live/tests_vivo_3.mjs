import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {modelosDisponibles,guardarModelo} from './modelos_config.mjs';
import {SeguidorPredictivo} from './prediccion.mjs';
import {argumentosModelo} from './perfiles_modelo.mjs';

export async function runThirdTests(){
 let n=0;const ok=(valor,texto)=>{assert.ok(valor,texto);n++;};
 assert.deepEqual(argumentosModelo('v4_nano'),['--modelo','v4_nano','--resolucion','448']);n++;
 assert.deepEqual(argumentosModelo('v4_small'),['--modelo','v4_small','--resolucion','448']);n++;
 assert.deepEqual(argumentosModelo('v3'),['--modelo','v3']);n++;
 assert.throws(()=>argumentosModelo('../../otro'),/desconocido/);n++;
 const carpeta=resolve('prueba-modelos-'+process.pid),antes=process.env.CERRITOS_MODELOS;
 try{
  await fs.mkdir(carpeta+'/v4_nano',{recursive:true});
  for(const sufijo of ['', '-fp16'])await fs.writeFile(carpeta+'/v4_nano/rfdetr-nano-448'+sufijo+'.onnx','prueba de rutas, sin inferencia');
  process.env.CERRITOS_MODELOS=carpeta;
  const lista=modelosDisponibles(carpeta);
  ok(lista.find(m=>m.id==='v4_nano:448:false')?.ruta===resolve(carpeta,'v4_nano/rfdetr-nano-448.onnx'),'Nano usa nombre y carpeta reales');
  ok(lista.some(m=>m.id==='v4_nano:448:true'),'se puede elegir fp16');
  const archivo=carpeta+'/config.json',original={obsUrl:'ws://prueba',cameras:[{id:'central'}],prediccion:{busqueda:true},modelo:'v3'};
  await fs.writeFile(archivo,JSON.stringify(original));
  await guardarModelo(archivo,carpeta,'v4_nano:448:false');
  const cfg=JSON.parse(await fs.readFile(archivo));
  ok(cfg.modelo==='v4_nano'&&cfg.resolucion===448&&!cfg.fp16,'guarda eleccion exacta');
  assert.deepEqual(cfg.cameras,original.cameras);assert.deepEqual(cfg.prediccion,original.prediccion);n+=2;
  ok(cfg.obsUrl===original.obsUrl&&!cfg.model.includes('D:'),'conserva configuracion y ruta portable');
  await assert.rejects(guardarModelo(archivo,carpeta,'../../otro'),/no disponible/);n++;
  await assert.rejects(guardarModelo(archivo,carpeta,'v4_nano:999:false'),/no disponible/);n++;
  assert.deepEqual(JSON.parse(await fs.readFile(archivo)),cfg);n++;
 }finally{
  if(antes===undefined)delete process.env.CERRITOS_MODELOS;else process.env.CERRITOS_MODELOS=antes;
  // Solo archivos y carpetas creados por esta prueba, sin borrado recursivo.
  for(const sufijo of ['', '-fp16'])await fs.rm(carpeta+'/v4_nano/rfdetr-nano-448'+sufijo+'.onnx',{force:true});
  await fs.rm(carpeta+'/config.json',{force:true});
  await fs.rmdir(carpeta+'/v4_nano');await fs.rmdir(carpeta);
 }
 // Reencontrar cerca de un borde no debe cerrar el angular ni hacerlo oscilar.
 const s=new SeguidorPredictivo({busqueda:true,latenciaCamara:0,angularMin:.2,confirmarTras:.1});
 s.step(0);s.step(.6);s.actualizarZoom(1,2,.6);
 for(let t=.65;t<1.5;t+=.05){s.registrar(0,0,t);s.observe(null,[],t,[{x:.95,y:.5,conf:.95}],1,2);s.step(t);}
 ok(s.zoomDeseado===1,'no cierra mientras la pelota sigue en un borde');
 for(let t=1.5;t<3;t+=.05){s.registrar(0,0,t);s.observe(null,[],t,[{x:.5,y:.5,conf:.95}],1,2);s.step(t);}
 ok(s.zoomDeseado===2,'cierra al confirmar y centrar');
 s.actualizarZoom(2,2,3);s.step(3);
 s.step(3.25);ok(s.zoomDeseado===2,'perdida breve no vuelve a abrir');
 // Un cuadro a 0.5x se interpreta con SU zoom aunque llegue despues de volver a 1x.
 const z=new SeguidorPredictivo({latenciaCamara:0});z.actualizarZoom(2,2,2);
 z.observe(null,[],1,[{x:.6,y:.5,conf:.95}],1,2);
 ok(Math.abs(z.foto.x-.7)<1e-8&&z.zoom===2,'zoom por cuadro y estado actual no se mezclan');
 return n;
}
