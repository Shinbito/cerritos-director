// ffmpeg sin interpolacion. Se ejecuta con prioridad baja y nunca bloquea el hilo de la app.
import {spawn,execFile} from 'node:child_process';import os from 'node:os';import fs from 'node:fs';import {resolve,dirname} from 'node:path';import {FFMPEG} from './var.mjs';
import {renderOficial} from './diseno.mjs';
import {fuentesClip} from './angulos.mjs';
import {codecMaximo,colorOriginal,medirCalidad,tasa} from './calidad.mjs';
import {fuentesExportacion,avisoRespaldo} from './originales-clips.mjs';
import {sondearCompleto} from './partido-media.mjs';
import {registrar} from './procesos.mjs';
import {velocidadDe,volumenDbDe} from './linea-modelo.mjs';
export function sondear(archivo){const exe=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');return new Promise((ok,fallo)=>{try{execFile(exe,['-v','error','-select_streams','v:0','-show_entries','stream=avg_frame_rate:format=duration','-of','json',archivo],{windowsHide:true,timeout:5000},(e,s)=>{if(e)return fallo(e);try{const d=JSON.parse(s),[n,q]=d.streams[0].avg_frame_rate.split('/').map(Number);ok({fps:q?n/q:0,duracion:Number(d.format.duration)});}catch(e){fallo(e);}});}catch(e){fallo(e);}});}
// Vivo (VAR, repetir jugada, recortes de la biblioteca): debe estar listo en segundos. Las exportaciones usan codecMaximo.
export const codec=(mac=process.platform==='darwin')=>mac?['-c:v','h264_videotoolbox','-b:v','20M','-allow_sw','1']:['-c:v','libx264','-preset','ultrafast','-crf','18','-threads','2'];
// Exportaciones largas (highlight, Reel): en Mac el motor de medios de Apple (no la GPU de la deteccion) con bitrate >= original.
const exportar=v=>codecMaximo(v,{mac:process.platform==='darwin'});
export function ejecutar(args,{cwd,signal}={}){return new Promise((ok,fallo)=>{const p=registrar(spawn(FFMPEG,['-hide_banner','-loglevel','error','-y',...args],{cwd,signal,windowsHide:true,stdio:['ignore','ignore','pipe']}));try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}let e='';p.stderr.on('data',b=>e=(e+b).slice(-1800));p.on('error',fallo);p.on('exit',c=>c?fallo(Error(e.trim()||'ffmpeg '+c)):ok());});}
// Cadena de atempo para cambiar la velocidad del audio. atempo solo acepta 0.5–2.0, así que se encadena:
// 4× = [2,2]; 0.25× = [0.5,0.5]; 1× = [] (no hace falta). El producto de la cadena es la velocidad pedida.
export function cadenaAtempo(velocidad){
 let v=Number(velocidad);if(!(v>0))v=1;const f=[];
 while(v>2+1e-9){f.push(2);v/=2;}
 while(v<0.5-1e-9){f.push(0.5);v*=2;}
 if(Math.abs(v-1)>1e-9)f.push(Math.round(v*1e6)/1e6);
 return f;
}
// Función PURA (sin ffmpeg): arma los filtros de velocidad y volumen de un clip. YA NO se hornean en el recorte:
// se aplican EN CADA COMPILADO (línea de tiempo, highlight horizontal e Instagram), igual en todos los paths.
// Devuelve {vf,af,cadenaAtempo,vel,db}. vf/af son null cuando no cambian nada (velocidad 1 y 0 dB => sin filtro).
//  - vf: video, setpts=PTS/velocidad (acelera o ralentiza).
//  - af: audio, cadena de atempo (velocidad) + volume=<db>dB (sube/baja el volumen).
export function filtrosEdicion({velocidad=1,volumen_db=0}={}){
 const vel=velocidadDe(velocidad),db=volumenDbDe(volumen_db);
 const cadena=cadenaAtempo(vel);
 const vf=vel!==1?`setpts=PTS/${vel}`:null;
 const partesAf=[...cadena.map(x=>`atempo=${x}`),...(db!==0?[`volume=${db}dB`]:[])];
 const af=partesAf.length?partesAf.join(','):null;
 return {vf,af,cadenaAtempo:cadena,vel,db};
}
// Recorte SIMPLE (sin hornear): corte mudo y exacto por recodificación, como siempre. La velocidad y el volumen
// NO se aplican aquí (son atributos del clip que se aplican en cada compilado); se ignora cualquier `edicion`.
export function argsRecorte(entrada,salida,inicio,fin){
 if(!Number.isFinite(inicio)||!Number.isFinite(fin)||inicio<0||fin<=inicio)throw Error('Recorte inválido.');
 return ['-i',entrada,'-ss',String(inicio),'-t',String(fin-inicio),'-an','-fps_mode','passthrough',...codec(),'-pix_fmt','yuv420p','-video_track_timescale','60000','-movflags','+faststart',salida];
}
// En TS la busqueda rapida salta fotogramas clave. Decodificar antes de -ss evita perder la jugada.
// sobra: segundos del final que se descartan (VAR: lo grabado después del instante del pedido, var.mjs sobraCorte).
// El búfer de OBS (MP4/MKV, en HEVC) no es TS: ahí -ss antes de -i es exacto al recodificar y no decodifica lo que se
// descarta, y la GPU decodifica si puede (ffmpeg vuelve solo a la CPU si no). Medido 08-12-2026 en Windows (Ryzen 3600X,
// Radeon): 15 s de un búfer de 28 s pasaron de 17,6 s a 6,4 s. Los TS de los iPhones siguen como siempre.
export function argsUltimos(entrada,salida,segundos,duracion,sobra=0){
 if(!Number.isFinite(segundos)||segundos<=0||!Number.isFinite(duracion)||duracion<=0)throw Error('Duración de clip inválida.');
 const ms=x=>Math.round(x*1000)/1000,fin=sobra>0?Math.max(duracion-sobra,Math.min(duracion,1)):duracion,inicio=sobra>0?ms(Math.max(0,fin-segundos)):Math.max(0,duracion-segundos);
 if(/\.ts$/i.test(entrada))return argsRecorte(entrada,salida,inicio,sobra>0?ms(fin):fin);
 const a=argsRecorte(entrada,salida,inicio,sobra>0?ms(fin):fin);a.splice(0,4,'-hwaccel','auto','-ss',a[3],'-i',entrada);return a;
}
function fuente(){const f=[resolve(process.env.WINDIR||'C:/Windows','Fonts/arial.ttf'),'/System/Library/Fonts/Supplemental/Arial.ttf','/System/Library/Fonts/Helvetica.ttc','/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find(f=>fs.existsSync(f));return f?"fontfile='"+f.replaceAll('\\','/').replaceAll(':','\\:')+"':":'';}
const texto=f=>`drawtext=${fuente()}textfile='${f}':fontcolor=white:fontsize=48:x=50:y=h-120:box=1:boxcolor=black@0.65:boxborderw=16`;
// velocidad/volumen_db: atributos del clip de biblioteca (editor). Se aplican AQUÍ (no horneados): el video lleva
// setpts (dividido por la velocidad, además del remate `lenta` que ya existía) y el audio lleva la cadena de atempo
// + volume=<db>dB. Con velocidad 1 y 0 dB el filtro queda idéntico al de siempre. La duración de salida se escala
// por 1/velocidad (un clip a 0.5× dura el doble).
export function argsPreparar(entrada,salida,{duracion,inicio=0,lenta=false,fps=60,rotulo=null,barra=null,encuadre=null,calidad={},audio=false,velocidad=1,volumen_db=0}={}){
 if(!Number.isFinite(duracion)||duracion<=0)throw Error('Duración inválida.');const cola=Math.min(5,duracion),normal=duracion-cola;let filtro;
 const vel=velocidadDe(velocidad),db=volumenDbDe(volumen_db),r6=n=>Math.round(n*1e6)/1e6,m=k=>r6(k/vel);
 // setpts de la parte normal: cuando la velocidad es 1 se deja la forma de siempre (sin «1*»).
 const spN=vel===1?'PTS-STARTPTS':`${m(1)}*(PTS-STARTPTS)`;
 // audio del clip: atempo (velocidad) + volume (dB). Prefijo listo para anteponer a apad.
 const af=[...cadenaAtempo(vel).map(x=>`atempo=${x}`),...(db!==0?[`volume=${db}dB`]:[])],afPre=af.length?af.join(',')+',':'',extra=af.length>0;
 if(lenta&&normal>.01)filtro=`[0:v]split[a][b];[a]trim=duration=${normal},setpts=${spN}[n];[b]trim=start=${normal},setpts=${m(2)}*(PTS-STARTPTS)[s];[n][s]concat=n=2:v=1:a=0[v]`;
 else filtro=`[0:v]setpts=${m(lenta?2:1)}*(PTS-STARTPTS)[v]`;
 filtro=`[0:v]trim=start=${inicio}:duration=${duracion},setpts=PTS-STARTPTS[src];`+filtro.replace('[0:v]','[src]');
 const W=calidad.width||1920,H=calidad.height||1080;
 const largo=r6((duracion+(lenta?cola:0))/vel);filtro+=`;[v]${encuadre||`scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`},setsar=1${rotulo&&!barra?','+(encuadre?texto(rotulo).replace('fontsize=48','fontsize=36').replace('x=50:y=h-120','x=40:y=h-300'):texto(rotulo)):''},fade=t=in:st=0:d=0.15,fade=t=out:st=${Math.max(0,largo-.15)}:d=0.15[${barra?'base':'out'}]`;if(barra)filtro+=';[1:v]scale='+W+':'+H+'[barra];[base][barra]overlay=0:0:eof_action=pass:shortest=0[out]';
 if(audio){if(audio==='silencio')filtro+=`;[${barra?2:1}:a]atrim=duration=${largo},asetpts=PTS-STARTPTS[outa]`;else{filtro+=`;[0:a]atrim=start=${inicio}:duration=${duracion},asetpts=PTS-STARTPTS[asrc]`;if(lenta&&normal>.01)filtro+=`;[asrc]asplit[an][as];[an]atrim=duration=${normal},asetpts=PTS-STARTPTS[anormal];[as]atrim=start=${normal},asetpts=PTS-STARTPTS,atempo=0.5[alenta];[anormal][alenta]concat=n=2:v=0:a=1`+(extra?`[amid];[amid]${afPre}apad,atrim=duration=${largo}[outa]`:`[outa]`);else filtro+=`;[asrc]${afPre}apad,atrim=duration=${largo}[outa]`;}}
 return ['-i',entrada,...(barra?['-framerate',String(fps),'-i',barra]:[]),...(audio==='silencio'?['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']:[]),'-filter_complex',filtro,'-map','[out]',...(audio?['-map','[outa]','-c:a','aac','-b:a','256k','-ar','48000','-ac','2']:['-an']),'-r',String(fps),...exportar(calidad),'-pix_fmt',calidad.pix_fmt||'yuv420p',...colorOriginal(calidad),'-video_track_timescale','60000','-movflags','+faststart',salida];
}
export async function prepararAngulos(b,c,salida,{correr=ejecutar,...opciones}={}) {
 const fuentes=opciones.fuentes||fuentesClip(c),dir=dirname(salida),nombres=[],fps=opciones.fps||(fuentes.some(f=>f.fps>=50)?60:30);
 const vel=velocidadDe(c.velocidad);
 try {
 for(const [i,f] of fuentes.entries()) {
  const nombre=fuentes.length===1?salida:resolve(dir,`angulo-${c.id}-${i}.mp4`);
  nombres.push(nombre);
  await correr(argsPreparar(f.ruta||b.archivo(f.archivo),nombre,{...opciones,...(f.camara==='Al aire'?{barra:null}:{}),audio:opciones.conAudio?(f.info?.streams.some(s=>s.codec_type==='audio')?'original':'silencio'):false,inicio:f.inicio,duracion:f.duracion,lenta:c.lenta,fps,velocidad:c.velocidad,volumen_db:c.volumen_db}),opciones);
 }
 if(nombres.length>1) {
  const lista=resolve(dir,'angulos-'+c.id+'.txt');
  fs.writeFileSync(lista,nombres.map(n=>`file '${n.replaceAll('\\','/').replaceAll("'","'\\''")}'`).join('\n'));
  await correr(['-f','concat','-safe','0','-i',lista,'-c','copy','-movflags','+faststart',salida],opciones);
 }
 return {duracion:fuentes.reduce((s,f)=>s+f.duracion+(c.lenta?Math.min(5,f.duracion):0),0)/vel};
 } finally {if(fuentes.length>1){fs.rmSync(resolve(dir,'angulos-'+c.id+'.txt'),{force:true});for(const n of nombres)fs.rmSync(n,{force:true});}}
}
// El VAR nunca va en un highlight, aunque se haya marcado «Incluir».
export function planHighlight(clips){return clips.filter(c=>c.incluir&&c.tipo!=='var').sort((a,b)=>(a.orden??0)-(b.orden??0)||a.seg-b.seg).map(c=>({id:c.id,entrada:c.archivo,duracion:c.duracion,lenta:c.lenta,rotulo:c.rotulo||'Jugada',fps:c.fps||60}));}
export async function armarHighlight(b,{correr=ejecutar,renderizar=renderOficial,resolverFuentes=fuentesExportacion,sonda=sondearCompleto}={}){
 const revision=b.lista().revision||0,plan=planHighlight(b.lista().clips);if(!plan.length)throw Error('No hay goles o jugadas incluidos en el highlight.');const dir=resolve(b.dir,'.cerritos'),p=b.lista().partido;
 const fuentes=new Map(plan.map(c=>[c.id,resolverFuentes(b,b.clip(c.id))])),origenes=[...fuentes.values()].flat();for(const f of origenes)f.info||=await sonda(f.ruta||b.archivo(f.archivo));const videos=origenes.map(f=>f.info.streams.find(s=>s.codec_type==='video'));const mayor=videos.reduce((a,v)=>v.width*v.height>a.width*a.height?v:a,videos[0]);const calidad={...mayor,codec_name:videos.some(v=>v.codec_name==='hevc')?'hevc':mayor.codec_name};const fps=Math.max(60,...videos.map(v=>tasa(v.r_frame_rate)||60));
 fs.mkdirSync(dir,{recursive:true});b.highlight({estado:'armando',mensaje:'Preparando placa y clips…'});
 try{const grafica=await renderizar(b,plan),nombres=['placa.mp4'];const placa=`${p.equipo_local||'Local'} vs ${p.equipo_visitante||'Visita'}\n${p.goles_local??''} - ${p.goles_visitante??''}\n${p.fecha||new Date().toLocaleDateString('es-CL')}`;fs.writeFileSync(resolve(dir,'placa.txt'),placa);
  async function placaVideo(archivo,png,txt){const filtro=png?'[1:v]scale='+calidad.width+':'+calidad.height+'[png];[0:v][png]overlay=0:0:shortest=1[out]':`[0:v]drawtext=${fuente()}textfile='${txt}':fontcolor=0xF7B618:fontsize=48:x=(w-text_w)/2:y=(h-text_h)/2[out]`;await correr(['-f','lavfi','-i',`color=c=0x141414:s=${calidad.width}x${calidad.height}:r=${fps}:d=3`,...(png?['-loop','1','-i',png]:[]),'-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-filter_complex',filtro,'-map','[out]','-t','3','-r',String(fps),'-map',png?'2:a:0':'1:a:0','-c:a','aac','-b:a','256k','-ar','48000','-ac','2',...exportar(calidad),'-pix_fmt',calidad.pix_fmt||'yuv420p',...colorOriginal(calidad),'-video_track_timescale','60000',resolve(dir,archivo)],{cwd:dir});}
  await placaVideo('placa.mp4',grafica.ok?grafica.previa:null,'placa.txt');
  for(const c of plan){const nombre='highlight-'+c.id+'.mp4',rotulo=c.id+'.txt';fs.writeFileSync(resolve(dir,rotulo),c.rotulo);await prepararAngulos(b,b.clip(c.id),resolve(dir,nombre),{correr,cwd:dir,fps,calidad,conAudio:true,fuentes:fuentes.get(c.id),rotulo,barra:grafica.ok?grafica.goles[c.id]:null});nombres.push(nombre);}
  fs.writeFileSync(resolve(dir,'final.txt'),'FINAL\n'+placa+'\n'+b.lista().clips.filter(c=>c.tipo==='gol').map(c=>c.rotulo).join('\n'));await placaVideo('final.mp4',grafica.ok?grafica.final:null,'final.txt');nombres.push('final.mp4');
  fs.writeFileSync(resolve(dir,'concat.txt'),nombres.map(n=>`file '${n}'`).join('\n')+'\n');const nombre='Highlight.mp4';await correr(['-f','concat','-safe','1','-i','concat.txt','-c','copy','-movflags','+faststart',resolve(b.dir,nombre)],{cwd:dir});
  const resultado={estado:'listo',archivo:nombre,ruta:resolve(b.dir,nombre),calidad:{originales:origenes.map(f=>medirCalidad(f.info)),exportado:medirCalidad(await sonda(resolve(b.dir,nombre)))},creado:new Date().toISOString(),clips:plan.length,fps,obsoleto:(b.lista().revision||0)!==revision,diseno:grafica.ok?'oficial':'simple',aviso:[grafica.ok?null:grafica.mensaje,avisoRespaldo(origenes)].filter(Boolean).join(' · ')||null,fuentes:origenes.map(f=>f.origen||'original')};b.highlight(resultado);return resultado;
 }catch(e){b.highlight({estado:'error',mensaje:e.message});throw e;}
}
