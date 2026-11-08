// Mide la velocidad de los detectores RF-DETR del gimbal en ESTE PC, por el mismo camino que la app
// (gimbal-director/live/detector.mjs: sharp + onnxruntime-node en un hilo aparte).
//
//   node medir_detectores.mjs                       -> Nano 2.0 y Medium v3, CPU (y DirectML si no hay gpu.lock)
//   node medir_detectores.mjs --modelos nano --proveedores cpu --hilos 4,6 --n 50
//   opciones: --cuadros <carpeta con jpg>  --salida <json>  --warmup 5  --forzar-dml (ignora gpu.lock)
//
// Cada combinacion (modelo x proveedor x hilos) corre en un proceso hijo propio para medir su RAM (RSS) sin mezclar.
// Si no hay carpeta de cuadros, usa ruido. Los .onnx van en gimbal-director/models/<carpeta>/ (fuera de git) con su
// clases.json al lado (detector.mjs lo lee de la misma carpeta).
import fs from 'node:fs';import os from 'node:os';import {spawn} from 'node:child_process';
import {join,dirname,resolve} from 'node:path';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';

const here=dirname(fileURLToPath(import.meta.url));
const LIVE=resolve(here,'../gimbal-director/live');
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0&&process.argv[i+1]!==undefined?process.argv[i+1]:d;};
const tiene=n=>process.argv.includes(n);
const GPU_LOCK=process.env.CERRITOS_GPU_LOCK||'D:/futbol-bot/gpu.lock';
const MODELOS={
 nano:  {nombre:'Nano 2.0 (2 clases)',modelo:'v9_2c_nano',resolucion:448,fp16:true},
 medium:{nombre:'Medium v3 (8 clases)',modelo:'medium_v3',resolucion:448,fp16:true},
};
const CUADROS=arg('--cuadros','D:/Cerritos-entregas/camara-pc/cuadros_medicion');
const pct=(a,p)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.floor(p/100*s.length))];};
const r1=v=>v==null?null:Math.round(v*10)/10;
const MB=b=>Math.round(b/1048576);

// ---------------- proceso hijo: una medicion ----------------
async function medirUno(){
 const {crearDetector,rutaModelo,cicloCanalizado}=await import(new URL('file:///'+join(LIVE,'detector.mjs').replace(/\\/g,'/')).href);
 const sharp=createRequire(join(LIVE,'package.json'))('sharp');
 const M=MODELOS[arg('--modelo')],proveedor=arg('--proveedor'),hilos=+arg('--hilos',4),N=+arg('--n',50),WU=+arg('--warmup',5);
 let pico=process.memoryUsage().rss;const muestreo=setInterval(()=>{pico=Math.max(pico,process.memoryUsage().rss);},25);
 // cuadros: jpg reales o ruido 960x540
 let jpegs=[],fuente='ruido';
 if(fs.existsSync(CUADROS)){jpegs=fs.readdirSync(CUADROS).filter(f=>/\.jpe?g$/i.test(f)).sort().map(f=>fs.readFileSync(join(CUADROS,f)));if(jpegs.length)fuente=CUADROS;}
 if(!jpegs.length)for(let i=0;i<8;i++){const b=Buffer.alloc(960*540*3);for(let k=0;k<b.length;k++)b[k]=Math.random()*256|0;
  jpegs.push(await sharp(b,{raw:{width:960,height:540,channels:3}}).jpeg({quality:80}).toBuffer());}
 const rssAntes=process.memoryUsage().rss;
 const ruta=rutaModelo(LIVE,{modelo:M.modelo,resolucion:M.resolucion,fp16:M.fp16});
 let t=performance.now();
 const det=await crearDetector({ruta,proveedor,hilos});
 const msCarga=performance.now()-t;const rssCargado=process.memoryUsage().rss;
 const meta=det.session.inputMetadata?.[0]||{};
 t=performance.now();const primera=await det.detectar(jpegs[0]);const msPrimera=performance.now()-t;
 // sanity: detecciones en 5 cuadros repartidos (umbrales por defecto del detector: balon 0.45, persona 0.5)
 const muestra=[];for(const i of [0,10,20,30,40].filter(i=>i<jpegs.length)){const d=await det.detectar(jpegs[i]);
  muestra.push({cuadro:i+1,balones:d.balls.length,jugadores:d.players.length,confBalon:d.balls[0]?r1(d.balls[0].conf*100)/100:null});}
 for(let i=0;i<WU;i++)await det.detectar(jpegs[i%jpegs.length]);
 // secuencial: preparar + inferir cuadro a cuadro
 const tot=[],inf=[],prep=[];
 for(let i=0;i<N;i++){const t0=performance.now();const d=await det.detectar(jpegs[i%jpegs.length]);tot.push(performance.now()-t0);inf.push(d.msInferencia);prep.push(d.msPrep);}
 // canalizado (como la app: cicloCanalizado prepara el siguiente mientras infiere)
 let k=0,hechos=0;const t1=performance.now();
 await cicloCanalizado(det,async()=>({jpeg:jpegs[(k++)%jpegs.length],t:performance.now()/1000}),async()=>{hechos++;},{seguir:()=>hechos<N,alError:e=>{throw e;}});
 const msCanal=performance.now()-t1;
 clearInterval(muestreo);pico=Math.max(pico,process.memoryUsage().rss);
 try{await det.session.release?.();}catch{}
 const fpsCanal=hechos/(msCanal/1000);
 const res={modelo:arg('--modelo'),nombre:M.nombre,archivo:ruta,proveedorPedido:proveedor,proveedorReal:det.proveedor,hilos,
  entrada:{nombre:det.session.inputNames[0],tipo:meta.type||null,forma:meta.shape||meta.dimensions||null,W:det.W,H:det.H},
  salidas:det.session.outputNames,clases:det.nombres,indices:{balon:det.clases.balon,personas:det.clases.personas,origen:det.clases.origen},
  fuente,cuadros:N,warmup:WU,msCarga:r1(msCarga),msPrimera:r1(msPrimera),
  primera:{balones:primera.balls.length,jugadores:primera.players.length},
  msPorCuadro:{p50:r1(pct(tot,50)),p90:r1(pct(tot,90)),max:r1(Math.max(...tot)),media:r1(tot.reduce((a,b)=>a+b,0)/N)},
  msInferencia:{p50:r1(pct(inf,50)),p90:r1(pct(inf,90)),max:r1(Math.max(...inf))},
  msPrep:{p50:r1(pct(prep,50)),p90:r1(pct(prep,90))},
  fpsSecuencial:r1(1000/pct(tot,50)),fpsCanalizado:r1(fpsCanal),llega10Hz:fpsCanal>=10,
  rssMB:{antes:MB(rssAntes),cargado:MB(rssCargado),pico:MB(pico),modeloAprox:MB(pico-rssAntes)},
  muestra};
 process.stdout.write('\n@@RESULTADO@@'+JSON.stringify(res)+'\n');
 process.exit(0);
}

// ---------------- proceso padre: orquesta ----------------
function correrHijo(a){return new Promise(ok=>{const p=spawn(process.execPath,[fileURLToPath(import.meta.url),'--uno',...a],{stdio:['ignore','pipe','pipe']});
 let out='',err='';p.stdout.on('data',d=>out+=d);p.stderr.on('data',d=>{err+=d;process.stderr.write(d);});
 p.on('exit',c=>{const l=out.split('\n').find(s=>s.startsWith('@@RESULTADO@@'));
  ok(l?JSON.parse(l.slice(13)):{error:(err.trim().split('\n').pop()||'codigo '+c).slice(0,400),args:a});});});}

async function principal(){
 const libreMB=MB(os.freemem()),totalMB=MB(os.totalmem());const gpuLock=fs.existsSync(GPU_LOCK);
 const pocaRam=libreMB<3072;
 let proveedores=arg('--proveedores',null)?.split(',')||(gpuLock&&!tiene('--forzar-dml')?['cpu']:['cpu','dml']);
 if(gpuLock&&!tiene('--forzar-dml'))proveedores=proveedores.filter(p=>p!=='dml');
 if(pocaRam)proveedores=['cpu'];
 const modelos=arg('--modelos','nano,medium').split(',');const listaHilos=arg('--hilos','4').split(',').map(Number);
 const avisos=[];
 if(gpuLock)avisos.push(`existe ${GPU_LOCK}: la GPU la usa el bot, no se mide DirectML`);
 if(pocaRam)avisos.push(`solo ${libreMB} MB libres (<3 GB): solo CPU, un modelo a la vez`);
 console.log(`RAM libre ${libreMB}/${totalMB} MB · gpu.lock ${gpuLock?'SI':'no'} · proveedores ${proveedores.join(',')} · hilos ${listaHilos.join(',')}`);
 for(const a of avisos)console.log('aviso: '+a);
 const resultados=[];
 for(const m of modelos)for(const pr of proveedores)for(const h of (pr==='cpu'?listaHilos:[listaHilos[0]])){
  console.log(`\n== ${m} · ${pr} · ${h} hilos ...`);
  // el candado puede aparecer a mitad de la medicion: se revisa antes de cada corrida en GPU
  if(pr==='dml'&&fs.existsSync(GPU_LOCK)&&!tiene('--forzar-dml')){console.log('  omitido: aparecio '+GPU_LOCK);resultados.push({modelo:m,proveedorPedido:pr,omitido:'gpu.lock'});continue;}
  const r=await correrHijo(['--modelo',m,'--proveedor',pr,'--hilos',String(h),'--n',arg('--n','50'),'--warmup',arg('--warmup','5')]);
  resultados.push(r);
  if(r.error){console.log('  ERROR: '+r.error);continue;}
  console.log(`  ${r.proveedorReal} · carga ${r.msCarga} ms · 1a ${r.msPrimera} ms · por cuadro p50 ${r.msPorCuadro.p50} p90 ${r.msPorCuadro.p90} max ${r.msPorCuadro.max} ms`+
   ` (inferencia p50 ${r.msInferencia.p50}, prep ${r.msPrep.p50}) · ${r.fpsCanalizado} cuadros/s canalizado · RSS pico ${r.rssMB.pico} MB · 10 Hz: ${r.llega10Hz?'SI':'NO'}`);
  console.log('  muestra: '+r.muestra.map(s=>`#${s.cuadro} ${s.balones}b/${s.jugadores}j`).join('  '));
 }
 const salida=arg('--salida','D:/Cerritos-entregas/camara-pc/mediciones_detectores.json');
 const doc={fecha:new Date().toISOString(),pc:{cpu:os.cpus()[0]?.model,nucleosLogicos:os.cpus().length,ramTotalMB:totalMB,ramLibreMB:libreMB},
  node:process.version,gpuLock,avisos,cuadros:CUADROS,resultados};
 fs.mkdirSync(dirname(salida),{recursive:true});fs.writeFileSync(salida,JSON.stringify(doc,null,1));
 console.log('\nresultados en '+salida);
}

if(tiene('--uno'))await medirUno();else await principal();
