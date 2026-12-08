// Detector RF-DETR (ONNX) compartido por main.mjs, prueba_gimbal.mjs y bench.mjs.
// - Proveedor: Mac -> CoreML en formato MLProgram con forma fija (el formato por defecto, NeuralNetwork, no acepta
//   LayerNormalization ni Erf del ViT: esos nodos caian a la CPU en cada bloque y el Mac llegaba a ~10 imagenes/s).
//   Windows -> DirectML. Siempre con respaldo en CPU.
// - Resolucion: la del modelo (se lee de la entrada del ONNX): 576 (original), 512, 448, 384... ver OPTIMIZACION_MAC.md.
// - Preprocesado barato: un solo paso de sharp (decodifica + achica + bordes negros si la imagen es vertical), sin
//   volver a comprimir JPEG, y normalizacion con tabla (LUT) sobre buffers reutilizados.
// - Clases por NOMBRE (clases.json junto al modelo, lo escribe Scripts/exportar_onnx.py): v2/v3 tienen jugador_a/b y
//   arquero_a/b; v4 junta los equipos (jugador/arquero) y cambia los indices.
import fs from 'node:fs';import {resolve,dirname,join,isAbsolute} from 'node:path';
import sharp from 'sharp';import * as ort from 'onnxruntime-node';
import {sesionEnHilo} from './sesion_hilo.mjs';import {borrarAbandonadas,borrarPropias} from './temporales_coreml.mjs';

// Banderas del proveedor CoreML de onnxruntime (coreml_provider_factory.h). En onnxruntime-node SOLO se configuran asi.
export const COREML={SOLO_CPU:0x001,SUBGRAFOS:0x002,SOLO_CON_ANE:0x004,FORMA_FIJA:0x008,MLPROGRAM:0x010,CPU_Y_GPU:0x020};
// Variantes con nombre para config.json ("proveedor") y bench.mjs (--proveedor)
export const VARIANTES={
 'coreml':      [{name:'coreml',coreMlFlags:COREML.MLPROGRAM|COREML.FORMA_FIJA},'cpu'],               // GPU + Neural Engine
 'coreml-gpu':  [{name:'coreml',coreMlFlags:COREML.MLPROGRAM|COREML.FORMA_FIJA|COREML.CPU_Y_GPU},'cpu'], // sin Neural Engine (Mac Intel/AMD)
 'coreml-ane':  [{name:'coreml',coreMlFlags:COREML.MLPROGRAM|COREML.FORMA_FIJA|COREML.SOLO_CON_ANE},'cpu'],
 'coreml-nn':   [{name:'coreml',coreMlFlags:0},'cpu'],                                               // como estaba (NeuralNetwork)
 'dml':['dml','cpu'],'cpu':['cpu'],
};
export const proveedorPorDefecto=()=>process.platform==='darwin'?'coreml':process.platform==='win32'?'dml':'cpu';

// Carpetas donde buscar models/<version>/ (los .onnx estan fuera de git)
export function carpetasModelos(here){return [process.env.CERRITOS_MODELOS,resolve(here,'../models'),'D:/futbol-bot/apps/gimbal-director/models'].filter(Boolean);}
// Si falta la exportacion pedida pero esta el original del mismo modelo, se usa ese (mas lento) y se avisa.
// "v3" + 448 -> .../models/v3/rfdetr-medium-448.onnx ; sin resolucion o 576 sin exportar -> rfdetr-medium.onnx (original)
export function rutaModelo(here,{modelo,resolucion,fp16,porDefecto}={}){
 if(modelo&&(modelo.endsWith('.onnx')||isAbsolute(modelo)))return resolve(here,modelo);
 if(!modelo)return resolve(here,porDefecto);
 const variante=modelo.endsWith('_small')?'small':modelo.endsWith('_nano')?'nano':'medium';
 const nombres=[];if(resolucion)nombres.push(`rfdetr-${variante}-${resolucion}${fp16?'-fp16':''}.onnx`);if(!resolucion||+resolucion===576)nombres.push(`rfdetr-${variante}.onnx`);
 for(const c of carpetasModelos(here))for(const n of nombres){const p=join(c,modelo,n);if(fs.existsSync(p))return p;}
 if(resolucion)for(const c of carpetasModelos(here)){const p=join(c,modelo,`rfdetr-${variante}.onnx`);if(fs.existsSync(p)){console.error(`Falta ${nombres[0]} de ${modelo}: uso el original (mas lento): ${p}`);return p;}}
 throw Error(`No encuentro el modelo ${modelo} ${resolucion||''}${fp16?' fp16':''} (busque ${nombres.join(', ')} en ${carpetasModelos(here).join(' ; ')}). Exportarlo con Scripts/exportar_onnx.py`);
}
// Sin nombres no se puede adivinar la version: exigir nombres o indices explicitos.
export function clasesDe(nombres,override){
 if(override?.balon&&override?.personas)return {balon:override.balon,personas:override.personas,origen:'config.json'};
 if(!nombres)throw Error('Falta clases.json junto al modelo (o clases.balon y clases.personas en config.json)');
 const idx=re=>nombres.map((n,i)=>re.test(n)?i:-1).filter(i=>i>=0);
 return {balon:idx(/^bal[oó]n$/i),personas:idx(/^(jugador|arquero)/i),origen:'clases.json'};
}
const sig=v=>1/(1+Math.exp(-Math.max(-88,Math.min(88,v))));
function iou(a,b){const w=Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0])),h=Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));const n=w*h;return n/((a[2]-a[0])*(a[3]-a[1])+(b[2]-b[0])*(b[3]-b[1])-n||1);}

export async function crearSesion(ruta,opciones={}){if(process.platform!=='darwin')return abrirSesion(ruta,opciones);
 borrarAbandonadas();try{return await abrirSesion(ruta,opciones);}finally{borrarPropias();}}
async function abrirSesion(ruta,{proveedor,hilos=6,log}={}){
 const nombre=proveedor||proveedorPorDefecto();const lista=VARIANTES[nombre]||[nombre,'cpu'];
 const opciones={executionProviders:lista,intraOpNumThreads:hilos,graphOptimizationLevel:'all'};if(log!=null)opciones.logSeverityLevel=log;
 try{return {session:await ort.InferenceSession.create(ruta,opciones),proveedor:nombre};}
 catch(e){if(nombre==='cpu')throw e;console.error(`proveedor ${nombre} no disponible (${e.message.split('\n')[0]}): uso CPU`);
  return {session:await ort.InferenceSession.create(ruta,{executionProviders:['cpu'],intraOpNumThreads:hilos}),proveedor:'cpu (respaldo)'};}
}

// opciones: {ruta, proveedor, hilos, clases (override config.json), umbralBalon, umbralPersona, log}
export async function crearDetector(o){
 sharp.concurrency(o.concurrenciaSharp??1);
 let nombres=null;const archivo=join(dirname(o.ruta),'clases.json');if(fs.existsSync(archivo))nombres=JSON.parse(fs.readFileSync(archivo,'utf8'));
 const CL=clasesDe(nombres,o.clases);if(!CL.balon.length)throw Error('El modelo no tiene clase balon: '+JSON.stringify(nombres));
 const {session,proveedor}=o.hiloInferencia===false?await crearSesion(o.ruta,o):await sesionEnHilo(o.ruta,{proveedor:o.proveedor,hilos:o.hilos,log:o.log});
 const meta=session.inputMetadata?.[0];const dims=meta?.shape||meta?.dimensions;
 let H=576,W=576;if(Array.isArray(dims)&&dims.length===4&&dims.every(Number.isFinite)){H=dims[2];W=dims[3];}else if(o.lado){H=W=o.lado;}
 const usadas=[...CL.balon,...CL.personas],uB=o.umbralBalon??0.45,uP=o.umbralPersona??0.5;
 // imagen entrenada en 16:9 estirada a cuadrado: si el modelo es cuadrado, la referencia es 16:9; si no, su aspecto
 const ASPECTO=W===H?16/9:W/H,n=H*W;
 // normalizacion ImageNet con tabla: x = (v/255 - media)/desv
 const lut=[.485,.456,.406].map((m,c)=>Float32Array.from({length:256},(_,v)=>(v/255-m)/[.229,.224,.225][c]));
 // ORT no acepta SharedArrayBuffer en todas las plataformas. El mensaje copia un tensor (~2.4 MB a 448).
 const buffers=[new Float32Array(n*3),new Float32Array(n*3)];let turno=0;
 const entrada=session.inputNames[0],sDets=session.outputNames.find(s=>s.includes('dets'))||session.outputNames[0],sLab=session.outputNames.find(s=>s.includes('labels'))||session.outputNames[1];
 // jpeg (Buffer) -> {tensor, fx, fw}; fx/fw devuelven coordenadas del modelo a la imagen original (bordes negros)
 async function preparar(jpeg){
  const m=await sharp(jpeg).metadata();const w=m.width,h=m.height;let s=sharp(jpeg),fx=x=>x,fw=v=>v;
  if(w&&h&&w/h<ASPECTO-0.01){const ancho=Math.max(1,Math.round(W*(w/h)/ASPECTO)),izq=Math.floor((W-ancho)/2);
   s=s.resize(ancho,H,{fit:'fill',kernel:'linear'}).extend({left:izq,right:W-ancho-izq,background:'#000'});
   const k=W/ancho,off=izq/W;fx=x=>(x-off)*k;fw=v=>v*k;}
  else s=s.resize(W,H,{fit:'fill',kernel:'linear'});
  const rgb=await s.removeAlpha().toColourspace('srgb').raw().toBuffer();
  const x=buffers[turno^=1],r=lut[0],g=lut[1],b=lut[2];
  for(let k=0,j=0;k<n;k++,j+=3){x[k]=r[rgb[j]];x[n+k]=g[rgb[j+1]];x[2*n+k]=b[rgb[j+2]];}
  return {tensor:new ort.Tensor('float32',x,[1,3,H,W]),fx,fw};}
 function decodificar(out,fx,fw,umbral){
  const B=out[sDets],L=out[sLab],nc=L.dims[2];if(usadas.some(c=>c>=nc))throw Error(`El modelo entrega ${nc} clases y se piden ${usadas}`);
  const found=[];const uMin=Math.min(umbral?.balon??uB,umbral?.persona??uP);
  for(let q=0;q<B.dims[1];q++){let cl=-1,conf=0;for(const c of usadas){const v=L.data[q*nc+c];if(v>conf||cl<0){conf=v;cl=c;}}conf=sig(conf);
   const esBalon=CL.balon.includes(cl);if(conf<(esBalon?(umbral?.balon??uB):(umbral?.persona??uP))||conf<uMin)continue;
   const cx0=B.data[q*4],cy=B.data[q*4+1],w0=B.data[q*4+2],h=B.data[q*4+3];
   if(![cx0,cy,w0,h].every(Number.isFinite)||w0<=0||h<=0||cx0<0||cx0>1||cy<0||cy>1)continue;
   const x=fx(cx0),w=fw(w0);if(x<0||x>1)continue;
   found.push({x,cy,w,h,conf,esBalon,box:[x-w/2,cy-h/2,x+w/2,cy+h/2]});}
  const kept=[];for(const d of found.sort((a,b)=>b.conf-a.conf))if(!kept.some(k=>k.esBalon===d.esBalon&&iou(k.box,d.box)>.5))kept.push(d);
  // personas: punto de los pies (abajo de la caja), que es donde esta la jugada en la cancha
  return {balls:kept.filter(d=>d.esBalon).map(d=>({x:d.x,y:d.cy,w:d.w,h:d.h,conf:d.conf,box:d.box})),
   players:kept.filter(d=>!d.esBalon).map(d=>({x:d.x,y:Math.min(1,d.cy+d.h/2),cy:d.cy,w:d.w,h:d.h,conf:d.conf,box:d.box}))};}
 async function inferir(p,umbral){const t=performance.now();const out=await session.run({[entrada]:p.tensor});const ms=performance.now()-t;
  return {...decodificar(out,p.fx,p.fw,umbral),msInferencia:ms};}
 async function detectar(jpeg,umbral){const t=performance.now();const p=await preparar(jpeg);const msPrep=performance.now()-t;const r=await inferir(p,umbral);return {...r,msPrep};}
 return {session,proveedor,H,W,nombres,clases:CL,ruta:o.ruta,preparar,inferir,detectar};
}

// Ciclo canalizado: mientras el modelo infiere la imagen N, se captura y prepara la N+1, pero empezando lo mas tarde
// posible para que quede lista justo cuando termina la inferencia (imagen nueva = menos retraso, sin perder ritmo).
// capturar() -> {jpeg, t} (t = hora de la imagen); alResultado(frame, detecciones) ; seguir() -> false para terminar.
export async function cicloCanalizado(det,capturar,alResultado,{seguir=()=>true,alError=()=>{}}={}){
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));let estInf=30,estCap=20;
 const traer=async()=>{const t0=performance.now();const f=await capturar();f.prep=await det.preparar(f.jpeg);estCap=0.8*estCap+0.2*(performance.now()-t0);return f;};
 let siguiente=traer().catch(e=>e);
 while(seguir()){const f=await siguiente;if(f instanceof Error){alError(f);await sleep(300);siguiente=traer().catch(e=>e);continue;}
  const t0=performance.now();const inf=det.inferir(f.prep);
  // la siguiente captura arranca para terminar mas o menos cuando termina esta inferencia
  siguiente=sleep(Math.max(0,estInf-estCap-3)).then(traer).catch(e=>e);
  try{const r=await inf;estInf=0.8*estInf+0.2*(performance.now()-t0);await alResultado(f,r);}catch(e){alError(e);}}
}
