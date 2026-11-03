// Aviso a la liga cuando un partido sale AL AIRE (OBS transmite o Cerritos graba el partido) y cuando termina:
// POST /api/app/transmision/estado {partido_id, en_vivo, url_youtube?}. Solo avisa los cambios, en orden,
// y nunca bloquea ni lanza: un 404 (ruta aun no publicada en el VPS) o un error de red solo queda en el log.
export class AvisoTransmision {
 constructor({enviar,log=()=>{}}){this.enviar=enviar;this.log=log;this.actual=null;this.cola=Promise.resolve();}
 paso({partido_id,en_vivo,url_youtube}){
  const id=partido_id==null||partido_id===''||String(partido_id).startsWith('demo')?null:partido_id;en_vivo=!!en_vivo;
  const antes=this.actual,mismo=antes&&id!=null&&String(antes.id)===String(id);
  if(mismo&&antes.en_vivo===en_vivo||!antes&&!en_vivo)return [];
  const envios=[];
  if(antes?.en_vivo&&!mismo)envios.push({partido_id:antes.id,en_vivo:false});
  if(id!=null&&(en_vivo||mismo))envios.push({partido_id:id,en_vivo,...(url_youtube?{url_youtube}:{})});
  this.actual=id!=null?{id,en_vivo}:null;
  for(const b of envios)this.cola=this.cola.then(()=>this.enviar(b)).then(
   r=>{if(!r?.omitido)this.log(`Liga: partido ${b.partido_id} ${b.en_vivo?'EN VIVO':'terminó la transmisión'}`);},
   e=>this.log('Liga (aviso de transmisión, se sigue sin él): '+e.message));
  return envios;
 }
}
