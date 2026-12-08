// Cola de emision: un VAR la interrumpe y tiene prioridad; el clip queda en espera.
export class ColaRepeticion {
 constructor(a){this.a=a;this.cola=[];this.fase='normal';this.actual=null;this.error='';this.trabajo=null;this.abort=null;}
 pedir(clip){if(this.actual?.id===clip.id||this.cola.some(c=>c.id===clip.id))return {ok:true,existente:true};this.error='';this.cola.push(clip);this.#iniciar();return {ok:true,posicion:this.cola.length};}
 #iniciar(){if(!this.trabajo)this.trabajo=this.#correr().finally(()=>{this.trabajo=null;if(this.cola.length)this.#iniciar();});}
 async #correr(){while(this.cola.length){while(this.a.enVar()){this.fase='esperando VAR';await this.a.pausa(100);}
  const c=this.cola.shift();this.actual=c;this.abort=new AbortController();let interrumpido=false;
  try{this.fase='escena';await this.a.mostrar(c,this.abort.signal);this.fase='reproduciendo';await this.a.esperar(c,this.abort.signal);interrumpido=this.abort.signal.aborted;}
  catch(e){interrumpido=this.abort.signal.aborted;if(!interrumpido)this.error=e.message;}
  finally{this.fase='vuelta';for(let intento=0;intento<3;intento++){try{await this.a.volver();break;}catch(e){this.error=e.message;if(intento<2)await this.a.pausa(500*(intento+1));}}this.actual=null;}
  if(interrumpido&&!c.cancelada)this.cola.unshift(c);
 }this.fase='normal';}
 async interrumpir(){if(!this.actual)return;const activo=this.actual;this.abort.abort();while(this.actual===activo)await this.a.pausa(20);}
 // Cortar la repetición YA y volver al vivo: no se retoma y se vacía la cola.
 async cancelar(){this.cola=[];if(this.actual)this.actual.cancelada=true;else return {ok:true};await this.interrumpir();return {ok:true};}
 resumen(){return {titulo:this.actual?.rotulo||null,fase:this.fase,actual:this.actual?.id,pendientes:this.cola.length,error:this.error};}
}
