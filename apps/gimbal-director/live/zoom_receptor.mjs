import {cabecerasControl} from '../../seguridad-local.mjs';
// Solo una orden HTTP en vuelo. Las intermedias se reemplazan; se reintenta si se corta el receptor.
export class ZoomReceptor {
 constructor(url,seguidor){this.url=new URL('/zoom',url);this.seguidor=seguidor;this.pendiente=false;this.enviado=null;this.intento=-Infinity;this.error=null;}
 actualizar(f){const t=f.time??f.t;if(f.zoom!==undefined)this.seguidor.actualizarZoom?.(f.zoom,f.zoomNormal,t);
  if(this.enviado!==null&&t-this.intento>2&&Math.abs(this.seguidor.zoom-this.enviado)>.1)this.enviado=null;}
 ordenar(t){const s=this.seguidor,factor=Math.min(s.zoomDeseado,s.zoomNormal);
  if(!s.c.busqueda||s.zoomNormal<=1||this.pendiente||factor===this.enviado||t-this.intento<.5)return;
  this.pendiente=true;this.intento=t;
  fetch(this.url,{method:'POST',headers:{...cabecerasControl(),'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify({factor,rate:s.c.zoomRate}),signal:AbortSignal.timeout(1000)})
   .then(async r=>{if(!r.ok)throw Error('zoom HTTP '+r.status);const d=await r.json();if(!d.ok)throw Error(d.error||'zoom rechazado');this.enviado=factor;this.error=null;})
   .catch(e=>{this.error=e.message;}).finally(()=>{this.pendiente=false;});
 }
}
