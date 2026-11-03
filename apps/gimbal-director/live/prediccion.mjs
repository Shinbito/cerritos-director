// Prediccion de la pelota para el gimbal (reemplaza al Seguidor de engine.mjs; misma forma de uso).
//
// Por que: con ~10 detecciones/s y 100-200 ms entre que se saca la foto y que el gimbal realmente gira, apuntar a la
// ultima pelota vista llega tarde. Aqui:
//  1. Se lleva la cuenta de cuanto giro el gimbal con las ordenes que REALMENTE se mandaron (pan/tilt), con su retraso
//     (Bluetooth + app + motor) y su rampa. Asi una pelota "mundo" = posicion en la imagen + giro acumulado, y el
//     movimiento propio del gimbal no se confunde con movimiento de la pelota.
//  2. Filtro de Kalman (posicion + velocidad, aceleracion como ruido) por eje en esas coordenadas, con la hora de la
//     IMAGEN (no la de la deteccion).
//  3. Se apunta a donde estara la pelota cuando la orden de ahora llegue al motor (ahora + latencia), en la imagen que
//     habra entonces (descontando el giro que ya va en camino). Ademas se manda la velocidad de la pelota como
//     "adelanto" (feedforward): el gimbal acompana el pase en vez de perseguirlo.
//  4. Pelota perdida: sigue la prediccion (frenando) hasta perdidaMax; despues pasa SUAVE al centro de los jugadores.
//  5. Detecciones lejos de la prediccion se rechazan (gating de Mahalanobis); si se repiten coherentes (rebote fuerte,
//     pelotazo) y la pista no recibe nada, se re-engancha a ellas.
//  6. Salida con limite de velocidad y de aceleracion (sin tirones).
//  7. Camara fija (camara_fija.mjs): si el gimbal no ve la pelota hace mas de fijaTras s y la camara fija si, se apunta
//     a la posicion de la camara fija (en mundo, con su velocidad); al reencontrarla vuelve al seguimiento propio.
//     Estado "camara_fija". Las detecciones del gimbal cerca de ese punto se aceptan al tiro (re-enganche rapido).
//  8. Modos (config.json "prediccion": {"modo": "preciso" | "suave"}; se cambia en vivo con setModo):
//     - preciso: pelota siempre al centro (lo de siempre).
//     - suave: zona central grande (zonaAncho x zonaAlto de la imagen). Dentro no se corrige; al salir se corrige
//       suave hasta que vuelva a una linea interior (retorno), con histeresis. Cerca del borde (bordeUrgente) la
//       ganancia sube hacia la de una jugada rapida para no perderla. Tilt mas tranquilo (tiltSuave). Ademas activa
//       los filtros de candidatos (filtro_pelota.mjs): fuera de la cancha y objetos estaticos lejos del juego.
// Coordenadas: fraccion de la imagen [0,1]; x a la derecha, y hacia abajo. pan>0 gira a la derecha, tilt>0 hacia abajo.
import {FiltroEstaticos} from './filtro_pelota.mjs';
export const prediccionDefaults={
 // gimbal (CALIBRAR: ver OPTIMIZACION_MAC.md). campoPan: fraccion del ANCHO de la imagen que barre por segundo con pan=1
 latencia:0.15,latenciaCamara:0.05,campoPan:0.8,campoTilt:0.8,tauGimbal:0.1,
 // filtro
 ruidoAcel:4,ruidoMedida:0.01,gate:3,velMax:3,confMin:0.5,confInmediata:0.8,perdidaMax:0.6,friccion:2,robarTras:0.2,
 // control (mismos nombres que el Seguidor viejo donde aplica)
 tiltTarget:0.5,deadzone:0.03,respuesta:3,feedforward:1,maxSpeed:1,maxAccel:6,adelantoMax:0.5,
 // jugadores
 transicion:0.7,playersHold:1.5,suavJugadores:0.4,
 // Histeresis del gran angular. Las velocidades campo* se calibran a zoom normal.
 busqueda:false,busquedaJugadores:true,perdidaTras:0.18,buscarTras:0.5,confirmarTras:0.45,angularMin:1.2,zoomRate:2,
 compensarVisual:false,
 // camara fija: s sin ver la pelota antes de usarla, adelanto de su velocidad, radio (mundo) para re-enganchar,
 // zoom mientras se usa (null = lo que decida la busqueda)
 fijaTras:0.5,fijaFeedforward:0.7,radioFija:0.15,zoomFija:null,
 // modo y filtros (los parametros de zona solo se usan en modo suave)
 modo:'preciso',filtroCancha:false,filtroEstaticos:false,
 // (ajustados con la prueba de video, prueba_video/comparar_modos.mjs: ver PRUEBA_VIDEO.md)
 zonaAncho:0.5,zonaAlto:0.45,retorno:0.5,respuestaSuave:1.5,feedforwardSuave:0.5,feedforwardZona:0.3,velZona:0.1,maxAccelSuave:1.2,
 bordeUrgente:0.4,respuestaUrgente:3,maxAccelUrgente:3,tiltSuave:0.6,
};
// Lo que cambia cada modo sobre prediccionDefaults + config. config.json puede ajustar cada uno: "prediccion": {"modos": {"suave": {...}}}
export const MODOS={preciso:{},suave:{filtroCancha:true,filtroEstaticos:true}};
export const nombresModo=Object.keys(MODOS);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

// Kalman 1D posicion-velocidad con aceleracion aleatoria (ruido q) y medida de posicion (ruido r)
class Eje{
 constructor(p,v,pp,vv){this.p=p;this.v=v;this.P=[pp,0,0,vv];}
 predecir(dt,q){if(dt<=0)return;const [a,b,c,d]=this.P;this.p+=this.v*dt;
  const q2=q*q,dt2=dt*dt;// P = F P F' + Q
  this.P=[a+dt*(b+c)+dt2*d+q2*dt2*dt2/4, b+dt*d+q2*dt2*dt/2, c+dt*d+q2*dt2*dt/2, d+q2*dt2];}
 innov(z,r){return {nu:z-this.p,S:this.P[0]+r*r};}
 corregir(z,r){const {nu,S}=this.innov(z,r);const k0=this.P[0]/S,k1=this.P[2]/S;this.p+=k0*nu;this.v+=k1*nu;
  const [a,b,c,d]=this.P;this.P=[(1-k0)*a,(1-k0)*b,c-k1*a,d-k1*b];}
}

export class SeguidorPredictivo{
 constructor(o={}){this.base={...o};this.c=this.parametros(o.modo);this.reset();}
 parametros(modo){const m=nombresModo.includes(modo)?modo:'preciso';return {...prediccionDefaults,...MODOS[m],...this.base,...(this.base.modos?.[m]||{}),modo:m};}
 // Cambia de modo en vivo (sin perder la pista de la pelota ni el giro contado)
 setModo(modo){if(!nombresModo.includes(modo))throw Error('Modo desconocido: '+modo+' (usa '+nombresModo.join(' o ')+')');
  const c=this.parametros(modo);for(const k of Object.keys(this.c))delete this.c[k];Object.assign(this.c,c);this.corrige={x:false,y:false};return modo;}
 // fn(wx,wy,t) -> true para descartar un candidato (fuera de la cancha). Solo se usa con c.filtroCancha.
 usarFiltroCancha(fn){this.fueraCancha=typeof fn==='function'?fn:null;}
 reset(){this.ordenes=[];this.registrado=false;// [{t,pan,tilt}] ordenes mandadas de verdad
  this.g={t:null,ox:0,oy:0,vx:0,vy:0};this.hist=[];// estado del giro simulado e historial (t,ox,oy)
  this.kx=null;this.ky=null;this.tk=null;this.visto=null;this.foto=null;this.ancla=null;this.hits=0;// pista de la pelota (mundo)
  this.tent=[];// detecciones sin pista (para confirmar o re-enganchar)
  this.jug=null;// centro de jugadores en mundo {x,y,t}
  this.alfa=0;this.pan=0;this.tilt=0;this.last=null;this.target=null;this.kind='quieto';this.ball=null;this.players=null;
  this.estado='quieto';this.fase='QUIETO';this.zoom=2;this.zoomNormal=2;this.zoomDeseado=2;this.zoomT=-Infinity;
  this.inicio=null;this.abierta=null;this.reencuentro=null;this.prediccion=null;this.visual=null;this.fija=null;
  this.corrige={x:false,y:false};this.estaticos=new FiltroEstaticos(this.c.estaticos);this.descartadas=0;}
 // fn(T) -> {x,y,vx,vy} en coordenadas mundo (FusionCamaraFija.en) o null. Sin fn: comportamiento de siempre.
 usarCamaraFija(fn){this.externa=typeof fn==='function'?fn:null;}
 sinVer(t){return this.visto===null?Infinity:t-this.c.latenciaCamara-this.visto;}
 compensarCamara(players,t,o,escala){if(!this.c.compensarVisual||!players?.length)return;
  const puntos=players.map(p=>({x:(p.x-.5)*escala+.5+o.ox,y:(p.y-.5)*escala+.5+o.oy}));
  const anterior=this.visual,med=a=>a.sort((x,y)=>x-y)[a.length>>1];
  if(anterior&&t>anterior.t&&t-anterior.t<.3&&puntos.length>=4){
   const usados=new Set(),deltas=[];
   for(const p of puntos){let k=-1,dist=.12;for(let i=0;i<anterior.puntos.length;i++){if(usados.has(i))continue;const q=anterior.puntos[i],d=Math.hypot(p.x-q.x,p.y-q.y);if(d<dist){dist=d;k=i;}}
    if(k>=0){usados.add(k);const q=anterior.puntos[k];deltas.push({x:p.x-q.x,y:p.y-q.y});}}
   if(deltas.length>=4&&deltas.length>=puntos.length*.6){let dx=med(deltas.map(d=>d.x)),dy=med(deltas.map(d=>d.y));
    const mad=med(deltas.map(d=>Math.hypot(d.x-dx,d.y-dy)));
    if(mad<.015){
     // Solo corregir deriva en la direccion del giro ordenado (ganancia excesiva o tope).
     if(dx*this.g.vx<=0||Math.abs(dx)<.008)dx=0;if(dy*this.g.vy<=0||Math.abs(dy)<.008)dy=0;
     if(dx||dy){this.g.ox-=dx;this.g.oy-=dy;for(const h of this.hist)if(h.t>=t){h.ox-=dx;h.oy-=dy;}o.ox-=dx;o.oy-=dy;for(const p of puntos){p.x-=dx;p.y-=dy;}}
    }
   }
  }
  this.visual={t,puntos};
 }
 actualizarZoom(zoom,normal=2,t=0){if(Number.isFinite(zoom)&&zoom>0&&Number.isFinite(normal)&&normal>=1&&t>=this.zoomT){this.zoom=zoom;this.zoomNormal=normal;this.zoomT=t;}}
 estadoEn(t){const c=this.c;if(this.inicio===null)this.inicio=t;
  const edad=this.visto===null?Infinity:Math.max(0,t-this.visto-c.latenciaCamara);
  const buscando=c.busqueda&&t-this.inicio>=c.buscarTras&&edad>=c.buscarTras;
  if(buscando){if(this.abierta===null)this.abierta=t;this.reencuentro=null;this.fase='BUSCANDO';this.estado='buscando';this.zoomDeseado=1;}
  else if(this.abierta!==null&&edad<c.perdidaTras){
   this.reencuentro??=t;this.fase='REENCONTRADA';this.estado='siguiendo';
   const centrada=this.target&&Math.abs(this.target.x-.5)<.2&&Math.abs(this.target.y-c.tiltTarget)<.2;
   this.zoomDeseado=t-this.reencuentro>=c.confirmarTras&&t-this.abierta>=c.angularMin&&centrada?this.zoomNormal:1;
   if(this.zoomDeseado===this.zoomNormal&&this.zoom>=this.zoomNormal*.97){this.abierta=null;this.reencuentro=null;this.fase='SIGUIENDO';}
  }else if(edad<c.perdidaTras){this.fase='SIGUIENDO';this.estado='siguiendo';this.zoomDeseado=this.zoomNormal;}
  else{this.reencuentro=null;this.fase=this.visto===null?'QUIETO':'PERDIDA';this.estado=this.visto===null?'quieto':'perdida';if(this.abierta===null)this.zoomDeseado=this.zoomNormal;}
 }
 // orden que REALMENTE se mando al gimbal (0,0 si el puente no esta conectado o el automatico esta apagado)
 registrar(pan,tilt,t){this.registrado=true;this.ordenes.push({t,pan,tilt});if(this.ordenes.length>400)this.ordenes.splice(0,100);}
 ordenEn(t){// orden vigente en el motor a la hora t (mandada antes de t - latencia)
  const L=this.c.latencia;let o=null;for(let i=this.ordenes.length-1;i>=0;i--)if(this.ordenes[i].t<=t-L){o=this.ordenes[i];break;}return o||{pan:0,tilt:0};}
 // simula el giro del gimbal (retraso + rampa de primer orden) desde el estado s hasta T
 avanzar(s,T){if(s.t===null){s.t=T;return s;}const c=this.c;
  while(s.t<T-1e-9){const dt=Math.min(0.01,T-s.t);const o=this.ordenEn(s.t+dt/2);const a=1-Math.exp(-dt/Math.max(1e-3,c.tauGimbal));
   s.vx+=(o.pan*c.campoPan-s.vx)*a;s.vy+=(o.tilt*c.campoTilt-s.vy)*a;s.ox+=s.vx*dt;s.oy+=s.vy*dt;s.t+=dt;}return s;}
 giroHasta(T){this.avanzar(this.g,T);this.hist.push({t:this.g.t,ox:this.g.ox,oy:this.g.oy});if(this.hist.length>300)this.hist.splice(0,100);}
 giroEn(t){// giro acumulado a la hora t (pasado: interpolado del historial; futuro: simulado con las ordenes ya mandadas)
  const h=this.hist;if(!h.length)return {ox:0,oy:0};
  if(t>=h[h.length-1].t){const s=this.avanzar({...this.g},t);return {ox:s.ox,oy:s.oy};}
  if(t<=h[0].t)return {ox:h[0].ox,oy:h[0].oy};
  let i=h.length-1;while(i>0&&h[i-1].t>t)i--;const a=h[i-1],b=h[i],u=(t-a.t)/((b.t-a.t)||1);return {ox:a.ox+(b.ox-a.ox)*u,oy:a.oy+(b.oy-a.oy)*u};}
 predecirPista(t){if(!this.kx||t<=this.tk)return;const dt=t-this.tk,q=this.c.ruidoAcel;this.kx.predecir(dt,q);this.ky.predecir(dt,q*9/16);this.tk=t;}
 iniciar(z,t,v={x:0,y:0}){const r=this.c.ruidoMedida;this.kx=new Eje(z.x,v.x,r*r,0.5);this.ky=new Eje(z.y,v.y,r*r,0.3);this.tk=t;this.visto=t;this.hits=1;this.tent=[];this.fijar(t);}
 fijar(t){this.foto={t,x:this.kx.p,y:this.ky.p,vx:this.kx.v,vy:this.ky.v};}
 // Compatible con Seguidor.observe(ball, players, t). candidatos = TODAS las pelotas del detector (sin filtrar por el
 // BallTracker viejo: aqui se confirman con la prediccion). t = hora de la IMAGEN.
 observe(ball,players,t,candidatos,zoom=this.zoom,normal=this.zoomNormal){const c=this.c;const ti=t-c.latenciaCamara;const o=this.giroEn(ti),escala=normal/zoom;
  this.compensarCamara(players,ti,o,escala);
  const mundo=(v,eje)=>(v-.5)*escala+.5+(eje==='x'?o.ox:o.oy);
  let lista=(candidatos||(ball?[ball]:[])).filter(b=>b&&b.conf>=c.confMin&&Number.isFinite(b.x)&&Number.isFinite(b.y)).map(b=>({x:mundo(b.x,'x'),y:mundo(b.y,'y'),conf:b.conf}));
  const n0=lista.length;
  if(c.filtroCancha&&this.fueraCancha)lista=lista.filter(z=>!this.fueraCancha(z.x,z.y,ti));
  if(c.filtroEstaticos)lista=this.estaticos.filtrar(lista,ti,this.jug);
  this.descartadas+=n0-lista.length;
  const r=c.ruidoMedida;
  if(this.kx&&ti-this.visto>c.perdidaMax)this.kx=this.ky=this.foto=null;// pista vencida
  let usada=null;
  if(this.kx){this.predecirPista(ti);
   // gating: distancia de Mahalanobis a la prediccion; la mejor por distancia y confianza
   let mejor=null,dm=Infinity;for(const z of lista){const a=this.kx.innov(z.x,r),b=this.ky.innov(z.y,r);const d=Math.sqrt(a.nu*a.nu/a.S+b.nu*b.nu/b.S)-z.conf;if(d<dm){dm=d;mejor=z;}}
   if(mejor&&dm+mejor.conf<=c.gate){this.kx.corregir(mejor.x,r);this.ky.corregir(mejor.y,r);this.kx.v=clamp(this.kx.v,-c.velMax,c.velMax);this.ky.v=clamp(this.ky.v,-c.velMax,c.velMax);this.visto=ti;this.hits++;this.fijar(ti);usada=mejor;}}
  // detecciones no usadas: confirmar pista nueva (2 coherentes, o 1 muy segura) o re-enganchar si la pista no ve nada
  const libres=lista.filter(z=>z!==usada);const nuevas=[];
  for(const z of libres){const prev=this.tent.filter(p=>ti>p.t&&ti-p.t<=0.45&&Math.hypot(z.x-p.x,z.y-p.y)<=0.06+c.velMax*(ti-p.t)).sort((a,b)=>Math.hypot(z.x-a.x,z.y-a.y)-Math.hypot(z.x-b.x,z.y-b.y))[0];
   nuevas.push({...z,t:ti,hits:prev?prev.hits+1:1,prev:prev?{x:prev.x,y:prev.y,t:prev.t}:null});}
  const sinPista=!this.kx,pistaCiega=this.kx&&!usada&&ti-this.visto>=c.robarTras;
  // cerca de donde la camara fija ve la pelota: basta una deteccion
  const ext=(sinPista||pistaCiega)&&this.externa&&this.sinVer(t)>=c.fijaTras?this.externa(ti):null;
  const cercaFija=z=>ext&&Math.hypot(z.x-ext.x,(z.y-ext.y)*9/16)<=c.radioFija;
  if(sinPista||pistaCiega){const cand=nuevas.filter(z=>z.hits>=2||(sinPista&&z.conf>=c.confInmediata)||cercaFija(z)).sort((a,b)=>(cercaFija(b)-cercaFija(a))||b.hits-a.hits||b.conf-a.conf)[0];
   if(cand){const dt=cand.prev?ti-cand.prev.t:0;this.iniciar(cand,ti,dt>0?{x:clamp((cand.x-cand.prev.x)/dt,-c.velMax,c.velMax),y:clamp((cand.y-cand.prev.y)/dt,-c.velMax,c.velMax)}:undefined);usada=cand;}}
  this.tent=[...this.tent.filter(p=>ti-p.t<=0.45),...nuevas].slice(-12);
  // jugadores: mediana de los pies (un jugador suelto en un borde no arrastra), suavizada en coordenadas mundo
  if(players?.length>=2){const xs=players.map(p=>mundo(p.x,'x')).sort((a,b)=>a-b),ys=players.map(p=>mundo(p.y,'y')).sort((a,b)=>a-b);const m={x:xs[xs.length>>1],y:ys[ys.length>>1]};
   if(!this.jug||ti-this.jug.t>c.playersHold)this.jug={...m,t:ti};else{const a=1-Math.exp(-(ti-this.jug.t)/c.suavJugadores);this.jug={x:this.jug.x+(m.x-this.jug.x)*a,y:this.jug.y+(m.y-this.jug.y)*a,t:ti};}}
  // compatibilidad con la pagina (dibuja seguidor.ball / players en la imagen)
  this.ball=usada?{x:(usada.x-o.ox-.5)/escala+.5,y:(usada.y-o.oy-.5)/escala+.5,t}:this.ball;this.players=this.jug?{x:(this.jug.x-o.ox-.5)/escala+.5,y:(this.jug.y-o.oy-.5)/escala+.5,t}:null;}
 // estado de la pelota en mundo a la hora T, desde la ultima correccion. Hasta "gracia" s despues de verla se
 // extrapola recto (es el hueco normal entre detecciones); de ahi en adelante la velocidad decae con friccion.
 pelotaEn(T){const s=this.foto;if(!s)return null;const c=this.c,f=c.friccion,gracia=0.3;
  const tau=clamp(T-s.t,0,c.perdidaMax+c.latencia+gracia),lin=Math.min(tau,gracia),cieg=tau-lin,dec=f>0?(1-Math.exp(-f*cieg))/f:cieg,k=Math.exp(-f*cieg);
  return {x:s.x+s.vx*(lin+dec),y:s.y+s.vy*(lin+dec),vx:s.vx*k,vy:s.vy*k};}
 hayPelota(t){return !!this.foto&&!!this.kx&&t-this.visto<=this.c.perdidaMax+this.c.latenciaCamara;}
 aim(t){const c=this.c;const T=t+c.latencia;const o=this.giroEn(T);
  // camara fija: el gimbal no ve la pelota hace rato y la camara fija si
  if(this.externa&&this.sinVer(t)>=c.fijaTras){const e=this.externa(T);
   if(e&&Number.isFinite(e.x)&&Number.isFinite(e.y)){this.fija=e;this.ancla={x:e.x,y:e.y};const k=c.fijaFeedforward;
    return {x:e.x-o.ox,y:e.y-o.oy,vx:k*(e.vx||0),vy:k*(e.vy||0),kind:'camara_fija',wx:e.x,wy:e.y};}}
  this.fija=null;
  const j=this.jug&&t-c.latenciaCamara-this.jug.t<=c.playersHold?this.jug:null,con=this.hayPelota(t);
  const b=con?this.pelotaEn(T):this.ancla;// sin pelota: se mezcla desde el ultimo punto predicho (sin saltos)
  const a=this.alfa;let x,y,vx=0,vy=0,kind;
  if(b&&(a>=0.999||!j)){if(!con&&!j)return null;x=b.x;y=b.y;if(con){vx=b.vx;vy=b.vy;}kind=t-this.visto>0.35?'prediccion':'pelota';}
  else if(j&&(!b||a<=0.001)){x=j.x;y=j.y;kind='jugadores';}
  else if(j){x=a*b.x+(1-a)*j.x;y=a*b.y+(1-a)*j.y;if(con){vx=a*b.vx;vy=a*b.vy;}kind='mezcla';}
  else return null;
  if(con)this.ancla={x:b.x,y:b.y};
  return {x:x-o.ox,y:y-o.oy,vx,vy,kind,wx:x,wy:y};}
 // devuelve {pan,tilt} en [-1,1] (velocidad); llamar seguido (20 veces por segundo) aunque no haya deteccion nueva
 step(t){const c=this.c;const dt=this.last===null?0.05:clamp(t-this.last,0,0.2);this.last=t;this.giroHasta(t);
  // mezcla pelota <-> jugadores: sube rapido al volver la pelota, baja en "transicion" segundos al perderla
  const hay=this.hayPelota(t);this.alfa=clamp(this.alfa+(hay?2:-1)*dt/c.transicion,0,1);if(hay&&!this.jug)this.alfa=1;
  this.estadoEn(t);const a=this.aim(t);let wp=0,wt=0;const ratio=this.zoom/this.zoomNormal;
  if(a?.kind==='camara_fija'){this.estado='camara_fija';this.fase='CAMARA_FIJA';if(c.zoomFija!=null)this.zoomDeseado=c.zoomFija;}
  if(a){this.target={x:clamp((a.x-.5)*ratio+.5,0,1),y:clamp((a.y-.5)*ratio+.5,0,1),kind:a.kind};this.kind=a.kind;
   const futura=hay?this.pelotaEn(t+c.latencia):null,og=this.giroEn(t+c.latencia);
   this.prediccion=futura?{x:(futura.x-og.ox-.5)*ratio+.5,y:(futura.y-og.oy-.5)*ratio+.5}:null;
   // error al centro EN EL MOMENTO EN QUE LA ORDEN LLEGUE; zona muerta solo para la correccion (no para el adelanto)
   if(c.modo==='suave'){const s=controlSuave(this.corrige,(a.x-0.5)*ratio,(a.y-.5)*ratio-(c.tiltTarget-.5),c,a.vx,a.vy);
    // errores de la zona en imagen -> coordenadas de giro (a zoom normal)
    wp=(s.fx+s.kx*s.ex/ratio)/c.campoPan;wt=(s.fy+s.ky*s.ey/ratio)/c.campoTilt;this.acel=s.acel;}
   else{const dz=v=>Math.abs(v)<=c.deadzone/ratio?0:Math.sign(v)*(Math.abs(v)-c.deadzone/ratio);
   const ex=dz(a.x-0.5),ey=dz(a.y-(c.tiltTarget-.5)/ratio-.5);
   wp=(c.feedforward*a.vx+c.respuesta*ex)/c.campoPan;wt=(c.feedforward*a.vy+c.respuesta*ey)/c.campoTilt;this.acel=c.maxAccel;}
   wp=clamp(wp,-c.maxSpeed,c.maxSpeed);wt=clamp(wt,-c.maxSpeed,c.maxSpeed);}
  else{this.target=null;this.kind='quieto';this.prediccion=null;}
  // Sin pelota se abre primero; no barrer a ciegas durante la busqueda.
  if(c.busqueda&&this.fase==='BUSCANDO'&&!c.busquedaJugadores)wp=wt=0;
  const acel=a&&c.modo==='suave'?this.acel:c.maxAccel;
  const ramp=(v,w)=>v+clamp(w-v,-acel*dt,acel*dt);this.pan=ramp(this.pan,wp);this.tilt=ramp(this.tilt,wt);
  if(Math.abs(this.pan)<0.01&&wp===0)this.pan=0;if(Math.abs(this.tilt)<0.01&&wt===0)this.tilt=0;
  const r={pan:+this.pan.toFixed(3),tilt:+this.tilt.toFixed(3),kind:this.kind};
  if(!this.registrado)this.ordenes.push({t,pan:r.pan,tilt:r.tilt}),this.ordenes.length>400&&this.ordenes.splice(0,100);
  return r;}
}
// Ley de control del modo suave, por eje. ex, ey: posicion del objetivo respecto del centro de la zona, en fraccion de
// la imagen actual. corrige {x,y}: histeresis (se modifica). Devuelve el error a corregir (hasta la linea de retorno,
// no hasta el centro), ganancias, adelanto y aceleracion maxima, que suben con la urgencia (cerca del borde).
// vx, vy: velocidad de la pelota (mundo/s). Dentro de la zona solo se acompana su movimiento (feedforwardZona) si pasa
// de velZona (el ruido de una pelota quieta no mueve la camara). fx, fy: termino de adelanto ya multiplicado.
export function controlSuave(corrige,ex,ey,c,vx=0,vy=0){const r={acel:c.maxAccelSuave};let urg=0;
 const sinRuido=v=>Math.abs(v)<=(c.velZona??0.1)?0:v-Math.sign(v)*(c.velZona??0.1);
 for(const [eje,e,mitad,suav,v] of [['x',ex,c.zonaAncho/2,1,vx],['y',ey,c.zonaAlto/2,c.tiltSuave,vy]]){const m=Math.abs(e);
  if(m>mitad)corrige[eje]=true;else if(m<=mitad*c.retorno)corrige[eje]=false;
  const u=clamp((m-mitad)/Math.max(1e-6,c.bordeUrgente-mitad),0,1);urg=Math.max(urg,u);
  const k=(c.respuestaSuave+(c.respuestaUrgente-c.respuestaSuave)*u)*suav,ff=(c.feedforwardSuave+(c.feedforward-c.feedforwardSuave)*u)*suav;
  r['e'+eje]=corrige[eje]?Math.sign(e)*Math.max(0,m-mitad*c.retorno):0;r['k'+eje]=k;r['f'+eje]=corrige[eje]?ff*v:(c.feedforwardZona??0)*suav*sinRuido(v);}
 const au=c.maxAccelUrgente??c.maxAccel;r.acel=c.maxAccelSuave+(au-c.maxAccelSuave)*urg;r.urgencia=urg;return r;}
// Elige el seguidor segun config.json: "prediccion": {...} (por defecto activa) o "prediccion": false (el viejo).
export async function crearSeguidor(cfg){if(cfg.prediccion===false){const {Seguidor}=await import('./engine.mjs');return new Seguidor(cfg.seguidor);}
 return new SeguidorPredictivo({...(cfg.seguidor||{}),...(cfg.prediccion||{})});}
