import '../seguridad-pruebas.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import http from 'node:http';
import {estadoCabina} from './cabina.mjs';
import {fuentesClip} from './angulos.mjs';
import {Biblioteca} from './biblioteca.mjs';
import {crearProduccion} from './produccion.mjs';
import {prepararAngulos} from './media.mjs';
import {atenderClips} from './clips-api.mjs';
import {Iphones} from './iphones.mjs';
import {RepeticionOBS} from './obs-repeticion.mjs';
import {ColaRepeticion} from './repeticion.mjs';
import {crearDemoApi} from './demo-api.mjs';
import {pintarVideo} from './vista.mjs';

const temporal=()=>fs.mkdtempSync(join(os.tmpdir(),'cerritos-director5-'));
test('canvas estable no redibuja; iPhone que vuelve recupera la misma URL MJPEG',()=>{
 const anterior=globalThis.document;let borrados=0,fuentes=0,src='';globalThis.document={hidden:false};
 const im={dataset:{},clientWidth:320,clientHeight:180,naturalWidth:640,naturalHeight:360,hasAttribute:()=>!!src,removeAttribute:()=>src='',set src(v){src=v;fuentes++;}};
 const x={clearRect:()=>borrados++},cv={width:320,height:180,getContext:()=>x},box={querySelector:s=>s==='canvas'?cv:im};
 try{const d={puerto:8090,conectado:true,activa:false};pintarVideo(box,d);pintarVideo(box,d);assert.equal(borrados,1);assert.equal(fuentes,1);
  pintarVideo(box,{...d,conectado:false});pintarVideo(box,d);assert.equal(fuentes,2);assert.equal(src,'/vivo/camara/8090');
  globalThis.document.hidden=true;const antes=borrados;pintarVideo(box,d);assert.equal(borrados,antes);
 }finally{if(anterior===undefined)delete globalThis.document;else globalThis.document=anterior;}
});
test('cabina bloquea acciones según grabación, VAR, OBS y control desconectado',()=>{
 const d={camaras:[{nombre:'iPhone 1',conectado:true,grabando:true}],obs:true,var:1,flujo:{fase:'normal'}};
 assert.equal(estadoCabina(d).grabar,true);assert.equal(estadoCabina(d).pausar,false);
 assert.equal(estadoCabina({...d,flujo:{fase:'listo'}}).capturar,true);
 const perdida=estadoCabina({...d,obs:false,errorLiga:'Sin red',camaras:[{nombre:'iPhone 1',conectado:false}]});
 assert.equal(perdida.avisos.length,3);assert.equal(perdida.aire,true);
 assert.equal(estadoCabina(d,true).pausar,true);assert.equal(estadoCabina(d).avisos.length,0);
});
test('ángulos alineados al final, recortes sucesivos y selección inválida',()=>{
 const c={archivo:'cortado.mp4',duracion:4,duracionOriginal:12,recorte:{inicio:3,fin:7},archivos:[{archivo:'1.mp4',camara:'iPhone 1',duracion:12},{archivo:'2.mp4',camara:'iPhone 2',duracion:10}]};
 assert.deepEqual(fuentesClip(c,'ambas').map(f=>[f.archivo,f.inicio,f.duracion]),[['cortado.mp4',0,4],['2.mp4',1,4]]);
 assert.equal(fuentesClip(c,'iPhone 2')[0].inicio,1);assert.throws(()=>fuentesClip(c,'inexistente'),/cámara/);
 assert.throws(()=>fuentesClip({...c,archivos:c.archivos.slice(0,1)},'ambas'),/sola/);
});
test('captura conserva las dos cámaras, selección persiste al reiniciar y un fallo no borra clips',async()=>{
 const dir=temporal();try {
  for(const n of ['iPhone 1','iPhone 2','Al aire'])fs.writeFileSync(join(dir,n+'.mp4'),n);
  const raiz=join(dir,'clips'),partido={fixture_id:77,fecha:'2026-11-02',equipo_local:'Cuervos',equipo_visitante:'3 Leches'};
  const p=crearProduccion({raiz,partido:()=>partido,observar:async()=>({camara:'iPhone 2'}),extraer:async()=>({carpeta:dir,hechos:['iPhone 1','iPhone 2'],segundos:12}),enVar:()=>false,log:()=>{},sonda:async()=>({fps:30,duracion:12}),correr:async()=>{throw Error('Disco ocupado');}});
  const c=await p.guardar();assert.deepEqual(c.archivos.map(a=>a.camara),['iPhone 2','iPhone 1']);
  p.biblioteca().actualizar(c.id,{angulo:'ambas'});
  const b=new Biblioteca({raiz});b.abrir(partido);assert.equal(b.clip(c.id).angulo,'ambas');assert.ok(fs.existsSync(b.archivo(c.archivo)));
  await assert.rejects(prepararAngulos(b,b.clip(c.id),b.archivo(b.auxiliar('aire.mp4')),{correr:async()=>{throw Error('OBS cayó');}}),/OBS/);
  assert.equal(b.lista().clips.length,1);for(const a of c.archivos)assert.ok(fs.existsSync(b.archivo(a.archivo)));
  const obs=await p.guardarResultado('jugada',{carpeta:dir,hechos:['iPhone 1','iPhone 2'],obs:true},{camara:'Al aire'});
  assert.equal(obs.archivos[0].camara,'Al aire');assert.equal(obs.archivos.length,3);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('ambas prepara y concatena dos videos con el mismo fps y duración total',async()=>{
 const dir=temporal();try {
  const c={id:'prueba',archivo:'uno.mp4',duracion:5,fps:60,angulo:'ambas',archivos:[{archivo:'uno.mp4',camara:'1',fps:60},{archivo:'dos.mp4',camara:'2',fps:30}]},llamadas=[];
  const r=await prepararAngulos({archivo:n=>join(dir,n)},c,join(dir,'salida.mp4'),{fps:60,correr:async(args)=>{llamadas.push(args);fs.writeFileSync(args.at(-1),'MP4');}});
  assert.equal(r.duracion,10);assert.equal(llamadas.length,3);assert.ok(llamadas[2].includes('concat'));
  for(const args of llamadas.slice(0,2))assert.equal(args[args.indexOf('-r')+1],'60');
  assert.deepEqual(fs.readdirSync(dir),['salida.mp4']);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('HTTP rechaza cámara inexistente y conserva selección para emisión y highlight',async()=>{
 const dir=temporal(),b=new Biblioteca({raiz:dir});b.abrir({fixture_id:1});const src=join(dir,'src');fs.writeFileSync(src,'video');const c=b.guardar([{ruta:src,camara:'1'},{ruta:src,camara:'2'}],{duracion:5});let emitido;
 const a={biblioteca:()=>b,config:{diseno:'A'},repeticion:{pedir:c=>{emitido=c;return {ok:true};}}};
 const server=http.createServer((q,r)=>atenderClips(q,r,a));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const post=(r,d)=>fetch('http://127.0.0.1:'+server.address().port+'/clips/'+r,{method:'POST',headers:{'X-Cerritos':'1'},body:JSON.stringify(d)});
 try{assert.equal((await post('aire',{id:c.id,angulo:'3'})).status,400);assert.equal(emitido,undefined);assert.equal((await post('actualizar',{id:c.id,angulo:'ambas'})).status,200);await post('aire',{id:c.id,diseno:'B'});assert.equal(emitido.angulo,'ambas');assert.equal(emitido.diseno,'B');}
 finally{await new Promise(r=>server.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
test('iPhone desconectado recupera la grabación deseada al volver, sin afectar al otro',async()=>{
 let conectado=false,grabando=false;const ordenes=[];
 const phones=new Iphones(()=>[8090,8091],{intentos:1,esperar:async()=>{},fetchFn:async(url)=>{const u=new URL(url);if(u.port==='8090'&&!conectado)throw Error('Cable fuera');if(u.pathname==='/grabar'){grabando=true;ordenes.push(u.port);}return {ok:true,json:async()=>({conectado:true,grabando:u.port==='8091'||grabando})};}});
 await phones.aplicar(()=>true);assert.deepEqual(ordenes,[]);assert.equal(phones.estados[0].conectado,false);
 conectado=true;await phones.aplicar(()=>true);assert.deepEqual(ordenes,['8090']);assert.equal(phones.estados[0].grabando,true);
});
test('OBS con error informa, restaura escena y permite reintentar el clip guardado',async()=>{
 let falla=true,vuelta=0;const obs=new RepeticionOBS({pedirFn:async(t)=>{if(t==='GetMediaInputStatus')return {mediaState:falla?'OBS_MEDIA_STATE_ERROR':'OBS_MEDIA_STATE_ENDED'};if(t==='SetCurrentProgramScene')vuelta++;return {};}});
 obs.anterior='Cancha';await assert.rejects(obs.esperar({duracion:1},new AbortController().signal),/guardado/);await obs.volver();assert.equal(vuelta,1);falla=false;await obs.esperar({duracion:1},new AbortController().signal);
});
test('cola evita doble emisión y recupera automáticamente la vuelta tras caída breve de OBS',async()=>{
 let intentos=0,terminar;const listo=new Promise(r=>terminar=r),cola=new ColaRepeticion({enVar:()=>false,pausa:async()=>{},mostrar:async()=>{},esperar:()=>listo,volver:async()=>{if(++intentos<3)throw Error('OBS reiniciando');}});
 cola.pedir({id:'gol'});assert.equal(cola.pedir({id:'gol'}).existente,true);terminar();while(cola.trabajo)await cola.trabajo;assert.equal(intentos,3);assert.equal(cola.resumen().fase,'normal');
});
test('demo completa e independiente: planilla, VAR, decisiones y highlight sin red',async()=>{
 const a=crearDemoApi(),b=crearDemoApi();await a('/liga/login',{});assert.equal((await a('/liga/planilla')).sesion.conectado,true);assert.equal((await b('/liga/planilla')).sesion.conectado,false);
 for(const tenia_razon of [true,false]){await a('/var/clip',{});await a('/var/equipo',{lado:'local'});assert.equal((await a('/estado')).flujo.fase,'listo');await a('/var/reanudar',{tenia_razon});assert.equal((await a('/estado')).grabando,true);}
 await a('/clips/highlight',{});assert.equal((await a('/clips/lista')).highlight.estado,'listo');await assert.rejects(a('/liga/modo',{simulado:false}),/demo/);
});
