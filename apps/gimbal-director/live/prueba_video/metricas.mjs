// Metricas para comparar dos senales de velocidad muestreadas a ritmo fijo (gimbal vs camarografo humano).
// Todas ignoran muestras no finitas (NaN/null) por pares. Las usa gimbal_en_video.mjs y las prueban tests_prueba_video.mjs.
const fin=Number.isFinite;
const pares=(a,b)=>{const x=[],y=[];for(let i=0;i<Math.min(a.length,b.length);i++)if(fin(a[i])&&fin(b[i])){x.push(a[i]);y.push(b[i]);}return [x,y];};
export const media=a=>{let s=0,n=0;for(const v of a)if(fin(v)){s+=v;n++;}return n?s/n:null;};
export function cuantil(a,p){const s=a.filter(fin).sort((x,y)=>x-y);return s.length?s[Math.min(s.length-1,Math.floor(p*s.length))]:null;}
// Correlacion de Pearson (null si hay menos de 3 pares o alguna senal es constante)
export function pearson(a,b){const [x,y]=pares(a,b);const n=x.length;if(n<3)return null;
 const mx=x.reduce((s,v)=>s+v,0)/n,my=y.reduce((s,v)=>s+v,0)/n;let sxy=0,sxx=0,syy=0;
 for(let i=0;i<n;i++){const dx=x[i]-mx,dy=y[i]-my;sxy+=dx*dy;sxx+=dx*dx;syy+=dy*dy;}
 return sxx>0&&syy>0?sxy/Math.sqrt(sxx*syy):null;}
// Correlacion cruzada: corr(h[i], g[i+k]) para k en [-max,max]. retardo>0 = g (gimbal) va DETRAS de h (humano) k muestras.
export function retardo(h,g,max){let mejor={k:0,r:null};const curva=[];
 for(let k=-max;k<=max;k++){const a=[],b=[];for(let i=0;i<h.length;i++){const j=i+k;if(j<0||j>=g.length)continue;a.push(h[i]);b.push(g[j]);}
  const r=pearson(a,b);curva.push({k,r});if(r!==null&&(mejor.r===null||r>mejor.r))mejor={k,r};}
 return {...mejor,curva};}
// Raiz del error cuadratico medio entre las dos senales
export function rms(a,b){const [x,y]=pares(a,b);if(!x.length)return null;let s=0;for(let i=0;i<x.length;i++)s+=(x[i]-y[i])**2;return Math.sqrt(s/x.length);}
// De las muestras en que el humano se mueve (|h|>umbral), fraccion en que el gimbal va hacia el mismo lado (g*h>0)
export function mismoSentido(h,g,umbral){const [x,y]=pares(h,g);let n=0,ok=0;for(let i=0;i<x.length;i++)if(Math.abs(x[i])>umbral){n++;if(x[i]*y[i]>0)ok++;}return n?ok/n:null;}
// Derivada por diferencias centrales (dt en s)
export function derivada(a,dt){const d=new Array(a.length).fill(NaN);for(let i=1;i<a.length-1;i++)if(fin(a[i-1])&&fin(a[i+1]))d[i]=(a[i+1]-a[i-1])/(2*dt);return d;}
// Jerk de una senal de VELOCIDAD: RMS de su segunda derivada (unidades/s^3). Mas alto = movimiento mas a tirones.
export function jerk(v,dt){const j=derivada(derivada(v,dt),dt);const x=j.filter(fin);return x.length?Math.sqrt(x.reduce((s,q)=>s+q*q,0)/x.length):null;}
// Media movil centrada de n muestras (n impar), ignorando NaN; si no hay ninguna muestra valida queda NaN
export function suavizar(a,n){if(n<=1)return a.slice();const h=n>>1,out=new Array(a.length);
 for(let i=0;i<a.length;i++){let s=0,c=0;for(let j=Math.max(0,i-h);j<=Math.min(a.length-1,i+h);j++)if(fin(a[j])){s+=a[j];c++;}out[i]=c?s/c:NaN;}return out;}
// Remuestrea una serie (tiempos ts crecientes, valores vs) en los instantes t, promediando lo que cae en [t-ancho/2, t+ancho/2]
export function remuestrear(ts,vs,t,ancho){const out=new Array(t.length).fill(NaN);let i0=0;
 for(let k=0;k<t.length;k++){const a=t[k]-ancho/2,b=t[k]+ancho/2;while(i0<ts.length&&ts[i0]<a)i0++;let s=0,c=0;for(let i=i0;i<ts.length&&ts[i]<=b;i++)if(fin(vs[i])){s+=vs[i];c++;}out[k]=c?s/c:NaN;}
 return out;}
// Resumen comparativo humano (h) vs gimbal (g), velocidades en grados/s a ritmo 1/dt. El jerk se calcula despues de
// una media movil de jerkSuav muestras (0.45 s a 20 Hz) en AMBAS senales: el flujo optico del humano trae ruido de
// cuadro a cuadro (cuadros repetidos del iPhone) que si no dominaria la segunda derivada.
export function comparar(h,g,dt,{umbral=3,maxRetardo=1.5,jerkSuav=9}={}){const r=retardo(h,g,Math.round(maxRetardo/dt));
 return {n:pares(h,g)[0].length,correlacion:pearson(h,g),retardo_s:r.r===null?null:+(r.k*dt).toFixed(3),correlacion_con_retardo:r.r,
  rms_dps:rms(h,g),mismo_sentido:mismoSentido(h,g,umbral),jerk_humano:jerk(suavizar(h,jerkSuav),dt),jerk_gimbal:jerk(suavizar(g,jerkSuav),dt),
  rapidez_humano:media(h.map(Math.abs)),rapidez_gimbal:media(g.map(Math.abs))};}
// Cortes en ventanas de "largo" muestras (la ultima si queda al menos la mitad)
export function ventanas(n,largo){const v=[];for(let i=0;i<n;i+=largo){const j=Math.min(n,i+largo);if(j-i>=largo/2)v.push([i,j]);}return v;}
// Calidad del seguimiento en una ventana: error = distancia pelota-centro del recorte (fraccion del ancho del recorte),
// fuera = pelota fuera del recorte, perdida = fraccion del tiempo sin seguir la pelota. puntaje: menor = mejor.
export function calidadSeguimiento(err,fuera,perdida){const e=err.filter(fin);const cobertura=err.length?e.length/err.length:0;
 const m=media(e),f=e.length?fuera.filter((x,i)=>fin(err[i])&&x).length/e.length:null,p=perdida.length?perdida.filter(Boolean).length/perdida.length:0;
 return {cobertura,error_medio:m,error_p90:cuantil(e,.9),fuera:f,sin_pelota:p,puntaje:m===null?null:m+f+0.5*p};}
