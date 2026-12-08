// Marcador quemado IGUAL al de la transmisión (OBS/Kick): se renderiza LA MISMA página del marcador de OBS
// (gol-obs.html de ligacerritos.cl, modo render=1, 1280x720 x1.5 = 1920x1080, fondo transparente) en Chrome/Edge sin
// ventana (CDP, CPU) y se superpone al video con ffmpeg. No se dibuja nada propio: todo sale de la página.
// Capas:
//  1. marcador chico (escudos, nombres cortos, goles, reloj): un PNG por cada estado distinto (cada segundo del reloj,
//     goles, PAUSA/VAR/FINAL y el destello GOL a 30 c/s) en una lista concat de ffmpeg con su duración;
//  2. latido del punto rojo del reloj (la animación «latido» de la página, 1,6 s a 30 c/s) en bucle mientras corre;
//  3. barras de GOL (renderBarras, cuadros de la página en los tramos animados).
// Datos (escudos y nombres cortos): los mismos de OBS, goles_obs() del VPS pedido desde la propia página; si no
// responde o es otro partido, los del Director (datosBarras). Goles y reloj: cfg (configMarcador), igual que antes.
// Si no hay Chrome/Edge o la página no carga, se usa el marcador nativo de respaldo (marcador-nativo.mjs) y se avisa.
import fs from 'node:fs';import os from 'node:os';import {resolve} from 'node:path';
import {estadoMarcador,claveEstado,SCRIPT_PAGINA,pausasOrden,relojEn,videoDeReloj} from './marcador-estado.mjs';
import {renderBarras,golesAlVideo,argsCodec,elegirCodificador,bitrateDe,quemarMarcador as quemarNativo} from './marcador-nativo.mjs';
export const URL_MARCADOR=process.env.CERRITOS_MARCADOR_URL||'https://ligacerritos.cl/gol-obs.html';
const FPS=30,ESCALA=1.5,PARALELO=Math.max(1,Number(process.env.CERRITOS_MARCADOR_PARALELO)||4);
const norm=s=>String(s??'').trim().toLowerCase();
const esperar=ms=>new Promise(r=>setTimeout(r,ms));

// Cortes del video donde cambia lo que muestra el marcador chico -> [{desde,hasta,estado}] (tramos iguales unidos).
// desde: sólo el rango [desde, duracion] del video (quemado por tramos usados); los tiempos siguen siendo los del video.
export function tramosMarcador(cfg,duracion,{fps=FPS,desde=0}={}){desde=Math.max(0,Math.round((+desde||0)*1000)/1000);
 const cortes=new Set([desde]),add=t=>{if(Number.isFinite(t)&&t>desde&&t<duracion)cortes.add(Math.round(t*1000)/1000);};
 add(cfg.saque);for(const p of pausasOrden(cfg)){add(p.desde);add(p.hasta);}if(cfg.fin!=null)add(cfg.fin);
 const r1=relojEn(duracion,cfg);for(let k=Math.floor(relojEn(desde,cfg))+1;k<=r1;k++)add(videoDeReloj(k,cfg));
 for(const g of cfg.goles||[])if(Number.isFinite(g.t)&&g.t>=0)for(let i=0;i<=3*fps;i++)add(g.t+i/fps);
 const ts=[...cortes].sort((a,b)=>a-b),tramos=[];
 for(let i=0;i<ts.length;i++){const a=ts[i],b=i+1<ts.length?ts[i+1]:duracion;if(b-a<1e-4)continue;const e=estadoMarcador(a+Math.min(.002,(b-a)/2),cfg),k=claveEstado(e),u=tramos.at(-1);
  if(u&&u.clave===k)u.hasta=b;else tramos.push({desde:a,hasta:b,clave:k,estado:e});}
 return tramos;
}
// Intervalos con el reloj corriendo (punto rojo con latido).
export function tramosCorriendo(tramos){const out=[];for(const t of tramos){if(t.estado.quieto)continue;const u=out.at(-1);if(u&&Math.abs(u.hasta-t.desde)<1e-3)u.hasta=t.hasta;else out.push({desde:t.desde,hasta:t.hasta});}return out;}
// Animación «latido» de la página: 0% 0 0 0 0 rgba(229,86,78,.7) -> 70% 0 0 0 6px rgba(..,0) -> 100% 0; easing «ease».
function bezier(x){const [x1,y1,x2,y2]=[.25,.1,.25,1];let lo=0,hi=1,t=x;for(let i=0;i<40;i++){t=(lo+hi)/2;const bx=3*(1-t)**2*t*x1+3*(1-t)*t*t*x2+t**3;if(bx<x)lo=t;else hi=t;}return 3*(1-t)**2*t*y1+3*(1-t)*t*t*y2+t**3;}
export function latido(p){if(p>=.7)return {spread:6*(1-bezier((p-.7)/.3)),alfa:0};const e=bezier(p/.7);return {spread:6*e,alfa:.7*(1-e)};}

// Abre gol-obs.html en modo render y deja la página lista con los datos. Devuelve {evaluar, foto, datos}.
export async function abrirMarcador(c,{url=URL_MARCADOR,fixture,local,visita,datosRespaldo,marcador=true,duracion=10,datosFijos=null}){
 const evaluar=async expression=>{const r=await c.pedir('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('La página del marcador falló: '+(r.exceptionDetails.exception?.description||r.exceptionDetails.text||'').split('\n')[0]);return r.result?.value;};
 await c.pedir('Page.enable');await c.pedir('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:ESCALA,mobile:false});await c.pedir('Emulation.setDefaultBackgroundColorOverride',{color:{r:0,g:0,b:0,a:0}});
 const u=new URL(url);u.search=new URLSearchParams({render:'1',marcador:marcador?'1':'0',duracion:String(duracion),...(fixture!=null?{fixture:String(fixture)}:{})});
 const nav=await c.pedir('Page.navigate',{url:u.href});if(nav.errorText)throw Error('No cargó '+u.origin+u.pathname+': '+nav.errorText);
 let listo=false;for(let i=0;i<150&&!listo;i++){try{listo=await evaluar("document.readyState==='complete'&&typeof window.cuadro==='function'&&typeof window.cargarDatos==='function'");}catch{}if(!listo)await esperar(100);}
 if(!listo)throw Error('La página del marcador no quedó lista.');
 // Los mismos datos que usa OBS (goles_obs del VPS, con escudos y nombres cortos), pedidos desde la página.
 let datos=datosFijos;if(!datos&&fixture!=null&&/^\d+$/.test(String(fixture)))try{datos=await evaluar(`(async()=>{try{const q=new URLSearchParams({apikey:KEY,p_fixture:${JSON.stringify(String(fixture))}});const r=await fetch(URL_API+'?'+q,{cache:'no-store'});return r.ok?await r.json():null;}catch{return null;}})()`);}catch{}
 const mismo=d=>d?.ok&&norm(d.local)===norm(local)&&norm(d.visitante)===norm(visita);
 datos=mismo(datos)?unirDatos(datos,datosRespaldo):datosRespaldo;
 await evaluar('window.cargarDatos('+JSON.stringify(datos)+');'+SCRIPT_PAGINA);
 const fuentes=async()=>evaluar("(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(im=>im.complete?Promise.resolve():new Promise(r=>{im.onload=r;im.onerror=r})));})()");
 await fuentes();
 const foto=async(ruta,clip)=>{const r=await c.pedir('Page.captureScreenshot',{format:'png',captureBeyondViewport:false,...(clip?{clip:{...clip,scale:1}}:{})});fs.writeFileSync(ruta,Buffer.from(r.data,'base64'));return ruta;};
 return {evaluar,foto,datos,fuentes};
}
const par=v=>2*Math.floor(v/2),parArriba=v=>2*Math.ceil(v/2);
// Renderiza las capas del marcador chico para un video de `duracion` s. dir: carpeta temporal.
// extras: más conexiones CDP (otros Chrome sin ventana) para dibujar los estados en paralelo (~4x más rápido).
// desde (s del video): se dibujan sólo los estados del rango [desde, desde+duracion]; los tramos devueltos (y el latido)
// quedan en tiempos de la SALIDA (0 = desde).
export async function renderMarcador({c,cfg,duracion,dir,fixture,local,visita,datosRespaldo,url=URL_MARCADOR,log=()=>{},extras=[],desde=0}){
 const p=await abrirMarcador(c,{url,fixture,local,visita,datosRespaldo});
 const otras=(await Promise.all(extras.map(x=>abrirMarcador(x,{url,fixture,local,visita,datosRespaldo,datosFijos:p.datos}).catch(()=>null)))).filter(Boolean);
 // Recorte fijo para todos los estados: el marcador más ancho posible (+ sombra de la página).
 await p.evaluar(`window.__estadoMarcador({gl:88,gv:88,texto:'2T 88:88 · PAUSA',quieto:true,var:false,gol:0})`);await p.fuentes();
 const caja=await p.evaluar("(()=>{const r=document.getElementById('mini').getBoundingClientRect(),d=document.querySelector('#m-reloj .pt').getBoundingClientRect();return {w:r.right,h:r.bottom,dx:d.left,dy:d.top,dw:d.width,dh:d.height};})()");
 const clip={x:0,y:0,width:Math.min(1280,parArriba(caja.w+28)),height:Math.min(720,parArriba(caja.h+28))};
 const tramos=tramosMarcador(cfg,desde+duracion,{desde}).map(t=>({...t,desde:Math.round((t.desde-desde)*1000)/1000,hasta:Math.round((t.hasta-desde)*1000)/1000})),pngs=new Map();let n=0;const t0=Date.now();
 const unicos=[];for(const t of tramos)if(!pngs.has(t.clave)){const f=resolve(dir,`m${String(n++).padStart(5,'0')}.png`);pngs.set(t.clave,f);unicos.push({estado:t.estado,f});}
 const paginas=[p,...otras];await Promise.all(paginas.map(async(q,k)=>{for(let i=k;i<unicos.length;i+=paginas.length){const u=unicos[i];await q.evaluar('window.__estadoMarcador('+JSON.stringify(u.estado)+')');await q.foto(u.f,clip);}}));
 const esc=f=>f.replace(/\\/g,'/').replace(/'/g,"'\\''");
 const lista=resolve(dir,'marcador.txt');fs.writeFileSync(lista,'ffconcat version 1.0\n'+tramos.map(t=>`file '${esc(pngs.get(t.clave))}'\nduration ${(t.hasta-t.desde).toFixed(4)}`).join('\n')+`\nfile '${esc(pngs.get(tramos.at(-1).clave))}'\n`);
 // Latido del punto: sólo el anillo (box-shadow del punto) sobre transparente; el punto ya está en la capa 1.
 const corriendo=tramosCorriendo(tramos);let pulso=null;
 if(corriendo.length){const pc={x:par(caja.dx-8),y:par(caja.dy-8),width:parArriba(caja.dw+16),height:parArriba(caja.dh+16)};const carpeta=resolve(dir,'pulso');fs.mkdirSync(carpeta);
  await p.evaluar(`(()=>{const s=document.createElement('style');s.textContent='#mini{filter:none!important}#mini .mini-f{visibility:hidden}#m-reloj{background:transparent!important}#m-txt{visibility:hidden}#m-reloj .pt{background:transparent!important}';document.head.appendChild(s);window.__estadoMarcador({gl:0,gv:0,texto:'1T 00:00',quieto:false,var:false,gol:0});})()`);
  const cuadros=Math.round(1.6*FPS);for(let k=0;k<cuadros;k++){const l=latido(k/cuadros);await p.evaluar(`document.querySelector('#m-reloj .pt').style.boxShadow='0 0 0 ${l.spread.toFixed(3)}px rgba(229,86,78,${l.alfa.toFixed(4)})'`);await p.foto(resolve(carpeta,String(k).padStart(3,'0')+'.png'),pc);}
  pulso={patron:resolve(carpeta,'%03d.png'),x:pc.x*ESCALA,y:pc.y*ESCALA,intervalos:corriendo};}
 log(`Marcador HTML: ${pngs.size} estados distintos en ${tramos.length} tramos, ${paginas.length} páginas en paralelo (${((Date.now()-t0)/1000).toFixed(1)} s).`);
 return {lista,tramos,estados:pngs.size,pulso,datos:p.datos};
}
// Argumentos de ffmpeg: video + capa del marcador (concat) + latido + barras.
// fps (opcional, CERRITOS_MARCADOR_FPS=30): baja el video del partido a 30 c/s = la mitad de cuadros que codificar
// (casi el doble de rápido). Por defecto se conservan los 60 c/s del iPhone.
export const FPS_SALIDA=Number(process.env.CERRITOS_MARCADOR_FPS)||0;
// audio: null = copia; {ar, ac} = AAC a esa frecuencia/canales (para que todos los videos del partido calcen); {} = AAC
// con la frecuencia/canales del original. Al quemar un RANGO (-ss) el audio NUNCA va por copia: la copia deja ~1 s de
// audio previo escondido por la edit list, que reaparece al unir (video corrido 0,85 s respecto del audio, medido).
export function argsMarcadorHtml(entrada,salida,{lista,pulso,barras=[],duracion,codec='libx264',bitrate,ancho:W=1920,alto:H=1080,decodificar=null,fps=FPS_SALIDA,audio=null,inicio=0,recortar=false,claves=[]}){
 // decodificar: 'd3d11va' = el HEVC del iPhone se decodifica en el bloque de video de la tarjeta (VCN), no en la CPU.
 // inicio/recortar: se lee sólo el tramo [inicio, inicio+duracion] del video (-ss/-t de entrada, búsqueda exacta); las
 // capas (lista, latido, barras) ya vienen en tiempos de la salida.
 const ins=[...(decodificar?['-hwaccel',decodificar]:[]),...(recortar?['-ss',(+inicio||0).toFixed(3),'-t',(+duracion).toFixed(3)]:[]),'-i',entrada,'-f','concat','-safe','0','-i',lista];let n=2,cad=`[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease:out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1${fps>0?',fps='+fps:''}[v0];[1:v]format=rgba[mk];[v0][mk]overlay=0:0:eof_action=repeat:format=yuv420[v1]`,ult='v1';
 if(pulso){ins.push('-stream_loop','-1','-framerate',String(FPS),'-t',String(Math.ceil(duracion+1)),'-i',pulso.patron);const en=pulso.intervalos.map(i=>`between(t,${i.desde.toFixed(3)},${(i.hasta-.001).toFixed(3)})`).join('+');cad+=`;[${n}:v]format=rgba[pl];[${ult}][pl]overlay=${Math.round(pulso.x)}:${Math.round(pulso.y)}:eof_action=pass:enable='${en}'[v2]`;ult='v2';n++;}
 for(const b of barras){ins.push('-framerate',String(b.fps||FPS),...(b.saltar>0?['-start_number',String(b.saltar)]:[]),'-i',b.patron);cad+=`;[${n}:v]setpts=PTS-STARTPTS+${b.desde.toFixed(3)}/TB,scale=${W}:${H},format=rgba[b${n}];[${ult}][b${n}]overlay=0:0:eof_action=pass:enable='between(t,${b.desde.toFixed(3)},${b.hasta.toFixed(3)})'[m${n}]`;ult='m'+n;n++;}
 // audio.silencio: el video no trae audio -> pista de silencio del largo del video (para unir con los que sí traen).
 let mapaAudio='0:a?';if(audio?.silencio){ins.push('-f','lavfi','-t',String(duracion),'-i',`anullsrc=r=${audio.ar}:cl=${Number(audio.ac)===1?'mono':'stereo'}`);mapaAudio=n+':a';n++;}
 return {ins,filtro:cad,salida:ult,args:(script)=>[...ins,'-/filter_complex',script,'-map','['+ult+']','-map',mapaAudio,...(audio?['-c:a','aac','-b:a','192k',...(audio.ar?['-ar',String(audio.ar),'-ac',String(audio.ac)]:[])]:['-c:a','copy']),...argsCodec(codec,{bitrate}),
  // claves (s de la salida): fotograma clave justo en cada corte de la línea, así los clips se sacan por copia sin
  // correrse al fotograma clave vecino (con la tarjeta eran varios segundos de más por corte).
  ...(claves.length?[...(/amf|qsv/.test(codec)?['-forced_idr','1']:/nvenc/.test(codec)?['-forced-idr','1']:[]),'-force_key_frames',claves.map(t=>t.toFixed(3)).join(',')]:[]),
  // 16-11: salida SIEMPRE en BT.709 de 8 bits, rango tv, bien etiquetada (el HDR del iPhone salía azul y con matriz «gbr»,
  // lo que además rompía la conversión de las animaciones: «Unable to parse colorspace gbr»).
  // (sin «faststart»: es un archivo intermedio que sólo lee ffmpeg; reordenarlo era reescribir cada video quemado entero en el disco)
  '-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-color_range','tv',salida]};
}
// Barras de gol (tiempos del video) -> tiempos de la salida que empieza en `ini` y dura `duracion`: fuera las que no
// se ven; la que empezó antes del rango parte desde el cuadro que corresponde (saltar).
export const DURA_BARRA=10.2;
export function barrasEnRango(barras,ini,duracion){return barras.filter(b=>b.hasta>ini+.05&&b.desde<ini+duracion).map(b=>{const d=b.desde-ini,fps=b.fps||FPS;
  if(d>=0)return {...b,desde:d,hasta:b.hasta-ini};const saltar=Math.round(-d*fps);return {...b,desde:0,hasta:b.hasta-ini,saltar};});}
// Igual firma que quemarMarcador (marcador-nativo.mjs): reemplazo directo.
// opciones extra: fixture, local, visita (para pedir goles_obs a la página), url.
// Codificación: por defecto el codificador de video de la tarjeta (AMF en Windows, VideoToolbox en Mac). Usa el bloque
// VCN/media engine, que es aparte de los núcleos que entrenan redes: no compite con el entrenamiento. Si falla, CPU.
export const familiaCodec=c=>/hevc|265/i.test(String(c||''))?'hevc':'h264';
export const DECODIFICAR=process.env.CERRITOS_DECODIFICAR??(process.platform==='win32'?'d3d11va':process.platform==='darwin'?'videotoolbox':'');
// formato (opcional, del editor): {fps, ar, ac} del PRIMER video del partido; si este video difiere, se convierte
// (fps y audio AAC) para que todos se unan por copia. Si calza, se deja igual (y la caché sigue sirviendo).
export async function quemarMarcadorHtml(entrada,salida,cfg,{correr,sonda,conectar=null,datos=null,codec=null,log=()=>{},fixture=datos?.fixture_id,local=datos?.local,visita=datos?.visitante,url=URL_MARCADOR,decodificar=DECODIFICAR,formato=null,sondaCompleta=null,rango=null}={}){
 // rango {inicio, fin} (s del video): se quema SÓLO ese tramo (lo que usa la línea de tiempo); la salida empieza en
 // `inicio` y el resultado lo dice en `desde`. El respaldo nativo quema el video entero (desde: 0).
 if(!conectar){log('Marcador: no hay Chrome/Edge; se usa el marcador nativo de respaldo (no es idéntico al de Kick).');return {...await quemarNativo(entrada,salida,cfg,{correr,sonda,conectar,datos,codec,log}),motor:'nativo'};}
 if(cfg.golesPlanilla&&!cfg.goles)cfg={...cfg,goles:golesAlVideo(cfg.golesPlanilla,cfg,{largo1t:Number(datos?.largo_1t)||23*60}).filter(g=>Number.isFinite(g.t)&&g.t>=0).map(g=>({lado:g.lado,t:g.t}))};
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-marcador-html-'));const t0=Date.now();
 try{const info=sonda?await sonda(entrada):{};const total=Number(info.duracion||info.format?.duration)||Number(cfg.duracion)||0;if(!(total>0))throw Error('No sé cuánto dura el video.');
  let ini=0,duracion=total;if(rango&&Number.isFinite(+rango.inicio)&&Number.isFinite(+rango.fin)){const a=Math.max(0,Math.round(+rango.inicio*1000)/1000),b=Math.min(total,+rango.fin);if(b-a>=.05&&(a>.001||b<total-.05)){ini=a;duracion=Math.round((b-a)*1000)/1000;}}
  const recortar=ini>0||duracion<total-.05,claves=[...new Set((rango?.cortes||[]).map(t=>Math.round((+t-ini)*1000)/1000).filter(t=>t>.05&&t<duracion-.05))].sort((a,b)=>a-b);
  let capa,c,extras=[];
  try{c=await conectar();extras=(await Promise.allSettled(Array.from({length:PARALELO-1},()=>conectar()))).filter(r=>r.status==='fulfilled').map(r=>r.value);
   capa=await renderMarcador({c,cfg,duracion,dir,fixture,local,visita,datosRespaldo:datos,url,log,extras,desde:ini});}
  catch(e){log('Marcador HTML: '+e.message+' -> se usa el marcador nativo de respaldo.');return {...await quemarNativo(entrada,salida,cfg,{correr,sonda,conectar:null,datos,codec,log}),motor:'nativo',aviso:e.message};}
  finally{c?.cerrar();for(const x of extras)x.cerrar();}
  // Ojo: el largo del 1T es el del reloj del Director (datosBarras, 23 min, igual que window.cuadro de la página), no
  // el largo_1t real de goles_obs: si no, la barra de un gol del 2T queda corrida y vacía.
  const t1=Date.now();let barras=[];const conBarra=[...(cfg.golesPlanilla||[]),...(cfg.tarjetasPlanilla||[])];if(conBarra.length&&capa.datos)try{barras=barrasEnRango(await renderBarras({datos:capa.datos,goles:golesAlVideo(conBarra,cfg,{largo1t:Number(datos?.largo_1t)||23*60}).filter(g=>!recortar||(Number.isFinite(g.t)&&g.t<ini+duracion&&g.t+DURA_BARRA>ini)),cfg,dir,conectar,url}),ini,duracion);}catch(e){log('Barras de gol: '+e.message+' (sigue sin barras).');}
  const cod=codec||await elegirCodificador({correr}),bitrate=info.bitrate||await bitrateDe(entrada);
  const script=resolve(dir,'filtro.txt'),t2=Date.now();let usado=cod,a=argsMarcadorHtml(entrada,salida,{lista:capa.lista,pulso:capa.pulso,barras,duracion,codec:cod,bitrate,decodificar:decodificar||null,inicio:ini,recortar,claves});fs.writeFileSync(script,a.filtro);
  // Intentos: tarjeta + decodificación por tarjeta -> tarjeta sola -> (Mac) h264_videotoolbox -> CPU (último recurso, avisado).
  // El respaldo conserva la FAMILIA del codec (HEVC -> libx265, H.264 -> libx264): todos los videos de un partido tienen
  // que unirse por copia con el mismo codec (si no: «Las partes tienen formatos distintos» al final).
  let ajusteFormato={};if(formato&&sondaCompleta)try{const d=await sondaCompleta(entrada),v=d.streams.find(x=>x.codec_type==='video'),au=d.streams.find(x=>x.codec_type==='audio'),r=s=>{const [n,q=1]=String(s||0).split('/').map(Number);return q?n/q:0;};
   if(formato.fps&&Math.round(r(v?.r_frame_rate))!==Math.round(formato.fps))ajusteFormato.fps=Math.round(formato.fps);
   if(formato.ar&&!au)ajusteFormato.audio={ar:formato.ar,ac:formato.ac||2,silencio:true};
   else if(formato.ar&&au&&(au.codec_name!=='aac'||Number(au.sample_rate)!==Number(formato.ar)||Number(au.channels)!==Number(formato.ac)))ajusteFormato.audio={ar:formato.ar,ac:formato.ac||2};
   if(Object.keys(ajusteFormato).length)log('Marcador: '+entrada.split(/[\/]/).at(-1)+' se ajusta al formato del partido ('+JSON.stringify(ajusteFormato)+').');}catch{}
  const fam=familiaCodec(cod),cpu=fam==='hevc'?'libx265':'libx264';
  const intentos=[[cod,decodificar||null],[cod,null],...(process.platform==='darwin'&&fam==='h264'&&cod!=='h264_videotoolbox'?[['h264_videotoolbox',null]]:[]),[cpu,null]].filter((x,i,l)=>l.findIndex(y=>y[0]===x[0]&&y[1]===x[1])===i);
  for(let k=0;k<intentos.length;k++){const [cc,dd]=intentos[k];a=argsMarcadorHtml(entrada,salida,{lista:capa.lista,pulso:capa.pulso,barras,duracion,codec:cc,bitrate,decodificar:dd,inicio:ini,recortar,claves,...(recortar?{audio:{}}:{}),...ajusteFormato});fs.writeFileSync(script,a.filtro);usado=cc;
   try{await correr(a.args(script));break;}catch(e){if(/No space left on device|ENOSPC/i.test(e.message))throw Error('Sin espacio en el disco para el video con marcador: libera espacio y vuelve a compilar.');if(k===intentos.length-1)throw e;log('Marcador: '+cc+(dd?' + '+dd:'')+' falló ('+String(e.message).split(String.fromCharCode(10))[0].slice(0,160)+'); se prueba '+intentos[k+1].filter(Boolean).join(' + ')+'.');}}
  const cod2=usado;log(`Marcador HTML: capas ${((t1-t0)/1000).toFixed(1)} s, barras ${((t2-t1)/1000).toFixed(1)} s, video ${((Date.now()-t2)/1000).toFixed(1)} s (${cod2}${decodificar&&cod2!=='libx264'?' + '+decodificar:''}).`);
  const seg=(Date.now()-t0)/1000;return {codec:cod2,bitrate,segundos:seg,segundosPorMinuto:seg/(duracion/60),barras:barras.length,estados:capa.estados,motor:'html',desde:ini,hasta:Math.round((ini+duracion)*1000)/1000};}
 finally{if(process.env.CERRITOS_MARCADOR_CONSERVAR)log('Marcador: carpeta de trabajo conservada en '+dir);else fs.rmSync(dir,{recursive:true,force:true});}
}
