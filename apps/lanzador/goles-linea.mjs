// Goles de la planilla <-> línea de tiempo del editor. Compartido navegador/Node (sólo datos).
// La planilla guarda cada gol con minuto/segundo del RELOJ DE LA LIGA (acumulado: el 2T sigue desde el largo del 1T,
// 23:00) y su tiempo (1T/2T). Cada video de la línea tiene su config de marcador (fuente-partido.mjs configMarcador:
// saque, base, pausas del cronómetro/VAR y lo cortado entre clips), la misma que se quema en la imagen. Con ella:
//   gol -> segundo del video (videoDeReloj) -> instante de la línea (según el orden y los recortes de los clips);
//   instante de la línea -> segundo del video -> reloj (relojEn) -> minuto/segundo de planilla.
import {relojEn,videoDeReloj,pausasOrden} from './marcador-estado.mjs';
import {posiciones} from './linea-modelo.mjs';
import {sumaGol,autorGol} from './goles.mjs';
export const LARGO_1T=23*60;
const r3=n=>Math.round(n*1000)/1000;
// Tiempo de un gol: el que trae la planilla; sin él, el minuto decide (igual que golesParte: 23' o más = 2T).
export const periodoGol=(g,largo1t=LARGO_1T)=>[1,2].includes(+g?.periodo)?+g.periodo:((+g?.minuto||0)*60>=largo1t?2:1);
// Segundo del reloj DENTRO de su tiempo (0 = saque de ese tiempo).
export function relojGol(g,largo1t=LARGO_1T){const periodo=periodoGol(g,largo1t);return {periodo,s:(+g.minuto||0)*60+(+g.segundo||0)-(periodo===2?largo1t:0)};}
// Reloj dentro del tiempo -> minuto/segundo de planilla (acumulado en el 2T).
export function minutoDeReloj(periodo,s,largo1t=LARGO_1T){const total=Math.max(0,Math.round(s))+(periodo===2?largo1t:0);return {periodo:periodo===2?2:1,minuto:Math.floor(total/60),segundo:total%60};}
export const textoMinuto=({minuto,segundo})=>`${minuto}:${String(segundo).padStart(2,'0')}`;
// Momento en que corre el reloj (no en pausa/VAR/corte, ni antes del saque, ni después del fin del tiempo).
function relojCorre(tv,cfg){if(tv<cfg.saque-1e-6)return false;if(cfg.fin!=null&&tv>cfg.fin+1e-6)return false;return !pausasOrden(cfg).some(p=>tv>p.desde+1e-6&&tv<p.hasta-1e-6);}
// Instante de la línea donde cae cada gol. porMedio: {medioId: cfg} (de /partido-completo/linea/marcador).
// Devuelve un registro por gol (en orden de la planilla) con t=null si el gol no queda en ningún clip de la línea.
export function golesEnLinea(items,porMedio,goles=[],{largo1t=LARGO_1T,nombres={}}={}){
 const clips=posiciones(items).filter(it=>it.tipo==='clip'&&porMedio?.[it.medio]);
 return (goles||[]).map(g=>{const {periodo,s}=relojGol(g,largo1t),base={id:g.id,gol:g,periodo,minuto:+g.minuto||0,segundo:+g.segundo||0,lado:sumaGol(g),autor:autorGol(g),en_contra:!!(g.en_contra||g.autogol),jugador:nombres[g.jugador_id]||g.nombre||g.jugador||null,t:null,medio:null,tv:null,item:null};
  if(g.minuto==null)return {...base,motivo:'El gol no tiene minuto en la planilla.'};
  let fuera=null;
  for(const it of clips){const cfg=porMedio[it.medio];if((cfg.periodo||1)!==periodo)continue;if(s<(cfg.base||0)-1e-6)continue;
   const tv=videoDeReloj(s,cfg);if(cfg.fin!=null&&tv>cfg.fin+1)continue;
   if(tv>=it.inicio-1e-3&&tv<=it.fin+1e-3)return {...base,t:r3(it.t0+(tv-it.inicio)),medio:it.medio,tv:r3(tv),item:it.id};
   fuera??={medio:it.medio,tv:r3(tv)};}
  return {...base,...(fuera||{}),motivo:fuera?'Ese momento del video quedó fuera de la línea (recortado).':'Ningún video de la línea cubre ese minuto.'};});}
// Reloj de la liga en el instante t de la línea (sólo sobre un clip con marcador). null si no es un clip del partido.
export function relojEnLinea(items,porMedio,t,{largo1t=LARGO_1T}={}){
 const p=posiciones(items);const it=p.find(x=>t>=x.t0-1e-6&&t<x.t1)||(Math.abs(t-(p.at(-1)?.t1??-1))<1e-6?p.at(-1):null);
 if(!it||it.tipo!=='clip')return null;const cfg=porMedio?.[it.medio];if(!cfg)return null;
 const tv=r3(it.inicio+(t-it.t0)),periodo=cfg.periodo===2?2:1,reloj=relojEn(tv,cfg);
 return {...minutoDeReloj(periodo,reloj,largo1t),reloj:r3(reloj),tv,medio:it.medio,item:it.id,corre:relojCorre(tv,cfg)};}
// Cambio de un gol para la planilla: valor anterior y nuevo (lo que se muestra antes de confirmar).
export function cambioGol(g,nuevo){const antes={periodo:periodoGol(g),minuto:+g.minuto||0,segundo:+g.segundo||0};
 return {id:g.id,antes,nuevo:{periodo:nuevo.periodo,minuto:nuevo.minuto,segundo:nuevo.segundo},igual:antes.periodo===nuevo.periodo&&antes.minuto===nuevo.minuto&&antes.segundo===nuevo.segundo};}
// Highlight: los clips de gol llevan su línea amarilla cerca del final (el clip termina cuando se anotó el gol en la
// planilla, unos segundos después del gol). marca_gol (segundos dentro del clip) manda si el clip la trae.
export const ANTES_DEL_FIN=4;
export function golesEnHighlight(items,medios=[]){const porId=new Map(medios.map(m=>[m.id,m]));
 // Clips sacados del partido compilado («Exportar highlight»): el medio trae sus goles en segundos de ese video.
 const delPartido=posiciones(items).filter(it=>it.tipo==='clip'&&porId.get(it.medio)?.origen==='compilado').flatMap(it=>(porId.get(it.medio).goles||[]).filter(g=>g.t>=it.inicio-1e-3&&g.t<=it.fin+1e-3).map(g=>({id:it.id+':'+g.id,t:r3(it.t0+(g.t-it.inicio)),nombre:g.nombre||it.nombre,medio:it.medio,aprox:false})));
 return [...delPartido,...posiciones(items).filter(it=>it.tipo==='clip'&&porId.get(it.medio)?.tipo==='gol').map(it=>{const m=porId.get(it.medio),dur=it.fin-it.inicio;
  const local=Number.isFinite(+m.marca_gol)?Math.min(it.fin,Math.max(it.inicio,+m.marca_gol)):Math.max(it.inicio,it.fin-Math.min(ANTES_DEL_FIN,dur/3));
  return {id:it.id,t:r3(it.t0+(local-it.inicio)),nombre:m.nombre||it.nombre,medio:it.medio,aprox:!Number.isFinite(+m.marca_gol)};})].sort((a,b)=>a.t-b.t);}
