// Pestaña Director estilo OBS: pantalla «Preparar» y pantalla «Al aire», escenas, fuentes, audio, transición y transmisión.
// NO usa el modo estudio de OBS a propósito: con él, OBS pone al aire una COPIA de la escena y los cortes de cámara dentro de
// «Partido», el VAR y las repeticiones (que editan la escena en vivo) dejarían de verse. Aquí se prepara en el Director y
// «Sacar al aire» cambia la escena de programa, igual que siempre.
import {execFile,spawn} from 'node:child_process';import fs from 'node:fs';import {dirname,resolve} from 'node:path';
import {ObsCliente} from './obs-cliente.mjs';
export const MEDIDORES=1<<16;// InputVolumeMeters (obs-websocket 5): sólo llega si se pide, ~20 veces por segundo
const aDb=m=>m>0?Math.max(-60,Math.min(0,20*Math.log10(m))):-60;
const numero=(v,a,b,que)=>{const n=Number(v);if(v===null||v===''||!Number.isFinite(n)||n<a||n>b)throw Error(que+' inválido.');return n;};
export class EstudioOBS{
 // bloqueo(): texto si ahora no se puede cambiar lo que está al aire (VAR, repetición o highlight en curso).
 // cortar(id): corte de cámara del Director; devuelve {escena}. escenaPartido: escena que contiene las cámaras y el marcador.
 constructor({pedir,conectado=()=>true,bloqueo=()=>null,despejar=async()=>{},extra=()=>({}),cortar,escenaPartido=null,medidor=null,log=()=>{},ahora=Date.now,cada=120}){Object.assign(this,{despejar,extra,pedir,conectado,bloqueo,cortar,escenaPartido,medidor,log,ahora,cada});this.fotos=new Map();this.sinAudio=new Set();this.niveles=new Map();this.turno=Promise.resolve();}
 exigir(){if(!this.conectado())throw Error('OBS no está conectado. Pulsa «Abrir OBS».');}
 // Escenas que se están viendo: la de programa y las anidadas visibles (p. ej. «Partido» → «Cámara 1»).
 async visibles(programa){const vistas=new Set();const ir=async n=>{if(!n||vistas.has(n)||vistas.size>30)return;vistas.add(n);const {sceneItems}=await this.pedir('GetSceneItemList',{sceneName:n});for(const i of sceneItems)if(i.sceneItemEnabled&&i.sourceType==='OBS_SOURCE_TYPE_SCENE'&&!i.isGroup)await ir(i.sourceName);};await ir(programa);return [...vistas];}
 async audio(){const {inputs}=await this.pedir('GetInputList'),r=[];
  for(const {inputName} of inputs){if(this.sinAudio.has(inputName))continue;
   try{const [m,v]=await Promise.all([this.pedir('GetInputMute',{inputName}),this.pedir('GetInputVolume',{inputName})]);r.push({nombre:inputName,mudo:!!m.inputMuted,db:Math.round(Math.max(-60,v.inputVolumeDb)*10)/10});}
   catch(e){if(e.code===604)this.sinAudio.add(inputName);}}// 604: esa fuente no tiene sonido (texto, navegador sin audio…)
  return r;}
 async estado(escena=null){if(!this.conectado())return {conectado:false};
  const l=await this.pedir('GetSceneList'),programa=l.currentProgramSceneName,escenas=[...l.scenes].sort((a,b)=>b.sceneIndex-a.sceneIndex).map(s=>s.sceneName);
  const [s,t,alAire,audio]=await Promise.all([this.pedir('GetStreamStatus'),this.pedir('GetSceneTransitionList').catch(()=>null),this.visibles(programa),this.audio()]);
  let fuentes=null;if(escena&&escenas.includes(escena))fuentes=[...(await this.pedir('GetSceneItemList',{sceneName:escena})).sceneItems].sort((a,b)=>b.sceneItemIndex-a.sceneItemIndex).map(i=>({id:i.sceneItemId,nombre:i.sourceName,visible:!!i.sceneItemEnabled}));
  return {conectado:true,programa,escenas,alAire,fuentes,audio,bloqueo:this.bloqueo()||null,...this.extra(),
   transicion:t?{actual:t.currentSceneTransitionName,lista:t.transitions.map(x=>x.transitionName),duracion:t.transitions.find(x=>x.transitionName===t.currentSceneTransitionName)?.transitionFixed?null:await this.pedir('GetCurrentSceneTransition').then(x=>x.transitionDuration??null,()=>null)}:null,
   transmision:{activa:!!s.outputActive,reconectando:!!s.outputReconnecting,tiempo:String(s.outputTimecode||'').split('.')[0]||null,perdidos:s.outputSkippedFrames||0,total:s.outputTotalFrames||0}};}
 // Foto de una escena (sin nombre: la que está al aire). Varias ventanas comparten la misma foto y nunca hay dos a la vez.
 async imagen(escena=null,ancho=800){this.exigir();const nombre=escena||(await this.pedir('GetCurrentProgramScene')).currentProgramSceneName;if(!escena)this.enFoto=nombre;const k=nombre+'|'+ancho,f=this.fotos.get(k);
  if(f&&(f.pendiente||this.ahora()-f.t<this.cada))return f.promesa;
  const n={t:this.ahora(),pendiente:true};n.promesa=this.pedir('GetSourceScreenshot',{sourceName:nombre,imageFormat:'jpg',imageWidth:ancho,imageCompressionQuality:65}).then(r=>Buffer.from(r.imageData.split(',').pop(),'base64')).finally(()=>{n.pendiente=false;n.t=this.ahora();});
  this.fotos.set(k,n);if(this.fotos.size>12)this.fotos.delete(this.fotos.keys().next().value);return n.promesa;}
 enTurno(f){const p=this.turno.then(f);this.turno=p.catch(()=>{});return p;}
 async aplicar(escena,cambios){if(!Array.isArray(cambios)||cambios.length>100)throw Error('Cambios inválidos.');const {sceneItems}=await this.pedir('GetSceneItemList',{sceneName:escena});
  for(const c of cambios)if(typeof c?.visible!=='boolean'||!sceneItems.some(i=>i.sceneItemId===c.id))throw Error('Una fuente de «'+escena+'» cambió en OBS. Vuelve a prepararla.');
  // primero lo que aparece y después lo que se esconde: no queda un cuadro negro
  for(const c of [...cambios].sort((a,b)=>b.visible-a.visible))await this.pedir('SetSceneItemEnabled',{sceneName:escena,sceneItemId:c.id,sceneItemEnabled:c.visible});}
 // Sacar al aire una cámara ({camara}) o una escena ({escena}), con los cambios de fuentes que estaban esperando.
 aire({camara=null,escena=null,cambios=[]}={}){return this.enTurno(async()=>{this.exigir();const b=this.bloqueo();if(b)throw Error(b);
  let destino=escena;if(camara)escena=(await this.cortar(camara)).escena;else if(!escena)throw Error('Elige qué sacar al aire.');
  if(cambios.length)await this.aplicar(escena,cambios);
  await this.despejar();// una repetición, el highlight o el resumen dejan el aire al instante
  // La cámara se corta DENTRO de «Partido»: si al aire había otra escena, hay que volver a «Partido» para que se vea.
  if(camara)destino=this.escenaPartido||escena;
  const {currentProgramSceneName:antes}=await this.pedir('GetCurrentProgramScene');if(antes!==destino)await this.pedir('SetCurrentProgramScene',{sceneName:destino});
  this.log('Al aire: '+(camara?escena+(destino!==escena?' (en '+destino+')':''):destino));return {ok:true,antes,programa:destino};});}
 // Cortar lo que esté tapando el partido y mostrar lo que pasa ahora.
 volver(){return this.enTurno(async()=>{this.exigir();await this.despejar();this.log('Vuelta al vivo desde el Director.');return {ok:true};});}
 // Mostrar u ocultar una fuente de una escena que se está preparando. Si esa escena se ve al aire, se rechaza: va con «Sacar al aire».
 fuente({escena,id,visible}={}){return this.enTurno(async()=>{this.exigir();const {currentProgramSceneName:p}=await this.pedir('GetCurrentProgramScene');if((await this.visibles(p)).includes(escena))throw Error('«'+escena+'» está al aire: el cambio se aplica con «Sacar al aire».');await this.aplicar(escena,[{id,visible}]);return {ok:true};});}
 async sonido({nombre,mudo,db}={}){this.exigir();if(typeof nombre!=='string'||!nombre)throw Error('Falta la fuente de audio.');if(mudo!==undefined)await this.pedir('SetInputMute',{inputName:nombre,inputMuted:!!mudo});if(db!==undefined)await this.pedir('SetInputVolume',{inputName:nombre,inputVolumeDb:numero(db,-60,0,'Volumen')<=-60?-100:Number(db)});return {ok:true};}
 async transicion({nombre,duracion}={}){this.exigir();if(nombre!==undefined)await this.pedir('SetCurrentSceneTransition',{transitionName:String(nombre)});if(duracion!==undefined)await this.pedir('SetCurrentSceneTransitionDuration',{transitionDuration:Math.round(numero(duracion,50,5000,'Tiempo de transición'))});return {ok:true};}
 // La orden lleva confirmado:true desde la pantalla: empezar o cortar la transmisión es público.
 async transmitir({activa,confirmado}={}){this.exigir();if(typeof activa!=='boolean'||confirmado!==true)throw Error('Confirma la transmisión.');const s=await this.pedir('GetStreamStatus');if(!!s.outputActive===activa)return {ok:true,existente:true};await this.pedir(activa?'StartStream':'StopStream');this.log(activa?'Transmisión iniciada desde el Director.':'Transmisión detenida desde el Director.');return {ok:true};}
 // Niveles de audio: conexión aparte que sólo vive mientras alguien mira el mezclador.
 medir(){if(!this.medidor||!this.conectado())return {};clearTimeout(this.apagar);this.apagar=setTimeout(()=>{this.escucha?.cerrar();this.escucha=null;this.niveles.clear();},6000);this.apagar.unref?.();
  if(!this.escucha){const c=this.escucha=this.medidor();c.on('InputVolumeMeters',d=>{this.niveles=new Map((d.inputs||[]).map(i=>[i.inputName,Math.round(aDb(Math.max(0,...(i.inputLevelsMul||[]).map(x=>x[1]??0))))]));});c.conectar().catch(()=>{});}
  return Object.fromEntries(this.niveles);}
 cerrar(){clearTimeout(this.apagar);this.escucha?.cerrar();this.escucha=null;}
}
export const medidorOBS=WebSocketImpl=>()=>new ObsCliente({WebSocketImpl,eventos:MEDIDORES});
// Abre OBS (o lo trae al frente si ya está abierto).
export function abrirOBS({plataforma=process.platform,ejecutar=execFile,lanzar=spawn,existe=fs.existsSync,env=process.env}={}){return new Promise((ok,fallo)=>{
 if(plataforma==='darwin')return ejecutar('open',['-a','OBS'],e=>e?fallo(Error('No encontré OBS en Aplicaciones.')):ok({ok:true}));
 if(plataforma!=='win32')return fallo(Error('Abre OBS a mano en este sistema.'));
 const exe=[env.CERRITOS_OBS,...[env.ProgramFiles,env.ProgramW6432,env['ProgramFiles(x86)']].filter(Boolean).map(d=>resolve(d,'obs-studio/bin/64bit/obs64.exe'))].filter(Boolean).find(f=>existe(f));
 if(!exe)return fallo(Error('No encontré OBS en Archivos de programa. Ábrelo a mano.'));
 // obs64.exe necesita su propia carpeta como carpeta de trabajo; si no, no encuentra sus idiomas y no abre.
 const p=lanzar(exe,[],{cwd:dirname(exe),detached:true,stdio:'ignore'});p.once('error',e=>fallo(Error('No se pudo abrir OBS: '+e.message)));p.once('spawn',()=>{p.unref();ok({ok:true});});});}
export async function atenderEstudio(q,r,{estudio,abrir=abrirOBS}){const u=new URL(q.url,'http://127.0.0.1');if(!u.pathname.startsWith('/estudio/'))return false;const ruta=u.pathname.slice(9),json=(d,c=200)=>{r.writeHead(c,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(d));};
 try{if(q.method==='GET'){const escena=u.searchParams.get('escena')||null;
   if(ruta==='estado')json(await estudio.estado(escena));else if(ruta==='niveles')json(estudio.medir());
   else if(ruta==='imagen'){const b=await estudio.imagen(escena);r.writeHead(200,{'Content-Type':'image/jpeg','Content-Length':b.length,'Cache-Control':'no-store',...(escena?{}:{'X-Escena':encodeURIComponent(estudio.enFoto||'')})});r.end(b);}
   else json({error:'Ruta desconocida.'},404);return true;}
  if(q.method!=='POST'||q.headers['x-cerritos']!=='1')return json({error:'Orden local no autorizada.'},403),true;
  let raw='';for await(const b of q){raw+=b;if(raw.length>20000)throw Error('Solicitud demasiado grande.');}const d=raw?JSON.parse(raw):{};
  const f={aire:()=>estudio.aire(d),volver:()=>estudio.volver(),fuente:()=>estudio.fuente(d),sonido:()=>estudio.sonido(d),transicion:()=>estudio.transicion(d),transmitir:()=>estudio.transmitir(d),'abrir-obs':()=>abrir()};
  if(Object.hasOwn(f,ruta))json(await f[ruta]());else json({error:'Ruta desconocida.'},404);
 }catch(e){json({error:e.message},400);}return true;}
