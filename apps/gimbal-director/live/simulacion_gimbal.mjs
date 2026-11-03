// Simulador del lazo de seguimiento: pelota "real" -> camara del gimbal (con retraso, rampa y velocidad del motor) ->
// detector a N imagenes/s con retraso -> seguidor -> ordenes. Mide el ERROR DE APUNTADO: distancia de la pelota real
// al centro de la imagen del gimbal (fraccion del ancho), en cada instante.
// Lo usan las pruebas (tests.mjs) y, como programa, compara con y sin prediccion usando detecciones reales:
//   node simulacion_gimbal.mjs [carpeta_cache=D:/futbol-bot/cache/img_1679] [--fps 10] [--latencia 0.15]
import {BallTracker,Seguidor} from './engine.mjs';
import {SeguidorPredictivo} from './prediccion.mjs';

// Coordenadas "mundo" en anchos/altos de la imagen del gimbal. La camara mira al centro C; en la imagen la pelota esta
// en b - C + 0.5. El gimbal real gira a campo*orden (retrasada "latencia", con rampa tau).
// opciones:
//  pelota(t) -> {x,y} | null (null = no existe / oculta)   jugadores(t) -> [{x,y}]   falsos(t, C) -> [{x,y,conf}] (imagen)
//  detecciones(t, C) -> {balls,players} en imagen (reemplaza pelota/jugadores/falsos: datos reales)
//  duracion, fps (detecciones/s), retrasoDeteccion (s desde la foto hasta tener el resultado), real {latencia,campoPan,campoTilt,tau,latenciaCamara}
//  seguidor: 'predictivo' | 'viejo' | instancia ; limites {x:[a,b],y:[a,b]} (o funcion (t,zoom) que los da) del centro de la camara
export function simular(o){
 const real={latencia:0.15,campoPan:0.8,campoTilt:0.8,tau:0.1,latenciaCamara:0.05,...o.real};
 const dur=o.duracion??6,fps=o.fps??10,ret=o.retrasoDeteccion??0.08,dtc=0.05,dts=o.paso??0.005;
 const seg=o.seguidor==='viejo'?new Seguidor(o.opciones):typeof o.seguidor==='object'?o.seguidor:new SeguidorPredictivo(o.opciones);
 const viejo=seg instanceof Seguidor,tracker=new BallTracker();
 let C={x:o.inicio?.x??0.5,y:o.inicio?.y??0.5},V={x:0,y:0},zoom=2;const ordenes=[];const hist=[];
 const ordenEn=t=>{let r={pan:0,tilt:0};for(let i=ordenes.length-1;i>=0;i--)if(ordenes[i].t<=t-real.latencia){r=ordenes[i];break;}return r;};
 const camEn=t=>{for(let i=hist.length-1;i>=0;i--)if(hist[i].t<=t)return hist[i].C;return hist[0]?.C||C;};
 const pend=[];let proxFoto=0,proxCtrl=0;const errores=[],registro=[],reencuentros=[];let fuera=0,muestras=0,buscaDesde=null;
 const lim=o.limites;
 for(let t=0;t<=dur+1e-9;t+=dts){
  // fisica del gimbal
  const u=ordenEn(t),a=1-Math.exp(-dts/real.tau);V.x+=(u.pan*real.campoPan-V.x)*a;V.y+=(u.tilt*real.campoTilt-V.y)*a;C={x:C.x+V.x*dts,y:C.y+V.y*dts};
  if(o.zoom){const objetivo=seg.zoomDeseado??2,factor=2**((seg.c.zoomRate??2)*dts);zoom=objetivo<zoom?Math.max(objetivo,zoom/factor):Math.min(objetivo,zoom*factor);seg.actualizarZoom?.(zoom,2,t);}
  // limites fijos {x,y} o funcion (t,zoom) -> {x,y} (prueba_video: el recorte sigue al cuadro del camarografo)
  const L=typeof lim==='function'?lim(t,zoom):lim;
  if(L){C.x=Math.max(L.x[0],Math.min(L.x[1],C.x));C.y=Math.max(L.y[0],Math.min(L.y[1],C.y));}
  hist.push({t,C,zoom});if(hist.length>4000)hist.splice(0,1000);
  // foto: se pide en proxFoto; la imagen es de hace latenciaCamara; el resultado llega retrasoDeteccion despues
  if(t>=proxFoto-1e-9){const te=t-real.latenciaCamara,Ce=camEn(te);let d;
   const Ze=hist.findLast(h=>h.t<=te)?.zoom??2,ratio=Ze/2;
   if(o.detecciones)d=o.detecciones(te,Ce,ratio);
   else{const b=o.pelota(te);const enImg=b&&{x:(b.x-Ce.x)*ratio+0.5,y:(b.y-Ce.y)*ratio+0.5,conf:0.85};const balls=[];
    if(enImg&&enImg.x>=0&&enImg.x<=1&&enImg.y>=0&&enImg.y<=1){const r=o.ruido??0.004;balls.push({x:enImg.x+r*gauss(),y:enImg.y+r*gauss(),conf:0.85});}
    if(o.falsos)balls.push(...o.falsos(te,Ce));
    const players=(o.jugadores?.(te)||[]).map(p=>({x:(p.x-Ce.x)*ratio+0.5,y:(p.y-Ce.y)*ratio+0.5})).filter(p=>p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1);d={balls,players};}
   pend.push({listo:t+ret,t,d,zoom:Ze});proxFoto+=1/fps;}
  while(pend.length&&pend[0].listo<=t+1e-9){const f=pend.shift();
   if(viejo){const b=tracker.update(f.d.balls,f.t);seg.observe(b,f.d.players,f.t);}else seg.observe(null,f.d.players,f.t,f.d.balls,f.zoom,2);}
  // control a 20 Hz
  if(t>=proxCtrl-1e-9){const r=seg.step(t);ordenes.push({t,pan:r.pan,tilt:r.tilt});seg.registrar?.(r.pan,r.tilt,t);proxCtrl+=dtc;
   const b=o.verdad?o.verdad(t):o.pelota?.(t);
   if(b&&t>=(o.desde??0.5)){const ex=b.x-C.x,ey=b.y-C.y;const e=Math.hypot(ex,ey*9/16);errores.push(e);muestras++;if(Math.abs(ex)>1/zoom||Math.abs(ey)>1/zoom)fuera++;}
   if(seg.fase==='BUSCANDO')buscaDesde??=t;
   else if(seg.fase==='REENCONTRADA'&&buscaDesde!==null){reencuentros.push(t-buscaDesde);buscaDesde=null;}
   if(o.guardarRegistro!==false)registro.push({t,pan:r.pan,tilt:r.tilt,kind:r.kind,zoom,fase:seg.fase,C:{...C},target:seg.target?{...seg.target}:null});}
 }
 const s=[...errores].sort((a,b)=>a-b);const q=p=>s.length?s[Math.min(s.length-1,Math.floor(p*s.length))]:null;
 return {media:s.length?s.reduce((a,b)=>a+b,0)/s.length:null,mediana:q(0.5),p90:q(0.9),fuera:muestras?fuera/muestras:0,muestras,cobertura:muestras/Math.max(1,(dur-(o.desde??.5))/dtc),reencuentros:reencuentros.length,reencontrar_s:reencuentros.length?reencuentros.reduce((a,b)=>a+b,0)/reencuentros.length:null,busqueda_sin_resolver:buscaDesde!==null,registro,seguidor:seg};
}
let semilla=12345;const rnd=()=>((semilla=(semilla*1103515245+12345)&0x7fffffff)/0x7fffffff);
export function gauss(){const u=rnd()||1e-9,v=rnd();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);}
export function reiniciarAzar(s=12345){semilla=s;}
export {rnd};

// ---- Datos reales: cache/<video>/pelota.parquet (trayectoria refinada = verdad) + detecciones.parquet (detector) ----
// La camara del gimbal es una ventana de "zoom" del video completo (ancho = 'ventana' del cuadro). Solo ve las
// detecciones que caen dentro de su ventana.
export async function datosReales(carpeta,ventana=0.45){
 const fs=await import('node:fs/promises');const {load}=await import('../read-cache.mjs');
 const meta=JSON.parse(await fs.readFile(carpeta+'/meta.json','utf8'));
 const pel=await load(carpeta+'/pelota.parquet');const det=await load(carpeta+'/detecciones.parquet');
 return construirDatos(meta,pel,det,ventana);
}
export function construirDatos(meta,pel,det,ventana=.45){
 const W=meta.ancho,H=meta.alto,fps=meta.fps;
 const clases=meta.clases;const esBalon=id=>/^bal[oó]n$/i.test(clases[String(id)]||''),esPersona=id=>/^(jugador|arquero)/i.test(clases[String(id)]||'');
 const k=v=>Number(v);const ancho=ventana*W,alto=ventana*H;// mundo = coordenadas del cuadro / tamano de la ventana
 const verdad=new Map();for(const p of pel)if((p.visible||p.interpolada)&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H)verdad.set(k(p.frame),{x:p.x/ancho,y:p.y/alto});
 const porCuadro=new Map();for(const d of det){const f=k(d.frame);if(!porCuadro.has(f))porCuadro.set(f,{balls:[],players:[]});const e=porCuadro.get(f);
  const cx=(d.x1+d.x2)/2/ancho,cy=(d.y1+d.y2)/2/alto,pie=d.y2/alto;const id=k(d.class_id);
  if(esBalon(id))e.balls.push({x:cx,y:cy,conf:d.conf});else if(esPersona(id)&&d.conf>=0.5)e.players.push({x:cx,y:pie});}
 const primero=pel.reduce((a,p)=>Math.min(a,k(p.frame)),Infinity),ultimo=pel.reduce((a,p)=>Math.max(a,k(p.frame)),-Infinity);
 const cuadro=t=>Math.max(primero,Math.min(ultimo,primero+Math.round(t*fps)));
 const lim={x:[0.5,1/ventana-0.5],y:[0.5,1/ventana-0.5]};
 return {duracion:(ultimo-primero)/fps,limites:lim,cuadro_inicio:primero,cuadro_fin:ultimo,inicio:{x:(verdad.get(primero)?.x)??lim.x[1]/2+0.25,y:(verdad.get(primero)?.y)??0.5},
  verdad:t=>verdad.get(cuadro(t))||null,
  detecciones:(t,C,ratio=1)=>{const e=porCuadro.get(cuadro(t))||{balls:[],players:[]};const a=v=>({...v,x:(v.x-C.x)*ratio+0.5,y:(v.y-C.y)*ratio+0.5});const dentro=v=>v.x>=0&&v.x<=1&&v.y>=0&&v.y<=1;
   return {balls:e.balls.filter(b=>b.conf>=0.3).map(a).filter(dentro),players:e.players.map(a).filter(dentro)};}};
}

if(process.argv[1]&&(import.meta.url===`file:///${process.argv[1].replace(/\\/g,'/')}`||import.meta.url===`file://${process.argv[1]}`)){
 const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
 const carpeta=process.argv[2]&&!process.argv[2].startsWith('--')?process.argv[2]:'D:/futbol-bot/cache/img_1679';
 const datos=await datosReales(carpeta,+arg('--ventana',0.45));
 const fmt=r=>`error medio ${(r.media*100).toFixed(1)} % · mediana ${(r.mediana*100).toFixed(1)} % · p90 ${(r.p90*100).toFixed(1)} % · fuera de cuadro ${(r.fuera*100).toFixed(1)} %`;
 const filas=[];
 for(const fps of (arg('--fps','5,10,15,25')).split(',').map(Number))for(const lat of (arg('--latencia','0.1,0.15,0.2')).split(',').map(Number)){
  const base={...datos,fps,retrasoDeteccion:Math.min(0.9/fps,0.1),real:{latencia:lat,campoPan:0.9,campoTilt:0.9,tau:0.12,latenciaCamara:0.06},desde:1};
  const v=simular({...base,seguidor:'viejo'});const p=simular({...base,seguidor:'predictivo',opciones:{latencia:lat}});
  // prediccion con calibracion equivocada (campo 0.6 en vez de 0.9, latencia supuesta 0.1 menos)
  const m=simular({...base,seguidor:'predictivo',opciones:{latencia:Math.max(0.05,lat-0.1),campoPan:0.6,campoTilt:0.6}});
  filas.push({fps,latencia:lat,viejo:v,pred:p,mal:m});
  console.log(`${String(fps).padStart(2)} det/s, latencia ${lat}s | viejo: ${fmt(v)}\n${' '.repeat(27)}| prediccion: ${fmt(p)}\n${' '.repeat(27)}| pred. mal calibrada: ${fmt(m)}`);}
 if(arg('--json'))(await import('node:fs')).writeFileSync(arg('--json'),JSON.stringify(filas.map(f=>({fps:f.fps,latencia:f.latencia,...Object.fromEntries(['viejo','pred','mal'].map(k=>[k,{media:f[k].media,mediana:f[k].mediana,p90:f[k].p90,fuera:f[k].fuera}]))})),null,1));
}
