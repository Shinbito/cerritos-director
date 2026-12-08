// Animaciones de RESUMEN con estadísticas, generadas por partido con los datos reales:
//  - entretiempo: «ENTRETIEMPO · Resumen del 1er tiempo»: marcador del 1T, escudos, goles (autor, minuto, asistencia),
//    tarjetas del 1T y, si hay datos del bot, posesión/remates/pases/recuperaciones.
//  - final: «FINAL DEL PARTIDO»: resultado, goles y asistencias, tarjetas, figura (MVP) si la hay y estadísticas del bot.
//    Va justo antes de la animación final del logo (final.mp4), que se mantiene.
// Estilo de inicio.mp4 y de las transiciones: fondo oscuro que entra y sale desde negro, logo de LIGA CERRITOS
// (animaciones/logo-liga-cerritos.png, el de ligacerritos.cl; NO el de Cerritos Pro), ámbar #F7B618 y letras del sitio.
// Se dibuja con HTML en Chrome/Edge sin ventana (CDP, CPU), cuadro a cuadro (30 c/s), y se codifica con ffmpeg.
import fs from 'node:fs';import os from 'node:os';import {resolve,dirname} from 'node:path';import {fileURLToPath,pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';
const AQUI=dirname(fileURLToPath(import.meta.url));
export const LOGO_LIGA=resolve(AQUI,'animaciones/logo-liga-cerritos.png');
export const RESUMEN_S=8;const FPS=30;
const norm=s=>String(s??'').trim().toLowerCase();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mitadDe=g=>g.periodo||((g.minuto||0)>=23?2:1);
// Igual que gol-obs.html: el tiempo extra del 1T sale como 23+1'.
const etiquetaMin=g=>g.minuto==null?'':(mitadDe(g)===1&&g.minuto>=23?`23+${g.minuto-22}'`:`${g.minuto}'`);

// Estadísticas del bot (pipeline/eventos: estadisticas.json, convención equipo1/equipo2). Si el archivo trae
// "equipos" ({equipo1:{lado:'local'}...}) se usa; si no, equipo1 = local (como lo sube el worker).
export function filasEstadisticas(est){if(!est||typeof est!=='object')return [];
 const e1Local=!(est.equipos?.equipo1?.lado==='visita'||est.equipos?.equipo2?.lado==='local');const L=e1Local?'equipo1':'equipo2',V=e1Local?'equipo2':'equipo1';
 const suma=v=>v==null?null:typeof v==='number'?v:typeof v==='object'?Object.values(v).reduce((s,x)=>s+(typeof x==='number'?x:0),0):null;
 const filas=[];const add=(nombre,l,v,pct=false)=>{if(l==null||v==null||!Number.isFinite(+l)||!Number.isFinite(+v))return;filas.push({nombre,local:+l,visita:+v,pct});};
 if(est.posesion)add('Posesión',Math.round(est.posesion[L]),Math.round(est.posesion[V]),true);
 if(est.remates)add('Remates',suma(est.remates[L]),suma(est.remates[V]));
 if(est.pases)add('Pases completos',est.pases[L]?.completos,est.pases[V]?.completos);
 if(est.recuperaciones)add('Recuperaciones',suma(est.recuperaciones[L]),suma(est.recuperaciones[V]));
 return filas.slice(0,4);}
// Busca estadísticas del bot en la carpeta del partido. Entretiempo: sólo las del 1T (estadisticas-1T.json).
export function buscarEstadisticas(dir,modo){const nombres=modo==='entretiempo'?['estadisticas-1T.json','estadisticas_1T.json']:['estadisticas.json'];
 for(const sub of ['','.cerritos','camara_fija','analisis'])for(const n of nombres){const f=resolve(dir,sub,n);try{if(fs.existsSync(f))return {archivo:f,datos:JSON.parse(fs.readFileSync(f,'utf8'))};}catch{}}return null;}

// datos: goles_obs del VPS (o datosBarras del Director) -> lo que muestra la animación.
export function contenidoResumen(datos,{modo='entretiempo',estadisticas=null,mvp=null,partido={}}={}){
 const D=datos||{},local=D.local||partido.equipo_local||'Local',visita=D.visitante||partido.equipo_visitante||'Visita';
 const corto=n=>norm(n)===norm(local)?(D.local_corto||local):norm(n)===norm(visita)?(D.visitante_corto||visita):n;
 let goles=(D.goles||[]).slice();if(modo==='entretiempo')goles=goles.filter(g=>mitadDe(g)===1);
 goles.sort((a,b)=>(mitadDe(a)-mitadDe(b))||((a.minuto||0)-(b.minuto||0))||((a.segundo||0)-(b.segundo||0)));
 const de=lado=>goles.filter(g=>norm(g.equipo)===norm(lado==='local'?local:visita));
 const gl=modo==='final'&&D.goles_local!=null?+D.goles_local:de('local').length,gv=modo==='final'&&D.goles_visitante!=null?+D.goles_visitante:de('visita').length;
 let tarjetas=(D.tarjetas||[]).slice();
 if(modo==='entretiempo'){const ev=(D.tarjetas_eventos||[]).filter(c=>mitadDe(c)===1);const m=new Map();for(const c of ev){const k=norm(c.jugador)+'|'+norm(c.equipo);const x=m.get(k)||{equipo:c.equipo,jugador:c.jugador,amarillas:0,roja:false};if(c.tipo==='roja')x.roja=true;else x.amarillas++;m.set(k,x);}tarjetas=(D.tarjetas_eventos||[]).length?[...m.values()]:[];}
 const linea=g=>({min:etiquetaMin(g),jugador:g.jugador||null,autogol:!!g.autogol,asistencia:!g.autogol?g.asistencia||null:null});
 const etapa=[D.fase&&norm(D.fase)!=='liga'?D.fase:'',D.etapa].filter(Boolean).join(' · ');
 return {modo,titulo:modo==='final'?'FINAL DEL PARTIDO':'ENTRETIEMPO',subtitulo:modo==='final'?'Resumen del partido':'Resumen del 1er tiempo',etapa,
  local:{nombre:corto(local),logo:D.logo_local||null,goles:gl,lineas:de('local').map(linea),tarjetas:tarjetas.filter(t=>norm(t.equipo)===norm(local)).map(t=>({jugador:t.jugador,amarillas:Math.min(2,t.amarillas||0),roja:!!t.roja}))},
  visita:{nombre:corto(visita),logo:D.logo_visitante||null,goles:gv,lineas:de('visita').map(linea),tarjetas:tarjetas.filter(t=>norm(t.equipo)===norm(visita)).map(t=>({jugador:t.jugador,amarillas:Math.min(2,t.amarillas||0),roja:!!t.roja}))},
  penales:modo==='final'&&(D.penales_local!=null||D.penales_visitante!=null)?`Penales ${D.penales_local??0}-${D.penales_visitante??0}`:'',
  estadisticas:filasEstadisticas(estadisticas),mvp:modo==='final'?mvp:null};
}

function fuentesLocales(){try{return fs.readFileSync(resolve(AQUI,'fuentes.css'),'utf8').replaceAll('url(/fuentes/','url('+pathToFileURL(resolve(AQUI,'fuentes')).href+'/');}catch{return '';}}
// Página de la animación: window.pintar(t) deja el cuadro del segundo t (determinista, sin animaciones CSS).
export function htmlResumen(c,{duracion=RESUMEN_S,logo=LOGO_LIGA,web=false}={}){// web: servida por el Director (resumen al aire), no abierta como archivo
 const escudo=e=>e.logo?`<img class="esc" src="${esc(e.logo)}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'esc ini',textContent:${esc(JSON.stringify((e.nombre||'?').trim()[0]||'?'))}}))">`:`<div class="esc ini">${esc((e.nombre||'?').trim()[0]||'?')}</div>`;
 const lineas=(e,lado)=>e.lineas.length?e.lineas.map((g,i)=>`<div class="gol a-sube" data-t0="${(2.0+i*.18).toFixed(2)}" data-d=".5"><em>${esc(g.min)}</em><span>${g.jugador?esc(g.jugador)+(g.autogol?' <i>(autogol)</i>':''):g.autogol?'Autogol':'Gol'}${g.asistencia?`<small>asist. ${esc(g.asistencia)}</small>`:''}</span></div>`).join(''):`<div class="gol vacio a-sube" data-t0="2.0" data-d=".5">Sin goles</div>`;
 const tarjetas=e=>e.tarjetas.map((t,i)=>`<div class="tj a-sube" data-t0="${(2.6+i*.15).toFixed(2)}" data-d=".5">${'<i></i>'.repeat(t.amarillas)}${t.roja?'<i class="ro"></i>':''}<span>${esc(t.jugador)}</span></div>`).join('');
 const est=c.estadisticas.length?`<div class="est a-sube" data-t0="2.4" data-d=".6"><div class="est-t">ESTADÍSTICAS${c.modo==='entretiempo'?' DEL 1ER TIEMPO':''}</div>${c.estadisticas.map((f,i)=>{const tot=f.local+f.visita||1,pl=f.local/tot*100;return `<div class="fila"><b>${f.local}${f.pct?'%':''}</b><div class="barra"><span class="bl a-barra" data-t0="${(2.7+i*.15).toFixed(2)}" data-d=".8" style="--w:${pl.toFixed(1)}%"></span><span class="bv a-barra" data-t0="${(2.7+i*.15).toFixed(2)}" data-d=".8" style="--w:${(100-pl).toFixed(1)}%"></span></div><b>${f.visita}${f.pct?'%':''}</b><label>${esc(f.nombre)}</label></div>`;}).join('')}</div>`:'';
 const mvp=c.mvp?`<div class="mvp a-sube" data-t0="2.2" data-d=".6"><span>FIGURA DEL PARTIDO</span><b>${esc(c.mvp)}</b></div>`:'';
 return `<!doctype html><html><head><meta charset="utf-8">${web?'<link rel="stylesheet" href="/fuentes.css">':''}<style>${web?'':fuentesLocales()}
 :root{--amarillo:#F7B618;--negro:#141414}
 html,body{margin:0;width:1920px;height:1080px;overflow:hidden;background:#000}
 #todo{position:absolute;inset:0;background:radial-gradient(ellipse 70% 60% at 50% 38%,#1a1d24 0%,#0d1117 55%,#07090c 100%);font-family:Anton,Impact,sans-serif;color:#fff}
 .a-sube,.a-izq,.a-der,.a-escala,.a-logo{opacity:0}
 #logo{position:absolute;left:50%;top:44px;width:190px;height:190px;margin-left:-95px;object-fit:contain}
 #linea{position:absolute;left:50%;top:262px;height:3px;width:420px;margin-left:-210px;background:var(--amarillo);transform-origin:50% 50%}
 #tag{position:absolute;left:0;right:0;top:282px;text-align:center}
 #tag b{display:inline-block;padding:8px 30px;background:var(--amarillo);color:var(--negro);font-size:44px;letter-spacing:4px;border-radius:8px}
 #tag small{display:block;margin-top:10px;font:600 22px/1.2 'Space Mono',monospace;color:#BDB9AE;text-transform:uppercase;letter-spacing:3px}
 #marcador{position:absolute;left:0;right:0;top:420px;display:flex;align-items:center;justify-content:center;gap:40px}
 .eq{display:flex;align-items:center;gap:26px;width:640px}
 .eq.l{justify-content:flex-end}.eq.v{justify-content:flex-start}
 .eq .n{font-size:54px;line-height:1;text-transform:uppercase;letter-spacing:.5px;max-width:420px}
 .eq.l .n{text-align:right}
 .esc{width:132px;height:132px;object-fit:contain;flex:0 0 132px}
 .esc.ini{display:grid;place-items:center;border-radius:50%;background:#20242c;border:3px solid var(--amarillo);color:var(--amarillo);font-size:64px;box-sizing:border-box}
 #res{display:flex;align-items:center;gap:18px;padding:6px 34px;background:var(--amarillo);color:var(--negro);border-radius:14px;font-size:110px;line-height:1.05;font-variant-numeric:tabular-nums}
 #res i{font-style:normal;font-size:64px;opacity:.6}
 #pen{position:absolute;left:0;right:0;top:582px;text-align:center;font:600 22px 'Space Mono',monospace;color:#BDB9AE;letter-spacing:2px}
 #cuerpo{position:absolute;left:110px;right:110px;top:${c.penales?'640px':'600px'};bottom:64px;display:grid;grid-template-columns:1fr ${c.estadisticas.length||c.mvp?'640px':'90px'} 1fr;gap:0 46px}
 .col{display:flex;flex-direction:column;gap:12px;min-width:0}
 .centro{display:flex;flex-direction:column;gap:22px}
 #cuerpo.compacto .gol{font-size:22px}#cuerpo.compacto .gol em{font-size:26px}#cuerpo.compacto .gol small{font-size:16px}#cuerpo.compacto .col{gap:7px}
 .col.l{align-items:flex-end;text-align:right}
 .gol{display:flex;align-items:baseline;gap:14px;font:700 27px/1.15 'Space Mono',monospace;color:#fff}
 .col.l .gol{flex-direction:row-reverse}
 .gol em{font-style:normal;color:var(--amarillo);font-family:Anton,Impact,sans-serif;font-size:32px;min-width:62px}
 .gol small{display:block;font-size:19px;color:#BDB9AE;font-weight:500}
 .gol i{font-style:normal;color:#BDB9AE;font-size:20px}
 .gol.vacio{color:#7d7a72;font-size:22px}
 .tj{display:flex;align-items:center;gap:8px;font:600 20px/1.2 'Space Mono',monospace;color:#D9D6CC}
 .col.l .tj{flex-direction:row-reverse}
 .tj i{display:inline-block;width:14px;height:20px;border-radius:3px;background:#E8B10C}.tj i.ro{background:#E5564E}
 .est{display:flex;flex-direction:column;gap:12px}
 .est-t{text-align:center;font-size:22px;letter-spacing:3px;color:var(--amarillo)}
 .fila{display:grid;grid-template-columns:90px 1fr 90px;grid-template-rows:auto auto;align-items:center;gap:2px 14px}
 .fila b{font-size:30px;font-variant-numeric:tabular-nums}.fila b:first-child{text-align:right}
 .fila label{grid-column:1/4;grid-row:1;text-align:center;font:600 17px 'Space Mono',monospace;color:#BDB9AE;letter-spacing:2px;text-transform:uppercase}
 .fila b,.fila .barra{grid-row:2}
 .barra{display:flex;height:12px;border-radius:6px;overflow:hidden;background:#232730;gap:3px}
 .barra span{display:block;height:100%;width:var(--w);transform-origin:left;transform:scaleX(0)}
 .barra .bl{background:var(--amarillo)}.barra .bv{background:#E9E6DD;transform-origin:right}
 .mvp{text-align:center}
 .mvp span{display:block;font:600 18px 'Space Mono',monospace;letter-spacing:3px;color:#BDB9AE}
 .mvp b{font-size:40px;color:var(--amarillo);text-transform:uppercase}
 #pie{position:absolute;left:0;right:0;bottom:22px;text-align:center;font:600 15px 'Space Mono',monospace;color:#6f6c65;letter-spacing:4px}
 </style></head><body><div id="todo">
 <img id="logo" class="a-logo" data-t0=".15" data-d=".9" src="${web?'/var-aire/logo.png':pathToFileURL(logo).href}" alt="">
 <div id="linea" class="a-linea" data-t0=".7" data-d=".8"></div>
 <div id="tag" class="a-sube" data-t0=".9" data-d=".6"><b>${esc(c.titulo)}</b><small>${esc(c.subtitulo)}${c.etapa?' · '+esc(c.etapa):''}</small></div>
 <div id="marcador"><div class="eq l a-izq" data-t0="1.15" data-d=".7"><span class="n">${esc(c.local.nombre)}</span>${escudo(c.local)}</div>
  <div id="res" class="a-escala" data-t0="1.35" data-d=".6">${c.local.goles}<i>–</i>${c.visita.goles}</div>
  <div class="eq v a-der" data-t0="1.15" data-d=".7">${escudo(c.visita)}<span class="n">${esc(c.visita.nombre)}</span></div></div>
 ${c.penales?`<div id="pen" class="a-sube" data-t0="1.6" data-d=".5">${esc(c.penales)}</div>`:''}
 <div id="cuerpo" class="${Math.max(c.local.lineas.length+c.local.tarjetas.length,c.visita.lineas.length+c.visita.tarjetas.length)>5?'compacto':''}"><div class="col l">${lineas(c.local)}${tarjetas(c.local)}</div><div class="centro">${mvp}${est}</div><div class="col v">${lineas(c.visita)}${tarjetas(c.visita)}</div></div>
 <div id="pie" class="a-sube" data-t0="1.8" data-d=".6">LIGA CERRITOS · FÚTBOL Y BARRIO</div>
 </div><script>
 const T=${duracion};const suave=x=>{x=Math.min(1,Math.max(0,x));return x*x*(3-2*x);};const sale=x=>1-Math.pow(1-Math.min(1,Math.max(0,x)),3);
 const els=[...document.querySelectorAll('[data-t0]')].map(e=>({e,t0:+e.dataset.t0,d:+e.dataset.d,c:e.className}));
 window.pintar=function(t){
  for(const {e,t0,d,c} of els){const p=sale((t-t0)/d);
   if(c.includes('a-logo')){e.style.opacity=p;e.style.transform='scale('+(0.94+0.06*p)+')';}
   else if(c.includes('a-linea')){e.style.transform='scaleX('+p+')';e.style.opacity=.85*p;}
   else if(c.includes('a-izq')){e.style.opacity=p;e.style.transform='translateX('+(-60*(1-p))+'px)';}
   else if(c.includes('a-der')){e.style.opacity=p;e.style.transform='translateX('+(60*(1-p))+'px)';}
   else if(c.includes('a-escala')){e.style.opacity=p;e.style.transform='scale('+(0.9+0.1*p)+')';}
   else if(c.includes('a-barra')){e.style.transform='scaleX('+p+')';}
   else {e.style.opacity=p;e.style.transform='translateY('+(18*(1-p))+'px)';}}
  // entra y sale desde negro (como inicio.mp4 y las transiciones)
  document.getElementById('todo').style.opacity=Math.min(suave(t/.45),suave((T-t)/.55));
 };
 // Entre el fin de las entradas y la salida a negro la imagen no cambia: esos cuadros no se vuelven a fotografiar.
 window.quieto=[Math.max(.45,...els.map(x=>x.t0+x.d)),T-.55];
 window.listo=(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(im=>im.complete?0:new Promise(r=>{im.onload=r;im.onerror=r;})));pintar(0);return true;})();
 </script></body></html>`;
}
export const firmaResumen=(c,duracion)=>createHash('sha1').update(JSON.stringify([2,c,duracion])).digest('hex').slice(0,12);
// Genera el MP4 (1920x1080 30 c/s, audio mudo) en `salida`. conectar: abrirCDP de diseno.mjs; correr: ffmpeg.
export async function generarResumen(contenido,salida,{conectar,correr,duracion=RESUMEN_S,signal,alAvance=()=>{},log=()=>{}}){
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-resumen-'));const html=resolve(dir,'resumen.html');fs.writeFileSync(html,htmlResumen(contenido,{duracion}));let c;const t0=Date.now();
 try{c=await conectar();const evaluar=async expression=>{signal?.throwIfAborted();const r=await c.pedir('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('Animación de resumen: '+(r.exceptionDetails.exception?.description||r.exceptionDetails.text||'').split('\n')[0]);return r.result?.value;};
  await c.pedir('Page.enable');await c.pedir('Emulation.setDeviceMetricsOverride',{width:1920,height:1080,deviceScaleFactor:1,mobile:false});
  const nav=await c.pedir('Page.navigate',{url:pathToFileURL(html).href});if(nav.errorText)throw Error(nav.errorText);
  let ok=false;for(let i=0;i<100&&!ok;i++){try{ok=await evaluar("document.readyState==='complete'&&typeof window.pintar==='function'");}catch(e){if(signal?.aborted)throw e;}if(!ok)await new Promise(r=>setTimeout(r,100));}if(!ok)throw Error('La animación de resumen no cargó.');
  await evaluar('Promise.race([window.listo,new Promise(r=>setTimeout(r,8000))])');
  const n=Math.round(duracion*FPS),quieto=await evaluar('window.quieto')||[Infinity,0],cuadro=k=>resolve(dir,`f${String(k).padStart(4,'0')}.jpg`);
  for(let k=0;k<n;k++){if(k&&(k-1)/FPS>=quieto[0]&&k/FPS<=quieto[1]){signal?.throwIfAborted();fs.copyFileSync(cuadro(k-1),cuadro(k));alAvance(.8*(k+1)/n);continue;}
   await evaluar(`pintar(${(k/FPS).toFixed(4)})`);const f=await c.pedir('Page.captureScreenshot',{format:'jpeg',quality:94,captureBeyondViewport:false});fs.writeFileSync(resolve(dir,`f${String(k).padStart(4,'0')}.jpg`),Buffer.from(f.data,'base64'));alAvance(.8*(k+1)/n);}
  c.cerrar();c=null;
  fs.mkdirSync(dirname(salida),{recursive:true});const tmp=salida+'.parcial.mp4';
  try{await correr(['-y','-framerate',String(FPS),'-i',resolve(dir,'f%04d.jpg'),'-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-map','0:v','-map','1:a','-t',String(duracion),'-vf','scale=in_range=pc:out_range=tv:out_color_matrix=bt709,format=yuv420p,setparams=colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv','-color_range','tv','-c:v','libx264','-preset','veryfast','-crf','16','-r',String(FPS),'-c:a','aac','-b:a','192k','-movflags','+faststart',tmp],{signal});fs.renameSync(tmp,salida);}finally{fs.rmSync(tmp,{force:true});}
  alAvance(1);log(`Animación ${contenido.modo}: ${n} cuadros en ${((Date.now()-t0)/1000).toFixed(1)} s.`);return salida;
 }finally{c?.cerrar();fs.rmSync(dir,{recursive:true,force:true});}
}
// Datos oficiales goles_obs (escudos, nombres cortos, goles con autor/asistencia, tarjetas) del VPS; null si no hay.
export async function golesObs(fixture,{anon,fetchFn=fetch,local,visita}={}){if(!anon||!/^\d+$/.test(String(fixture??'')))return null;
 try{const u=new URL('https://vbaatmyggrsytncseslz.supabase.co/rest/v1/rpc/goles_obs');u.search=new URLSearchParams({p_fixture:String(fixture),apikey:anon});const r=await fetchFn(u,{redirect:'error',signal:AbortSignal.timeout(8000)});if(!r.ok)return null;const d=await r.json();
  if(!d?.ok||(local&&norm(d.local)!==norm(local))||(visita&&norm(d.visitante)!==norm(visita)))return null;return d;}catch{return null;}}
