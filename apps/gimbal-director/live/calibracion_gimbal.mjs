// Calibracion del gimbal: METROS de la cancha -> coordenadas "mundo" del seguidor (prediccion.mjs).
//
// El gimbal TOKQI solo recibe VELOCIDADES (pan/tilt en [-1,1]) y no informa su angulo. El seguidor ya lleva la cuenta
// del giro con las ordenes realmente enviadas: "mundo" = posicion en la imagen (fraccion del ancho/alto, a zoom normal)
// + giro acumulado. El centro de la imagen esta en mundo (0.5 + giro.ox, 0.5 + giro.oy). Origen = pose del gimbal al
// iniciar el Director (por eso hay "reanclar" y correccion de deriva, ver camara_fija.mjs).
//
// Modelo "angulos" (por defecto): el gimbal esta en C = (cx, cy, h) metros (h = altura sobre la cancha), gira en pan
// (azimut, eje vertical) y tilt (depresion). Para un punto P de la cancha:
//   az = azimut de P visto desde C (relativo a la direccion al centro de la cancha), el = atan(h / distancia horizontal)
//   mundo.x = a + kx * az ; mundo.y = b + ky * el      (kx, ky = anchos/altos de imagen por radian)
// 7 parametros: cx, cy, h, a, kx, b, ky. Se ajusta con 5 o mas puntos (Levenberg-Marquardt, varios arranques).
// Modelo "homografia" (respaldo, 4 puntos): plano de la cancha -> mundo; bueno si el gimbal gira poco.
// Cancha (pipeline/cancha/modelo.py): x a lo largo 0..largo (fondo izquierdo -> derecho), y a lo ancho 0 = lateral
// lejano .. ancho = lateral cercano (lado de la camara). Liga Cerritos: 28 x 15 m.
import fs from 'node:fs/promises';

export const CANCHA={largo:28,ancho:15};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const NOMBRES_PARAM=['cx','cy','h','a','kx','b','ky'];

// Puntos conocidos para la calibracion manual (apuntar el centro de la imagen del gimbal a cada uno).
export function puntosConocidos(c=CANCHA){const L=c.largo,W=c.ancho;return {
 esquina_izq_lejos:[0,0],esquina_der_lejos:[L,0],esquina_der_cerca:[L,W],esquina_izq_cerca:[0,W],centro:[L/2,W/2],
 mitad_lejos:[L/2,0],mitad_cerca:[L/2,W],arco_izq:[0,W/2],arco_der:[L,W/2]};}

// ---- algebra chica ----
// Resuelve A x = b (n x n) con eliminacion de Gauss y pivoteo parcial. null si es singular.
export function resolver(A,b){const n=b.length,M=A.map((f,i)=>[...f,b[i]]);
 for(let k=0;k<n;k++){let p=k;for(let i=k+1;i<n;i++)if(Math.abs(M[i][k])>Math.abs(M[p][k]))p=i;if(Math.abs(M[p][k])<1e-12)return null;[M[k],M[p]]=[M[p],M[k]];
  for(let i=k+1;i<n;i++){const f=M[i][k]/M[k][k];if(f)for(let j=k;j<=n;j++)M[i][j]-=f*M[k][j];}}
 const x=new Array(n).fill(0);for(let i=n-1;i>=0;i--){let s=M[i][n];for(let j=i+1;j<n;j++)s-=M[i][j]*x[j];x[i]=s/M[i][i];}return x;}
// Levenberg-Marquardt con jacobiano numerico. f(p) -> vector de residuos. fijo[i]=true no se mueve.
export function levenbergMarquardt(f,p0,{iter=60,fijo=[],limitar=p=>p}={}){let p=[...p0],r=f(p),e=r.reduce((s,v)=>s+v*v,0),lam=1e-3;const n=p.length;
 for(let it=0;it<iter;it++){const J=[];for(let j=0;j<n;j++){if(fijo[j]){J.push(null);continue;}const h=1e-6*Math.max(1,Math.abs(p[j]));const q=[...p];q[j]+=h;const rq=f(q);J.push(rq.map((v,i)=>(v-r[i])/h));}
  const libres=[...Array(n).keys()].filter(j=>J[j]);const A=libres.map(a=>libres.map(b=>J[a].reduce((s,v,i)=>s+v*J[b][i],0))),g=libres.map(a=>J[a].reduce((s,v,i)=>s+v*r[i],0));
  let mejoro=false;for(let intento=0;intento<8;intento++){const Ad=A.map((f,i)=>f.map((v,j)=>i===j?v*(1+lam)+1e-12:v));const d=resolver(Ad,g.map(v=>-v));if(!d){lam*=10;continue;}
   const q=[...p];libres.forEach((j,k)=>q[j]+=d[k]);const ql=limitar(q),rq=f(ql),eq=rq.reduce((s,v)=>s+v*v,0);
   if(Number.isFinite(eq)&&eq<e){const paso=Math.abs(e-eq);p=ql;r=rq;e=eq;lam=Math.max(1e-9,lam/3);mejoro=true;if(paso<1e-14*Math.max(1,e))it=iter;break;}lam*=8;}
  if(!mejoro)break;}
 return {p,error:e,residuos:r};}

// ---- homografias 3x3 (arreglo de 9, fila por fila) ----
export function aplicarH(H,x,y){const w=H[6]*x+H[7]*y+H[8];return {x:(H[0]*x+H[1]*y+H[2])/w,y:(H[3]*x+H[4]*y+H[5])/w};}
export function invertirH(H){const [a,b,c,d,e,f,g,h,i]=H;const A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C;if(Math.abs(det)<1e-15)return null;
 return [A/det,-(b*i-c*h)/det,(b*f-c*e)/det,B/det,(a*i-c*g)/det,-(a*f-c*d)/det,C/det,-(a*h-b*g)/det,(a*e-b*d)/det];}
// DLT normalizado: pares [{x,y,u,v}] (x,y -> u,v), 4 o mas. Minimos cuadrados con h8 = 1.
export function homografiaDLT(pares){if(pares.length<4)return null;
 // 3 puntos alineados (con 4 puntos) no definen la homografia
 if(pares.length===4)for(let i=0;i<4;i++){const [a,b,c]=pares.filter((_,k)=>k!==i);const area=Math.abs((b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)),esc=Math.max(1e-9,Math.hypot(b.x-a.x,b.y-a.y)*Math.hypot(c.x-a.x,c.y-a.y));if(area/esc<0.02)return null;}
 const norm=(ps)=>{const mx=ps.reduce((s,p)=>s+p[0],0)/ps.length,my=ps.reduce((s,p)=>s+p[1],0)/ps.length;const d=ps.reduce((s,p)=>s+Math.hypot(p[0]-mx,p[1]-my),0)/ps.length||1;const k=Math.SQRT2/d;return {T:[k,0,-k*mx,0,k,-k*my,0,0,1],k,mx,my};};
 const A=norm(pares.map(p=>[p.x,p.y])),B=norm(pares.map(p=>[p.u,p.v]));const M=Array.from({length:8},()=>new Array(8).fill(0)),g=new Array(8).fill(0);
 for(const p of pares){const x=A.k*(p.x-A.mx),y=A.k*(p.y-A.my),u=B.k*(p.u-B.mx),v=B.k*(p.v-B.my);
  for(const [fila,obj] of [[[x,y,1,0,0,0,-u*x,-u*y],u],[[0,0,0,x,y,1,-v*x,-v*y],v]])for(let i=0;i<8;i++){g[i]+=fila[i]*obj;for(let j=0;j<8;j++)M[i][j]+=fila[i]*fila[j];}}
 const h=resolver(M,g);if(!h)return null;const Hn=[...h,1],Bi=invertirH(B.T);
 const mul=(P,Q)=>{const R=new Array(9).fill(0);for(let i=0;i<3;i++)for(let j=0;j<3;j++)for(let k=0;k<3;k++)R[i*3+j]+=P[i*3+k]*Q[k*3+j];return R;};
 const H=mul(mul(Bi,Hn),A.T);return H.map(v=>v/H[8]);}

// ---- modelo de angulos ----
const vec=p=>Array.isArray(p)?p:NOMBRES_PARAM.map(k=>p[k]);
export const comoObjeto=p=>Object.fromEntries(NOMBRES_PARAM.map((k,i)=>[k,p[i]]));
// azimut base: direccion desde el gimbal al centro de la cancha (evita el salto de +-180 grados)
const rumbo=(dx,dy)=>Math.atan2(dx,-dy);
const envolver=a=>{while(a>Math.PI)a-=2*Math.PI;while(a<-Math.PI)a+=2*Math.PI;return a;};
export function angulos(p,x,y,c=CANCHA){const [cx,cy,h]=vec(p);const base=rumbo(c.largo/2-cx,c.ancho/2-cy);const dx=x-cx,dy=y-cy;
 return {az:envolver(rumbo(dx,dy)-base),el:Math.atan2(h,Math.hypot(dx,dy)),base};}
// metros -> mundo con el modelo (cualquier tipo). Devuelve {x,y}.
export function aMundo(m,x,y){if(!m)return null;if(m.tipo==='homografia')return aplicarH(m.H,x,y);
 const p=vec(m.p),{az,el}=angulos(p,x,y,m.cancha||CANCHA);return {x:p[3]+p[4]*az,y:p[5]+p[6]*el};}
// Camara de una vista: el gimbal apunta con el centro de la imagen al mundo (wx,wy). escala = zoomNormal/zoom.
// Devuelve una funcion metros -> imagen (u,v en fraccion 0-1) con camara estenopeica; null si queda detras.
export function vistaCamara(m,wx,wy,escala=1){const p=vec(m.p),[,,,a,kx,b,ky]=p;return camaraAngulos(m,(wx-a)/kx,(wy-b)/ky,escala);}
// Igual, pero con los angulos del centro de la imagen (az relativo al centro de la cancha, el = depresion) y el foco
// (anchos/altos por radian) del modelo o los dados.
export function camaraAngulos(m,az,el,escala=1,foco={}){const p=vec(m.p),c=m.cancha||CANCHA,[cx,cy,h,,kx,,ky]=p;
 const H=rumbo(c.largo/2-cx,c.ancho/2-cy)+az;
 const f=[Math.sin(H)*Math.cos(el),-Math.cos(H)*Math.cos(el),-Math.sin(el)],r=[Math.cos(H),Math.sin(H),0];
 const d=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]];// abajo = r x f
 const fx=(foco.kx??kx)/escala,fy=(foco.ky??ky)/escala;
 return (x,y)=>{const q=[x-cx,y-cy,-h],z=q[0]*f[0]+q[1]*f[1]+q[2]*f[2];if(z<=0.05)return null;
  return {u:0.5+fx*(q[0]*r[0]+q[1]*r[1]+q[2]*r[2])/z,v:0.5+fy*(q[0]*d[0]+q[1]*d[1]+q[2]*d[2])/z};};}
// a, kx, b, ky por regresion lineal dado el gimbal en (cx,cy,h)
function lineal(puntos,cx,cy,h,c){const az=[],el=[];for(const q of puntos){const g=angulos([cx,cy,h],q.x_m,q.y_m,c);az.push(g.az);el.push(g.el);}
 const reg=(xs,ys)=>{const n=xs.length,mx=xs.reduce((s,v)=>s+v,0)/n,my=ys.reduce((s,v)=>s+v,0)/n;let sxx=0,sxy=0;for(let i=0;i<n;i++){sxx+=(xs[i]-mx)**2;sxy+=(xs[i]-mx)*(ys[i]-my);}const k=sxx>1e-12?sxy/sxx:0;return [my-k*mx,k];};
 const [a,kx]=reg(az,puntos.map(q=>q.wx)),[b,ky]=reg(el,puntos.map(q=>q.wy));return [cx,cy,h,a,kx,b,ky];}
const rms=(m,puntos)=>Math.sqrt(puntos.reduce((s,q)=>{const w=aMundo(m,q.x_m,q.y_m);return s+(w.x-q.wx)**2+(w.y-q.wy)**2;},0)/Math.max(1,puntos.length));
// previo opcional {cx,cy,h} (metros, de config "gimbalPosicion") y su peso; sin previo: varios arranques alrededor de la cancha
// aspecto: ky/kx esperado (= ancho/alto de la imagen si campoPan y campoTilt estan bien calibrados); null = sin previo
export function ajustarAngulos(puntos,{cancha=CANCHA,previo=null,sigma=8,aspecto=16/9}={}){if(puntos.length<4)return null;const L=cancha.largo,W=cancha.ancho;
 const pos=previo?[[previo.cx,previo.cy]]:[[L/2,W+2],[L/2,W+6],[L/2,-2],[-2,W/2],[L+2,W/2],[-2,W+2],[L+2,W+2],[L/4,W+3],[3*L/4,W+3]];
 const alturas=previo?.h?[previo.h]:[1.5,3,6];const prior=previo?[previo.cx,previo.cy,previo.h??3]:[L/2,W+3,3];
 const resid=p=>{const m={tipo:'angulos',p,cancha},r=[];for(const q of puntos){const w=aMundo(m,q.x_m,q.y_m);r.push(w.x-q.wx,w.y-q.wy);}
  // previo suave (evita soluciones absurdas con pocos puntos): sigma metros
  r.push((p[0]-prior[0])/(sigma*100),(p[1]-prior[1])/(sigma*100),(p[2]-prior[2])/(sigma*100));
  if(aspecto&&p[4]>0)r.push((p[6]/p[4]/aspecto-1)*0.05);return r;};
 const limitar=p=>{p[2]=clamp(p[2],0.3,40);return p;};
 let mejor=null;for(const [cx,cy] of pos)for(const h of alturas){const p0=lineal(puntos,cx,cy,h,cancha);if(!p0.every(Number.isFinite))continue;
  const r=levenbergMarquardt(resid,p0,{limitar});const m={tipo:'angulos',p:r.p,cancha};const e=rms(m,puntos);
  // gimbal dentro de la cancha (bajo) o del lado equivocado: kx/ky negativos = imagen espejada, se descarta
  if(r.p[4]<=0||r.p[6]<=0||!Number.isFinite(e))continue;if(!mejor||e<mejor.rms)mejor={...m,rms:e};}
 if(!mejor)return null;return {...mejor,p:comoObjeto(mejor.p)};}
export function ajustarHomografia(puntos,{cancha=CANCHA}={}){const H=homografiaDLT(puntos.map(q=>({x:q.x_m,y:q.y_m,u:q.wx,v:q.wy})));if(!H)return null;
 const m={tipo:'homografia',H,cancha};return {...m,rms:rms(m,puntos)};}
// puntos [{nombre,x_m,y_m,wx,wy}]. tipo: 'auto' (angulos; homografia solo si los angulos no calzan) | 'angulos' | 'homografia'
export function ajustarModelo(puntos,{tipo='auto',cancha=CANCHA,previo=null}={}){
 if(puntos.length<4)throw Error('Faltan puntos: se necesitan 4 (homografia) o 5 o mas (angulos)');
 const ang=tipo!=='homografia'?ajustarAngulos(puntos,{cancha,previo}):null;
 if(ang&&(tipo==='angulos'||ang.rms<0.03))return {...ang,n:puntos.length};
 const hom=tipo!=='angulos'?ajustarHomografia(puntos,{cancha}):null;
 const m=ang&&(!hom||ang.rms<=hom.rms*1.5+0.01)?ang:hom||ang;if(!m)throw Error('No se pudo ajustar el modelo (puntos alineados o repetidos)');return {...m,n:puntos.length};}
// Modelo inicial sin puntos: gimbal en "posicion" (metros, config) y apuntando al centro de la cancha en el mundo w0.
// hfov: campo horizontal de la camara a zoom normal (radianes; iPhone 1x ~ 1.2).
// kx/ky: si se conocen (de una calibracion anterior), reemplazan a los de hfov.
export function modeloPrevio({posicion={},cancha=CANCHA,w0={x:0.5,y:0.5},hfov=1.2,aspecto=16/9,kx:kx0,ky:ky0}={}){
 const cx=posicion?.x_m??cancha.largo/2,cy=posicion?.y_m??cancha.ancho+3,h=posicion?.altura_m??3;const kx=kx0??1/(2*Math.tan(hfov/2)),ky=ky0??kx*aspecto;
 const g=angulos([cx,cy,h],cancha.largo/2,cancha.ancho/2,cancha);return {tipo:'angulos',cancha,p:{cx,cy,h,a:w0.x-kx*g.az,kx,b:w0.y-ky*g.el,ky}};}

// ---- calibracion manual (puntos) + archivo por cancha ----
export class CalibracionGimbal{
 constructor({archivo,cancha='cerritos',dimensiones=CANCHA,posicion=null}={}){this.archivo=archivo;this.cancha=cancha;this.dim=dimensiones;this.posicion=posicion;
  this.puntos=[];this.modelo=null;this.fecha=null;this.origen=null;this.mensaje=null;}
 conocidos(){return puntosConocidos(this.dim);}
 // nombre de un punto conocido o x_m/y_m; mundo = centro de la imagen (giro actual) o un punto de la imagen
 agregar({nombre,x_m,y_m},mundo){const c=this.conocidos()[nombre];const x=c?c[0]:+x_m,y=c?c[1]:+y_m;
  if(!Number.isFinite(x)||!Number.isFinite(y))throw Error('Punto desconocido: usa un nombre ('+Object.keys(this.conocidos()).join(', ')+') o x_m e y_m');
  if(!Number.isFinite(mundo?.x)||!Number.isFinite(mundo?.y))throw Error('Sin posicion del gimbal');
  const nom=nombre||`${x},${y}`;this.puntos=this.puntos.filter(p=>p.nombre!==nom);const p={nombre:nom,x_m:x,y_m:y,wx:mundo.x,wy:mundo.y};this.puntos.push(p);return p;}
 borrar(nombre){this.puntos=nombre?this.puntos.filter(p=>p.nombre!==nombre):[];}
 ajustar(tipo='auto'){const prev=this.posicion?{cx:this.posicion.x_m,cy:this.posicion.y_m,h:this.posicion.altura_m}:null;
  this.modelo=ajustarModelo(this.puntos,{tipo,cancha:this.dim,previo:prev&&Number.isFinite(prev.cx)&&Number.isFinite(prev.cy)?prev:null});this.fecha=new Date().toISOString();this.origen='manual';return this.modelo;}
 ponerModelo(m,origen){this.modelo=m;this.fecha=new Date().toISOString();this.origen=origen;}
 async guardar(extra={}){if(!this.archivo||!this.modelo)throw Error('Nada que guardar');let todo={};try{todo=JSON.parse(await fs.readFile(this.archivo,'utf8'));}catch{}
  todo.canchas??={};todo.canchas[this.cancha]={modelo:this.modelo,puntos:this.puntos,fecha:this.fecha,origen:this.origen,...extra};
  await fs.writeFile(this.archivo+'.tmp',JSON.stringify(todo,null,1));await fs.rename(this.archivo+'.tmp',this.archivo);}
 async cargar(){try{const d=JSON.parse(await fs.readFile(this.archivo,'utf8')).canchas?.[this.cancha];if(!d?.modelo)return false;
  this.modelo=d.modelo;this.puntos=d.puntos||[];this.fecha=d.fecha;this.origen=d.origen;this.guardado=d;return true;}catch{return false;}}
 estado(){return {cancha:this.cancha,dimensiones:this.dim,puntos:this.puntos,modelo:this.modelo?{tipo:this.modelo.tipo,rms:this.modelo.rms!=null?+this.modelo.rms.toFixed(4):null,p:this.modelo.p??null}:null,fecha:this.fecha,origen:this.origen,conocidos:this.conocidos()};}
}
