// Cuándo arrancar el buffer del VAR de un iPhone (ffmpeg que lee el video del receptor).
// Antes se lanzaba apenas el puerto del receptor estaba abierto: si el iPhone figuraba por USB pero el receptor no traía
// video («reconectando: el iPhone rechazó la conexión…»), ffmpeg moría con «Error opening output files: Invalid
// argument» y se relanzaba cada ~5 s para siempre, llenando el registro. Ahora:
//  - sólo se lanza si el /estado del receptor confirma video (conectado: true o fps > 0);
//  - si ffmpeg muere, se espera con retroceso creciente (5, 10, 20, 40, 60, 60… s) antes de reintentar;
//  - el motivo se registra una vez (y cuando cambia), no en cada intento.
export const ESPERAS_VAR=[5000,10000,20000,40000,60000];
// Un ffmpeg que alcanzó a correr este tiempo se considera sano: al morir, el retroceso vuelve a empezar.
export const SANO_MS=60000;
export function receptorConVideo(estado){return !!estado&&(estado.conectado===true||Number(estado.fps)>0);}
export async function estadoReceptor(puerto,{fetchFn=fetch,timeout=800}={}){
 try{const r=await fetchFn(`http://127.0.0.1:${puerto}/estado`,{signal:AbortSignal.timeout(timeout)});return r.ok?await r.json():null;}catch{return null;}}
export class ArranqueVar{
 constructor({log=()=>{},ahora=()=>Date.now()}={}){Object.assign(this,{log,ahora});this.camaras=new Map();}
 de(nombre){let c=this.camaras.get(nombre);if(!c)this.camaras.set(nombre,c={fallos:0,hasta:0,inicio:0,motivo:null});return c;}
 // Anota el motivo sólo si su CATEGORÍA es nueva para esa cámara: el texto del receptor («reconectando: <error>») puede
 // variar entre intentos y no debe volver a llenar el registro.
 avisar(nombre,motivo,detalle=''){const c=this.de(nombre);if(c.motivo===motivo)return false;c.motivo=motivo;this.log(nombre+': '+motivo+(detalle?' ('+detalle+')':''));return true;}
 // ¿Se puede lanzar ahora? `estado` = respuesta del /estado del receptor (null si no responde).
 decidir(nombre,estado){const c=this.de(nombre),t=this.ahora();
  if(t<c.hasta)return {lanzar:false,motivo:'esperando',espera:c.hasta-t};
  if(!receptorConVideo(estado)){const det=estado?.estado?String(estado.estado).slice(0,140):estado?'sin video':'el receptor no responde';
   this.avisar(nombre,'no se arranca hasta que llegue video del iPhone',det);return {lanzar:false,motivo:'sin video'};}
  return {lanzar:true};}
 lanzado(nombre){const c=this.de(nombre);c.inicio=this.ahora();
  if(c.motivo?.startsWith('no se arranca')){c.motivo=null;this.log(nombre+': llega video, se arranca el buffer');}else if(!c.fallos&&!c.motivo)this.log('arranca '+nombre);}
 // ffmpeg terminó: programa la próxima espera. Devuelve los ms de espera.
 murio(nombre,error=''){const c=this.de(nombre),t=this.ahora();if(c.inicio&&t-c.inicio>=SANO_MS)c.fallos=0;
  const espera=ESPERAS_VAR[Math.min(c.fallos,ESPERAS_VAR.length-1)];c.fallos++;c.hasta=t+espera;c.inicio=0;
  this.avisar(nombre,'se detuvo; reintento con espera creciente (hasta '+ESPERAS_VAR.at(-1)/1000+' s)',error?String(error).slice(0,200):'');return espera;}
 // El iPhone se desconectó: al volver empieza de cero.
 olvidar(nombre){this.camaras.delete(nombre);}
}
