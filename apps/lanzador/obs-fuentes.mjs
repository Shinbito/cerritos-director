// Fuentes de cámara en OBS que quedaron muertas. La fuente es una página (http://127.0.0.1:puerto/): si OBS la cargó cuando el
// receptor aún no estaba (o se cortó), queda en negro para siempre aunque el iPhone esté mandando video. El receptor cuenta
// cuántos OBS lo están leyendo (obs); si hay imagen y nadie de OBS la lee, se recarga la fuente, igual que «Actualizar» en OBS.
export class FuentesOBS{
 constructor({pedir,log=()=>{},ahora=Date.now,vueltas=3,pausa=15000}){Object.assign(this,{pedir,log,ahora,vueltas,pausa});this.m=new Map();this.ocupado=false;}
 async revisar(camaras=[]){if(this.ocupado)return;this.ocupado=true;try{for(const c of camaras){
  if(!c.conectado||!c.fuente){this.m.delete(c.puerto);continue;}
  const e=this.m.get(c.puerto)||{sin:0,hecha:false,ultima:-Infinity};this.m.set(c.puerto,e);
  // Sin contador (cámara nativa): una sola recarga al conectarse.
  const falta=typeof c.obs==='number'?c.obs===0:!e.hecha;if(!falta){e.sin=0;continue;}
  if(++e.sin<this.vueltas||this.ahora()-e.ultima<this.pausa)continue;e.sin=0;e.ultima=this.ahora();
  try{const {inputKind}=await this.pedir('GetInputSettings',{inputName:c.fuente});e.hecha=true;if(inputKind!=='browser_source')continue;// las multimedia se reconectan solas
   await this.pedir('PressInputPropertiesButton',{inputName:c.fuente,propertyName:'refreshnocache'});this.log('OBS no mostraba «'+(c.nombre||c.fuente)+'»: se recargó su fuente.');}
  catch(x){this.log('OBS: no se pudo recargar '+c.fuente+' ('+x.message+').');}}}finally{this.ocupado=false;}}
}
