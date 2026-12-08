import {cabecerasControl} from '../seguridad-local.mjs';
// Serializa las ordenes y espera confirmacion del receptor (el POST solo encola la orden USB).
// El iPhone guarda el contexto 4 h (TRANSFERENCIA-IPHONE.md): el mismo contexto se vuelve a mandar cada 30 min.
export const RENOVAR_CONTEXTO_MS=30*60*1000;
// Partido para el contexto de los iPhones: solo con sesión iniciada (real o simulada). Sin sesión, null: el iPhone graba
// con el nombre de siempre. En modo real nunca el partido de demostración que trae Liga al arrancar.
export function partidoContexto({sesion,partido,actual}){
 if(!sesion?.conectado)return null;const p=partido||actual||null;
 if(!p?.fixture_id||(!sesion.simulado&&p.fixture_id==='demo-cerritos'))return null;return p;
}
export class Iphones {
 constructor(puertos,{fetchFn=fetch,esperar=ms=>new Promise(r=>setTimeout(r,ms)),intentos=20,contexto=null,alAviso=()=>{},identidad=()=>null,noGrabar=()=>false,ahora=Date.now}={}){this.puertos=puertos;this.noGrabar=noGrabar;this.identidad=identidad;this.fetch=fetchFn;this.esperar=esperar;this.intentos=intentos;this.contexto=contexto;this.contextos=new Map();this.contextosEnviados=new Map();this.contextoEstado=new Map();this.ahora=ahora;this.alAviso=alAviso;this.cola=Promise.resolve();this.estados=[];this.individuales=new Map();this.ultimoDeseado=null;}
 // iPhone desconectado (sin respuesta, conectado:false o su puerto ya no está en la lista): se olvida el contexto enviado
 // para mandárselo de nuevo cuando vuelva (puede ser otro iPhone o la app reiniciada). this.contextos (tramo en curso) no se toca.
 olvidarContexto(p){this.contextosEnviados.delete(p);this.contextoEstado.delete(p);}
 async estado(){const puertos=this.puertos();for(const p of new Set([...this.contextosEnviados.keys(),...this.contextoEstado.keys()]))if(!puertos.includes(p))this.olvidarContexto(p);
  return this.estados=await Promise.all(puertos.map(async(p,i)=>{
  try{const {conectado:usb,...identidad}=this.identidad(p)||{};const r=await this.fetch(`http://127.0.0.1:${p}/estado`,{signal:AbortSignal.timeout(1500)});if(!r.ok)throw Error('HTTP '+r.status);const d=await r.json();if(!d?.conectado)this.olvidarContexto(p);return {...d,puerto:p,nombre:'iPhone '+(i+1),...identidad,contexto:this.resumenContexto(p)};}
  catch(e){this.olvidarContexto(p);return {puerto:p,nombre:'iPhone '+(i+1),conectado:false,grabando:false,error:e.message,contexto:null};}
 }));}
 // Lo que ve la cabina por iPhone: {ok, partido, periodo, error, intentos} (null = sin partido en vivo o sin enviar todavía).
 resumenContexto(puerto){const c=this.contextoEstado.get(puerto);if(!c)return null;const {proximo,...r}=c;return r;}
 // Contexto del partido (TRANSFERENCIA-IPHONE.md): con él el iPhone nombra el archivo con el partido y la cámara y lo
 // guarda para el PC. grabar: true = antes de /grabar (fija el tramo), false = antes de /detener, null = solo sincronizar
 // (al elegir el partido, al reconectar, al cambiar de tiempo): nunca cierra el tiempo.
 async enviarContexto(e,grabar,{reintentos=2}={}){
  if(!this.contexto)return;const actual=this.contexto(),p=grabar!==false?actual:(this.contextos.get(e.puerto)||actual);
  if(!p?.fixture_id){if(grabar!==null)await this.limpiarContexto(e);return;}
  if(grabar)this.contextos.set(e.puerto,{...p});
  if(!p.equipo_local||!p.equipo_visitante)this.alAviso(e.nombre+': el partido '+p.fixture_id+' llegó sin los nombres de los equipos: el video quedará como "Cerritos '+p.fixture_id+'". Carga el partido de la liga.');
  const body=JSON.stringify({fixture:p.fixture_id,periodo:p.periodo||1,camara:e.nombre,equipo_local:p.equipo_local,equipo_visitante:p.equipo_visitante,edicion:p.edicion,etapa:p.etapa,fecha:p.fecha||new Date().toLocaleDateString('sv-SE'),cerrar_periodo:grabar===false&&(['entretiempo','finalizado'].includes(actual?.estado)||actual?.fixture_id!==p.fixture_id)});
  const enviado=this.contextosEnviados.get(e.puerto);if(enviado?.body===body&&this.ahora()-enviado.hora<RENOVAR_CONTEXTO_MS)return true;
  const partido=(p.equipo_local&&p.equipo_visitante?p.equipo_local+' vs '+p.equipo_visitante:'fixture '+p.fixture_id),periodo=p.periodo||1,previo=this.contextoEstado.get(e.puerto);
  let error=null;
  for(let i=0;i<=reintentos;i++){
   try{const c=await this.fetch(`http://127.0.0.1:${e.puerto}/contexto`,{method:'POST',headers:{...cabecerasControl(),'X-Cerritos':'1','Content-Type':'application/json'},body,signal:AbortSignal.timeout(2500)});
    // 404 = receptor o app del iPhone sin el contrato de transferencia (versión vieja): no se reintenta ahora; NO cuenta como
    // enviado: queda "sin contexto" en la cabina y sincronizarContexto lo vuelve a probar con la espera creciente.
    if(c.status===404){error='el receptor o la app del iPhone no aceptan contexto (versión vieja: actualiza la app Cerritos Cámara)';break;}
    if(!c.ok)throw Error('HTTP '+c.status);
    this.contextosEnviados.set(e.puerto,{body,hora:this.ahora()});this.contextoEstado.set(e.puerto,{ok:true,partido,periodo,fixture:p.fixture_id,camara:e.nombre,error:null,intentos:0,hora:new Date(this.ahora()).toISOString()});return true;}
   catch(err){error=err.message;if(i<reintentos)await this.esperar(300*(i+1));}
  }
  const intentos=(previo&&!previo.ok?previo.intentos:0)+1;
  this.contextoEstado.set(e.puerto,{ok:false,partido,periodo,fixture:p.fixture_id,camara:e.nombre,error,intentos,hora:new Date(this.ahora()).toISOString(),proximo:this.ahora()+Math.min(60000,2000*2**Math.min(intentos,5))});
  if(intentos===1||intentos%10===0)this.alAviso(e.nombre+': falta contexto de transferencia en el receptor ('+error+'). La grabacion continua, pero el video no llevará el nombre del partido.');
  return false;
 }
 // Sin partido (sesión cerrada, partido quitado): {"limpiar":true} retira el contexto que el iPhone guarda 4 h, para que una
 // grabación libre no salga con el nombre del partido anterior (Cámara pro, CAMARA_PRO_PROTOCOLO.md). No toca el archivo
 // que ya está grabando. Una sola vez por iPhone hasta el próximo contexto. App vieja (404, o 400 porque lee "limpiar" como
 // un contexto sin fixture): se da por limpio con un aviso; esa app no tiene clips ni contexto pasivo que retirar.
 async limpiarContexto(e){
  this.contextos.delete(e.puerto);if(this.contextosEnviados.get(e.puerto)?.body==='limpio')return;
  try{const r=await this.fetch(`http://127.0.0.1:${e.puerto}/contexto`,{method:'POST',headers:{...cabecerasControl(),'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify({limpiar:true}),signal:AbortSignal.timeout(1500)});
   if(r.status===404||r.status===400)this.alAviso(e.nombre+': la app del iPhone no entiende "limpiar" (versión vieja): actualiza Cerritos Cámara.');
   else if(!r.ok)throw Error('HTTP '+r.status);
   this.contextosEnviados.set(e.puerto,{body:'limpio',hora:this.ahora()});this.contextoEstado.delete(e.puerto);}
  catch(err){this.alAviso(e.nombre+': no se pudo retirar el contexto del partido ('+err.message+').');}
 }
 // Cada pocos segundos (cerritos.mjs): partido en vivo -> todos los iPhones conectados con el contexto al día. No toca a los
 // que están grabando (su tramo ya lo fijó aplicar) ni manda nada en entretiempo/final (eso cerraría o reabriría el tiempo).
 // Sin partido: retira el contexto solo a los iPhones a los que este Director ya les había mandado uno.
 sincronizarContexto(){
  const tarea=async()=>{const actual=this.contexto?.();
   if(!actual?.fixture_id){for(const e of this.estados.filter(e=>e.conectado&&!e.grabando)){const c=this.contextosEnviados.get(e.puerto);if(c&&c.body!=='limpio')await this.limpiarContexto(e);}return;}
   if(['entretiempo','finalizado'].includes(actual.estado))return;
   for(const e of this.estados.filter(e=>e.conectado&&!e.grabando)){const c=this.contextoEstado.get(e.puerto);if(c&&!c.ok&&c.proximo>this.ahora())continue;await this.enviarContexto(e,null,{reintentos:0});}
  };
  const p=this.cola.then(tarea);this.cola=p.catch(()=>{});return p;
 }
 aplicar(deseado,puerto=null){
  // noGrabar(puerto): iPhone sin espacio, sólo transmite. Nunca recibe /grabar; si estaba grabando, se le pide detener.
  const tarea=async()=>{const q=deseado();if(q===null)return;
   if(puerto&&q&&this.noGrabar(puerto))throw Error('Esta cámara está marcada como «No grabar en este iPhone». Cámbialo en la pestaña Cámaras.');
   if(puerto)this.individuales.set(puerto,q);else if(q!==this.ultimoDeseado){this.individuales.clear();this.ultimoDeseado=q;}
   const quiere=p=>this.noGrabar(p)?false:puerto?q:(this.individuales.get(p)??q);
   const es=(await this.estado()).filter(e=>(!puerto||e.puerto===puerto)&&e.conectado);
   await Promise.all(es.filter(e=>e.grabando||!this.noGrabar(e.puerto)).map(e=>this.enviarContexto(e,quiere(e.puerto))));
   await Promise.all(es.filter(e=>e.grabando!==quiere(e.puerto)).map(async e=>{
    const r=await this.fetch(`http://127.0.0.1:${e.puerto}/${quiere(e.puerto)?'grabar':'detener'}`,{method:'POST',headers:{...cabecerasControl(),'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});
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
