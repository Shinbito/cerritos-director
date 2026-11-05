// Cerritos Cámara (PC): app de escritorio. Arranca servidor.mjs con el Node embebido de Electron (ELECTRON_RUN_AS_NODE)
// y muestra su pantalla en una ventana propia. Al cerrar la ventana: gimbal quieto, receptor y puente cerrados (/salir).
// Ver LEEME.md.
'use strict';
const {app,BrowserWindow,Menu,shell,dialog,screen}=require('electron');
const path=require('node:path'),fs=require('node:fs'),net=require('node:net');
const {spawn,execFile}=require('node:child_process');

const WIN=process.platform==='win32';
// Empaquetada: resources/apps/... ; desde el repo (npm start): apps/ del repo
const APPS=app.isPackaged?path.join(process.resourcesPath,'apps'):path.resolve(__dirname,'..');
const SERVIDOR=path.join(APPS,'camara-pc','servidor.mjs');
const ICONO=path.join(__dirname,'build','icon.png');
const arg=n=>{const i=process.argv.indexOf(n);return i>=0?process.argv[i+1]:undefined;};
const PUERTO_BASE=Number(arg('--puerto')||process.env.CERRITOS_CAMARA_PUERTO||8089);
// argumentos que pasan tal cual al servidor (pruebas: --directo, --receptor, --gimbal-puertos, --proveedor...)
const PASAN=['--receptor','--gimbal-puertos','--directo','--proveedor','--modelo','--resolucion','--python'];
const extra=PASAN.flatMap(n=>arg(n)?[n,arg(n)]:[]).concat(process.argv.includes('--sin-detector')?['--sin-detector']:[]);

let ventana=null,servidor=null,puerto=null,cerrando=false,logArchivo=null;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const origen=()=>`http://127.0.0.1:${puerto}`;
const esLocal=u=>{try{const x=new URL(u);return x.hostname==='127.0.0.1'&&Number(x.port||80)===puerto;}catch{return false;}};
function registro(t){try{const d=path.join(app.getPath('userData'),'logs');fs.mkdirSync(d,{recursive:true});
 fs.appendFileSync(path.join(d,'app.log'),`${new Date().toISOString()} pid ${process.pid} ${t}\n`);}catch{}}

if(!app.requestSingleInstanceLock())app.exit(0);
else{
 app.on('second-instance',()=>{if(ventana&&!ventana.isDestroyed()){if(ventana.isMinimized())ventana.restore();ventana.show();ventana.focus();}});
 if(WIN)app.setAppUserModelId('cl.ligacerritos.camara');
 app.setName('Cerritos Cámara');
 app.whenReady().then(iniciar).catch(e=>{dialog.showErrorBox('Cerritos Cámara',String(e?.stack||e));salir(1);});
}

const ocupado=p=>new Promise(r=>{const s=net.createConnection({host:'127.0.0.1',port:p});s.on('connect',()=>{s.destroy();r(true);});s.on('error',()=>r(false));s.setTimeout(800,()=>{s.destroy();r(false);});});
async function elegirPuerto(){for(let p=PUERTO_BASE;p<PUERTO_BASE+20;p++)if(!(await ocupado(p)))return p;throw Error('No hay puerto libre desde '+PUERTO_BASE);}
function colaLog(){try{return fs.readFileSync(logArchivo,'utf8').trim().split('\n').filter(l=>!/onnxruntime/.test(l)).slice(-12).join('\n');}catch{return '';}}

function arrancar(){
 const dir=path.join(app.getPath('userData'),'logs');fs.mkdirSync(dir,{recursive:true});logArchivo=path.join(dir,'camara.log');
 try{if(fs.existsSync(logArchivo))fs.renameSync(logArchivo,logArchivo+'.anterior');}catch{}
 const log=fs.createWriteStream(logArchivo,{flags:'a'});
 const env={...process.env,ELECTRON_RUN_AS_NODE:'1',CERRITOS_APPS:APPS};
 const args=[SERVIDOR,'--puerto',String(puerto),'--datos',app.getPath('userData'),...extra];
 servidor=spawn(process.execPath,args,{cwd:path.dirname(SERVIDOR),env,stdio:['ignore','pipe','pipe'],windowsHide:true});
 servidor.stdout.pipe(log);servidor.stderr.pipe(log);registro('servidor pid '+servidor.pid+': '+args.slice(1).join(' '));
 servidor.on('exit',c=>{registro('servidor terminó (código '+c+')');servidor=null;if(cerrando)return;
  if(c)dialog.showErrorBox('Cerritos Cámara se detuvo',`El servidor terminó (código ${c}).\n\n${colaLog()}\n\nRegistro: ${logArchivo}`);
  cerrar('servidor terminó');});}
async function esperarListo(ms=60000){const fin=Date.now()+ms;
 while(Date.now()<fin){if(!servidor)throw Error('El servidor no arrancó.\n\n'+colaLog());
  try{const r=await fetch(origen()+'/estado',{signal:AbortSignal.timeout(1500)});if(r.ok)return;}catch{}await sleep(250);}
 throw Error('El servidor no respondió a tiempo.\n\n'+colaLog());}
async function apagarServidor(){const p=servidor;if(!p)return;const fin=new Promise(r=>p.once('exit',r));
 try{await fetch(origen()+'/salir',{method:'POST',headers:{'X-Cerritos':'1'},signal:AbortSignal.timeout(2000)});}catch{}
 if(await Promise.race([fin.then(()=>true),sleep(6000).then(()=>false)]))return;
 if(WIN)await new Promise(r=>execFile('taskkill',['/PID',String(p.pid),'/T','/F'],{windowsHide:true},()=>r()));else try{p.kill('SIGKILL');}catch{}}
async function cerrar(motivo){if(cerrando)return;cerrando=true;registro('cerrar: '+motivo);
 setTimeout(()=>process.exit(0),15000).unref();
 for(const w of BrowserWindow.getAllWindows())try{w.hide();}catch{}
 await apagarServidor().catch(()=>{});salir(0);}
function salir(c){app.exit(c);setTimeout(()=>process.exit(c),1500).unref();}

const ESTADO=()=>path.join(app.getPath('userData'),'ventana.json');
function leerEstado(){try{const s=JSON.parse(fs.readFileSync(ESTADO(),'utf8'));const a=screen.getDisplayMatching(s).workArea;
 return s.x<a.x+a.width-80&&s.x+s.width>a.x+80&&s.y>=a.y-10&&s.y<a.y+a.height-80?s:{width:s.width,height:s.height,maximized:s.maximized};}catch{return {width:1400,height:880};}}
function guardarEstado(w){try{fs.writeFileSync(ESTADO(),JSON.stringify({...w.getNormalBounds(),maximized:w.isMaximized()}));}catch{}}

async function iniciar(){
 Menu.setApplicationMenu(null);
 app.on('web-contents-created',(_,wc)=>{wc.setWindowOpenHandler(({url})=>{if(/^https?:/i.test(url)&&!esLocal(url))shell.openExternal(url).catch(()=>{});return {action:'deny'};});
  wc.on('will-navigate',(e,url)=>{if(!esLocal(url))e.preventDefault();});});
 app.on('before-quit',e=>{if(!cerrando){e.preventDefault();cerrar('salir');}});
 app.on('window-all-closed',()=>cerrar('sin ventanas'));
 if(!fs.existsSync(SERVIDOR))throw Error('No encuentro '+SERVIDOR);
 puerto=await elegirPuerto();arrancar();
 try{await esperarListo();}catch(e){if(!cerrando){dialog.showErrorBox('Cerritos Cámara',e.message);await cerrar('no arrancó');}return;}
 const s=leerEstado();
 ventana=new BrowserWindow({title:'Cerritos Cámara',icon:ICONO,x:s.x,y:s.y,width:s.width||1400,height:s.height||880,minWidth:960,minHeight:620,show:false,
  autoHideMenuBar:true,backgroundColor:'#111315',webPreferences:{contextIsolation:true,sandbox:true,nodeIntegration:false,spellcheck:false,backgroundThrottling:false}});
 if(s.maximized)ventana.maximize();
 ventana.on('page-title-updated',e=>e.preventDefault());
 for(const ev of ['resize','move'])ventana.on(ev,()=>{clearTimeout(ventana._t);ventana._t=setTimeout(()=>ventana&&!ventana.isDestroyed()&&guardarEstado(ventana),400);});
 ventana.on('close',e=>{guardarEstado(ventana);if(!cerrando){e.preventDefault();cerrar('ventana');}});
 ventana.once('ready-to-show',()=>{ventana.show();ventana.focus();registro('ventana visible en '+origen());
  // pruebas: CERRITOS_CAMARA_CAPTURA=archivo.png guarda una captura de la ventana a los 12 s y cierra la app
  const cap=process.env.CERRITOS_CAMARA_CAPTURA;
  if(cap)setTimeout(async()=>{try{fs.writeFileSync(cap,(await ventana.webContents.capturePage()).toPNG());registro('captura '+cap);}catch(e){registro('captura falló: '+e.message);}cerrar('captura');},12000);});
 ventana.loadURL(origen()+'/');
}
