// Goles corregidos en el proyecto («El gol fue aquí») que la liga todavía no tiene. Sólo datos (sin red).
// La liga puede rechazar el cambio de minuto de un gol con autor (409 «Ese gol ya tiene autor»): la corrección queda en la
// copia del partido (d.planilla: video, marcador quemado y resúmenes) y se ANOTA aquí para enviarla después:
//   registro = d.golesPendientes = {[id del gol]: {minuto, segundo, periodo, antes:{minuto, segundo, periodo}, cuando}}
//   (minuto/segundo/periodo = lo corregido en el proyecto; antes = lo que tiene la liga).
// Reglas:
//  - Toda planilla que llega de la liga pasa por aplicarPendientes: los goles pendientes conservan el tiempo del
//    proyecto (releer la planilla no deshace las correcciones); si la liga ya tiene ese tiempo, o el gol ya no existe,
//    deja de estar pendiente.
//  - Proyectos anteriores a este registro (sin d.golesDeducidos): los pendientes se DEDUCEN una sola vez comparando los
//    goles del proyecto con los de la liga (mismo id, distinto minuto/segundo/periodo). Después, una diferencia que no
//    está anotada es un cambio hecho en la liga y manda la liga.
import {periodoGol,textoMinuto} from './goles-linea.mjs';import {autorGol} from './goles.mjs';
export const tiempoDe=g=>({minuto:+g.minuto||0,segundo:+g.segundo||0,periodo:periodoGol(g)});
export const mismoTiempo=(a,b)=>!!a&&!!b&&tiempoDe(a).minuto===tiempoDe(b).minuto&&tiempoDe(a).segundo===tiempoDe(b).segundo&&tiempoDe(a).periodo===tiempoDe(b).periodo;
export const textoTiempo=t=>`${textoMinuto(tiempoDe(t))} ${tiempoDe(t).periodo}T`;
const porId=goles=>new Map((goles||[]).map(g=>[String(g.id),g]));
// Registro al día contra lo que la liga tiene ahora: actualiza `antes` y saca lo que ya coincide o ya no existe en la
// liga. Con deducir:true (proyecto viejo, una sola vez) agrega además los goles del proyecto que difieren de la liga.
// No toca las planillas.
export function deducirPendientes(golesProyecto,golesLiga,registro={},{deducir=false,ahora=()=>new Date().toISOString()}={}){
 const liga=porId(golesLiga),out={};
 for(const [id,p] of Object.entries(registro||{})){const l=liga.get(String(id));if(!l||mismoTiempo(p,l))continue;out[id]={...p,antes:tiempoDe(l)};}
 if(deducir)for(const g of golesProyecto||[]){const l=liga.get(String(g.id));if(!l||g.minuto==null||out[g.id]||mismoTiempo(g,l))continue;out[g.id]={...tiempoDe(g),antes:tiempoDe(l),cuando:ahora(),deducido:true};}
 return out;}
// Planilla recién leída de la liga + registro -> planilla para el proyecto (los pendientes conservan su tiempo).
export function aplicarPendientes(planillaLiga,registro){if(!planillaLiga?.goles||!registro||!Object.keys(registro).length)return planillaLiga;
 return {...planillaLiga,goles:planillaLiga.goles.map(g=>{const p=registro[g.id]??registro[String(g.id)];return p?{...g,minuto:p.minuto,segundo:p.segundo,periodo:p.periodo}:g;})};}
// Lista para mostrar: «Gol de Ana (Pulpos): liga 0:00 1T → proyecto 10:58 1T».
export function listaPendientes(registro,planilla,{local='Local',visita='Visita'}={}){const nombres={};for(const e of Object.values(planilla?.equipos||{}))for(const x of e?.jugadores||[])nombres[x.id]=x.nombre;
 const goles=porId(planilla?.goles);
 return Object.entries(registro||{}).map(([id,p])=>{const g=goles.get(String(id))||{},quien=nombres[g.jugador_id]||g.nombre||g.jugador||null,lado=autorGol(g),equipo=lado==='visita'?visita:lado==='local'?local:(g.equipo||'');
  const nombre=`Gol ${quien?'de '+quien:'sin autor'}${equipo?' ('+equipo+')':''}`;
  return {id:g.id??id,nombre,liga:p.antes||null,proyecto:tiempoDe(p),texto:`${nombre}: liga ${p.antes?textoTiempo(p.antes):'?'} → proyecto ${textoTiempo(p)}`};}).sort((a,b)=>(a.proyecto.periodo-b.proyecto.periodo)||(a.proyecto.minuto*60+a.proyecto.segundo)-(b.proyecto.minuto*60+b.proyecto.segundo));}
// Motivo legible de un rechazo de la liga.
export const noPermite=e=>/ya tiene autor|TODO VPS|HTTP (404|405|409)|\b(404|405|409)\b/i.test(String(e?.message||e));
export const motivoRechazo=e=>noPermite(e)?'la liga todavía no permite cambiar el minuto de un gol con autor ('+String(e?.message||e).slice(0,120)+')':String(e?.message||e).slice(0,200);
// Tarjetas movidas en el editor: d.tarjetasTiempo = {[id]: {minuto, segundo, periodo, enLiga}}; se vuelve a poner cada vez que
// se lee la planilla. enLiga = la liga aceptó el cambio: desde ahí manda el minuto que traiga la liga (si lo trae).
export function aplicarTarjetas(planilla,registro){if(!planilla?.tarjetas||!registro||!Object.keys(registro).length)return planilla;
 return {...planilla,tarjetas:planilla.tarjetas.map(t=>{const p=registro[String(t.id)];return p&&!(p.enLiga&&(+t.minuto||0)*60+(+t.segundo||0)>0)?{...t,minuto:p.minuto,segundo:p.segundo,periodo:p.periodo,movida:true}:t;})};}
