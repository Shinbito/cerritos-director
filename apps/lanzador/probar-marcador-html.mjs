// Prueba real del marcador quemado = marcador de OBS/Kick. Quema el marcador (marcador-html.mjs) en un video de prueba
// con un partido real (fixture 824, Don Héctor FC vs Unión la Villa: escudos y nombres cortos del VPS) y compara
// cuadros del video contra la página gol-obs.html renderizada por su cuenta (window.cuadro de la propia página,
// misma mitad y mismo segundo del reloj) pegada sobre el mismo cuadro del video original.
// Uso: node apps/lanzador/probar-marcador-html.mjs <video.mov> <carpeta-salida>
import fs from 'node:fs';import {resolve} from 'node:path';import {execFileSync,spawnSync} from 'node:child_process';
import {quemarMarcadorHtml,abrirMarcador} from './marcador-html.mjs';
import {estadoMarcador,relojEn} from './marcador-estado.mjs';
import {abrirCDP,navegadorInstalado} from './diseno.mjs';
import {ejecutar,sondear} from './media.mjs';
import {FFMPEG} from './var.mjs';
const [video,salidaDir]=process.argv.slice(2);if(!video||!salidaDir)throw Error('Uso: probar-marcador-html.mjs <video> <carpeta>');
fs.mkdirSync(salidaDir,{recursive:true});const nav=navegadorInstalado();if(!nav)throw Error('Falta Chrome/Edge.');
// 1T desde el minuto 11:30 (base 690 s), saque a los 2 s del video; gol real 3051 (Erick Soto, 11:52) -> t=24 s;
// pausa 30-34 s, VAR 40-44 s.
const cfg={local:'Don Héctor FC',visita:'Unión la Villa',periodo:1,saque:2,base:690,pausas:[{desde:30,hasta:34,tipo:'pausa'},{desde:40,hasta:44,tipo:'var'}],
 golesPlanilla:[{id:3051,lado:'local',minuto:11,segundo:52,periodo:1}],previos:{local:0,visita:1}};
const datos={ok:true,fixture_id:824,local:'Don Héctor FC',visitante:'Unión la Villa',goles_local:0,goles_visitante:0,largo_1t:1400,goles:[],tarjetas:[],tarjetas_eventos:[],jugadas:[]};
const quemado=resolve(salidaDir,'quemado.mp4');const t0=Date.now();
const r=await quemarMarcadorHtml(video,quemado,cfg,{correr:ejecutar,sonda:sondear,conectar:()=>abrirCDP(nav),datos,codec:'libx264',log:console.log});
console.log('Quemado:',JSON.stringify(r),((Date.now()-t0)/1000).toFixed(1)+' s');
if(r.motor!=='html')throw Error('No se usó el marcador HTML: '+r.aviso);
// Referencia: la página sola, con su propio window.cuadro(mitad, segundo del reloj).
const momentos=[{t:1,n:'antes-saque'},{t:10.5,n:'corriendo'},{t:24.6,n:'gol-destello'},{t:27.5,n:'barra-gol'},{t:32,n:'pausa'},{t:42,n:'var'},{t:47,n:'despues'}];
const c=await abrirCDP(nav);const informe=[];
try{const p=await abrirMarcador(c,{fixture:824,local:cfg.local,visita:cfg.visita,datosRespaldo:datos});
 const cfgG={...cfg,goles:[{lado:'local',t:24}]};
 for(const m of momentos){const reloj=relojEn(m.t,cfgG),e=estadoMarcador(m.t,cfgG);
  // la página pinta goles y reloj con SU lógica (cuadro); sólo se le dice el estado del reloj que en render=1 no tiene
  await p.evaluar(`window.cuadro(1,${reloj.toFixed(3)});document.getElementById('m-reloj').classList.toggle('quieto',${e.quieto});document.getElementById('m-reloj').classList.toggle('var',${e.var});${e.var?"document.getElementById('m-txt').textContent='VAR';":''}${/PAUSA/.test(e.texto)?"document.getElementById('m-txt').textContent+=' · PAUSA';":''}`);
  await p.fuentes();const ref=resolve(salidaDir,`ref-${m.n}.png`);await p.foto(ref);
  const fq=resolve(salidaDir,`video-${m.n}.png`),fr=resolve(salidaDir,`pagina-${m.n}.png`),lado=resolve(salidaDir,`comparar-${m.n}.png`);
  execFileSync(FFMPEG,['-v','error','-y','-ss',String(m.t),'-i',quemado,'-frames:v','1',fq]);
  execFileSync(FFMPEG,['-v','error','-y','-ss',String(m.t),'-i',video,'-i',ref,'-filter_complex','[0:v]scale=1920:1080,format=rgb24[a];[a][1:v]overlay=0:0,format=rgb24','-frames:v','1',fr]);
  // recorte del marcador (arriba a la izquierda) y de la barra: video quemado arriba, página abajo
  execFileSync(FFMPEG,['-v','error','-y','-i',fq,'-i',fr,'-filter_complex','[0:v]crop=900:200:0:0[a];[1:v]crop=900:200:0:0[b];[0:v]crop=1500:200:210:860[c];[1:v]crop=1500:200:210:860[d];[a][b]vstack[i];[c][d]vstack[j];[i]pad=1500:400[k];[k][j]vstack',lado]);
  const ps=spawnSync(FFMPEG,['-hide_banner','-i',fq,'-i',fr,'-filter_complex','[0:v]crop=900:200:0:0,format=rgb24[a];[1:v]crop=900:200:0:0,format=rgb24[b];[a][b]psnr','-f','null','-'],{encoding:'utf8'});
  const psnr=Number(/average:([\d.]+|inf)/.exec(ps.stderr)?.[1]);
  informe.push({...m,reloj:e.texto,goles:e.gl+'-'+e.gv,psnr_marcador_db:psnr,captura:lado});console.log(m.n,e.texto,e.gl+'-'+e.gv,'PSNR',psnr,lado);}
}finally{c.cerrar();}
fs.writeFileSync(resolve(salidaDir,'informe.json'),JSON.stringify({resultado:r,momentos:informe},null,1));
