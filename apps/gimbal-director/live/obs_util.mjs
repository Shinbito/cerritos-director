// Utilidad para revisar y preparar OBS por WebSocket v5 (contraseña en la variable OBS_PASSWORD).
// Uso: node obs_util.mjs ver
//      node obs_util.mjs escenas "Escena A=Fuente A" "Escena B=Fuente B"   (crea la escena si falta y le agrega la fuente)
import {createHash} from 'node:crypto';import WebSocket from 'ws';
function conectar(url='ws://127.0.0.1:4455'){return new Promise((ok,fail)=>{const ws=new WebSocket(url);const pend=new Map();let n=0;
 const req=(t,d={})=>new Promise((res,rej)=>{const id=String(++n);pend.set(id,{res,rej});ws.send(JSON.stringify({op:6,d:{requestType:t,requestId:id,requestData:d}}));});
 const timer=setTimeout(()=>fail(Error('OBS no respondió (¿WebSocket habilitado?)')),8000);ws.on('error',fail);
 ws.on('message',raw=>{const m=JSON.parse(raw);if(m.op===0){const d={rpcVersion:1,eventSubscriptions:0};if(m.d.authentication){const a=m.d.authentication,h=s=>createHash('sha256').update(s).digest('base64');d.authentication=h(h((process.env.OBS_PASSWORD||'')+a.salt)+a.challenge);}ws.send(JSON.stringify({op:1,d}));}
  else if(m.op===2){clearTimeout(timer);ok({req,cerrar:()=>ws.close()});}
  else if(m.op===7){const p=pend.get(m.d.requestId);if(p){pend.delete(m.d.requestId);m.d.requestStatus.result?p.res(m.d.responseData||{}):p.rej(Error(m.d.requestStatus.comment||m.d.requestStatus.code));}}});
 ws.on('close',c=>fail(Error('OBS cerró la conexión (código '+c+'; 4009 = contraseña incorrecta)')));});}
const obs=await conectar();const orden=process.argv[2]||'ver';
if(orden==='ver'){const v=await obs.req('GetVersion');const e=await obs.req('GetSceneList');const f=await obs.req('GetInputList');
 console.log('OBS',v.obsVersion,'| al aire:',e.currentProgramSceneName);
 for(const s of e.scenes.reverse()){const it=await obs.req('GetSceneItemList',{sceneName:s.sceneName});console.log('escena',JSON.stringify(s.sceneName),'->',it.sceneItems.map(i=>i.sourceName).join(', ')||'(vacía)');}
 console.log('fuentes:',f.inputs.map(i=>`${i.inputName} [${i.inputKind}]`).join(' | '));}
else if(orden==='escenas'){const e=await obs.req('GetSceneList');const existentes=new Set(e.scenes.map(s=>s.sceneName));
 for(const par of process.argv.slice(3)){const [escena,fuente]=par.split('=');if(!existentes.has(escena))await obs.req('CreateScene',{sceneName:escena});
  const it=await obs.req('GetSceneItemList',{sceneName:escena});if(!it.sceneItems.some(i=>i.sourceName===fuente)){const r=await obs.req('CreateSceneItem',{sceneName:escena,sourceName:fuente});
   // que la camara llene la escena
   await obs.req('SetSceneItemTransform',{sceneName:escena,sceneItemId:r.sceneItemId,sceneItemTransform:{boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:1920,boundsHeight:1080,positionX:0,positionY:0}});}
  console.log('lista:',escena,'<-',fuente);}}
obs.cerrar();
