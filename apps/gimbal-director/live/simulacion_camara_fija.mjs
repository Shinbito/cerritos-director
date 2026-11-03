// Simulacion del gimbal ayudado por la CAMARA FIJA, sin gimbal ni iPhone (solo CPU).
// Verdad: pelota en METROS de un partido real de cache/ (pelota.parquet en pixeles + cancha_suave.parquet = homografia
// imagen -> metros de cada cuadro). Un gimbal "real" (modelo de angulos con posicion/altura/foco) convierte metros a su
// mundo; su detector ve la pelota si cae en la imagen, salvo en "cegueras" (oclusiones, fallas del detector) de 2 s.
// La camara fija manda la pelota en metros a 12/s con retraso y ruido. El seguidor usa una calibracion ajustada con 5
// puntos manuales con error de punteria (no la verdadera) y un error de origen (deriva) que debe corregirse solo.
//   node simulacion_camara_fija.mjs [carpeta_cache] [--desde 480] [--duracion 60] [--lineas]
// --lineas: ademas mide la mascara de lineas blancas en cuadros reales (cancha_debug.mp4 + cancha_puntos, con ffmpeg).
import {simular,reiniciarAzar,rnd} from './simulacion_gimbal.mjs';
import {SeguidorPredictivo} from './prediccion.mjs';
import {EntradaCamaraFija,FusionCamaraFija} from './camara_fija.mjs';
import {aMundo,ajustarModelo,puntosConocidos} from './calibracion_gimbal.mjs';

// Gimbal "real" de la simulacion: detras del lateral cercano, al medio, a 3 m de altura; iPhone 1x (~69 grados).
export const GIMBAL_REAL={tipo:'angulos',p:{cx:14,cy:19,h:3,a:0.5,kx:0.73,b:0.1,ky:1.3}};
const gauss=()=>{let u=0,v=0;while(!u)u=rnd();while(!v)v=rnd();return Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v);};

// Pelota en metros por cuadro (null si no se sabe). Huecos de hasta "rellenar" s se interpolan.
export async function pelotaMetros(carpeta,{desde=0,duracion=60,rellenar=0.5}={}){
 const {load}=await import('../read-cache.mjs');const fs=await import('node:fs/promises');
 const meta=JSON.parse(await fs.readFile(carpeta+'/meta.json','utf8')),fps=meta.fps,k=v=>Number(v);
 const pel=await load(carpeta+'/pelota.parquet'),H=await load(carpeta+'/cancha_suave.parquet');const porCuadro=new Map(H.map(h=>[k(h.frame),h]));
 const f0=Math.round(desde*fps),f1=f0+Math.round(duracion*fps),m=[];
 for(const p of pel){const f=k(p.frame);if(f<f0||f>=f1)continue;const h=porCuadro.get(f);let v=null;
  if(p.x!=null&&h&&h.h0!=null){const q=[0,1,2,3,4,5,6,7,8].map(j=>h['h'+j]),w=q[6]*p.x+q[7]*p.y+q[8],x=(q[0]*p.x+q[1]*p.y+q[2])/w,y=(q[3]*p.x+q[4]*p.y+q[5])/w;
   if(x>-2&&x<30&&y>-2&&y<17)v={x,y};}
  m[f-f0]=v;}
 for(let i=0;i<m.length;i++)m[i]??=null;
 // rellenar huecos cortos
 const max=Math.round(rellenar*fps);for(let i=0;i<m.length;){if(m[i]){i++;continue;}let j=i;while(j<m.length&&!m[j])j++;
  if(i>0&&j<m.length&&j-i<=max)for(let q=i;q<j;q++){const u=(q-i+1)/(j-i+1);m[q]={x:m[i-1].x+(m[j].x-m[i-1].x)*u,y:m[i-1].y+(m[j].y-m[i-1].y)*u};}i=j;}
 const cubierto=m.filter(Boolean).length/Math.max(1,m.length);
 return {fps,duracion:m.length/fps,cubierto,en:t=>m[Math.max(0,Math.min(m.length-1,Math.round(t*fps)))]||null};}

// Calibracion "de operador": 5 puntos conocidos con error de punteria (mundo) -> modelo ajustado
export function calibracionManual(real=GIMBAL_REAL,{error=0.006,nombres=['esquina_izq_lejos','esquina_der_lejos','esquina_der_cerca','esquina_izq_cerca','centro']}={}){
 const pc=puntosConocidos();const pts=nombres.map(n=>{const w=aMundo(real,...pc[n]);return {nombre:n,x_m:pc[n][0],y_m:pc[n][1],wx:w.x+error*gauss(),wy:w.y+error*gauss()};});return ajustarModelo(pts);}

// pelotaM(t) -> {x,y} metros | null. cegueras: [[t0,t1],...] en que el detector del gimbal no ve nada.
// usarFija: false = como hoy. modelo: calibracion que usa el seguidor. origen: error del origen del giro {x,y} (mundo).
export function simularFusion({pelotaM,duracion,cegueras=[],usarFija=true,real=GIMBAL_REAL,modelo=real,origen={x:0,y:0},
 fija={fps:12,latencia:0.12,ruido:0.15,pierde:0.1},fps=10,semilla=7,gimbal={latencia:0.15,campoPan:0.9,campoTilt:0.9,tau:0.12,latenciaCamara:0.06}}){
 reiniciarAzar(semilla);const ciego=t=>cegueras.some(([a,b])=>t>=a&&t<b);
 // el mundo del seguidor esta corrido "origen" respecto del real (el gimbal no partio en la pose de la calibracion)
 const mundo=t=>{const p=pelotaM(t);if(!p)return null;const w=aMundo(real,p.x,p.y);return {x:w.x+origen.x,y:w.y+origen.y};};
 const entrada=new EntradaCamaraFija({latencia:fija.latencia}),calibracion={modelo},fusion=new FusionCamaraFija({entrada,calibracion});
 let proxFija=0,usos=0,pasos=0;
 class ConFija extends SeguidorPredictivo{step(t){
   // la camara fija manda lo que vio hace "latencia" s, con reloj propio (t_ms) y algo de ruido; a veces no la ve
   while(proxFija<=t-fija.latencia){const p=pelotaM(proxFija),ve=p&&rnd()>fija.pierde;
    entrada.recibir(ve?{t_ms:Math.round(proxFija*1000)+5e6,x_m:p.x+fija.ruido*gauss(),y_m:p.y+fija.ruido*gauss(),visible:true,conf:0.9}:{t_ms:Math.round(proxFija*1000)+5e6,visible:false},proxFija+fija.latencia);
    proxFija+=1/fija.fps;}
   const r=super.step(t);fusion.actualizar(this);pasos++;if(r.kind==='camara_fija')usos++;return r;}}
 const seg=new ConFija({latencia:gimbal.latencia,campoPan:gimbal.campoPan,campoTilt:gimbal.campoTilt});
 if(usarFija)seg.usarCamaraFija(T=>fusion.en(T));
 // el seguidor cuenta el giro desde 0: su mundo coincide con el de la simulacion si el gimbal parte con el centro de la
 // imagen en (0.5, 0.5) del mundo simulado (la pose de la calibracion, corrida "origen")
 const inicio={x:0.5,y:0.5};
 const r=simular({duracion,fps,real:gimbal,seguidor:seg,inicio,desde:1,guardarRegistro:false,
  pelota:t=>ciego(t)?null:mundo(t),verdad:mundo});
 return {...r,uso_camara_fija:pasos?usos/pasos:0,deriva:fusion.estado().deriva};}

// cegueras de 2 s cada 8 s (desde los 3 s)
export const ceguerasCada=(duracion,cada=8,largo=2)=>{const c=[];for(let t=3;t+largo<duracion;t+=cada)c.push([t,t+largo]);return c;};

// ---- mascara de lineas en cuadros reales (cancha_debug.mp4: 960x540, la mitad de cuadros que el video original) ----
export async function medirLineasReales(carpeta,{cuadros=[100,300,500,700,900,1100],ancho=320}={}){
 const {execFileSync}=await import('node:child_process');const {load}=await import('../read-cache.mjs');
 const {mascaraBlanca,mapaCercano,muestrasLineas}=await import('./lineas_cancha.mjs');const {invertirH,aplicarH}=await import('./calibracion_gimbal.mjs');
 const fs=await import('node:fs/promises');const meta=JSON.parse(await fs.readFile(carpeta+'/meta.json','utf8'));
 const H=await load(carpeta+'/cancha_puntos.parquet');const porCuadro=new Map(H.map(h=>[Number(h.frame),h]));const alto=Math.round(ancho*9/16),esc=ancho/meta.ancho;
 const muestras=muestrasLineas(0.25),filas=[];
 for(const c of cuadros){const h=porCuadro.get(2*c);if(!h||h.h0==null||h.calidad<0.5)continue;
  const rgb=execFileSync('ffmpeg',['-v','error','-i',carpeta+'/cancha_debug.mp4','-vf',`select=eq(n\\,${c}),scale=${ancho}:${alto}`,'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:1<<24});
  const m=mascaraBlanca(rgb,ancho,alto),mapa=mapaCercano(m,ancho,alto),Hi=invertirH([0,1,2,3,4,5,6,7,8].map(j=>h['h'+j]));
  let dentro=0,bien=0;for(const [x,y] of muestras){const q=aplicarH(Hi,x,y);const px=Math.round(q.x*esc),py=Math.round(q.y*esc);if(!(px>=0&&py>=0&&px<ancho&&py<alto))continue;dentro++;if(mapa.dist[py*ancho+px]<=2)bien++;}
  filas.push({cuadro:c,calidad_h:+h.calidad.toFixed(2),lineas_en_imagen:dentro,acierto:dentro?+(bien/dentro).toFixed(2):null,pixeles_blancos:mapa.blancos});}
 return filas;}

if(process.argv[1]&&(import.meta.url===`file:///${process.argv[1].replace(/\\/g,'/')}`||import.meta.url===`file://${process.argv[1]}`)){
 const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
 const carpeta=process.argv[2]&&!process.argv[2].startsWith('--')?process.argv[2]:'D:/futbol-bot/cache/cuervos_vs_3_leches_0s-1315s';
 const datos=await pelotaMetros(carpeta,{desde:+arg('--desde',480),duracion:+arg('--duracion',60)});
 console.log(`${carpeta}: ${datos.duracion.toFixed(0)} s, pelota conocida ${(datos.cubierto*100).toFixed(0)} % del tiempo`);
 const cegueras=ceguerasCada(datos.duracion);reiniciarAzar(3);const manual=calibracionManual();
 const fmt=r=>`error medio ${(r.media*100).toFixed(1)} % · p90 ${(r.p90*100).toFixed(1)} % · fuera de cuadro ${(r.fuera*100).toFixed(1)} % · usa camara fija ${(r.uso_camara_fija*100).toFixed(0)} %`;
 const casos=[['sin camara fija',{usarFija:false}],['con camara fija (calibracion perfecta)',{}],['con camara fija (5 puntos manuales)',{modelo:manual}],
  ['con camara fija (manual + origen corrido 0.08)',{modelo:manual,origen:{x:0.08,y:-0.03}}]];
 for(const [n,o] of casos){const r=simularFusion({pelotaM:datos.en,duracion:datos.duracion,cegueras,...o});console.log(n.padEnd(48)+fmt(r)+(o.origen?` · deriva estimada ${r.deriva.x}, ${r.deriva.y}`:''));}
 if(process.argv.includes('--lineas'))console.table(await medirLineasReales(carpeta.replace(/[^/\\]+$/,'img_1679')));
}
