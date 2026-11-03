// Serializa las ordenes y espera confirmacion del receptor (el POST solo encola la orden USB).
export class Iphones {
 constructor(puertos,{fetchFn=fetch,esperar=ms=>new Promise(r=>setTimeout(r,ms)),intentos=20,contexto=null,alAviso=()=>{},identidad=()=>null}={}){this.puertos=puertos;this.identidad=identidad;this.fetch=fetchFn;this.esperar=esperar;this.intentos=intentos;this.contexto=contexto;this.contextos=new Map();this.contextosEnviados=new Map();this.alAviso=alAviso;this.cola=Promise.resolve();this.estados=[];this.individuales=new Map();this.ultimoDeseado=null;}
 async estado(){return this.estados=await Promise.all(this.puertos().map(async(p,i)=>{
  try{const {conectado:usb,...identidad}=this.identidad(p)||{};const r=await this.fetch(`http://127.0.0.1:${p}/estado`,{signal:AbortSignal.timeout(1500)});if(!r.ok)throw Error('HTTP '+r.status);return {...await r.json(),puerto:p,nombre:'iPhone '+(i+1),...identidad};}
  catch(e){this.contextosEnviados.delete(p);return {puerto:p,nombre:'iPhone '+(i+1),conectado:false,grabando:false,error:e.message};}
 }));}
 async enviarContexto(e,grabar){
  if(!this.contexto)return;const actual=this.contexto(),p=grabar?actual:(this.contextos.get(e.puerto)||actual);if(!p?.fixture_id)return;
  if(grabar)this.contextos.set(e.puerto,{...p});
  const body=JSON.stringify({fixture:p.fixture_id,periodo:p.periodo||1,camara:e.nombre,equipo_local:p.equipo_local,equipo_visitante:p.equipo_visitante,edicion:p.edicion,etapa:p.etapa,fecha:p.fecha||new Date().toLocaleDateString('sv-SE'),cerrar_periodo:!grabar&&(['entretiempo','finalizado'].includes(actual?.estado)||actual?.fixture_id!==p.fixture_id)});
  if(this.contextosEnviados.get(e.puerto)===body)return;
  try{const c=await this.fetch(`http://127.0.0.1:${e.puerto}/contexto`,{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body,signal:AbortSignal.timeout(1500)});if(c.status===404)this.contextosEnviados.set(e.puerto,body);if(!c.ok)throw Error('HTTP '+c.status);this.contextosEnviados.set(e.puerto,body);}
  catch(err){this.alAviso(e.nombre+': falta contexto de transferencia en el receptor ('+err.message+'). La grabacion continua.');}
 }
 aplicar(deseado,puerto=null){
  const tarea=async()=>{const q=deseado();if(q===null)return;
   if(puerto)this.individuales.set(puerto,q);else if(q!==this.ultimoDeseado){this.individuales.clear();this.ultimoDeseado=q;}
   const quiere=p=>puerto?q:(this.individuales.get(p)??q);
   const es=(await this.estado()).filter(e=>(!puerto||e.puerto===puerto)&&e.conectado);
   await Promise.all(es.map(e=>this.enviarContexto(e,quiere(e.puerto))));
   await Promise.all(es.filter(e=>e.grabando!==quiere(e.puerto)).map(async e=>{
    const r=await this.fetch(`http://127.0.0.1:${e.puerto}/${quiere(e.puerto)?'grabar':'detener'}`,{method:'POST',headers:{'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});
    if(!r.ok)throw Error(e.nombre+': no se pudo enviar la orden.');
   }));
   for(let i=0;i<this.intentos;i++){
    const ahora=await this.estado();if(es.every(e=>ahora.some(a=>a.puerto===e.puerto&&a.conectado&&a.grabando===quiere(e.puerto))))return;
    await this.esperar(200);
   }
   throw Error('Los iPhones no confirmaron '+(q?'la grabación':'la pausa')+'. Revisa su conexión.');
  };
  const p=this.cola.then(tarea);this.cola=p.catch(()=>{});return p;
 }
}
