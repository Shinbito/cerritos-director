// Título de Kick durante la transmisión: uno al salir al aire y otro cada vez que EMPIEZA un partido distinto, sin
// cortar OBS. No sondea nada propio: oye los eventos de OBS y la lectura del cronómetro que el Director ya hace cada 2 s.
// Reglas: una actualización por partido; un partido empezado no se vuelve a pisar; sin OBS al aire no se toca el canal;
// si Kick falla se reintenta con espera y se deja. Nada de aquí lanza ni se espera desde la planilla o la grabación.
export const ESPERAS_KICK=[15000,60000,180000];// después del 1er, 2º y 3er fallo; al 4º se deja de intentar
const SIN_CONECTAR=15000;// Kick sin conectar: se vuelve a mirar (sólo archivos locales) y no gasta intentos
export class TituloKick {
 // elegir: () => partidoVivo(COMPLETOS) → {partido}.
 constructor({kick,elegir,log=()=>{},ahora=Date.now,esperas=ESPERAS_KICK}){
  Object.assign(this,{kick,elegir,log,ahora,esperas});this.alAire=false;this.transmision=false;this.jugando=null;this.listos=new Set();this.trabajo=null;this.ocupado=null;
 }
 // d: StreamStateChanged o GetStreamStatus de OBS. Un corte de red (RECONNECTING) no es otra transmisión.
 obs(d={}){const estado=String(d.outputState||'');if(/RECONNECTING$/.test(estado))return;
  if(!(d.outputActive||d.outputReconnecting||/RECONNECTED$/.test(estado))){this.alAire=false;if(!estado||/STOPPED$/.test(estado)){this.transmision=false;this.trabajo=null;}return;}
  this.alAire=true;if(!this.transmision){this.transmision=true;
   // Director reabierto a mitad de una transmisión que ya tiene su título: se respeta.
   const u=this.kick.leer('ultimo'),desde=this.ahora()-d.outputDuration;if(u?.fixture_id&&Date.parse(u.cuando)>=desde)this.kick.puesto=String(u.fixture_id);
   else this.trabajo={id:null,empezo:false,intentos:0,proximo:0};}
  this.mover();}
 // Se perdió la conexión con OBS: puede seguir transmitiendo, pero sin saberlo no se cambia nada.
 desconectado(){this.alAire=false;}
 // t: última lectura del cronómetro. Sólo «corriendo» cuenta como partido que empezó: mirar la planilla de otro
 // partido (sin iniciar, en pausa o terminado) no cambia el título.
 paso(t){const id=t?.estado==='corriendo'&&t.fixture_id!=null?String(t.fixture_id):null;this.jugando=id;if(!this.alAire)return;
  if(id&&id===this.kick.puesto)this.listos.add(id);
  else if(id&&!this.listos.has(id)&&this.trabajo?.id!==id&&!(this.ocupado&&this.trabajo&&!this.trabajo.id))this.trabajo={id,empezo:true,intentos:0,proximo:0};
  this.mover();}
 mover(){const tr=this.trabajo;if(!tr||this.ocupado||!this.alAire||this.ahora()<tr.proximo)return;
  this.ocupado=this.#intentar(tr).catch(e=>this.log('Kick: '+e.message)).finally(()=>{this.ocupado=null;});}
 #cerrar(tr,id){if(id&&(tr.empezo||this.jugando===id))this.listos.add(id);if(this.trabajo===tr)this.trabajo=null;}
 async #intentar(tr){
  if(!this.kick.estado().conectado){tr.proximo=this.ahora()+SIN_CONECTAR;return;}
  try{const {partido}=await this.elegir();if(!this.alAire||this.trabajo!==tr)return;const id=String(partido.fixture_id);
   // Empezó un cronómetro que no es el partido de la transmisión (otra fecha o ya terminado): no se toca el título.
   if(tr.empezo&&id!==tr.id)return this.#cerrar(tr,tr.id);
   tr.id=id;if(id===this.kick.puesto)return this.#cerrar(tr,id);
   const u=await this.kick.ponerTitulo(partido);this.#cerrar(tr,id);this.log('Kick: «'+u.titulo+'» · '+(u.categoria||u.aviso));
  }catch(e){const espera=this.esperas[tr.intentos++];if(espera===undefined)this.#cerrar(tr,tr.id);else tr.proximo=this.ahora()+espera;
   this.log('Kick (título, se sigue transmitiendo): '+e.message+(espera===undefined?' No se intenta más: usa «Poner título en Kick ahora».':' Se reintenta en '+Math.round(espera/1000)+' s.'));}
 }
}
