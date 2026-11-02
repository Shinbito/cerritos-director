// Marcador NATIVO (respaldo para videos crudos del iPhone): reloj con pausas, marcador en el gol y barra en su instante.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';import {execFile} from 'node:child_process';
import {relojEn,videoDeReloj,exprReloj,textoRelojEn,golesAlVideo,pausasDesdeTimer,filtroMarcador,argsCodec,elegirCodificador,RegistroTimer,MEDIDAS} from './marcador-nativo.mjs';
import {FFMPEG,hayFfmpeg} from './var.mjs';

const CFG={periodo:1,saque:2,base:0,pausas:[{desde:8,hasta:13,tipo:'pausa'},{desde:20,hasta:23,tipo:'var'}]};
test('reloj: cero en el saque, se detiene en las pausas y la expresión de ffmpeg da lo mismo',()=>{
 assert.equal(relojEn(1,CFG),0);assert.equal(relojEn(5,CFG),3);assert.equal(relojEn(10,CFG),6);assert.equal(relojEn(16,CFG),9);assert.equal(relojEn(21,CFG),13);assert.equal(relojEn(30,CFG),20);
 const e=exprReloj(CFG).replace(/\b(max|min)\(/g,'Math.$1(');const f=new Function('t','return '+e);
 for(let t=0;t<40;t+=.37)assert.ok(Math.abs(f(t)-relojEn(t,CFG))<1e-9,'t='+t);
 for(const c of [0,3,6,6.5,12,18])assert.equal(relojEn(videoDeReloj(c,CFG),CFG),c);
 assert.equal(videoDeReloj(6,CFG),8,'un gol justo al pausar queda antes de la pausa');
 assert.equal(textoRelojEn(10,CFG),'1T 00:06 · PAUSA');assert.equal(textoRelojEn(21,CFG),'VAR');assert.equal(textoRelojEn(30,{...CFG,periodo:2}),'2T 00:20');assert.equal(textoRelojEn(31,{...CFG,fin:30,textoFin:'ENTRETIEMPO'}),'ENTRETIEMPO');
});

test('goles de la planilla al video: autogol suma al rival, 2T desde el 23, otros tiempos fuera',()=>{
 const g=golesAlVideo([{equipo:'local',minuto:0,segundo:9,periodo:1},{equipo:'local',minuto:0,segundo:15,periodo:1,en_contra:true},{equipo:'visita',minuto:24,segundo:0,periodo:2}],CFG);
 assert.deepEqual(g.map(x=>[x.lado,x.t]),[['local',16],['visita',25],['visita',Infinity]]);
 const g2=golesAlVideo([{equipo:'visita',minuto:24,segundo:0,periodo:2}],{...CFG,periodo:2});assert.equal(g2[0].s,60);assert.equal(g2[0].t,70);
});

test('pausas desde los eventos del timer guardados, anclados al saque marcado',()=>{
 const T=1e12,ev=[{t:T,estado:'corriendo',periodo:1},{t:T+6000,estado:'pausado',periodo:1},{t:T+11000,estado:'corriendo',periodo:1},{t:T+18000,estado:'var',periodo:1},{t:T+21000,estado:'corriendo',periodo:1},{t:T+40000,estado:'entretiempo',periodo:1},{t:T+50000,estado:'corriendo',periodo:2}];
 assert.deepEqual(pausasDesdeTimer(ev,{periodo:1,saque:2}),[{desde:8,hasta:13,tipo:'pausa'},{desde:20,hasta:23,tipo:'var'}]);
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-timer-'));try{const r=new RegistroTimer(()=>dir);const t={fixture_id:1,estado:'corriendo',periodo:1,segundos_base:0};r.paso(t,1);r.paso(t,2);r.paso({...t,estado:'pausado'},3);
  assert.deepEqual(JSON.parse(fs.readFileSync(join(dir,'.cerritos/timer.json'),'utf8')).map(e=>[e.t,e.estado]),[[1,'corriendo'],[3,'pausado']]);}finally{fs.rmSync(dir,{recursive:true,force:true});}
});

test('filtro: el marcador cambia en el instante del gol, destello GOL 3 s y barra con enable',()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-mn-'));try{
  const r=filtroMarcador({...CFG,local:'Cuervos',visita:'3 Leches',goles:[{lado:'local',t:16}],previos:{local:0,visita:1},barras:[{patron:'b/%05d.png',desde:16,hasta:26.6}]},{dir});
  assert.equal(fs.readFileSync(join(dir,'gl.txt'),'utf8'),'%{eif:0+gte(t,16.000):d}');assert.equal(fs.readFileSync(join(dir,'gv.txt'),'utf8'),'1');
  assert.match(r.filtro,/enable='between\(t,16\.000,19\.000\)'/);assert.match(r.filtro,/overlay=0:0:eof_action=pass:enable='between\(t,16\.000,26\.600\)'/);
  assert.deepEqual(r.extras[0].args,['-framerate','30','-i','b/%05d.png']);assert.match(r.filtro,/setpts=PTS-STARTPTS\+16\.000\/TB/);
  assert.match(fs.readFileSync(join(dir,'reloj0.txt'),'utf8'),/^1T %\{eif:floor\(/);
  assert.deepEqual(argsCodec('hevc_videotoolbox',{bitrate:45e6}).slice(0,4),['-c:v','hevc_videotoolbox','-b:v','45000k'],'bitrate >= original');
  assert.equal(argsCodec('h264_amf',{bitrate:1e6})[3],'20000k','mínimo 20 Mb/s');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});

// ---- con ffmpeg real (video sintético) ----
const correr=args=>new Promise((ok,fallo)=>execFile(FFMPEG,['-hide_banner','-loglevel','error','-y',...args],{windowsHide:true,encoding:'buffer',maxBuffer:64<<20},(e,out,err)=>e?fallo(Error(String(err)||e.message)):ok(out)));
async function cuadro(cfg,t,dir,{x=0,y=0,w=1920,h=1080,fondo='blue'}={}){
 const {filtro,extras,salida}=filtroMarcador(cfg,{dir});fs.writeFileSync(join(dir,'f.txt'),filtro+`;[${salida}]format=rgb24,crop=${Math.max(2,w)}:${Math.max(2,h)}:${x}:${y}[rec]`);
 return correr(['-f','lavfi','-i',`color=c=${fondo}:s=1920x1080:r=10:d=40`,...extras.flatMap(e=>e.args),'-/filter_complex',join(dir,'f.txt'),'-map','[rec]','-ss',String(t),'-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
}
const color=b=>[b[0],b[1],b[2]];
const cerca=(a,b,msg)=>assert.ok(a.every((v,i)=>Math.abs(v-b[i])<=8),msg+': '+a+' ≈ '+b);
test('video sintético: reloj correcto tras una pausa, marcador cambia en el gol y barra en su instante',{skip:!(await hayFfmpeg())&&'sin ffmpeg'},async()=>{
 const dir=fs.mkdtempSync(join(os.tmpdir(),'cerritos-mn-'));try{
  // barra de gol falsa: 1 s de cuadros rojos (como los PNG que deja Chrome)
  fs.mkdirSync(join(dir,'barra'));await correr(['-f','lavfi','-i','color=c=red:s=1920x1080:r=30:d=1','-pix_fmt','rgba',join(dir,'barra','%05d.png')]);
  const cfg={...CFG,local:'Cuervos',visita:'3 Leches',goles:[{lado:'local',t:16}],barras:[{patron:join(dir,'barra','%05d.png'),desde:24,hasta:25,fps:30}]};
  const M=MEDIDAS,caja={x:Math.round(M.x+M.relojMargen),y:Math.round(M.y+M.alto),w:200,h:30};
  // t=16 con saque 2 y pausa 8-13 => "1T 00:09"; referencia sin pausas con saque 0 en t=9.5 => "1T 00:09": mismo dibujo
  const a=await cuadro({...cfg,goles:[],barras:[]},16,dir,caja),b=await cuadro({local:'Cuervos',visita:'3 Leches',periodo:1,saque:0,base:0},9.5,dir,caja);
  assert.ok(a.equals(b),'el reloj descuenta la pausa');
  const c=await cuadro({local:'Cuervos',visita:'3 Leches',periodo:1,saque:0,base:0},10.5,dir,caja);assert.ok(!a.equals(c),'otro segundo, otro dibujo');
  // nombre local: negro antes del gol, amarillo (destello GOL) en el gol
  const p={x:30,y:30,w:1,h:1};cerca(color(await cuadro(cfg,15,dir,p)),[0x14,0x14,0x14],'negro antes del gol');
  const am=color(await cuadro(cfg,17,dir,p));assert.ok(am[0]>230&&am[1]>160&&am[1]<200&&am[2]<50,'destello amarillo '+am);
  // numero de goles local: la zona de los digitos cambia entre antes y despues del gol (ya sin destello)
  const dig={x:Math.round(M.x+200),y:Math.round(M.y+10),w:140,h:60};const antes=await cuadro({...cfg,destello:false},15,dir,dig),despues=await cuadro({...cfg,destello:false},20,dir,dig);assert.ok(!antes.equals(despues),'1-0 tras el gol');
  // barra: roja solo entre 24 y 25 s
  const q={x:960,y:1000,w:1,h:1};cerca(color(await cuadro(cfg,23.5,dir,q)),[0,0,255],'antes');cerca(color(await cuadro(cfg,24.5,dir,q)),[255,0,0],'barra');cerca(color(await cuadro(cfg,25.5,dir,q)),[0,0,255],'después');
  // codificador: siempre devuelve uno que funciona (hardware si hay)
  assert.match(await elegirCodificador({correr}),/amf|nvenc|qsv|videotoolbox|libx264/);
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
