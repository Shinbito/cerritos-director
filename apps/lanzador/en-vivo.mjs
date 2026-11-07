// FASE B: flujo en vivo automático (sólo datos y decisiones; sin ffmpeg, sin OBS, sin red).
// El cronómetro de la planilla manda: INICIO => graban los dos celulares (gimbal y cámara fija); ENTRETIEMPO / VAR /
// pausa => se cierra el tramo; FINALIZAR => se arma sola la línea de tiempo y se pregunta subir / seguir / descartar.
// Cada tramo es {n, camara, rol, periodo, capsula, inicio_ms, fin_ms, motivo, desconexiones:[{desde,hasta}]}.
// Una cápsula es el grupo de tramos que empiezan juntos (un corte cada 7 min abre una nueva en los dos celulares).
import {crearClip,crearAnimacion,conTransiciones,posiciones} from './linea-modelo.mjs';
export const CORTE_MS=7*60*1000,REPETIR_MS=60*1000;
export const ROLES=['gimbal','fija'];
const motivoCierre=t=>t?.estado==='var'?'var':t?.estado==='entretiempo'?'entretiempo':t?.estado==='finalizado'?'final':!t?'sin partido':'pausa';
export function vacio(t){return {version:1,fixture_id:t?.fixture_id??null,partido:t?{equipo_local:t.equipo_local,equipo_visitante:t.equipo_visitante,fecha:t.fecha||null}:{},
 estado:'esperando',periodo:t?.periodo||1,tramos:[],pausas:[],capsula:null,capsulas:0,corte:{aviso:false,proximo_ms:null},
 camaras:{},eventos:[],final:null,highlight1T:null};}
export class RegistroVivo{
 // d: datos guardados (recuperación tras cerrar la app) o null.
 constructor(d=null,{corteMs=CORTE_MS,repetirMs=REPETIR_MS}={}){this.d=d||vacio(null);this.corteMs=corteMs;this.repetirMs=repetirMs;}
 get abiertos(){return this.d.tramos.filter(t=>t.fin_ms==null);}
 #evento(tipo,ahora,extra={}){const e={tipo,t:ahora,...extra};this.d.eventos.push(e);if(this.d.eventos.length>400)this.d.eventos.shift();return e;}
 #abrir(c,ahora,periodo){const n=this.d.tramos.length+1,tr={n,camara:c.nombre,rol:c.rol,periodo,capsula:this.d.capsula.n,inicio_ms:ahora,fin_ms:null,motivo:null,desconexiones:c.conectado?[]:[{desde:ahora,hasta:null}]};this.d.tramos.push(tr);return tr;}
 #cerrar(tr,ahora,motivo){tr.fin_ms=ahora;tr.motivo=motivo;for(const x of tr.desconexiones)if(x.hasta==null)x.hasta=ahora;return tr;}
 #abrirCapsula(camaras,ahora,periodo){this.d.capsulas++;this.d.capsula={n:this.d.capsulas,inicio_ms:ahora,periodo};this.d.corte={aviso:false,proximo_ms:ahora+this.corteMs};for(const c of camaras)this.#abrir(c,ahora,periodo);}
 #cerrarCapsula(ahora,motivo){const cerrados=this.abiertos.map(tr=>this.#cerrar(tr,ahora,motivo));this.d.capsula=null;this.d.corte={aviso:false,proximo_ms:null};return cerrados;}
 // t: lectura del cronómetro (null: sin partido). grabar: lo que el Director quiere ahora (true/false/null=no tocar).
 // camaras: [{nombre, rol:'gimbal'|'fija', conectado}]. terminado: el Director dejó de seguir el partido (3 lecturas sin partido u otro al aire). Devuelve eventos nuevos (tramo-cerrado, entretiempo, finalizado, corte-aviso…).
 paso({t,grabar,camaras=[],ahora=Date.now(),terminado=false}){
  const ev=[],d=this.d;
  if(t?.fixture_id!=null&&String(t.fixture_id)!==String(d.fixture_id)){
   // Otro partido: sólo se empieza uno nuevo cuando el actual terminó (o nunca empezó).
   if(d.estado!=='esperando'&&d.estado!=='finalizado')return ev;
   if(t.estado!=='corriendo')return ev;
   this.d=vacio(t);ev.push(this.#evento('nuevo',ahora,{fixture_id:t.fixture_id}));
  }
  const dd=this.d;if(dd.fixture_id==null||dd.estado==='finalizado')return ev;
  if(t){dd.periodo=t.periodo||dd.periodo;for(const k of ['equipo_local','equipo_visitante'])if(t[k])dd.partido[k]=t[k];}
  for(const c of camaras)dd.camaras[c.nombre]={rol:c.rol,conectado:!!c.conectado,visto:ahora};
  // Pausas (VAR, entretiempo, pausa del reloj) y cambios de estado.
  const estado=t?.estado;
  const abierta=dd.pausas.find(p=>p.hasta==null);
  if(estado==='var'||estado==='entretiempo'||estado==='pausado'){if(!abierta||abierta.tipo!==estado){if(abierta)abierta.hasta=ahora;dd.pausas.push({tipo:estado,periodo:dd.periodo,desde:ahora,hasta:null});}}
  else if(abierta&&t)abierta.hasta=ahora;
  if(estado==='entretiempo'&&dd.estado!=='entretiempo'){dd.estado='entretiempo';ev.push(this.#evento('entretiempo',ahora));}
  // Grabación: abrir/cerrar la cápsula según lo que pide el Director (planilla + VAR + botones).
  if(grabar===true&&!dd.capsula){this.#abrirCapsula(camaras,ahora,dd.periodo);dd.estado='grabando';ev.push(this.#evento('capsula',ahora,{n:dd.capsula.n,periodo:dd.periodo}));}
  else if(grabar===false&&dd.capsula){const motivo=motivoCierre(t);for(const tr of this.#cerrarCapsula(ahora,motivo))ev.push(this.#evento('tramo-cerrado',ahora,{n:tr.n,camara:tr.camara,rol:tr.rol,motivo}));if(dd.estado==='grabando')dd.estado='pausado';}
  if(dd.capsula){
   // Un celular que se conecta tarde entra en la cápsula; uno que se cae deja una desconexión (hueco).
   for(const c of camaras){const tr=this.abiertos.find(x=>x.camara===c.nombre);
    if(!tr){if(c.conectado){this.#abrir(c,ahora,dd.periodo);ev.push(this.#evento('camara-entra',ahora,{camara:c.nombre}));}continue;}
    const caida=tr.desconexiones.find(x=>x.hasta==null);
    if(!c.conectado&&!caida){tr.desconexiones.push({desde:ahora,hasta:null});ev.push(this.#evento('desconectada',ahora,{camara:c.nombre}));}
    if(c.conectado&&caida){caida.hasta=ahora;ev.push(this.#evento('reconectada',ahora,{camara:c.nombre}));}}
   if(!dd.corte.aviso&&ahora>=dd.corte.proximo_ms){dd.corte.aviso=true;ev.push(this.#evento('corte-aviso',ahora,{capsula:dd.capsula.n}));}
  }
  if(estado==='finalizado'||terminado){
   if(dd.capsula)for(const tr of this.#cerrarCapsula(ahora,'final'))ev.push(this.#evento('tramo-cerrado',ahora,{n:tr.n,camara:tr.camara,rol:tr.rol,motivo:'final'}));
   const a=dd.pausas.find(p=>p.hasta==null);if(a)a.hasta=ahora;
   dd.estado='finalizado';dd.final={pregunta:true,decision:null,desde:ahora};ev.push(this.#evento('finalizado',ahora));
  }else if(estado==='corriendo'&&dd.estado==='entretiempo')dd.estado=dd.capsula?'grabando':'pausado';
  return ev;
 }
 // "¿Hago un corte?" => Sí: se cierran los tramos y se abren otros al tiro (nueva cápsula, mismo periodo).
 cortar({camaras=[],ahora=Date.now()}={}){const d=this.d;if(!d.capsula)throw Error('No se está grabando: no hay nada que cortar.');
  const periodo=d.capsula.periodo,cerrados=this.#cerrarCapsula(ahora,'corte');this.#abrirCapsula(camaras.length?camaras:cerrados.map(t=>({nombre:t.camara,rol:t.rol,conectado:true})),ahora,periodo);
  this.#evento('corte',ahora,{capsula:d.capsula.n});return {cerrados,capsula:d.capsula.n};}
 // "Ahora no" => se vuelve a preguntar en 1 min.
 posponer(ahora=Date.now()){const d=this.d;if(!d.capsula)return;d.corte={aviso:false,proximo_ms:ahora+this.repetirMs};}
 decidir(decision){if(!['subir','seguir','descartar'].includes(decision))throw Error('Decisión inválida.');if(!this.d.final)throw Error('El partido todavía no termina.');this.d.final={...this.d.final,pregunta:false,decision};}
 tramos({rol=null,camara=null,periodo=null}={}){return this.d.tramos.filter(t=>(!rol||t.rol===rol)&&(!camara||t.camara===camara)&&(!periodo||t.periodo===periodo)).sort((a,b)=>a.inicio_ms-b.inicio_ms);}
 // Lo que se muestra en la pantalla en vivo.
 resumen(ahora=Date.now()){const d=this.d,c=d.capsula;return {fixture_id:d.fixture_id,estado:d.estado,periodo:d.periodo,capsula:c?{n:c.n,segundos:Math.round((ahora-c.inicio_ms)/1000)}:null,corte:d.corte.aviso,
  tramos:d.tramos.length,camaras:d.camaras,final:d.final,highlight1T:d.highlight1T,
  caidas:d.tramos.filter(t=>t.desconexiones.length).map(t=>({n:t.n,camara:t.camara,segundos:Math.round(t.desconexiones.reduce((s,x)=>s+((x.hasta??ahora)-x.desde),0)/1000)}))};}
}
// Rol de cada iPhone: el de seguimiento (gimbal) va a YouTube; el otro es la cámara fija (sólo para el bot).
// nombre estable por puerto (el mismo del búfer del VAR: 'iPhone 1' = 8090); etiqueta: el nombre que le puso el operador.
export function rolesCamaras(asignaciones=[],estados=[]){return asignaciones.map(a=>({nombre:'iPhone '+(a.puerto-8089),etiqueta:a.nombre||null,puerto:a.puerto,rol:a.gimbal?'gimbal':'fija',conectado:!!(a.conectado&&estados.find(e=>e.puerto===a.puerto)?.conectado)}));}
// Cobertura de un tramo por sus piezas de video [{medio,inicio,fin,desde_ms}] => huecos en segundos del tramo.
export function huecosTramo(tr,piezas,minimo=1){const largo=(tr.fin_ms-tr.inicio_ms)/1000,orden=[...piezas].sort((a,b)=>a.desde_ms-b.desde_ms),h=[];let t=0;
 for(const p of orden){const a=(p.desde_ms-tr.inicio_ms)/1000;if(a-t>=minimo)h.push({desde:Math.max(0,t),hasta:a});t=Math.max(t,a+(p.fin-p.inicio));}
 if(largo-t>=minimo)h.push({desde:Math.max(0,t),hasta:largo});return h.map(x=>({desde:Math.round(x.desde*10)/10,segundos:Math.round((x.hasta-x.desde)*10)/10}));}
// Línea de tiempo del partido para YouTube, sólo con el GIMBAL: inicio, 1T, entretiempo + resumen del 1T, 2T, resumen
// final y cierre. piezasDe(tramo) => [{medio:{id,duracion,nombre}, inicio, fin, desde_ms}] (vacío si no hay video).
// piezas: duraciones de {inicio,final,entretiempo,resumen1T,resumenFinal} (null si no hay).
export function armarLineaPartido(registro,piezasDe,piezas={}){
 const items=[],faltan=[],huecos=[];const gimbal=registro.tramos({rol:'gimbal'});
 if(piezas.inicio)items.push(crearAnimacion('inicio',piezas.inicio));
 for(const periodo of [1,2]){const trs=gimbal.filter(t=>t.periodo===periodo);
  for(const tr of trs){const ps=piezasDe(tr)||[],largo=Math.round((tr.fin_ms-tr.inicio_ms)/100)/10;
   if(!ps.length){faltan.push({n:tr.n,camara:tr.camara,periodo,capsula:tr.capsula,segundos:largo,motivo:tr.desconexiones.length?'celular desconectado':'sin video'});continue;}
   for(const h of huecosTramo(tr,ps))huecos.push({n:tr.n,camara:tr.camara,periodo,capsula:tr.capsula,...h});
   for(const p of [...ps].sort((a,b)=>a.desde_ms-b.desde_ms))items.push(crearClip(p.medio,{inicio:p.inicio,fin:p.fin,nombre:`${periodo}T · cápsula ${tr.capsula}`,periodo}));}
  if(periodo===1&&trs.length&&gimbal.some(t=>t.periodo===2)){items.push(crearAnimacion('entretiempo',piezas.entretiempo||4));if(piezas.resumen1T)items.push(crearAnimacion('resumen1T',piezas.resumen1T));}
 }
 if(piezas.resumenFinal)items.push(crearAnimacion('resumenFinal',piezas.resumenFinal));
 if(piezas.final)items.push(crearAnimacion('final',piezas.final));
 // posición de cada hueco en la línea (para marcarlo en rojo)
 const pos=posiciones(items);for(const h of huecos){const it=pos.find(x=>x.tipo==='clip'&&x.nombre===`${h.periodo}T · cápsula ${h.capsula}`);h.t=it?Math.round((it.t0+h.desde)*10)/10:null;}
 return {items,faltan,huecos};
}
// Highlight (1T o final): goles y jugadas guardadas, nunca el VAR, con transiciones 1..5 alternadas.
export function armarHighlight(medios,{periodo=null,transicion=()=>1}={}){
 const lista=medios.filter(m=>m.tipo!=='var'&&(periodo==null||(m.periodo||1)===periodo));
 const elegidos=lista.some(m=>m.incluir)?lista.filter(m=>m.incluir):lista;
 return conTransiciones([...elegidos].sort((a,b)=>(a.orden??0)-(b.orden??0)).map(m=>crearClip(m)),transicion);
}
