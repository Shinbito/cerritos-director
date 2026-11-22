// El VAR tiene prioridad sobre botones y cronometro. Sin dependencias de hardware.
export class Grabacion {
 constructor(){this.modo='auto';this.partidoQuiere=null;this.var=false;this.reanudarGrabando=false;this.estadoPartido=null;}
 partido(q,estado){if(q===null)return;if(q!==this.partidoQuiere||estado==='entretiempo'&&estado!==this.estadoPartido||estado==='corriendo'&&this.estadoPartido==='entretiempo')this.modo='auto';this.partidoQuiere=q;if(estado)this.estadoPartido=estado;}
 grabar(){this.modo='grabar';}
 pausar(){this.modo='pausa';}
 sinVar(){return this.modo==='grabar'?true:this.modo==='pausa'?false:this.partidoQuiere;}
 deseado(){return this.var?false:this.sinVar();}
 get motivo(){return this.var?'VAR':this.modo==='auto'&&['entretiempo','finalizado'].includes(this.estadoPartido)?this.partidoQuiere?'CERRANDO - '+this.estadoPartido.toUpperCase():this.estadoPartido==='entretiempo'?'PAUSADO - ENTRETIEMPO':'FINALIZADO':this.modo==='grabar'?'manual (Grabar)':this.modo==='pausa'?'manual (Pausar)':this.partidoQuiere===null?'sin partido':'automático (partido)';}
 iniciarVar(estabaGrabando){this.var=true;this.reanudarGrabando=!!estabaGrabando;}
 terminarVar(){this.var=false;if(this.sinVar()===null&&this.reanudarGrabando)this.modo='grabar';this.reanudarGrabando=false;}
}
export const FASES=['normal','cortando','clip','listo','reproduciendo','reanudando','error'];
// Quién pidió el VAR, como 'local' | 'visita' | null. La API de la liga recibe "local"/"visita", pero el sitio guarda en
// var_equipo_activo el NOMBRE del equipo (partido-detalle.html: pedirVARTimer): con el nombre crudo la ventana mostraba
// siempre al visitante. Si no calza con ninguno de los dos equipos devuelve null y el operador lo elige.
const plano=s=>String(s??'').normalize('NFKD').replace(/\p{M}/gu,'').replace(/\s+/g,' ').trim().toLowerCase();
export function ladoVar(valor,partido={}){
 const v=plano(valor);if(!v)return null;if(v==='local')return 'local';if(v==='visita'||v==='visitante')return 'visita';
 const l=plano(partido?.equipo_local),r=plano(partido?.equipo_visitante);if(v===l&&v!==r)return 'local';if(v===r&&v!==l)return 'visita';
 const enL=!!l&&(l.includes(v)||v.includes(l)),enR=!!r&&(r.includes(v)||v.includes(r));return enL!==enR?(enL?'local':'visita'):null;
}
export class FlujoVar {
 constructor(grabacion,acciones,log=()=>{}){this.g=grabacion;this.a=acciones;this.log=log;this.fase='normal';this.origen=null;this.clip=null;this.error='';this.aviso='';this.minutos=.5;this.pasos=[];this.ocupado=false;this.reanudarPendiente=null;this.vioVarEnPagina=false;this.estadoAntes='corriendo';this.fixture=null;this.nulos=0;this.desde=0;}
 #paso(f){this.fase=f;this.pasos.push(f);this.pasos=this.pasos.slice(-40);}
 get activo(){return this.fase!=='normal';}
 // El clip sale del búfer del PC y termina en el instante del pedido (this.desde), aunque se corte más tarde.
 async #capturar(){
  try{
   if(this.reanudarPendiente)return;
   this.error='';this.#paso('clip');const r=await this.a.sacarClip(this.minutos,{hasta:this.desde});if(!r||r.error)throw Error(r?.error||'No hay clip.');this.clip=r;
   if(r.aviso)this.aviso=[this.aviso,r.aviso].filter(Boolean).join(' ');   // p. ej. una cámara que falta o cuyo video quedó atrás
   if(!this.reanudarPendiente)this.#paso('listo');
  }catch(e){this.error=e.message;this.#paso('error');this.log('VAR: '+e.message);}
 }
 #trasCaptura(){
  if(this.reanudarPendiente){const o=this.reanudarPendiente;this.reanudarPendiente=null;return this.reanudar(o.origen,o.opciones);}
  return {ok:!this.error,clip:this.clip,error:this.error||undefined,aviso:this.aviso||undefined};
 }
 async pedir(origen,minutos=.5,opciones={}){
  if(this.activo){
   // Quedó en error SIN clip (el búfer aún no tenía video, falló ffmpeg…): pedirlo otra vez reintenta la misma ventana.
   if(this.fase!=='error'||this.clip||this.ocupado||this.reanudarPendiente)return {ok:true,existente:true,clip:this.clip};
   this.ocupado=true;this.log('VAR: se reintenta guardar el clip');try{await this.#capturar();}finally{this.ocupado=false;}return this.#trasCaptura();
  }
  this.origen=origen;this.clip=null;this.error='';this.aviso='';this.minutos=minutos;this.vioVarEnPagina=origen==='pagina';this.desde=Date.now();this.reanudarPendiente=null;this.ocupado=true;
  this.opciones=opciones;this.lado=origen==='pagina'?opciones.lado||null:null;this.equipoOcupado=false;
  this.#paso('cortando');this.log('VAR pedido desde '+origen);
  try{
   this.g.iniciarVar(false);
   // La pausa de los iPhones no condiciona el clip (sale del búfer del PC): si uno no confirma, se avisa y se sigue.
   try{this.g.reanudarGrabando=await this.a.estaGrabando();await this.a.aplicarGrabacion();}
   catch(e){this.aviso=e.message;this.log('VAR: '+e.message+' El clip se guarda igual.');}
   // Lo mismo si la liga no responde al marcar el equipo: se elige después, con el clip ya guardado.
   if(origen==='app'&&opciones.lado)try{await this.elegirEquipo(opciones.lado);}catch(e){this.aviso=[this.aviso,'No se pudo marcar el equipo en la liga: '+e.message].filter(Boolean).join(' ');this.log('VAR: '+e.message);}
   await this.#capturar();
  }catch(e){this.error=e.message;this.#paso('error');this.log('VAR: '+e.message);}
  finally{this.ocupado=false;}
  return this.#trasCaptura();
 }
 async elegirEquipo(lado){
  if(!this.activo||this.fase==='reanudando')throw Error('No hay un VAR pendiente.');
  if(!['local','visita'].includes(lado))throw Error('Elige el equipo que pidió VAR.');
  if(this.lado){if(this.lado!==lado)throw Error('El VAR ya tiene un equipo.');return {ok:true,lado};}
  if(this.equipoOcupado)throw Error('Confirmando equipo…');
  this.equipoOcupado=true;
  try{await this.a.avisarLiga?.('var',{...this.opciones,lado});this.lado=lado;this.opciones.lado=lado;await this.a.equipoElegido?.(lado,this.clip);return {ok:true,lado};}
  finally{this.equipoOcupado=false;}
 }
 async reproducir(opciones={}){if(!this.clip||!['listo','reproduciendo'].includes(this.fase))return {error:'Todavía no hay un VAR listo.'};this.ocupado=true;try{await this.a.reproducir(this.clip,opciones);this.#paso('reproduciendo');return {ok:true};}catch(e){this.error=e.message;return {error:e.message};}finally{this.ocupado=false;if(this.reanudarPendiente){const o=this.reanudarPendiente;this.reanudarPendiente=null;await this.reanudar(o.origen,o.opciones);}}}
 async reanudar(origen='app',opciones={}){
  if(!this.activo)return {ok:true,nada:true};
  if(this.equipoOcupado)return {error:'Espera la confirmación del equipo.'};
  if(typeof opciones.tenia_razon==='boolean'&&!this.lado)return {error:'Elige quién pidió el VAR.'};
  if(this.ocupado){this.reanudarPendiente={origen,opciones};return {ok:true,pendiente:true};}
  this.ocupado=true;this.#paso('reanudando');
  try{
   // La liga manda: si no responde, el VAR sigue pendiente y se reintenta. opciones.forzar es la salida de emergencia
   // (sin internet la cancha sigue): vuelve a grabar sin avisarle; el VAR se resuelve después en el sitio.
   if(!opciones.forzar&&origen==='app'&&this.a.avisarLiga&&(this.lado||this.origen==='pagina'))await this.a.avisarLiga(typeof opciones.tenia_razon==='boolean'?'corriendo':this.estadoAntes,opciones);
   if(opciones.forzar)this.log('VAR: se vuelve a grabar SIN avisar a la liga; resuelve el VAR en el sitio.');
   // Que OBS o el director de cámaras no respondan no puede dejar las cámaras en pausa: se anota y se sigue.
   try{await this.a.volver();}catch(e){this.log('VAR: no se pudo dejar OBS como estaba ('+e.message+'). Revisa la escena al aire.');}
   this.g.terminarVar();if(typeof opciones.tenia_razon==='boolean')this.g.grabar();await this.a.aplicarGrabacion();
   this.#paso('normal');this.origen=null;this.error='';this.aviso='';return {ok:true};
  }catch(e){this.error=e.message;this.#paso('error');return {error:e.message};}
  finally{this.ocupado=false;}
 }
 timer(t){
  if(!this.activo){this.fixture=t?.fixture_id||null;this.nulos=0;if(t&&t.estado!=='var')this.estadoAntes=t.estado==='pausado'?'pausado':'corriendo';return null;}
  if(t)this.nulos=0;else this.nulos++;
  if(t?.estado==='var'){this.vioVarEnPagina=true;return null;}
  // Tres lecturas sin partido cierran el VAR solo si se seguía un partido (desapareció). Un VAR pedido sin partido al
  // aire (amistoso, prueba, cronómetro sin iniciar) lo cierra el operador: antes se cerraba solo a los ~6 s.
  if((this.fixture&&t&&t.fixture_id!==this.fixture)||(this.fixture&&this.nulos>=3)||(this.vioVarEnPagina&&['corriendo','pausado','entretiempo','finalizado'].includes(t?.estado)))return this.reanudar('pagina');
  return null;
 }
 resumen(){return {fase:this.fase,origen:this.origen,lado:this.lado||null,clip:this.clip?{momento:this.clip.momento,bibliotecaId:this.clip.bibliotecaId,videos:(this.clip.hechos||[]).map(n=>n+'.mp4').concat(this.clip.obs?['Al aire.mp4']:[])}:null,error:this.error,aviso:this.aviso||'',desde:this.desde};}
}
