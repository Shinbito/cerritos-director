// 16-11: el resumen (entretiempo/final) usa los GOLES de la planilla del proyecto (correcciones del editor), no los del sitio.
import test from 'node:test';import assert from 'node:assert/strict';
import {EditorLinea} from './linea-editor.mjs';
test('resumen: goles del proyecto sobre los datos del sitio',async()=>{
 const partido={fixture_id:900,equipo_local:'Pulpos FC',equipo_visitante:'Paltas FC'};
 const planilla={equipos:{local:{jugadores:[{id:1,nombre:'Ana'}]},visita:{jugadores:[]}},goles:[{id:3051,equipo:'local',lado:'local',jugador_id:1,minuto:5,segundo:6,periodo:1,en_contra:false}]};
 const j={d:{partido,planilla},b:{dir:'.'}};
 const completos={planillaDe:async x=>x.d.planilla,guardar:()=>{}};
 const sitio={ok:true,local:'Pulpos FC',visitante:'Paltas FC',local_corto:'PUL',tarjetas:[{jugador:'X'}],goles:[{id:3051,minuto:5,segundo:10,periodo:1,jugador:'Ana'}]};
 const ed=new EditorLinea({completos,obsFn:async()=>sitio});
 const {datos}=await ed.datosResumen(j);
 assert.equal(datos.goles.length,1);assert.deepEqual([datos.goles[0].minuto,datos.goles[0].segundo],[5,6],'minuto corregido del proyecto');
 assert.equal(datos.local_corto,'PUL','lo demás sigue saliendo del sitio');assert.equal(datos.tarjetas.length,1);
 ed.cerrar?.();
});
