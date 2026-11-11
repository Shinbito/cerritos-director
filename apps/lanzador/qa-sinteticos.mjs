// Videos SINTÉTICOS para probar el editor y el compilado (formatos mezclados como los que llegan de verdad).
// Cada video lleva un reloj quemado (segundos desde 0) y un pitido cada 5 s: así se comprueba el orden, los recortes y
// que el audio siga sincronizado con la imagen. Un solo ffmpeg a la vez, prioridad baja y -threads 4 (hay una maratón
// de análisis corriendo en el PC).
import fs from 'node:fs';import os from 'node:os';import {spawn} from 'node:child_process';import {dirname} from 'node:path';
export const FFMPEG=process.env.CERRITOS_FFMPEG||'ffmpeg',FFPROBE=process.env.CERRITOS_FFPROBE||'ffprobe';
export function correr(bin,args,{timeout=20*60e3}={}){return new Promise((ok,fallo)=>{const p=spawn(bin,args,{windowsHide:true,stdio:['ignore','pipe','pipe']});
 try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}let out='',err='';const t=setTimeout(()=>p.kill(),timeout);
 p.stdout.on('data',b=>out+=b);p.stderr.on('data',b=>err=(err+b).slice(-4000));p.on('error',fallo);p.on('exit',c=>{clearTimeout(t);c?fallo(Error(err.trim()||bin+' '+c)):ok(out);});});}
// Formatos: {dur,w,h,fps,audio,hevc,rotar,matriz:'bt709'|'bt470bg',vfr}
export async function sintetico(ruta,{dur=20,w=1280,h=720,fps=30,audio=true,hevc=false,rotar=0,matriz='bt709',vfr=false,etiqueta=''}={}){
 if(fs.existsSync(ruta)&&fs.statSync(ruta).size>1000)return ruta;fs.mkdirSync(dirname(ruta),{recursive:true});
 const fuente=process.platform==='win32'?":fontfile='C\\:/Windows/Fonts/arial.ttf'":'';
 const texto=`drawtext${fuente?'=':''}${fuente.slice(1)}:text='${etiqueta.replace(/[':\\]/g,'')} %{pts\\:hms}':x=20:y=20:fontsize=${Math.round(h/12)}:fontcolor=white:box=1:boxcolor=black@0.6`;
 const vf=[`testsrc2=size=${w}x${h}:rate=${fps}:duration=${dur}`,texto,...(vfr?['setpts=PTS+0.02*sin(N)/TB']:[])].join(',');
 const tmp=ruta+'.tmp'+(ruta.match(/\.\w+$/)?.[0]||'.mp4');
 const args=['-hide_banner','-loglevel','error','-y','-f','lavfi','-i',vf,
  ...(audio?['-f','lavfi','-i',`sine=frequency=880:beep_factor=4:sample_rate=48000:duration=${dur}`]:[]),
  '-map','0:v',...(audio?['-map','1:a','-c:a','aac','-b:a','96k']:[]),
  ...(hevc?['-c:v','libx265','-preset','ultrafast','-x265-params','log-level=error','-tag:v','hvc1']:['-c:v','libx264','-preset','veryfast']),'-crf','30','-pix_fmt','yuv420p','-g',String(fps),
  '-colorspace',matriz,'-color_primaries',matriz==='bt709'?'bt709':'bt470bg','-color_trc',matriz==='bt709'?'bt709':'gamma28',
  ...(vfr?['-fps_mode','vfr']:[]),...(rotar?['-metadata:s:v:0',`rotate=${rotar}`]:[]),'-threads','4','-movflags','+faststart',tmp];
 await correr(FFMPEG,args);
 // rotación del iPhone: se marca con la matriz de pantalla (display matrix) sin recomprimir
 if(rotar){const t2=tmp+'.rot.mp4';await correr(FFMPEG,['-hide_banner','-loglevel','error','-y','-display_rotation',String(rotar),'-i',tmp,'-c','copy',t2]);fs.rmSync(tmp);fs.renameSync(t2,ruta);}else fs.renameSync(tmp,ruta);
 return ruta;}
export async function probe(ruta){const j=JSON.parse(await correr(FFPROBE,['-v','error','-show_entries','format=duration:stream=index,codec_type,codec_name,width,height,sample_rate,r_frame_rate,avg_frame_rate,duration,start_time,color_space:stream_side_data=rotation','-of','json',ruta]));
 const v=j.streams.find(s=>s.codec_type==='video'),a=j.streams.find(s=>s.codec_type==='audio');return {duracion:+j.format.duration,v,a,dv:v?+v.duration:null,da:a?+a.duration:null};}
// Busca cuadros congelados largos (freezedetect) y silencio inesperado. Devuelve los tramos congelados > minimo s.
export async function congelados(ruta,minimo=2.5){let err='';try{await new Promise((ok,fallo)=>{const p=spawn(FFMPEG,['-hide_banner','-nostats','-threads','4','-i',ruta,'-vf',`scale=320:-2,freezedetect=n=0.002:d=${minimo}`,'-an','-f','null','-'],{windowsHide:true,stdio:['ignore','ignore','pipe']});
 try{os.setPriority(p.pid,os.constants.priority.PRIORITY_BELOW_NORMAL);}catch{}p.stderr.on('data',b=>err+=b);p.on('exit',ok);p.on('error',fallo);});}catch{}
 const ini=[...err.matchAll(/freeze_start: ([\d.]+)/g)].map(m=>+m[1]),fin=[...err.matchAll(/freeze_end: ([\d.]+)/g)].map(m=>+m[1]);return ini.map((s,i)=>({desde:s,hasta:fin[i]??null}));}
export function ramLibreGB(){return os.freemem()/1024**3;}
export async function esperarRam(min=3,{log=console.log}={}){for(let i=0;ramLibreGB()<min;i++){if(i%6===0)log(`RAM libre ${ramLibreGB().toFixed(1)} GB < ${min} GB: espero…`);await new Promise(r=>setTimeout(r,10e3));}}
