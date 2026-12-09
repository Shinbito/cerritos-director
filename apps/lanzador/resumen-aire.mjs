// Resumen al aire al terminar un partido: las jugadas y goles elegidos en bucle, debajo «A continuación: X vs Y» con sus
// escudos y, al final de cada vuelta, 10 segundos de estadísticas. Sigue hasta que empieza el otro partido (o se termina a mano).
// Es una fuente de navegador propia (resumen-aire.html): no compila nada, sale al instante.
import fs from 'node:fs';
import {contenidoResumen,htmlResumen,buscarEstadisticas} from './animacion-resumen.mjs';import {fuentesClip} from './angulos.mjs';import {normalizarEquipo} from './escudos.mjs';import {cerrado,elegirPartido,inicioDe} from './youtube-vivo.mjs';
export const ESCENA_RESUMEN='Resumen',FUENTE_RESUMEN='Cerritos Resumen',ESTADISTICAS_S=10;
// Escenas que tapan el resumen un momento y vuelven solas a él.
const DE_PASO=['Repeticion','VAR','Revisión VAR',ESCENA_RESUMEN];
const clave=t=>t?t.fixture_id+'|'+t.estado+'|'+(t.periodo||1):'';
const id=p=>String(p.fixture_id??p.id);
// Cuántos partidos caben en la franja de abajo (se muestran de a 2 y rotan): los que vienen y los resultados de la fecha.
export const MAX_PROXIMOS=6,MAX_ANTERIORES=8,MARCADOS_PROXIMOS=3;
const gol=x=>{const n=Number(x);return x!==null&&x!==''&&Number.isInteger(n)&&n>=0&&n<100?n:null;};
export class ResumenAire{
 // partido(): el del cronómetro. biblioteca(p): sus clips. datos(p): goles_obs o lo de la planilla ({...,mvp}). partidos(): lista de la liga.
 constructor({pedir,listo=()=>true,bloqueo=()=>null,partido,biblioteca,datos,partidos=async()=>[],escudos=async()=>({}),respaldo='Partido',url,log=()=>{},ahora=Date.now}){Object.assign(this,{pedir,listo,bloqueo,partido,biblioteca,datos,partidos,escudos,respaldo,url,log,ahora});this.activo=null;this.final=null;this.preguntar=false;this.clave='';this.vuelta=0;this.turno=Promise.resolve();}
 enTurno(f){const p=this.turno.then(f);this.turno=p.catch(()=>{});return p;}
 // El partido que se resume: el que acaba de terminar, aunque la liga ya haya pasado al siguiente.
 actual(){const p=this.partido();return this.final&&p?.estado!=='corriendo'?this.final:p;}
 terminado(p){this.final=structuredClone(p);let hay=false;try{hay=this.biblioteca(p).lista().clips.some(c=>c.tipo!=='var');}catch{}this.preguntar=hay;}
 estado(){return {activo:!!this.activo,preguntar:this.preguntar&&!this.activo,titulo:this.activo?.titulo||null};}
 async opciones(){const p=this.actual();if(!p)throw Error('No hay un partido cargado.');const clips=this.biblioteca(p).lista().clips.filter(c=>c.tipo!=='var').sort((a,b)=>(a.orden??0)-(b.orden??0)).map(c=>({id:c.id,rotulo:c.rotulo,tipo:c.tipo,miniatura:c.miniatura||null,incluir:!!c.incluir,duracion:c.duracion}));
  let todos=[];try{todos=(await this.partidos()||[]).filter(x=>id(x)!==id(p)&&x.equipo_local&&x.equipo_visitante);}catch{}
  const hora=x=>inicioDe(x)||String(x.fecha_hora||x.fecha||''),orden=(a,b)=>hora(a).localeCompare(hora(b));let lista=todos.filter(x=>!cerrado(x));
  const sugerido=elegirPartido({lista,ahora:this.ahora()})?.partido,desde=sugerido?hora(sugerido):'';
  lista=[...lista].sort(orden).filter(x=>hora(x)>=desde).slice(0,20);
  // Resultados de la misma fecha que el partido que se resume (los terminados con marcador).
  const dia=(inicioDe(p)||'').slice(0,10)||new Date(this.ahora()).toLocaleDateString('sv-SE',{timeZone:'America/Santiago'});
  const anteriores=todos.filter(x=>String(x.estado_partido||x.estado)==='finalizado'&&hora(x).slice(0,10)===dia&&gol(x.goles_local)!==null&&gol(x.goles_visitante)!==null).sort(orden).slice(-MAX_ANTERIORES)
   .map(x=>({id:id(x),local:x.equipo_local,visita:x.equipo_visitante,goles_local:gol(x.goles_local),goles_visita:gol(x.goles_visitante),hora:hora(x)}));
  const proximos=lista.map(x=>({id:id(x),local:x.equipo_local,visita:x.equipo_visitante,hora:hora(x)}));
  return {fixture_id:p.fixture_id,partido:p.equipo_local+' vs '+p.equipo_visitante,clips,proximos,anteriores,sugerido:sugerido?id(sugerido):null,marcados:proximos.slice(0,MARCADOS_PROXIMOS).map(x=>x.id)};}
 // clips: ids elegidos. La elección queda guardada en el partido («incluir»): es la misma que trae la pestaña Highlight.
 elegir({fixture_id,clips}={}){const p=this.actual();if(!p||String(p.fixture_id)!==String(fixture_id))throw Error('El partido cambió: vuelve a abrir el resumen.');if(!Array.isArray(clips)||!clips.length)throw Error('Elige al menos una jugada.');
  const b=this.biblioteca(p),todos=b.lista().clips.filter(c=>c.tipo!=='var');if(clips.some(i=>!todos.some(c=>c.id===i)))throw Error('Una de las jugadas ya no existe: vuelve a abrir el resumen.');
  for(const c of todos)if(!!c.incluir!==clips.includes(c.id))b.actualizar(c.id,{incluir:clips.includes(c.id)});this.preguntar=false;
  return {p,b,elegidos:todos.filter(c=>clips.includes(c.id)).sort((a,b)=>(a.orden??0)-(b.orden??0))};}
 iniciar(d={}){return this.enTurno(async()=>{if(!this.listo())throw Error('OBS no está conectado.');const no=this.bloqueo();if(no)throw Error(no);
  const {p,b,elegidos}=this.elegir(d),videos=elegidos.flatMap(c=>fuentesClip(c).map(f=>({ruta:b.archivo(f.archivo),inicio:f.inicio||0,duracion:f.duracion||null,rotulo:c.rotulo||'Jugada'}))).filter(v=>fs.existsSync(v.ruta));
  if(!videos.length)throw Error('No encontré los videos de esas jugadas.');
  const esc=await this.escudos().catch(()=>({})),logo=n=>esc[normalizarEquipo(n)]||null,texto=s=>String(s||'').trim().slice(0,60);
  // proximos: la lista elegida (el primero es «A continuación»); proximo: un solo partido, como antes. anteriores: resultados.
  const hhmm=h=>{const m=/(\d{2}:\d{2})/.exec(String(h||'').slice(10));return m&&m[1]!=='99:99'?m[1]:null;},lista=Array.isArray(d.proximos)?d.proximos:d.proximo?[d.proximo]:[];
  const proximos=lista.filter(x=>texto(x?.local)&&texto(x?.visita)).slice(0,MAX_PROXIMOS).map(x=>({local:texto(x.local),visita:texto(x.visita),hora:hhmm(x.hora),logo_local:logo(x.local),logo_visita:logo(x.visita)}));
  const anteriores=(Array.isArray(d.anteriores)?d.anteriores:[]).filter(x=>texto(x?.local)&&texto(x?.visita)&&gol(x.goles_local)!==null&&gol(x.goles_visita)!==null).slice(0,MAX_ANTERIORES)
   .map(x=>({local:texto(x.local),visita:texto(x.visita),goles_local:gol(x.goles_local),goles_visita:gol(x.goles_visita),logo_local:logo(x.local),logo_visita:logo(x.visita)}));
  const prox=proximos[0]||null;
  const datos=await this.datos(p).catch(e=>{this.log('Resumen: '+e.message);return null;}),D={...datos,logo_local:datos?.logo_local||logo(p.equipo_local),logo_visitante:datos?.logo_visitante||logo(p.equipo_visitante)};
  const contenido=contenidoResumen(D,{modo:'final',estadisticas:buscarEstadisticas(b.dir,'final')?.datos,mvp:datos?.mvp||null,partido:p});
  const nuevo={vuelta:++this.vuelta,titulo:p.equipo_local+' vs '+p.equipo_visitante,videos,prox,proximos,anteriores,contenido};
  const antes=this.activo;this.activo=nuevo;// la página lee esto al abrirse
  try{await this.#escena();await this.pedir('SetCurrentProgramScene',{sceneName:ESCENA_RESUMEN});}catch(e){this.activo=antes;throw e;}
  this.clave=clave(this.partido());this.log(`Resumen al aire: ${elegidos.length} jugada(s)${prox?', a continuación '+prox.local+' vs '+prox.visita+(proximos.length>1?' y '+(proximos.length-1)+' más':''):''}${anteriores.length?', '+anteriores.length+' resultado(s) de la fecha':''}.`);return {ok:true};});}
 async #escena(){const p=this.pedir,sceneName=ESCENA_RESUMEN,inputName=FUENTE_RESUMEN;if(!(await p('GetSceneList')).scenes.some(s=>s.sceneName===sceneName))await p('CreateScene',{sceneName});
  // La dirección cambia en cada resumen: OBS abre siempre la página nueva. El sonido va por el mezclador de OBS.
  const inputSettings={url:this.url+'?v='+this.vuelta+'-'+this.ahora(),width:1920,height:1080,fps_custom:true,fps:60,shutdown:true,restart_when_active:true,reroute_audio:true,css:''},ya=(await p('GetInputList')).inputs.find(i=>i.inputName===inputName);
  if(ya&&ya.inputKind!=='browser_source')throw Error('La fuente '+inputName+' ya existe en OBS y no es de navegador.');
  if(!ya)await p('CreateInput',{sceneName,inputName,inputKind:'browser_source',inputSettings,sceneItemEnabled:true});else await p('SetInputSettings',{inputName,inputSettings,overlay:true});
  const items=async()=>(await p('GetSceneItemList',{sceneName})).sceneItems;let i=(await items()).find(i=>i.sourceName===inputName);if(!i){await p('CreateSceneItem',{sceneName,sourceName:inputName});i=(await items()).find(i=>i.sourceName===inputName);}
  const v=await p('GetVideoSettings');if(i.sceneItemEnabled===false)await p('SetSceneItemEnabled',{sceneName,sceneItemId:i.sceneItemId,sceneItemEnabled:true});
  await p('SetSceneItemTransform',{sceneName,sceneItemId:i.sceneItemId,sceneItemTransform:{alignment:5,boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:v.baseWidth,boundsHeight:v.baseHeight,positionX:0,positionY:0}});}
 // Con cada lectura del cronómetro: cuando un partido pasa a jugarse, el resumen deja el aire solo.
 paso(t){if(!t)return;const k=clave(t),cambio=k!==this.clave;this.clave=k;if(t.estado!=='corriendo'||!cambio)return;if(this.final&&id(this.final)!==id(t)){this.final=null;this.preguntar=false;}
  if(this.activo)return this.terminar('empezó '+(t.equipo_local||'?')+' vs '+(t.equipo_visitante||'?')).catch(e=>this.log('Resumen: '+e.message));}
 terminar(motivo='lo terminó el operador'){return this.enTurno(async()=>{if(!this.activo)return {ok:true};const {currentProgramSceneName:a}=await this.pedir('GetCurrentProgramScene');if(a===ESCENA_RESUMEN)await this.pedir('SetCurrentProgramScene',{sceneName:this.respaldo});this.activo=null;this.log('Resumen fuera del aire: '+motivo+'.');return {ok:true};});}
 // Si alguien saca otra cosa al aire (una cámara, otra escena), el resumen terminó.
 alCambiarEscena(n){if(this.activo&&!DE_PASO.includes(n)){const era=this.activo;this.enTurno(async()=>{if(this.activo!==era)return;const {currentProgramSceneName:a}=await this.pedir('GetCurrentProgramScene');if(!DE_PASO.includes(a)){this.activo=null;this.log('Resumen fuera del aire: se sacó «'+a+'».');}}).catch(()=>{});}}
 publico(){const a=this.activo;return a?{titulo:a.titulo,marcador:a.contenido.local.goles+' – '+a.contenido.visita.goles,local:a.contenido.local,visita:a.contenido.visita,segundos:ESTADISTICAS_S,prox:a.prox,proximos:a.proximos||[],anteriores:a.anteriores||[],videos:a.videos.map((v,i)=>({url:'/resumen-aire/video/'+a.vuelta+'/'+i,inicio:v.inicio,duracion:v.duracion,rotulo:v.rotulo}))}:null;}
}
export async function atenderResumen(q,r,{resumen,servirVideo}){const u=new URL(q.url,'http://127.0.0.1');if(u.pathname!=='/resumen-aire'&&!u.pathname.startsWith('/resumen-aire/'))return false;const ruta=u.pathname.slice(14),json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));},html=h=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});r.end(h);};
 try{if(q.method==='GET'){if(!ruta)html(fs.readFileSync(new URL('./resumen-aire.html',import.meta.url)));else if(ruta==='estado')json(resumen.estado());else if(ruta==='opciones')json(await resumen.opciones());else if(ruta==='datos')json(resumen.publico());else if(ruta.startsWith('miniatura/')){const b=resumen.biblioteca(resumen.actual());servirVideo(q,r,b.archivo(b.clip(ruta.slice(10)).miniatura));}
   else if(ruta==='estadisticas'&&resumen.activo)html(htmlResumen(resumen.activo.contenido,{duracion:ESTADISTICAS_S,web:true}));
   else{const m=/^video\/(\d+)\/(\d+)$/.exec(ruta),v=m&&resumen.activo?.vuelta===+m[1]&&resumen.activo.videos[+m[2]];if(v)servirVideo(q,r,v.ruta);else json({error:'Ruta desconocida.'},404);}return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1')return json({error:'Orden local no autorizada.'},403),true;
  let raw='';for await(const b of q){raw+=b;if(raw.length>20000)throw Error('Solicitud demasiado grande.');}const d=raw?JSON.parse(raw):{};
  if(ruta==='iniciar')json(await resumen.iniciar(d));else if(ruta==='elegir')json({ok:true,clips:resumen.elegir(d).elegidos.length});else if(ruta==='terminar')json(await resumen.terminar());else if(ruta==='omitir'){resumen.preguntar=false;json({ok:true});}else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}return true;}
