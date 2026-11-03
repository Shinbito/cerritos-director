// Lineas blancas de la cancha en la imagen del gimbal, para la CALIBRACION AUTOMATICA (barrido_gimbal.mjs).
//
// Sin GPU ni modelo: mascara de pixeles blancos (claros, poco saturados y mas claros que su entorno: la cancha de
// Cerritos es terracota/roja con lineas blancas), mapa del pixel blanco mas cercano, y ajuste del modelo metros->mundo
// (calibracion_gimbal.mjs) para que las lineas del modelo de la cancha, proyectadas en cada vista del barrido, caigan
// sobre los pixeles blancos (ICP: punto proyectado -> blanco mas cercano, Levenberg-Marquardt sobre los 7 parametros).
// Cada vista se conoce por el giro contado (mundo del centro de la imagen), asi que no hay incognitas por vista.
// Modelo de la cancha: el mismo de pipeline/cancha/modelo.py (multicancha de basquetbol 28 x 15, lineas blancas).
import {vistaCamara,camaraAngulos,levenbergMarquardt,NOMBRES_PARAM,comoObjeto,CANCHA} from './calibracion_gimbal.mjs';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// Polilineas blancas (metros). Mismos nombres y medidas que pipeline/cancha/modelo.py (sin las amarillas de voleibol).
export function lineasCancha(p={}){const L=p.largo??28,W=p.ancho??15,cy=W/2,r=p.radio_circulo_central??1.8,ha=(p.llave_ancho??4.9)/2,ll=p.llave_largo??5.8,
 rtl=p.radio_tiro_libre??1.8,rt=p.triple_radio??6.75,tc=p.triple_centro??1.575,dl=p.triple_lateral??0.9,l4=p.linea_4m??4;
 const arco=(cx,cy,r,a0,a1,n)=>Array.from({length:n},(_,i)=>{const a=(a0+(a1-a0)*i/(n-1))*Math.PI/180;return [cx+r*Math.cos(a),cy+r*Math.sin(a)];});
 const l={lateral_lejano:[[0,0],[L,0]],lateral_cercano:[[0,W],[L,W]],fondo_izq:[[0,0],[0,W]],fondo_der:[[L,0],[L,W]],mitad:[[L/2,0],[L/2,W]],
  circulo_central:arco(L/2,cy,r,0,360,60)};
 for(const [lado,s] of [['izq',1],['der',-1]]){const x0=s===1?0:L;
  l[`llave_${lado}_lejos`]=[[x0,cy-ha],[x0+s*ll,cy-ha]];l[`llave_${lado}_cerca`]=[[x0,cy+ha],[x0+s*ll,cy+ha]];l[`tiro_libre_${lado}`]=[[x0+s*ll,cy-ha],[x0+s*ll,cy+ha]];
  const a0=s===1?-90:90;l[`semicirculo_${lado}`]=arco(x0+s*ll,cy,rtl,a0,a0+180,30);
  const xc=x0+s*tc,dy=cy-dl,dx=Math.sqrt(Math.max(rt*rt-dy*dy,0));
  l[`triple_${lado}_recto_lejos`]=[[x0,dl],[xc+s*dx,dl]];l[`triple_${lado}_recto_cerca`]=[[x0,W-dl],[xc+s*dx,W-dl]];
  const ang=Math.atan2(dy,dx)*180/Math.PI;l[`triple_${lado}_arco`]=s===1?arco(xc,cy,rt,-ang,ang,50):arco(xc,cy,rt,180-ang,180+ang,50);
  l[`linea4_${lado}`]=[[x0+s*l4,0],[x0+s*l4,W]];}
 return l;}
// Puntos cada "paso" metros sobre todas las lineas
// Puntos cada "paso" metros sobre todas las lineas: [x, y, tx, ty] (tx,ty = direccion de la linea, unitaria)
export function muestrasLineas(paso=0.25,dim=CANCHA){const out=[];for(const pts of Object.values(lineasCancha(dim)))for(let i=1;i<pts.length;i++){
 const [a,b]=[pts[i-1],pts[i]],largo=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.round(largo/paso)),tx=(b[0]-a[0])/(largo||1),ty=(b[1]-a[1])/(largo||1);
 for(let k=i===1?0:1;k<=n;k++)out.push([a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n,tx,ty]);}
 return out;}

// Color de la cancha: mediana de la franja baja central de la imagen (casi siempre es piso), como pipeline/cancha/superficie.py
export function colorCancha(rgb,w,h){const r=[],g=[],b=[];for(let y=Math.floor(h*0.7);y<Math.floor(h*0.95);y+=2)for(let x=Math.floor(w*0.25);x<Math.floor(w*0.75);x+=2){const i=3*(y*w+x);r.push(rgb[i]);g.push(rgb[i+1]);b.push(rgb[i+2]);}
 const med=a=>a.sort((p,q)=>p-q)[a.length>>1]??0;return [med(r),med(g),med(b)];}
// rgb: Buffer w*h*3. Devuelve Uint8Array con 1 en los pixeles de linea blanca: claro, poco saturado, mas claro que su
// entorno, y con el entorno del color de la cancha (descarta cielo, arboles, rejas y letreros fuera del piso).
export function mascaraBlanca(rgb,w,h,{radio=5,contraste=18,saturacionMax=60,minimo=100,fondo=colorCancha(rgb,w,h),distanciaFondo=40}={}){const n=w*h,m=new Uint8Array(n);
 const W1=w+1,I=[0,1,2,3].map(()=>new Float64Array(W1*(h+1)));// integrales de R, G, B y luminancia
 for(let y=0;y<h;y++){const s=[0,0,0,0];for(let x=0;x<w;x++){const i=3*(y*w+x),v=[rgb[i],rgb[i+1],rgb[i+2],(rgb[i]+rgb[i+1]+rgb[i+2])/3];
  for(let k=0;k<4;k++){s[k]+=v[k];I[k][(y+1)*W1+x+1]=I[k][y*W1+x+1]+s[k];}}}
 const caja=(k,x0,y0,x1,y1)=>I[k][y1*W1+x1]-I[k][y0*W1+x1]-I[k][y1*W1+x0]+I[k][y0*W1+x0];
 for(let y=0;y<h;y++){const y0=Math.max(0,y-radio),y1=Math.min(h,y+radio+1);for(let x=0;x<w;x++){const i=y*w+x,r=rgb[3*i],g=rgb[3*i+1],b=rgb[3*i+2],L=(r+g+b)/3;
  if(L<minimo||Math.max(r,g,b)-Math.min(r,g,b)>saturacionMax)continue;
  const x0=Math.max(0,x-radio),x1=Math.min(w,x+radio+1),a=(x1-x0)*(y1-y0);if(L-caja(3,x0,y0,x1,y1)/a<contraste)continue;
  // color del entorno en una caja mas grande (la linea misma pesa poco)
  if(fondo){const X0=Math.max(0,x-2*radio),X1=Math.min(w,x+2*radio+1),Y0=Math.max(0,y-2*radio),Y1=Math.min(h,y+2*radio+1),A=(X1-X0)*(Y1-Y0);
   const d=Math.max(Math.abs(caja(0,X0,Y0,X1,Y1)/A-fondo[0]),Math.abs(caja(1,X0,Y0,X1,Y1)/A-fondo[1]),Math.abs(caja(2,X0,Y0,X1,Y1)/A-fondo[2]));if(d>distanciaFondo)continue;}
  m[i]=1;}}
 return m;}
// Mapa del pixel de linea mas cercano (dos pasadas, aproximado): cerca[i] = indice del pixel blanco, dist[i] en pixeles.
export function mapaCercano(m,w,h){const n=w*h,cerca=new Int32Array(n).fill(-1),dist=new Float32Array(n).fill(Infinity);
 for(let i=0;i<n;i++)if(m[i]){cerca[i]=i;dist[i]=0;}
 const probar=(x,y,nx,ny)=>{if(nx<0||ny<0||nx>=w||ny>=h)return;const s=cerca[ny*w+nx];if(s<0)return;const d=Math.hypot(x-s%w,y-((s/w)|0)),i=y*w+x;if(d<dist[i]){dist[i]=d;cerca[i]=s;}};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){probar(x,y,x-1,y);probar(x,y,x-1,y-1);probar(x,y,x,y-1);probar(x,y,x+1,y-1);}
 for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){probar(x,y,x+1,y);probar(x,y,x+1,y+1);probar(x,y,x,y+1);probar(x,y,x-1,y+1);}
 return {w,h,cerca,dist,blancos:m.reduce((s,v)=>s+v,0)};}
// JPEG (cuadro del gimbal) -> vista para el ajuste. wx,wy = mundo del centro de la imagen; escala = zoomNormal/zoom.
export async function prepararVista(jpeg,{wx,wy,escala=1,ancho=320}){const sharp=(await import('sharp')).default;
 const {data,info}=await sharp(jpeg).resize({width:ancho}).removeAlpha().raw().toBuffer({resolveWithObject:true});
 return vistaDesdeRGB(data,info.width,info.height,{wx,wy,escala});}
export function vistaDesdeRGB(rgb,w,h,{wx,wy,escala=1}){const m=mascaraBlanca(rgb,w,h);return {wx,wy,escala,mapa:mapaCercano(m,w,h)};}

// Fraccion de las lineas del modelo (dentro de la imagen) que caen a <= tol pixeles de un blanco, en una vista.
function puntaje(modelo,v,muestras,tol=2){const proj=vistaCamara(modelo,v.wx,v.wy,v.escala),{w,h,dist}=v.mapa;let dentro=0,bien=0;
 for(const [x,y] of muestras){const q=proj(x,y);if(!q)continue;const px=Math.round(q.u*w),py=Math.round(q.v*h);if(px<0||py<0||px>=w||py>=h)continue;dentro++;if(dist[py*w+px]<=tol)bien++;}
 return {dentro,bien};}
export function calidadVistas(modelo,vistas,muestras=muestrasLineas(0.25,modelo.cancha||CANCHA),tol=2){let d=0,b=0,ok=0;
 for(const v of vistas){const s=puntaje(modelo,v,muestras,tol);d+=s.dentro;b+=s.bien;if(s.dentro>=20&&s.bien/s.dentro>=0.5)ok++;}
 return {acierto:d?b/d:0,vistas_ok:ok,vistas:vistas.length,muestras:d};}
// Puntaje suave de una camara (proj) en una vista: cuanto de las lineas proyectadas cae cerca de pixeles blancos.
function suave(proj,v,muestras,tol){const {w,h,dist}=v.mapa;let s=0,dentro=0;
 for(const [x,y] of muestras){const q=proj(x,y);if(!q)continue;const px=Math.round(q.u*w),py=Math.round(q.v*h);if(px<0||py<0||px>=w||py>=h)continue;dentro++;s+=Math.max(0,1-dist[py*w+px]/tol);}
 return {s:s-0.15*dentro,dentro};}
// Angulos (az, el) del centro de una vista que mejor calzan las lineas, con la posicion y el foco del modelo.
// Busqueda en grilla gruesa (tolerancia amplia) y despues fina. Devuelve tambien que tan claro es el maximo.
export function buscarVista(modelo,v,{rangoAz=0.25,rangoEl=0.12,muestras=muestrasLineas(0.5,modelo.cancha||CANCHA),pasoAz=0.012,pasoEl=0.008,soloGrueso=false}={}){const p=modelo.p;
 const az0=(v.wx-p.a)/p.kx,el0=(v.wy-p.b)/p.ky;let mejor=null;const prob=(az,el,tol)=>({az,el,...suave(camaraAngulos(modelo,az,el,v.escala),v,muestras,tol)});
 const grilla=[];for(let az=az0-rangoAz;az<=az0+rangoAz+1e-9;az+=pasoAz)for(let el=Math.max(0.01,el0-rangoEl);el<=el0+rangoEl+1e-9;el+=pasoEl){const r=prob(az,el,12);grilla.push(r);if(!mejor||r.s>mejor.s)mejor=r;}
 if(soloGrueso)return mejor;
 for(const paso of [0.004,0.0015,0.0006]){const c=mejor;for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){const r=prob(c.az+i*paso,c.el+j*paso,paso>0.002?6:3);if(i===0&&j===0||!mejor.fino||r.s>mejor.s)if(!mejor.fino||r.s>mejor.s)mejor={...r,fino:true};}}
 // segundo maximo lejos del primero (> 0.04 rad): si puntua casi igual, la vista es ambigua (ej. solo un lateral)
 const b=grilla.reduce((m,r)=>Math.hypot(r.az-mejor.az,r.el-mejor.el)>0.04&&(!m||r.s>m.s)?r:m,null);const g=grilla.reduce((m,r)=>r.s>m.s?r:m,grilla[0]);
 const final=prob(mejor.az,mejor.el,2);return {az:mejor.az,el:mejor.el,acierto:final.dentro?(final.s+0.15*final.dentro)/final.dentro:0,dentro:final.dentro,claridad:b&&g.s>0?1-Math.max(0,b.s)/g.s:1};}
// Recta robusta y = a + k x (todas las parejas como candidatas; inliers a "tol"; minimos cuadrados con los inliers)
export function rectaRobusta(xs,ys,tol=0.02){const n=xs.length;if(n<2)return null;let mejor=null;
 for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){if(Math.abs(xs[j]-xs[i])<1e-4)continue;const k=(ys[j]-ys[i])/(xs[j]-xs[i]),a=ys[i]-k*xs[i];const inl=[];for(let q=0;q<n;q++)if(Math.abs(ys[q]-a-k*xs[q])<=tol)inl.push(q);if(!mejor||inl.length>mejor.length)mejor=inl;}
 if(!mejor||mejor.length<2)return null;const mx=mejor.reduce((s,q)=>s+xs[q],0)/mejor.length,my=mejor.reduce((s,q)=>s+ys[q],0)/mejor.length;
 let sxx=0,sxy=0;for(const q of mejor){sxx+=(xs[q]-mx)**2;sxy+=(xs[q]-mx)*(ys[q]-my);}if(sxx<1e-9)return null;const k=sxy/sxx;return {a:my-k*mx,k,inliers:mejor};}
// Ajuste con las vistas del barrido. modelo0 = previo (manual, guardado o modeloPrevio con la posicion aproximada del
// gimbal). puntos = puntos manuales extra (opcionales). Por ronda:
//  a) cada vista por separado: angulos absolutos que calzan las lineas (posicion y foco actuales)
//  b) giro contado vs angulos: rectas robustas -> a, kx, b, ky (el foco sale de la pendiente)
//  c) ICP global punto-a-linea sobre los 7 parametros (corrige tambien la posicion y altura del gimbal)
export function ajustarConVistas(modelo0,vistas,{puntos=[],rondas=3,radios=[0.03,0.015,0.008],iter=3,buscarPos=true}={}){
 const cancha=modelo0.cancha||CANCHA,muestras=muestrasLineas(0.25,cancha);let p=NOMBRES_PARAM.map(k=>modelo0.p[k]);
 const mod=q=>({tipo:'angulos',cancha,p:comoObjeto(q)}),dep=(...x)=>process.env.DEPURAR&&console.log(...x);let porVista=[];
 for(let ronda=0;ronda<rondas;ronda++){
  if(ronda===0&&buscarPos)p=buscarPosicion(p,mod,vistas,dep);
  const m=mod(p);porVista=vistas.map(v=>({v,...buscarVista(m,v,{rangoAz:ronda?0.08:0.25,rangoEl:ronda?0.05:0.12})}));
  const buenas=porVista.filter(r=>r.acierto>=0.5&&r.claridad>=0.03&&r.dentro>=25);
  if(buenas.length>=3){const ra=rectaRobusta(buenas.map(r=>r.az),buenas.map(r=>r.v.wx)),re=rectaRobusta(buenas.map(r=>r.el),buenas.map(r=>r.v.wy));
   if(ra&&ra.k>0)[p[3],p[4]]=[ra.a,ra.k];if(re&&re.k>0)[p[5],p[6]]=[re.a,re.k];
   dep('ronda',ronda,'vistas buenas',buenas.length,'inliers',ra?.inliers.length,re?.inliers.length,p.map(v=>v.toFixed(3)).join(' '));}
  p=icp(p,mod,vistas,muestras,puntos,radios,iter,dep);}
 const modelo={...mod(p),p:comoObjeto(p)};
 return {modelo,calidad:{...calidadVistas(modelo,vistas,muestras),por_vista:porVista.map(r=>({wx:+r.v.wx.toFixed(3),wy:+r.v.wy.toFixed(3),acierto:+r.acierto.toFixed(2),claridad:+r.claridad.toFixed(2)}))}};}
// Posicion del gimbal: la que mejor explica (en grueso) un subconjunto de vistas, alrededor de la del modelo (+-3 m, +-1 m de
// altura). Para cada posicion, cada vista elige sus angulos; gana la suma de puntajes. El foco se mantiene.
function buscarPosicion(p,mod,vistas,dep){const sub=vistas.filter((_,i)=>i%Math.max(1,Math.floor(vistas.length/9))===0).slice(0,9),muestras=muestrasLineas(1,mod(p).cancha);
 let mejor=null;for(const dx of [-3,-1.5,0,1.5,3])for(const dy of [-3,-1.5,0,1.5,3])for(const dh of [-1,0,1]){const q=[...p];q[0]+=dx;q[1]+=dy;q[2]=Math.max(0.5,q[2]+dh);
  const m=mod(q);let s=0;for(const v of sub)s+=buscarVista(m,v,{muestras,pasoAz:0.02,pasoEl:0.012,soloGrueso:true}).s;if(!mejor||s>mejor.s)mejor={s,q};}
 dep('posicion',mejor.q.slice(0,3).map(v=>v.toFixed(2)).join(' '));return mejor.q;}
function icp(p,mod,vistas,muestras,puntos,radios,iter,dep){
 // ICP punto-a-linea: cada punto del modelo se empareja con el blanco mas cercano (radio que se achica) y el error es la
 // distancia PERPENDICULAR a la linea proyectada (deslizar a lo largo de la linea no cuesta) + Levenberg-Marquardt
 for(const radio of radios)for(let it=0;it<iter;it++){const pares=[];
  for(const v of vistas){const proj=vistaCamara(mod(p),v.wx,v.wy,v.escala),{w,h,dist,cerca}=v.mapa,rad=radio*w;
   for(const [x,y,tx,ty] of muestras){const q=proj(x,y);if(!q)continue;const px=Math.round(q.u*w),py=Math.round(q.v*h);if(px<0||py<0||px>=w||py>=h)continue;
    const i=py*w+px;if(dist[i]>rad||cerca[i]<0)continue;pares.push({v,x,y,tx,ty,u:(cerca[i]%w)/w,vv:((cerca[i]/w)|0)/h});}}
  if(pares.length<12)break;
  const resid=q=>{const r=[],m=mod(q),cache=new Map();for(const s of pares){let proj=cache.get(s.v);if(!proj){proj=vistaCamara(m,s.v.wx,s.v.wy,s.v.escala);cache.set(s.v,proj);}
    const z=proj(s.x,s.y),z2=proj(s.x+0.1*s.tx,s.y+0.1*s.ty);if(!z||!z2){r.push(0.05);continue;}const k=s.v.mapa.h/s.v.mapa.w;// todo en anchos de imagen
    let nx=-(z2.v-z.v)*k,ny=z2.u-z.u;const n=Math.hypot(nx,ny)||1;nx/=n;ny/=n;r.push((z.u-s.u)*nx+(z.v-s.vv)*k*ny);}
   // puntos manuales (si hay) pesan como 20 correspondencias
   for(const pt of puntos){const g=vistaCamara(m,pt.wx,pt.wy,1)(pt.x_m,pt.y_m);if(g)r.push(...Array(20).fill(g.u-0.5),...Array(20).fill(g.v-0.5));else r.push(1,1);}
   return r;};
  p=levenbergMarquardt(resid,p,{iter:8,limitar:q=>{q[2]=clamp(q[2],0.3,40);return q;}}).p;
  dep(radio,it,pares.length,calidadVistas(mod(p),vistas,muestras).acierto.toFixed(3),p.map(v=>v.toFixed(3)).join(' '));}
 return p;}

// ---- imagen sintetica de una vista (pruebas y simulacion sin gimbal) ----
// Cancha terracota con lineas blancas segun el modelo "real"; opcional: manchas blancas (jugadores) y ruido.
export function renderizarVista(real,wx,wy,{w=320,h=180,escala=1,grosor=0.8,ruido=6,manchas=0,azar=Math.random}={}){
 const rgb=Buffer.alloc(w*h*3);for(let i=0;i<w*h;i++){const n=(azar()-0.5)*2*ruido;rgb[3*i]=clamp(178+n,0,255);rgb[3*i+1]=clamp(92+n,0,255);rgb[3*i+2]=clamp(80+n,0,255);}
 const proj=vistaCamara(real,wx,wy,escala),R=Math.ceil(grosor),punto=(px,py,c)=>{for(let dy=-R;dy<=R;dy++)for(let dx=-R;dx<=R;dx++){const x=Math.round(px+dx),y=Math.round(py+dy);
  if(x<0||y<0||x>=w||y>=h||dx*dx+dy*dy>grosor*grosor+0.01)continue;const i=3*(y*w+x);rgb[i]=c[0];rgb[i+1]=c[1];rgb[i+2]=c[2];}};
 for(const [x,y] of muestrasLineas(0.02,real.cancha||CANCHA)){const q=proj(x,y);if(q)punto(q.u*w,q.v*h,[235,235,228]);}
 for(let k=0;k<manchas;k++){const cx=azar()*w,cy=azar()*h,rr=2+azar()*4;for(let y=-rr;y<=rr;y++)for(let x=-rr*0.5;x<=rr*0.5;x++)punto(cx+x,cy+y,[240,240,240]);}
 return rgb;}
