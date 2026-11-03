// Prueba de punta a punta de la grabacion limpia: escena "Partido", perfil, Source Record y respaldo de programa.
//   node apps/lanzador/probar-obs-limpio.mjs                 -> contra el OBS FALSO en memoria (no toca nada real)
//   node apps/lanzador/probar-obs-limpio.mjs --sin-plugin    -> OBS falso sin Source Record (respaldo de programa)
//   node apps/lanzador/probar-obs-limpio.mjs --obs-real --si -> contra el OBS de este equipo (ws://127.0.0.1:4455).
//     CAMBIA escenas y GRABA ~12 s: solo sin transmitir. Se niega si OBS esta transmitiendo.
// Camaras: las de .local/camaras.json si existen; si no, "Cámara 1".."Cámara 2" (deben existir en OBS real).
import fs from 'node:fs';import os from 'node:os';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
import {ObsCliente} from './obs-cliente.mjs';import {crearObsFalso} from './obs-falso.mjs';import {prepararPartido,cortarEnPartido} from './obs-escenas.mjs';
import {GrabacionOBS,configurarPerfil,segmentosPartido} from './obs-grabacion.mjs';
const real=process.argv.includes('--obs-real');if(real&&!process.argv.includes('--si')){console.log('Agrega --si para confirmar: cambia escenas y graba en el OBS real.');process.exit(1);}
const AQUI=dirname(fileURLToPath(import.meta.url));const espera=ms=>new Promise(r=>setTimeout(r,ms));
let camaras=[{escena:'Cámara 1',fuente:'IPhone 1'},{escena:'Cámara 2',fuente:'IPhone 2'}];try{camaras=JSON.parse(fs.readFileSync(resolve(AQUI,'.local/camaras.json'),'utf8'));}catch{}
const falso=real?null:crearObsFalso({plugin:!process.argv.includes('--sin-plugin')});
if(falso)for(const c of camaras){await falso.pedir('CreateScene',{sceneName:c.escena});await falso.pedir('CreateInput',{sceneName:c.escena,inputName:c.fuente,inputKind:'browser_source',inputSettings:{}});}
if(falso){await falso.pedir('CreateScene',{sceneName:'Repeticion'});await falso.pedir('SetCurrentProgramScene',{sceneName:camaras[0].escena});}
const cli=new ObsCliente({WebSocketImpl:falso?falso.WebSocket:globalThis.WebSocket,reintentar:0});const pedir=(t,d)=>cli.pedir(t,d);
await cli.conectar();const v=await pedir('GetVersion');console.log('OBS',v.obsVersion,'websocket',v.obsWebSocketVersion,real?'(REAL)':'(falso)');
if(real&&(await pedir('GetStreamStatus')).outputActive){console.log('OBS está transmitiendo: no se prueba.');process.exit(1);}
const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-obs-limpio-'));const g=new GrabacionOBS({pedir,carpeta:()=>dir,log:t=>console.log('  ·',t)});
cli.on('CurrentProgramSceneChanged',d=>g.alCambiarPrograma(d.sceneName));
const perfil=await configurarPerfil(pedir);console.log('Perfil:',JSON.stringify(perfil));
const partido=await prepararPartido(pedir,camaras);console.log('Partido:',JSON.stringify(partido));
console.log('Modo:',await g.detectar());
const p={fixture_id:'prueba',equipo_local:'PRUEBA APP',equipo_visitante:'Cerritos',estado:'corriendo',periodo:1};
await g.aplicar(true,p);await espera(3000);
if(partido.camaras[1]){await cortarEnPartido(pedir,partido.camaras[1],partido.camaras);console.log('Corte a',partido.camaras[1],'dentro de Partido');}
const hayRep=(await pedir('GetSceneList')).scenes.some(s=>s.sceneName==='Repeticion');
if(hayRep){await pedir('SetCurrentProgramScene',{sceneName:'Repeticion'});await espera(3000);await pedir('SetCurrentProgramScene',{sceneName:partido.escena});}
await g.aplicar(false,{...p,estado:'pausado'});await espera(2000);await g.aplicar(true,p);await espera(3000);
await g.aplicar(false,{...p,estado:'entretiempo'});await espera(500);
console.log('Segmentos:',JSON.stringify(segmentosPartido(dir,'prueba'),null,1));console.log('Índice en',dir);
cli.cerrar();
