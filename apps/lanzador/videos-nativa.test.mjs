import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {resolve} from 'node:path';
import {leerSalida,mensaje,listarVideos,VideosNativa,APP_IPHONE,CARPETA_IPHONE} from './videos-nativa.mjs';
import {marcaIphone,textoEstado,tamano} from './camara-videos-vista.mjs';

const tmp=()=>fs.mkdtempSync(resolve(os.tmpdir(),'videos-nativa-'));
function video(dir,nombre,bytes,haceMs){const r=resolve(dir,nombre);fs.writeFileSync(r,Buffer.alloc(bytes));const t=(Date.now()-haceMs)/1000;fs.utimesSync(r,t,t);return r;}

test('leerSalida: lista, copia, sin iPhone, sin VLC y sin espacio',()=>{
 let r=leerSalida(0,'FREE 1000\nRESERVE 300\nFILE 10 a.mp4\nFILE 20 b c.mp4\n');
 assert.equal(r.estado,'ok');assert.equal(r.libre,1000);assert.deepEqual(r.archivos,{'a.mp4':10,'b c.mp4':20});
 r=leerSalida(0,'FREE 5\nOK a.mp4\nSKIP b.mp4\n');assert.deepEqual(r.ok,['a.mp4']);assert.deepEqual(r.saltados,['b.mp4']);
 assert.equal(leerSalida(2,'ERR no hay iPhone conectado por cable').estado,'sin_iphone');
 assert.equal(leerSalida(3,'ERR la app no está').estado,'sin_app');
 r=leerSalida(4,'FREE 100\nRESERVE 50\nNOSPACE 400 100 a.mp4\n');assert.equal(r.estado,'sin_espacio');assert.equal(r.necesita,450);
 assert.match(mensaje(r),/sin espacio/);assert.equal(leerSalida(1,'ERR copia interrumpida x').error,'copia interrumpida x');
});

test('listarVideos: más nuevo primero, sólo videos, marca el que se está grabando',()=>{
 const d=tmp();video(d,'viejo.mp4',3,60000);video(d,'nuevo.mp4',4,30000);video(d,'nota.txt',1,0);fs.mkdirSync(resolve(d,'.preparando'));
 let v=listarVideos(d);assert.deepEqual(v.map(x=>x.nombre),['nuevo.mp4','viejo.mp4']);assert.ok(v.every(x=>!x.en_curso));
 v=listarVideos(d,{grabando:true});assert.equal(v[0].en_curso,true);assert.equal(v[1].en_curso,false);
 assert.deepEqual(listarVideos(resolve(d,'no-existe')),[]);
});

test('VideosNativa: consulta, copia y copia automática sólo de lo que falta',async()=>{
 const d=tmp(),llamadas=[];video(d,'a.mp4',5,60000);video(d,'b.mp4',7,50000);
 let enTelefono={'a.mp4':5};
 const correr=async args=>{llamadas.push(args);if(args[0]==='--list')return {codigo:0,texto:'FREE 99\n'+Object.entries(enTelefono).map(([n,b])=>`FILE ${b} ${n}`).join('\n')};
  const rutas=args.slice(2);let t='FREE 90\n';for(const r of rutas){const n=r.split(/[\\/]/).pop();t+=(enTelefono[n]?'SKIP ':'OK ')+n+'\n';enTelefono[n]=fs.statSync(r).size;}return {codigo:0,texto:t};};
 const v=new VideosNativa({ayudante:'/x/iphonecam-push',archivoAuto:resolve(d,'auto.json'),correr});
 assert.equal(v.auto,true);
 const lista=listarVideos(d);assert.equal(v.estaEnIphone(lista[0]),null);
 await v.consultar();assert.deepEqual(llamadas[0],['--list',APP_IPHONE,CARPETA_IPHONE]);
 assert.equal(v.estaEnIphone(lista.find(x=>x.nombre==='a.mp4')),true);assert.equal(v.estaEnIphone(lista.find(x=>x.nombre==='b.mp4')),false);
 await v.vigilar([{carpeta:d,grabando:false}]);
 assert.deepEqual(llamadas[1].slice(0,2),[APP_IPHONE,CARPETA_IPHONE]);assert.deepEqual(llamadas[1].slice(2).map(r=>r.split(/[\\/]/).pop()),['b.mp4']);
 await v.vigilar([{carpeta:d,grabando:false}]);assert.equal(llamadas.length,2,'nada más que copiar');
 // grabando: el más nuevo no se copia
 video(d,'c.mp4',9,0);await v.vigilar([{carpeta:d,grabando:true}]);assert.equal(llamadas.length,2);
 // apagada: no copia
 v.ponerAuto(false);assert.equal(JSON.parse(fs.readFileSync(resolve(d,'auto.json'),'utf8')).auto,false);
 await v.vigilar([{carpeta:d,grabando:false}],Date.now()+10000);assert.equal(llamadas.length,2);
 const r=v.resumen(listarVideos(d));assert.equal(r.auto,false);assert.equal(r.iphone.estado,'ok');
});

test('VideosNativa: sin iPhone reintenta en un minuto y una operación a la vez',async()=>{
 const d=tmp();video(d,'a.mp4',5,60000);let n=0,soltar;
 const v=new VideosNativa({ayudante:'/x',archivoAuto:resolve(d,'auto.json'),correr:async()=>{n++;if(n===2)await new Promise(r=>soltar=r);return {codigo:2,texto:'ERR no hay iPhone conectado por cable'};}});
 await v.vigilar([{carpeta:d,grabando:false}]);assert.equal(n,1);assert.equal(v.ultimo.estado,'sin_iphone');
 await v.vigilar([{carpeta:d,grabando:false}]);assert.equal(n,1,'espera un minuto');
 const p=v.consultar();await assert.rejects(v.consultar(),/en curso/);soltar();await p;
 assert.equal(new VideosNativa({ayudante:null,archivoAuto:resolve(d,'x.json')}).resumen([]).ayudante,false);
 await assert.rejects(new VideosNativa({ayudante:null,archivoAuto:resolve(d,'x.json')}).consultar(),/libimobiledevice/);
});

test('vista: marcas y estado',()=>{
 assert.equal(marcaIphone({en_iphone:true}).texto,'✓ en el iPhone');assert.equal(marcaIphone({en_iphone:false}).texto,'falta');
 assert.equal(marcaIphone({en_curso:true}).texto,'grabando…');assert.equal(marcaIphone({en_iphone:false},{total:1}).texto,'en cola');
 assert.match(textoEstado({ayudante:false}),/libimobiledevice/);assert.match(textoEstado({ayudante:true,copiando:{total:2,bytes:2*1024**3}}),/2 video.*2\.0 GB/);
 assert.match(textoEstado({ayudante:true,iphone:{libre:1024**3}}),/1\.0 GB libres/);assert.equal(tamano(5*1024**2),'5 MB');
});

test('pestaña iPhone: reloj y cámaras nativas',async()=>{
 const {reloj,nativasDe}=await import('./iphone-vista.mjs');
 assert.equal(reloj(65),'01:05');assert.equal(reloj(3725),'1:02:05');assert.equal(reloj(-3),'00:00');
 assert.deepEqual(nativasDe({camaras:[{puerto:8090},{puerto:8091,nativa:true}]}).map(c=>c.puerto),[8091]);assert.deepEqual(nativasDe(null),[]);
});
