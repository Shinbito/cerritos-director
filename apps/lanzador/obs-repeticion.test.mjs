import test from 'node:test';import assert from 'node:assert/strict';import {RepeticionOBS} from './obs-repeticion.mjs';
test('OBS repetición: diseños A/B, restaura escena, reutiliza fuentes y termina automáticamente',async()=>{
 const calls=[],inputs=[],items=[],escenas=[{sceneName:'Cancha'}];let actual='Cancha';
 const obs=new RepeticionOBS({gracia:0,pedirFn:async(t,d={})=>{calls.push({t,d});
  if(t==='GetCurrentProgramScene')return {currentProgramSceneName:actual};if(t==='GetSceneList')return {scenes:escenas};if(t==='CreateScene')escenas.push({sceneName:d.sceneName});
  if(t==='GetInputList')return {inputs:[...inputs]};if(t==='CreateInput'){inputs.push({inputName:d.inputName,inputKind:d.inputKind});items.push({sourceName:d.inputName,sceneItemId:items.length+1});}
  if(t==='GetInputKindList')return {inputKinds:['text_gdiplus_v2']};if(t==='GetSceneItemList')return {sceneItems:items};if(t==='CreateSceneItem')items.push({sourceName:d.sourceName,sceneItemId:items.length+1});
  if(t==='GetVideoSettings')return {baseWidth:1920,baseHeight:1080};if(t==='SetCurrentProgramScene')actual=d.sceneName;if(t==='GetMediaInputStatus')return {mediaState:'OBS_MEDIA_STATE_ENDED'};return {};
 }});
 for(const diseno of ['A','B']){const desde=calls.length;await obs.mostrar({archivo:'clip.mp4',rotulo:'GOL de Ana',diseno});assert.equal(actual,'Repeticion');
  const transforms=calls.slice(desde).filter(c=>c.t==='SetSceneItemTransform'),id=items.find(i=>i.sourceName==='Cerritos Repeticion').sceneItemId;
  assert.equal(transforms.find(c=>c.d.sceneItemId===id).d.sceneItemTransform.boundsWidth,diseno==='A'?1920:1920*.3);
  await obs.esperar({duracion:1},new AbortController().signal);await obs.volver();assert.equal(actual,'Cancha');
 }
 assert.equal(calls.filter(c=>c.t==='CreateInput').length,2);assert.equal(calls.filter(c=>c.t==='CreateScene').length,1);
});
