// Línea de tiempo del editor (partido y highlights). Compartido entre el navegador y Node: sólo datos, sin DOM ni ffmpeg.
// Un item es {id,tipo,medio,inicio,fin,max,nombre}:
//  - tipo 'clip': tramo [inicio,fin] (segundos) del medio `medio` (archivo de video de duración `max`);
//  - tipo 'animacion': pieza fija (`animacion`: 'inicio' | 'final' | 'entretiempo'), dura fin-inicio;
//  - tipo 'transicion': pieza entre clips de un highlight (`numero` 1..5, se alternan solas).
export const MINIMO=0.1;
// resumen1T / resumenFinal: el highlight del 1T (entretiempo) y el final, pegados como pieza fija en la línea del partido.
// resumenPartido = animación con el resumen y las estadísticas del partido (animacion-resumen.mjs), antes de «final».
export const ANIMACIONES=['inicio','entretiempo','final','resumen1T','resumenFinal','resumenPartido'];
export const TRANSICIONES=5;
// Nombre y explicación de cada transición (animaciones/transiciones). Todas duran 1 s, con el escudo sobre fondo oscuro.
export const EFECTOS=[
 {nombre:'Fundido',texto:'La imagen pasa a negro y el escudo aparece acercándose apenas. La más discreta.'},
 {nombre:'Línea dorada',texto:'Aparece el escudo y una línea dorada se abre debajo, desde el centro hacia los lados.'},
 {nombre:'Subida',texto:'El escudo entra subiendo suavemente hasta el centro y sigue un poco hacia arriba al irse.'},
 {nombre:'Dos trazos',texto:'Dos trazos dorados vienen desde los costados y se juntan a los lados del escudo.'},
 {nombre:'Halo',texto:'Una luz dorada tenue crece detrás del escudo, como un resplandor.'}];
// Opciones del highlight -> transición para todas: null = alternar 1→5, 0 = ninguna, 1..5 = siempre esa.
export const transicionFija=ops=>ops?.transiciones===false?0:(Number.isInteger(+ops?.transicion)&&+ops.transicion>=1&&+ops.transicion<=TRANSICIONES?+ops.transicion:null);
// Edición opcional por clip (se aplican al compilar con ffmpeg; se guardan sólo si no están en su valor por defecto):
//  - velocidad: 1 = normal, <1 cámara lenta, >1 acelerado (setpts en video, atempo en audio);
//  - volumen_db: 0 = sin cambio, + sube, − baja el volumen (filtro volume en dB);
//  - protagonista: equipo protagonista del clip, para armar un highlight por equipo ('ambos' = sirve a los dos).
export const VELOCIDAD_MIN=0.25,VELOCIDAD_MAX=4;
export const VOLUMEN_MIN_DB=-60,VOLUMEN_MAX_DB=30;
export const PROTAGONISTAS=['local','visita','ambos'];
const limitar=(x,min,max)=>Math.max(min,Math.min(max,x));
// Normalizan un valor venga como venga (texto, fuera de rango, nulo). Valor por defecto si no es válido.
export function velocidadDe(v){const n=+v;return Number.isFinite(n)&&n>0?limitar(n,VELOCIDAD_MIN,VELOCIDAD_MAX):1;}
export function volumenDbDe(v){const n=+v;return Number.isFinite(n)?limitar(n,VOLUMEN_MIN_DB,VOLUMEN_MAX_DB):0;}
export const protagonistaDe=p=>PROTAGONISTAS.includes(p)?p:null;
// Campos de edición de un clip ya saneados; se omiten en su valor por defecto para no ensuciar la línea guardada.
export function extrasClip(it){const r={};if(Number.isInteger(it?.transicion)&&it.transicion>=0&&it.transicion<=TRANSICIONES)r.transicion=it.transicion;const vel=velocidadDe(it?.velocidad);if(vel!==1)r.velocidad=Math.round(vel*1000)/1000;
 const db=volumenDbDe(it?.volumen_db);if(db!==0)r.volumen_db=Math.round(db*10)/10;const pr=protagonistaDe(it?.protagonista);if(pr)r.protagonista=pr;return r;}
// Solo velocidad/volumen (sin protagonista): lo que un clip nuevo hereda del video al agregarlo a la línea.
export function velVolDe(m){const r={},v=velocidadDe(m?.velocidad);if(v!==1)r.velocidad=Math.round(v*1000)/1000;const db=volumenDbDe(m?.volumen_db);if(db!==0)r.volumen_db=Math.round(db*10)/10;return r;}
let serie=0;
export const nuevoId=()=>Date.now().toString(36)+'-'+(serie++).toString(36)+'-'+Math.random().toString(36).slice(2,6);
const r3=n=>Math.round(n*1000)/1000;
// Velocidad efectiva de un item (solo los clips la usan; 1 = normal). Acelerar (>1) acorta y ralentizar (<1) alarga.
export const velItem=it=>it?.tipo==='clip'?velocidadDe(it.velocidad):1;
// Duración del item EN LA LÍNEA (lo que dura al reproducirse): el tramo del video dividido por la velocidad.
export const duracionItem=it=>Math.max(0,((+it.fin||0)-(+it.inicio||0))/velItem(it));
export const duracionTotal=items=>r3(items.reduce((s,it)=>s+duracionItem(it),0));
// Inicio y fin de cada item dentro de la línea.
export function posiciones(items){let t=0;return items.map(it=>{const t0=t;t=r3(t+duracionItem(it));return {...it,t0,t1:t};});}
// Item bajo el instante t de la línea (el último si t está al final) y el segundo correspondiente del medio.
export function itemEn(items,t){const p=posiciones(items);if(!p.length)return null;t=Math.max(0,Math.min(+t||0,p.at(-1).t1));
 let i=p.findIndex(x=>t>=x.t0&&t<x.t1);if(i<0)i=p.length-1;const x=p[i];return {indice:i,item:items[i],t0:x.t0,t1:x.t1,local:r3(x.inicio+(t-x.t0)*velItem(x))};}
export function crearClip(medio,{inicio=0,fin=medio.duracion,nombre=medio.nombre,periodo=medio.periodo}={}){
 if(!medio?.id||!(medio.duracion>0))throw Error('Video sin duración: no se puede agregar.');
 return {id:nuevoId(),tipo:'clip',medio:medio.id,nombre:nombre||'Clip',inicio:r3(Math.max(0,inicio)),fin:r3(Math.min(medio.duracion,fin)),max:r3(medio.duracion),...(periodo?{periodo}:{}),...velVolDe(medio)};
}
export function crearAnimacion(animacion,duracion,extra={}){
 if(!ANIMACIONES.includes(animacion))throw Error('Animación desconocida.');if(!(duracion>0))throw Error('Animación sin duración.');
 const nombres={inicio:'Animación inicial',entretiempo:'Entretiempo',final:'Animación final',resumen1T:'Resumen del 1T',resumenFinal:'Resumen final'};
 return {id:nuevoId(),tipo:'animacion',animacion,nombre:nombres[animacion],inicio:0,fin:r3(duracion),max:r3(duracion),...extra};
}
export function mover(items,desde,hasta){
 if(!Number.isInteger(desde)||desde<0||desde>=items.length)return items;const l=[...items],[x]=l.splice(desde,1);
 hasta=Math.max(0,Math.min(l.length,hasta));l.splice(hasta,0,x);return l;
}
// Selección múltiple: mueve varios items (por id) como UN bloque al punto de inserción `hasta` (índice de la lista
// ORIGINAL: antes del item `hasta`; items.length = al final). Conservan su orden en la línea aunque la selección no sea
// contigua; las transiciones y lo que `fijo` marque no se mueven. La línea es una secuencia sin huecos, así que no hay
// solapes posibles: el bloque se pega en un corte (el «imán» natural) y los demás se corren.
export function moverVarios(items,ids,hasta,{fijo=()=>false}={}){
 const set=new Set(ids),mov=items.filter(it=>set.has(it.id)&&it.tipo!=='transicion'&&!fijo(it));if(!mov.length)return items;
 hasta=Math.max(0,Math.min(items.length,Number.isFinite(+hasta)?Math.round(+hasta):items.length));
 const resto=items.filter(it=>!mov.includes(it)),k=items.slice(0,hasta).filter(it=>!mov.includes(it)).length;
 const l=[...resto];l.splice(k,0,...mov);return l.every((it,i)=>it===items[i])?items:l;
}
// Nuevo inicio/fin de un clip, dentro del video y con un largo mínimo. Las animaciones no se recortan.
export function recortar(items,id,{inicio,fin}={}){
 return items.map(it=>{if(it.id!==id||it.tipo!=='clip')return it;let a=inicio??it.inicio,b=fin??it.fin;
  a=Math.max(0,Math.min(+a,it.max-MINIMO));b=Math.min(it.max,Math.max(+b,0));
  if(inicio!=null&&fin==null)a=Math.min(a,b-MINIMO);else if(fin!=null&&inicio==null)b=Math.max(b,a+MINIMO);else if(b-a<MINIMO)b=Math.min(it.max,a+MINIMO);
  return {...it,inicio:r3(a),fin:r3(b)};});
}
// Divide el clip que está bajo el cabezal. Devuelve la misma lista si el corte quedaría en un borde.
export function dividir(items,t){
 const e=itemEn(items,t);if(!e||e.item.tipo!=='clip')return items;const it=e.item;
 if(e.local-it.inicio<MINIMO||it.fin-e.local<MINIMO)return items;
 const a={...it,fin:e.local},b={...it,id:nuevoId(),inicio:e.local};return [...items.slice(0,e.indice),a,b,...items.slice(e.indice+1)];
}
export const borrar=(items,id)=>items.filter(it=>it.id!==id);
// Animación inicial al principio y final al final: se agregan solas si existen y `activa` (se pueden quitar).
// resumen: la animación del resumen del partido, justo antes de la final (o al final si no hay final).
// entretiempo: si la línea no lo tiene y se ve el paso 1T -> 2T, se pega ahí.
export function conAnimaciones(items,{inicio=null,final=null,resumen,entretiempo}={}){
 let l=items.filter(it=>!(it.tipo==='animacion'&&(it.animacion==='inicio'||it.animacion==='final'||(resumen!==undefined&&it.animacion==='resumenPartido'))));
 if(inicio)l=[crearAnimacion('inicio',inicio.duracion,inicio.extra),...l];
 if(resumen)l=[...l,{...crearAnimacion('resumenPartido',resumen.duracion,resumen.extra),nombre:'Resumen del partido (estadísticas)'}];
 if(final)l=[...l,crearAnimacion('final',final.duracion,final.extra)];
 if(entretiempo&&!l.some(it=>it.animacion==='entretiempo')){const k=limite2T(l);if(k>=0)l.splice(k,0,crearAnimacion('entretiempo',entretiempo.duracion,entretiempo.extra));}
 // conserva los id anteriores para no perder la selección
 for(const k of ['inicio','final','resumenPartido']){const viejo=items.find(it=>it.tipo==='animacion'&&it.animacion===k),nuevo=l.find(it=>it.tipo==='animacion'&&it.animacion===k);if(viejo&&nuevo)nuevo.id=viejo.id;}
 return l;
}
// Highlight: transiciones elegidas entre los clips y, en las puntas, las mismas animaciones de inicio y cierre del partido
// (si existen y no se quitaron). piezas = lo que informa el editor ({inicio, final, transiciones} con su duración).
export function conPiezasHighlight(items,ops={},piezas={}){if(!items.some(it=>it.tipo==='clip'))return items.filter(it=>it.tipo==='animacion'&&!['inicio','final'].includes(it.animacion));
 const pieza=k=>ops?.[k]!==false&&piezas?.[k]?.duracion?{duracion:piezas[k].duracion}:null;
 return conAnimaciones(conTransiciones(items,n=>piezas?.transiciones?.[n-1]?.duracion||1,TRANSICIONES,transicionFija(ops)),{inicio:pieza('inicio'),final:pieza('final')});}
// Límite 1T/2T detectado: primer clip de 2T después de uno de 1T (por el periodo del medio o el nombre "2T").
export function limite2T(items){
 const per=it=>it.tipo!=='clip'?null:+it.periodoManual||it.periodo||(/\b2T\b/i.test(it.nombre||'')?2:/\b1T\b/i.test(it.nombre||'')?1:null);
 let visto1=false;for(let i=0;i<items.length;i++){const p=per(items[i]);if(p===1)visto1=true;if(p===2&&visto1)return i;}return -1;
}
// Pega la animación de entretiempo: entre 1T y 2T si se detectan; si no, donde está el cabezal (divide el clip si cae dentro).
// Hay una sola: si ya existía, se mueve.
export function insertarEntretiempo(items,t,duracion,{detectar=true,extra={}}={}){
 const previa=items.find(it=>it.tipo==='animacion'&&it.animacion==='entretiempo');
 let l=items.filter(it=>it!==previa);const pieza=previa?{...previa}:crearAnimacion('entretiempo',duracion,extra);
 let i=detectar?limite2T(l):-1;
 if(i<0){l=dividir(l,t);const p=posiciones(l);i=p.findIndex(x=>x.t0>=t-1e-3);if(i<0)i=p.length;
  // nunca antes de la animación inicial ni después de la final
  if(l[0]?.animacion==='inicio')i=Math.max(1,i);if(l.at(-1)?.animacion==='final')i=Math.min(l.length-1,i);}
 l.splice(i,0,pieza);return l;
}
// Periodo de cada clip: antes del entretiempo 1T, después 2T (sin entretiempo: el del medio o 1T).
// Tiempo (1T/2T) de cada clip: el elegido a mano en el editor (periodoManual) manda; si no, antes/después de la
// animación de entretiempo; sin entretiempo, el de la parte (it.periodo) o 1T.
// Un entretiempo sin ningún clip antes (p. ej. pegado con el cabezal al inicio) no convierte todo en 2T.
export function periodos(items){let k=items.findIndex(it=>it.tipo==='animacion'&&it.animacion==='entretiempo');if(k>=0&&!items.slice(0,k).some(it=>it.tipo==='clip'))k=-1;const m={};items.forEach((it,i)=>{if(it.tipo==='clip')m[it.id]=[1,2].includes(+it.periodoManual)?+it.periodoManual:k>=0?(i<k?1:2):(it.periodo||1);});return m;}
// Tiempo de cada video (el de su primer clip en la línea): un video se quema con un solo marcador.
// Ajuste manual del reloj de UN clip («Ajustar reloj aquí»): en el segundo video_s del video el reloj marca reloj_s.
export const ajusteValido=a=>!!a&&Number.isFinite(+a.video_s)&&+a.video_s>=0&&Number.isFinite(+a.reloj_s)&&+a.reloj_s>=0&&+a.reloj_s<=3600;
// Reloj y tiempo (1T/2T) por CLIP: los clips de un mismo archivo con distinto tiempo o distinto ajuste manual son
// «grupos» distintos (un video que trae el final del 1T y el comienzo del 2T, dividido). Cada grupo es un medio
// virtual (misma ruta, id «<medio>~n», base = medio original) con su propia configuración de marcador; si todos los
// clips de un archivo van juntos, el id no cambia (proyectos viejos y cachés del quemado siguen igual).
// Devuelve {items (con medio = grupo), medios (con los virtuales), grupoDe: {idClip: idGrupo}}.
export function gruposReloj(items,medios=[]){const per=periodos(items),clave=it=>(per[it.id]||1)+(ajusteValido(it.reloj)?'|'+(+it.reloj.video_s)+'|'+(+it.reloj.reloj_s):''),porMedio=new Map();
 for(const it of items)if(it.tipo==='clip'){const l=porMedio.get(it.medio)||[];if(!l.includes(clave(it)))l.push(clave(it));porMedio.set(it.medio,l);}
 const grupoDe={},extra=[],vistos=new Set();
 const nuevos=items.map(it=>{if(it.tipo!=='clip')return it;const l=porMedio.get(it.medio);if(l.length<2){grupoDe[it.id]=it.medio;return it;}
  const k=l.indexOf(clave(it)),id=it.medio+'~'+(k+1);grupoDe[it.id]=id;
  if(!vistos.has(id)){vistos.add(id);const m=medios.find(x=>x.id===it.medio);if(m)extra.push({...m,id,base:m.id,nombre:m.nombre+' ('+(k+1)+')',...(ajusteValido(it.reloj)?{reloj:it.reloj}:{})});}
  return {...it,medio:id};});
 // medios sin división: el ajuste del clip (si lo tiene) viaja en el medio
 const base=medios.map(m=>{const l=porMedio.get(m.id);if(!l||l.length>1)return m;const it=items.find(x=>x.tipo==='clip'&&x.medio===m.id&&ajusteValido(x.reloj));return it?{...m,reloj:it.reloj}:m;});
 return {items:nuevos,medios:[...base,...extra],grupoDe};}
export function periodosPorMedio(items){const per=periodos(items),m={};for(const it of items)if(it.tipo==='clip'&&!(it.medio in m))m[it.medio]=per[it.id]||1;return m;}
// Highlight: una transición entre cada par de clips, alternando 1,2,3,4,5,1,... (se recalculan tras cada cambio).
// duracion: segundos, o función numero=>segundos (cada transición puede durar distinto).
// fija: ver transicionFija. Un clip con `transicion` (0..5) manda sobre la general para lo que va justo después de él.
export function conTransiciones(items,duracion,n=TRANSICIONES,fija=null){
 const clips=items.filter(it=>it.tipo!=='transicion'),l=[];let k=0;
 clips.forEach((it,i)=>{l.push(it);if(it.tipo==='clip'&&clips[i+1]?.tipo==='clip'){const numero=it.transicion??fija??(k++%n)+1;if(!numero)return;const d=typeof duracion==='function'?duracion(numero):duracion;if(d>0)l.push({id:'tr-'+it.id,tipo:'transicion',numero,nombre:'Transición '+numero+(EFECTOS[numero-1]?' · '+EFECTOS[numero-1].nombre:''),inicio:0,fin:r3(d),max:r3(d)});}});
 return l;
}
export function validarLinea(items,medios=[]){
 if(!Array.isArray(items)||items.length>2000)throw Error('Línea de tiempo inválida.');
 const ids=new Set(),porId=new Map(medios.map(m=>[m.id,m]));
 for(const it of items){
  if(!it||typeof it.id!=='string'||!it.id||it.id.length>80||ids.has(it.id))throw Error('Item de la línea inválido.');ids.add(it.id);
  if(!['clip','animacion','transicion'].includes(it.tipo))throw Error('Tipo de item inválido.');
  const a=+it.inicio,b=+it.fin;if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b-a<MINIMO-1e-6)throw Error('Tramo inválido en '+(it.nombre||'un item')+'.');
  if(it.tipo==='clip'){const m=porId.get(it.medio);if(!m)throw Error('Falta el video de '+(it.nombre||'un clip')+'.');if(b>m.duracion+.05)throw Error('El recorte de '+(it.nombre||'un clip')+' pasa del final del video.');}
  if(it.tipo==='animacion'&&!ANIMACIONES.includes(it.animacion))throw Error('Animación desconocida.');
  if(it.tipo==='transicion'&&!(it.numero>=1&&it.numero<=TRANSICIONES))throw Error('Transición inválida.');
 }
 if(items.filter(it=>it.animacion==='entretiempo').length>1)throw Error('Hay más de una animación de entretiempo.');
 return items.map(it=>({id:it.id,tipo:it.tipo,nombre:String(it.nombre||'').slice(0,200),inicio:r3(+it.inicio),fin:r3(+it.fin),max:r3(+it.max||+it.fin),...(it.tipo==='clip'?{medio:it.medio,...(it.periodo?{periodo:+it.periodo}:{}),...([1,2].includes(+it.periodoManual)?{periodoManual:+it.periodoManual}:{}),...(ajusteValido(it.reloj)?{reloj:{video_s:Math.round(+it.reloj.video_s*10)/10,reloj_s:Math.round(+it.reloj.reloj_s)}}:{}),...extrasClip(it)}:{}),...(it.animacion?{animacion:it.animacion}:{}),...(it.numero?{numero:+it.numero}:{}),...(it.clip?{clip:String(it.clip)}:{})}));
}
// Deshacer / rehacer: guarda copias de la lista completa (son pocas decenas de items).
export class Historial{
 constructor(inicial=[],max=5000){this.pasado=[];this.futuro=[];this.actual=inicial;this.max=max;}
 hacer(nuevo){if(JSON.stringify(nuevo)===JSON.stringify(this.actual))return false;this.pasado.push(this.actual);if(this.pasado.length>this.max)this.pasado.shift();this.actual=nuevo;this.futuro=[];return true;}
 deshacer(){if(!this.pasado.length)return null;this.futuro.push(this.actual);this.actual=this.pasado.pop();return this.actual;}
 rehacer(){if(!this.futuro.length)return null;this.pasado.push(this.actual);this.actual=this.futuro.pop();return this.actual;}
 get puedeDeshacer(){return this.pasado.length>0;}get puedeRehacer(){return this.futuro.length>0;}
 reiniciar(lista){this.pasado=[];this.futuro=[];this.actual=lista;}
}
// Progreso de una compilación con etapas de distinto peso (segundos de trabajo estimados).
// etapas: [{nombre,peso}]; avance(i,f): etapa i con fracción f. Tiempo restante por la velocidad medida hasta ahora.
export class Progreso{
 constructor(etapas,{ahora=Date.now}={}){if(!etapas.length)throw Error('Sin etapas.');this.etapas=etapas;this.total=etapas.reduce((s,e)=>s+Math.max(1e-6,e.peso),0);this.ahora=ahora;this.t0=ahora();this.i=0;this.f=0;}
 // Nunca retrocede: una etapa con varios pasos de ffmpeg (cada uno parte de 0) conserva el máximo alcanzado.
 avance(i,f=0){i=Math.min(i,this.etapas.length-1);if(i>this.i){this.i=i;this.f=0;}if(i===this.i)this.f=Math.max(this.f,Math.max(0,Math.min(1,f)));return this.estado();}
 fraccion(){let hecho=0;for(let k=0;k<this.i;k++)hecho+=Math.max(1e-6,this.etapas[k].peso);return Math.min(1,(hecho+Math.max(1e-6,this.etapas[this.i].peso)*this.f)/this.total);}
 estado(){const f=this.fraccion(),seg=(this.ahora()-this.t0)/1000,e=this.etapas[this.i];
  return {porcentaje:Math.round(f*1000)/10,etapa:e.etapa||e.nombre,detalle:e.nombre,paso:this.i+1,pasos:this.etapas.length,transcurrido:Math.round(seg),restante:f>=.01&&seg>=2?Math.round(seg*(1-f)/f):null};}
}
// Velocidad y tiempo restante de una subida a partir de muestras {bytes,t(ms)} (ventana de 20 s).
export function velocidadSubida(muestras,total){
 const ult=muestras.at(-1);if(!ult)return {mb:0,total_mb:total/1048576,mb_s:0,restante:null,porcentaje:0};
 const ventana=muestras.filter(m=>m.t>=ult.t-20000),pri=ventana[0],dt=(ult.t-pri.t)/1000,v=dt>0?(ult.bytes-pri.bytes)/dt:0;
 return {mb:Math.round(ult.bytes/1048576*10)/10,total_mb:Math.round(total/1048576*10)/10,mb_s:Math.round(v/1048576*100)/100,restante:v>0?Math.round((total-ult.bytes)/v):null,porcentaje:total?Math.round(ult.bytes/total*1000)/10:0};
}
export function reloj(s){s=Math.max(0,Math.floor(+s||0));const h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':'+String(m).padStart(2,'0'):String(m))+':'+String(x).padStart(2,'0');}
