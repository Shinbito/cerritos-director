// Batería repetible de COMPILADO (partido completo y highlight) con clips sintéticos de formatos mezclados, casos raros
// y tramos REALES cortos de partidos (sólo se LEEN los originales; los recortes van a la carpeta de prueba en D:).
// Cada salida se revisa con ffprobe: duración esperada ± tolerancia, audio y video del mismo largo (sincronizados),
// sin cuadros congelados largos fuera de las animaciones, marcas (animaciones/transiciones) en su lugar.
// Uso: node apps/lanzador/probar-compilar-real.mjs [carpeta de prueba=D:/pruebas-director-final/bateria] [--solo S1,S3] [--sin-reales]
// Reglas del PC: un ffmpeg a la vez (prioridad baja, -threads 4), espera si hay < 3 GB de RAM libre, nada en C:.
import fs from 'node:fs';import os from 'node:os';import {resolve,dirname,basename} from 'node:path';
import {sintetico,probe,congelados,esperarRam,ramLibreGB,correr,FFMPEG} from './qa-sinteticos.mjs';
import {compilarLinea,ffmpegProgreso} from './linea-media.mjs';import {sondearCompleto} from './partido-media.mjs';
import {crearClip,conAnimaciones,conTransiciones,insertarEntretiempo,recortar,dividir,borrar,duracionTotal,posiciones,duracionItem,crearAnimacion} from './linea-modelo.mjs';
const args=process.argv.slice(2),base=resolve(args.find((a,i)=>!a.startsWith('--')&&args[i-1]!=='--solo')||'D:/pruebas-director-final/bateria');
if(/^c:/i.test(base))throw Error('Las pruebas no van en C:.');
const solo=(args.find(a=>a.startsWith('--solo'))?.split('=')[1]||args[args.indexOf('--solo')+1]||'').split(',').filter(x=>/^[SR]\d+$/.test(x));
const sinReales=args.includes('--sin-reales');
const M=resolve(base,'medios'),S=resolve(base,'salidas');fs.mkdirSync(M,{recursive:true});fs.mkdirSync(S,{recursive:true});
const log=(...x)=>console.log(new Date().toLocaleTimeString('es-CL'),...x);
// ---------- medios ----------
let n=0;const medio=async(ruta,nombre=basename(ruta))=>{const p=await probe(ruta);return {id:'m'+(++n),ruta,nombre,duracion:p.duracion};};
log('Generando sintéticos en',M);
const SI={
 A:await sintetico(resolve(M,'A_720p30.mp4'),{dur:20,w:1280,h:720,fps:30,etiqueta:'A'}),
 B:await sintetico(resolve(M,'B_720p30.mp4'),{dur:15,w:1280,h:720,fps:30,etiqueta:'B'}),
 C:await sintetico(resolve(M,'C_1080p60.mp4'),{dur:12,w:1920,h:1080,fps:60,etiqueta:'C'}),
 D:await sintetico(resolve(M,'D_720p24_mudo.mp4'),{dur:10,w:1280,h:720,fps:24,audio:false,etiqueta:'D'}),
 E:await sintetico(resolve(M,'E_hevc_girado.mov'),{dur:10,w:1280,h:720,fps:30,hevc:true,rotar:-90,etiqueta:'E'}),
 F:await sintetico(resolve(M,'F_480p25_bt470bg.mp4'),{dur:10,w:640,h:480,fps:25,matriz:'bt470bg',etiqueta:'F'}),
 G:await sintetico(resolve(M,'G_vfr.mp4'),{dur:10,w:1280,h:720,fps:30,vfr:true,etiqueta:'G'}),
 H:await sintetico(resolve(M,'H_1s.mp4'),{dur:1,w:1280,h:720,fps:30,etiqueta:'H'}),
 T:await sintetico(resolve(M,'Carpeta con tildes ñandú','clip con espacios á é.mp4'),{dur:12,w:1280,h:720,fps:30,etiqueta:'T'}),
 K:await sintetico(resolve(M,'K_hevc.mov'),{dur:12,w:1280,h:720,fps:30,hevc:true,etiqueta:'K'}),
};
const md={};for(const [k,r] of Object.entries(SI))md[k]=await medio(r);
// tramos reales (copia sin recomprimir, -ss antes de -i: rápido y sin GPU)
const reales={};
if(!sinReales){const raiz='D:/User/Shinbo',odd=fs.readdirSync(raiz).find(x=>!/\w/.test(x));const liga=odd?resolve(raiz,odd,'escritorio nuevo','cerritosleague','edicion 8','final'):null;
 const fuentes=[['P1',resolve('D:/Cerritos-partidos/2026-11-08 Pulpos FC vs Paltas FC/2026-11-08 Pulpos FC vs Paltas FC - Partido completo.mp4'),600,40],['P2',resolve('D:/Cerritos-partidos/2026-11-08 Pulpos FC vs Paltas FC/2026-11-08 Pulpos FC vs Paltas FC - Partido completo.mp4'),1900,30],
  ...(liga?[['I1',resolve(liga,'IMG_1650.MOV'),120,30],['V1',resolve(liga,'VID_20260712_183614.mp4'),60,25]]:[])];
 for(const [k,f,ss,dur] of fuentes){if(!fs.existsSync(f)){log('No está',f);continue;}const out=resolve(M,`real_${k}${f.match(/\.\w+$/)[0].toLowerCase()}`);
  if(!fs.existsSync(out)){await esperarRam(3,{log});await correr(FFMPEG,['-hide_banner','-loglevel','error','-y','-ss',String(ss),'-i',f,'-t',String(dur),'-map','0:v:0','-map','0:a?','-c','copy','-avoid_negative_ts','make_zero',out]);}
  reales[k]=await medio(out);}}
// ---------- verificación ----------
const resultados=[];
async function verificar(caso,salida,r,esperado,{tol=.5,marcas=true}={}){const p=await probe(salida),fallas=[];
 if(Math.abs(p.duracion-esperado)>tol)fallas.push(`duración ${p.duracion.toFixed(2)} s ≠ ${esperado.toFixed(2)} ± ${tol}`);
 if(!p.v)fallas.push('sin video');if(!p.a)fallas.push('sin audio');
 const dv=p.dv??p.duracion,da=p.da??p.duracion;if(p.a&&Math.abs(dv-da)>.25)fallas.push(`audio ${da.toFixed(2)} s vs video ${dv.toFixed(2)} s (desfase)`);
 // congelados fuera de las animaciones/transiciones/placas (ahí puede haber logo quieto)
 const piezas=(r.marcas||[]).filter(m=>m.tipo!=='clip').map(m=>[m.inicio-.3,m.inicio+m.duracion+.3]);
 const cong=(await congelados(salida)).filter(c=>!piezas.some(([a,b])=>c.desde>=a&&(c.hasta??p.duracion)<=b));if(cong.length)fallas.push('congelado '+cong.map(c=>`${c.desde.toFixed(1)}-${c.hasta?.toFixed(1)??'fin'}`).join(', '));
 if(marcas&&r.marcas){const suma=r.marcas.reduce((s,m)=>s+m.duracion,0);if(Math.abs(suma-p.duracion)>tol+.2)fallas.push(`marcas suman ${suma.toFixed(2)} s`);}
 const fila={caso,ok:!fallas.length,esperado:+esperado.toFixed(2),obtenido:+p.duracion.toFixed(2),video:`${p.v?.codec_name} ${p.v?.width}x${p.v?.height} ${p.v?.r_frame_rate}`,audio:p.a?`${p.a.codec_name} ${p.a.sample_rate}`:'—',dif_av:+(dv-da).toFixed(3),fallas};
 resultados.push(fila);log(fila.ok?'OK  ':'FALLA',caso,JSON.stringify(fila));return fila;}
function falla(caso,e){resultados.push({caso,ok:false,fallas:[e.message.split('\n')[0].slice(0,300)]});log('FALLA',caso,e.message.split('\n')[0]);}
const anim={inicio:{duracion:3},final:{duracion:3}};
const piezasArch=(await import('./linea-media.mjs')).piezasDisponibles();
const durPieza=async k=>piezasArch[k]?(await probe(piezasArch[k])).duracion:4;
anim.inicio.duracion=+(await durPieza('inicio')).toFixed(3);anim.final.duracion=+(await durPieza('final')).toFixed(3);
const transDur=piezasArch.transiciones?.[0]?+(await probe(piezasArch.transiciones[0])).duracion.toFixed(3):1;
async function compilar(caso,{items,medios,modo='partido',exacto=true,tol=.5,signal,correr:cr,espacioLibre,otros={}}){
 if(solo.length&&!solo.includes(caso.split(' ')[0]))return null;await esperarRam(3,{log});
 const salida=resolve(S,`${caso.split(' ')[0]}.mp4`);fs.rmSync(salida,{force:true});const t0=Date.now();let ultimo=-1,retrocesos=0,muestras=0;
 const r=await compilarLinea({items,medios,salida,modo,exacto,signal,correr:cr||ffmpegProgreso,espacioLibre,...otros,alProgreso:p=>{muestras++;if(p.porcentaje<ultimo-.01)retrocesos++;ultimo=p.porcentaje;}});
 log(caso,'compilado en',((Date.now()-t0)/1000).toFixed(1),'s');const f=await verificar(caso,salida,r,duracionTotal(items.filter(it=>it.animacion!=='resumenPartido')),{tol});
 f.segundos=+((Date.now()-t0)/1000).toFixed(1);if(retrocesos){f.ok=false;f.fallas.push('el progreso retrocedió '+retrocesos+' vez/veces');}if(muestras<3){f.ok=false;f.fallas.push('progreso casi sin avisos');}return {r,salida,f};}
const clip=(m,o={})=>({...crearClip(m),...o});
// ---------- casos ----------
const casos=[
 ['S1 partido mismo formato, corte exacto, recorte y entretiempo',async c=>{let items=conAnimaciones([clip(md.A),clip(md.B)],anim);items=recortar(items,items[1].id,{inicio:2,fin:18});items=insertarEntretiempo(items,posiciones(items)[1].t1,5,{detectar:false});await compilar(c,{items,medios:[md.A,md.B]});}],
 ['S2 partido mismo formato, corte por copia (cuadro clave ±1 s por corte)',async c=>{let items=[clip(md.A),clip(md.B)];items=recortar(items,items[0].id,{inicio:3,fin:17});await compilar(c,{items,medios:[md.A,md.B],exacto:false,tol:2.2});}],
 ['S3 partido con formatos mezclados (1080p60, 24 fps sin audio, HEVC girado, bt470bg 480p, VFR)',async c=>{const ms=[md.A,md.C,md.D,md.E,md.F,md.G];let items=conAnimaciones(ms.map(m=>clip(m)),anim);await compilar(c,{items,medios:ms,exacto:true,tol:.6});}],
 ['S4 highlight mezclado con transiciones 1..5',async c=>{const ms=[md.A,md.C,md.D,md.E,md.F,md.G,md.K];let items=ms.map(m=>clip(m,{inicio:1,fin:Math.min(m.duracion,7)}));items=conTransiciones(items,transDur);await compilar(c,{items,medios:ms,modo:'highlight'});}],
 ['S5 clip de 1 s y recorte en el borde exacto del video',async c=>{let items=[clip(md.A,{inicio:0,fin:md.A.duracion}),clip(md.H),clip(md.B,{inicio:md.B.duracion-1.5,fin:md.B.duracion})];await compilar(c,{items,medios:[md.A,md.H,md.B]});}],
 ['S6 ruta con tildes, ñ y espacios',async c=>{let items=conAnimaciones([clip(md.T),clip(md.A)],anim);await compilar(c,{items,medios:[md.T,md.A]});}],
 ['S7 cancelar a mitad y volver a compilar',async c=>{if(solo.length&&!solo.includes('S7'))return;const ms=[md.A,md.C,md.D];const items=conAnimaciones(ms.map(m=>clip(m)),anim);const ac=new AbortController();const carpetaLinea=resolve(S,'.cerritos/linea'),trabajos=()=>fs.existsSync(carpetaLinea)?fs.readdirSync(carpetaLinea).filter(x=>x.startsWith('trabajo-')):[],antes=new Set(trabajos());setTimeout(()=>ac.abort(),2500);
  const salida=resolve(S,'S7.mp4');fs.rmSync(salida,{force:true});let error=null;try{await compilarLinea({items,medios:ms,salida,modo:'partido',exacto:true,signal:ac.signal});}catch(e){error=e;}
  const restos=trabajos().filter(x=>!antes.has(x));
  if(!error)throw Error('No se canceló (terminó antes de 2,5 s)');if(fs.existsSync(salida))throw Error('Quedó un MP4 a medias tras cancelar');if(restos.length)throw Error('Quedaron carpetas de trabajo: '+restos.join(', '));
  await compilar(c,{items,medios:ms,tol:.6});}],
 ['S8 video borrado a mitad de la compilación',async c=>{if(solo.length&&!solo.includes('S8'))return;const copia=resolve(M,'S8_borrar.mp4');fs.copyFileSync(SI.B,copia);const mb=await medio(copia);const items=[clip(md.A),clip(md.C),clip(mb)];
  let error=null;const cr=(a,o)=>{if(a.some(x=>String(x).includes('1-clip')))fs.rmSync(copia,{force:true});return ffmpegProgreso(a,o);};
  try{await compilarLinea({items,medios:[md.A,md.C,mb],salida:resolve(S,'S8.mp4'),modo:'partido',exacto:true,correr:cr});}catch(e){error=e;}
  if(!error)throw Error('Compiló sin el video borrado');if(!/No encuentro el video|se movió/.test(error.message))throw Error('Mensaje poco claro: '+error.message.slice(0,200));
  resultados.push({caso:c,ok:true,fallas:[],mensaje:error.message});log('OK  ',c,'→',error.message);}],
 ['S9 disco con poco espacio (simulado)',async c=>{if(solo.length&&!solo.includes('S9'))return;const items=[clip(md.A),clip(md.B)];let e1=null,e2=null;
  try{await compilarLinea({items,medios:[md.A,md.B],salida:resolve(S,'S9.mp4'),espacioLibre:()=>50*1024**2});}catch(e){e1=e;}
  const cr=(a,o)=>Promise.reject(Error('av_interleaved_write_frame(): No space left on device'));
  try{await compilarLinea({items,medios:[md.A,md.B],salida:resolve(S,'S9.mp4'),exacto:true,correr:cr,espacioLibre:()=>1e12});}catch(e){e2=e;}
  const ok=e1&&/espacio/i.test(e1.message)&&e2&&/espacio/i.test(e2.message)&&/libera/i.test(e2.message);resultados.push({caso:c,ok:!!ok,fallas:ok?[]:['mensajes: '+(e1?.message||'sin error antes')+' | '+(e2?.message||'sin error')],mensaje:e1?.message});log(ok?'OK  ':'FALLA',c,e1?.message,'|',e2?.message);}],
 ['S10 doble compilación a la vez sobre el mismo archivo',async c=>{if(solo.length&&!solo.includes('S10'))return;const items=[clip(md.A),clip(md.B)],salida=resolve(S,'S10.mp4');fs.rmSync(salida,{force:true});
  const r=await Promise.allSettled([compilarLinea({items,medios:[md.A,md.B],salida,exacto:true}),compilarLinea({items,medios:[md.A,md.B],salida,exacto:true})]);
  const ok=r.filter(x=>x.status==='fulfilled').length;if(!ok)throw Error('Ninguna terminó: '+r.map(x=>x.reason?.message).join(' | '));
  if(r.some(x=>x.status==='rejected'&&!/ya se está compilando/i.test(x.reason.message)))throw Error('Error raro en la 2.ª: '+r.find(x=>x.status==='rejected').reason.message);
  await verificar(c,salida,r.find(x=>x.status==='fulfilled').value,duracionTotal(items));}],
 ['R1 partido real (Pulpos vs Paltas, 2 tramos) con animaciones y entretiempo',async c=>{if(!reales.P1||!reales.P2)throw Error('faltan tramos reales');let items=conAnimaciones([clip(reales.P1),clip(reales.P2)],anim);items=insertarEntretiempo(items,posiciones(items)[1].t1,5,{detectar:false});await compilar(c,{items,medios:[reales.P1,reales.P2],tol:.6});}],
 ['R2 partido real mezclado (iPhone MOV + Android MP4 + Pulpos)',async c=>{const ms=[reales.I1,reales.V1,reales.P1].filter(Boolean);if(ms.length<2)throw Error('faltan tramos reales');let items=conAnimaciones(ms.map(m=>clip(m,{inicio:2,fin:Math.min(m.duracion,22)})),anim);await compilar(c,{items,medios:ms,tol:.6});}],
 ['R3 highlight real con transiciones',async c=>{const ms=Object.values(reales);if(!ms.length)throw Error('faltan tramos reales');let items=ms.map(m=>clip(m,{inicio:5,fin:Math.min(m.duracion,15)}));items=conTransiciones(items,transDur);await compilar(c,{items,medios:ms,modo:'highlight'});}],
];
const t0=Date.now();
for(const [c,fn] of casos){if(solo.length&&!solo.includes(c.split(' ')[0]))continue;if(sinReales&&c.startsWith('R'))continue;try{await fn(c);}catch(e){falla(c,e);}}
const informe={fecha:new Date().toISOString(),ram_libre_gb:+ramLibreGB().toFixed(1),segundos:+((Date.now()-t0)/1000).toFixed(0),resultados};
fs.writeFileSync(resolve(base,'informe.json'),JSON.stringify(informe,null,1));
console.log('\n| Caso | Resultado | Esperado (s) | Obtenido (s) | Video | A-V (s) | Notas |\n|---|---|---|---|---|---|---|');
for(const r of resultados)console.log(`| ${r.caso} | ${r.ok?'OK':'FALLA'} | ${r.esperado??''} | ${r.obtenido??''} | ${r.video??''} | ${r.dif_av??''} | ${(r.fallas||[]).join('; ')||r.mensaje||''} |`);
const malas=resultados.filter(r=>!r.ok).length;console.log(`\n${resultados.length-malas}/${resultados.length} casos OK · informe ${resolve(base,'informe.json')}`);process.exit(malas?1:0);
