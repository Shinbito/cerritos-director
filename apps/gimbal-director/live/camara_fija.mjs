// Pelota vista por la CAMARA FIJA (iPhone alto que ve toda la cancha), en METROS de la cancha, y su uso en el gimbal.
//
// Entradas (las dos terminan en EntradaCamaraFija.recibir):
//  1. HTTP local: POST /pelota_cancha {t_ms, x_m, y_m, visible, conf} (o una lista de esas muestras). Ver rutas_camara_fija.mjs.
//  2. Receptor USB/BLE del iPhone fijo: mensajes CUADRO del protocolo "Cerritos Vivo" v1 (docs/PROTOCOLO_BLE_VIVO.md del
//     repo cerritos-analisis-app): pelota en coordenadas de IMAGEN normalizadas -> metros con la homografia de 4 esquinas
//     de la camara fija (ReceptorCamaraFija). El transporte final lo define el otro equipo: aqui solo se reciben bytes.
// t_ms es el reloj del iPhone (ms desde que empezo su sesion): se pasa al reloj local con el menor retraso visto.
// FusionCamaraFija junta entrada + calibracion del gimbal (calibracion_gimbal.mjs) y entrega al seguidor la pelota en
// coordenadas "mundo" del gimbal, con prediccion y correccion de deriva (el giro del gimbal se cuenta a ciegas).
import {aplicarH,aMundo,homografiaDLT} from './calibracion_gimbal.mjs';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const camaraFijaDefaults={
 latencia:0.1,// s desde la foto del iPhone hasta que llega aqui (deteccion + envio), sin contar diferencias de reloj
 edadMax:0.6,// s: mas vieja que esto no se usa
 ventanaVel:0.5,// s de muestras para estimar la velocidad
 extrapolarMax:0.4,// s maximos de prediccion hacia adelante
 velMax:20,// m/s
 margen:3,// m fuera de la cancha que se aceptan (pelota afuera, error de calibracion)
};

export function validarMuestra(m,dim={largo:28,ancho:15},margen=camaraFijaDefaults.margen){
 if(!m||typeof m!=='object')throw Error('Muestra invalida: se espera {t_ms,x_m,y_m,visible,conf}');
 const visible=m.visible!==false&&m.visible!==0;
 if(m.t_ms!=null&&!Number.isFinite(+m.t_ms))throw Error('t_ms invalido');
 if(visible){if(!Number.isFinite(+m.x_m)||!Number.isFinite(+m.y_m))throw Error('x_m e y_m deben ser numeros');
  if(+m.x_m<-margen||+m.x_m>dim.largo+margen||+m.y_m<-margen||+m.y_m>dim.ancho+margen)throw Error('Pelota fuera de la cancha ('+m.x_m+', '+m.y_m+')');}
 const conf=m.conf==null?1:+m.conf;if(!Number.isFinite(conf)||conf<0||conf>1)throw Error('conf debe estar entre 0 y 1');
 return {t_ms:m.t_ms==null?null:+m.t_ms,x_m:visible?+m.x_m:null,y_m:visible?+m.y_m:null,visible,conf};}

export class EntradaCamaraFija{
 constructor(o={}){this.c={...camaraFijaDefaults,...o};this.dim=o.dimensiones||{largo:28,ancho:15};this.reset();}
 reset(){this.hist=[];this.ultima=null;this.offsets=[];this.ultimoTms=null;this.recibidas=[];this.errores=0;this.fuente=null;}
 // ahora = segundos locales (performance.now()/1000 en main.mjs)
 recibir(m,ahora,fuente='http'){const s=validarMuestra(m,this.dim,this.c.margen);
  // reloj: si t_ms retrocede, el iPhone reinicio su sesion
  if(s.t_ms!=null&&this.ultimoTms!=null&&s.t_ms<this.ultimoTms-1000){this.offsets=[];this.hist=[];}
  let t=ahora-this.c.latencia;
  if(s.t_ms!=null){this.ultimoTms=s.t_ms;this.offsets.push({o:ahora-s.t_ms/1000,a:ahora});this.offsets=this.offsets.filter(x=>ahora-x.a<=10).slice(-200);
   const o=Math.min(...this.offsets.map(x=>x.o));t=s.t_ms/1000+o-this.c.latencia;}
  if(this.hist.length&&t<this.hist.at(-1).t-1e-6&&s.t_ms==null)t=this.hist.at(-1).t;
  const q={t,x:s.x_m,y:s.y_m,visible:s.visible,conf:s.conf,llegada:ahora};this.ultima=q;this.fuente=fuente;
  this.recibidas.push(ahora);while(this.recibidas.length&&ahora-this.recibidas[0]>2)this.recibidas.shift();
  if(s.visible){if(this.hist.length&&t<=this.hist.at(-1).t)this.hist=this.hist.filter(h=>h.t<t);this.hist.push(q);while(this.hist.length&&t-this.hist[0].t>2)this.hist.shift();}
  return q;}
 // pelota (metros) a la hora local t: ultima vista + velocidad (minimos cuadrados), prediccion limitada. null si vencida.
 posicionEn(t){const h=this.hist;if(!h.length)return null;const u=h.at(-1);const edad=t-u.t;
  if(edad>this.c.edadMax)return null;
  // si la camara fija dice explicitamente que ya NO ve la pelota desde hace un rato, no inventar
  if(this.ultima&&!this.ultima.visible&&this.ultima.t-u.t>this.c.edadMax/2)return null;
  const v=this.velocidad();const dt=clamp(edad,0,this.c.extrapolarMax);
  return {x:u.x+v.x*dt,y:u.y+v.y*dt,vx:v.x,vy:v.y,t:u.t,edad,conf:u.conf};}
 velocidad(){const h=this.hist,u=h.at(-1);const ps=h.filter(p=>u.t-p.t<=this.c.ventanaVel);if(ps.length<2)return {x:0,y:0};
  const mt=ps.reduce((s,p)=>s+p.t,0)/ps.length,sxx=ps.reduce((s,p)=>s+(p.t-mt)**2,0);if(sxx<1e-6)return {x:0,y:0};
  const k=e=>ps.reduce((s,p)=>s+(p.t-mt)*(p[e]),0)/sxx;let x=k('x'),y=k('y');const n=Math.hypot(x,y);if(n>this.c.velMax){x*=this.c.velMax/n;y*=this.c.velMax/n;}return {x,y};}
 estado(ahora){const u=this.ultima,p=this.posicionEn(ahora);const r=v=>v==null?null:Math.round(v*100)/100;
  return {conectada:!!u&&ahora-u.llegada<2,fuente:this.fuente,muestras_por_s:+(this.recibidas.length/2).toFixed(1),edad_ms:u?Math.round((ahora-u.t)*1000):null,
   visible:!!p,x_m:r(p?.x),y_m:r(p?.y),vx:r(p?.vx),vy:r(p?.vy)};}
}

// ---- protocolo "Cerritos Vivo" v1 (little-endian) ----
// Mensaje CUADRO (0x01) completo (sin la cabecera de fragmentacion de 2 bytes del BLE).
export function decodificarCuadro(buf){const b=Buffer.isBuffer(buf)?buf:Buffer.from(buf);
 if(b.length<14)throw Error('CUADRO corto ('+b.length+' bytes)');if(b[0]!==0x01)throw Error('No es CUADRO (tipo '+b[0]+')');
 if(b[1]>1)throw Error('Version de CUADRO no soportada: '+b[1]);
 const n=b[8],flags=b[9];if(b.length<14+8*n)throw Error('CUADRO incompleto: '+n+' detecciones y '+b.length+' bytes');
 const det=[];for(let i=0;i<n;i++){const o=14+8*i;det.push({id:b.readUInt16LE(o),clase:b[o+2],conf:b[o+3]/255,x:b.readUInt16LE(o+4)/65535,y:b.readUInt16LE(o+6)/65535});}
 return {tipo:1,version:b[1],seq:b.readUInt16LE(2),t_ms:b.readUInt32LE(4),visible:!!(flags&1),pausada:!!(flags&2),pelota:{x:b.readUInt16LE(10)/65535,y:b.readUInt16LE(12)/65535},detecciones:det};}
// Arma un CUADRO (para pruebas y para el simulador).
export function codificarCuadro({seq=0,t_ms=0,visible=true,pausada=false,pelota={x:0,y:0},detecciones=[]}){const b=Buffer.alloc(14+8*detecciones.length);
 const u16=v=>clamp(Math.floor(v*65535),0,65535);b[0]=1;b[1]=1;b.writeUInt16LE(seq&0xffff,2);b.writeUInt32LE(t_ms>>>0,4);b[8]=detecciones.length;b[9]=(visible?1:0)|(pausada?2:0);
 b.writeUInt16LE(u16(pelota.x),10);b.writeUInt16LE(u16(pelota.y),12);
 detecciones.forEach((d,i)=>{const o=14+8*i;b.writeUInt16LE(d.id&0xffff,o);b[o+2]=d.clase;b[o+3]=clamp(Math.floor(d.conf*255),0,255);b.writeUInt16LE(u16(d.x),o+4);b.writeUInt16LE(u16(d.y),o+6);});return b;}
// Junta notificaciones fragmentadas (byte 0 = msg_seq, byte 1 = indice<<4 | total-1). Devuelve el mensaje o null.
export class Reensamblador{
 constructor(){this.seq=null;this.partes=[];}
 agregar(buf){const b=Buffer.from(buf);if(b.length<2)return null;const seq=b[0],i=b[1]>>4,total=(b[1]&15)+1;
  if(seq!==this.seq){this.seq=seq;this.partes=new Array(total);}this.partes[i]=b.subarray(2);
  if(this.partes.length===total&&[...this.partes].every(Boolean)){const m=Buffer.concat(this.partes);this.seq=null;this.partes=[];return m;}return null;}
}
// CUADRO -> metros. calibracion de la camara fija: {H:[9]} (imagen normalizada -> metros) o {imagen:[[u,v]x4+], cancha:[[x,y]x4+]}.
export function homografiaFija(cal){if(!cal)return null;if(Array.isArray(cal.H)&&cal.H.length===9)return cal.H;
 if(cal.imagen?.length>=4&&cal.cancha?.length===cal.imagen.length)return homografiaDLT(cal.imagen.map(([u,v],i)=>({x:u,y:v,u:cal.cancha[i][0],v:cal.cancha[i][1]})));return null;}
export class ReceptorCamaraFija{
 constructor({entrada,calibracion}){this.entrada=entrada;this.H=homografiaFija(calibracion);this.reens=new Reensamblador();this.cuadros=0;this.error=null;}
 ponerCalibracion(cal){this.H=homografiaFija(cal);}
 // fragmentado=true si llegan las notificaciones BLE tal cual (con la cabecera de 2 bytes)
 recibir(buf,ahora,{fragmentado=false}={}){try{const m=fragmentado?this.reens.agregar(buf):Buffer.from(buf);if(!m)return null;if(m[0]!==0x01)return null;// ESTADO/FOTO: se ignoran
  const c=decodificarCuadro(m);if(!this.H)throw Error('Camara fija sin calibrar (falta camaraFija.calibracion en config.json)');
  this.cuadros++;if(c.pausada||!c.visible)return this.entrada.recibir({t_ms:c.t_ms,visible:false},ahora,'usb');
  const p=aplicarH(this.H,c.pelota.x,c.pelota.y);this.error=null;return this.entrada.recibir({t_ms:c.t_ms,x_m:p.x,y_m:p.y,visible:true,conf:1},ahora,'usb');}
  catch(e){this.error=e.message;throw e;}}
}

// ---- fusion: camara fija -> mundo del gimbal ----
export const fusionDefaults={derivaGanancia:0.08,derivaMax:0.35,derivaResiduoMax:0.2,derivaSimultaneo:0.08};
export class FusionCamaraFija{
 constructor({entrada,calibracion,...o}){this.entrada=entrada;this.cal=calibracion;this.c={...fusionDefaults,...o};this.deriva={x:0,y:0};this.ultimaFoto=null;this.correcciones=0;}
 listo(){return !!this.cal?.modelo;}
 // pelota de la camara fija en mundo del gimbal a la hora T (incluye deriva), con velocidad en mundo/s
 en(T){if(!this.listo())return null;const p=this.entrada.posicionEn(T);if(!p)return null;const m=this.cal.modelo;
  const w=aMundo(m,p.x,p.y),dt=0.1,w2=aMundo(m,p.x+p.vx*dt,p.y+p.vy*dt);if(!w||!Number.isFinite(w.x)||!Number.isFinite(w.y))return null;
  return {x:w.x+this.deriva.x,y:w.y+this.deriva.y,vx:(w2.x-w.x)/dt,vy:(w2.y-w.y)/dt,edad:p.edad,metros:{x:p.x,y:p.y}};}
 // Reanclar con un punto conocido: el centro de la imagen del gimbal esta en mundo (wx,wy) y apunta a (x_m,y_m)
 reanclar(x_m,y_m,mundo){const w=aMundo(this.cal.modelo,x_m,y_m);this.deriva={x:mundo.x-w.x,y:mundo.y-w.y};return this.deriva;}
 // Correccion de deriva: cuando el gimbal y la camara fija ven la pelota a la vez, el residuo se va al offset (lento).
 actualizar(seguidor){const f=seguidor?.foto;if(!this.listo()||!f||f===this.ultimaFoto||seguidor.visto!==f.t)return false;this.ultimaFoto=f;
  const h=this.entrada.hist;if(!h.length)return false;// muestra de la camara fija cercana en el tiempo
  let q=null;for(const p of h)if(Math.abs(p.t-f.t)<=this.c.derivaSimultaneo&&(!q||Math.abs(p.t-f.t)<Math.abs(q.t-f.t)))q=p;if(!q)return false;
  const w=aMundo(this.cal.modelo,q.x,q.y),rx=f.x-(w.x+this.deriva.x),ry=f.y-(w.y+this.deriva.y);
  if(Math.hypot(rx,ry)>this.c.derivaResiduoMax)return false;// otra pelota o error grande: no corregir con esto
  const g=this.c.derivaGanancia,M=this.c.derivaMax;this.deriva={x:clamp(this.deriva.x+g*rx,-M,M),y:clamp(this.deriva.y+g*ry,-M,M)};this.correcciones++;return true;}
 estado(){return {calibrado:this.listo(),deriva:{x:+this.deriva.x.toFixed(3),y:+this.deriva.y.toFixed(3)},correcciones:this.correcciones};}
}
