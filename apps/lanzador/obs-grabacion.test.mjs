// Grabacion limpia, escenas "Partido", perfil de OBS y respaldo de programa: todo contra un OBS FALSO (obs-falso.mjs).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';
import {crearObsFalso} from './obs-falso.mjs';import {ObsCliente} from './obs-cliente.mjs';
import {prepararPartido,cortarEnPartido,camaraEnPartido,MARCADOR} from './obs-escenas.mjs';
import {GrabacionOBS,configurarPerfil,tramosConservados,listaConcat,segmentosPartido,nombreSegmento,FILTRO,candidatosEncoder,ENCODER_ID} from './obs-grabacion.mjs';

const CAMS=[{escena:'Cámara 1',fuente:'IPhone 1'},{escena:'Cámara 2',fuente:'IPhone 2'}];
async function conCamaras(obs){for(const c of CAMS){await obs.pedir('CreateScene',{sceneName:c.escena});await obs.pedir('CreateInput',{sceneName:c.escena,inputName:c.fuente,inputKind:'browser_source',inputSettings:{url:'http://127.0.0.1:8090/'}});}
 await obs.pedir('SetCurrentProgramScene',{sceneName:'Cámara 2'});}
const partido=(o={})=>({fixture_id:901,equipo_local:'Cuervos',equipo_visitante:'3 Leches',estado:'corriendo',periodo:1,...o});
const tmp=()=>fs.mkdtempSync(join(os.tmpdir(),'cerritos-obs-'));
const vendor=obs=>obs.estado.sourceRecord.map(x=>x.accion);

test('escena Partido: cámaras anidadas, una visible, marcador encima y programa pasa a Partido',async()=>{
 const obs=crearObsFalso();await conCamaras(obs);
 const r=await prepararPartido(obs.pedir,CAMS);
 const items=(await obs.pedir('GetSceneItemList',{sceneName:'Partido'})).sceneItems;
 assert.deepEqual(items.map(i=>i.sourceName),['Cámara 1','Cámara 2',MARCADOR]);
 assert.deepEqual(items.filter(i=>i.sceneItemEnabled).map(i=>i.sourceName),['Cámara 2',MARCADOR],'queda visible la cámara que estaba al aire');
 assert.equal(r.programa,'Partido');assert.equal(obs.estado.programa,'Partido');
 const m=obs.estado.entradas.get(MARCADOR);assert.equal(m.inputKind,'browser_source');assert.match(m.inputSettings.url,/gol-obs\.html/);assert.equal(m.inputSettings.shutdown,false);assert.match(m.inputSettings.css,/zoom:1\.5/);
 // segunda vez: idempotente (no duplica nada)
 await prepararPartido(obs.pedir,CAMS);assert.equal((await obs.pedir('GetSceneItemList',{sceneName:'Partido'})).sceneItems.length,3);
});

test('escena Partido: reusa una fuente gol-obs.html existente y la oculta dentro de las cámaras',async()=>{
 const obs=crearObsFalso();await conCamaras(obs);
 await obs.pedir('CreateInput',{sceneName:'Cámara 1',inputName:'Overlay liga',inputKind:'browser_source',inputSettings:{url:'https://ligacerritos.cl/gol-obs.html',shutdown:true}});
 const r=await prepararPartido(obs.pedir,CAMS);assert.equal(r.marcador,'Overlay liga');assert.ok(!obs.estado.entradas.has(MARCADOR));
 assert.equal(obs.estado.entradas.get('Overlay liga').inputSettings.shutdown,false);
 assert.equal((await obs.pedir('GetSceneItemList',{sceneName:'Cámara 1'})).sceneItems.find(i=>i.sourceName==='Overlay liga').sceneItemEnabled,false);
 assert.ok(r.avisos.some(a=>/oculto/.test(a)));
});

test('corte de cámara DENTRO de Partido: no cambia el programa aunque haya repetición al aire',async()=>{
 const obs=crearObsFalso();await conCamaras(obs);await prepararPartido(obs.pedir,CAMS);
 await obs.pedir('CreateScene',{sceneName:'Repeticion'});await obs.pedir('SetCurrentProgramScene',{sceneName:'Repeticion'});
 await cortarEnPartido(obs.pedir,'Cámara 1',CAMS.map(c=>c.escena));
 assert.equal(obs.estado.programa,'Repeticion');assert.equal(await camaraEnPartido(obs.pedir,CAMS.map(c=>c.escena)),'Cámara 1');
 const vis=(await obs.pedir('GetSceneItemList',{sceneName:'Partido'})).sceneItems.filter(i=>i.sceneItemEnabled).map(i=>i.sourceName);assert.deepEqual(vis,['Cámara 1',MARCADOR]);
 await assert.rejects(cortarEnPartido(obs.pedir,'Cámara 9',CAMS.map(c=>c.escena)),/no está dentro/);
});

test('grabación LIMPIA con Source Record: grabar, pausar, VAR, entretiempo, 2T y fin, nombrada por fixture',async()=>{
 const obs=crearObsFalso({perfil:{SimpleOutput:{RecEncoder:'amd_hevc',RecQuality:'HQ',RecFormat2:'hybrid_mp4',VBitrate:'6000'}}});await conCamaras(obs);await prepararPartido(obs.pedir,CAMS);
 const dir=tmp();try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir});
  assert.equal(await g.detectar(),'limpia');assert.equal(g.aviso,'');
  await g.aplicar(true,partido());
  const f=obs.estado.filtros.get('Partido').find(f=>f.filterName===FILTRO);
  assert.equal(f.filterKind,'source_record_filter');assert.equal(f.filterSettings.record_mode,1);assert.equal(f.filterSettings.split_file,false,'sin cortes cada 15 min');const mac=process.platform==='darwin';assert.equal(f.filterSettings.encoder,mac?(process.arch==='arm64'?'apple_hevc':'com.apple.videotoolbox.videoencoder.h264.gva'):'amd_hevc');assert.equal(f.filterSettings.rate_control,mac?'ABR':'CQP');
  assert.equal(f.filterSettings.rec_format,'hybrid_mp4');assert.equal(f.filterSettings.path,join(dir,'obs').replace(/\\/g,'/'));
  assert.match(f.filterSettings.filename_formatting,/^\d{4}-\d\d-\d\d Cuervos vs 3 Leches - 1T parte 1 - OBS limpio %hh-%mm-%ss$/);
  await g.aplicar(true,partido());assert.equal(obs.estado.sourceRecord.length,1,'repetir la orden no reinicia');
  // repetición al aire: la grabación limpia sigue
  await obs.pedir('CreateScene',{sceneName:'Repeticion'});await obs.pedir('SetCurrentProgramScene',{sceneName:'Repeticion'});await g.alCambiarPrograma('Repeticion');
  assert.equal(g.estado,'grabando');
  await g.aplicar(false,partido({estado:'var'}));assert.equal(g.estado,'pausado');      // VAR / Pausar: pausa en el mismo archivo
  await g.aplicar(true,partido());assert.equal(g.estado,'grabando');
  await g.aplicar(false,partido({estado:'entretiempo'}));assert.equal(g.estado,'detenido');
  assert.deepEqual(vendor(obs),['record_start','record_pause','record_unpause','record_stop']);
  await g.aplicar(true,partido({periodo:2}));assert.match(f.filterSettings.filename_formatting,/- 2T parte 1 - OBS limpio %hh/);
  await g.aplicar(true,partido({periodo:2,estado:'finalizado'}));assert.equal(g.estado,'grabando','los 5 s de cierre siguen grabando');
  await g.aplicar(false,partido({periodo:2,estado:'finalizado'}));assert.equal(g.estado,'detenido');
  // OBS se reinicia en el 2T: se cierra el segmento y la siguiente orden abre otro
  await g.aplicar(true,partido({periodo:2}));await g.reconectado();assert.equal(g.estado,'detenido');await g.aplicar(true,partido({periodo:2}));assert.match(f.filterSettings.filename_formatting,/2T parte 3 - OBS limpio %hh/);
  await g.aplicar(false,partido({periodo:2,estado:'finalizado'}));
  const seg=segmentosPartido(dir,901);assert.equal(seg[1].length,1);assert.equal(seg[2].length,3);assert.equal(seg[1][0].modo,'limpia');assert.equal(seg[1][0].pausas,1);assert.ok(seg[2][0].fin);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('Source Record sin pausa (versión vieja): cada pausa cierra el archivo y el siguiente lleva número',async()=>{
 const obs=crearObsFalso({pausaSourceRecord:false});await conCamaras(obs);await prepararPartido(obs.pedir,CAMS);
 const dir=tmp();try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir});await g.detectar();
  await g.aplicar(true,partido());await g.aplicar(false,partido({estado:'pausado'}));assert.equal(g.estado,'detenido');
  await g.aplicar(true,partido());const f=obs.estado.filtros.get('Partido')[0];assert.match(f.filterSettings.filename_formatting,/1T parte 2 - OBS limpio %hh/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('SIN plugin: avisa, graba el PROGRAMA y anota los tramos de Repetición/VAR para recortarlos',async()=>{
 let reloj=1_000_000;const obs=crearObsFalso({plugin:false,ahora:()=>reloj});await conCamaras(obs);await prepararPartido(obs.pedir,CAMS);
 await obs.pedir('CreateScene',{sceneName:'Repeticion'});await obs.pedir('CreateScene',{sceneName:'VAR'});
 const dir=tmp(),logs=[];try{const cliente=new ObsCliente({WebSocketImpl:obs.WebSocket,reintentar:0});
  const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,log:t=>logs.push(t),ahora:()=>reloj});cliente.on('CurrentProgramSceneChanged',d=>g.alCambiarPrograma(d.sceneName));await cliente.conectar();
  assert.equal(await g.detectar(),'programa');assert.match(g.aviso,/FALTA el plugin Source Record/);assert.ok(logs.some(l=>/FALTA/.test(l)));
  await g.aplicar(true,partido());assert.equal(obs.estado.grabacion.activa,true);assert.equal(obs.estado.grabacion.dir,join(dir,'obs').replace(/\\/g,'/'));
  assert.equal(obs.estado.perfil.Output.FilenameFormatting,'%CCYY-%MM-%DD %hh-%mm-%ss','el formato del usuario se restaura');
  assert.match(obs.estado.grabacion.archivo,/Cuervos vs 3 Leches - 1T parte 1 - OBS programa/);
  const programa=async(n,s)=>{reloj+=s*1000;await obs.pedir('SetCurrentProgramScene',{sceneName:n});await new Promise(r=>setTimeout(r,5));await g.aplicar(true,partido());};
  await programa('Repeticion',10);await programa('Partido',15);   // repetición 10 s -> 25 s
  reloj+=5000;await g.aplicar(false,partido({estado:'pausado'}));assert.equal(obs.estado.grabacion.pausada,true);
  reloj+=60000;await g.aplicar(true,partido());                     // 60 s de pausa: no cuentan en el archivo
  await programa('VAR',5);reloj+=8000;await g.aplicar(false,partido({estado:'entretiempo'}));  // VAR al aire en 35 s hasta el cierre en 43 s
  const [s]=segmentosPartido(dir,901)[1];assert.equal(s.modo,'programa');assert.match(s.archivo,/1T parte 1 - OBS programa/);
  assert.deepEqual(s.quitar.map(q=>[q.desde,q.hasta,q.escena]),[[10,25,'Repeticion'],[35,43,'VAR']]);
  assert.deepEqual(tramosConservados(43,s.quitar),[{desde:0,hasta:10},{desde:25,hasta:35}]);
  cliente.cerrar();
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('lista concat sin recomprimir: quita los tramos con margen de cuadro clave',()=>{
 const l=listaConcat([{archivo:'C:\\v\\1T.mp4',duracion:100,quitar:[{desde:10,hasta:25},{desde:90,hasta:null}]},{archivo:"/v/it's.mp4"}],{margen:2});
 assert.equal(l,"ffconcat version 1.0\nfile 'C:/v/1T.mp4'\noutpoint 10.000\nfile 'C:/v/1T.mp4'\ninpoint 27.000\noutpoint 90.000\nfile '/v/it'\\''s.mp4'\n");
});

test('perfil del Mac: HQ apple_hevc, hybrid_mp4, búfer 30 s y 60 c/s, sin tocar el stream',async()=>{
 const obs=crearObsFalso({perfil:{SimpleOutput:{RecEncoder:'apple_h264',RecQuality:'Stream',RecFormat2:'mkv',RecRB:'false',VBitrate:'4500',StreamEncoder:'apple_h264'}}});
 const r=await configurarPerfil(obs.pedir,{plataforma:'darwin',arch:'arm64'});const p=obs.estado.perfil.SimpleOutput;
 assert.deepEqual([p.RecQuality,p.RecEncoder,p.RecFormat2,p.RecRB,p.RecRBTime,p.RecRBSize],['HQ','apple_hevc','hybrid_mp4','true','30','2048']);
 assert.equal(p.VBitrate,'4500');assert.equal(p.StreamEncoder,'apple_h264');assert.equal(obs.estado.video.fpsNumerator,60);
 assert.equal(r.reiniciar,true);assert.ok(r.avisos.some(a=>/cierra y abre OBS/.test(a)));
 // transmitiendo: no cambia los c/s (afectaría el stream), solo avisa
 const vivo=crearObsFalso({transmitiendo:true});const r2=await configurarPerfil(vivo.pedir,{plataforma:'darwin',arch:'arm64'});assert.equal(vivo.estado.video.fpsNumerator,30);assert.ok(r2.avisos.some(a=>/30 c\/s/.test(a)));
});

test('perfil de Windows ya configurado (Sin Título): no cambia nada',async()=>{
 const obs=crearObsFalso({perfil:{SimpleOutput:{RecEncoder:'amd_hevc',RecQuality:'HQ',RecFormat2:'hybrid_mp4',RecRB:'true',RecRBTime:'30',RecRBSize:'2048'}}});obs.estado.video.fpsNumerator=60;
 const r=await configurarPerfil(obs.pedir,{plataforma:'win32'});assert.deepEqual(r.cambios,[]);assert.equal(r.reiniciar,false);assert.equal(r.encoder,'amd_hevc');
 const adv=crearObsFalso({perfil:{Output:{Mode:'Advanced'},AdvOut:{RecEncoder:'none'}}});const r2=await configurarPerfil(adv.pedir,{plataforma:'darwin',arch:'arm64'});
 assert.equal(adv.estado.perfil.AdvOut.RecEncoder,'com.apple.videotoolbox.videoencoder.ave.hevc');assert.ok(r2.avisos.some(a=>/Salida avanzada/.test(a)));
});

const HEVC_M1=ENCODER_ID.apple_hevc,H264_INTEL=ENCODER_ID.intel_h264,INTEL=candidatosEncoder({plataforma:'darwin',arch:'x64'});
const avanzado=(enc,o={})=>crearObsFalso({plugin:false,perfil:{Output:{Mode:'Advanced',FilenameFormatting:'%CCYY-%MM-%DD %hh-%mm-%ss'},AdvOut:{RecEncoder:enc}},...o});
const sinEspera=()=>Promise.resolve();
test('Mac Intel: candidatos H.264 por hardware y software; salida avanzada sin el HEVC de Apple Silicon; simple no se toca',async()=>{
 assert.deepEqual(INTEL,[H264_INTEL,'com.apple.videotoolbox.videoencoder.h264']);assert.equal(candidatosEncoder({plataforma:'darwin',arch:'arm64'})[0],HEVC_M1);
 assert.deepEqual(candidatosEncoder({plataforma:'win32',arch:'x64'}),[]);
 const adv=avanzado('none');const r=await configurarPerfil(adv.pedir,{plataforma:'darwin',arch:'x64'});assert.equal(adv.estado.perfil.AdvOut.RecEncoder,H264_INTEL);assert.equal(r.encoder,'intel_h264');
 const simple=crearObsFalso({perfil:{SimpleOutput:{RecEncoder:'x264',RecQuality:'Stream',RecFormat2:'mkv'}}});const r2=await configurarPerfil(simple.pedir,{plataforma:'darwin',arch:'x64'});
 assert.equal(simple.estado.perfil.SimpleOutput.RecEncoder,'x264');assert.ok(r2.avisos.some(a=>/Mac Intel: usa Salida avanzada/.test(a)));
});
test('programa: si OBS acepta StartRecord pero no graba, reaplica el perfil y pasa al siguiente codificador',async()=>{
 const obs=avanzado(HEVC_M1,{encodersOk:[H264_INTEL]});const dir=tmp(),logs=[];
 try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,log:t=>logs.push(t),encoders:INTEL,esperar:sinEspera});await g.detectar();
  const r=await g.aplicar(true,partido());assert.equal(r.estado,'grabando');assert.equal(r.error,null);assert.equal(obs.estado.grabacion.activa,true);
  assert.equal(obs.estado.perfil.AdvOut.RecEncoder,H264_INTEL);assert.equal(obs.estado.encoderAplicado,H264_INTEL);
  assert.deepEqual(obs.estado.perfiles,['Sin Título'],'el perfil temporal se borra');assert.equal(obs.estado.perfilActual,'Sin Título');
  assert.ok(logs.some(l=>l.includes('OBS graba con '+H264_INTEL)));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('programa: codificador recién cambiado sin reiniciar OBS se aplica cambiando de perfil, sin probar otro',async()=>{
 const obs=avanzado(HEVC_M1,{encodersOk:[H264_INTEL],perfiles:['Sin Título','score']});await obs.pedir('SetProfileParameter',{parameterCategory:'AdvOut',parameterName:'RecEncoder',parameterValue:H264_INTEL});
 const dir=tmp();try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,encoders:INTEL,esperar:sinEspera});await g.detectar();
  assert.equal((await g.aplicar(true,partido())).estado,'grabando');assert.equal(obs.estado.cambiosPerfil,2);assert.equal(obs.estado.perfilActual,'Sin Título');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('programa: si ningún codificador graba no cree que graba, muestra el error y no reintenta en bucle',async()=>{
 let reloj=1_000_000;const obs=avanzado(HEVC_M1,{encodersOk:[]});const dir=tmp();
 try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,ahora:()=>reloj,encoders:INTEL,esperar:sinEspera,reintentoMs:30000});await g.detectar();
  await assert.rejects(g.aplicar(true,partido()),/la grabación no arranca/);const r=g.resumen();
  assert.equal(r.estado,'detenido');assert.match(r.error,/OBS NO graba/);assert.match(r.aviso,/OBS NO graba/);assert.equal(segmentosPartido(dir,901)[1]?.length||0,0);
  const fallos=obs.estado.grabacion.fallos;await g.aplicar(true,partido());assert.equal(obs.estado.grabacion.fallos,fallos,'no reintenta antes de 30 s');
  reloj+=31000;await assert.rejects(g.aplicar(true,partido()));assert.ok(obs.estado.grabacion.fallos>fallos);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('programa con OBS asíncrono: el archivo lleva el nombre del segmento y el formato del usuario se restaura después',async()=>{
 const obs=crearObsFalso({plugin:false,inicioDiferido:true});const dir=tmp();
 try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,esperar:sinEspera});await g.detectar();await g.aplicar(true,partido());
  assert.match(obs.estado.grabacion.archivo,/Cuervos vs 3 Leches - 1T parte 1 - OBS programa/);assert.equal(obs.estado.perfil.Output.FilenameFormatting,'%CCYY-%MM-%DD %hh-%mm-%ss');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('programa: si OBS ignoró el nombre, al detener renombra el archivo al del segmento sin pisar otro',async()=>{
 const obs=crearObsFalso({plugin:false});const dir=tmp();
 try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,esperar:sinEspera});await g.detectar();
  const original=obs.pedir;let ruta;g.pedir=async(t,d)=>{if(t==='SetProfileParameter'&&d.parameterName==='FilenameFormatting')return {};const r=await original(t,d);if(t==='StopRecord'){ruta=r.outputPath;fs.mkdirSync(join(dir,'obs'),{recursive:true});fs.writeFileSync(ruta,'video');}return r;};
  await g.aplicar(true,partido());await g.aplicar(false,partido({estado:'finalizado'}));
  const [s]=segmentosPartido(dir,901)[1];assert.match(s.archivo,/Cuervos vs 3 Leches - 1T parte 1 - OBS programa\.mkv$/);assert.ok(fs.existsSync(s.archivo));assert.ok(!fs.existsSync(ruta));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('programa: si ya existe un archivo con el nombre del segmento, el renombrado agrega " (2)" y no lo pisa',async()=>{
 const obs=crearObsFalso({plugin:false});const dir=tmp();
 try{const g=new GrabacionOBS({pedir:obs.pedir,carpeta:()=>dir,esperar:sinEspera});await g.detectar();
  const original=obs.pedir;g.pedir=async(t,d)=>{if(t==='SetProfileParameter'&&d.parameterName==='FilenameFormatting')return {};const r=await original(t,d);if(t==='StopRecord'){fs.mkdirSync(join(dir,'obs'),{recursive:true});fs.writeFileSync(r.outputPath,'video');}return r;};
  await g.aplicar(true,partido());const ocupado=join(dir,'obs',g.seg.nombre+'.mkv');fs.mkdirSync(join(dir,'obs'),{recursive:true});fs.writeFileSync(ocupado,'otro');
  await g.aplicar(false,partido({estado:'finalizado'}));
  const [s]=segmentosPartido(dir,901)[1];assert.match(s.archivo,/ - 1T parte 1 - OBS programa \(2\)\.mkv$/);assert.equal(fs.readFileSync(ocupado,'utf8'),'otro');assert.equal(fs.readFileSync(s.archivo,'utf8'),'video');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('cliente persistente: pedidos, eventos, errores y nombre de archivo seguro',async()=>{
 const obs=crearObsFalso();const c=new ObsCliente({WebSocketImpl:obs.WebSocket,reintentar:0});const ev=[];c.on('CurrentProgramSceneChanged',d=>ev.push(d.sceneName));
 await obs.pedir('CreateScene',{sceneName:'Partido'});await c.pedir('SetCurrentProgramScene',{sceneName:'Partido'});await new Promise(r=>setTimeout(r,5));
 assert.deepEqual(ev,['Partido']);assert.equal((await c.pedir('GetCurrentProgramScene')).currentProgramSceneName,'Partido');
 await assert.rejects(c.pedir('SetCurrentProgramScene',{sceneName:'Nada'}),/No existe/);assert.equal(c.conectado,true);c.cerrar();assert.equal(c.conectado,false);
 assert.equal(nombreSegmento({equipo_local:'A/B: "x"%',equipo_visitante:'C'},{periodo:2,n:3,fecha:new Date(2026,10,2)}),'2026-11-02 A B x vs C - 2T parte 3 - OBS limpio');
});
