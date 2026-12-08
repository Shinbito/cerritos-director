// Cartel «Revisión de VAR · Cerritos PRO» al aire, y «Transmitir el análisis»: dentro del mismo recuadro el público ve lo que
// se revisa en la ventana del VAR (cámara, pausa, cuadro a cuadro, velocidad y zoom). OBS no captura la pantalla: una fuente
// de navegador propia (var-aire.html) reproduce el mismo clip y sigue a la ventana.
// La escena lleva DEBAJO lo que estaba al aire: al entrar se ve igual y el efecto pasa por encima; al salir, al revés.
import fs from 'node:fs';
import {ESCENA_REVISION} from './obs-grabacion.mjs';
export {ESCENA_REVISION};export const FUENTE_REVISION='Cerritos Revisión VAR',SALIDA_MS=750;
const n=(v,a,b,d)=>Number.isFinite(+v)?Math.max(a,Math.min(b,+v)):d;
export class VarAire{
 // vigente(): hay un VAR en curso. clip(): su clip guardado (o null). silencio: si la ventana deja de responder este tiempo
 // mientras se transmite el análisis, se vuelve al cartel.
 constructor({pedir,listo=()=>true,vigente=()=>true,clip,url,respaldo='Partido',log=()=>{},ahora=Date.now,silencio=75000,salida=SALIDA_MS}){Object.assign(this,{pedir,listo,vigente,clip,url,respaldo,log,ahora,silencio,salida});this.modo='nada';this.antes=null;this.vista=null;this.oyentes=new Set();this.turno=Promise.resolve();}
 get activo(){return this.modo!=='nada';}get analisis(){return this.modo==='analisis';}
 get mensaje(){return {modo:this.modo,vista:this.modo==='analisis'?this.vista:null};}
 avisar(m=this.mensaje){for(const f of this.oyentes)f(m);}
 enTurno(f){const p=this.turno.then(f);this.turno=p.catch(()=>{});return p;}
 poner(d={}){const c=this.clip();if(!c)throw Error('No hay un VAR en revisión.');const archivos=[c.archivo,...(c.archivos||[]).map(a=>a.archivo)];if(!archivos.includes(d.archivo))throw Error('Ese video no es del VAR en revisión.');
  this.vista={archivo:d.archivo,t:n(d.t,0,3600,0),pausa:!!d.pausa,vel:n(d.vel,.1,4,1),z:n(d.z,1,8,1),x:n(d.x,-800,800,0),y:n(d.y,-800,800,0),ts:this.ahora()};if(this.analisis){this.avisar();this.vigilar();}return {ok:true,activo:this.analisis};}
 vigilar(){clearTimeout(this.reloj);if(!this.analisis)return;this.reloj=setTimeout(()=>{this.log('VAR: la ventana de revisión dejó de responder; queda el cartel al aire.');this.dejar().catch(e=>this.log('VAR: '+e.message));},this.silencio);this.reloj.unref?.();}
 async #escena(){const p=this.pedir,sceneName=ESCENA_REVISION,inputName=FUENTE_REVISION,l=await p('GetSceneList'),programa=l.currentProgramSceneName,antes=programa===sceneName?this.respaldo:programa;
  if(!l.scenes.some(s=>s.sceneName===sceneName))await p('CreateScene',{sceneName});
  const inputSettings={url:this.url,width:1920,height:1080,fps_custom:true,fps:60,shutdown:true,restart_when_active:true,reroute_audio:false,css:''},ya=(await p('GetInputList')).inputs.find(i=>i.inputName===inputName);
  if(ya&&ya.inputKind!=='browser_source')throw Error('La fuente '+inputName+' ya existe en OBS y no es de navegador.');
  if(!ya)await p('CreateInput',{sceneName,inputName,inputKind:'browser_source',inputSettings,sceneItemEnabled:true});else await p('SetInputSettings',{inputName,inputSettings,overlay:true});
  const items=async()=>(await p('GetSceneItemList',{sceneName})).sceneItems;let l2=await items();
  if(!l2.some(i=>i.sourceName===inputName))await p('CreateSceneItem',{sceneName,sourceName:inputName});
  // Sin fondo el cartel sale igual, sobre negro (p. ej. si esa escena ya contiene a ésta).
  if(!l2.some(i=>i.sourceName===antes))await p('CreateSceneItem',{sceneName,sourceName:antes}).catch(e=>this.log('VAR: el cartel va sin fondo ('+e.message+').'));
  l2=await items();const v=await p('GetVideoSettings');
  for(const i of l2){const sirve=[inputName,antes].includes(i.sourceName);if(!!i.sceneItemEnabled!==sirve)await p('SetSceneItemEnabled',{sceneName,sceneItemId:i.sceneItemId,sceneItemEnabled:sirve});
   if(sirve)await p('SetSceneItemTransform',{sceneName,sceneItemId:i.sceneItemId,sceneItemTransform:{alignment:5,boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:v.baseWidth,boundsHeight:v.baseHeight,positionX:0,positionY:0}});}
  await p('SetSceneItemIndex',{sceneName,sceneItemId:l2.find(i=>i.sourceName===inputName).sceneItemId,sceneItemIndex:l2.length-1});return antes;}
 async #entrar(modo){if(!this.listo())throw Error('OBS no está conectado.');if(this.activo){this.modo=modo;this.avisar();return;}
  const antes=await this.#escena();if(!this.vigente())throw Error('El VAR ya terminó.');// pudo cerrarse mientras se preparaba
  this.antes=antes;this.modo=modo;try{await this.pedir('SetCurrentProgramScene',{sceneName:ESCENA_REVISION});}catch(e){this.modo='nada';this.antes=null;throw e;}this.avisar();}
 cartel(){return this.enTurno(async()=>{if(!this.activo){await this.#entrar('cartel');this.log('VAR: cartel de revisión al aire.');}return {ok:true};});}
 iniciar(d){return this.enTurno(async()=>{this.poner(d);if(!this.analisis){await this.#entrar('analisis');this.log('VAR: el análisis se está transmitiendo.');}this.vigilar();return {ok:true,activo:true};});}
 // Deja de mostrar el análisis: queda el cartel hasta que se resuelva el VAR.
 dejar(){return this.enTurno(async()=>{clearTimeout(this.reloj);if(this.analisis){this.modo='cartel';this.avisar();this.log('VAR: el análisis dejó de transmitirse; queda el cartel.');}return {ok:true,activo:false};});}
 // Fin del VAR: el efecto de salida descubre el partido y recién ahí se cambia la escena. Si alguien ya la cambió en OBS, se respeta.
 terminar({rapido=false}={}){return this.enTurno(async()=>{clearTimeout(this.reloj);if(!this.activo)return {ok:true,activo:false};const {currentProgramSceneName:p}=await this.pedir('GetCurrentProgramScene');
  if(p===ESCENA_REVISION){if(!rapido){this.avisar({modo:'salida',vista:null});await new Promise(r=>setTimeout(r,this.salida));}await this.pedir('SetCurrentProgramScene',{sceneName:this.antes||this.respaldo});}
  this.modo='nada';this.antes=null;this.vista=null;return {ok:true,activo:false};});}
}
export async function atenderVarAire(q,r,{aire}){const u=new URL(q.url,'http://127.0.0.1');if(u.pathname!=='/var-aire'&&!u.pathname.startsWith('/var-aire/'))return false;const ruta=u.pathname.slice(10),json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{if(q.method==='GET'){if(!ruta){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});r.end(fs.readFileSync(new URL('./var-aire.html',import.meta.url)));}
   else if(ruta==='logo.png'){r.writeHead(200,{'Content-Type':'image/png','Cache-Control':'max-age=3600'});r.end(fs.readFileSync(new URL('./animaciones/logo-liga-cerritos.png',import.meta.url)));}
   else if(ruta==='eventos'){r.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});const f=v=>r.write('data: '+JSON.stringify(v)+'\n\n');r.write(': listo\n\n');f(aire.mensaje);aire.oyentes.add(f);r.on('close',()=>aire.oyentes.delete(f));}
   else json({error:'Ruta desconocida.'},404);return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1')return json({error:'Orden local no autorizada.'},403),true;
  let raw='';for await(const b of q){raw+=b;if(raw.length>4000)throw Error('Solicitud demasiado grande.');}const d=raw?JSON.parse(raw):{};
  if(ruta==='vista')json(aire.poner(d));else if(ruta==='iniciar')json(await aire.iniciar(d));else if(ruta==='terminar')json(await aire.dejar());else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}return true;}
