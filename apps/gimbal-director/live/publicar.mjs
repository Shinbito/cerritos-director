// Detecciones como JSON chico para que la vista las dibuje sobre el video MJPEG (formato: FORMATO_DETECCIONES.md).
// GET /detecciones -> ultimo paquete ; GET /detecciones/stream -> Server-Sent Events (un evento por deteccion)
const r3=v=>Math.round(v*1000)/1000;
export function paquete({camara,f,d,seguidor,orden,ahora}){
 const t=seguidor?.target;return {v:1,camara,n:f.n??null,t_cuadro:f.epoch??null,edad_ms:Math.round((ahora-f.t)*1000),ms_inferencia:Math.round(d.msInferencia||0),
  balones:d.balls.map(b=>[r3(b.box[0]),r3(b.box[1]),r3(b.box[2]),r3(b.box[3]),r3(b.conf)]),
  personas:d.players.map(p=>[r3(p.box[0]),r3(p.box[1]),r3(p.box[2]),r3(p.box[3]),r3(p.conf)]),
  objetivo:t?{x:r3(t.x),y:r3(t.y),tipo:t.kind}:null,gimbal:orden?estadoGimbal(seguidor,orden):null};}
// Estado para la vista (flechitas del Director): pelota vista, prediciendo sin verla, apuntando con la camara fija,
// o siguiendo a los jugadores.
export const estadoSeguimiento=t=>!t?'quieto':t.kind==='pelota'||t.kind==='mezcla'?'siguiendo':t.kind==='prediccion'?'perdida':t.kind==='camara_fija'?'camara_fija':'buscando';
export function estadoGimbal(seguidor,orden){const punto=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?{x:r3(p.x),y:r3(p.y)}:null;
 return {pan:orden?.pan??0,tilt:orden?.tilt??0,estado:seguidor?.estado??estadoSeguimiento(seguidor?.target),
  objetivo:punto(seguidor?.target),prediccion:punto(seguidor?.prediccion),zoom:seguidor?.zoom??null,
  zoom_objetivo:seguidor?.zoomDeseado??null,fase:seguidor?.fase??null,modo:seguidor?.c?.modo??null};}
export class Publicador{
 constructor(){this.ultimo=null;this.porCamara=new Map();this.clientes=new Map();}
 ordenar(camara,seguidor,orden,ahora){const previo=this.porCamara.get(camara)??{v:1,camara,n:null,t_cuadro:null,ms_inferencia:0,balones:[],personas:[],objetivo:null};
  const gimbal=estadoGimbal(seguidor,orden);this.publicar({...previo,t_orden:Date.now(),edad_ms:previo.t_cuadro===null?null:Math.round(Date.now()-previo.t_cuadro),
   objetivo:seguidor?.target?{...gimbal.objetivo,tipo:seguidor.target.kind}:null,gimbal});}
 publicar(p){this.ultimo=p;this.porCamara.set(p.camara,p);const s='data: '+JSON.stringify(p)+'\n\n';for(const [c,id] of this.clientes){
  if(id&&id!==p.camara)continue;if(c.writableLength>1024*1024){c.destroy();this.clientes.delete(c);}else c.write(s);}}
 atender(q,r){const url=new URL(q.url,'http://localhost'),id=url.searchParams.get('camara'),ultimo=id?this.porCamara.get(id)??null:this.ultimo;
  if(url.pathname==='/detecciones/stream'){r.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','Connection':'keep-alive'});
   r.write('retry: 1000\n\n');if(ultimo)r.write('data: '+JSON.stringify(ultimo)+'\n\n');this.clientes.set(r,id);r.on('close',()=>this.clientes.delete(r));return true;}
  if(url.pathname==='/detecciones'){r.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});r.end(JSON.stringify(ultimo));return true;}
  return false;}
 cerrar(){for(const c of this.clientes.keys())c.end();this.clientes.clear();}
}
