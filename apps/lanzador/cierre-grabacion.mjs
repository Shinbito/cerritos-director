// El cierre deja entrar la placa de la liga antes de detener el archivo.
export class CierreGrabacion {
 constructor(segundos=Number(process.env.CERRITOS_CIERRE_SEG??5)){this.segundos=segundos;this.pendiente=null;this.grababa=false;}
 paso(t,deseado,ahora=Date.now(),grabando=true){
  if(!['entretiempo','finalizado'].includes(t?.estado)||deseado===true){this.pendiente=null;if(deseado!==null)this.grababa=deseado;return deseado;}
  if(!this.grababa&&!this.pendiente)return deseado;
  if(!grabando&&!this.pendiente){this.grababa=false;return deseado;}
  const clave=t.fixture_id+'|'+t.estado;
  if(this.pendiente?.clave!==clave)this.pendiente={clave,hasta:ahora+this.segundos*1000};
  if(ahora<this.pendiente.hasta)return true;this.grababa=false;return deseado===null?false:deseado;
 }
}
