import {cabecerasControl} from '../seguridad-local.mjs';
import {lineaError} from './linea-error.mjs';
import {PelotaClips} from './pelota-clips.mjs';
import {ClipsCamara} from './clips-camara.mjs';
import {CierreGrabacion} from './cierre-grabacion.mjs';
import {Asignaciones,prepararCamara,pedirOBS} from './camaras.mjs';
import {crearEscudos} from './escudos.mjs';
import {atenderVar} from './var-api.mjs';
import {ObsCliente,EVENTOS} from './obs-cliente.mjs';import {sinModoEstudio,prepararPartido,camaraEnPartido,cortarEnPartido,ESCENA_PARTIDO} from './obs-escenas.mjs';import {EstudioOBS,atenderEstudio,medidorOBS} from './estudio-obs.mjs';import {VarAire,atenderVarAire} from './var-aire.mjs';import {FuentesOBS} from './obs-fuentes.mjs';import {MarcadorAire,atenderMarcador} from './marcador-aire.mjs';import {ResumenAire,atenderResumen} from './resumen-aire.mjs';import {Fundido,atenderFundido} from './fundido.mjs';import {GIMBAL} from './opciones.mjs';import {GrabacionOBS,configurarPerfil} from './obs-grabacion.mjs';import {RegistroTimer} from './marcador-nativo.mjs';import {ejecutar as ffmpegEjecutar} from './media.mjs';
// Cerritos: TODO en una ventana (Windows y Mac). Arranca y vigila:
//   - un receptor por iPhone conectado por USB (recibir_iphone.py, puertos 8090, 8091, ...)
//   - el control del gimbal por Bluetooth (solo Windows: gimbal_ble.py; en el Mac lo hace la app TOKQI)
//   - el panel del gimbal (prueba_gimbal.mjs, 8095) y el director de OBS (main.mjs, 8096, cuando OBS responde)
// y sirve la ventana principal en http://127.0.0.1:8099/ con Director de escena y el selector Dia / Noche
// (cambia el modelo reiniciando solo el gimbal y el director).
// Uso: node cerritos.mjs [--abrir]   (--abrir: abre la ventana y apaga todo cuando se cierra)
import {liga} from './liga.mjs';import {Grabacion,FlujoVar,ladoVar} from './flujo.mjs';import {Iphones,partidoContexto} from './iphones.mjs';import {atenderDirector} from './director-api.mjs';
import {GooglePKCE,claveAnon} from './oauth.mjs';import {atenderAuth,hostLocal} from './auth-api.mjs';
import {crearVivo} from './vivo.mjs';import {createRequire} from 'node:module';
import {crearProduccion} from './produccion.mjs';import {atenderClips,servirVideo} from './clips-api.mjs';
import {OPCIONES} from './opciones.mjs';
import {KickCanal} from './kick.mjs';import {atenderKick} from './kick-api.mjs';import {TituloKick} from './kick-vivo.mjs';import {partidoVivo} from './completo-api.mjs';import {YoutubeOAuth} from './youtube.mjs';import {TransmisionYoutube} from './youtube-vivo.mjs';import {PartidosCompletos} from './partido-completo.mjs';import {atenderCompleto} from './completo-api.mjs';import {EditorLinea} from './linea-editor.mjs';import {ArranqueVar,estadoReceptor} from './var-arranque.mjs';
import {EnVivo,atenderEnVivo} from './en-vivo-director.mjs';import {rolesCamaras} from './en-vivo.mjs';import {FUENTE_HIGHLIGHT} from './en-vivo-media.mjs';
import {leerCronometro} from './cronometro.mjs';import {AvisoTransmision} from './transmision.mjs';import {marcadorGoles} from './goles.mjs';
import {perfilesModelo,argumentosModelo} from '../gimbal-director/live/perfiles_modelo.mjs';
import {MODOS_SEGUIMIENTO} from '../gimbal-director/live/modo_seguimiento.mjs';
import {leerSalida,guardarSalida,usarBle,argsReceptor,indicadorGimbal} from './gimbal-salida.mjs';
import {VideosNativa,rutaAyudante,listarVideos,mensaje as mensajeVideos} from './videos-nativa.mjs';
import {ModosIphone,resolverIphones,nombreUsb,appsAbiertas} from './iphones-conectados.mjs';
import {leerFuente,guardarFuente,usaApp,usaNativa,rutaCamaraNativa,parsearNativas,argsNativa,indicadorFuente,NOMBRES_FUENTE} from './camaras-fuente.mjs';
import {CamarasIgnoradas} from './camaras-ignoradas.mjs';
import {matarTodos} from './procesos.mjs';import {limpiarPerfilesViejos} from './diseno.mjs';
// El seguimiento IA usa onnxruntime-node, que no trae binario para Mac Intel. Si no carga, el Director funciona sin IA.
let rutaModelo=null,iaError=null;try{({rutaModelo}=await import('../gimbal-director/live/detector.mjs'));}catch(e){iaError=String(e.message).split('\n')[0];}
const IA_NO_DISPONIBLE='Seguimiento IA no disponible en este equipo';
import {spawn,execFile} from 'node:child_process';import http from 'node:http';import net from 'node:net';import fs from 'node:fs';
import {resolve,dirname,sep} from 'node:path';import {fileURLToPath} from 'node:url';import * as VAR from './var.mjs';import {Partido,texto as textoPartido} from './partido.mjs';
const APPS=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const LIVE=resolve(APPS,'gimbal-director/live'),RECEPTOR=resolve(APPS,'iphone-obs/windows-python/recibir_iphone.py');
VAR.usarWs(LIVE);let ffmpegOk=false,varOcupado=false;
const WIN=process.platform==='win32';
// Node para los procesos hijos (gimbal, director). La app de escritorio pasa su Node embebido (Electron con ELECTRON_RUN_AS_NODE).
const NODE=process.env.CERRITOS_NODE||'node';
// CERRITOS_PYTHON: Python del receptor (p. ej. un venv con PyAV para recibir H.264 del iPhone en vez de MJPEG)
const PY=process.env.CERRITOS_PYTHON||(WIN&&fs.existsSync('D:/futbol-bot/venv/Scripts/python.exe')?'D:/futbol-bot/venv/Scripts/python.exe':(WIN?'python':'python3'));
// contrasena de OBS: la guardada con setx OBS_PASSWORD (si el programa se abrio sin ella en el entorno)
if(WIN&&!process.env.OBS_PASSWORD){try{const {execFileSync}=await import('node:child_process');
 const m=execFileSync('reg',['query','HKCU\\Environment','/v','OBS_PASSWORD'],{windowsHide:true}).toString().match(/OBS_PASSWORD\s+REG_\w+\s+(.*)/);
 if(m)process.env.OBS_PASSWORD=m[1].trim();}catch{}}
// Mac (o si falta): archivo obs_password.txt junto a este programa (no se sube a git)
if(!process.env.OBS_PASSWORD){try{process.env.OBS_PASSWORD=fs.readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'obs_password.txt'),'utf8').trim();}catch{}}
const PUERTO=OPCIONES.puerto;const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const escudos=crearEscudos();
const GOOGLE=new GooglePKCE(liga,{callback:`http://127.0.0.1:${PUERTO}/auth/callback`});
// Datos locales (tokens, camaras, partidos): junto al programa, o donde diga CERRITOS_LOCAL_DIR (app de escritorio: carpeta del usuario).
const LOCAL_DIR=resolve(process.env.CERRITOS_LOCAL_DIR||resolve(dirname(fileURLToPath(import.meta.url)),'.local'))+(OPCIONES.sinDispositivos?'-'+PUERTO:'');
liga.archivoSesion=resolve(LOCAL_DIR,'liga-sesion.json');liga.archivoLocal=resolve(LOCAL_DIR,'planilla-extras.json');if(fs.existsSync(liga.archivoLocal))try{liga.extras=JSON.parse(fs.readFileSync(liga.archivoLocal,'utf8'));}catch{console.error('Planilla local dañada: se conserva el archivo. Revisa planilla-extras.json.');liga.archivoLocal=null;}
const PELOTA_CLIPS=new PelotaClips();
const ASIGNACIONES=new Asignaciones(resolve(LOCAL_DIR,'camaras.json'));
const IGNORADAS=new CamarasIgnoradas(resolve(LOCAL_DIR,'camaras-ignoradas.json'));
// iPhones con la app que sólo transmiten («No grabar en este iPhone»): misma lista guardada, otro archivo. La nativa graba en el Mac.
const SIN_GRABAR=new CamarasIgnoradas(resolve(LOCAL_DIR,'camaras-sin-grabar.json'));
// «iPhones conectados»: en el Mac cada iPhone elige app / cámara nativa / automático (iphones-conectados.mjs).
const MODOS_IPHONE=new ModosIphone(resolve(LOCAL_DIR,'camaras-modo.json'));let iphonesConectados=null;
const CONFIG_DIRECTOR=resolve(LOCAL_DIR,'director-camaras.json');
// Modo del seguimiento del gimbal (preciso | suave): se guarda aqui y se pasa al gimbal y al director; cambia en vivo.
const ARCHIVO_MODO=resolve(LOCAL_DIR,'seguimiento.json');
let modoSeguimiento=(()=>{try{const m=JSON.parse(fs.readFileSync(ARCHIVO_MODO,'utf8')).modo;if(MODOS_SEGUIMIENTO.includes(m))return m;}catch{}
 try{const m=JSON.parse(fs.readFileSync(resolve(LIVE,'config.json'),'utf8')).prediccion?.modo;if(MODOS_SEGUIMIENTO.includes(m))return m;}catch{}return 'preciso';})();
async function cambiarModoSeguimiento(m){if(!MODOS_SEGUIMIENTO.includes(m))throw Error('Modo desconocido');modoSeguimiento=m;
 fs.mkdirSync(LOCAL_DIR,{recursive:true});fs.writeFileSync(ARCHIVO_MODO,JSON.stringify({modo:m}));log('seguimiento: modo '+m);
 await Promise.all([[8095,'gimbal'],[8096,'director']].filter(([,n])=>hijos.has(n)).map(([p,n])=>fetch(`http://127.0.0.1:${p}/seguimiento/modo?m=${m}`,{method:'POST',headers:{'X-Cerritos':'1',...cabecerasControl()},signal:AbortSignal.timeout(1500)}).then(r=>{if(!r.ok)log(n+': no acepto el modo '+m);}).catch(()=>log(n+': no respondio al cambio de modo'))));}
// Salida del gimbal: 'ble' (Bluetooth del PC, como antes) | 'iphone' (por el cable USB al iPhone del gimbal). CCAM-GIMBAL.md
// Cámaras iPhone: app Cerritos Cámara por USB (como siempre) y/o cámara nativa de macOS (camaras-fuente.mjs).
const VIDEOS_NATIVA=new VideosNativa({ayudante:process.platform==='darwin'?rutaAyudante(APPS):null,archivoAuto:resolve(LOCAL_DIR,'copia-iphone.json'),log:t=>log(t)});
const CAMARA_NATIVA=rutaCamaraNativa(APPS),ARCHIVO_FUENTE=resolve(LOCAL_DIR,'camaras-fuente.json');let fuenteCamaras=leerFuente(ARCHIVO_FUENTE,process.env),nativas=new Set(),conteoCamaras={app:0,nativas:0};
async function cambiarFuenteCamaras(f){fs.mkdirSync(LOCAL_DIR,{recursive:true});guardarFuente(ARCHIVO_FUENTE,f);fuenteCamaras=f;log('cámaras iPhone: '+NOMBRES_FUENTE[f]);}
const ARCHIVO_SALIDA=resolve(LOCAL_DIR,'gimbal-salida.json');let salidaGimbal=leerSalida(ARCHIVO_SALIDA,process.env),estadoSalida=null;
const GIMBAL_BLE=['-u',resolve(APPS,'gimbal-director/windows/gimbal_ble.py')];
function aplicarSalidaGimbal(){if(OPCIONES.sinDispositivos||process.argv.includes('--sin-dispositivos'))return;
 if(GIMBAL&&usarBle(salidaGimbal,WIN)){if(!hijos.has('control gimbal (Bluetooth)'))lanzar('control gimbal (Bluetooth)',PY,GIMBAL_BLE,resolve(APPS,'gimbal-director/windows'));}else parar('control gimbal (Bluetooth)');
 // los receptores con otros argumentos (con/sin --gimbal) se reinician en la proxima vuelta de vigilarIphones
 for(const c of ASIGNACIONES.lista()){const n='iPhone '+(c.puerto-8089);if(hijos.has(n)&&argsHijo.get(n)!==claveCamara(c))parar(n);}}
async function cambiarSalidaGimbal(s){guardarSalida((fs.mkdirSync(LOCAL_DIR,{recursive:true}),ARCHIVO_SALIDA),s);salidaGimbal=s;log('gimbal: salida '+(s==='iphone'?'vía iPhone (USB)':'Bluetooth del PC'));aplicarSalidaGimbal();}
setInterval(async()=>{try{const r=await fetch('http://127.0.0.1:8767/estado',{headers:cabecerasControl(),signal:AbortSignal.timeout(700)});estadoSalida=r.ok?await r.json():null;}catch{estadoSalida=null;}},1000);
const YOUTUBE=new YoutubeOAuth({dir:LOCAL_DIR,callback:`http://127.0.0.1:${PUERTO}/youtube/callback`});
// Kick: el video va por OBS (ya con la clave de Kick); el Director sólo pone título y categoría del directo.
const KICK=new KickCanal({dir:LOCAL_DIR,callback:`http://localhost:${PUERTO}/kick/callback`});const YT_VIVO=new TransmisionYoutube({oauth:YOUTUBE});
const abrirNavegador=url=>new Promise((ok,fallo)=>{const cmd=WIN?'rundll32':process.platform==='darwin'?'open':'xdg-open';const args=WIN?['url.dll,FileProtocolHandler',url]:[url];try{execFile(cmd,args,{windowsHide:true,timeout:5000},e=>e?fallo(e):ok());}catch(e){fallo(e);}});
const hijos=new Map(),argsHijo=new Map(),ARRANQUE_VAR=new ArranqueVar({log:t=>log(t)});let modelo='v3',iphones=[],obsListo=false;const registro=[];
function log(t){const l=new Date().toLocaleTimeString('es-CL')+' '+t;registro.unshift(l);registro.length=Math.min(registro.length,60);console.log(l);}
// silencioso + alSalir: el que lanza decide qué registrar (el VAR anota el motivo una vez, no en cada reintento).
function camaraCmd(c){return nativas.has(c.udid)&&CAMARA_NATIVA?{cmd:CAMARA_NATIVA,args:argsNativa(c)}:{cmd:PY,args:argsReceptor(RECEPTOR,c,salidaGimbal)};}
const claveCamara=c=>{const {cmd,args}=camaraCmd(c);return JSON.stringify([cmd,...args]);};
function lanzar(nombre,cmd,args,cwd,{silencioso=false,alSalir=null}={}){parar(nombre);let p;try{p=spawn(cmd,args,{cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});}catch(e){log(nombre+': '+e.message);alSalir?.(e.message);return null;}
 const fin=t=>{if(hijos.get(nombre)===p){hijos.delete(nombre);if(!silencioso)log(`${nombre} se detuvo${t?': '+t:''}`);alSalir?.(t);}};
 // del error se muestra la linea util (no "Node.js v22...")
 let err='';p.stderr.on('data',d=>{err=(err+d).slice(-1500);});p.stdout.on('data',()=>{});
 p.on('exit',c=>fin(c?lineaError(err):''));p.on('error',e=>fin(e.message));
 hijos.set(nombre,p);if(!silencioso)log('arranca '+nombre);return p;}
// Si a los 10 s sigue vivo se mata (la cámara nativa puede tardar 8 s en terminar de guardar lo grabado).
function parar(nombre){const p=hijos.get(nombre);if(p){hijos.delete(nombre);try{p.kill();}catch{}setTimeout(()=>{if(p.exitCode==null&&p.signalCode==null)try{p.kill('SIGKILL');}catch{}},10000).unref();}}
// también ffmpeg (compilar, VAR, recortes) y Chrome sin ventana: en Windows no mueren solos con este proceso.
// La cola del editor deja de escribirse ANTES de cortar la compilación: así lo que esperaba en cola se retoma al reabrir.
function pararTodo(){for(const n of [...hijos.keys()])parar(n);try{EDITOR_LINEA?.cerrar();}catch{}try{COMPLETOS?.cerrar();}catch{}matarTodos();}
const abierto=puerto=>new Promise(r=>{const s=net.createConnection({host:'127.0.0.1',port:puerto});s.on('connect',()=>{s.destroy();r(true);});s.on('error',()=>r(false));s.setTimeout(800,()=>{s.destroy();r(false);});});
const listarApp=()=>new Promise(r=>{try{execFile(PY,[RECEPTOR,'--listar'],{windowsHide:true,timeout:15000},(e,out)=>r(((out||'').match(/^[0-9A-Fa-f-]{20,}/gm))||[]));}catch{r([]);}});
const listarNativas=()=>new Promise(r=>{if(!usaNativa(fuenteCamaras)||!CAMARA_NATIVA)return r([]);try{execFile(CAMARA_NATIVA,['--listar'],{timeout:15000},(e,out)=>r(parsearNativas(out)));}catch{r([]);}});
// Las cámaras ignoradas (botón «Ignorar esta cámara») no se cuentan ni se conectan.
const POR_IPHONE=()=>process.platform==='darwin'&&!!CAMARA_NATIVA&&!OPCIONES.sinDispositivos;
const listarNativasTodas=()=>new Promise(r=>{try{execFile(CAMARA_NATIVA,['--listar'],{timeout:15000},(e,out)=>r(parsearNativas(out)));}catch{r([]);}});
// Sólo se sondea la app (puerto 2345) de los iPhones en «automático» que aún no tienen receptor conectado: el sondeo
// abre y cierra una conexión, y hacerlo con la app ya en uso la haría parpadear «Director conectado».
const NATIVAS_PREVIAS={};
async function listarPorIphone(){
 const [u,n0]=await Promise.all([listarApp(),listarNativasTodas()]),nombres={};await Promise.all(u.map(async x=>{nombres[x]=await nombreUsb(x);}));
 const conectadas=new Set((CAMARAS.estados||[]).filter(c=>c.conectado&&!c.nativa).map(c=>c.udid));
 const sondeo=await appsAbiertas(u.filter(x=>!conectadas.has(x)&&MODOS_IPHONE.de(x,'auto')==='auto')),appAbierta={};for(const x of u)appAbierta[x]=conectadas.has(x)||!!sondeo[x];
 const r=resolverIphones({usb:u,nombres,nativas:n0,modos:MODOS_IPHONE,appAbierta,previas:NATIVAS_PREVIAS});iphonesConectados=r.filas;
 const a=IGNORADAS.filtrar(r.usar.app),n=IGNORADAS.filtrar(r.usar.nativas);nativas=new Set(n.map(d=>d.udid));conteoCamaras={app:a.length,nativas:n.length};return [...a,...n];
}
const listar=async()=>{if(POR_IPHONE())return listarPorIphone();iphonesConectados=null;const [a0,n0]=await Promise.all([usaApp(fuenteCamaras)?listarApp():[],listarNativas()]),a=IGNORADAS.filtrar(a0),n=IGNORADAS.filtrar(n0);nativas=new Set(n.map(d=>d.udid));conteoCamaras={app:a.length,nativas:n.length};return [...a,...n];};
// Solo se cierran los procesos hijos de esta ventana; otras ramas pueden estar trabajando.
const receptoresAjenos=new Map();
async function vigilarIphones(){while(true){const ahora=await listar(),antes=JSON.stringify(ASIGNACIONES.lista());
 ASIGNACIONES.detectar(ahora);iphones=ahora;
 for(const c of ASIGNACIONES.lista()){const n='iPhone '+(c.puerto-8089);
  if(!c.conectado){parar('VAR '+n);parar(n);ARRANQUE_VAR.olvidar('VAR '+n);continue;}
  const {cmd,args}=camaraCmd(c),clave=claveCamara(c);if(hijos.has(n)&&argsHijo.get(n)!==clave)parar(n);
  // Si el puerto ya lo atiende un receptor que quedó de una sesión anterior (en Windows los hijos no mueren con el
  // Director), se usa ese: lanzar otro ahora falla al abrir el puerto (antes los dos lo compartían) y se relanzaba cada
  // 5 s llenando el registro. Se avisa a la segunda vuelta seguida, para no confundirlo con el propio receptor cerrándose.
  if(hijos.has(n))receptoresAjenos.delete(n);
  else if(await abierto(c.puerto)){const v=(receptoresAjenos.get(n)||0)+1;receptoresAjenos.set(n,v);
   if(v===2)log(n+': el puerto '+c.puerto+' ya lo atiende un receptor de una sesión anterior; se usa ese. Si no llega imagen, cierra los python que quedaron ('+(WIN?'Administrador de tareas':'Monitor de Actividad')+').');}
  else{receptoresAjenos.delete(n);if(lanzar(n,cmd,args,dirname(cmd===PY?RECEPTOR:cmd)))argsHijo.set(n,clave);}
  // VAR sólo con video confirmado por el receptor y, si ffmpeg muere, con espera creciente (var-arranque.mjs).
  const nv='VAR '+n;if(ffmpegOk&&!hijos.has(nv)&&await abierto(c.puerto)&&ARRANQUE_VAR.decidir(nv,await estadoReceptor(c.puerto)).lanzar&&lanzar(nv,VAR.FFMPEG,VAR.argsBuffer(c.puerto,VAR.carpetaCam(n)),APPS,{silencioso:true,alSalir:t=>ARRANQUE_VAR.murio(nv,t)}))ARRANQUE_VAR.lanzado(nv);
 }
 if(antes!==JSON.stringify(ASIGNACIONES.lista())){if(iphones.length)lanzarGimbal();if(obsListo){directorFallos=0;directorPausaHasta=0;await lanzarDirector();}}
 await sleep(5000);}}
const puertosCam=()=>ASIGNACIONES.lista().filter(c=>c.conectado).map(c=>c.puerto).join(',');
function lanzarGimbal(){if(!GIMBAL)return;if(!iphones.length||!rutaModelo)return;const c=ASIGNACIONES.lista().find(c=>c.gimbal&&c.conectado);if(!c){parar('gimbal');return;}
 const p=lanzar('gimbal',NODE,['prueba_gimbal.mjs',...argumentosModelo(modelo),'--modo',modoSeguimiento,'--fuente','http://127.0.0.1:'+c.puerto,'--camaras',puertosCam(),'--puerto','8095'],LIVE);
 (async()=>{for(let i=0;i<60&&hijos.get('gimbal')===p;i++){await sleep(500);try{const r=await fetch('http://127.0.0.1:8095/seguir?on=true',{method:'POST',headers:{'X-Cerritos':'1',...cabecerasControl()},signal:AbortSignal.timeout(600)});if(r.ok){log('Seguimiento automático activo; control manual en TOKQI.');return;}}catch{}}})().catch(e=>log(e.message));}
let preparandoDirector=false;
let directorFallos=0,directorPausaHasta=0;
async function lanzarDirector(){if(preparandoDirector)return;preparandoDirector=true;try{
 const cfg=JSON.parse(fs.readFileSync(resolve(LIVE,'config.dos.json'),'utf8'));
 cfg.model=resolve(LIVE,cfg.model);cfg.cameras=ASIGNACIONES.lista().filter(c=>c.conectado).map(c=>({id:c.id,gimbal:c.gimbal,source:c.fuente,scene:c.escena,url:'http://127.0.0.1:'+c.puerto}));
 for(const c of ASIGNACIONES.lista().filter(c=>c.conectado))await prepararCamara({...c,audio:!nativas.has(c.udid)},pedirOBS,ASIGNACIONES.lista().map(c=>c.fuente));
 // Todas las cámaras, también las desconectadas: si no, la que estaba al aire quedaba encendida debajo de la nueva.
 cfg.escenasCamaras=ASIGNACIONES.lista().map(c=>c.escena);
 if(USAR_PARTIDO){cfg.escenaPartido=ESCENA_PARTIDO;await prepararEscenaPartido();}
 if(cfg.prediccion!==false)cfg.prediccion={...(cfg.prediccion||{}),modo:modoSeguimiento};
 fs.mkdirSync(LOCAL_DIR,{recursive:true});fs.writeFileSync(CONFIG_DIRECTOR,JSON.stringify(cfg,null,2));
 if(rutaModelo){const t0=Date.now();lanzar('director',NODE,['main.mjs',...argumentosModelo(modelo),'--config',CONFIG_DIRECTOR],LIVE,{silencioso:directorFallos>=3,alSalir:m=>{
  if(Date.now()-t0>30000){directorFallos=0;return;}
  directorFallos++;if(directorFallos>=3){directorPausaHasta=Date.now()+60000;if(directorFallos===3)log('El director automático se cae al arrancar ('+(m||'sin mensaje')+'). Se reintenta cada 1 min, sin tocar OBS mientras tanto. Los cortes manuales siguen.');}}});}
 }catch(e){log('Cámaras OBS: '+e.message);}finally{preparandoDirector=false;}}
// --- OBS: perfil HQ + bufer, escena "Partido" y grabacion LIMPIA (Source Record) — obs-grabacion.mjs / obs-escenas.mjs
const USAR_PARTIDO=process.env.CERRITOS_ESCENA_PARTIDO!=='0';let camaraPartido=null;
let WS_OBS=globalThis.WebSocket;if(!WS_OBS)try{WS_OBS=createRequire(resolve(LIVE,'package.json'))('ws');}catch{}
const OBS_CLI=new ObsCliente({WebSocketImpl:WS_OBS,eventos:EVENTOS.Scenes|EVENTOS.Outputs|EVENTOS.SceneItems|EVENTOS.Vendors|EVENTOS.Ui});const pedirCli=(t,d)=>OBS_CLI.pedir(t,d);
const GRAB_OBS=new GrabacionOBS({pedir:pedirCli,carpeta:p=>PRODUCCION.biblioteca(p).dir,log,remuxar:async f=>{await ffmpegEjecutar(['-i',f,'-map','0','-c','copy','-movflags','+faststart',f.replace(/\.mkv$/i,'.mp4')]);log('Grabación OBS pasada a MP4: '+f.replace(/\.mkv$/i,'.mp4'));}});
OBS_CLI.on('CurrentProgramSceneChanged',d=>GRAB_OBS.alCambiarPrograma(d.sceneName).catch(e=>log('OBS: '+e.message)));
OBS_CLI.on('Conectado',()=>OBS_CLI.pedir('GetStreamStatus').then(d=>{obsTransmitiendo=!!d.outputActive;avisarTransmision();KICK_TITULO.obs(d);},()=>{}));
OBS_CLI.on('Conectado',()=>GRAB_OBS.reconectado().then(()=>OBS_CLI.pedir('GetCurrentProgramScene')).then(d=>GRAB_OBS.alCambiarPrograma(d.currentProgramSceneName)).catch(()=>{}));
const apagarModoEstudio=()=>sinModoEstudio(pedirCli).then(si=>{if(si)log('OBS estaba en modo estudio: se apagó para que los cortes del Director salgan al aire.');}).catch(e=>log('OBS modo estudio: '+e.message));
OBS_CLI.on('Conectado',apagarModoEstudio);OBS_CLI.on('StudioModeStateChanged',d=>{if(d?.studioModeEnabled)apagarModoEstudio();});
const FUNDIDO=new Fundido({pedir:pedirCli,escena:ESCENA_PARTIDO,url:'http://127.0.0.1:'+PUERTO+'/fundido',log});
async function prepararEscenaPartido(){const r=await prepararPartido(pedirCli,ASIGNACIONES.lista(),{marcadorPropio:'http://127.0.0.1:'+PUERTO+'/marcador-aire'});await FUNDIDO.preparar(r.marcador).catch(e=>log('Transición: '+e.message));r.avisos.forEach(a=>log('OBS: '+a));return r;}
async function prepararObs(){try{await OBS_CLI.conectar();
  const p=await configurarPerfil(pedirCli);p.cambios.forEach(c=>log('OBS perfil: '+c));p.avisos.forEach(a=>log('OBS: '+a));
  if(USAR_PARTIDO&&ASIGNACIONES.lista().length)await prepararEscenaPartido();
  await GRAB_OBS.detectar();
 }catch(e){log('OBS (grabación limpia): '+e.message);}}
async function vigilarObs(){while(true){const antes=obsListo;obsListo=await abierto(4455);
 if(obsListo&&!hijos.has('director')&&iphones.length&&(rutaModelo||!antes)&&Date.now()>=directorPausaHasta)await lanzarDirector();
 if(obsListo&&!antes)prepararObs().then(()=>VAR.obsActivarRepeticion()).then(log,e=>log('VAR: OBS '+e.message));
 await sleep(4000);}}
async function cortarCamara(id){const c=ASIGNACIONES.lista().find(c=>c.id===id),estado=c&&(await CAMARAS.estado()).find(p=>p.puerto===c.puerto);
 if(!c?.conectado||!estado?.conectado)throw Error('Sin cámara: revisa el iPhone y su cable USB.');
 // El corte del director usa el mismo ID del archivo generado, también con un solo iPhone.
 const r=await fetch('http://127.0.0.1:8096/cortar?id='+encodeURIComponent(c.id),{method:'POST',headers:{'X-Cerritos':'1',...cabecerasControl()},signal:AbortSignal.timeout(2500)});
 if(!r.ok)throw Error('OBS no confirmó el corte.');return {ok:true,id:c.id,escena:c.escena,puerto:c.puerto};}
// clip del VAR: las camaras (siempre) + lo que salio al aire (si OBS tiene el bufer de repeticion encendido)
// hasta (solo el VAR): instante del pedido; el clip termina ahí aunque se corte más tarde (var.mjs). Sin él, jugadas y
// goles se cortan hasta ahora y solo con las cámaras cuyo búfer está vivo, como siempre.
// La repetición de OBS se pide al tiro, antes de esperar a otro clip y de extraer los iPhones (var.mjs obsGuardarRepeticion).
// Una a la vez: dos pedidos seguidos podían quedarse con el mismo archivo de OBS.
let colaOBS=Promise.resolve();const salvarOBS=()=>{const p=colaOBS.then(()=>VAR.obsSalvarRepeticion());colaOBS=p.catch(()=>{});return p;};
async function sacarVar(min,{hasta=null}={}){const salvado=obsListo?salvarOBS():null;salvado?.catch(()=>{});while(varOcupado)await sleep(100);varOcupado=true;
 try{const vivas=[...hijos.keys()].filter(n=>n.startsWith('VAR ')).map(n=>n.slice(4));
  // VAR: también la cámara cuyo ffmpeg del búfer se cayó hace instantes (lo ya escrito en disco sirve igual).
  const camaras=hasta?[...new Set([...vivas,...ASIGNACIONES.lista().map(c=>'iPhone '+(c.puerto-8089)).filter(n=>fs.existsSync(VAR.carpetaCam(n)))])]:vivas;
  if(!ffmpegOk)return {error:'falta ffmpeg (Mac: brew install ffmpeg)'};
  const r=await VAR.sacarClip(camaras,min,hasta);r.obs=false;
  if(salvado||obsListo){try{await VAR.obsGuardarRepeticion(r.carpeta,min*60,hasta,salvado);r.obs=true;}catch(e){r.errores.push('al aire: '+e.message);}}
  if(!r.hechos.length&&!r.obs){fs.rmSync(r.carpeta,{recursive:true,force:true});
   return {error:'no hay video guardado todavía'+(r.errores.length?' ('+r.errores.join('; ')+')':'')};}
  // Lo que antes se callaba cuando al menos una cámara salía bien: una cámara que falta o cuyo video quedó atrás.
  const faltas=[...(r.atrasos||[]),...r.errores.filter(e=>!e.startsWith('al aire'))];if(hasta&&faltas.length)r.aviso='Revisa las cámaras: '+faltas.join('; ')+'.';
  log(`VAR ${r.momento}: ${r.hechos.length} cámara(s)${r.obs?' + al aire':''}, ${r.segundos} s${faltas.length?' · '+faltas.join('; '):''}`);return r;}
 finally{varOcupado=false;}}
// --- Partido en vivo (pagina de la liga): el iPhone graba solo segun el cronometro (reglas en partido.mjs).
const TIMER_URL=process.env.CERRITOS_TIMER_URL||'https://ligacerritos.cl/api/en-vivo/timer';
const auto={grabar:true,var:true,cartel:true};const PARTIDO=new Partido();let partido=null,partidoErr='';
const configVar={minutos:.5,max:VAR.MAX_MIN};
const GRABACION=new Grabacion();const CIERRE=new CierreGrabacion();
const CAMARAS=new Iphones(()=>ASIGNACIONES.lista().filter(c=>c.conectado).map(c=>c.puerto),{identidad:p=>ASIGNACIONES.lista().find(c=>c.puerto===p),noGrabar:p=>{const c=ASIGNACIONES.lista().find(c=>c.puerto===p);return !!c&&!nativas.has(c.udid)&&SIN_GRABAR.tiene(c.udid);},contexto:()=>partidoContexto({sesion:liga.estadoSesion(),partido,actual:liga.actual}),alAviso:log});
let sharpMini=null;try{sharpMini=createRequire(resolve(LIVE,'package.json'))('sharp');}catch{}
const VIVO=crearVivo({puertos:()=>CAMARAS.puertos(),miniatura:b=>sharpMini?sharpMini(b).resize({width:640,withoutEnlargement:true}).jpeg({quality:65}).toBuffer():b,
 tomar:async()=>{const leer=async(puerto)=>{try{const r=await fetch(`http://127.0.0.1:${puerto}/estado`,{headers:cabecerasControl(),signal:AbortSignal.timeout(500)});return r.ok?await r.json():null;}catch{return null;}};
  const [director,gimbal]=await Promise.all([hijos.has('director')?leer(8096):null,hijos.has('gimbal')?leer(8095):null]);return {director,gimbal};}});
// Aviso a la liga: el partido esta AL AIRE si OBS transmite o si Cerritos lo graba (la pausa del VAR no corta el aviso).
let obsTransmitiendo=false;
const AVISO_TX=new AvisoTransmision({enviar:b=>liga.mock||!liga.estadoSesion().conectado?{omitido:true}:liga.transmisionEstado(b),log});
const avisarTransmision=()=>{try{const fid=(partido||liga.actual)?.fixture_id;AVISO_TX.paso({partido_id:fid,en_vivo:obsTransmitiendo||GRABACION.sinVar()===true,url_youtube:YT_VIVO.urlEnVivo(fid)||undefined});}catch(e){log('Aviso de transmisión: '+e.message);}};
// Kick: título y categoría al salir al aire por OBS y cada vez que empieza otro partido, sin cortar OBS (kick-vivo.mjs).
const KICK_TITULO=new TituloKick({kick:KICK,elegir:()=>partidoVivo(COMPLETOS),log});
OBS_CLI.on('StreamStateChanged',d=>{obsTransmitiendo=!!d.outputActive;avisarTransmision();KICK_TITULO.obs(d);});OBS_CLI.on('Desconectado',()=>{KICK_TITULO.desconectado();if(obsTransmitiendo){obsTransmitiendo=false;avisarTransmision();}});
async function aplicarGrabacion(){avisarTransmision();if(FLUJO.activo)CAMARAS.individuales.clear();if(obsListo&&GRAB_OBS.modo)GRAB_OBS.aplicar(GRABACION.deseado(),partido||liga.actual).catch(e=>log('OBS grabación: '+e.message));await CAMARAS.aplicar(()=>GRABACION.deseado());}
let directorAntes=null,escenaAntes=null;
async function modoDirector(auto){const r=await fetch('http://127.0.0.1:8096/modo?auto='+auto,{method:'POST',headers:{'X-Cerritos':'1',...cabecerasControl()},signal:AbortSignal.timeout(2000)});if(!r.ok)throw Error('No se pudo suspender el director.');}
// Suspende el director automático de cámaras mientras dura el VAR. Puede no estar (equipo sin IA, reiniciándose, caído):
// el VAR no depende de él. Antes un 8096 sin respuesta botaba el VAR entero ("fetch failed", sin clip).
async function prepararVar(){
 await PRODUCCION.repeticion.interrumpir();
 if(!obsListo||directorAntes!==null)return;
 // 800 ms: un director vivo responde en milisegundos; uno caído no debe atrasar el VAR (en Windows un puerto cerrado tarda ~2 s en rechazar).
 try{const r=await fetch('http://127.0.0.1:8096/estado',{headers:cabecerasControl(),signal:AbortSignal.timeout(800)});if(!r.ok)throw Error('HTTP '+r.status);
  const d=await r.json();escenaAntes=VAR_AIRE.activo?VAR_AIRE.antes:d.programa||d.escena||null;await modoDirector(false);directorAntes=!!d.auto;}
 catch(e){directorAntes=null;escenaAntes=null;log('VAR: el director de cámaras no responde ('+e.message+'); el clip se guarda igual.');}
}
// Al pedir el VAR (desde aquí o desde la planilla) sale solo el cartel «Revisión de VAR»; se quita al resolverlo. Va después de
// cortar una repetición en curso y no hace esperar al clip.
function mostrarCartelVar(){if(!auto.cartel||!OBS_CLI.conectado)return;(async()=>{if(ENVIVO.alAire)await ENVIVO.volver();await VAR_AIRE.cartel();})().catch(e=>log('Cartel del VAR: '+e.message));}
const FLUJO=new FlujoVar(GRABACION,{
 estaGrabando:async()=>(await CAMARAS.estado()).some(c=>c.grabando),
 aplicarGrabacion:()=>aplicarGrabacion(),
 sacarClip:async(min,{hasta=null}={})=>{await prepararVar();mostrarCartelVar();const r=await sacarVar(min,{hasta});if(!r.error){const c=await PRODUCCION.guardarResultado('var',r,{equipo:FLUJO.lado||FLUJO.opciones?.equipo||null});r.bibliotecaId=c.id;
   // el equipo se eligió mientras se guardaba el clip: el archivo toma su nombre igual
   if(FLUJO.lado&&c.equipo!==FLUJO.lado)try{PRODUCCION.biblioteca().equipoVar(c.id,FLUJO.lado);}catch(e){log('VAR: '+e.message);}}return r;},
 equipoElegido:async(lado,clip)=>{if(clip?.bibliotecaId)PRODUCCION.biblioteca().equipoVar(clip.bibliotecaId,lado);},
 reproducir:async(clip,opciones)=>{if(opciones?.alAire&&obsListo)try{await VAR_AIRE.terminar({rapido:true});const b=PRODUCCION.biblioteca(),c=b.clip(clip.bibliotecaId);await VAR.obsReproducir({carpeta:b.dir,archivo:c.archivo},escenaAntes);}catch(e){log('VAR en ventana; OBS: '+e.message);}},
 // Cada paso por separado: que el director de cámaras no responda no impide devolver la escena de OBS (ni al revés).
 volver:async()=>{const fallos=[];
  if(obsListo){try{await VAR_AIRE.terminar();}catch(e){fallos.push('análisis: '+e.message);}try{await VAR.obsVolver();}catch(e){fallos.push('escena: '+e.message);}
   if(directorAntes!==null)try{await modoDirector(directorAntes);}catch(e){fallos.push('director de cámaras: '+e.message);}}
  directorAntes=null;if(fallos.length)throw Error(fallos.join('; '));},
 avisarLiga:async(estado,opciones)=>{if(liga.mock)return liga.cambiarEstado(estado,{...opciones,interno:true});if(!liga.estadoSesion().conectado)throw Error('Inicia sesión en la liga para marcar el VAR.');await liga.partidoActual();await liga.cambiarEstado(estado,opciones);}
},log);
const PRODUCCION=crearProduccion({marcoUrl:'http://127.0.0.1:'+PUERTO+'/repeticion-marco',guardarPelota:(b,c,hasta)=>PELOTA_CLIPS.guardar(b,c,hasta),fuenteVivo:escena=>escena===ESCENA_PARTIDO?ASIGNACIONES.lista().find(c=>c.escena===camaraPartido)?.fuente||ESCENA_PARTIDO:ASIGNACIONES.lista().find(c=>c.escena===escena)?.fuente,partido:()=>partido||liga.actual,extraer:sacarVar,limpiarExtraido:r=>{const dir=resolve(r.carpeta);if(dir.startsWith(resolve(VAR.CLIPS)+sep))fs.rmSync(dir,{recursive:true,force:true});},enVar:()=>FLUJO.activo,log,observar:async()=>{try{if(OPCIONES.sinDispositivos)throw Error('Sin dispositivos.');const d=await(await fetch('http://127.0.0.1:8096/estado',{headers:cabecerasControl(),signal:AbortSignal.timeout(1000)})).json(),c=d.camaras.find(c=>c.alAire),cfg=JSON.parse(fs.readFileSync(CONFIG_DIRECTOR,'utf8')),fuente=cfg.cameras.find(k=>k.id===c?.id),puerto=Number(new URL(fuente?.url||'http://localhost').port),i=CAMARAS.estados.findIndex(c=>c.puerto===puerto);return {camara:i>=0?'iPhone '+(puerto-8089):'Al aire',escena:d.escena,fps:CAMARAS.estados[i]?.fps||60};}catch{return {camara:iphones.length===1?'iPhone '+(ASIGNACIONES.lista().find(c=>c.conectado).puerto-8089):'Al aire',fps:60};}}});
const finalesHighlight=new Set();const REG_TIMER=new RegistroTimer(p=>PRODUCCION.biblioteca(p).dir);
const COMPLETOS=new PartidosCompletos({produccion:PRODUCCION,liga,oauth:YOUTUBE,partido:()=>partido||liga.actual,seleccionado:()=>liga.estadoSesion().conectado?liga.actual:partido||liga.actual,puertos:()=>CAMARAS.puertos(),dir:LOCAL_DIR,log});
const CLIPS_CAMARA=new ClipsCamara({puertos:()=>CAMARAS.puertos(),partido:()=>partido||liga.actual,biblioteca:p=>PRODUCCION.biblioteca(p),log});
COMPLETOS.cronometro=()=>partido;// partidoVivo (Kick y YouTube): el partido en juego manda
COMPLETOS.clipsPrioritarios=()=>CLIPS_CAMARA.prioridad;
if(!OPCIONES.sinDispositivos)CLIPS_CAMARA.iniciar();
const EDITOR_LINEA=new EditorLinea({completos:COMPLETOS,log});
COMPLETOS.iniciar();
// Sesión de la liga guardada: se retoma sola al abrir (un segundo intento por si el Mac aún no tenía red).
const retomarLiga=intento=>liga.restaurarSesion().then(s=>{if(s.conectado)log('Liga: sesión retomada ('+(s.usuario||'cuenta guardada')+').');},e=>{log('Liga: no se pudo retomar la sesión guardada: '+e.message);if(intento<2&&fs.existsSync(liga.archivoSesion))setTimeout(()=>retomarLiga(intento+1),20000).unref();});
if(!OPCIONES.sinDispositivos)retomarLiga(1);
// FASE B: flujo en vivo automático (en-vivo-director.mjs). El corte de 7 min detiene y vuelve a grabar los dos iPhones.
async function cortarGrabacion(){CAMARAS.individuales.clear();await CAMARAS.aplicar(()=>false);await CAMARAS.aplicar(()=>GRABACION.deseado());}
const ENVIVO=new EnVivo({completos:COMPLETOS,editor:EDITOR_LINEA,dir:LOCAL_DIR,log,camaras:()=>rolesCamaras(ASIGNACIONES.lista(),CAMARAS.estados),
 bufferDe:n=>{const d=VAR.carpetaCam(n);return hijos.has('VAR '+n)||fs.existsSync(d)?d:null;},cortarGrabacion,obs:{listo:()=>obsListo,pedir:pedirCli}});
OBS_CLI.on('MediaInputPlaybackEnded',d=>{if(d?.inputName===FUENTE_HIGHLIGHT&&ENVIVO.alAire)ENVIVO.volver().catch(e=>log('Highlight: '+e.message));});
// Pestaña Director estilo OBS (estudio-obs.mjs): preparar a la izquierda, al aire a la derecha.
const VAR_AIRE=new VarAire({pedir:pedirCli,listo:()=>OBS_CLI.conectado,vigente:()=>FLUJO.activo&&FLUJO.fase!=='reanudando',respaldo:ESCENA_PARTIDO,url:'http://127.0.0.1:'+PUERTO+'/var-aire',log,clip:()=>{const id=FLUJO.activo&&FLUJO.clip?.bibliotecaId;try{return id?PRODUCCION.biblioteca().clip(id):null;}catch{return null;}}});
const RESUMEN=new ResumenAire({pedir:pedirCli,listo:()=>OBS_CLI.conectado,respaldo:ESCENA_PARTIDO,url:'http://127.0.0.1:'+PUERTO+'/resumen-aire',log,escudos,partido:()=>partido||liga.actual,biblioteca:p=>PRODUCCION.biblioteca(p),partidos:()=>liga.partidos(),
 bloqueo:()=>FLUJO.activo?'Hay un VAR en curso.':PRODUCCION.repeticion.actual?'Hay una repetición al aire: córtala primero.':ENVIVO.alAire?'El highlight está al aire: córtalo primero.':null,
 datos:async p=>{const j=COMPLETOS.trabajos.get(String(p.fixture_id))||COMPLETOS.abrir(p),r=await EDITOR_LINEA.datosResumen(j);return {...r.datos,mvp:r.mvp};}});
OBS_CLI.on('CurrentProgramSceneChanged',d=>RESUMEN.alCambiarEscena(d.sceneName));
const MARCADOR_AIRE=new MarcadorAire({partido:()=>partido||(liga.mock?liga.actual:null),liga,escudos,anon:claveAnon,dir:LOCAL_DIR,log});
const ESTUDIO=new EstudioOBS({extra:()=>({repeticion:PRODUCCION.repeticion.resumen(),resumen:!!RESUMEN.activo}),
 despejar:async()=>{await PRODUCCION.repeticion.cancelar();if(ENVIVO.alAire)await ENVIVO.volver();if(RESUMEN.activo)await RESUMEN.terminar();},pedir:pedirCli,conectado:()=>OBS_CLI.conectado,medidor:medidorOBS(WS_OBS),escenaPartido:USAR_PARTIDO?ESCENA_PARTIDO:null,log,
 bloqueo:()=>FLUJO.activo?'Hay un VAR en curso: termínalo antes de cambiar lo que está al aire.':null,
 // Sin el director automático (equipo sin IA o reiniciándose) el corte se hace igual, directo en «Partido».
 cortar:async id=>{const c=ASIGNACIONES.lista().find(c=>c.id===id),sale=USAR_PARTIDO&&c?await camaraEnPartido(pedirCli,ASIGNACIONES.lista().map(c=>c.escena)).catch(()=>null):null;return FUNDIDO.pasar(sale!==c?.escena?sale:null,async()=>{if(hijos.has('director'))try{return await cortarCamara(id);}catch(e){if(!/fetch failed|timeout|aborted/i.test(e.message+' '+e.name))throw e;}
  if(!c?.conectado||!(await CAMARAS.estado()).find(p=>p.puerto===c.puerto)?.conectado)throw Error('Sin cámara: revisa el iPhone y su cable USB.');
  if(USAR_PARTIDO)await cortarEnPartido(pedirCli,c.escena,ASIGNACIONES.lista().map(c=>c.escena));return {ok:true,id,escena:c.escena};});}});
let ultimoPartidoVigente=null;
async function vigilarPartido(){while(true){let t;KICK_TITULO.paso(partido);
 try{
  // Una sesion simulada usa solo su cronometro: nunca mezcla el fixture demo con el real.
  t=await leerCronometro({liga,sinDispositivos:OPCIONES.sinDispositivos,url:TIMER_URL});
  partido=t;partidoErr='';if(t&&t.estado!=='no_iniciado')try{REG_TIMER.paso(t);}catch(e){log('Registro del timer: '+e.message);}
 }catch(e){partidoErr=e.message;await aplicarGrabacion().catch(e=>log(e.message));await sleep(2000);continue;}
 try{COMPLETOS.paso(t);}catch(e){log('Partido completo: '+e.message);}
 const d=PARTIDO.paso(t,Date.now(),{autoGrabar:auto.grabar,autoVar:auto.var});d.eventos.forEach(log);CIERRE.segundos=COMPLETOS.cierreSegundos(t?.fixture_id);d.grabar=CIERRE.paso(t,d.grabar,Date.now(),GRABACION.deseado()===true);
 const cerrado=t?.estado==='finalizado'?t:d.eventos.some(e=>e.startsWith('partido: detener'))?ultimoPartidoVigente:null;
 if(cerrado&&!finalesHighlight.has(cerrado.fixture_id)){finalesHighlight.add(cerrado.fixture_id);const p={...cerrado};if(String(liga.actual?.fixture_id)===String(p.fixture_id)){try{const planilla=await liga.plantel(p.fixture_id);const m=marcadorGoles(planilla.goles);p.goles_local=m.local;p.goles_visitante=m.visita;}catch(e){log('Marcador final: '+e.message);}}PRODUCCION.finalizar(p);RESUMEN.terminado(p);}
 RESUMEN.paso(t);
 if(t)ultimoPartidoVigente=t;
 if(auto.grabar||d.grabar===false){if(t?.estado==='entretiempo'&&GRABACION.estadoPartido!=='entretiempo'||t?.estado==='corriendo'&&GRABACION.estadoPartido==='entretiempo')CAMARAS.individuales.clear();GRABACION.partido(d.grabar,t?.estado);}
 await FLUJO.timer(t);
 try{ENVIVO.paso(t,{grabar:GRABACION.deseado(),terminado:d.eventos.some(e=>e.startsWith('partido: detener'))});}catch(e){log('En vivo: '+e.message);}
 // var_equipo_activo llega como "local"/"visita" o como el NOMBRE del equipo (así lo guarda el sitio): ladoVar lo resuelve.
 if(d.var&&!FLUJO.activo)FLUJO.pedir('pagina',configVar.minutos,{lado:ladoVar(t?.var_equipo_activo,t),equipo:t?.var_equipo_activo||null}).catch(e=>log('VAR: '+e.message));
 if(GRABACION.deseado()!==null)await aplicarGrabacion().catch(e=>log(e.message));
 await sleep(2000);
}}
function cambiarModelo(m){if(m===modelo)return;modelo=m;log('modelo '+m+' ('+perfilesModelo[m]+')');
 if(hijos.has('gimbal'))lanzarGimbal();if(hijos.has('director'))lanzarDirector();}

const PAGINA=fs.readFileSync(new URL('./director.html',import.meta.url),'utf8');
// ventana propia (sin barra del navegador) con perfil propio: el navegador termina al cerrarla y entonces se apaga todo.
// Windows: Edge (viene con Windows). Mac: Chrome o Edge si estan instalados; si no, el navegador normal (cerrar con Salir).
function abrirVentana(apagarAlCerrar){const url='http://127.0.0.1:'+PUERTO+'/';
 const candidatos=WIN?[(process.env['ProgramFiles(x86)']||'C:/Program Files (x86)')+'/Microsoft/Edge/Application/msedge.exe']
  :['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
 const nav=candidatos.find(c=>fs.existsSync(c));
 const perfil=WIN?resolve(process.env.LOCALAPPDATA||'.','CerritosApp'):resolve(process.env.HOME||'/tmp','Library/Application Support/CerritosApp');
 if(!nav){spawn(WIN?'explorer':'open',[url],{stdio:'ignore'});return;}
 const t0=Date.now();const v=spawn(nav,['--app='+url,'--user-data-dir='+perfil,'--window-size=1500,980','--no-first-run'],{stdio:'ignore'});
 v.on('exit',()=>{if(!apagarAlCerrar)return;
  // si termina enseguida, la ventana ya estaba abierta y el navegador solo la trajo al frente: no se apaga nada
  if(Date.now()-t0<5000){log('la ventana ya estaba abierta (usa Salir para apagar)');return;}
  log('ventana cerrada: apagando');pararTodo();setTimeout(()=>process.exit(0),500);});}
// Cerritos ya estaba abierto (doble clic otra vez): solo se muestra su ventana
if(await abierto(PUERTO)){if(process.argv.includes('--abrir'))abrirVentana(false);console.log('Cerritos ya estaba abierto');process.exit(0);}
http.createServer(async (q,r)=>{
 if(!hostLocal(q.headers.host,PUERTO)){r.writeHead(403);return r.end();}
 if(q.method==='POST'&&q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
 if(OPCIONES.sinDispositivos&&/^\/(control|grabacion\/orden|var-aire\/(iniciar|terminar)|estudio\/(aire|fuente|sonido|transicion|transmitir|abrir-obs))/.test(q.url)){r.writeHead(409,{'Content-Type':'application/json'});return r.end(JSON.stringify({error:'Modo sin dispositivos: el hardware está desconectado de esta instancia.'}));}
 if(q.method==='GET'&&q.url==='/clips/archivo/demo.mp4'){const f=new URL('./demo.mp4',import.meta.url);if(!fs.existsSync(f)){r.writeHead(404);return r.end('Video de demo no generado: ejecuta capturas.mjs.');}return servirVideo(q,r,fileURLToPath(f));}
 if(q.url==='/camaras/asignaciones'){try{if(q.method==='POST'){if(OPCIONES.sinDispositivos)throw Error('Modo sin dispositivos.');if(FLUJO.activo)throw Error('Termina el VAR antes de asignar cámaras.');let raw='';for await(const b of q){raw+=b;if(raw.length>20000)throw Error('Solicitud demasiado grande.');}ASIGNACIONES.asignar(JSON.parse(raw));lanzarGimbal();if(obsListo)await lanzarDirector();}r.writeHead(200,{'Content-Type':'application/json'});r.end(JSON.stringify(ASIGNACIONES.lista()));}catch(e){r.writeHead(400,{'Content-Type':'application/json'});r.end(JSON.stringify({error:e.message}));}return;}
 if(await atenderClips(q,r,{...PRODUCCION,bibliotecaFixture:id=>COMPLETOS.trabajos.get(String(id))?.b}))return;
 if(await atenderKick(q,r,{kick:KICK,completos:COMPLETOS,abrir:abrirNavegador}))return;
 if(await atenderCompleto(q,r,{completos:COMPLETOS,oauth:YOUTUBE,abrir:abrirNavegador,editor:EDITOR_LINEA,vivo:YT_VIVO,obs:OBS_CLI.conectado?pedirCli:null}))return;
 if(q.method==='GET'&&/^\/fuentes\/[A-Za-z0-9_-]+\.woff2$/.test(q.url)){const f=new URL('.'+q.url,import.meta.url);if(!fs.existsSync(f)){r.writeHead(404);return r.end();}r.writeHead(200,{'Content-Type':'font/woff2','Cache-Control':'max-age=86400'});return r.end(fs.readFileSync(f));}
 if(q.method==='GET'&&['/resumen-vista.mjs','/gol-rapido.mjs','/ventana-var.mjs','/var-ventana.mjs','/estudio-vista.mjs','/estudio.css','/sitio.css','/youtube-ventana.mjs','/ventana-youtube.mjs','/tiempo-planilla.mjs','/en-vivo-vista.mjs','/selector-fecha.mjs','/goles-linea.mjs','/highlight-auto.mjs','/goles.mjs','/importacion-vista.mjs','/linea-vista.mjs','/linea-modelo.mjs','/marcador-estado.mjs','/linea.css','/partes-modelo.mjs','/camaras-panel.mjs','/camara-videos-vista.mjs','/iphone-vista.mjs','/camara-ajustes-vista.mjs','/camaras-modelo.mjs','/completo-vista.mjs','/planilla-visual.css','/planilla-panel.css','/planilla-sitio.css','/preview-repeticion.mjs','/demo-api.mjs','/cabina.mjs','/angulos.mjs','/planilla-vista.mjs','/fuentes.css','/director.mjs','/director.css','/vista.mjs','/clips-vista.mjs','/editor-clips.mjs','/reproductor.mjs','/seguimiento.mjs','/var-vista.mjs'].includes(q.url)){r.writeHead(200,{'Content-Type':q.url.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8','Cache-Control':'no-store'});return r.end(fs.readFileSync(new URL('.'+q.url,import.meta.url)));}
 if(await VIVO.atender(q,r))return;
 if(await atenderEnVivo(q,r,{envivo:ENVIVO,servirVideo}))return;
 if(await atenderEstudio(q,r,{estudio:ESTUDIO}))return;
 if(await atenderVarAire(q,r,{aire:VAR_AIRE}))return;
 if(await atenderMarcador(q,r,{marcador:MARCADOR_AIRE}))return;
 if(await atenderResumen(q,r,{resumen:RESUMEN,servirVideo}))return;
 if(atenderFundido(q,r,{fundido:FUNDIDO}))return;
 if(await atenderAuth(q,r,{google:GOOGLE,liga,abrir:abrirNavegador,flujo:FLUJO}))return;
 if(await atenderDirector(q,r,{cortarCamara,liga,escudos,iphones:CAMARAS,grabacion:GRABACION,flujo:FLUJO,aplicar:aplicarGrabacion,log,alCerrarSesion:()=>GOOGLE.cancelar(),alGol:async(d,r)=>{const par=Object.entries(liga.equipos).find(([lado,e])=>e.jugadores.some(j=>j.id===d.jugador_id));const j=par?{...par[1].jugadores.find(j=>j.id===d.jugador_id),lado:par[0],equipo:par[1].nombre}:null;await PRODUCCION.gol({...d,jugador:j},r);},alCompletarGol:(g,pl)=>PRODUCCION.completarGol(g,pl),alResetear:async()=>{Object.assign(PARTIDO,new Partido());finalesHighlight.delete(liga.actual.fixture_id);GRABACION.partido(false);await aplicarGrabacion();}}))return;
 if(await atenderVar(q,r,{flujo:FLUJO,config:configVar}))return;
 if(q.url.startsWith('/estado')){const [g,d]=await Promise.all([abierto(8095),abierto(8096)]);
  r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({varAire:VAR_AIRE.analisis,modelo,modoSeguimiento,gimbalSalida:indicadorGimbal(salidaGimbal,estadoSalida),iphonesConectados,camarasFuente:indicadorFuente(POR_IPHONE()?'ambas':fuenteCamaras,{puente:CAMARA_NATIVA,nativas:conteoCamaras.nativas,app:conteoCamaras.app}),ia:iaError?IA_NO_DISPONIBLE:null,iphones:iphones.length,obs:obsListo,gimbal:g&&hijos.has('gimbal'),director:d&&hijos.has('director'),
   var:[...hijos.keys()].filter(n=>n.startsWith('VAR ')).length,auto,errorLiga:partidoErr,partido:partidoErr?'página de la liga no responde: '+partidoErr:textoPartido(partido),grabando:CAMARAS.estados.some(c=>c.grabando),asignaciones:ASIGNACIONES.lista(),camarasIgnoradas:IGNORADAS.lista(),camarasSinGrabar:SIN_GRABAR.lista(),camaras:CAMARAS.estados,grabacion:{deseado:GRABACION.deseado(),motivo:GRABACION.motivo},flujo:FLUJO.resumen(),sesion:liga.estadoSesion(),registro,obsGrabacion:GRAB_OBS.resumen(),enVivo:ENVIVO.estado(),varMin:configVar.minutos,datosPartido:partido||liga.actual}));}
 // VAR: pagina, lista de clips, videos (con Range), sacar clip, abrir carpeta
 if(q.url==='/var'||q.url.startsWith('/var?')){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return r.end('<meta http-equiv="refresh" content="0;url=/?var=1">');}
 if(q.url.startsWith('/var/lista')){r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify(VAR.listarClips()));}
 if(q.url.startsWith('/var/video/')){const [m,f]=q.url.slice(11).split('?')[0].split('/').map(decodeURIComponent);return VAR.servirVideo(q,r,m,f||'');}
 if(q.method==='POST'&&q.url.startsWith('/var/')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  if(q.url.startsWith('/var/carpeta')){VAR.abrirCarpeta(VAR.CLIPS);r.writeHead(200);return r.end('ok');}}
 if(q.method==='POST'&&q.url.startsWith('/salir')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  r.writeHead(200);r.end('ok');log('Salir: apagando');pararTodo();setTimeout(()=>process.exit(0),500);return;}
 if(q.method==='POST'&&q.url.startsWith('/auto')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const sp=new URL(q.url,'http://x').searchParams;for(const k of ['grabar','var','cartel'])if(sp.has(k))auto[k]=sp.get(k)==='1';
  if(!auto.grabar&&PARTIDO.fixture){log('grabación automática apagada (el iPhone sigue como está)');PARTIDO.soltar();}
  log(`automático: grabar ${auto.grabar?'sí':'no'} · VAR ${auto.var?'sí':'no'}`);r.writeHead(200);return r.end('ok');}
 // Videos de una cámara nativa: lista en el Mac, copia al iPhone por cable (VLC › Cerritos), copia automática.
 if(q.url.startsWith('/camaras/videos')){const u=new URL(q.url,'http://x'),p=+u.searchParams.get('puerto');const j=(c,o)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(o));};
  try{let d={};if(q.method==='POST'){let raw='';for await(const b of q){raw+=b;if(raw.length>20000)return j(413,{error:'Solicitud demasiado grande.'});}d=raw?JSON.parse(raw):{};}
   if(q.method==='POST'&&u.pathname==='/camaras/videos/auto')return j(200,{auto:VIDEOS_NATIVA.ponerAuto(d.auto)});
   const c=CAMARAS.estados?.find(c=>c.puerto===p&&c.nativa&&c.carpeta);if(!c)return j(404,{error:'Esa cámara no es nativa o no está conectada.'});
   const videos=listarVideos(c.carpeta,{grabando:c.grabando});
   // Reproductor de la pestaña iPhone (con Range). Sólo nombres de la lista: nunca una ruta que venga de afuera.
   if(q.method==='GET'&&u.pathname==='/camaras/videos/archivo'){const v=videos.find(v=>v.nombre===u.searchParams.get('nombre'));if(!v){r.writeHead(404);return r.end();}return servirVideo(q,r,resolve(c.carpeta,v.nombre));}
   if(q.method==='GET'&&u.pathname==='/camaras/videos')return j(200,{...VIDEOS_NATIVA.resumen(videos.slice(0,50)),total:videos.length,carpeta:c.carpeta});
   if(q.method!=='POST')return j(405,{error:'Método no permitido.'});
   if(u.pathname==='/camaras/videos/iphone'){const x=await VIDEOS_NATIVA.consultar();return j(200,{estado:x.estado,mensaje:mensajeVideos(x)});}
   if(u.pathname==='/camaras/videos/abrir'){const v=d.nombre?videos.find(v=>v.nombre===d.nombre):null;if(d.nombre&&!v)return j(404,{error:'Ese video ya no está.'});
    execFile('open',v?[...(d.finder?['-R']:[]),resolve(c.carpeta,v.nombre)]:[c.carpeta],()=>{});return j(200,{ok:true});}
   if(u.pathname==='/camaras/videos/copiar'){const elegidos=Array.isArray(d.nombres)?videos.filter(v=>d.nombres.includes(v.nombre)):videos.filter(v=>VIDEOS_NATIVA.estaEnIphone(v)!==true);
    const listos=elegidos.filter(v=>!v.en_curso);if(!listos.length)return j(400,{error:elegidos.length?'Ese video se está grabando todavía.':'No hay videos para copiar.'});
    VIDEOS_NATIVA.copiar(listos.map(v=>resolve(c.carpeta,v.nombre))).catch(e=>log('Copia al iPhone: '+e.message));return j(202,{ok:true,copiando:listos.length});}
   return j(404,{error:'Ruta desconocida.'});}
  catch(e){return j(409,{error:e.message});}}
 // Ajustes de una cámara nativa (menú ⚙ de la cabina): se pasan tal cual a su puente.
 if(q.url.startsWith('/camaras/ajustes?')){const p=+new URL(q.url,'http://x').searchParams.get('puerto');const j=(c,o)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(o));};
  if(!CAMARAS.estados?.some(c=>c.puerto===p&&c.nativa))return j(404,{error:'Esa cámara no es nativa o no está conectada.'});
  try{let raw='';if(q.method==='POST')for await(const b of q){raw+=b;if(raw.length>2000)return j(413,{error:'Solicitud demasiado grande.'});}
   const x=await fetch(`http://127.0.0.1:${p}/ajustes`,{method:q.method==='POST'?'POST':'GET',headers:{...cabecerasControl(),'X-Cerritos':'1','Content-Type':'application/json'},body:q.method==='POST'?raw:undefined,signal:AbortSignal.timeout(4000)});
   if(q.method==='POST'&&x.ok)log('Ajustes de cámara '+p+': '+raw);r.writeHead(x.status,{'Content-Type':'application/json'});return r.end(await x.text());}
  catch(e){return j(502,{error:'La cámara no responde: '+e.message});}}
 // Ignorar una cámara o volver a usarla: {udid, ignorar}. Al ignorarla se corta su receptor de inmediato.
 if(q.method==='POST'&&q.url==='/camaras/sin-grabar'&&q.headers['x-cerritos']==='1'){const j=(c,o)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(o));};
  try{let b='';for await(const x of q){b+=x;if(b.length>10000)throw Error('Pedido demasiado grande.');}const {udid,sinGrabar}=JSON.parse(b),c=ASIGNACIONES.lista().find(c=>c.udid===udid);if(!c)throw Error('Cámara desconocida.');
   const lista=SIN_GRABAR.poner(udid,!!sinGrabar);log(c.nombre+(sinGrabar?': no graba en el iPhone (sólo transmite)':': vuelve a grabar en el iPhone'));
   aplicarGrabacion().catch(e=>log(e.message));j(200,{sinGrabar:lista});}catch(e){j(400,{error:e.message});}return;}
 if(q.method==='POST'&&q.url==='/camaras/ignorar'&&q.headers['x-cerritos']==='1'){const j=(c,o)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(o));};
  try{let raw='';for await(const b of q){raw+=b;if(raw.length>2000)return j(413,{error:'Solicitud demasiado grande.'});}
   const {udid,ignorar}=JSON.parse(raw||'{}'),c=ASIGNACIONES.lista().find(c=>c.udid===udid);
   if(ignorar&&c&&CAMARAS.estados?.some(e=>e.puerto===c.puerto&&e.grabando))return j(409,{error:'Esa cámara está grabando: detén la grabación antes de ignorarla.'});
   const lista=IGNORADAS.poner(udid,!!ignorar);
   if(ignorar&&c){const n='iPhone '+(c.puerto-8089);parar('VAR '+n);parar(n);ARRANQUE_VAR.olvidar('VAR '+n);ASIGNACIONES.conectadas.delete(udid);}
   log((c?.nombre||udid)+(ignorar?': cámara ignorada (Cerritos no se conecta a ella).':': cámara en uso otra vez.'));
   return j(200,{ignoradas:lista});}catch(e){return j(400,{error:e.message});}}
 if(q.method==='POST'&&q.url==='/camaras/modo'&&q.headers['x-cerritos']==='1'){const j=(c,o)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(o));};
  try{let raw='';for await(const b of q){raw+=b;if(raw.length>2000)return j(413,{error:'Solicitud demasiado grande.'});}
   const {clave,modo}=JSON.parse(raw||'{}');if(CAMARAS.estados?.some(e=>e.grabando))return j(409,{error:'Hay una cámara grabando: detén la grabación antes de cambiar cómo entra un iPhone.'});
   MODOS_IPHONE.poner(clave,modo);const f=iphonesConectados?.find(x=>x.clave===clave);if(f)f.modo=modo;
   log((f?.nombre||clave)+': '+({auto:'automático (app si está abierta; si no, cámara nativa)',app:'App Cerritos Cámara',nativa:'cámara nativa',no:'no se usa'})[modo]);
   return j(200,{clave,modo});}catch(e){return j(400,{error:e.message});}}
 if(q.method==='POST'&&q.url.startsWith('/camaras/fuente')&&q.headers['x-cerritos']==='1'){const f=new URL(q.url,'http://x').searchParams.get('f');
  try{await cambiarFuenteCamaras(f);r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({fuente:f}));}catch(e){r.writeHead(400);return r.end(e.message);}}
 if(q.method==='POST'&&q.url.startsWith('/gimbal/salida')){const s=new URL(q.url,'http://x').searchParams.get('s');
  try{await cambiarSalidaGimbal(s);r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({salida:s}));}catch(e){r.writeHead(400);return r.end(e.message);}}
 if(q.method==='POST'&&(q.url.startsWith('/gimbal/detener')||q.url.startsWith('/gimbal/reanudar'))){const a=q.url.includes('detener')?'detener':'reanudar';
  try{const x=await fetch('http://127.0.0.1:8767/'+a,{method:'POST',headers:{'X-Cerritos':'1',...cabecerasControl()},signal:AbortSignal.timeout(1500)});r.writeHead(x.ok?200:502,{'Content-Type':'application/json'});return r.end(await x.text());}catch(e){r.writeHead(502);return r.end('El control del gimbal no responde: '+e.message);}}
 if(q.method==='POST'&&q.url.startsWith('/seguimiento/modo')){const m=new URL(q.url,'http://x').searchParams.get('m');
  try{await cambiarModoSeguimiento(m);r.writeHead(200,{'Content-Type':'application/json'});return r.end(JSON.stringify({modo:m}));}catch(e){r.writeHead(400);return r.end(e.message);}}
 if(q.method==='POST'&&q.url.startsWith('/modelo')){if(q.headers['x-cerritos']!=='1'){r.writeHead(403);return r.end();}
  const m=new URL(q.url,'http://x').searchParams.get('m');
  if(!Object.hasOwn(perfilesModelo,m)){r.writeHead(400);return r.end('Modelo desconocido');}
  if(!rutaModelo){r.writeHead(400);return r.end(IA_NO_DISPONIBLE);}
  if(m.startsWith('v4_')){try{rutaModelo(LIVE,{modelo:m,resolucion:448});}catch(e){r.writeHead(400);return r.end(e.message);}}
  cambiarModelo(m);r.writeHead(200);return r.end('ok');}
 if(q.url.startsWith('/escudo.png')){r.writeHead(200,{'Content-Type':'image/png','Cache-Control':'max-age=86400'});return r.end(fs.readFileSync(resolve(dirname(fileURLToPath(import.meta.url)),'escudo-cerritos-pro.png')));}
 if(q.method==='GET'&&['/var-ventana','/repeticion-marco'].includes(new URL(q.url,'http://x').pathname)){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return r.end(fs.readFileSync(new URL('.'+new URL(q.url,'http://x').pathname+'.html',import.meta.url)));}
 if(q.method==='GET'&&q.url==='/youtube-ventana'){r.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return r.end(fs.readFileSync(new URL('./youtube-ventana.html',import.meta.url)));}
 r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});r.end(PAGINA);
}).listen(PUERTO,'127.0.0.1');


log('Cerritos listo: http://127.0.0.1:'+PUERTO+'/');
{const n=limpiarPerfilesViejos();if(n)log('Temporales de Chrome viejos borrados: '+n);}
if(!OPCIONES.sinDispositivos)VAR.limpiarBuffer();ffmpegOk=await VAR.hayFfmpeg();
if(iaError)log(IA_NO_DISPONIBLE+': '+iaError);
log(ffmpegOk?`VAR: guarda los últimos ${VAR.MAX_MIN} min de cada cámara; clips en ${VAR.CLIPS}`:'VAR apagado: ffmpeg no disponible (Mac: brew install ffmpeg)');
aplicarSalidaGimbal();
if(!process.argv.includes('--sin-dispositivos')){vigilarIphones();vigilarObs();}vigilarPartido();
let leyendoPelota=false;setInterval(async()=>{if(leyendoPelota||!hijos.has('director'))return;leyendoPelota=true;try{const r=await fetch('http://127.0.0.1:8096/estado',{headers:cabecerasControl(),signal:AbortSignal.timeout(700)});if(r.ok){const d=await r.json();if(d.escenaPartido)camaraPartido=d.escena;PELOTA_CLIPS.observar(d.camaras,ASIGNACIONES.lista());}}catch{}finally{leyendoPelota=false;}},200);
// Estado de los iPhones cada 1 s; cada 2 s el contexto del partido en vivo (al elegirlo, al reconectar un iPhone o al cambiar
// de tiempo) para que cada video quede con el nombre del partido. La cabina muestra camaras[].contexto.
setInterval(()=>VIDEOS_NATIVA.vigilar((CAMARAS.estados||[]).filter(c=>c.nativa&&c.carpeta)).catch(()=>{}),30000);
const FUENTES_OBS=new FuentesOBS({pedir:pedirCli,log,medidor:medidorOBS(WS_OBS)});
let vueltaCamaras=0;setInterval(()=>CAMARAS.estado().then(()=>{if(OBS_CLI.conectado)FUENTES_OBS.revisar(CAMARAS.estados||[]);if(vueltaCamaras++%2===0)return CAMARAS.sincronizarContexto();}).catch(e=>log('Contexto de los iPhones: '+e.message)),1000);
for(const s of ['SIGINT','SIGTERM'])process.on(s,()=>{try{EDITOR_LINEA.cerrar();}catch{}COMPLETOS.cerrar();pararTodo();process.exit(0);});
process.on('exit',pararTodo);
if(process.argv.includes('--abrir')){await sleep(1500);abrirVentana(true);}
