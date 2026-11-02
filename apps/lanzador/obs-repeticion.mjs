import {obsPedir} from './var.mjs';
const pedir=async(t,d)=>{const [r]=await obsPedir([[t,d]]);if(!r.ok)throw Error(r.error);return r.datos;};
export class RepeticionOBS {
 constructor({pedirFn=pedir}={}){this.pedir=pedirFn;this.anterior=null;this.escena='Repeticion';}
 async mostrar({archivo,rotulo,diseno='A'}){
  if(this.anterior)await this.volver();
  this.anterior=(await this.pedir('GetCurrentProgramScene')).currentProgramSceneName;
  if(this.anterior===this.escena){this.anterior=null;throw Error('Elige una cámara en OBS antes de emitir otra repetición.');}
  const escenas=await this.pedir('GetSceneList');if(!escenas.scenes.some(s=>s.sceneName===this.escena))await this.pedir('CreateScene',{sceneName:this.escena});
  const sceneName=this.escena,media='Cerritos Repeticion',texto='Cerritos Rotulo',inputs=(await this.pedir('GetInputList')).inputs;
  const configurar=async(inputName,inputKind,inputSettings)=>{if(inputs.some(i=>i.inputName===inputName))await this.pedir('SetInputSettings',{inputName,inputSettings,overlay:true});else await this.pedir('CreateInput',{sceneName,inputName,inputKind,inputSettings,sceneItemEnabled:true});};
  await configurar(media,'ffmpeg_source',{is_local_file:true,local_file:archivo,looping:false,restart_on_activate:true,clear_on_media_end:false});
  const kinds=(await this.pedir('GetInputKindList')).inputKinds;await configurar(texto,kinds.includes('text_gdiplus_v2')?'text_gdiplus_v2':'text_ft2_source_v2',{text:rotulo??'Jugada',font:{face:'Arial',size:42,style:'Bold'},color:0xFF18B6F7,outline:true});
  let items=(await this.pedir('GetSceneItemList',{sceneName})).sceneItems;
  for(const sourceName of [media,texto,this.anterior])if(!items.some(i=>i.sourceName===sourceName))await this.pedir('CreateSceneItem',{sceneName,sourceName});
  items=(await this.pedir('GetSceneItemList',{sceneName})).sceneItems;const {baseWidth:W,baseHeight:H}=await this.pedir('GetVideoSettings');
  for(const i of items)await this.pedir('SetSceneItemEnabled',{sceneName,sceneItemId:i.sceneItemId,sceneItemEnabled:[media,texto,this.anterior].includes(i.sourceName)});
  for(const [sourceName,grande] of [[media,diseno==='A'],[this.anterior,diseno!=='A']]){const id=items.find(i=>i.sourceName===sourceName).sceneItemId;await this.pedir('SetSceneItemTransform',{sceneName,sceneItemId:id,sceneItemTransform:{boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:grande?W:W*.28,boundsHeight:grande?H:H*.28,positionX:grande?0:W*.7,positionY:grande?0:H*.68}});await this.pedir('SetSceneItemIndex',{sceneName,sceneItemId:id,sceneItemIndex:grande?0:1});}
  const tid=items.find(i=>i.sourceName===texto).sceneItemId;await this.pedir('SetSceneItemTransform',{sceneName,sceneItemId:tid,sceneItemTransform:{positionX:35,positionY:H-95}});await this.pedir('SetSceneItemIndex',{sceneName,sceneItemId:tid,sceneItemIndex:items.length-1});
  await this.pedir('SetCurrentProgramScene',{sceneName});await this.pedir('TriggerMediaInputAction',{inputName:media,mediaAction:'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART'});
 }
 async esperar(clip,signal){const fin=Date.now()+((clip.duracion||15)+(clip.lenta?Math.min(5,clip.duracion||15):0)+4)*1000;
  while(!signal.aborted&&Date.now()<fin){const d=await this.pedir('GetMediaInputStatus',{inputName:'Cerritos Repeticion'});if(d.mediaState==='OBS_MEDIA_STATE_ERROR')throw Error('OBS no pudo reproducir el clip. Sigue guardado para reintentar.');if(['OBS_MEDIA_STATE_ENDED','OBS_MEDIA_STATE_STOPPED'].includes(d.mediaState))return;await new Promise(r=>setTimeout(r,300));}
 }
 async volver(){if(this.anterior){await this.pedir('SetCurrentProgramScene',{sceneName:this.anterior});this.anterior=null;}}
}
