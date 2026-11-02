// Mide el detector en este computador (sin OBS): ms por imagen, proveedor usado y, si hay etiquetas, recall de balon.
// Uso:
//   node bench.mjs --modelo v3                       velocidad con imagen sintetica, proveedor por defecto
//   node bench.mjs --modelo v3 --resolucion 384,448,512,576 --proveedor todos
//   node bench.mjs --modelo v3 --resolucion 448 --fp16
//   node bench.mjs --modelo v3 --resolucion 448 --imagenes D:/futbol-bot/dataset_eval_v4/dia/test   (+ recall)
//   node bench.mjs --modelo ruta/al/modelo.onnx
// Memoria: rss_mb = memoria total del proceso; rss_sesion_mb = lo que sumo cargar y calentar esa sesion (correr una
//   resolucion/proveedor por vez para medirla limpia).
// Opciones: --rep N (repeticiones de velocidad, 30), --hilos N, --sharp N, --json archivo (guarda los resultados),
//   --log (muestra en la consola como reparte CoreML el modelo: buscar "number of partitions" y "nodes supported").
// --proveedor: coreml (MLProgram, GPU+Neural Engine) | coreml-gpu | coreml-ane | coreml-nn (como estaba) | dml | cpu |
//   todos (Mac: coreml-nn, coreml, coreml-gpu, cpu; Windows: dml, cpu).
import fs from 'node:fs/promises';import {existsSync} from 'node:fs';import {resolve,dirname,join} from 'node:path';import {fileURLToPath} from 'node:url';import os from 'node:os';
import sharp from 'sharp';
import {crearDetector,rutaModelo,proveedorPorDefecto} from './detector.mjs';
const here=dirname(fileURLToPath(import.meta.url));const cfg=JSON.parse(await fs.readFile(resolve(here,'config.json'),'utf8'));
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0&&process.argv[i+1]&&!process.argv[i+1].startsWith('--')?process.argv[i+1]:d;};
const tiene=n=>process.argv.includes(n);
// compatibilidad con el uso viejo: node bench.mjs carpeta [repeticiones]
const viejo=process.argv[2]&&!process.argv[2].startsWith('--')?process.argv[2]:null;
const modelo=arg('--modelo',null),resoluciones=(arg('--resolucion','')||'').split(',').filter(Boolean),fp16=tiene('--fp16');
const rep=+arg('--rep',viejo?process.argv[3]||3:30),hilos=+arg('--hilos',cfg.hilos||6),carpeta=arg('--imagenes',viejo);
let provs=arg('--proveedor',cfg.proveedor||proveedorPorDefecto());
if(provs==='todos')provs=process.platform==='darwin'?'coreml-nn,coreml,coreml-gpu,cpu':process.platform==='win32'?'dml,cpu':'cpu';
const rutas=(resoluciones.length?resoluciones:[null]).map(r=>rutaModelo(here,{modelo,resolucion:r,fp16,porDefecto:cfg.model}));
console.log(`equipo: ${os.platform()} ${os.arch()} · ${os.cpus()[0]?.model} x${os.cpus().length} · node ${process.version}`);

// ---- etiquetas COCO (si la carpeta trae _annotations.coco.json) ----
async function cargarEtiquetas(dir){const f=join(dir,'_annotations.coco.json');if(!existsSync(f))return null;const d=JSON.parse(await fs.readFile(f,'utf8'));
 const cat=Object.fromEntries(d.categories.map(c=>[c.id,c.name]));const por=new Map(d.images.map(i=>[i.id,{archivo:i.file_name,W:i.width,H:i.height,balones:[],personas:[]}]));
 for(const a of d.annotations){const im=por.get(a.image_id);if(!im)continue;const n=cat[a.category_id];const [x,y,w,h]=a.bbox;const caja={cx:(x+w/2)/im.W,cy:(y+h/2)/im.H,w:w/im.W,h:h/im.H};
  if(/^bal[oó]n$/i.test(n))im.balones.push(caja);else if(/^(jugador|arquero)/i.test(n))im.personas.push(caja);}
 return [...por.values()];}
// balon acertado: centro de la prediccion a menos de max(1 tamano de pelota, 1 % del ancho) del centro etiquetado
const acierta=(p,g)=>Math.hypot(p.x-g.cx,(p.y-g.cy)*9/16)<=Math.max(Math.max(g.w,g.h*9/16),0.01);
function iou(a,b){const ax1=a.x-a.w/2,ay1=a.cy-a.h/2,bx1=b.cx-b.w/2,by1=b.cy-b.h/2;const w=Math.max(0,Math.min(ax1+a.w,bx1+b.w)-Math.max(ax1,bx1)),h=Math.max(0,Math.min(ay1+a.h,by1+b.h)-Math.max(ay1,by1));return w*h/(a.w*a.h+b.w*b.h-w*h||1);}
function evaluar(res,ets,umbral){let gt=0,tp=0,fp=0,pgt=0,ptp=0;const confs=[];
 for(const [i,e] of ets.entries()){const r=res[i];const balls=r.balls.filter(b=>b.conf>=umbral);const usadas=new Set();
  for(const g of e.balones){gt++;let mejor=-1;for(const [k,b] of balls.entries())if(!usadas.has(k)&&acierta(b,g)&&(mejor<0||b.conf>balls[mejor].conf))mejor=k;if(mejor>=0){usadas.add(mejor);tp++;confs.push(balls[mejor].conf);}}
  fp+=balls.length-usadas.size;
  const pers=r.players.filter(p=>p.conf>=0.5),pu=new Set();for(const g of e.personas){pgt++;const k=pers.findIndex((p,j)=>!pu.has(j)&&iou(p,g)>=0.5);if(k>=0){pu.add(k);ptp++;}}}
 return {balones:gt,recall:gt?tp/gt:null,precision:tp+fp?tp/(tp+fp):null,falsos_por_imagen:fp/ets.length,conf_media:confs.length?confs.reduce((a,b)=>a+b)/confs.length:null,recall_personas:pgt?ptp/pgt:null};}

const resultados=[];
let imagenes=[];if(carpeta){imagenes=(await fs.readdir(carpeta)).filter(f=>/\.(jpe?g|png)$/i.test(f)).sort();}
const etiquetas=carpeta?await cargarEtiquetas(carpeta):null;
// imagen sintetica 1920x1080 (la velocidad de RF-DETR no depende del contenido)
const sintetica=await sharp({create:{width:1920,height:1080,channels:3,noise:{type:'gaussian',mean:110,sigma:50}}}).jpeg({quality:85}).toBuffer();
for(const ruta of rutas)for(const proveedor of provs.split(',')){
 const rss0=process.memoryUsage().rss;const t0=performance.now();let det;try{det=await crearDetector({ruta,proveedor,hilos,concurrenciaSharp:+arg('--sharp',1),hiloInferencia:!tiene('--sin-hilo'),clases:cfg.clases,log:tiene('--log')?1:undefined});}catch(e){console.log(`${ruta} ${proveedor}: NO CARGA (${e.message.split('\n')[0]})`);process.exitCode=1;continue;}
 const carga=performance.now()-t0;
 const jpeg=imagenes.length?await fs.readFile(join(carpeta,imagenes[0])):sintetica;
 for(let k=0;k<3;k++)await det.detectar(jpeg);// calentar (CoreML compila en la primera)
 const rss1=process.memoryUsage().rss;
 const prep=[],inf=[];for(let k=0;k<rep;k++){const r=await det.detectar(jpeg);prep.push(r.msPrep);inf.push(r.msInferencia);}
 // canalizado: preparar la siguiente mientras infiere (como en el vivo)
 const tc=performance.now();let pend=det.preparar(jpeg);for(let k=0;k<rep;k++){const p=await pend;const i=det.inferir(p);pend=det.preparar(jpeg);await i;}await pend;const canal=(performance.now()-tc)/rep;
 const med=a=>{const s=[...a].sort((x,y)=>x-y);return s[s.length>>1];},p90=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length*.9)];};
 const fila={modelo:ruta.split(/[\\/]/).slice(-2).join('/'),entrada:`${det.W}x${det.H}`,proveedor:det.proveedor,hilo_inferencia:!tiene('--sin-hilo'),hilos,sharp:sharp.concurrency(),equipo:os.cpus()[0]?.model,fecha:new Date().toISOString(),carga_s:+(carga/1000).toFixed(1),
  ms_prep:+med(prep).toFixed(1),ms_inferencia:+med(inf).toFixed(1),ms_inferencia_p90:+p90(inf).toFixed(1),ms_ciclo_canalizado:+canal.toFixed(1),imagenes_por_s:+(1000/canal).toFixed(1),rss_mb:Math.round(process.memoryUsage().rss/2**20),rss_sesion_mb:Math.round((rss1-rss0)/2**20),clases:det.clases.origen};
 if(etiquetas){const res=[];const ets=etiquetas.filter(e=>imagenes.includes(e.archivo));
  for(const e of ets)res.push(await det.detectar(await fs.readFile(join(carpeta,e.archivo)),{balon:0.2,persona:0.5}));
  for(const u of [0.3,0.45])fila['balon@'+u]=Object.fromEntries(Object.entries(evaluar(res,ets,u)).map(([k,v])=>[k,v==null?null:+v.toFixed(3)]));}
 else if(imagenes.length){for(const f of imagenes.slice(0,10)){const r=await det.detectar(await fs.readFile(join(carpeta,f)));console.log(' ',f,'personas',r.players.length,'balon',r.balls.map(b=>+b.conf.toFixed(2)));}}
 resultados.push(fila);console.log(JSON.stringify(fila));await det.session.release?.();
}
if(arg('--json'))await fs.writeFile(arg('--json'),JSON.stringify(resultados,null,1));
