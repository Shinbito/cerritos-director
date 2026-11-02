import fs from 'node:fs';import {resolve} from 'node:path';import {Biblioteca} from './biblioteca.mjs';import {ColaRepeticion} from './repeticion.mjs';import {RepeticionOBS} from './obs-repeticion.mjs';import {ejecutar,argsPreparar,armarHighlight,sondear} from './media.mjs';
import {renderOficial} from './diseno.mjs';
const pausa=ms=>new Promise(r=>setTimeout(r,ms));
const reloj=p=>{if(Number.isFinite(p?.segundos))return p.segundos;const cambio=Date.parse(p?.ultimo_cambio);return Number(p?.segundos_base||0)+(p?.estado==='corriendo'&&Number.isFinite(cambio)?Math.max(0,(Date.now()-cambio)/1000):0);};
export function crearProduccion({partido,observar,extraer,enVar,log,raiz,correr=ejecutar,sonda=sondear,renderizar=renderOficial,limpiarExtraido=()=>{}}){
 const bibliotecas=new Map(),pendientes=new Set(),exports=new Map(),anulados=new Set();const config={demora:Math.max(0,Math.min(120,Number(process.env.CERRITOS_GOL_ESPERA??5)||0)),segundos:Math.max(3,Math.min(120,Number(process.env.CERRITOS_CLIP_SEG)||15)),autoGoles:false,diseno:'A'};
 function biblioteca(p=partido()){p=p||{fixture_id:'sin-partido',equipo_local:'Local',equipo_visitante:'Visita'};const id=String(p.fixture_id);if(!bibliotecas.has(id)){const b=new Biblioteca({raiz});b.abrir(p);bibliotecas.set(id,b);}return bibliotecas.get(id);}
 const obs=new RepeticionOBS();let modoAntes=null;
 async function modo(v){const r=await fetch('http://127.0.0.1:8096/modo?auto='+v,{method:'POST',headers:{'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});if(!r.ok)throw Error('El director no confirmó el cambio de modo.');}
 const repeticion=new ColaRepeticion({enVar,pausa,
  mostrar:async(c,signal)=>{signal.throwIfAborted();const b=c.biblioteca;Object.assign(c,structuredClone(b.clip(c.id)));signal.throwIfAborted();let archivo=b.archivo(c.archivo),barra=null;if(c.tipo==='gol'){const g=await renderizar(b,[{...c,entrada:c.archivo}],{soloGol:true,signal});if(g.ok)barra=g.goles[c.id];else log(g.mensaje||'Rótulo simple para la repetición.');}if(c.lenta||barra){archivo=b.archivo(b.auxiliar('aire-'+c.id+'.mp4'));await correr(argsPreparar(b.archivo(c.archivo),archivo,{duracion:c.duracion,lenta:c.lenta,fps:c.fps,barra}),{signal});}
   signal.throwIfAborted();try{const r=await fetch('http://127.0.0.1:8096/estado',{signal:AbortSignal.timeout(2000)});if(r.ok){modoAntes=(await r.json()).auto;await modo(false);}}catch{}
   signal.throwIfAborted();await obs.mostrar({archivo,rotulo:barra?'':c.rotulo,diseno:c.diseno});},esperar:(c,s)=>obs.esperar(c,s),
  volver:async()=>{await obs.volver();if(modoAntes!==null){await modo(modoAntes);modoAntes=null;}}
 });
 async function guardarResultado(tipo,r,meta={},b=biblioteca()){
  if(r.error)throw Error(r.error);const hechos=r.hechos||[];const nombres=tipo==='var'?hechos:(hechos.includes(meta.camara)?[meta.camara]:r.obs?[]:meta.camara?[]:hechos.slice(0,1));
  if(tipo!=='var'&&!nombres.length&&!r.obs)throw Error('No hay buffer de la cámara que estaba al aire: '+(meta.camara||'desconocida')+'.');
  const fuentes=nombres.map(camara=>({camara,ruta:resolve(r.carpeta,camara+'.mp4')}));if((!fuentes.length||tipo==='var')&&r.obs)fuentes.push({camara:'Al aire',ruta:resolve(r.carpeta,'Al aire.mp4')});
  let info={};if(fuentes.length)try{info=await sonda(fuentes[0].ruta);}catch(e){log('No se pudo medir duración/fps del clip: '+e.message);}
  const p=b.lista().partido;const c=b.guardar(fuentes,{...meta,minuto:meta.minuto??Math.floor(reloj(p)/60),periodo:meta.periodo||p.periodo||1,seg:meta.seg??reloj(p),momento:r.momento,tipo,duracion:info.duracion||r.segundos||config.segundos,fps:info.fps||null,rotulo:meta.rotulo||(tipo==='var'?'VAR':'Jugada')});
  try{limpiarExtraido(r);}catch(e){log('Temporal del clip: '+e.message);}
  try{const nombre=b.auxiliar('miniaturas/'+c.id+'.jpg');await correr(['-i',b.archivo(c.archivo),'-frames:v','1','-vf','scale=320:-2','-q:v','3',b.archivo(nombre)]);b.miniatura(c.id,nombre);}catch(e){log('Miniatura: '+e.message);}
  log('Clip guardado: '+c.rotulo+' · '+b.dir);return c;
 }
 async function guardar(tipo='jugada',meta={},contexto=null){const b=contexto?.b||biblioteca(),vista=contexto?.vista||await observar();const p=b.lista().partido;return guardarResultado(tipo,await extraer(config.segundos/60),{camara:vista.camara,escena:vista.escena,fps:vista.fps||60,seg:meta.seg??reloj(p),periodo:meta.periodo||p.periodo||1,minuto:meta.minuto??Math.floor(reloj(p)/60),...meta},b);}
 async function gol(datos,resultado){const b=biblioteca(),p=structuredClone(partido()||b.lista().partido),vista=await observar(),j=datos.jugador||{};const meta={...datos,seg:reloj(p),periodo:datos.periodo||p.periodo||1,tipo:'gol',rotulo:'GOL de '+(j.numero==null?'':'#'+j.numero+' ')+(j.nombre||'Jugador')+', min '+(datos.minuto??Math.floor(reloj(p)/60)),gol_id:resultado.id||resultado.gol?.id,minuto:datos.minuto??Math.floor(reloj(p)/60)};
  let prom;prom=(async()=>{await pausa(config.demora*1000);if(anulados.has(String(meta.gol_id)))return;const c=await guardar('gol',meta,{b,vista});if(anulados.has(String(meta.gol_id))){b.borrar(c.id);return;}if(config.autoGoles)repeticion.pedir({...c,biblioteca:b,diseno:config.diseno});})().catch(e=>log('Gol: '+e.message)).finally(()=>pendientes.delete(prom));pendientes.add(prom);return {programado:true};}
 function highlight(b=biblioteca()){if(exports.has(b.dir))return {estado:'armando'};b.highlight({estado:'armando',mensaje:'Esperando clips pendientes?'});const p=(async()=>{await Promise.allSettled([...pendientes]);await armarHighlight(b,{correr,renderizar});log('Highlight listo: '+b.lista().highlight.ruta);})().catch(e=>{b.highlight({estado:'error',mensaje:e.message});log('Highlight: '+e.message);}).finally(()=>exports.delete(b.dir));exports.set(b.dir,p);return {estado:'armando'};}
 function finalizar(p){const b=biblioteca(p);if(!b.lista().clips.length&&!pendientes.size)return;try{b.finalizar(p);highlight(b);}catch(e){log('Highlight: '+e.message);}}
 return {biblioteca,config,repeticion,guardar,guardarResultado,gol,highlight,finalizar,anularGol:id=>anulados.add(String(id)),esperarTrabajos:async()=>{while(pendientes.size||exports.size)await Promise.allSettled([...pendientes,...exports.values()]);}};
}
