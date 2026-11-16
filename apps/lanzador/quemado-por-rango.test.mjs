// Marcador quemado SÓLO en los tramos usados (16-11): antes se quemaba cada video entero (y dos veces el dividido 1T/2T)
// para después recortar; se quemaron 5.851 s de video para usar 2.663 s. Sin ffmpeg ni Chrome: la verificación real
// (video HDR del iPhone, dividido y recortado) está en tareas/ENTREGA_DIRECTOR_FINAL.md («Compilado más rápido»).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {resolve,basename} from 'node:path';
import {tramosMarcador,tramosCorriendo,argsMarcadorHtml,barrasEnRango} from './marcador-html.mjs';
import {compilarLinea} from './linea-media.mjs';import {EditorLinea} from './linea-editor.mjs';
const cfg={periodo:1,saque:2,base:690,pausas:[{desde:100,hasta:110,tipo:'pausa'}],goles:[{lado:'local',t:24},{lado:'visita',t:162}],previos:{local:0,visita:1}};

test('rango: los estados del marcador de [desde, fin] son los mismos del video entero en ese tramo (sin dibujar el resto)',()=>{
 const entero=tramosMarcador(cfg,300),parte=tramosMarcador(cfg,140,{desde:20});
 assert.equal(parte[0].desde,20);assert.equal(parte.at(-1).hasta,140);assert.ok(parte.length<entero.length/2,'menos estados que dibujar: '+parte.length+' de '+entero.length);
 const en=(l,t)=>l.find(x=>t>=x.desde&&t<x.hasta)?.clave;for(const t of [20,20.5,24,24.5,26.9,30,99.9,100,105,110.2,139.9])assert.equal(en(parte,t),en(entero,t),'t='+t);
 assert.ok(parte.every((x,i)=>!i||Math.abs(x.desde-parte[i-1].hasta)<1e-6),'sin huecos');
 // pausa 100-110: el latido se apaga en el mismo tramo
 assert.deepEqual(tramosCorriendo(parte).map(x=>[x.desde,x.hasta]),[[20,100],[110,140]]);
 // rango después del gol: parte con el gol ya contado
 assert.match(tramosMarcador(cfg,200,{desde:170})[0].clave,/^1\|2\|/);
});

test('rango: ffmpeg lee sólo el tramo (-ss/-t de entrada), audio recodificado, claves en los cortes y barras desplazadas',()=>{
 const a=argsMarcadorHtml('in.mov','out.mp4',{lista:'l.txt',duracion:120,codec:'hevc_amf',decodificar:'d3d11va',inicio:20,recortar:true,audio:{},claves:[40,55.5],
  barras:barrasEnRango([{patron:'b0/%05d.png',desde:24,hasta:34.1,fps:30},{patron:'b1/%05d.png',desde:162,hasta:172.1,fps:30},{patron:'b2/%05d.png',desde:15,hasta:25.1,fps:30},{patron:'b3/%05d.png',desde:5,hasta:15.1,fps:30}],20,120)}),args=a.args('f.txt');
 assert.deepEqual(args.slice(0,8),['-hwaccel','d3d11va','-ss','20.000','-t','120.000','-i','in.mov'],'-ss y -t ANTES del video');
 assert.ok(!args.includes('copy'),'el audio no va por copia (la copia con -ss deja ~1 s de audio escondido que corre el video al unir)');assert.equal(args[args.indexOf('-c:a')+1],'aac');assert.ok(!args.includes('-ar'),'conserva frecuencia y canales del original');
 assert.equal(args[args.indexOf('-force_key_frames')+1],'40.000,55.500');assert.equal(args[args.indexOf('-forced_idr')+1],'1','sin esto hevc_amf no hace IDR en los cortes');
 // barras: la del gol en 24 queda en 4; la de 162 queda fuera; la de 15 ya iba por la mitad: parte en su cuadro 150
 assert.match(a.filtro,/PTS-STARTPTS\+4\.000\/TB/);assert.ok(!a.filtro.includes('142.000'));assert.equal(args.filter(x=>/b\d\/%05d/.test(x)).length,2);
 assert.deepEqual(args.slice(args.indexOf('b2/%05d.png')-3,args.indexOf('b2/%05d.png')),['-start_number','150','-i']);assert.match(a.filtro,/between\(t,0\.000,5\.100\)/);
 // color: se conserva la salida BT.709 de 8 bits bien etiquetada
 assert.match(a.filtro,/out_color_matrix=bt709:out_range=tv,format=yuv420p/);assert.equal(args[args.indexOf('-colorspace')+1],'bt709');
 // sin rango: igual que antes (video entero, audio por copia)
 const b=argsMarcadorHtml('in.mov','out.mp4',{lista:'l.txt',duracion:300,codec:'hevc_amf'}).args('f.txt');assert.deepEqual(b.slice(0,2),['-i','in.mov']);assert.ok(b.includes('copy'));assert.ok(!b.includes('-force_key_frames'));
 assert.ok(!argsMarcadorHtml('in.mov','o.mp4',{lista:'l',duracion:9,codec:'libx264',claves:[3]}).args('f').includes('-forced_idr'));
});

const sondaDe=dur=>({format:{duration:String(dur)},streams:[{codec_type:'video',codec_name:'hevc',width:1920,height:1080,pix_fmt:'yuv420p',r_frame_rate:'30/1',avg_frame_rate:'30/1',color_space:'bt709',time_base:'1/15360',duration:String(dur)},{codec_type:'audio',codec_name:'aac',sample_rate:'48000',channels:2,duration:String(dur)}]});
const conTmp=async fn=>{const dir=fs.mkdtempSync(resolve(os.tmpdir(),'cerritos-rango-'));const eds=[];try{await fn(dir,eds);}finally{for(const e of eds)e.cerrar();fs.rmSync(dir,{recursive:true,force:true});}};

test('rango: compilarLinea pide quemar sólo [primer inicio, último fin] de cada video y corta descontando el desfase',()=>conTmp(async dir=>{
 const f=n=>{const p=resolve(dir,n);fs.writeFileSync(p,Buffer.alloc(100));return p;};
 const medios=[{id:'a',ruta:f('a.mov'),nombre:'a.mov',duracion:2000},{id:'b',ruta:f('b.mov'),nombre:'b.mov',duracion:900}];
 const items=[{id:'1',tipo:'clip',medio:'a',nombre:'a1',inicio:300,fin:700,max:2000},{id:'2',tipo:'clip',medio:'b',nombre:'b',inicio:850,fin:881,max:900},{id:'3',tipo:'clip',medio:'a',nombre:'a2',inicio:900,fin:1100,max:2000}];
 const pedidos=[],cortes=[],qa=f('qa.mp4'),qb=f('qb.mp4');
 const quemar=async(m,{rango})=>{pedidos.push([m.id,rango]);return m.id==='a'?{ruta:qa,desde:300}:{ruta:qb,desde:850};};
 const sonda=async r=>r===qa?sondaDe(800.067):r===qb?sondaDe(31.067):sondaDe(2000);
 const r=await compilarLinea({items,medios,salida:resolve(dir,'out','p.mp4'),exacto:false,quemar,espacioLibre:()=>1e13,sonda,correr:async()=>{},
  preparar:async(e,out,ed)=>{cortes.push([basename(e),ed.inicio,ed.fin]);fs.writeFileSync(out,'x');return {archivo:out};},unir:async(entradas,s)=>{cortes.push(['unir',...entradas.map(x=>basename(x))]);return {archivo:s,duracion:631,duraciones:[400,31,200]};}});
 assert.deepEqual(pedidos.sort((x,y)=>x[0].localeCompare(y[0])),[['a',{inicio:300,fin:1100,cortes:[300,700,900,1100]}],['b',{inicio:850,fin:881,cortes:[850,881]}]],'sólo lo usado, con los cortes para los fotogramas clave');
 // a: los clips 300-700 y 900-1100 del original son 0-400 y 600-800 del quemado; b (31 s de 900) es el quemado entero: sin cortar
 assert.deepEqual(cortes.filter(c=>c[0]!=='unir'),[['qa.mp4',0,400],['qa.mp4',600,800]]);
 assert.equal(cortes.find(c=>c[0]==='unir')[2],'qb.mp4','el clip que es todo su quemado se une tal cual');assert.equal(r.duracion,631);
 // un quemado que devuelve sólo la ruta (OBS, respaldo nativo, cachés viejas) = video entero, sin desfase
 cortes.length=0;await compilarLinea({items:[items[0]],medios,salida:resolve(dir,'out2','p.mp4'),quemar:async m=>qa,espacioLibre:()=>1e13,sonda:async r=>sondaDe(2000),correr:async()=>{},preparar:async(e,out,ed)=>{cortes.push([ed.inicio,ed.fin]);fs.writeFileSync(out,'x');return {archivo:out};}}).catch(()=>{});
 assert.deepEqual(cortes[0],[300,700]);
}));

test('rango: la caché del quemado sirve si CUBRE el clip; si el clip se alarga fuera de lo quemado se vuelve a quemar',()=>conTmp(async(dir,eds)=>{
 const ruta=resolve(dir,'IMG.MOV');fs.writeFileSync(ruta,'x');const A={id:'A',ruta,nombre:'IMG.MOV',duracion:2000,origen:'pc'};
 const j={b:{dir,lista:()=>({clips:[]})},d:{partido:{fixture_id:5,equipo_local:'L',equipo_visitante:'V'},planilla:{goles:[]},config:{},linea:{medios:[A],items:[],opciones:{}}},t:{lista:()=>[]}};
 const quemas=[];const completos={trabajos:new Map([['5',j]]),guardar(){},planillaDe:async x=>x.d.planilla,
  marcador:async(entrada,parcial,cfg,{rango})=>{quemas.push(rango);fs.writeFileSync(parcial,'q');return rango?{motor:'html',desde:rango.inicio,hasta:rango.fin}:{motor:'html',desde:0,hasta:2000};}};
 const ed=new EditorLinea({completos,sonda:async()=>sondaDe(100)});eds.push(ed);
 const items=[{id:'c',tipo:'clip',medio:'A',nombre:'c',inicio:300,fin:700,max:2000,reloj:{video_s:300,reloj_s:0},periodoManual:1}];
 const pedir=async rango=>(await ed.quemador(j,items,null,[{...A,reloj:items[0].reloj}]))(A,{periodo:1,correr:async()=>{},signal:new AbortController().signal,rango});
 const r1=await pedir({inicio:300,fin:700,cortes:[300,700]});assert.equal(r1.desde,300);assert.match(basename(r1.ruta),/^A-[0-9a-f]{10}-r300000_700000-kick\.mp4$/);assert.deepEqual(quemas[0],{inicio:300,fin:700,cortes:[300,700]});
 // mismo rango o uno más corto: se reusa (sin quemar) y se informa desde dónde empieza ese archivo
 const r2=await pedir({inicio:350,fin:600,cortes:[350,600]});assert.equal(quemas.length,1,'acortar el clip no vuelve a quemar');assert.deepEqual([r2.ruta,r2.desde],[r1.ruta,300]);
 // el clip se alarga fuera de lo quemado: NUNCA se usa un video que no lo cubre
 const r3=await pedir({inicio:300,fin:750,cortes:[300,750]});assert.equal(quemas.length,2);assert.match(basename(r3.ruta),/-r300000_750000-kick\.mp4$/);assert.equal(r3.desde,300);
 const r4=await pedir({inicio:250,fin:700,cortes:[]});assert.equal(quemas.length,3);assert.equal(r4.desde,250);
 // de varios que cubren se usa el más corto; el video entero (rango = todo) se guarda sin rango en el nombre y cubre cualquier clip
 assert.equal(basename((await pedir({inicio:320,fin:690})).ruta),basename(r1.ruta));
 const r5=await pedir({inicio:0,fin:2000,cortes:[0,2000]});assert.match(basename(r5.ruta),/^A-[0-9a-f]{10}-kick\.mp4$/);assert.equal(r5.desde,0);assert.deepEqual(quemas.at(-1),{inicio:0,fin:2000,cortes:[0,2000]},'video entero (los cortes van igual, para los fotogramas clave)');
 const n=quemas.length;assert.equal((await pedir({inicio:1500,fin:1600})).ruta,r5.ruta);assert.equal(quemas.length,n);
}));
