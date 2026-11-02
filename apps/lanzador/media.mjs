// ffmpeg sin interpolacion. Se ejecuta con prioridad baja y nunca bloquea el hilo de la app.
import {spawn,execFile} from 'node:child_process';import os from 'node:os';import fs from 'node:fs';import {resolve,dirname} from 'node:path';import {FFMPEG} from './var.mjs';
import {renderOficial} from './diseno.mjs';
import {fuentesClip} from './angulos.mjs';
export function sondear(archivo){const exe=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');return new Promise((ok,fallo)=>{try{execFile(exe,['-v','error','-select_streams','v:0','-show_entries','stream=avg_frame_rate:format=duration','-of','json',archivo],{windowsHide:true,timeout:5000},(e,s)=>{if(e)return fallo(e);try{const d=JSON.parse(s),[n,q]=d.streams[0].avg_frame_rate.split('/').map(Number);ok({fps:q?n/q:0,duracion:Number(d.format.duration)});}catch(e){fallo(e);}});}catch(e){fallo(e);}});}
export const codec=(mac=process.platform==='darwin')=>mac?['-c:v','h264_videotoolbox','-b:v','8M']:['-c:v','libx264','-preset','ultrafast','-crf','22','-threads','2'];
export function ejecutar(args,{cwd,signal}={}){return new Promise((ok,fallo)=>{const p=spawn(FFMPEG,['-hide_banner','-loglevel','error','-y',...args],{cwd,signal,windowsHide:true,stdio:['ignore','ignore','pipe']});try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}let e='';p.stderr.on('data',b=>e=(e+b).slice(-1800));p.on('error',fallo);p.on('exit',c=>c?fallo(Error(e.trim()||'ffmpeg '+c)):ok());});}
export function argsRecorte(entrada,salida,inicio,fin){if(!Number.isFinite(inicio)||!Number.isFinite(fin)||inicio<0||fin<=inicio)throw Error('Recorte inválido.');return ['-i',entrada,'-ss',String(inicio),'-t',String(fin-inicio),'-an','-fps_mode','passthrough',...codec(),'-pix_fmt','yuv420p','-video_track_timescale','60000','-movflags','+faststart',salida];}
// En TS la busqueda rapida salta fotogramas clave. Decodificar antes de -ss evita perder la jugada.
export function argsUltimos(entrada,salida,segundos,duracion){
 if(!Number.isFinite(segundos)||segundos<=0||!Number.isFinite(duracion)||duracion<=0)throw Error('Duración de clip inválida.');
 return argsRecorte(entrada,salida,Math.max(0,duracion-segundos),duracion);
}
function fuente(){const f=[resolve(process.env.WINDIR||'C:/Windows','Fonts/arial.ttf'),'/System/Library/Fonts/Supplemental/Arial.ttf','/System/Library/Fonts/Helvetica.ttc','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(f=>fs.existsSync(f));return f?"fontfile='"+f.replaceAll('\\','/').replaceAll(':','\\:')+"':":'';}
const texto=f=>`drawtext=${fuente()}textfile='${f}':fontcolor=white:fontsize=48:x=50:y=h-120:box=1:boxcolor=black@0.65:boxborderw=16`;
export function argsPreparar(entrada,salida,{duracion,inicio=0,lenta=false,fps=60,rotulo=null,barra=null,encuadre=null}={}){
 if(!Number.isFinite(duracion)||duracion<=0)throw Error('Duración inválida.');const cola=Math.min(5,duracion),normal=duracion-cola;let filtro;
 if(lenta&&normal>.01)filtro=`[0:v]split[a][b];[a]trim=duration=${normal},setpts=PTS-STARTPTS[n];[b]trim=start=${normal},setpts=2*(PTS-STARTPTS)[s];[n][s]concat=n=2:v=1:a=0[v]`;
 else filtro=`[0:v]setpts=${lenta?2:1}*(PTS-STARTPTS)[v]`;
 filtro=`[0:v]trim=start=${inicio}:duration=${duracion},setpts=PTS-STARTPTS[src];`+filtro.replace('[0:v]','[src]');
 const largo=duracion+(lenta?cola:0);filtro+=`;[v]${encuadre||'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2'},setsar=1${rotulo&&!barra?','+(encuadre?texto(rotulo).replace('fontsize=48','fontsize=36').replace('x=50:y=h-120','x=40:y=h-300'):texto(rotulo)):''},fade=t=in:st=0:d=0.15,fade=t=out:st=${Math.max(0,largo-.15)}:d=0.15[${barra?'base':'out'}]`;if(barra)filtro+=';[base][1:v]overlay=0:0:eof_action=pass:shortest=0[out]';
 return ['-i',entrada,...(barra?['-framerate','30','-i',barra]:[]),'-filter_complex',filtro,'-map','[out]','-an','-r',String(fps>=50?60:30),...codec(),'-pix_fmt','yuv420p','-video_track_timescale','60000','-movflags','+faststart',salida];
}
export async function prepararAngulos(b,c,salida,{correr=ejecutar,...opciones}={}) {
 const fuentes=fuentesClip(c),dir=dirname(salida),nombres=[],fps=opciones.fps||(fuentes.some(f=>f.fps>=50)?60:30);
 try {
 for(const [i,f] of fuentes.entries()) {
  const nombre=fuentes.length===1?salida:resolve(dir,`angulo-${c.id}-${i}.mp4`);
  nombres.push(nombre);
  await correr(argsPreparar(b.archivo(f.archivo),nombre,{...opciones,...(f.camara==='Al aire'?{barra:null}:{}),inicio:f.inicio,duracion:f.duracion,lenta:c.lenta,fps}),opciones);
 }
 if(nombres.length>1) {
  const lista=resolve(dir,'angulos-'+c.id+'.txt');
  fs.writeFileSync(lista,nombres.map(n=>`file '${n.replaceAll('\\','/').replaceAll("'","'\\''")}'`).join('\n'));
  await correr(['-f','concat','-safe','0','-i',lista,'-c','copy','-movflags','+faststart',salida],opciones);
 }
 return {duracion:fuentes.reduce((s,f)=>s+f.duracion+(c.lenta?Math.min(5,f.duracion):0),0)};
 } finally {if(fuentes.length>1){fs.rmSync(resolve(dir,'angulos-'+c.id+'.txt'),{force:true});for(const n of nombres)fs.rmSync(n,{force:true});}}
}
export function planHighlight(clips){return clips.filter(c=>c.incluir).sort((a,b)=>(a.orden??0)-(b.orden??0)||a.seg-b.seg).map(c=>({id:c.id,entrada:c.archivo,duracion:c.duracion,lenta:c.lenta,rotulo:c.rotulo||'Jugada',fps:c.fps||60}));}
export async function armarHighlight(b,{correr=ejecutar,renderizar=renderOficial}={}){
 const revision=b.lista().revision||0,plan=planHighlight(b.lista().clips);if(!plan.length)throw Error('No hay goles o jugadas incluidos en el highlight.');const dir=resolve(b.dir,'.cerritos'),p=b.lista().partido,fps=plan.some(c=>c.fps>=50)?60:30;
 fs.mkdirSync(dir,{recursive:true});b.highlight({estado:'armando',mensaje:'Preparando placa y clips…'});
 try{const grafica=await renderizar(b,plan),nombres=['placa.mp4'];const placa=`${p.equipo_local||'Local'} vs ${p.equipo_visitante||'Visita'}\n${p.goles_local??''} - ${p.goles_visitante??''}\n${p.fecha||new Date().toLocaleDateString('es-CL')}`;fs.writeFileSync(resolve(dir,'placa.txt'),placa);
  async function placaVideo(archivo,png,txt){const filtro=png?'[0:v][1:v]overlay=0:0:shortest=1[out]':`[0:v]drawtext=${fuente()}textfile='${txt}':fontcolor=0xF7B618:fontsize=48:x=(w-text_w)/2:y=(h-text_h)/2[out]`;await correr(['-f','lavfi','-i',`color=c=0x141414:s=1920x1080:r=${fps}:d=3`,...(png?['-loop','1','-i',png]:[]),'-filter_complex',filtro,'-map','[out]','-t','3','-r',String(fps),'-an',...codec(),'-pix_fmt','yuv420p','-video_track_timescale','60000',resolve(dir,archivo)],{cwd:dir});}
  await placaVideo('placa.mp4',grafica.ok?grafica.previa:null,'placa.txt');
  for(const c of plan){const nombre='highlight-'+c.id+'.mp4',rotulo=c.id+'.txt';fs.writeFileSync(resolve(dir,rotulo),c.rotulo);await prepararAngulos(b,b.clip(c.id),resolve(dir,nombre),{correr,cwd:dir,fps,rotulo,barra:grafica.ok?grafica.goles[c.id]:null});nombres.push(nombre);}
  fs.writeFileSync(resolve(dir,'final.txt'),'FINAL\n'+placa+'\n'+b.lista().clips.filter(c=>c.tipo==='gol').map(c=>c.rotulo).join('\n'));await placaVideo('final.mp4',grafica.ok?grafica.final:null,'final.txt');nombres.push('final.mp4');
  fs.writeFileSync(resolve(dir,'concat.txt'),nombres.map(n=>`file '${n}'`).join('\n')+'\n');const nombre='Highlight.mp4';await correr(['-f','concat','-safe','1','-i','concat.txt','-c','copy','-movflags','+faststart',resolve(b.dir,nombre)],{cwd:dir});
  const resultado={estado:'listo',archivo:nombre,ruta:resolve(b.dir,nombre),creado:new Date().toISOString(),clips:plan.length,fps,obsoleto:(b.lista().revision||0)!==revision,diseno:grafica.ok?'oficial':'simple',aviso:grafica.ok?null:grafica.mensaje};b.highlight(resultado);return resultado;
 }catch(e){b.highlight({estado:'error',mensaje:e.message});throw e;}
}
