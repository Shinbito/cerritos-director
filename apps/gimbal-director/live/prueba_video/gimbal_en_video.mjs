// Prueba del gimbal automatico con un video pregrabado de la liga.
//
// Referencia (ver PRUEBA_VIDEO.md): el video lo grabo un camarografo que mueve la camara. Con su movimiento
// (movimiento_humano.parquet, de movimiento_camara.py) se arma un MUNDO ESTABILIZADO en angulos: cada pelota/jugador
// detectado en el cuadro k queda en  angulo = pose_humano(k) + atan(pixel/f). En ese mundo se pone un gimbal VIRTUAL
// (una camara con campo de vision = ventana x el del video) manejado por el MISMO seguidor que usa la app en vivo
// (crearSeguidor(config.json) de prediccion.mjs) dentro del simulador de lazo cerrado de simulacion_gimbal.mjs (retraso,
// rampa y velocidad del motor; detector a N/s con retraso). El gimbal solo "ve" lo que el camarografo grabo: las
// detecciones que caen dentro de su recorte y del cuadro del video. Asi gimbal y humano apuntan en el mismo mundo y
// se comparan sus velocidades angulares (grados/s) en el mismo instante: los dos intentan tener la pelota al centro.
//
// node prueba_video/gimbal_en_video.mjs --cache D:/futbol-bot/cache/<partido> [--salida carpeta] [--config config.json]
//   [--ventana 1] [--fps 20] [--latencia 0.15] [--tau 0.12] [--ventana-s 10]
// correr({..., ajustes:{respuesta:2}}) cambia parametros de "prediccion" sobre config.json (barrido.mjs).
import fs from 'node:fs/promises';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {load} from '../../read-cache.mjs';
import {simular} from '../simulacion_gimbal.mjs';
import {filtroCancha} from '../filtro_pelota.mjs';
import {crearSeguidor} from '../prediccion.mjs';
import {comparar,ventanas,calidadSeguimiento,remuestrear,suavizar,derivada,media,cuantil,pearson} from './metricas.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const grad=r=>r*180/Math.PI;

// Mundo estabilizado: pose del humano por cuadro (pan, tilt en rad; f en px) -> coordenadas del simulador
// (x en anchos del recorte del gimbal, y en altos). W,H = tamano del video; ventana = ancho del recorte / ancho del video
// al zoom inicial (f0).
export function crearMundo({W,H,f0,ventana}){const Wg=2*Math.atan(ventana*(W/2)/f0),Hg=2*Math.atan(ventana*(H/2)/f0);
 return {Wg,Hg,
  aMundo:(pose,u,v)=>({x:(pose.pan+Math.atan((u-W/2)/pose.f))/Wg,y:(pose.tilt+Math.atan((v-H/2)/pose.f))/Hg}),
  aVideo:(pose,x,y)=>({u:W/2+pose.f*Math.tan(x*Wg-pose.pan),v:H/2+pose.f*Math.tan(y*Hg-pose.tilt)}),
  // el centro del recorte del gimbal no puede salir del cuadro del humano (fuera de el no hay video)
  limites:pose=>{const hx=Math.atan(W/2/pose.f)/Wg,hy=Math.atan(H/2/pose.f)/Hg,cx=pose.pan/Wg,cy=pose.tilt/Hg;return {x:[cx-hx,cx+hx],y:[cy-hy,cy+hy]};}};}

export async function correr(o){
 const meta=JSON.parse(await fs.readFile(o.cache+'/meta.json','utf8'));
 const W=meta.ancho,H=meta.alto,fpsV=meta.fps,ini=meta.cuadro_inicio;
 const dirMov=o.movimiento??o.salida;// movimiento del humano (se comparte entre modos)
 const mov=await load(dirMov+'/movimiento_humano.parquet');const infoMov=JSON.parse(await fs.readFile(dirMov+'/movimiento_humano.json','utf8'));
 const n=mov.length,pose=mov.map(m=>({pan:m.pan_rad,tilt:m.tilt_rad,f:m.f_px}));
 const f0=(W/2)/Math.tan(infoMov.fov*Math.PI/360),ventana=o.ventana??1;
 const mundo=crearMundo({W,H,f0,ventana});const WgD=grad(mundo.Wg),HgD=grad(mundo.Hg);
 const k=t=>Math.max(0,Math.min(n-1,Math.round(t*fpsV)));
 // pelota "verdad" (trayectoria refinada del pipeline) y detecciones, en mundo
 const pel=await load(o.cache+'/pelota.parquet');const verdad=new Map();
 for(const p of pel){const i=Number(p.frame)-ini;if(i<0||i>=n)continue;if((p.visible||p.interpolada)&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=W&&p.y>=0&&p.y<=H)verdad.set(i,{...mundo.aMundo(pose[i],p.x,p.y),u:p.x,v:p.y});}
 const det=await load(o.cache+'/detecciones.parquet',['frame','x1','y1','x2','y2','conf','class_id']);
 const clases=meta.clases,esBalon=id=>/^bal[oó]n$/i.test(clases[String(id)]||''),esPersona=id=>/^(jugador|arquero)/i.test(clases[String(id)]||'');
 const porCuadro=new Map();
 for(const d of det){const i=Number(d.frame)-ini;if(i<0||i>=n)continue;const id=Number(d.class_id);const balon=esBalon(id);
  if(!(balon&&d.conf>=0.3)&&!(esPersona(id)&&d.conf>=0.5))continue;if(!porCuadro.has(i))porCuadro.set(i,{balls:[],players:[]});const e=porCuadro.get(i);
  if(balon)e.balls.push({...mundo.aMundo(pose[i],(d.x1+d.x2)/2,(d.y1+d.y2)/2),conf:d.conf});else e.players.push(mundo.aMundo(pose[i],(d.x1+d.x2)/2,d.y2));}
 const cfg=JSON.parse(await fs.readFile(o.config,'utf8'));if(o.ajustes||o.modo)cfg.prediccion={...(cfg.prediccion||{}),...(o.modo?{modo:o.modo}:{}),...(o.ajustes||{})};const pr=cfg.prediccion||{};
 const seguidor=await crearSeguidor(cfg);// el mismo de main.mjs
 // Filtro "fuera de la cancha" (lo usa el modo suave): en vivo sale de la calibracion del gimbal; aqui, de la homografia
 // imagen->metros del pipeline (cancha_suave.parquet, calidad >= 0.8, la mas cercana a +-12 cuadros). Es ruidosa (13 % de la pelota real cae a mas de 3 m afuera): margen 10 m.
 let Hs=null;try{const cs=await load(o.cache+'/cancha_suave.parquet');Hs=new Map();for(const h of cs)if(h.calidad>=0.8&&Number.isFinite(h.h0))Hs.set(Number(h.frame)-ini,[0,1,2,3,4,5,6,7,8].map(i=>h['h'+i]));}catch{}
 const Hen=i=>{if(!Hs)return null;for(let d=0;d<=12;d++){const h=Hs.get(i-d)??Hs.get(i+d);if(h)return h;}return null;};
 if(Hs&&seguidor.usarFiltroCancha)seguidor.usarFiltroCancha(filtroCancha((wx,wy,t)=>{const i=k(t),H=Hen(i);if(!H)return null;const v=mundo.aVideo(pose[i],wx,wy);
  const w=H[6]*v.u+H[7]*v.v+H[8];return {x:(H[0]*v.u+H[1]*v.v+H[2])/w,y:(H[3]*v.u+H[4]*v.v+H[5])/w};},{margen:o.margenCancha??10}));
 // gimbal "real" del simulador = la calibracion que dice config.json (supuesto: bien calibrado) + rampa tau
 const real={latencia:o.latencia??pr.latencia??0.15,campoPan:pr.campoPan??0.8,campoTilt:pr.campoTilt??0.8,tau:o.tau??0.12,latenciaCamara:pr.latenciaCamara??0.06};
 const fps=o.fps??20,dur=(n-1)/fpsV;
 const v0=verdad.get(0)||{x:pose[0].pan/mundo.Wg,y:pose[0].tilt/mundo.Hg};
 const dentro=v=>v.x>=0&&v.x<=1&&v.y>=0&&v.y<=1;
 const r=simular({duracion:dur,fps,retrasoDeteccion:Math.min(0.9/fps,0.1),paso:0.01,desde:1,real,seguidor,zoom:!!(seguidor.c?.busqueda),inicio:{x:v0.x,y:v0.y},
  limites:t=>mundo.limites(pose[k(t)]),verdad:t=>verdad.get(k(t))||null,
  detecciones:(t,C,ratio=1)=>{const e=porCuadro.get(k(t))||{balls:[],players:[]};const a=v=>({...v,x:(v.x-C.x)*ratio+0.5,y:(v.y-C.y)*ratio+0.5});
   return {balls:e.balls.map(a).filter(dentro),players:e.players.map(a).filter(dentro)};}});
 // ---- senales a 20 Hz (instantes del control) ----
 const reg=r.registro,dt=0.05,ts=reg.map(x=>x.t),cuadro=ts.map(k);
 const tV=mov.map((_,i)=>i/fpsV),suav=+(o.suavizado??0.25);
 const hPan=remuestrear(tV,mov.map(m=>m.valido?m.pan_dps:NaN),ts,suav),hTilt=remuestrear(tV,mov.map(m=>m.valido?m.tilt_dps:NaN),ts,suav);
 const hZoom=remuestrear(tV,mov.map(m=>m.valido?m.zoom_rate:NaN),ts,suav);
 const nS=Math.max(1,Math.round(suav/dt))|1;
 const gPan=suavizar(reg.map(x=>x.pan*real.campoPan*WgD),nS),gTilt=suavizar(reg.map(x=>x.tilt*real.campoTilt*HgD),nS);
 const gPanReal=suavizar(derivada(reg.map(x=>x.C.x*WgD),dt),nS),gTiltReal=suavizar(derivada(reg.map(x=>x.C.y*HgD),dt),nS);
 const gZoom=suavizar(derivada(reg.map(x=>Math.log2(x.zoom)),dt),nS);
 const lim=reg.map((x,i)=>mundo.limites(pose[cuadro[i]]));
 const enTope=reg.map((x,i)=>Math.min(x.C.x-lim[i].x[0],lim[i].x[1]-x.C.x,x.C.y-lim[i].y[0],lim[i].y[1]-x.C.y)<1e-6);
 const err=[],fuera=[],errH=[],sinPelota=[],difPan=[],enZona=[],enZonaH=[];
 const zw=(o.zona?.[0]??0.5)/2,zh=(o.zona?.[1]??0.45)/2;// zona central para medir (la del modo suave por defecto)
 reg.forEach((x,i)=>{const b=verdad.get(cuadro[i]);const p=pose[cuadro[i]];
  difPan.push(grad(x.C.x*mundo.Wg-p.pan));
  sinPelota.push(x.fase!=='SIGUIENDO'&&x.fase!=='REENCONTRADA');
  if(!b||ts[i]<1){err.push(NaN);fuera.push(false);errH.push(NaN);enZona.push(NaN);enZonaH.push(NaN);return;}
  const ex=b.x-x.C.x,ey=b.y-x.C.y;err.push(Math.hypot(ex,ey*9/16)*(x.zoom/2));fuera.push(Math.abs(ex)>1/x.zoom||Math.abs(ey)>1/x.zoom);
  // el humano, en fraccion del ancho de SU cuadro (con ventana=1 son las mismas unidades que el gimbal a zoom normal)
  errH.push(Math.hypot((b.u-W/2)/W,(b.v-H/2)/W));
  enZona.push(+(Math.abs(ex*x.zoom/2)<=zw&&Math.abs(ey*x.zoom/2)<=zh));enZonaH.push(+(Math.abs(b.u/W-.5)<=zw&&Math.abs(b.v/H-.5)<=zh));});
 const umbral=o.umbral??3;
 const global={
  pan_orden:comparar(hPan,gPan,dt,{umbral}),pan_movimiento:comparar(hPan,gPanReal,dt,{umbral}),
  tilt_orden:comparar(hTilt,gTilt,dt,{umbral:umbral/2}),tilt_movimiento:comparar(hTilt,gTiltReal,dt,{umbral:umbral/2}),
  pan_movimiento_sin_tope:comparar(hPan,gPanReal.map((v,i)=>enTope[i]?NaN:v),dt,{umbral}),
  zoom:{correlacion:pearson(hZoom,gZoom),humano_zoomeando:hZoom.filter(v=>Math.abs(v)>0.3).length/hZoom.length,gimbal_zoomeando:gZoom.filter(v=>Math.abs(v)>0.3).length/gZoom.length},
  apuntado:{dif_pan_media_abs_grados:media(difPan.map(Math.abs)),dif_pan_p90_grados:cuantil(difPan.map(Math.abs),.9)},
  seguimiento:{...calidadSeguimiento(err,fuera,sinPelota),en_tope:enTope.filter(Boolean).length/enTope.length,dentro_zona:media(enZona),descartadas:seguidor.descartadas??0},
  humano:{error_medio:media(errH),error_p90:cuantil(errH,.9),dentro_zona:media(enZonaH)},
  simulador:{media:r.media,mediana:r.mediana,p90:r.p90,fuera:r.fuera,cobertura:r.cobertura,reencuentros:r.reencuentros,reencontrar_s:r.reencontrar_s},
  fases:Object.fromEntries(Object.entries(reg.reduce((a,x)=>(a[x.fase]=(a[x.fase]||0)+1,a),{})).map(([f,c])=>[f,c/reg.length]))};
 const largo=Math.round((o.ventanaS??10)/dt);
 const filas=ventanas(reg.length,largo).map(([a,b],j)=>{const s=(arr)=>arr.slice(a,b);
  const pan=comparar(s(hPan),s(gPan),dt,{umbral,maxRetardo:1}),q=calidadSeguimiento(s(err),s(fuera),s(sinPelota));
  return {i:j,t0:+ts[a].toFixed(2),t1:+ts[b-1].toFixed(2),cuadro0:ini+cuadro[a],cuadro1:ini+cuadro[b-1],...q,error_humano:media(s(errH)),
   corr_pan:pan.correlacion,retardo_s:pan.retardo_s,rms_pan:pan.rms_dps,mismo_sentido:pan.mismo_sentido,jerk_humano:pan.jerk_humano,jerk_gimbal:pan.jerk_gimbal,
   rapidez_humano:pan.rapidez_humano,rapidez_gimbal:pan.rapidez_gimbal,dentro_zona:media(s(enZona)),corr_tilt:pearson(s(hTilt),s(gTilt)),en_tope:s(enTope).filter(Boolean).length/(b-a)};});
 const evaluables=filas.filter(f=>f.cobertura>=0.6&&f.puntaje!==null);
 const porPuntaje=[...evaluables].sort((a,b)=>a.puntaje-b.puntaje);
 const nClips=o.clips??4;
 // "mejores" solo entre ventanas con juego (el humano mueve la camara al menos la mediana): si no, ganan saques y
 // pelota detenida, que son triviales de seguir
 const rapidezMediana=cuantil(evaluables.map(f=>f.rapidez_humano),.5);
 const mejores=porPuntaje.filter(f=>f.rapidez_humano>=rapidezMediana).slice(0,nClips),peores=porPuntaje.slice(-nClips).reverse();
 const r3=v=>Number.isFinite(v)?+v.toFixed(3):null;
 const senales={modo:seguidor.c?.modo??null,zona:[seguidor.c?.zonaAncho??0.5,seguidor.c?.zonaAlto??0.45],dt,t0_cuadro:ini,fps_video:fpsV,W,H,ventana,Wg_grados:WgD,Hg_grados:HgD,
  t:ts.map(r3),cuadro:cuadro.map(c=>c+ini),h_pan:hPan.map(r3),h_tilt:hTilt.map(r3),h_zoom:hZoom.map(r3),g_pan:gPan.map(r3),g_tilt:gTilt.map(r3),
  g_pan_mov:gPanReal.map(r3),g_tilt_mov:gTiltReal.map(r3),g_zoom:gZoom.map(r3),orden_pan:reg.map(x=>x.pan),orden_tilt:reg.map(x=>x.tilt),
  cx:reg.map(x=>r3(x.C.x)),cy:reg.map(x=>r3(x.C.y)),zoom:reg.map(x=>r3(x.zoom)),fase:reg.map(x=>x.fase),tipo:reg.map(x=>x.kind),
  err:err.map(r3),err_humano:errH.map(r3),fuera:fuera.map(Number),en_tope:enTope.map(Number)};
 const resumen={modo:seguidor.c?.modo??'viejo',partido:meta.nombre,video:meta.video,duracion_s:dur,config:o.config,seguidor:seguidor.c,real,fps_detector:fps,ventana,fov_video:infoMov.fov,
  campo_gimbal_grados:{h:WgD,v:HgD},vel_max_gimbal_dps:{pan:real.campoPan*WgD,tilt:real.campoTilt*HgD},movimiento:infoMov,suavizado_s:suav,umbral_dps:umbral,
  global,mejores,peores};
 if(o.escribir===false)return {...resumen,ventanas:filas};
 await fs.mkdir(o.salida,{recursive:true});
 await fs.writeFile(o.salida+'/senales.json',JSON.stringify(senales));
 await fs.writeFile(o.salida+'/metricas.json',JSON.stringify(resumen,(k,v)=>k==='curva'?undefined:v,1));
 await fs.writeFile(o.salida+'/ventanas.json',JSON.stringify(filas,null,0));
 return resumen;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const arg=(nm,d)=>{const i=process.argv.indexOf(nm);return i>0?process.argv[i+1]:d;};
 const cache=arg('--cache');if(!cache){console.error('Falta --cache D:/futbol-bot/cache/<partido>');process.exit(2);}
 const salida=arg('--salida',resolve(here,'../../../../resultados_prueba_video',basename(cache)));
 const num=nm=>arg(nm)===undefined?undefined:+arg(nm);
 const res=await correr({cache,salida,config:resolve(arg('--config',resolve(here,'../config.json'))),ventana:num('--ventana'),fps:num('--fps'),latencia:num('--latencia'),tau:num('--tau'),ventanaS:num('--ventana-s'),clips:num('--clips'),umbral:num('--umbral')});
 const g=res.global,p=v=>v===null?'-':(100*v).toFixed(1)+' %',f=v=>v===null?'-':v.toFixed(2);
 console.log(`${res.partido}: pan orden vs humano r=${f(g.pan_orden.correlacion)} (con retardo ${g.pan_orden.retardo_s}s r=${f(g.pan_orden.correlacion_con_retardo)}), RMS ${f(g.pan_orden.rms_dps)} grados/s, mismo sentido ${p(g.pan_orden.mismo_sentido)}`);
 console.log(`seguimiento: error medio ${p(g.seguimiento.error_medio)} del ancho, fuera ${p(g.seguimiento.fuera)}, sin pelota ${p(g.seguimiento.sin_pelota)}; humano error medio ${p(g.humano.error_medio)}`);
 console.log('salida: '+salida);
}
