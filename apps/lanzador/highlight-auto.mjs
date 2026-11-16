// Armado automático del highlight (compartido navegador/Node, sólo datos).
// - Nunca VAR. Orden cronológico (orden = tiempo*100000 + segundo del partido, como lo guarda la biblioteca).
// - Goles: ventana ajustable ANTES y DESPUÉS del gol (marca_gol del clip, o unos segundos antes del fin: el clip se
//   guarda cuando se anota el gol en la planilla, un poco después del gol).
// - Jugadas: el final del clip (lo último guardado es lo importante), con el mismo largo de ventana.
// - Duración objetivo (1, 3, 5 min…): si sobra, primero se quitan jugadas (las más cortas, repartido en el partido)
//   y después se acortan las ventanas (nunca menos de MIN_*); si falta, se alargan hasta lo que dé cada clip.
import {crearClip,conTransiciones,duracionTotal} from './linea-modelo.mjs';
export const ANTES_DEL_FIN=4,MIN_ANTES=3,MIN_DESPUES=1.5;
const r2=n=>Math.round(n*100)/100;
export function marcaDe(m){const d=+m.duracion||0;if(Number.isFinite(+m.marca_gol)&&m.marca_gol!==null&&m.marca_gol!=='')return Math.min(d,Math.max(0,+m.marca_gol));return Math.max(0,d-Math.min(ANTES_DEL_FIN,d/3));}
// El partido compilado (origen 'compilado', para «Exportar highlight») no es un clip de gol ni una jugada: no entra al armado automático.
export function elegibles(medios,{jugadas=true,soloIncluidos=true}={}){let l=(medios||[]).filter(m=>m.tipo!=='var'&&m.origen!=='compilado'&&(+m.duracion||0)>0);
 if(soloIncluidos&&l.some(m=>m.incluir))l=l.filter(m=>m.incluir);if(!jugadas)l=l.filter(m=>m.tipo==='gol');
 return [...l].sort((a,b)=>(a.orden??0)-(b.orden??0)||String(a.nombre).localeCompare(String(b.nombre)));}
// Ventana de un clip con factor k (1 = lo pedido): [inicio, fin] dentro del archivo.
export function ventana(m,{antes,despues},k=1){const d=+m.duracion,a=Math.max(MIN_ANTES,antes*k),z=Math.max(MIN_DESPUES,despues*k);
 if(m.tipo==='gol'){const g=marcaDe(m);return {inicio:r2(Math.max(0,g-a)),fin:r2(Math.min(d,g+z))};}
 const largo=a+z;return {inicio:r2(Math.max(0,d-largo)),fin:r2(d)};}
// transicion: duración de cada transición (número o función n => s).
export function armarHighlight(medios,{antes=8,despues=4,objetivo=null,jugadas=true,transicion=1,soloIncluidos=true}={}){
 let lista=elegibles(medios,{jugadas,soloIncluidos});const avisos=[];if(!lista.length)return {items:[],total:0,avisos:['No hay goles ni jugadas guardadas (el VAR nunca entra).']};
 const armar=(l,k)=>conTransiciones(l.map(m=>crearClip(m,ventana(m,{antes,despues},k))),transicion);
 let k=1,items=armar(lista,k);
 if(objetivo>0){
  // 1) sobra: se quitan jugadas (las más cortas primero) mientras quede alguna y sobre
  while(duracionTotal(items)>objetivo&&lista.some(m=>m.tipo!=='gol')){const j=lista.filter(m=>m.tipo!=='gol').sort((a,b)=>(a.duracion-b.duracion)||((b.orden??0)-(a.orden??0)))[0];lista=lista.filter(m=>m!==j);items=armar(lista,k);avisos.push(`Se quitó la jugada «${j.nombre}» para llegar a ${Math.round(objetivo/60*10)/10} min.`);}
  // 2) ajuste fino del largo de las ventanas (búsqueda binaria de k)
  const total=x=>duracionTotal(armar(lista,x));
  if(total(k)>objetivo){let lo=0,hi=1;for(let i=0;i<30;i++){const m=(lo+hi)/2;if(total(m)>objetivo)hi=m;else lo=m;}k=lo;}
  else{let lo=1,hi=1;while(total(hi)<objetivo&&hi<64){lo=hi;hi*=2;}if(total(hi)>=objetivo){for(let i=0;i<30;i++){const m=(lo+hi)/2;if(total(m)<objetivo)lo=m;else hi=m;}k=hi;}else k=hi;}
  items=armar(lista,k);const t=duracionTotal(items);
  if(t>objetivo+.5)avisos.push(`Con ${lista.length} gol(es) el highlight dura ${Math.round(t)} s aunque cada gol quede con lo mínimo (${MIN_ANTES}s antes, ${MIN_DESPUES}s después).`);
  else if(t<objetivo-.5)avisos.push(`Los clips guardados alcanzan para ${Math.round(t)} s (menos que ${Math.round(objetivo)} s): guarda más jugadas o clips más largos.`);}
 return {items,total:r2(duracionTotal(items)),factor:r2(k),usados:lista.length,avisos};}
// Vertical 9:16 para redes: recorte centrado del 16:9 (sin bandas) o con fondo desenfocado (se ve toda la cancha).
export function filtroVertical(modo='fondo',{w=1080,h=1920}={}){
 if(modo==='recorte')return `scale=-2:${h},crop=${w}:${h},setsar=1`;
 return `split[a][b];[a]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},boxblur=20:2,eq=brightness=-0.15[f];[b]scale=${w}:-2[c];[f][c]overlay=(W-w)/2:(H-h)/2,setsar=1`;}

// ---------- «Exportar highlight» desde el partido ya compilado ----------
// El usuario edita el partido con videos largos del iPhone (no hay un clip por gol): el highlight se saca del video
// COMPILADO (trae el marcador quemado y el color corregido), un clip por gol: `antes` s antes y `despues` s después.
//  goles:  los de la línea del partido (marcadorPrevia: {id, tv = segundo del video original, item = id del clip, ...});
//  clips:  los clips de la línea del partido, en orden ({id, inicio, fin} en segundos de su video);
//  marcas: las piezas del video compilado (d.unido.marcas: {tipo, inicio, duracion, id?, desde?}), en orden. `desde` =
//          segundo del video original donde empieza de verdad la pieza (sin «Corte exacto» puede ser el fotograma
//          clave anterior). Compilados viejos no lo traen: vale el inicio del clip si la pieza dura lo mismo que el clip
//          (o si el clip parte en 0); si no, ese gol se omite y se pide volver a compilar (el gol quedaría corrido).
//  medio:  {id, duracion, nombre} del video compilado (un medio del highlight).
// Cada clip se recorta a SU pieza (nunca entra una animación, el entretiempo ni otro clip); los goles de una misma pieza
// cuyas ventanas se tocan quedan en un solo clip (sin repetir cuadros). Orden cronológico del video.
export const MIN_CLIP_GOL=1;
export function tiempoGolCompilado(g,clips,marcas){const mc=(marcas||[]).filter(m=>m.tipo==='clip');
 if(mc.length!==clips.length)return {motivo:'el video compilado no corresponde a la línea actual: vuelve a compilar'};
 if(g.t==null||g.item==null||!Number.isFinite(+g.tv))return {motivo:g.motivo||'no está en ningún clip de la línea'};
 const k=clips.findIndex(c=>c.id===g.item);if(k<0)return {motivo:'su clip ya no está en la línea'};const c=clips[k],m=mc[k];
 if(m.id!=null&&m.id!==c.id)return {motivo:'el video compilado no corresponde a la línea actual: vuelve a compilar'};
 const desde=Number.isFinite(+m.desde)?+m.desde:(c.inicio<=.05||Math.abs(m.duracion-(c.fin-c.inicio))<=.5?c.inicio:null);
 if(desde==null)return {motivo:'el video se compiló con una versión anterior y ese corte no es exacto: vuelve a compilar el video'};
 const t=m.inicio+(+g.tv-desde);if(t<m.inicio-.05||t>m.inicio+m.duracion+.05)return {motivo:'ese momento quedó fuera del video compilado'};
 return {t:r2(Math.min(m.inicio+m.duracion,Math.max(m.inicio,t))),pieza:k,desde:m.inicio,hasta:m.inicio+m.duracion};}
const rotuloGol=g=>`Gol ${g.minuto??'?'}'${g.jugador?' '+g.jugador:''}${g.equipo?' ('+g.equipo+')':''}`;
export function highlightDeGoles({goles=[],clips=[],marcas=[],medio,antes=10,despues=5,transicion=1}={}){
 if(!medio?.id||!(medio.duracion>0))throw Error('Falta el video compilado del partido.');
 antes=Math.min(60,Math.max(1,+antes||10));despues=Math.min(30,Math.max(0,Number.isFinite(+despues)?+despues:5));
 const omitidos=[],ventanas=[];
 for(const g of goles){const r=tiempoGolCompilado(g,clips,marcas);if(r.t==null){omitidos.push({id:g.id,nombre:rotuloGol(g),motivo:r.motivo});continue;}
  const tope=Math.min(r.hasta,medio.duracion);ventanas.push({pieza:r.pieza,inicio:Math.max(r.desde,r.t-antes),fin:Math.min(tope,r.t+despues),goles:[{id:g.id,t:r.t,nombre:rotuloGol(g)}]});}
 ventanas.sort((a,b)=>a.inicio-b.inicio||a.fin-b.fin);
 // goles cercanos de la misma pieza: una sola ventana
 const unidas=[];for(const v of ventanas){const u=unidas.at(-1);if(u&&u.pieza===v.pieza&&v.inicio<=u.fin+1e-6){u.fin=Math.max(u.fin,v.fin);u.goles.push(...v.goles);}else unidas.push({...v,goles:[...v.goles]});}
 const validas=[];for(const v of unidas){if(v.fin-v.inicio<MIN_CLIP_GOL){for(const g of v.goles)omitidos.push({id:g.id,nombre:g.nombre,motivo:'queda pegado a un corte: no alcanza para un clip'});continue;}validas.push(v);}
 const sueltos=validas.map(v=>({...crearClip(medio,{inicio:r2(v.inicio),fin:r2(v.fin),nombre:v.goles.map(g=>g.nombre).join(' + ').slice(0,190)})}));
 const items=conTransiciones(sueltos,transicion);
 return {items,clips:sueltos.length,goles:validas.flatMap(v=>v.goles),omitidos,total:r2(duracionTotal(items)),antes,despues};}
