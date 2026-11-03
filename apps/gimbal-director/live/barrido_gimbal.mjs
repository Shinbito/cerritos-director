// Calibracion AUTOMATICA del gimbal: barrido lento en una grilla de pan/tilt, una foto quieta en cada punto, lineas
// blancas de la cancha en cada foto (lineas_cancha.mjs) y ajuste del modelo metros -> mundo con todas las vistas.
//
// Uso (main.mjs): el operador deja el gimbal mirando el CENTRO de la cancha y aprieta "Calibrar automatico".
//   const b=new BarridoGimbal(opciones); b.iniciar(giroActual, t);
//   en el lazo de 20 Hz: const o=b.step(t, giroActual)  -> {pan,tilt} (velocidades, como el seguidor)
//   cuando b.pideVista: tomar un cuadro del gimbal posterior a b.pideVista.desde y b.entregarVista(await prepararVista(...))
//   al terminar (b.estado==='ajustando'): b.ajustar(modeloPrevio) -> {modelo, calidad}
// Seguridad: limites de giro respecto de la pose inicial (se detiene si los pasa), velocidad baja, tiempo maximo por
// punto y en total, y detener() en cualquier momento (boton del panel) -> ordenes en cero.
// El giro es el contado por el seguidor (mundo: anchos/altos de imagen a zoom normal), no un angulo medido.
import {ajustarConVistas} from './lineas_cancha.mjs';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export const barridoDefaults={
 panMin:-0.8,panMax:0.8,tiltMin:-0.15,tiltMax:0.3,// limites del barrido (mundo, respecto de la pose inicial)
 columnas:7,filas:3,velocidad:0.25,// orden maxima (|pan|,|tilt| <= velocidad)
 margen:0.08,// si el giro sale de los limites + margen: se detiene (seguridad)
 tolerancia:0.02,pausa:0.8,// llegar a menos de tolerancia y esperar quieto "pausa" s antes de la foto
 tiempoPunto:8,tiempoFoto:3,tiempoTotal:240,// s
 campoPan:0.8,campoTilt:0.8,ganancia:2,// para pasar error de mundo a orden de velocidad (mismos campo* del seguidor)
 calidadMin:0.85,vistasMin:5,
};
export function planBarrido(o=barridoDefaults){const pts=[];const lin=(a,b,n,i)=>n<=1?(a+b)/2:a+(b-a)*i/(n-1);
 for(let f=0;f<o.filas;f++){const fila=[];for(let c=0;c<o.columnas;c++)fila.push({dx:lin(o.panMin,o.panMax,o.columnas,c),dy:lin(o.tiltMin,o.tiltMax,o.filas,f)});
  pts.push(...(f%2?fila.reverse():fila));}// serpentina: no vuelve al otro extremo en cada fila
 return pts;}
export class BarridoGimbal{
 constructor(o={}){this.c={...barridoDefaults,...o};this.estado='inactivo';this.vistas=[];this.mensaje=null;this.resultado=null;this.pideVista=null;}
 activo(){return ['moviendo','asentando','foto'].includes(this.estado);}
 iniciar(giro,t){this.origen={x:giro.ox,y:giro.oy};this.plan=planBarrido(this.c);this.i=0;this.vistas=[];this.saltados=0;this.resultado=null;this.mensaje=null;
  this.t0=t;this.estado='moviendo';this.desde=t;this.pideVista=null;}
 detener(motivo='detenido por el operador'){if(this.activo()||this.estado==='ajustando'||this.estado==='calculando'){this.estado='detenido';this.mensaje=motivo;this.pideVista=null;}return {pan:0,tilt:0};}
 objetivo(){const p=this.plan[this.i];return p&&{ox:this.origen.x+p.dx,oy:this.origen.y+p.dy};}
 siguiente(t,saltado=false){if(saltado)this.saltados++;this.i++;this.pideVista=null;this.desde=t;
  this.estado=this.i>=this.plan.length?(this.vistas.length>=this.c.vistasMin?'ajustando':'fallido'):'moviendo';
  if(this.estado==='fallido')this.mensaje=`Solo ${this.vistas.length} vistas con lineas (minimo ${this.c.vistasMin})`;}
 // giro = {ox,oy} contado por el seguidor (seguidor.giroEn(t)). Devuelve la orden de velocidad.
 step(t,giro){const c=this.c;if(!this.activo())return {pan:0,tilt:0};
  const dx=giro.ox-this.origen.x,dy=giro.oy-this.origen.y;
  if(dx<c.panMin-c.margen||dx>c.panMax+c.margen||dy<c.tiltMin-c.margen||dy>c.tiltMax+c.margen)return this.detener('Seguridad: el giro salio de los limites del barrido');
  if(t-this.t0>c.tiempoTotal)return this.detener('Seguridad: tiempo maximo del barrido');
  const o=this.objetivo(),ex=o.ox-giro.ox,ey=o.oy-giro.oy;
  if(this.estado==='moviendo'){
   if(Math.hypot(ex,ey)<=c.tolerancia){this.estado='asentando';this.desde=t;return {pan:0,tilt:0};}
   if(t-this.desde>c.tiempoPunto){this.siguiente(t,true);return {pan:0,tilt:0};}
   const v=c.velocidad;return {pan:clamp(c.ganancia*ex/c.campoPan,-v,v),tilt:clamp(c.ganancia*ey/c.campoTilt,-v,v)};}
  if(this.estado==='asentando'&&t-this.desde>=c.pausa){this.estado='foto';this.desde=t;this.pideVista={desde:t,wx:0.5+giro.ox,wy:0.5+giro.oy,i:this.i};}
  if(this.estado==='foto'&&t-this.desde>c.tiempoFoto)this.siguiente(t,true);
  return {pan:0,tilt:0};}
 // vista = prepararVista(...) del cuadro pedido; null si no se pudo (se salta el punto)
 entregarVista(vista,t){if(this.estado!=='foto')return false;const ok=!!vista&&vista.mapa.blancos>=30;if(ok)this.vistas.push(vista);this.siguiente(t,!ok);return true;}
 // modelo0: calibracion previa (manual/guardada) o modeloPrevio(posicion aproximada del gimbal, centro en la pose inicial)
 ajustar(modelo0,opciones={}){if(this.estado!=='ajustando')throw Error('El barrido no esta listo para ajustar ('+this.estado+')');
  return this.aceptar(ajustarConVistas(modelo0,this.vistas,opciones));}
 // Igual, en un hilo aparte (el ajuste tarda varios segundos y no debe frenar las ordenes a 20 Hz ni la pagina)
 async ajustarEnHilo(modelo0,opciones={}){if(this.estado!=='ajustando')throw Error('El barrido no esta listo para ajustar ('+this.estado+')');
  this.estado='calculando';const {Worker}=await import('node:worker_threads');
  const r=await new Promise((ok,mal)=>{const w=new Worker(new URL('./ajuste_worker.mjs',import.meta.url),{workerData:{modelo0,vistas:this.vistas,opciones}});w.once('message',ok);w.once('error',mal);w.once('exit',c=>mal(Error('El hilo del ajuste termino sin resultado (codigo '+c+')')));});
  if(this.estado!=='calculando')return null;// detenido mientras calculaba
  this.estado='ajustando';return this.aceptar(r);}
 aceptar(r){const ok=r.calidad.acierto>=this.c.calidadMin&&r.calidad.vistas_ok>=Math.min(this.c.vistasMin,this.vistas.length);
  this.resultado={...r,ok};this.estado=ok?'listo':'fallido';
  this.mensaje=ok?`Calibrado: ${(r.calidad.acierto*100).toFixed(0)} % de las lineas calzan en ${r.calidad.vistas_ok}/${r.calidad.vistas} vistas`
   :`Las lineas no calzan (${(r.calidad.acierto*100).toFixed(0)} %): revisa la posicion aproximada del gimbal o calibra a mano primero`;
  return this.resultado;}
 resumen(){return {estado:this.estado,punto:this.plan?Math.min(this.i+1,this.plan.length):0,puntos:this.plan?.length??0,vistas:this.vistas.length,saltados:this.saltados??0,mensaje:this.mensaje,
  calidad:this.resultado?{acierto:+this.resultado.calidad.acierto.toFixed(3),vistas_ok:this.resultado.calidad.vistas_ok}:null};}
}
