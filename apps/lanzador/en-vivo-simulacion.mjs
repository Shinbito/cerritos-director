import {destinoSubidaPrueba} from './subida-pruebas.mjs';
// Simulación de un partido completo para la FASE B (sin iPhones, sin OBS real, sin YouTube, sin VPS real):
// cronómetro simulado inicio -> 1T (corte de 7 min con "Ahora no" y "Sí") -> VAR -> entretiempo (highlight del 1T y
// "Pasar al aire" en un OBS falso) -> 2T (la cámara fija se desconecta 30 s) -> final (línea armada sola, pregunta,
// subir con YouTube simulado) + "Enviar al bot". Los dos búferes del VAR se imitan con trozos .ts de 10 s reales
// (ffmpeg en CPU, 160x90) que se escriben al ritmo del reloj simulado y se reciclan como el búfer de verdad.
import fs from 'node:fs';import http from 'node:http';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {EnVivo} from './en-vivo-director.mjs';
import {EditorLinea} from './linea-editor.mjs';
import {FFMPEG} from './var.mjs';
const ff=args=>execFileSync(FFMPEG,['-v','error','-y',...args],{windowsHide:true});
const SEG=10,WRAP=62;
// Servidor de subida falso con el protocolo del link firmado (GET estado, PUT ?offset, POST /fin?sha256).
export function servidorSubidaFalso(){const archivos=new Map();let cortarUnaVez=true;
 const srv=http.createServer(async(q,r)=>{const u=new URL(q.url,'http://x'),fin=u.pathname.endsWith('/fin'),nombre=u.searchParams.get('nombre')||'sin-nombre',a=archivos.get(nombre)||{partes:[],bytes:0};archivos.set(nombre,a);
  const json=(c,d)=>{r.writeHead(c,{'Content-Type':'application/json'});r.end(JSON.stringify(d));};
  if(u.searchParams.get('firma')!=='ok')return json(403,{error:'firma inválida'});
  if(q.method==='GET')return json(200,{recibidos:a.bytes});
  const partes=[];for await(const b of q)partes.push(b);const cuerpo=Buffer.concat(partes);
  if(q.method==='PUT'){const off=Number(u.searchParams.get('offset'));if(off!==a.bytes)return json(409,{recibidos:a.bytes,error:'offset'});
   // la primera vez se "corta" la conexión a la mitad para probar la reanudación
   if(cortarUnaVez&&cuerpo.length>1000){cortarUnaVez=false;a.partes.push(cuerpo.subarray(0,500));a.bytes+=500;return json(500,{error:'corte simulado'});}
   a.partes.push(cuerpo);a.bytes+=cuerpo.length;return json(200,{recibidos:a.bytes});}
  if(q.method==='POST'&&fin){const {createHash}=await import('node:crypto');const sha=createHash('sha256').update(Buffer.concat(a.partes)).digest('hex');if(sha!==u.searchParams.get('sha256'))return json(400,{error:'sha256 distinto'});a.cerrado=true;a.sha256=sha;return json(200,{nombre,bytes:a.bytes,sha256:sha});}
  json(404,{error:'?'});});
 return new Promise(ok=>srv.listen(0,'127.0.0.1',()=>ok({archivos,link:`http://127.0.0.1:${srv.address().port}/subir/partido?firma=ok&nombre={nombre}`,cerrar:()=>new Promise(r=>srv.close(r))})));}
// OBS falso: escenas, fuentes y programa (registra las órdenes).
export function obsFalso(){const o={escenas:new Set(['Partido']),programa:'Partido',entradas:new Map(),items:new Map(),ordenes:[]};
 o.pedir=async(tipo,d={})=>{o.ordenes.push(tipo);switch(tipo){
  case 'GetCurrentProgramScene':return {currentProgramSceneName:o.programa};
  case 'GetSceneList':return {scenes:[...o.escenas].map(sceneName=>({sceneName}))};
  case 'CreateScene':o.escenas.add(d.sceneName);return {};
  case 'GetInputList':return {inputs:[...o.entradas.entries()].map(([inputName,e])=>({inputName,inputKind:e.kind}))};
  case 'CreateInput':o.entradas.set(d.inputName,{kind:d.inputKind,settings:d.inputSettings});o.items.set(d.sceneName,[{sourceName:d.inputName,sceneItemId:1}]);return {};
  case 'SetInputSettings':o.entradas.get(d.inputName).settings=d.inputSettings;return {};
  case 'GetSceneItemList':return {sceneItems:o.items.get(d.sceneName)||[]};
  case 'GetVideoSettings':return {baseWidth:1920,baseHeight:1080};
  case 'SetCurrentProgramScene':if(!o.escenas.has(d.sceneName))throw Error('No existe la escena');o.programa=d.sceneName;return {};
  default:return {};}};return o;}
// Cámara simulada: escribe un trozo de 10 s en su búfer cada 10 s del reloj simulado (mientras esté "conectada").
function camaraFalsa(dir,plantilla){fs.mkdirSync(dir,{recursive:true});let i=0;
 return {escribir(fin_ms){const f=resolve(dir,`seg${String(i%WRAP).padStart(3,'0')}.ts`);fs.copyFileSync(plantilla,f);const t=new Date(fin_ms);fs.utimesSync(f,t,t);i++;}};}
export async function simularPartido({dir,minutos1T=9,minutos2T=4,paso=2000,varEn=8.6,log=()=>{}}){
 fs.mkdirSync(dir,{recursive:true});const T0=Date.parse('2026-11-08T15:00:00Z');let ahora=T0;const reloj=()=>ahora;
 // medios sintéticos
 const anim=resolve(dir,'animaciones'),clipsDir=resolve(dir,'partido');fs.mkdirSync(anim,{recursive:true});fs.mkdirSync(clipsDir,{recursive:true});
 const plantilla=c=>{const f=resolve(dir,`plantilla-${c}.ts`);ff(['-f','lavfi','-i',`testsrc2=s=160x90:r=30:d=${SEG}`,'-vf',`hue=h=${c==='gimbal'?0:120}`,'-c:v','libx264','-preset','ultrafast','-g','30','-pix_fmt','yuv420p','-f','mpegts',f]);return f;};
 const gen=(f,d,s='320x180')=>ff(['-f','lavfi','-i',`testsrc2=s=${s}:r=30:d=${d}`,'-f','lavfi','-i',`sine=f=440:d=${d}`,'-c:v','libx264','-preset','ultrafast','-pix_fmt','yuv420p','-c:a','aac','-shortest',f]);
 gen(resolve(anim,'inicio.mp4'),2);gen(resolve(anim,'final.mp4'),2);
 for(const n of ['GOL 1T.mp4','Jugada 1T.mp4','VAR 1T.mp4','GOL 2T.mp4'])gen(resolve(clipsDir,n),2);
 const clips=[{id:'g1',tipo:'gol',archivo:'GOL 1T.mp4',duracion:2,incluir:true,orden:1,periodo:1,rotulo:'GOL 1T'},{id:'j1',tipo:'jugada',archivo:'Jugada 1T.mp4',duracion:2,incluir:true,orden:2,periodo:1,rotulo:'Jugada 1T'},
  {id:'v1',tipo:'var',archivo:'VAR 1T.mp4',duracion:2,incluir:true,orden:3,periodo:1},{id:'g2',tipo:'gol',archivo:'GOL 2T.mp4',duracion:2,incluir:true,orden:4,periodo:2,rotulo:'GOL 2T'}];
 let highlight=null;const b={dir:clipsDir,archivo:n=>resolve(clipsDir,n),highlight:h=>{highlight=h;},lista:()=>({highlight,clips})};
 const partido={fixture_id:901,equipo_local:'Cuervos',equipo_visitante:'3 Leches'};
 const j={b,d:{partido,config:{animaciones:anim},youtube:{},highlightYoutube:{},pedidos:{},estado:'Esperando'},t:{lista:()=>[],ruta:()=>null}};
 const pedidos=[],quemados=[];
 const completos={trabajos:new Map([['901',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,oauth:{estado:()=>({configurado:true,conectado:true})},planillaDe:async()=>({goles:[]}),
  // marcador simulado: se copia el video (el quemado real usa el navegador y la planilla; se prueba en fuente-partido)
  marcador:async(entrada,salida)=>{quemados.push(entrada);fs.copyFileSync(entrada,salida);return {codec:'copia'};},
  pedir(a){pedidos.push(a);j.d.youtube.video={id:'sim',url:'https://youtu.be/sim'};return {};}};
 const editor=new EditorLinea({completos});
 const subida=await servidorSubidaFalso(),obs=obsFalso();
 const buf={gimbal:resolve(dir,'buffer/iPhone1'),fija:resolve(dir,'buffer/iPhone2')};
 const cams={gimbal:camaraFalsa(buf.gimbal,plantilla('gimbal')),fija:camaraFalsa(buf.fija,plantilla('fija'))};
 const conectado={gimbal:true,fija:true};let cortes=0;
 const envivo=new EnVivo({completos,editor,dir:resolve(dir,'local'),log,ahora:reloj,linkBot:subida.link,validarDestino:destinoSubidaPrueba(subida.link),esperaCopiaMs:30000,
  camaras:()=>[{nombre:'iPhone 1',rol:'gimbal',conectado:conectado.gimbal},{nombre:'iPhone 2',rol:'fija',conectado:conectado.fija}],
  bufferDe:n=>n==='iPhone 1'?buf.gimbal:buf.fija,cortarGrabacion:async()=>{cortes++;},obs:{listo:()=>true,pedir:obs.pedir}});
 const eventos=[];let siguienteSeg=T0+SEG*1000;
 const esperar=async()=>{for(let k=0;k<400&&(envivo.trabajando||envivo.copiando);k++)await new Promise(r=>setTimeout(r,25));};
 const avanzar=async(ms,t,{grabar,terminado=false,cada}={})=>{const fin=ahora+ms;while(ahora<fin){ahora+=paso;
   while(siguienteSeg<=ahora){for(const k of ['gimbal','fija'])if(conectado[k])cams[k].escribir(siguienteSeg);siguienteSeg+=SEG*1000;}
   const ev=envivo.paso({...partido,...t},{grabar,terminado});eventos.push(...ev.map(e=>e.tipo));await esperar();if(cada)await cada();}};
 const min=m=>m*60000;
 // 1T
 await avanzar(min(7)+paso,{estado:'corriendo',periodo:1},{grabar:true});
 const aviso1=envivo.estado().corte;envivo.posponer();
 await avanzar(min(1)+paso,{estado:'corriendo',periodo:1},{grabar:true});
 const aviso2=envivo.estado().corte;await envivo.cortar();await esperar();
 await avanzar(min(varEn-8),{estado:'corriendo',periodo:1},{grabar:true});
 await avanzar(40000,{estado:'var',periodo:1},{grabar:false});
 await avanzar(min(minutos1T-varEn),{estado:'corriendo',periodo:1},{grabar:true});
 // entretiempo: highlight del 1T y al aire
 await avanzar(60000,{estado:'entretiempo',periodo:1},{grabar:false});
 for(let k=0;k<600&&!['listo','error','sin jugadas'].includes(envivo.d.highlight1T?.estado);k++){await envivo.trabajar();await esperar();await new Promise(r=>setTimeout(r,100));}
 const h1=structuredClone(envivo.d.highlight1T),lineaH1=structuredClone(j.d.lineaHighlight);
 const aire=await envivo.pasarAlAire();const programa=obs.programa;await envivo.volver();const vuelta=obs.programa;
 // 2T, la cámara fija se cae 30 s
 await avanzar(min(1),{estado:'corriendo',periodo:2},{grabar:true});
 conectado.fija=false;await avanzar(30000,{estado:'corriendo',periodo:2},{grabar:true});conectado.fija=true;
 await avanzar(min(minutos2T-1.5),{estado:'corriendo',periodo:2},{grabar:true});
 await avanzar(paso,{estado:'finalizado',periodo:2},{grabar:false});
 await avanzar(40000,{estado:'finalizado',periodo:2},{grabar:false});
 for(let k=0;k<900&&!(envivo.d.armado?.estado==='listo'&&envivo.d.armado.resumenFinal);k++){await envivo.trabajar();await esperar();if(envivo.d.armado?.estado==='error')break;await new Promise(r=>setTimeout(r,100));}
 const pregunta=structuredClone(envivo.estado()),lineaFinal=structuredClone(j.d.linea);
 envivo.decidir('subir');
 for(let k=0;k<1800&&!pedidos.includes('subir');k++){await envivo.trabajar();await esperar();if(envivo.d.final?.subida==='error')break;await new Promise(r=>setTimeout(r,100));}
 // capsulas de la fija pendientes (la última se sube al cerrar)
 for(let k=0;k<200&&Object.values(envivo.d.subidas||{}).some(s=>!['subida','guardada'].includes(s.estado));k++){await envivo.trabajar();await esperar();await new Promise(r=>setTimeout(r,100));}
 const bot=await envivo.enviarAlBot();
 // recuperación: otra instancia lee el mismo registro
 const otra=new EnVivo({completos,editor,dir:resolve(dir,'local'),ahora:reloj,camaras:()=>[],bufferDe:()=>null});
 await subida.cerrar();
 return {envivo,j,pregunta,lineaFinal,h1,lineaH1,aviso1,aviso2,cortes,aire,programa,vuelta,pedidos,quemados,eventos,subidas:subida.archivos,bot,recuperado:otra.d,compilacion:j.d.ultimaCompilacion,unido:j.d.unido};
}
