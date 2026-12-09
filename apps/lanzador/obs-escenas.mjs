// Estructura de escenas de OBS para la grabacion LIMPIA (TAREA_GPT_DIRECTOR_9, "AJUSTE"):
//   "Partido"    = la camara elegida (las escenas "Cámara N" anidadas, solo una visible) + marcador gol-obs.html encima
//                  (marcador chico + barras de gol). Es el programa normal y lo graba Source Record siempre.
//   "Repeticion" / "VAR" = escenas aparte (obs-repeticion.mjs / var.mjs); solo salen al aire durante la repeticion.
// Cortar camara = cambiar la escena visible DENTRO de "Partido" (no la escena de programa), asi la grabacion limpia
// sigue el juego aunque al aire haya una repeticion.
export const ESCENA_PARTIDO=process.env.CERRITOS_ESCENA_PARTIDO||'Partido';
export const MARCADOR='Cerritos Marcador';
export const MARCADOR_URL=process.env.CERRITOS_MARCADOR_URL||'https://ligacerritos.cl/gol-obs.html';
// La pagina esta disenada a 1280x720: a 1920x1080 se agranda con zoom 1.5 (igual que deviceScaleFactor 1.5 del VPS).
export const MARCADOR_CSS='html{zoom:1.5}body{background-color:rgba(0,0,0,0);margin:0 auto;overflow:hidden}';

const transformLleno=(W,H)=>({alignment:5,boundsAlignment:0,boundsType:'OBS_BOUNDS_SCALE_INNER',boundsWidth:W,boundsHeight:H,positionX:0,positionY:0,rotation:0,cropLeft:0,cropRight:0,cropTop:0,cropBottom:0});
async function buscarMarcador(pedir,inputs){
 if(inputs.some(i=>i.inputName===MARCADOR))return MARCADOR;
 for(const i of inputs.filter(i=>i.inputKind==='browser_source')){try{const {inputSettings:s}=await pedir('GetInputSettings',{inputName:i.inputName});if(/gol-obs\.html/i.test(s?.url||''))return i.inputName;}catch{}}
 return null;
}
// camaras: [{escena,fuente}] (las de Asignar camaras). Crea/ordena "Partido" sin tocar el stream.
// cambiarPrograma: si al aire hay una escena de camara suelta, pasa a "Partido" (misma imagen + marcador).
// Con el modo estudio de OBS encendido, lo que sale al aire es una copia de «Partido» que el Director no cambia: los cortes
// de cámara no llegan a la transmisión y tampoco suena el iPhone que el Director cree al aire (probado 08-12-2026 en Windows).
// El Director ya tiene su propio Preparar / Al aire, así que lo apaga. Devuelve true si estaba encendido.
export async function sinModoEstudio(pedir){const {studioModeEnabled}=await pedir('GetStudioModeEnabled');if(!studioModeEnabled)return false;await pedir('SetStudioModeEnabled',{studioModeEnabled:false});return true;}
export async function prepararPartido(pedir,camaras,{escena=ESCENA_PARTIDO,marcadorPropio=null,marcadorUrl=marcadorPropio||MARCADOR_URL,cambiarPrograma=true,alAire=null}={}){
 const avisos=[];const escenasCam=[...new Set(camaras.map(c=>c.escena).filter(Boolean))].filter(n=>n!==escena);
 let {scenes,currentProgramSceneName:programa}=await pedir('GetSceneList');const existe=n=>scenes.some(s=>s.sceneName===n);
 if(!existe(escena)){await pedir('CreateScene',{sceneName:escena});({scenes}=await pedir('GetSceneList'));}
 const {baseWidth:W,baseHeight:H}=await pedir('GetVideoSettings');
 let items=(await pedir('GetSceneItemList',{sceneName:escena})).sceneItems;
 for(const n of escenasCam){if(!existe(n)){avisos.push('Falta la escena '+n+' (se crea al conectar su iPhone).');continue;}
  if(!items.some(i=>i.sourceName===n)){const {sceneItemId}=await pedir('CreateSceneItem',{sceneName:escena,sourceName:n,sceneItemEnabled:false});await pedir('SetSceneItemTransform',{sceneName:escena,sceneItemId,sceneItemTransform:transformLleno(W,H)});}}
 items=(await pedir('GetSceneItemList',{sceneName:escena})).sceneItems;
 const camItems=items.filter(i=>escenasCam.includes(i.sourceName));
 // exactamente una camara visible: la que ya estaba, la de programa o la primera
 const elegida=(alAire&&camItems.find(i=>i.sourceName===alAire))||camItems.find(i=>i.sceneItemEnabled)||camItems.find(i=>i.sourceName===programa)||camItems[0];
 if(elegida)await mostrarSolo(pedir,escena,camItems,elegida);
 // marcador encima de todo (reusa una fuente gol-obs.html existente)
 const {inputs}=await pedir('GetInputList');// marcadorPropio: la página del Director; se usa siempre su fuente y las otras copias del marcador se ocultan (no se borran)
 const ajeno=marcadorPropio?await buscarMarcador(pedir,inputs.filter(i=>i.inputName!==MARCADOR)):null;
 let marcador=marcadorPropio?(inputs.some(i=>i.inputName===MARCADOR)?MARCADOR:null):await buscarMarcador(pedir,inputs);
 const ajustes={url:marcadorUrl,width:1920,height:1080,css:MARCADOR_CSS,shutdown:false,restart_when_active:false,reroute_audio:false};
 if(!marcador){marcador=MARCADOR;await pedir('CreateInput',{sceneName:escena,inputName:marcador,inputKind:'browser_source',inputSettings:ajustes,sceneItemEnabled:true});}
 else await pedir('SetInputSettings',{inputName:marcador,inputSettings:marcadorPropio?ajustes:{shutdown:false,restart_when_active:false},overlay:true});
 items=(await pedir('GetSceneItemList',{sceneName:escena})).sceneItems;let m=items.find(i=>i.sourceName===marcador);
 if(!m){await pedir('CreateSceneItem',{sceneName:escena,sourceName:marcador,sceneItemEnabled:true});items=(await pedir('GetSceneItemList',{sceneName:escena})).sceneItems;m=items.find(i=>i.sourceName===marcador);}
 if(marcador===MARCADOR)await pedir('SetSceneItemTransform',{sceneName:escena,sceneItemId:m.sceneItemId,sceneItemTransform:transformLleno(W,H)});
 if(!m.sceneItemEnabled)await pedir('SetSceneItemEnabled',{sceneName:escena,sceneItemId:m.sceneItemId,sceneItemEnabled:true});
 await pedir('SetSceneItemIndex',{sceneName:escena,sceneItemId:m.sceneItemId,sceneItemIndex:items.length-1});
 // el marcador dentro de las escenas de camara saldria doble en "Partido": se oculta ahi
 for(const n of escenasCam.filter(existe)){const its=(await pedir('GetSceneItemList',{sceneName:n})).sceneItems;
  for(const i of its.filter(i=>[marcador,ajeno].includes(i.sourceName)&&i.sceneItemEnabled)){await pedir('SetSceneItemEnabled',{sceneName:n,sceneItemId:i.sceneItemId,sceneItemEnabled:false});avisos.push('Marcador oculto dentro de '+n+' (ahora va en '+escena+').');}}
 if(ajeno)for(const i of items.filter(i=>i.sourceName===ajeno&&i.sceneItemEnabled)){await pedir('SetSceneItemEnabled',{sceneName:escena,sceneItemId:i.sceneItemId,sceneItemEnabled:false});avisos.push('El marcador de '+escena+' ahora es «'+MARCADOR+'»; «'+ajeno+'» quedó oculto.');}
 let programaNuevo=programa;
 if(cambiarPrograma&&escenasCam.includes(programa)){await pedir('SetCurrentProgramScene',{sceneName:escena});programaNuevo=escena;}
 return {escena,marcador,camara:elegida?.sourceName||null,camaras:camItems.map(i=>i.sourceName),programa:programaNuevo,avisos};
}
async function mostrarSolo(pedir,escena,camItems,objetivo){
 // primero se enciende la nueva y despues se apagan las otras: nunca queda un cuadro negro
 if(!objetivo.sceneItemEnabled)await pedir('SetSceneItemEnabled',{sceneName:escena,sceneItemId:objetivo.sceneItemId,sceneItemEnabled:true});
 for(const i of camItems)if(i!==objetivo&&i.sceneItemEnabled)await pedir('SetSceneItemEnabled',{sceneName:escena,sceneItemId:i.sceneItemId,sceneItemEnabled:false});
}
// Corte de camara dentro de "Partido". escenasCam: nombres de las escenas de camara (para no apagar el marcador u otras capas).
export async function cortarEnPartido(pedir,escenaCamara,escenasCam,{escena=ESCENA_PARTIDO}={}){
 const items=(await pedir('GetSceneItemList',{sceneName:escena})).sceneItems;const camItems=items.filter(i=>escenasCam.includes(i.sourceName));
 const objetivo=camItems.find(i=>i.sourceName===escenaCamara);if(!objetivo)throw Error('La escena '+escenaCamara+' no está dentro de '+escena+'.');
 await mostrarSolo(pedir,escena,camItems,objetivo);return escenaCamara;
}
export async function camaraEnPartido(pedir,escenasCam,{escena=ESCENA_PARTIDO}={}){
 const items=(await pedir('GetSceneItemList',{sceneName:escena})).sceneItems;return items.find(i=>i.sceneItemEnabled&&escenasCam.includes(i.sourceName))?.sourceName||null;
}
