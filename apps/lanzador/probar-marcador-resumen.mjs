// Prueba de punta a punta (sin servidor, sin subir nada): editor de línea de tiempo REAL (EditorLinea.compilar) con un
// partido real del VPS (fixture 824 Don Héctor FC 4-3 Unión la Villa: escudos, nombres cortos, goles con autor y
// asistencia), dos videos del iPhone (1T y 2T), marcador quemado = página gol-obs.html de OBS/Kick, animación de
// ENTRETIEMPO con el resumen del 1T y animación FINAL con el resumen del partido justo antes de final.mp4.
// Deja capturas (ffmpeg a PNG) del video compilado en <salida>/.
// Uso: node apps/lanzador/probar-marcador-resumen.mjs <video iPhone> <carpeta trabajo> <carpeta capturas> [estadisticas.json]
import fs from 'node:fs';import {resolve} from 'node:path';import {execFileSync} from 'node:child_process';
import {EditorLinea} from './linea-editor.mjs';
import {quemarMarcadorHtml} from './marcador-html.mjs';
import {crearClip,conAnimaciones,insertarEntretiempo,posiciones} from './linea-modelo.mjs';
import {FFMPEG} from './var.mjs';
const [fuente,trabajo,capturas,estadisticas]=process.argv.slice(2);if(!fuente||!trabajo||!capturas)throw Error('Uso: probar-marcador-resumen.mjs <video> <trabajo> <capturas> [estadisticas.json]');
// se conserva el marcador ya quemado (.cerritos/marcador, como en la app); lo demás se rehace
for(const d of ['partido/.cerritos/animaciones','partido/.cerritos/linea','partido/'+'Partido completo'])fs.rmSync(resolve(trabajo,d),{recursive:true,force:true});fs.mkdirSync(resolve(trabajo,'partido'),{recursive:true});fs.mkdirSync(capturas,{recursive:true});
const ff=a=>execFileSync(FFMPEG,['-v','error','-y',...a]);
// dos partes del iPhone (copia, sin recomprimir): 1T 30 s y 2T 25 s
const v1=resolve(trabajo,'IMG_0001.MOV'),v2=resolve(trabajo,'IMG_0002.MOV');
if(!fs.existsSync(v1))ff(['-i',fuente,'-t','30','-map','0:v:0','-map','0:a:0?','-c','copy',v1]);if(!fs.existsSync(v2))ff(['-ss','10','-i',fuente,'-t','25','-map','0:v:0','-map','0:a:0?','-c','copy',v2]);
// estadísticas del bot (opcional) en la carpeta del partido: estadisticas.json (final) y estadisticas-1T.json (entretiempo)
if(estadisticas){fs.copyFileSync(estadisticas,resolve(trabajo,'partido','estadisticas.json'));fs.copyFileSync(estadisticas,resolve(trabajo,'partido','estadisticas-1T.json'));}
// planilla del Director (formato /api/app/partido): goles reales del 824
const J=(id,nombre)=>({id,nombre});
const equipos={local:{nombre:'Don Héctor FC',jugadores:[J(1,'Erick Soto'),J(2,'Sebastian Briones'),J(3,'Victor Estrada'),J(4,'Alvaro Brito')]},visita:{nombre:'Unión la Villa',jugadores:[J(11,'Gonzalo Ibanez'),J(12,'Jonathan Hervitt'),J(13,'Jonathan Contreras'),J(14,'Daniel Ormeno')]}};
const goles=[{id:3050,lado:'visita',jugador_id:11,asistencia_id:12,minuto:4,segundo:55,periodo:1},{id:3051,lado:'local',jugador_id:1,asistencia_id:2,minuto:11,segundo:52,periodo:1},
 {id:3052,lado:'visita',jugador_id:13,asistencia_id:14,minuto:21,segundo:59,periodo:1},{id:3053,lado:'local',jugador_id:3,asistencia_id:1,minuto:26,segundo:51,periodo:2},
 {id:3054,lado:'local',jugador_id:1,minuto:31,segundo:56,periodo:2},{id:3055,lado:'local',jugador_id:4,asistencia_id:3,minuto:33,segundo:18,periodo:2},{id:3056,lado:'local',en_contra:true,minuto:43,segundo:23,periodo:2}];
const planilla={fixture_id:824,equipos,goles,tarjetas:[{jugador_id:4,lado:'local',tipo:'amarilla',periodo:2,minuto:42}],mvp:1};
const partido={fixture_id:824,equipo_local:'Don Héctor FC',equipo_visitante:'Unión la Villa',goles_local:4,goles_visitante:3,etapa:'Jornada 3',fase:'Liga'};
let highlight=null;const b={dir:resolve(trabajo,'partido'),archivo:n=>resolve(trabajo,'partido',n),highlight:h=>{highlight=h;},lista:()=>({highlight,clips:[],partido})};
const j={b,d:{partido,config:{},youtube:{},highlightYoutube:{},pedidos:{},estado:'Esperando'},t:{lista:()=>[],ruta:()=>null}};
const log=m=>console.log('  ·',m);
const completos={trabajos:new Map([['824',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,oauth:{estado:()=>({configurado:true,conectado:true})},planillaDe:async()=>planilla,marcador:quemarMarcadorHtml};
const editor=new EditorLinea({completos,log});
const t0=Date.now(),seg=()=>((Date.now()-t0)/1000).toFixed(1)+' s';
const ag=await editor.agregarRutas('824',[v1,v2]);if(ag.errores.length)throw Error(ag.errores.join('; '));
const e=await editor.estado('824');const m1=e.medios.find(m=>m.nombre==='IMG_0001.MOV'),m2=e.medios.find(m=>m.nombre==='IMG_0002.MOV');
let items=conAnimaciones([{...crearClip(m1),periodo:1},{...crearClip(m2),periodo:2}],{inicio:{duracion:e.piezas.inicio.duracion},final:{duracion:e.piezas.final.duracion}});
items=insertarEntretiempo(items,posiciones(items)[1].t1,e.piezas.entretiempo.duracion,{detectar:false});
editor.guardar('824',{tipo:'partido',items,opciones:{inicio:true,final:true,exacto:false,marcador:true}});
// el reloj de cada parte (como si viniera cortado): 1T marca 11:30 a los 2 s; 2T marca 2T 03:40 a los 2 s
editor.ajustarReloj('824',{medio:m1.id,video_s:2,reloj_s:690});editor.ajustarReloj('824',{medio:m2.id,video_s:2,reloj_s:220});
const previa=await editor.marcadorPrevia('824');console.log(seg(),'vista previa del marcador:',previa.ok,Object.keys(previa.porMedio).length,'videos, OBS:',previa.obs);
console.log(seg(),'línea:',editor.datos(j).linea.items.map(i=>i.nombre||i.animacion).join(' | '));
await editor.compilar('824','partido');await editor.ultimo;const c=j.d.ultimaCompilacion;
if(c.estado!=='listo')throw Error('Compilación: '+c.mensaje);
console.log(seg(),'compilado',c.archivo,'avisos:',c.avisos);
const marcas=j.d.unido.marcas;console.log(marcas.map(m=>`${m.nombre} @${m.inicio.toFixed(1)} (${m.duracion.toFixed(1)} s)`).join('\n'));
const salida=j.d.unido.archivo,fotos=[];
const foto=(t,n)=>{const f=resolve(capturas,n+'.png');ff(['-ss',t.toFixed(2),'-i',salida,'-frames:v','1',f]);fotos.push({t,archivo:f});};
const de=nombre=>marcas.find(m=>m.nombre===nombre||m.nombre.startsWith(nombre));
const c1=marcas.find(m=>m.tipo==='clip'),c2=marcas.filter(m=>m.tipo==='clip')[1],et=de('Entretiempo')||marcas.find(m=>/entretiempo/i.test(m.nombre)),rp=de('Resumen del partido'),fin=marcas.at(-1);
foto(c1.inicio+10,'01-1T-marcador-corriendo');foto(c1.inicio+22.6,'02-1T-gol-destello');foto(c1.inicio+26,'03-1T-barra-gol');
foto(et.inicio+.25,'04-entretiempo-entrada');foto(et.inicio+5.5,'05-entretiempo-resumen-1T');
foto(c2.inicio+6,'06-2T-marcador');foto(c2.inicio+15.5,'07-2T-gol-destello-y-barra');
foto(rp.inicio+5.5,'08-final-resumen-partido');foto(fin.inicio+1.5,'09-final-mp4-logo');
// lámina de contacto con el orden del video
ff(['-i',salida,'-vf',`select='${marcas.map(m=>`between(t\\,${(m.inicio+Math.min(m.duracion/2,4)).toFixed(2)}\\,${(m.inicio+Math.min(m.duracion/2,4)+.02).toFixed(2)})`).join('+')}',scale=480:-1,tile=${marcas.length}x1`,'-frames:v','1','-fps_mode','vfr',resolve(capturas,'00-orden-del-video.png')]);
fs.writeFileSync(resolve(capturas,'informe.json'),JSON.stringify({video:salida,compilacion:{estado:c.estado,avisos:c.avisos,duracion:c.duracion},marcas,fotos,animaciones:j.d.animacionesResumen},null,1));
console.log(seg(),'capturas en',capturas);
