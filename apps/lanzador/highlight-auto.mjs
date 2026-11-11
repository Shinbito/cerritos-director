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
export function elegibles(medios,{jugadas=true,soloIncluidos=true}={}){let l=(medios||[]).filter(m=>m.tipo!=='var'&&(+m.duracion||0)>0);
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
