// Comando unico de la prueba con video pregrabado (ver apps/gimbal-director/PRUEBA_VIDEO.md):
//   node prueba_video/correr.mjs --cache D:/futbol-bot/cache/<partido> [--video ruta.mp4] [--fov 65] [--salida carpeta]
//        [--ventana 1] [--fps 20] [--latencia 0.15] [--tau 0.12] [--ventana-s 10] [--clips 4] [--config config.json]
//        [--modo preciso|suave] [--mascara x1,y1,x2,y2 (fraccion; marcador quemado, se repite)] [--rehacer-movimiento] [--sin-clips] [--python ruta/python.exe]
// 1) movimiento_camara.py: movimiento del camarografo (CPU, ~4-5 min por 20 min de video; se reutiliza si ya existe)
// 2) gimbal_en_video.mjs: seguidor real de la app en lazo cerrado + metricas (segundos)
// 3) clips_reporte.py: clips MP4 de los mejores/peores tramos + reporte.html (CPU, ~10 s por clip)
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {correr} from './gimbal_en_video.mjs';
const here=dirname(fileURLToPath(import.meta.url));
const argv=process.argv.slice(2),arg=(n,d)=>{const i=argv.indexOf(n);return i>=0?argv[i+1]:d;},tiene=n=>argv.includes(n);
const cache=arg('--cache');if(!cache){console.error('Uso: node prueba_video/correr.mjs --cache D:/futbol-bot/cache/<partido> [--video ruta] [--fov 65]');process.exit(2);}
const salida=resolve(arg('--salida',resolve(here,'../../../../resultados_prueba_video',basename(cache))));
// --modo preciso|suave: resultados en <salida>/<modo>/ (el movimiento del humano se comparte en <salida>)
const modo=arg('--modo'),destino=modo?resolve(salida,modo):salida;
const python=arg('--python',process.env.PYTHON||'D:/futbol-bot/venv/Scripts/python.exe');
const video=arg('--video');
const mascaras=argv.flatMap((x,i)=>x==='--mascara'?['--mascara',argv[i+1]]:[]);// zonas fijas a ignorar en el flujo (marcador)
const py=(script,extra,dir=salida)=>{const r=spawnSync(python,[resolve(here,script),'--cache',cache,'--salida',dir,...(video?['--video',video]:[]),...extra],{stdio:'inherit'});
 if(r.status!==0){console.error(script+' fallo ('+(r.error?.message||r.status)+')');process.exit(1);}};
fs.mkdirSync(salida,{recursive:true});
const archivoMov=salida+'/movimiento_humano.parquet';
if(!fs.existsSync(archivoMov)||tiene('--rehacer-movimiento')){console.log('1/3 movimiento del camarografo...');py('movimiento_camara.py',['--fov',arg('--fov','65'),...mascaras]);}
else{const fov=JSON.parse(fs.readFileSync(salida+'/movimiento_humano.json','utf8')).fov;
 if(arg('--fov')&&+arg('--fov')!==fov){console.log('1/3 --fov distinto del guardado: rehaciendo movimiento...');py('movimiento_camara.py',['--fov',arg('--fov'),...mascaras]);}
 else console.log('1/3 movimiento ya calculado (fov '+fov+'): '+archivoMov+' (--rehacer-movimiento para repetir)');}
console.log('2/3 gimbal virtual con el seguidor de la app...');
const num=n=>arg(n)===undefined?undefined:+arg(n);
const res=await correr({cache,salida:destino,movimiento:salida,modo,config:resolve(arg('--config',resolve(here,'../config.json'))),ventana:num('--ventana'),fps:num('--fps'),latencia:num('--latencia'),tau:num('--tau'),ventanaS:num('--ventana-s'),clips:num('--clips'),umbral:num('--umbral')});
const g=res.global,p=v=>v===null?'-':(100*v).toFixed(1)+' %',f=v=>v===null?'-':v.toFixed(2);
console.log(`   pan orden vs humano: r=${f(g.pan_orden.correlacion)}, retardo ${g.pan_orden.retardo_s}s (r=${f(g.pan_orden.correlacion_con_retardo)}), RMS ${f(g.pan_orden.rms_dps)} grados/s, mismo sentido ${p(g.pan_orden.mismo_sentido)}`);
console.log(`   seguimiento: error ${p(g.seguimiento.error_medio)}, fuera ${p(g.seguimiento.fuera)}, sin pelota ${p(g.seguimiento.sin_pelota)} | humano error ${p(g.humano.error_medio)}`);
console.log('3/3 clips y reporte...');py('clips_reporte.py',[...(tiene('--sin-clips')?['--sin-clips']:[]),'--movimiento',salida],destino);
console.log('Listo: '+resolve(destino,'reporte.html'));
