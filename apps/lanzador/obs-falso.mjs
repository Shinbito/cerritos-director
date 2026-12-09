// OBS FALSO para pruebas (sin tocar el OBS real): guarda escenas, fuentes, filtros, perfil y salidas en memoria
// y responde como obs-websocket v5. Se usa de tres formas:
//   const obs=crearObsFalso();  obs.pedir(tipo,datos)            -> como pedirOBS (en proceso)
//   new ObsCliente({WebSocketImpl:obs.WebSocket})                  -> cliente persistente con eventos, en proceso
//   node apps/lanzador/obs-falso.mjs [puerto] [--sin-plugin]       -> servidor WebSocket real (requiere 'ws' de gimbal-director/live)
// Patron tomado de apps/gimbal-director/live/simular_obs.mjs.
export function crearObsFalso({plugin=true,perfil={},ahora=()=>Date.now(),version='31.0.0',transmitiendo=false,pausaSourceRecord=true,encodersOk=null,inicioDiferido=false,perfiles=['Sin Título']}={}){
 // encodersOk: ids que de verdad graban (como un Mac Intel sin el HEVC de Apple Silicon): con otro, StartRecord responde
 // bien pero la salida no arranca. El codificador del perfil se aplica al crear OBS o al cambiar de perfil, como en OBS real.
 // inicioDiferido: StartRecord arranca la salida recién en el siguiente GetRecordStatus (OBS real es asíncrono).
 const estado={escenas:new Map(),entradas:new Map(),filtros:new Map(),programa:null,perfil:structuredClone({SimpleOutput:{RecEncoder:'x264',RecQuality:'Stream',RecFormat2:'mkv',RecRB:'false',RecRBTime:'20',RecRBSize:'512',FilePath:'C:/Videos'},Output:{Mode:'Simple',FilenameFormatting:'%CCYY-%MM-%DD %hh-%mm-%ss'},Video:{FPSType:'0',FPSCommon:'30'},...perfil}),
  video:{baseWidth:1920,baseHeight:1080,outputWidth:1920,outputHeight:1080,fpsNumerator:30,fpsDenominator:1},
  grabacion:{activa:false,pausada:false,desde:0,pausadoMs:0,pausaDesde:0,dir:'C:/Videos',archivo:null,n:0},replay:{activo:false,disponible:true,ultimo:null},stream:{activo:transmitiendo},
  registro:[],sourceRecord:[],idItem:0,perfiles:[...perfiles],perfilActual:perfiles[0],cambiosPerfil:0};
 const encoderPerfil=()=>/^adv/i.test(estado.perfil.Output?.Mode||'')?estado.perfil.AdvOut?.RecEncoder:estado.perfil.SimpleOutput?.RecEncoder;
 estado.encoderAplicado=encoderPerfil();
 const arrancar=()=>{const g=estado.grabacion;g.pendiente=false;if(encodersOk&&!encodersOk.includes(estado.encoderAplicado)){g.fallos=(g.fallos||0)+1;return;}
  Object.assign(g,{activa:true,pausada:false,desde:ahora(),pausadoMs:0,archivo:`${g.dir}/${estado.perfil.Output.FilenameFormatting}${g.n++?' ('+g.n+')':''}.${ext[estado.perfil.SimpleOutput.RecFormat2]||'mkv'}`});emitir('RecordStateChanged',{outputActive:true,outputState:'OBS_WEBSOCKET_OUTPUT_STARTED',outputPath:g.archivo});};
 const oyentes=new Set();const emitir=(eventType,eventData)=>{for(const f of oyentes)f({op:5,d:{eventType,eventIntent:0,eventData}});};
 const err=(code,comment)=>{const e=Error(comment);e.code=code;throw e;};
 const escena=n=>estado.escenas.get(n)||err(600,'No existe la escena '+n);
 const existeFuente=n=>estado.escenas.has(n)||estado.entradas.has(n);
 const duracion=()=>{const g=estado.grabacion;if(!g.activa)return 0;return (g.pausada?g.pausaDesde:ahora())-g.desde-g.pausadoMs;};
 const tc=ms=>{const s=Math.floor(ms/1000);return [s/3600|0,(s/60|0)%60,s%60].map(x=>String(x).padStart(2,'0')).join(':')+'.'+String(ms%1000|0).padStart(3,'0');};
 const filtrosDe=n=>{if(!estado.filtros.has(n))estado.filtros.set(n,[]);return estado.filtros.get(n);};
 const ext={hybrid_mp4:'mp4',fragmented_mp4:'mp4',mp4:'mp4',mkv:'mkv',mov:'mov',hybrid_mov:'mov',ts:'ts',flv:'flv'};
 function sr(fuente,filtro,accion,datos={}){const f=filtrosDe(fuente).find(x=>x.filterKind==='source_record_filter'&&(!filtro||x.filterName===filtro));if(!f)return {success:false,error:'failed to find filter'};
  const s=f.filterSettings;if(accion==='record_start'){if(datos.filename)s.filename_formatting=datos.filename;s.record_mode=1;f.archivo=`${s.path}/${s.filename_formatting}.${ext[s.rec_format]||'mkv'}`;f.activa=true;f.pausada=false;}
  else if(accion==='record_stop'){s.record_mode=0;f.activa=false;f.pausada=false;}
  else if(accion==='record_pause'){if(!pausaSourceRecord)err(604,'unknown request');if(!f.activa)return {success:false};f.pausada=true;}
  else if(accion==='record_unpause'){if(!pausaSourceRecord)err(604,'unknown request');if(!f.activa)return {success:false};f.pausada=false;}
  else err(604,'Unknown request type');estado.sourceRecord.push({accion,fuente,filtro,archivo:f.archivo,t:ahora()});return {success:true};}
 const transicion={nombre:'Desvanecimiento',ms:300},conSonido=n=>{const i=estado.entradas.get(n)||err(600,'No existe '+n);if(!/audio|ffmpeg/.test(i.inputKind))err(604,'Sin audio');return i;};
 const R={
  GetVersion:()=>({obsVersion:version,obsWebSocketVersion:'5.5.0',rpcVersion:1,availableRequests:Object.keys(R),platform:'windows'}),
  GetSceneList:()=>({currentProgramSceneName:estado.programa,scenes:[...estado.escenas.keys()].map((sceneName,i)=>({sceneName,sceneIndex:i}))}),
  CreateScene:({sceneName})=>{if(existeFuente(sceneName))err(601,'Ya existe');estado.escenas.set(sceneName,[]);if(!estado.programa)estado.programa=sceneName;return {};},
  GetCurrentProgramScene:()=>({currentProgramSceneName:estado.programa,sceneName:estado.programa}),
  GetStudioModeEnabled:()=>({studioModeEnabled:!!estado.modoEstudio}),
  SetStudioModeEnabled:({studioModeEnabled})=>{estado.modoEstudio=!!studioModeEnabled;emitir('StudioModeStateChanged',{studioModeEnabled:!!studioModeEnabled});return {};},
  SetCurrentProgramScene:({sceneName})=>{escena(sceneName);estado.programa=sceneName;estado.registro.push({programa:sceneName,t:ahora()});emitir('CurrentProgramSceneChanged',{sceneName});return {};},
  GetInputList:()=>({inputs:[...estado.entradas.values()].map(i=>({inputName:i.inputName,inputKind:i.inputKind,unversionedInputKind:i.inputKind}))}),
  GetInputKindList:()=>({inputKinds:['browser_source','ffmpeg_source','text_gdiplus_v2','image_source']}),
  CreateInput:({sceneName,inputName,inputKind,inputSettings={},sceneItemEnabled=true})=>{if(existeFuente(inputName))err(601,'Ya existe '+inputName);estado.entradas.set(inputName,{inputName,inputKind,inputSettings:structuredClone(inputSettings)});const id=R.CreateSceneItem({sceneName,sourceName:inputName,sceneItemEnabled}).sceneItemId;return {inputUuid:inputName,sceneItemId:id};},
  GetInputSettings:({inputName})=>{const i=estado.entradas.get(inputName)||err(600,'No existe '+inputName);return {inputKind:i.inputKind,inputSettings:structuredClone(i.inputSettings)};},
  SetInputSettings:({inputName,inputSettings,overlay=true})=>{const i=estado.entradas.get(inputName)||err(600,'No existe '+inputName);i.inputSettings=overlay?{...i.inputSettings,...inputSettings}:structuredClone(inputSettings);return {};},
  GetSceneItemList:({sceneName})=>({sceneItems:escena(sceneName).map((i,k)=>({...structuredClone(i),sceneItemIndex:k,isGroup:false,inputKind:estado.entradas.get(i.sourceName)?.inputKind??null,sourceType:estado.escenas.has(i.sourceName)?'OBS_SOURCE_TYPE_SCENE':'OBS_SOURCE_TYPE_INPUT'}))}),
  CreateSceneItem:({sceneName,sourceName,sceneItemEnabled=true})=>{const s=escena(sceneName);if(!existeFuente(sourceName))err(600,'No existe la fuente '+sourceName);if(sourceName===sceneName)err(602,'Una escena no puede contenerse');const sceneItemId=++estado.idItem;s.push({sceneItemId,sourceName,sceneItemEnabled,sceneItemTransform:{}});return {sceneItemId};},
  SetSceneItemEnabled:({sceneName,sceneItemId,sceneItemEnabled})=>{const i=escena(sceneName).find(i=>i.sceneItemId===sceneItemId)||err(600,'item');i.sceneItemEnabled=sceneItemEnabled;emitir('SceneItemEnableStateChanged',{sceneName,sceneItemId,sceneItemEnabled});return {};},
  SetSceneItemTransform:({sceneName,sceneItemId,sceneItemTransform})=>{const i=escena(sceneName).find(i=>i.sceneItemId===sceneItemId)||err(600,'item');Object.assign(i.sceneItemTransform,sceneItemTransform);return {};},
  SetSceneItemIndex:({sceneName,sceneItemId,sceneItemIndex})=>{const s=escena(sceneName),k=s.findIndex(i=>i.sceneItemId===sceneItemId);if(k<0)err(600,'item');const [i]=s.splice(k,1);s.splice(Math.min(sceneItemIndex,s.length),0,i);return {};},
  GetVideoSettings:()=>({...estado.video}),
  SetVideoSettings:d=>{if(estado.grabacion.activa||estado.stream.activo||estado.replay.activo)err(500,'Outputs activos');Object.assign(estado.video,d);return {};},
  GetSourceFilterKindList:()=>({sourceFilterKinds:['color_filter_v2','crop_filter',...(plugin?['source_record_filter']:[])]}),
  GetSourceFilterList:({sourceName})=>{if(!existeFuente(sourceName))err(600,'No existe');return {filters:filtrosDe(sourceName).map((f,i)=>({filterName:f.filterName,filterKind:f.filterKind,filterIndex:i,filterEnabled:f.filterEnabled,filterSettings:structuredClone(f.filterSettings)}))};},
  GetSourceFilter:({sourceName,filterName})=>{const f=filtrosDe(sourceName).find(f=>f.filterName===filterName)||err(600,'No existe el filtro');return {filterEnabled:f.filterEnabled,filterIndex:0,filterKind:f.filterKind,filterSettings:structuredClone(f.filterSettings)};},
  CreateSourceFilter:({sourceName,filterName,filterKind,filterSettings={}})=>{if(!existeFuente(sourceName))err(600,'No existe');if(filterKind==='source_record_filter'&&!plugin)err(605,'Invalid filter kind');if(filtrosDe(sourceName).some(f=>f.filterName===filterName))err(601,'Ya existe el filtro');filtrosDe(sourceName).push({filterName,filterKind,filterEnabled:true,filterSettings:{record_mode:0,...structuredClone(filterSettings)}});return {};},
  SetSourceFilterSettings:({sourceName,filterName,filterSettings,overlay=true})=>{const f=filtrosDe(sourceName).find(f=>f.filterName===filterName)||err(600,'No existe el filtro');f.filterSettings=overlay?{...f.filterSettings,...filterSettings}:structuredClone(filterSettings);return {};},
  SetSourceFilterEnabled:({sourceName,filterName,filterEnabled})=>{const f=filtrosDe(sourceName).find(f=>f.filterName===filterName)||err(600,'No existe el filtro');f.filterEnabled=filterEnabled;return {};},
  CallVendorRequest:({vendorName,requestType,requestData={}})=>{if(vendorName!=='source-record'||!plugin)err(606,'No existe el vendor '+vendorName);return {vendorName,requestType,responseData:sr(requestData.source,requestData.filter,requestType,requestData)};},
  GetProfileParameter:({parameterCategory:c,parameterName:n})=>({parameterValue:estado.perfil[c]?.[n]??null,defaultParameterValue:null}),
  SetProfileParameter:({parameterCategory:c,parameterName:n,parameterValue:v})=>{(estado.perfil[c]??={})[n]=v;return {};},
  GetStreamStatus:()=>({outputActive:estado.stream.activo}),
  StartStream:()=>{if(estado.stream.activo)err(500,'Ya transmite');estado.stream.activo=true;emitir('StreamStateChanged',{outputActive:true,outputState:'OBS_WEBSOCKET_OUTPUT_STARTED'});return {};},
  StopStream:()=>{if(!estado.stream.activo)err(501,'No transmite');estado.stream.activo=false;emitir('StreamStateChanged',{outputActive:false,outputState:'OBS_WEBSOCKET_OUTPUT_STOPPED'});return {};},
  // Estudio (pestaña Director): foto de una escena, audio y transiciones. Sólo suenan las entradas de audio o multimedia.
  TriggerMediaInputAction:({inputName})=>{if(!estado.entradas.has(inputName))err(600,'No existe '+inputName);return {};},
  GetSourceScreenshot:({sourceName})=>{if(!existeFuente(sourceName))err(600,'No existe '+sourceName);return {imageData:'data:image/jpg;base64,'+(estado.fotos?.[sourceName]||Buffer.from(sourceName).toString('base64'))};},
  GetInputMute:({inputName})=>({inputMuted:!!conSonido(inputName).mudo}),SetInputMute:({inputName,inputMuted})=>{conSonido(inputName).mudo=inputMuted;return {};},
  GetInputVolume:({inputName})=>({inputVolumeDb:conSonido(inputName).db??0,inputVolumeMul:1}),SetInputVolume:({inputName,inputVolumeDb})=>{conSonido(inputName).db=inputVolumeDb;return {};},
  GetSceneTransitionList:()=>({currentSceneTransitionName:transicion.nombre,transitions:['Corte','Desvanecimiento'].map(n=>({transitionName:n,transitionFixed:n==='Corte'}))}),
  GetCurrentSceneTransition:()=>({transitionName:transicion.nombre,transitionDuration:transicion.ms}),
  SetCurrentSceneTransition:({transitionName})=>{transicion.nombre=transitionName;return {};},SetCurrentSceneTransitionDuration:({transitionDuration})=>{transicion.ms=transitionDuration;return {};},
  GetProfileList:()=>({currentProfileName:estado.perfilActual,profiles:[...estado.perfiles]}),
  SetCurrentProfile:({profileName})=>{if(!estado.perfiles.includes(profileName))err(600,'No existe el perfil');if(estado.grabacion.activa||estado.stream.activo||estado.replay.activo)err(500,'Outputs activos');estado.perfilActual=profileName;estado.cambiosPerfil++;estado.encoderAplicado=encoderPerfil();return {};},
  CreateProfile:({profileName})=>{if(estado.perfiles.includes(profileName))err(601,'Ya existe');estado.perfiles.push(profileName);return R.SetCurrentProfile({profileName});},
  RemoveProfile:({profileName})=>{if(profileName===estado.perfilActual)err(500,'Perfil activo');estado.perfiles=estado.perfiles.filter(n=>n!==profileName);return {};},
  GetRecordStatus:()=>{if(estado.grabacion.pendiente)arrancar();return {outputActive:estado.grabacion.activa,outputPaused:estado.grabacion.pausada,outputDuration:duracion(),outputTimecode:tc(duracion()),outputBytes:0};},
  SetRecordDirectory:({recordDirectory})=>{estado.grabacion.dir=recordDirectory;return {};},
  GetRecordDirectory:()=>({recordDirectory:estado.grabacion.dir}),
  StartRecord:()=>{const g=estado.grabacion;if(g.activa)err(500,'Ya graba');if(inicioDiferido)g.pendiente=true;else arrancar();return {};},
  PauseRecord:()=>{const g=estado.grabacion;if(!g.activa||g.pausada)err(501,'No graba');g.pausada=true;g.pausaDesde=ahora();emitir('RecordStateChanged',{outputActive:true,outputState:'OBS_WEBSOCKET_OUTPUT_PAUSED'});return {};},
  ResumeRecord:()=>{const g=estado.grabacion;if(!g.pausada)err(501,'No pausada');g.pausadoMs+=ahora()-g.pausaDesde;g.pausada=false;emitir('RecordStateChanged',{outputActive:true,outputState:'OBS_WEBSOCKET_OUTPUT_RESUMED'});return {};},
  StopRecord:()=>{const g=estado.grabacion;if(!g.activa)err(501,'No graba');g.activa=false;g.pausada=false;emitir('RecordStateChanged',{outputActive:false,outputState:'OBS_WEBSOCKET_OUTPUT_STOPPED',outputPath:g.archivo});return {outputPath:g.archivo};},
  GetReplayBufferStatus:()=>{if(!estado.replay.disponible)err(604,'Replay buffer no disponible');return {outputActive:estado.replay.activo};},
  StartReplayBuffer:()=>{if(!estado.replay.disponible)err(604,'Replay buffer no disponible');estado.replay.activo=true;return {};},
  SaveReplayBuffer:()=>{if(!estado.replay.activo)err(501,'Búfer apagado');estado.replay.ultimo=`C:/Videos/Replay ${ahora()}.mp4`;return {};},
  GetLastReplayBufferReplay:()=>({savedReplayPath:estado.replay.ultimo}),
 };
 async function pedir(tipo,datos={}){const f=R[tipo];if(!f)err(204,'Pedido desconocido '+tipo);return structuredClone(f(datos||{})??{});}
 // WebSocket en proceso (misma API que el WebSocket global de Node 22) para probar ObsCliente.
 class WebSocketFalso extends EventTarget {
  constructor(){super();this.readyState=0;this.oyente=m=>this.#entregar(m);queueMicrotask(()=>{this.readyState=1;oyentes.add(this.oyente);this.dispatchEvent(new Event('open'));this.#entregar({op:0,d:{obsWebSocketVersion:'5.5.0',rpcVersion:1}});});}
  #entregar(m){if(this.readyState!==1)return;const ev=new Event('message');ev.data=JSON.stringify(m);this.dispatchEvent(ev);}
  send(raw){const m=JSON.parse(raw);if(m.op===1){this.eventos=m.d.eventSubscriptions;return queueMicrotask(()=>this.#entregar({op:2,d:{negotiatedRpcVersion:1}}));}
   if(m.op===6){const {requestType,requestId,requestData}=m.d;pedir(requestType,requestData).then(responseData=>({result:true,code:100,responseData}),e=>({result:false,code:e.code||500,comment:e.message}))
    .then(r=>this.#entregar({op:7,d:{requestType,requestId,requestStatus:{result:r.result,code:r.code,comment:r.comment},responseData:r.responseData}}));}}
  close(){if(this.readyState===3)return;this.readyState=3;oyentes.delete(this.oyente);const ev=new Event('close');ev.code=1000;queueMicrotask(()=>this.dispatchEvent(ev));}
 }
 return {estado,pedir,emitir,WebSocket:WebSocketFalso,duracion,suscribir:f=>{oyentes.add(f);return ()=>oyentes.delete(f);}};
}

// Servidor WebSocket real con el OBS falso (para probar Cerritos completo sin OBS). Nunca usa 4455 si no se pide.
if(process.argv[1]&&import.meta.url.endsWith(process.argv[1].replace(/\\/g,'/').split('/').pop())){
 const {createRequire}=await import('node:module');const {resolve,dirname}=await import('node:path');const {fileURLToPath}=await import('node:url');
 const live=resolve(dirname(fileURLToPath(import.meta.url)),'../gimbal-director/live/package.json');let WebSocketServer;
 try{({WebSocketServer}=createRequire(live)('ws'));}catch{console.error('Falta ws: npm install --prefix apps/gimbal-director/live');process.exit(1);}
 const puerto=Number(process.argv[2])||4466,obs=crearObsFalso({plugin:!process.argv.includes('--sin-plugin')});
 const wss=new WebSocketServer({host:'127.0.0.1',port:puerto});
 wss.on('connection',ws=>{const enviar=m=>ws.send(JSON.stringify(m));const quitar=obs.suscribir(m=>enviar(m));ws.on('close',quitar);ws.send(JSON.stringify({op:0,d:{obsWebSocketVersion:'5.5.0',rpcVersion:1}}));
  ws.on('message',async raw=>{const m=JSON.parse(raw);if(m.op===1){enviar({op:2,d:{negotiatedRpcVersion:1}});return;}if(m.op!==6)return;const {requestType,requestId,requestData}=m.d;
   try{enviar({op:7,d:{requestType,requestId,requestStatus:{result:true,code:100},responseData:await obs.pedir(requestType,requestData)}});}catch(e){enviar({op:7,d:{requestType,requestId,requestStatus:{result:false,code:e.code||500,comment:e.message}}});}});});
 console.log('OBS falso en ws://127.0.0.1:'+puerto+(process.argv.includes('--sin-plugin')?' (sin Source Record)':' (con Source Record)'));
}
