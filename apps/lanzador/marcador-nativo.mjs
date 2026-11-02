// RESPALDO: marcador + reloj NATIVOS con ffmpeg (drawbox/drawtext) para videos crudos del iPhone que no tienen
// grabacion de OBS (ej. domingo de prueba, fecha 3). La fuente principal es OBS (obs-grabacion.mjs).
// Replica el marcador chico de gol-obs.html (tareas/DISENO_OBS_VPS.md) a 1920x1080 (= 1280x720 x 1.5):
//   [escudo NOMBRE LOCAL][ 1 – 0 ][NOMBRE VISITA escudo]      negro #141414 / amarillo #F7B618, Archivo cursiva 900
//     [● 1T 14:08]                                             gris #2A2A2A, Archivo 515, punto rojo #E5564E
// El reloj es una EXPRESION del tiempo del video (sin renderizar imagenes por segundo): cero = saque marcado,
// se detiene en las pausas; los goles cambian el numero en su instante (gte(t,T)). Destello GOL 3 s.
// Las barras de GOL animadas salen de la pagina oficial (gol-obs.html render=1, Chrome) SOLO en sus tramos
// (window.momentosAnimados); el resto de la barra es un cuadro quieto copiado. Overlay en su instante.
// Uso CLI: node apps/lanzador/marcador-nativo.mjs entrada.mp4 salida.mp4 config.json
import fs from 'node:fs';import os from 'node:os';import {resolve,dirname} from 'node:path';import {fileURLToPath} from 'node:url';
const AQUI=dirname(fileURLToPath(import.meta.url));
export const FUENTES={titulo:resolve(AQUI,'fuentes/marcador-titulo.ttf'),etiqueta:resolve(AQUI,'fuentes/marcador-etiqueta.ttf')};
const ANCHOS=JSON.parse(fs.readFileSync(resolve(AQUI,'fuentes/marcador-anchos.json'),'utf8'));
export const COLORES={amarillo:'0xF7B618',negro:'0x141414',gris:'0x2A2A2A',rojo:'0xE5564E',quieto:'0x9A968C',blanco:'0xFFFFFF'};
const S=1.5,AJ=.93; // escala 1280->1920 y size-adjust 93% de "Anton"
export const MEDIDAS={x:16*S,y:16*S,alto:58*S,pad:14*S,escudo:42*S,gapEscudo:10*S,nombre:Math.round(26*S*AJ),padGoles:16*S,goles:Math.round(40*S*AJ),sep:Math.round(24*S*AJ),gapGoles:7*S,
 relojMargen:12*S,relojPadX:12*S,relojPadY:6*S,reloj:Math.round(17*S*.99),punto:6*S,gapPunto:6*S,gol:Math.round(34*S*AJ)};
// ancho de un texto con la tabla de avances de la letra (sin kerning: error de pocos px)
export function ancho(texto,fuente,px,{espaciado=0}={}){const f=ANCHOS[fuente];let u=0;for(const ch of String(texto))u+=f.w[ch]??f.def;return u/f.em*px+espaciado*Math.max(0,[...String(texto)].length-1);}
const anchoDigitos=(n,fuente,px)=>n*Math.max(...[...'0123456789'].map(d=>ANCHOS[fuente].w[d]))/ANCHOS[fuente].em*px;
const mmss=s=>{s=Math.max(0,Math.floor(s));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');};

// ---------- reloj <-> video ----------
// cfg: {saque (s del video en que el reloj vale base), base=0, pausas:[{desde,hasta,tipo:'pausa'|'var'}] (s del video)}
const pausasOrden=cfg=>(cfg.pausas||[]).filter(p=>p.hasta>p.desde).map(p=>({...p,desde:Math.max(p.desde,cfg.saque),hasta:Math.max(p.hasta,cfg.saque)})).filter(p=>p.hasta>p.desde).sort((a,b)=>a.desde-b.desde);
export function relojEn(t,cfg){if(t<cfg.saque)return cfg.base||0;let c=t-cfg.saque;for(const p of pausasOrden(cfg))c-=Math.min(Math.max(t-p.desde,0),p.hasta-p.desde);return (cfg.base||0)+Math.max(0,c);}
export function videoDeReloj(c,cfg){let t=cfg.saque+Math.max(0,c-(cfg.base||0));for(const p of pausasOrden(cfg)){if(p.desde<t)t+=p.hasta-p.desde;else break;}return t;}
// misma formula como expresion de ffmpeg (variable t)
export function exprReloj(cfg){const f=n=>Number(n).toFixed(3);let e=`max(t-${f(cfg.saque)},0)`;for(const p of pausasOrden(cfg))e+=`-min(max(t-${f(p.desde)},0),${f(p.hasta-p.desde)})`;return `(${f(cfg.base||0)}+max(${e},0))`;}
export function textoRelojEn(t,cfg){const p=pausasOrden(cfg).find(p=>t>=p.desde&&t<p.hasta);if(cfg.fin!=null&&t>=cfg.fin)return cfg.textoFin||'FINAL';if(p?.tipo==='var')return 'VAR';const txt=`${cfg.periodo===2?'2T':'1T'} ${mmss(relojEn(t,cfg))}`;return p?txt+' · PAUSA':txt;}
// goles de la planilla /api/app/partido (equipo = del autor; autogol suma al otro; minuto/segundo/periodo, 2T desde el 23
// como en gol-obs.html) -> {lado beneficiado, t del video}
export function golesAlVideo(goles,cfg,{largo1t=23*60}={}){return goles.map(g=>{const mitad=g.periodo||(g.minuto>=23?2:1);const s=(g.minuto||0)*60+(g.segundo||0)-(mitad===2?largo1t:0);const autor=g.lado||g.equipo,lado=g.en_contra||g.autogol?(autor==='local'?'visita':'local'):autor;return {...g,lado,mitad,s,t:mitad===cfg.periodo?videoDeReloj(s,cfg):(mitad<cfg.periodo?-1:Infinity)};});}

// Pausas desde los eventos del timer de la liga guardados por la app (RegistroTimer): el saque marcado en el video
// ancla el primer "corriendo" del periodo; cada pausado/var hasta el siguiente corriendo es una pausa.
export function pausasDesdeTimer(eventos,{periodo=1,saque}){const ev=eventos.filter(e=>(e.periodo||1)===periodo).sort((a,b)=>a.t-b.t);const ini=ev.find(e=>e.estado==='corriendo');if(!ini)return [];
 const a=t=>saque+(t-ini.t)/1000;const out=[];let abierta=null;for(const e of ev.filter(e=>e.t>=ini.t)){if(['pausado','var'].includes(e.estado)&&!abierta)abierta={desde:a(e.t),tipo:e.estado==='var'?'var':'pausa'};else if(e.estado==='corriendo'&&abierta){out.push({...abierta,hasta:a(e.t)});abierta=null;}else if(['entretiempo','finalizado'].includes(e.estado)){if(abierta)out.push({...abierta,hasta:a(e.t)});abierta=null;break;}}
 if(abierta)out.push({...abierta,hasta:Infinity});return out;}
// Guarda los cambios de estado del timer por partido (no hay endpoint de eventos en el VPS: se registran al vuelo).
export class RegistroTimer {
 constructor(carpeta){this.carpeta=carpeta;this.ultimo=new Map();}
 paso(t,ahora=Date.now()){if(!t?.fixture_id)return;const k=[t.estado,t.periodo,t.segundos_base,t.ultimo_cambio].join('|');if(this.ultimo.get(t.fixture_id)===k)return;this.ultimo.set(t.fixture_id,k);
  const f=resolve(this.carpeta(t),'.cerritos/timer.json');let l=[];try{l=JSON.parse(fs.readFileSync(f,'utf8'));}catch{}l.push({t:ahora,estado:t.estado,periodo:t.periodo||1,segundos_base:t.segundos_base??null,ultimo_cambio:t.ultimo_cambio??null});fs.mkdirSync(dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(l));}
}

// ---------- filtro ----------
const esc=s=>String(s).replace(/\\/g,'/').replace(/:/g,'\\:').replace(/'/g,"\\'");
// cfg: {local,visita (nombres cortos), periodo, saque, base, pausas, goles:[{lado:'local'|'visita',t}], previos:{local,visita},
//       fin, textoFin, escudos:{local,visita} (PNG), destello=true}
// dir: carpeta temporal para los textos. Devuelve {filtro, entradas:[...archivos de imagen extra], etiqueta de salida}
export function filtroMarcador(cfg,{dir,entradaBase=1,ancho:W=1920,alto:H=1080}={}){
 const M=MEDIDAS,C=COLORES,txt=(n,v)=>{const f=resolve(dir,n+'.txt');fs.writeFileSync(f,v);return esc(f);};
 const ft=esc(FUENTES.titulo),fe=esc(FUENTES.etiqueta);
 const local=String(cfg.local||'LOCAL').toUpperCase(),visita=String(cfg.visita||'VISITA').toUpperCase();
 const goles=(cfg.goles||[]).filter(g=>Number.isFinite(g.t)&&g.t>=0);const prev=cfg.previos||{local:0,visita:0};
 const total={local:prev.local+goles.filter(g=>g.lado==='local').length,visita:prev.visita+goles.filter(g=>g.lado==='visita').length};
 const exprGoles=lado=>{const ts=goles.filter(g=>g.lado===lado).map(g=>`gte(t,${g.t.toFixed(3)})`);return ts.length?`%{eif:${prev[lado]||0}+${ts.join('+')}:d}`:String(prev[lado]||0);};
 const escudos=cfg.escudos||{};const conEsc=l=>!!escudos[l]&&fs.existsSync(escudos[l]);
 const wLoc=M.pad*2+ancho(local,'titulo',M.nombre)+(conEsc('local')?M.escudo+M.gapEscudo:0),wVis=M.pad*2+ancho(visita,'titulo',M.nombre)+(conEsc('visita')?M.escudo+M.gapEscudo:0);
 const dig=n=>String(n).length,wG=M.padGoles*2+anchoDigitos(dig(total.local),'titulo',M.goles)+anchoDigitos(dig(total.visita),'titulo',M.goles)+ancho('–','titulo',M.sep)+M.gapGoles*2;
 const x0=M.x,y0=M.y,h=M.alto,xG=x0+wLoc,xV=xG+wG,wTot=wLoc+wG+wVis;const r=Math.round;
 const cap=(f,px)=>ANCHOS[f].cap/ANCHOS[f].em*px,base=(cy,f,px)=>r(cy+cap(f,px)/2); // linea base para centrar mayusculas
 const cy=y0+h/2,f=[];
 f.push(`drawbox=x=${r(x0)}:y=${r(y0)}:w=${r(wTot)}:h=${r(h)}:color=${C.negro}@1:t=fill`);
 f.push(`drawbox=x=${r(xG)}:y=${r(y0)}:w=${r(wG)}:h=${r(h)}:color=${C.amarillo}@1:t=fill`);
 const dt=(o)=>`drawtext=fontfile='${o.font}':textfile='${o.file}':fontsize=${o.size}:fontcolor=${o.color}:x=${o.x}:y=${o.y}:y_align=baseline${o.enable?`:enable='${o.enable}'`:''}`;
 f.push(dt({font:ft,file:txt('local',local),size:M.nombre,color:C.blanco,x:r(x0+M.pad+(conEsc('local')?M.escudo+M.gapEscudo:0)),y:base(cy,'titulo',M.nombre)}));
 f.push(dt({font:ft,file:txt('visita',visita),size:M.nombre,color:C.blanco,x:r(xV+M.pad),y:base(cy,'titulo',M.nombre)}));
 const xGl=xG+M.padGoles,wGl=anchoDigitos(dig(total.local),'titulo',M.goles),xSep=xGl+wGl+M.gapGoles,xGv=xSep+ancho('–','titulo',M.sep)+M.gapGoles,wGv=anchoDigitos(dig(total.visita),'titulo',M.goles);
 f.push(`${dt({font:ft,file:txt('gl',exprGoles('local')),size:M.goles,color:C.negro,x:`${r(xGl+wGl/2)}-text_w/2`,y:base(cy,'titulo',M.goles)})}`);
 f.push(dt({font:ft,file:txt('sep','–'),size:M.sep,color:C.negro+'@0.6',x:r(xSep),y:base(cy,'titulo',M.sep)}));
 f.push(dt({font:ft,file:txt('gv',exprGoles('visita')),size:M.goles,color:C.negro,x:`${r(xGv+wGv/2)}-text_w/2`,y:base(cy,'titulo',M.goles)}));
 if(cfg.destello!==false)for(const [i,g] of goles.entries()){const en=`between(t,${g.t.toFixed(3)},${(g.t+3).toFixed(3)})`;f.push(`drawbox=x=${r(x0)}:y=${r(y0)}:w=${r(wTot)}:h=${r(h)}:color=${C.amarillo}@1:t=fill:enable='${en}'`);f.push(dt({font:ft,file:txt('gol'+i,'G O L'),size:M.gol,color:C.negro,x:`${r(x0+wTot/2)}-text_w/2`,y:base(cy,'titulo',M.gol),enable:en}));}
 // reloj: una caja y un texto por estado (corriendo / pausa / var / fin), cada uno con su enable
 const pausas=pausasOrden(cfg),yR=y0+h,hR=r(M.reloj+M.relojPadY*2),cyR=yR+hR/2,xR=x0+M.relojMargen,pre=cfg.periodo===2?'2T ':'1T ';
 const enPausa=pausas.map(p=>`between(t,${p.desde.toFixed(3)},${p.hasta===Infinity?'1e9':(p.hasta-.001).toFixed(3)})`),fin=cfg.fin!=null?`gte(t,${Number(cfg.fin).toFixed(3)})`:'0';
 const ninguna=`not(${[...enPausa,fin].join('+')||'0'})`;const E=exprReloj(cfg);
 const wNum=anchoDigitos(4,'etiqueta',M.reloj)+ancho(':','etiqueta',M.reloj);
 const estados=[{en:ninguna,texto:`${pre}%{eif:floor(${E}/60):d:2}:%{eif:mod(floor(${E}),60):d:2}`,w:ancho(pre,'etiqueta',M.reloj)+wNum,punto:`if(gte(t,${cfg.saque.toFixed(3)}),1,0)`,caja:C.gris}];
 pausas.forEach((p,i)=>estados.push(p.tipo==='var'?{en:enPausa[i]+`*not(${fin})`,texto:'VAR',w:ancho('VAR','etiqueta',M.reloj),caja:C.rojo,sinPunto:true}:{en:enPausa[i]+`*not(${fin})`,texto:`${pre}%{eif:floor(${E}/60):d:2}:%{eif:mod(floor(${E}),60):d:2} · PAUSA`,w:ancho(pre+' · PAUSA','etiqueta',M.reloj)+wNum,caja:C.gris,quieto:true}));
 if(cfg.fin!=null)estados.push({en:fin,texto:cfg.textoFin||'FINAL',w:ancho(cfg.textoFin||'FINAL','etiqueta',M.reloj),caja:C.gris,sinPunto:true});
 estados.forEach((s,i)=>{const wR=r(M.relojPadX*2+(s.sinPunto?0:M.punto+M.gapPunto)+s.w);f.push(`drawbox=x=${r(xR)}:y=${r(yR)}:w=${wR}:h=${hR}:color=${s.caja}@1:t=fill:enable='${s.en}'`);
  const xT=r(xR+M.relojPadX+(s.sinPunto?0:M.punto+M.gapPunto));
  if(!s.sinPunto){const xp=r(xR+M.relojPadX),yp=r(cyR-M.punto/2),w=r(M.punto);if(s.quieto)f.push(`drawbox=x=${xp}:y=${yp}:w=${w}:h=${w}:color=${C.quieto}@1:t=fill:enable='${s.en}'`);else{f.push(`drawbox=x=${xp}:y=${yp}:w=${w}:h=${w}:color=${C.rojo}@1:t=fill:enable='${s.en}*${s.punto}'`);f.push(`drawbox=x=${xp}:y=${yp}:w=${w}:h=${w}:color=${C.quieto}@1:t=fill:enable='${s.en}*not(${s.punto})'`);}}
  f.push(dt({font:fe,file:txt('reloj'+i,s.texto),size:M.reloj,color:C.blanco,x:xT,y:base(cyR,'etiqueta',M.reloj),enable:s.en}));});
 // escudos (PNG) en sus lugares
 const extras=[];let cadena=`[0:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p,${f.join(',')}[m0]`,ult='m0',n=entradaBase;
 for(const [lado,x] of [['local',x0+M.pad],['visita',xV+wVis-M.pad-M.escudo]])if(conEsc(lado)){extras.push({args:['-loop','1','-i',escudos[lado]]});const e=n++;cadena+=`;[${e}:v]scale=${r(M.escudo)}:${r(M.escudo)}:force_original_aspect_ratio=decrease[e${e}];[${ult}][e${e}]overlay=x=${r(x)}:y=${r(cy-M.escudo/2)}:shortest=1[m${e}]`;ult='m'+e;}
 for(const b of cfg.barras||[]){extras.push({args:['-framerate',String(b.fps||30),'-i',b.patron]});const e=n++;cadena+=`;[${e}:v]setpts=PTS-STARTPTS+${b.desde.toFixed(3)}/TB,scale=${W}:${H},format=rgba[b${e}];[${ult}][b${e}]overlay=0:0:eof_action=pass:enable='between(t,${b.desde.toFixed(3)},${b.hasta.toFixed(3)})'[m${e}]`;ult='m'+e;}
 return {filtro:cadena,extras,salida:ult,ancho:wTot};
}

// ---------- codificador por hardware ----------
// Se prueba de verdad (una compilacion de ffmpeg puede traer amf/nvenc sin la tarjeta). Calidad: bitrate >= original.
export async function elegirCodificador({correr,plataforma=process.platform,candidatos}={}){
 const lista=candidatos||(plataforma==='darwin'?['hevc_videotoolbox','h264_videotoolbox']:['hevc_amf','hevc_nvenc','hevc_qsv','h264_amf','h264_nvenc','h264_qsv']);
 for(const c of lista){try{await correr(['-f','lavfi','-i','testsrc2=s=1280x720:r=30:d=0.5','-c:v',c,'-b:v','8M','-f','null','-']);return c;}catch{}}
 return 'libx264';
}
export function argsCodec(c,{bitrate=0}={}){const b=Math.max(Number(bitrate)||0,20e6),k=Math.round(b/1000);
 if(c==='libx264')return ['-c:v','libx264','-preset','veryfast','-crf','18'];
 const base=['-c:v',c,'-b:v',k+'k','-maxrate',Math.round(k*1.5)+'k','-bufsize',k*2+'k'];
 if(/videotoolbox/.test(c))return [...base,'-realtime','0',...(/hevc/.test(c)?['-tag:v','hvc1']:[])];
 if(/amf/.test(c))return [...base,'-quality','quality','-rc','vbr_peak',...(/hevc/.test(c)?['-tag:v','hvc1']:[])];
 if(/nvenc/.test(c))return [...base,'-preset','p5','-rc','vbr',...(/hevc/.test(c)?['-tag:v','hvc1']:[])];
 return [...base,...(/hevc/.test(c)?['-tag:v','hvc1']:[])];}
export function argsMarcador(entrada,salida,cfg,{dir,codec='libx264',bitrate,ancho,alto}={}){
 const {filtro,extras,salida:et}=filtroMarcador(cfg,{dir,ancho,alto});const script=resolve(dir,'filtro.txt');fs.writeFileSync(script,filtro);
 return ['-i',entrada,...extras.flatMap(e=>e.args),'-/filter_complex',script,'-map','['+et+']','-map','0:a?','-c:a','copy',...argsCodec(codec,{bitrate}),'-movflags','+faststart',salida];
}

// ---------- barras de gol desde la pagina oficial (solo los tramos animados) ----------
// conectar: abrirCDP de diseno.mjs. Devuelve [{patron,desde,hasta,fps}] para cfg.barras.
export async function renderBarras({datos,goles,cfg,dir,conectar,fps=30,duracion=10,url='https://ligacerritos.cl/gol-obs.html'}){
 const c=await conectar();const barras=[];
 try{const evaluar=async expression=>{const r=await c.pedir('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error('La página oficial no pudo renderizar.');return r.result?.value;};
  await c.pedir('Page.enable');await c.pedir('Emulation.setDeviceMetricsOverride',{width:1280,height:720,deviceScaleFactor:1.5,mobile:false});await c.pedir('Emulation.setDefaultBackgroundColorOverride',{color:{r:0,g:0,b:0,a:0}});
  const u=new URL(url);u.search=new URLSearchParams({render:'1',marcador:'0',duracion:String(duracion),...(datos.fixture_id?{fixture:String(datos.fixture_id)}:{})});await c.pedir('Page.navigate',{url:u.href});
  let listo=false;for(let i=0;i<100&&!listo;i++){try{listo=await evaluar("document.readyState==='complete'&&typeof window.cuadro==='function'");}catch{}if(!listo)await new Promise(r=>setTimeout(r,100));}if(!listo)throw Error('La página oficial no quedó lista.');
  await evaluar("(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(im=>im.complete?Promise.resolve():new Promise(r=>{im.onload=r;im.onerror=r})))})()");await evaluar('window.cargarDatos('+JSON.stringify(datos)+')');
  const animados=await evaluar(`window.momentosAnimados(${cfg.periodo||1})`)||[];
  for(const [i,g] of goles.filter(g=>g.mitad===(cfg.periodo||1)&&Number.isFinite(g.t)&&g.t>=0).entries()){const carpeta=resolve(dir,'barra'+i);fs.mkdirSync(carpeta,{recursive:true});
   const total=Math.ceil((duracion+.1)*fps);let anterior=null;
   for(let k=0;k<total;k++){const s=g.s+k/fps,animado=!anterior||animados.some(([a,b])=>s>=a&&s<=b);const destino=resolve(carpeta,String(k).padStart(5,'0')+'.png');
    if(animado){await evaluar(`window.cuadro(${g.mitad},${s.toFixed(4)})`);const f=await c.pedir('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});fs.writeFileSync(destino,Buffer.from(f.data,'base64'));anterior=destino;}
    else fs.copyFileSync(anterior,destino);}
   barras.push({patron:resolve(carpeta,'%05d.png'),desde:g.t,hasta:g.t+total/fps,fps});}
 }finally{c.cerrar();}
 return barras;
}

// bitrate del original (para no bajar la calidad al recomprimir)
export function bitrateDe(archivo){return new Promise(ok=>{import('./var.mjs').then(({FFMPEG})=>{const exe=FFMPEG==='ffmpeg'?'ffprobe':resolve(dirname(FFMPEG),process.platform==='win32'?'ffprobe.exe':'ffprobe');
 import('node:child_process').then(({execFile})=>execFile(exe,['-v','error','-select_streams','v:0','-show_entries','stream=bit_rate:format=bit_rate','-of','json',archivo],{windowsHide:true,timeout:5000},(e,s)=>{try{const d=JSON.parse(s);ok(Number(d.streams?.[0]?.bit_rate)||Number(d.format?.bit_rate)||0);}catch{ok(0);}}));}).catch(()=>ok(0));});}
// ---------- todo junto ----------
// opciones: {correr, sonda, conectar (CDP) | sin barras, datos (goles_obs del VPS)}
export async function quemarMarcador(entrada,salida,cfg,{correr,sonda,conectar=null,datos=null,codec=null,log=()=>{}}={}){
 if(cfg.golesPlanilla&&!cfg.goles)cfg={...cfg,goles:golesAlVideo(cfg.golesPlanilla,cfg,{largo1t:Number(datos?.largo_1t)||23*60}).filter(g=>Number.isFinite(g.t)&&g.t>=0).map(g=>({lado:g.lado,t:g.t}))};
 const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-marcador-'));const t0=Date.now();
 try{const info=sonda?await sonda(entrada):{};const c=codec||await elegirCodificador({correr});
  let barras=[];if(conectar&&datos&&cfg.golesPlanilla)try{barras=await renderBarras({datos,goles:golesAlVideo(cfg.golesPlanilla,cfg,{largo1t:Number(datos.largo_1t)||23*60}),cfg,dir,conectar});}catch(e){log('Barras de gol: '+e.message+' (sigue sin barras).');}
  const bitrate=info.bitrate||await bitrateDe(entrada);await correr(argsMarcador(entrada,salida,{...cfg,barras},{dir,codec:c,bitrate}));
  const seg=(Date.now()-t0)/1000;return {codec:c,bitrate,segundos:seg,segundosPorMinuto:info.duracion?seg/(info.duracion/60):null,barras:barras.length};}
 finally{fs.rmSync(dir,{recursive:true,force:true});}
}

if(process.argv[1]&&fileURLToPath(import.meta.url)===resolve(process.argv[1])){
 const [entrada,salida,config]=process.argv.slice(2);if(!entrada||!salida||!config){console.log('Uso: node marcador-nativo.mjs entrada.mp4 salida.mp4 config.json');process.exit(1);}
 const {ejecutar,sondear}=await import('./media.mjs');const cfg=JSON.parse(fs.readFileSync(config,'utf8'));
 console.log(JSON.stringify(await quemarMarcador(entrada,salida,cfg,{correr:ejecutar,sonda:sondear,log:console.log})));
}
