// Cerritos (app de escritorio): arranca el servidor de apps/lanzador/cerritos.mjs con el Node embebido de Electron
// y muestra su interfaz en una ventana propia (sin Edge ni navegador). Al cerrar la ventana apaga el servidor
// igual que "Salir". Ver LEEME.md.
'use strict';
const {app,BrowserWindow,Menu,shell,dialog,screen,session}=require('electron');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),net=require('node:net');
const {spawn,execFile}=require('node:child_process');

const MAC=process.platform==='darwin',WIN=process.platform==='win32';
// Empaquetada: resources/apps/... ; desde el repo (npm start): apps/ del repo.
const APPS=app.isPackaged?path.join(process.resourcesPath,'apps'):path.resolve(__dirname,'..');
const CERRITOS=path.join(APPS,'lanzador','cerritos.mjs');
const ICONO=path.join(__dirname,'build','icon.png');
const arg=n=>{const i=process.argv.indexOf(n);return i>=0?process.argv[i+1]:undefined;};
const PUERTO_BASE=Number(arg('--puerto')||process.env.CERRITOS_PUERTO||8099);
const SIN_DISPOSITIVOS=process.argv.includes('--sin-dispositivos');

// --perfil <nombre>: otra carpeta de usuario e instancia propia (p. ej. el editor junto al Director normal).
const PERFIL=(arg('--perfil')||'').replace(/[^\w-]/g,'');
if(PERFIL)app.setPath('userData',path.join(app.getPath('appData'),'Cerritos-'+PERFIL));
let ventana=null,servidor=null,puerto=null,cerrando=false,logArchivo=null;
// Registro de la app (no del servidor): pasos de arranque y cierre con tiempos, en userData/logs/app.log.
// Síncrono a propósito: el proceso termina enseguida después de las últimas líneas (salir).
const T0=Date.now();let regApp=null;
function registro(t){try{if(!regApp){const d=path.join(app.getPath('userData'),'logs');fs.mkdirSync(d,{recursive:true});regApp=path.join(d,'app.log');
  try{if(fs.existsSync(regApp)&&fs.statSync(regApp).size>1e6)fs.renameSync(regApp,regApp+'.anterior');}catch{}}
 fs.appendFileSync(regApp,`${new Date().toISOString()} +${((Date.now()-T0)/1000).toFixed(1)}s pid ${process.pid} ${t}\n`);}catch{}}

const origen=()=>`http://127.0.0.1:${puerto}`;
const esLocal=u=>{try{const x=new URL(u);return (x.hostname==='127.0.0.1'||x.hostname==='localhost')&&Number(x.port||80)===puerto;}catch{return false;}};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

// Ya hay un Cerritos: esta segunda apertura termina enseguida (en Electron, sin el candado nunca llega 'ready') y la
// primera recibe 'second-instance'. Ahí se decide: si su servidor responde, trae la ventana al frente; si no responde
// en 5 s (quedó a medio cerrar o colgado), se reinicia sola en vez de ignorar la apertura.
if(!app.requestSingleInstanceLock()){app.exit(0);}
else{
 app.on('second-instance',async()=>{
  const responde=!!servidor&&!cerrando&&await fetch(origen()+'/estado',{signal:AbortSignal.timeout(5000)}).then(r=>r.ok,()=>false);
  registro('segunda apertura: el servidor '+(responde?'responde':'NO responde'));
  if(responde&&ventana&&!ventana.isDestroyed()){if(ventana.isMinimized())ventana.restore();ventana.show();ventana.focus();return;}
  if(cerrando)return;app.relaunch();cerrar('reinicio: se abrió de nuevo y el servidor no respondía');});
 if(WIN)app.setAppUserModelId('cl.ligacerritos.cerritos');
 app.whenReady().then(iniciar).catch(e=>{dialog.showErrorBox('Cerritos Director',String(e?.stack||e));salir(1);});
}

// ---------- datos del usuario (app empaquetada) ----------
function datos(){
 const ud=app.getPath('userData'),local=path.join(ud,'local');
 if(app.isPackaged&&!fs.existsSync(local)){
  // primera vez: trae la configuracion de un repo de Cerritos de este equipo, si lo hay (no se borra nada del repo)
  const repos=[process.env.CERRITOS_REPO,'D:/futbol-bot',path.join(os.homedir(),'futbol-bot')].filter(Boolean).map(r=>path.join(r,'apps','lanzador'));
  const desde=repos.find(r=>fs.existsSync(path.join(r,'.local')));
  fs.mkdirSync(local,{recursive:true});
  if(desde){try{fs.cpSync(path.join(desde,'.local'),local,{recursive:true});}catch{}}
  for(const r of repos)for(const f of ['supabase_anon.txt','obs_password.txt']){const o=path.join(r,f),d=path.join(ud,f);if(fs.existsSync(o)&&!fs.existsSync(d))try{fs.copyFileSync(o,d);}catch{}}
 }
 return {ud,local};
}
function entorno(){
 const {ud,local}=datos(),env={...process.env};
 env.ELECTRON_RUN_AS_NODE='1';env.CERRITOS_NODE=process.execPath;
 if(app.isPackaged&&!env.CERRITOS_LOCAL_DIR)env.CERRITOS_LOCAL_DIR=local;
 const leer=f=>{try{return fs.readFileSync(path.join(ud,f),'utf8').trim();}catch{return '';}};
 if(!env.OBS_PASSWORD&&leer('obs_password.txt'))env.OBS_PASSWORD=leer('obs_password.txt');
 if(!env.CERRITOS_SUPABASE_ANON&&leer('supabase_anon.txt'))env.CERRITOS_SUPABASE_ANON=leer('supabase_anon.txt');
 // modelos ONNX (2 GB, no van en el paquete): CERRITOS_MODELOS, o la primera carpeta que exista
 if(!env.CERRITOS_MODELOS){const m=[path.join(ud,'models'),path.join(os.homedir(),'futbol-bot','apps','gimbal-director','models'),path.join(os.homedir(),'Documents','Cerritos','models')].find(d=>fs.existsSync(d));if(m)env.CERRITOS_MODELOS=m;}
 // ffmpeg: si se empaqueta en resources/ffmpeg se usa ese; si no, el del sistema (PATH / Homebrew)
 // (build/ffmpeg/<plataforma>-<arch>/ al compilar, ver LEEME.md) o ~/cerritos/bin (binarios estáticos sueltos).
 const exe=WIN?'ffmpeg.exe':'ffmpeg';
 const ff=[app.isPackaged&&path.join(process.resourcesPath||'','ffmpeg',exe),path.join(os.homedir(),'cerritos','bin',exe)].filter(Boolean).find(f=>fs.existsSync(f));
 if(!env.CERRITOS_FFMPEG&&ff)env.CERRITOS_FFMPEG=ff;
 // Mac: una app abierta desde el Finder no hereda el PATH de la terminal (python3, ffmpeg de Homebrew)
 // ffmpeg-full primero: el ffmpeg normal de Homebrew no trae drawtext (textos de compilados y marcador de respaldo)
 if(MAC)env.PATH=['/opt/homebrew/opt/ffmpeg-full/bin','/usr/local/opt/ffmpeg-full/bin','/opt/homebrew/bin','/usr/local/bin',path.join(os.homedir(),'cerritos','bin'),env.PATH||'/usr/bin:/bin'].join(':');
 return env;
}

// ---------- puerto ----------
const ocupado=p=>new Promise(r=>{const s=net.createConnection({host:'127.0.0.1',port:p});s.on('connect',()=>{s.destroy();r(true);});s.on('error',()=>r(false));s.setTimeout(800,()=>{s.destroy();r(false);});});
const reservable=p=>new Promise(r=>{const s=net.createServer();s.once('error',()=>r(false));s.listen(p,'127.0.0.1',()=>s.close(()=>r(true)));});
async function esCerritos(p){try{const r=await fetch(`http://127.0.0.1:${p}/estado`,{signal:AbortSignal.timeout(1500)});const d=await r.json();return 'modelo' in d&&'asignaciones' in d;}catch{return false;}}
async function elegirPuerto(){
 let otroCerritos=false;
 for(let p=PUERTO_BASE;p<PUERTO_BASE+50;p++){
  if(!(await ocupado(p))&&await reservable(p))return {puerto:p,otroCerritos};
  if(p===PUERTO_BASE)otroCerritos=await esCerritos(p);
 }
 throw Error(`No hay un puerto libre desde ${PUERTO_BASE}.`);
}

// ---------- servidor ----------
function abrirLog(){const dir=path.join(app.getPath('userData'),'logs');fs.mkdirSync(dir,{recursive:true});logArchivo=path.join(dir,'cerritos.log');
 try{if(fs.existsSync(logArchivo))fs.renameSync(logArchivo,logArchivo+'.anterior');}catch{}return fs.createWriteStream(logArchivo,{flags:'a'});}
function colaLog(){try{return fs.readFileSync(logArchivo,'utf8').trim().split('\n').slice(-12).join('\n');}catch{return '';}}
function arrancar(args){
 const log=abrirLog();
 servidor=spawn(process.execPath,[CERRITOS,...args],{cwd:path.dirname(CERRITOS),env:entorno(),stdio:['ignore','pipe','pipe'],windowsHide:true});
 servidor.stdout.pipe(log);servidor.stderr.pipe(log);registro(`servidor pid ${servidor.pid}: ${args.join(' ')}`);
 servidor.on('exit',(codigo,senal)=>{registro(`servidor terminó (código ${codigo}${senal?', '+senal:''})`);servidor=null;if(cerrando)return;
  // "Salir" en la interfaz apaga el servidor (codigo 0): la app se cierra con el
  if(codigo&&codigo!==0)dialog.showErrorBox('Cerritos se detuvo',`El servidor terminó (código ${codigo}).\n\n${colaLog()}\n\nRegistro: ${logArchivo}`);
  cerrar('servidor terminó');});
}
async function esperarListo(ms=90000){const fin=Date.now()+ms;
 while(Date.now()<fin){if(!servidor)throw Error('El servidor de Cerritos no arrancó.\n\n'+colaLog());
  try{const r=await fetch(origen()+'/estado',{signal:AbortSignal.timeout(1500)});if(r.ok)return;}catch{}await sleep(300);}
 throw Error('El servidor de Cerritos no respondió a tiempo.\n\n'+colaLog());}
// Apagado limpio: /salir (para gimbal, director, receptores y ffmpeg) y, si no termina, se mata el arbol de procesos.
async function apagarServidor(){const p=servidor;if(!p)return;
 const termino=new Promise(r=>p.once('exit',r));
 try{await fetch(origen()+'/salir',{method:'POST',headers:{'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});}catch{}
 if(await Promise.race([termino.then(()=>true),sleep(6000).then(()=>false)]))return;
 if(WIN)await new Promise(r=>execFile('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true},()=>r()));
 else{try{p.kill('SIGTERM');}catch{}if(!(await Promise.race([termino.then(()=>true),sleep(3000).then(()=>false)])))try{p.kill('SIGKILL');}catch{}}
 await Promise.race([termino,sleep(2000)]);}
// ¿Hay un partido compilando, en cola o subiendo? Cerrar la app lo corta (el 08-11 se perdió una unión al 100 %).
async function trabajoActivo(){try{const r=await fetch(origen()+'/partido-completo/estado',{signal:AbortSignal.timeout(1500)});const d=await r.json();
 // trabajoActivo = lo que corre en memoria (compilación del partido o del highlight, en cola, quemando marcador,
 // uniendo, recibiendo o subiendo). El texto «estado» guardado no sirve: tras un cierre forzado decía «Compilando…».
 const t=(d.trabajos||[]).find(t=>t.trabajoActivo);return t?t.trabajoActivo+' · '+(t.partido?.equipo_local||'')+' vs '+(t.partido?.equipo_visitante||''):'';}catch{return '';}}
let preguntando=false;
async function cerrarConfirmando(motivo){if(cerrando||preguntando)return;preguntando=true;
 try{const activo=await trabajoActivo();
  if(activo){const {response}=await dialog.showMessageBox(ventana&&!ventana.isDestroyed()?ventana:undefined,{type:'warning',title:'Cerritos Director',
   message:'Hay un trabajo en curso: '+activo+'.',detail:'Si cierras ahora se corta y hay que volver a compilar o subir. ¿Cerrar igual?',
   buttons:['Seguir abierta','Cerrar igual'],defaultId:0,cancelId:0,noLink:true});
   if(response!==1){registro('cierre cancelado ('+activo+')');return;}}
  cerrar(motivo);}finally{preguntando=false;}}
async function cerrar(motivo=''){if(cerrando)return;cerrando=true;registro('cerrar '+motivo);
 // guardia: pase lo que pase, en 20 s el proceso termina (nunca queda Cerritos vivo sin ventana)
 setTimeout(()=>{registro('cierre forzado por tiempo');process.exit(0);},20000).unref();
 for(const w of BrowserWindow.getAllWindows())try{w.hide();}catch{}
 await apagarServidor().catch(e=>registro('apagar servidor: '+e.message));salir(0);}
function salir(codigo){registro('salir '+codigo);
 app.exit(codigo);
 // app.exit no siempre termina el proceso principal en macOS (quedaba vivo tras "Salir"): respaldo.
 setTimeout(()=>process.exit(codigo),1500).unref();}

// ---------- ventanas ----------
const ESTADO=()=>path.join(app.getPath('userData'),'ventana.json');
function leerEstado(){try{const s=JSON.parse(fs.readFileSync(ESTADO(),'utf8'));
 const a=screen.getDisplayMatching({x:s.x,y:s.y,width:s.width,height:s.height}).workArea;
 const visible=s.x<a.x+a.width-80&&s.x+s.width>a.x+80&&s.y>=a.y-10&&s.y<a.y+a.height-80;return visible?s:{width:s.width,height:s.height,maximized:s.maximized};}
 catch{return {width:1500,height:980};}}
function guardarEstado(w){try{const b=w.getNormalBounds();fs.writeFileSync(ESTADO(),JSON.stringify({...b,maximized:w.isMaximized()}));}catch{}}
function opcionesVentana(extra){return {title:'Cerritos Director',icon:ICONO,autoHideMenuBar:true,backgroundColor:'#0d1117',
 webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,spellcheck:false,preload:path.join(__dirname,'preload.cjs')},...extra};}
// Ventanas de YouTube y del VAR: si hay otra pantalla se abre en ella, a todo su tamaño.
function lugarVentana(url){const base={width:1280,height:860};try{if(!['/youtube-ventana','/var-ventana'].includes(new URL(url).pathname)||!ventana||ventana.isDestroyed())return base;
 const aqui=screen.getDisplayMatching(ventana.getBounds()).id,otra=screen.getAllDisplays().find(d=>d.id!==aqui);return otra?{...otra.workArea}:base;}catch{return base;}}
function protegerContenido(wc){
 // ventanas que abre la interfaz (VAR, planilla "↗ Ventana", MP4): ventana de la app; lo externo, al navegador del sistema
 wc.setWindowOpenHandler(({url})=>{if(esLocal(url))return {action:'allow',overrideBrowserWindowOptions:opcionesVentana(lugarVentana(url))};
  if(/^(https?|mailto):/i.test(url))shell.openExternal(url).catch(()=>{});return {action:'deny'};});
 wc.on('will-navigate',(e,url)=>{if(!esLocal(url)){e.preventDefault();if(/^https?:/i.test(url))shell.openExternal(url).catch(()=>{});}});
}
function crearVentana(titulo){
 const s=leerEstado();
 ventana=new BrowserWindow(opcionesVentana({x:s.x,y:s.y,width:s.width||1500,height:s.height||980,minWidth:900,minHeight:600,show:false}));
 if(s.maximized)ventana.maximize();
 ventana.on('page-title-updated',e=>{e.preventDefault();});ventana.setTitle(titulo);
 for(const ev of ['resize','move'])ventana.on(ev,()=>{clearTimeout(ventana._t);ventana._t=setTimeout(()=>ventana&&!ventana.isDestroyed()&&guardarEstado(ventana),400);});
 ventana.on('close',e=>{guardarEstado(ventana);if(!cerrando){e.preventDefault();cerrarConfirmando('ventana');}});
 ventana.once('ready-to-show',()=>{registro('ventana visible');ventana.show();ventana.focus();});
 // Cmd/Ctrl + − 0: si hay un reproductor a la vista (VAR, recortes) acercan el VIDEO; si no, la ventana como siempre.
 ventana.webContents.on('before-input-event',(ev,input)=>{
  if(input.type!=='keyDown'||!(input.meta||input.control)||input.alt)return;
  const k=['+','=','*','±'].includes(input.key)||['Equal','BracketRight','NumpadAdd'].includes(input.code)?'+':['-','_'].includes(input.key)||['Minus','Slash','NumpadSubtract'].includes(input.code)?'-':['0'].includes(input.key)?'0':null;
  if(!k)return;ev.preventDefault();const wc=ventana.webContents;
  wc.executeJavaScript('!!(window.__zoomVideo&&window.__zoomVideo('+JSON.stringify(k)+'))').catch(()=>false).then(hecho=>{
   if(!hecho)wc.setZoomLevel(k==='0'?0:wc.getZoomLevel()+(k==='+'?.5:-.5));});
 });
 ventana.loadURL(origen()+'/');
}

async function iniciar(){
 if(MAC)Menu.setApplicationMenu(Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'viewMenu'},{role:'windowMenu'}]));
 else Menu.setApplicationMenu(null);
 app.on('web-contents-created',(_,wc)=>protegerContenido(wc));
 // permisos solo para la interfaz local (camaras/microfono, portapapeles, pantalla completa)
 const PERMISOS=new Set(['media','clipboard-read','clipboard-sanitized-write','fullscreen','pointerLock']);
 session.defaultSession.setPermissionRequestHandler((wc,permiso,ok,d)=>ok(PERMISOS.has(permiso)&&esLocal(d?.requestingUrl||wc.getURL())));
 session.defaultSession.setPermissionCheckHandler((wc,permiso,origenPermiso)=>PERMISOS.has(permiso)&&esLocal(origenPermiso||wc?.getURL()||''));
 app.on('before-quit',e=>{if(!cerrando){e.preventDefault();cerrarConfirmando('salir de la app');}});
 // macOS: sin ventanas la app no queda viva sola en el Dock (sin servidor no sirve para nada)
 app.on('window-all-closed',()=>{if(!cerrando)cerrar('sin ventanas');});
 if(!fs.existsSync(CERRITOS))throw Error('No encuentro '+CERRITOS);
 registro('iniciar (app lista)');const elegido=await elegirPuerto();puerto=elegido.puerto;registro('puerto '+puerto+(elegido.otroCerritos?' (hay otro Cerritos)':''));
 // Otro Cerritos (fuera de la app) ya usa el puerto con el hardware: esta ventana no pelea por iPhones ni gimbal.
 const sin=SIN_DISPOSITIVOS||elegido.otroCerritos&&process.env.CERRITOS_CON_DISPOSITIVOS!=='1';
 arrancar(['--puerto',String(puerto),...(sin?['--sin-dispositivos']:[])]);
 try{await esperarListo();registro('servidor responde');}catch(e){registro('servidor no arrancó: '+e.message.split('\n')[0]);if(!cerrando){dialog.showErrorBox('Cerritos Director',e.message);await cerrar('error al arrancar');}return;}
 crearVentana((puerto===8099&&!sin?'Cerritos Director':`Cerritos Director · puerto ${puerto}${sin?' · sin dispositivos':''}`)+(PERFIL?' · '+PERFIL:''));
 if(elegido.otroCerritos)dialog.showMessageBox(ventana,{type:'info',title:'Cerritos Director',message:`Ya había un Cerritos abierto en el puerto ${PUERTO_BASE}.`,detail:`Esta ventana usa el puerto ${puerto}${sin?' en modo sin dispositivos (no toma iPhones, gimbal ni OBS)':''}. Para usar el hardware, cierra el otro Cerritos y vuelve a abrir la app.`}).catch(()=>{});
}
