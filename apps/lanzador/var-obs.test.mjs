import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';
import {usarWs,obsReproducir,obsVolver} from './var.mjs';
test('OBS simulado: crea fuente multimedia, reproduce VAR y restaura la escena previa',async()=>{
 const llamadas=[],escenas=[{sceneName:'Cámara 1'}],inputs=[];let actual='Cámara 1';
 class WS extends EventEmitter{
  constructor(){super();queueMicrotask(()=>this.emit('message',JSON.stringify({op:0,d:{}})));}
  send(raw){const m=JSON.parse(raw);if(m.op===1){assert.equal(m.d.rpcVersion,1);queueMicrotask(()=>this.emit('message',JSON.stringify({op:2,d:{}})));return;}
   const {requestType:t,requestData:d,requestId}=m.d;llamadas.push({t,d});let responseData={};
   if(t==='GetSceneList')responseData={scenes:escenas};if(t==='CreateScene')escenas.push({sceneName:d.sceneName});if(t==='GetInputList')responseData={inputs};if(t==='CreateInput')inputs.push({inputName:d.inputName,inputKind:d.inputKind});if(t==='GetSceneItemList')responseData={sceneItems:[{sourceName:'Cerritos VAR',sceneItemId:1}]};if(t==='GetVideoSettings')responseData={baseWidth:1920,baseHeight:1080};if(t==='SetCurrentProgramScene')actual=d.sceneName;
   queueMicrotask(()=>this.emit('message',JSON.stringify({op:7,d:{requestId,requestStatus:{result:true},responseData}})));
  }
  close(){this.emit('close');}terminate(){this.emit('close');}
 }
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-test-'));try{fs.writeFileSync(join(dir,'iPhone 1.mp4'),'prueba');usarWs(null,WS);
  await obsReproducir({carpeta:dir,hechos:['iPhone 1']},'Cámara 1');assert.equal(actual,'VAR');const fuente=llamadas.find(x=>x.t==='CreateInput');assert.equal(fuente.d.inputKind,'ffmpeg_source');assert.equal(fuente.d.inputSettings.local_file,join(dir,'iPhone 1.mp4'));assert.equal(llamadas.at(-1).d.mediaAction,'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART');
  await obsVolver();assert.equal(actual,'Cámara 1');
  // Segunda revision reutiliza la fuente; no crea otra por cada jugada.
  await obsReproducir({carpeta:dir,hechos:['iPhone 1']},'Cámara 1');assert.equal(llamadas.filter(x=>x.t==='CreateInput').length,1);assert.ok(llamadas.some(x=>x.t==='SetInputSettings'));await obsVolver();
 }finally{usarWs('.');fs.rmSync(dir,{recursive:true,force:true});}
});
