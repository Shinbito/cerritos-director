import test from 'node:test';import assert from 'node:assert/strict';
import {fechaDe,horaDe,agruparPorFecha,diaPorDefecto,filtrarPartidos,celdasMes,SIN_FECHA,textoEstado} from './selector-fecha.mjs';
const lista=[
 {id:3,equipo_local:'Pulpos FC',equipo_visitante:'Paltas FC',fecha_hora:'2026-11-08T11:30:00',edicion:9,etapa:'Jornada 5',estado_partido:'finalizado'},
 {id:1,equipo_local:'Cuervos CSD',equipo_visitante:'Tres Leches',fecha_hora:'2026-11-08T10:00:00',edicion:9,etapa:'Jornada 5'},
 {id:7,equipo_local:'Ñandúes',equipo_visitante:'Whisky',fecha:'2026-11-01',edicion:9,etapa:'Jornada 4'},
 {id:9,equipo_local:'Sin Día',equipo_visitante:'Otro',edicion:9},
 {id:11,equipo_local:'Viejo',equipo_visitante:'Jugado',finalizado_en:'2026-10-25T02:10:00Z'}];
test('selector por fecha: fecha y hora de cada partido (con zona pasa a hora de Chile)',()=>{
 assert.equal(fechaDe(lista[0]),'2026-11-08');assert.equal(horaDe(lista[0]),'11:30');assert.equal(fechaDe(lista[2]),'2026-11-01');assert.equal(fechaDe(lista[3]),null);
 // 02:10 UTC del 25-10 = 23:10 del 24-10 en Chile (verano, UTC-3)
 assert.equal(fechaDe(lista[4]),'2026-10-24');assert.equal(horaDe({fecha_hora:'2026-11-08T14:00:00Z'}),'11:00');
 assert.equal(fechaDe({fecha_hora:'basura'}),null);assert.equal(fechaDe({fecha_hora:null,fecha:''}),null);});
test('selector por fecha: agrupa por día ascendente, ordena por hora y deja «Sin fecha» al final',()=>{
 const g=agruparPorFecha(lista);assert.deepEqual(g.map(x=>x.fecha),['2026-10-24','2026-11-01','2026-11-08',null]);
 assert.deepEqual(g[2].partidos.map(p=>p.id),[1,3]);assert.deepEqual(g[3].partidos.map(p=>p.id),[9]);});
test('selector por fecha: día por defecto = hoy, si no el último con partidos, si no el próximo',()=>{
 const g=agruparPorFecha(lista);assert.equal(diaPorDefecto(g,'2026-11-08'),'2026-11-08');assert.equal(diaPorDefecto(g,'2026-11-10'),'2026-11-08');
 assert.equal(diaPorDefecto(g,'2026-11-05'),'2026-11-01');assert.equal(diaPorDefecto(g,'2026-01-01'),'2026-10-24');
 assert.equal(diaPorDefecto(agruparPorFecha([lista[3]]),'2026-11-10'),SIN_FECHA);assert.equal(diaPorDefecto([],'2026-11-10'),null);});
test('selector por fecha: filtro por equipo sin tildes, edición y jornada',()=>{
 assert.deepEqual(filtrarPartidos(lista,'nandues').map(p=>p.id),[7]);assert.deepEqual(filtrarPartidos(lista,'jornada 5').map(p=>p.id),[3,1]);
 assert.equal(filtrarPartidos(lista,'').length,5);assert.equal(filtrarPartidos(lista,'ed 9').length,4);});
test('selector por fecha: calendario del mes empieza en lunes y completa semanas',()=>{
 const c=celdasMes(2026,10);// noviembre 2026: el 1 es domingo
 assert.equal(c.length%7,0);assert.equal(c.findIndex(x=>x.dia===1),6);assert.equal(c.filter(x=>x.fecha).length,30);assert.equal(c.find(x=>x.dia===8).fecha,'2026-11-08');
 assert.equal(textoEstado({estado_partido:'finalizado'}),'Finalizado');assert.equal(textoEstado({transmision_en_vivo:true,estado_partido:'no_jugado'}),'En vivo');});
