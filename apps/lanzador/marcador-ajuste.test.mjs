import test from 'node:test';import assert from 'node:assert/strict';
import {configMarcador} from './fuente-partido.mjs';
import {relojEn} from './marcador-nativo.mjs';
const partido={equipo_local:'Cuervos CSD',equipo_visitante:'Tres Leches FC'};
// Video cortado: el 2.º archivo del 1T empieza en el minuto 14, pero sin timer el cálculo estimado cree que sigue en 10:00.
const planilla={goles:[{id:1,jugador_id:1,lado:'local',minuto:15,segundo:0,periodo:1}]};
test('ajuste manual del reloj: manda sobre lo estimado y mueve los goles al segundo correcto del video',()=>{
 const a={id:'v2',periodo:1,segmento:2,duracion:600},previas=[{id:'v1',periodo:1,segmento:1,duracion:600}];
 const sin=configMarcador(a,{partido,planilla,eventos:[],previas});
 assert.equal(sin.estimado,true);assert.equal(Math.round(relojEn(0,sin)),600);
 const con=configMarcador(a,{partido,planilla,eventos:[],previas,ajuste:{video_s:20,reloj_s:14*60}});
 assert.equal(con.manual,true);assert.equal(Math.round(relojEn(20,con)),840);assert.equal(Math.round(relojEn(80,con)),900);
 assert.equal(con.goles.length,1);assert.equal(Math.round(con.goles[0].t),80);
});
test('sin ajuste el marcador queda como antes',()=>{
 const a={id:'v1',periodo:1,segmento:1,duracion:600};
 const c=configMarcador(a,{partido,planilla:{goles:[]},eventos:[],previas:[]});assert.equal(c.manual,undefined);assert.equal(c.base,0);
});
test('ajuste manual: el reloj corre hacia atrás desde el ancla (no queda pegado) y respeta lo cortado',()=>{
 const a={id:'v1',periodo:1,segmento:1,duracion:1400};
 const c=configMarcador(a,{partido,planilla:{goles:[]},eventos:[],previas:[],ajuste:{video_s:551.5,reloj_s:580}});
 assert.equal(Math.round(relojEn(551.5,c)),580);assert.equal(Math.floor(relojEn(550.5,c)),579,'un segundo antes: 9:39');assert.equal(Math.round(relojEn(300,c)),329);assert.equal(Math.round(relojEn(0,c)),29);assert.equal(Math.round(relojEn(700,c)),729);
 const z=configMarcador(a,{partido,planilla:{goles:[]},eventos:[],previas:[],ajuste:{video_s:100,reloj_s:30}});
 assert.equal(Math.round(relojEn(100,z)),30);assert.equal(Math.round(relojEn(80,z)),10);assert.equal(relojEn(60,z),0,'antes del 0:00 queda en 0:00');
 const h=configMarcador(a,{partido,planilla:{goles:[]},eventos:[],previas:[],ajuste:{video_s:500,reloj_s:600},huecos:[{desde:200,hasta:260}]});
 assert.equal(Math.round(relojEn(500,h)),600);assert.equal(Math.round(relojEn(260,h)),360);assert.equal(Math.round(relojEn(200,h)),360,'lo cortado no cuenta');assert.equal(Math.round(relojEn(100,h)),260);
});
