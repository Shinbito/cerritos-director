// prepararCamara apaga en la escena otras fuentes que muestran la misma cámara (p. ej. tras renombrar la fuente).
import test from 'node:test';
import assert from 'node:assert/strict';
import {prepararCamara,mismaCamara} from './camaras.mjs';
function obsFalso(items,ajustes){const calls=[];return {calls,pedir:async(t,d)=>{calls.push([t,d]);
 if(t==='GetSceneList')return {scenes:[{sceneName:'Cámara 2'}]};if(t==='GetInputList')return {inputs:[{inputName:'IPhone Nativo',inputKind:'browser_source'}]};
 if(t==='GetSceneItemList')return {sceneItems:items};if(t==='GetInputSettings')return {inputSettings:ajustes[d.inputName]||{}};
 if(t==='GetVideoSettings')return {baseWidth:1920,baseHeight:1080};return {};}};}
test('apaga la fuente vieja del mismo puerto y deja las demás',async()=>{
 const items=[{sourceName:'IPhone 2',inputKind:'ffmpeg_source',sceneItemId:1,sceneItemEnabled:true},{sourceName:'mic',inputKind:'coreaudio_input_capture',sceneItemId:2,sceneItemEnabled:true},
  {sourceName:'Marcador',inputKind:'browser_source',sceneItemId:3,sceneItemEnabled:true},{sourceName:'IPhone Nativo',inputKind:'browser_source',sceneItemId:4,sceneItemEnabled:true},
  {sourceName:'Otra cámara',inputKind:'browser_source',sceneItemId:5,sceneItemEnabled:true}];
 const o=obsFalso(items,{'IPhone 2':{input:'http://127.0.0.1:8091/stream.mjpg'},'Marcador':{url:'https://ligacerritos.cl/gol-obs.html'},'Otra cámara':{url:'http://127.0.0.1:80910/'}});
 await prepararCamara({escena:'Cámara 2',fuente:'IPhone Nativo',puerto:8091},o.pedir,['IPhone Nativo']);
 const apagadas=o.calls.filter(([t,d])=>t==='SetSceneItemEnabled'&&d.sceneItemEnabled===false).map(([,d])=>d.sceneItemId);
 assert.deepEqual(apagadas,[1]);
});
test('mismaCamara: sólo navegador/multimedia con ese puerto local',async()=>{
 const pedir=async(t,d)=>({inputSettings:{url:'http://localhost:8090/'}});
 assert.equal(await mismaCamara({sourceName:'a',inputKind:'browser_source'},8090,pedir),true);
 assert.equal(await mismaCamara({sourceName:'a',inputKind:'browser_source'},8091,pedir),false);
 assert.equal(await mismaCamara({sourceName:'a',inputKind:'macos-avcapture'},8090,pedir),false);
});
