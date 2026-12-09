import {obsPedir} from './var.mjs';
const pedir=async(t,d)=>{const [r]=await obsPedir([[t,d]]);if(!r.ok)throw Error(r.error);return r.datos;};
export class RepeticionOBS {
 // marcoUrl: página con los marcos «En vivo» y «Repetición» (repeticion-marco.html); sin ella va el rótulo simple de texto.
 constructor({pedirFn=pedir,fuenteVivo=()=>null,marcoUrl=null,gracia=4000}={}){this.gracia=gracia;this.pedir=pedirFn;this.marcoUrl=marcoUrl;this.fuenteVivo=fuenteVivo;this.anterior=null;this.escena='Repeticion';}
 async mostrar({archivo,rotulo,diseno='A',velocidad=1}){
  if(![0.5,1].includes(velocidad))throw Error('Velocidad de repetición inválida.');
  if(this.anterior)await this.volver();
  this.anterior=(await this.pedir('GetCurrentProgramScene')).currentProgramSceneName;
  if(this.anterior===this.escena){this.anterior=null;throw Error('Elige una cámara en OBS antes de emitir otra repetición.');}
  const escenas=await this.pedir('GetSceneList');if(!escenas.scenes.some(s=>s.sceneName===this.escena))await this.pedir('CreateScene',{sceneName:this.escena});
  const sceneName=this.escena,media='Cerritos Repeticion',texto=this.marcoUrl?'Cerritos Marco Repeticion':'Cerritos Rotulo',inputs=(await this.pedir('GetInputList')).inputs;
  const configurar=async(inputName,inputKind,inputSettings)=>{if(inputs.some(i=>i.inputName===inputName))await this.pedir('SetInputSettings',{inputName,inputSettings,overlay:true});else await this.pedir('CreateInput',{sceneName,inputName,inputKind,inputSettings,sceneItemEnabled:true});};
  await configurar(media,'ffmpeg_source',{is_local_file:true,local_file:archivo,looping:false,restart_on_activate:true,clear_on_media_end:false,speed_percent:velocidad*100});
  const v=await this.pedir('GetVideoSettings'),kinds=this.marcoUrl?null:(await this.pedir('GetInputKindList')).inputKinds;if(this.marcoUrl)await configurar(texto,'browser_source',{url:this.marcoUrl+'?'+new URLSearchParams({diseno,rotulo:rotulo??'Jugada'}),width:1920,height:1080,shutdown:false,restart_when_active:false,reroute_audio:false,css:''});else await configurar(texto,kinds.includes('text_gdiplus_v2')?'text_gdiplus_v2':'text_ft2_source_v2',{text:rotulo??'Jugada',font:{face:'Arial',size:42,style:'Bold'},color:0xFF18B6F7,outline:true});
  // Usar la entrada visible del vivo, con navegador activo incluso fuera de su escena.
  const vivoItems=(await this.pedir('GetSceneItemList',{sceneName:this.anterior})).sceneItems;
  const fuente=vivoItems.filter(i=>i.sceneItemEnabled!==false&&![media,texto].includes(i.sourceName)).find(i=>inputs.some(k=>k.inputName===i.sourceName&&['browser_source','av_capture_input','dshow_input','ffmpeg_source'].includes(k.inputKind)));
  const vivo=this.fuenteVivo(this.anterior)||fuente?.sourceName||this.anterior;
  if(inputs.find(i=>i.inputName===vivo)?.inputKind==='browser_source')await this.pedir('SetInputSettings',{inputName:vivo,inputSettings:{shutdown:false,restart_when_active:false},overlay:true});
  let items=(await this.pedir('GetSceneItemList',{sceneName})).sceneItems;
  for(const sourceName of [media,texto,vivo])if(!items.some(i=>i.sourceName===sourceName))await this.pedir('CreateSceneItem',{sceneName,sourceName});
  items=(await this.pedir('GetSceneItemList',{sceneName})).sceneItems;const {baseWidth:W,baseHeight:H}=v;
  for(const i of items)await this.pedir('SetSceneItemEnabled',{sceneName,sceneItemId:i.sceneItemId,sceneItemEnabled:[media,texto,vivo].includes(i.sourceName)});
  const capas=[[media,diseno==='A'],[vivo,diseno!=='A']].sort((a,b)=>Number(b[1])-Number(a[1]));
  for(const [sourceName,grande] of capas){const id=items.find(i=>i.sourceName===sourceName).sceneItemId;await this.pedir('SetSceneItemTransform',{sceneName,sceneItemId:id,sceneItemTransform:{alignment:5,boundsAlignment:0,rotation:0,scaleX:1,scaleY:1,cropLeft:0,cropRight:0,cropTop:0,cropBottom:0,boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:grande?W:W*.3,boundsHeight:grande?H:H*.3,positionX:grande?0:W*.6875,positionY:grande?0:H*.67}});}
  // Aplicar índices después de ambos transforms: mover la capa grande primero.
  for(const [i,[sourceName]] of capas.entries())await this.pedir('SetSceneItemIndex',{sceneName,sceneItemId:items.find(k=>k.sourceName===sourceName).sceneItemId,sceneItemIndex:items.length-3+i});
  const tid=items.find(i=>i.sourceName===texto).sceneItemId;await this.pedir('SetSceneItemTransform',{sceneName,sceneItemId:tid,sceneItemTransform:this.marcoUrl?{alignment:5,boundsType:'OBS_BOUNDS_STRETCH',boundsWidth:W,boundsHeight:H,positionX:0,positionY:0}:{positionX:35,positionY:H-95}});await this.pedir('SetSceneItemIndex',{sceneName,sceneItemId:tid,sceneItemIndex:items.length-1});
  await this.pedir('SetCurrentProgramScene',{sceneName});await this.pedir('TriggerMediaInputAction',{inputName:media,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'});
 }
 // OBS sigue informando «terminado» del clip anterior un instante después de partir: sólo vale cuando ya se vio correr (o a los 4 s).
 async esperar(clip,signal){const desde=Date.now();let corrio=false;const fin=desde+(((clip.duracion||15)+(clip.lenta?Math.min(5,clip.duracion||15):0))/(clip.velocidad===0.5?0.5:1)+4)*1000;
  while(!signal.aborted&&Date.now()<fin){const d=await this.pedir('GetMediaInputStatus',{inputName:'Cerritos Repeticion'});if(d.mediaState==='OBS_MEDIA_STATE_ERROR')throw Error('OBS no pudo reproducir el clip. Sigue guardado para reintentar.');if(d.mediaState==='OBS_MEDIA_STATE_PLAYING')corrio=true;else if(['OBS_MEDIA_STATE_ENDED','OBS_MEDIA_STATE_STOPPED'].includes(d.mediaState)&&(corrio||Date.now()-desde>this.gracia))return;await new Promise(r=>{const t=setTimeout(fin,200);function fin(){clearTimeout(t);signal.removeEventListener('abort',fin);r();}signal.addEventListener('abort',fin);});}
 }
 // Windows no deja borrar un archivo abierto: OBS deja tomado el último video repetido (clear_on_media_end:false).
 // Antes de borrar un clip, si la repetición tiene abierto uno de sus archivos, se le quita.
 async soltar(rutas){const norma=r=>String(r||'').replace(/\\/g,'/').toLowerCase(),lista=new Set(rutas.map(norma));let s;try{s=(await this.pedir('GetInputSettings',{inputName:'Cerritos Repeticion'})).inputSettings;}catch{return false;}
  if(!lista.has(norma(s?.local_file)))return false;await this.pedir('SetInputSettings',{inputName:'Cerritos Repeticion',inputSettings:{local_file:''},overlay:true});return true;}
 async volver(){if(this.anterior){await this.pedir('SetCurrentProgramScene',{sceneName:this.anterior});this.anterior=null;}}
}
