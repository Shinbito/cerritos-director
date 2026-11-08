// Mide cuánto tarda compilar un partido con marcador de Kick (EditorLinea.compilar real, sin servidor, sin subir):
// línea = inicio | video 1T | entretiempo | video 2T | resumen final | final. Partido real 824 para escudos.
// Uso: node apps/lanzador/medir-compilar-partido.mjs <video 1T> <video 2T> <carpeta trabajo>
import fs from 'node:fs';import {resolve} from 'node:path';
import {EditorLinea} from './linea-editor.mjs';
import {quemarMarcadorHtml} from './marcador-html.mjs';
import {crearClip,crearAnimacion} from './linea-modelo.mjs';
const [v1,v2,trabajo]=process.argv.slice(2);if(!v1||!v2||!trabajo)throw Error('Uso: medir-compilar-partido.mjs <1T> <2T> <trabajo>');
fs.rmSync(resolve(trabajo,'partido'),{recursive:true,force:true});fs.mkdirSync(resolve(trabajo,'partido'),{recursive:true});
const planilla={fixture_id:824,equipos:{local:{jugadores:[{id:1,nombre:'Erick Soto'}]},visita:{jugadores:[{id:11,nombre:'Gonzalo Ibanez'}]}},goles:[{id:3051,lado:'local',jugador_id:1,minuto:11,segundo:52,periodo:1},{id:3053,lado:'local',jugador_id:1,minuto:26,segundo:51,periodo:2}],tarjetas:[]};
const partido={fixture_id:824,equipo_local:'Don Héctor FC',equipo_visitante:'Unión la Villa',goles_local:4,goles_visitante:3,etapa:'Jornada 3'};
const b={dir:resolve(trabajo,'partido'),archivo:n=>resolve(trabajo,'partido',n),highlight(){},lista:()=>({highlight:null,clips:[],partido})};
const j={b,d:{partido,config:{},youtube:{},highlightYoutube:{},pedidos:{},estado:''},t:{lista:()=>[],ruta:()=>null}};
const completos={trabajos:new Map([['824',j]]),abrir:()=>j,guardar(){},editable(){},ocupado:false,oauth:{estado:()=>({})},planillaDe:async()=>planilla,marcador:quemarMarcadorHtml};
const ed=new EditorLinea({completos,log:m=>console.log('  ·',((Date.now()-t0)/1000).toFixed(1)+' s',m)});const t0=Date.now();
const ag=await ed.agregarRutas('824',[resolve(v1),resolve(v2)]);const e=await ed.estado('824');const [A,B]=ag.agregados.map(id=>e.medios.find(m=>m.id===id));
ed.guardar('824',{tipo:'partido',items:[crearAnimacion('inicio',e.piezas.inicio.duracion),crearClip(A),crearAnimacion('entretiempo',8),crearClip(B),crearAnimacion('final',e.piezas.final.duracion)],opciones:{inicio:true,final:true,marcador:true}});
ed.ajustarReloj('824',{medio:A.id,video_s:5,reloj_s:600});ed.ajustarReloj('824',{medio:B.id,video_s:5,reloj_s:200});
const t1=Date.now();await ed.compilar('824','partido');await ed.ultimo;const c=j.d.ultimaCompilacion;const s=(Date.now()-t1)/1000,min=(A.duracion+B.duracion)/60;
console.log(JSON.stringify({estado:c.estado,mensaje:c.mensaje,video_min:+min.toFixed(2),compilar_s:+s.toFixed(1),s_por_min:+(s/min).toFixed(1),partido_50min_estimado_min:+(s/min*50/60).toFixed(1),avisos:c.avisos}));
