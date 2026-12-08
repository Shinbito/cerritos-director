// Fuentes de cámara en OBS que quedaron muertas. La fuente es una página (http://127.0.0.1:puerto/): si OBS la cargó cuando el
// receptor aún no estaba (o se cortó), queda en negro para siempre aunque el iPhone esté mandando video. El receptor cuenta
// cuántos OBS lo están leyendo (obs); si hay imagen y nadie de OBS la lee, se recarga la fuente, igual que «Actualizar» en OBS.
// Sonido (08-12-2026, probado con OBS 33 e iPhone real): la página puede leer /audio.pcm y aun así no sonar en OBS hasta que el
// operador pulsa «Actualizar caché». Con la cámara al aire, el receptor recibiendo el micrófono y el mezclador de OBS sin nivel
// de esa fuente durante unas vueltas, se hace lo mismo solo. Como mucho 2 veces por conexión: la recarga parpadea la imagen al aire.
// medidor(): cliente de OBS suscrito a InputVolumeMeters (medidorOBS de estudio-obs.mjs); sin él no se revisa el sonido.
export class FuentesOBS{
 constructor({pedir,log=()=>{},ahora=Date.now,vueltas=3,pausa=15000,medidor=null,vueltasSonido=4,pausaSonido=20000,recargasSonido=2}){Object.assign(this,{pedir,log,ahora,vueltas,pausa,medidor,vueltasSonido,pausaSonido,recargasSonido});this.m=new Map();this.ocupado=false;this.escucha=null;this.niveles=null;}
 async revisar(camaras=[]){if(this.ocupado)return;this.ocupado=true;let oye=false;try{for(const c of camaras){
  if(!c.conectado||!c.fuente){this.m.delete(c.puerto);continue;}
  const e=this.m.get(c.puerto)||{sin:0,hecha:false,ultima:-Infinity,mudo:0,recargas:0,ultimaSonido:-Infinity};this.m.set(c.puerto,e);
  // Sin contador (cámara nativa): una sola recarga al conectarse.
  const falta=typeof c.obs==='number'?c.obs===0:!e.hecha;if(!falta){e.sin=0;if(c.audio==='recibiendo'&&this.medidor){oye=true;await this.sonido(c,e);}else e.mudo=0;continue;}
  if(++e.sin<this.vueltas||this.ahora()-e.ultima<this.pausa)continue;e.sin=0;e.ultima=this.ahora();
  try{const {inputKind}=await this.pedir('GetInputSettings',{inputName:c.fuente});e.hecha=true;if(inputKind!=='browser_source')continue;// las multimedia se reconectan solas
   await this.pedir('PressInputPropertiesButton',{inputName:c.fuente,propertyName:'refreshnocache'});this.log('OBS no mostraba «'+(c.nombre||c.fuente)+'»: se recargó su fuente.');}
  catch(x){this.log('OBS: no se pudo recargar '+c.fuente+' ('+x.message+').');}}}
  finally{if(!oye)this.callar();this.ocupado=false;}}
 // Niveles del mezclador (0..1 por fuente) o null si todavía no llegan. La suscripción se abre sólo mientras hace falta.
 nivelesOBS(){if(!this.escucha){const c=this.escucha=this.medidor();c.on('InputVolumeMeters',d=>{this.niveles={t:this.ahora(),n:new Map((d.inputs||[]).map(i=>[i.inputName,Math.max(0,...(i.inputLevelsMul||[]).map(x=>x[1]??0))]))};});c.conectar().catch(()=>{});}
  return this.niveles&&this.ahora()-this.niveles.t<3000?this.niveles.n:null;}
 callar(){if(this.escucha){try{this.escucha.cerrar();}catch{}this.escucha=null;this.niveles=null;}}
 async sonido(c,e){const n=this.nivelesOBS();if(!n)return;
  let activa=false;try{activa=(await this.pedir('GetSourceActive',{sourceName:c.fuente})).videoActive;}catch{return;}
  if(!activa){e.mudo=0;return;}if((n.get(c.fuente)||0)>0){e.mudo=0;e.recargas=0;return;}
  if(++e.mudo<this.vueltasSonido||this.ahora()-e.ultimaSonido<this.pausaSonido||e.recargas>=this.recargasSonido)return;e.mudo=0;
  try{const {inputKind,inputSettings:s={}}=await this.pedir('GetInputSettings',{inputName:c.fuente});
   // Sólo la fuente que debe sonar (la que prepara el Director) y si nadie la silenció a propósito en OBS.
   if(inputKind!=='browser_source'||!s.reroute_audio||!/[?&]audio=1/.test(String(s.url||'')))return;
   if((await this.pedir('GetInputMute',{inputName:c.fuente})).inputMuted)return;
   e.ultimaSonido=this.ahora();e.recargas++;await this.pedir('PressInputPropertiesButton',{inputName:c.fuente,propertyName:'refreshnocache'});
   this.log('OBS no recibía el sonido de «'+(c.nombre||c.fuente)+'»: se recargó su fuente'+(e.recargas>=this.recargasSonido?' (último intento automático; si sigue mudo, revisa el mezclador de OBS).':'.'));}
  catch(x){this.log('OBS: no se pudo recargar '+c.fuente+' ('+x.message+').');}}
}
