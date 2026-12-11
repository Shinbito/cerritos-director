// Alineación y N° de camiseta van a la liga (11-12-2026): mismas tablas que partido-detalle.html del sitio.
import test from 'node:test';import assert from 'node:assert/strict';import {Liga} from './liga.mjs';
const partido={fixture:{id:824,edicion:9,fase:'Liga',etapa:'Jornada 3',estado_partido:'en_vivo'},
 local:{equipo:'Don Héctor FC',fuente:'planilla',plantel:[{id:944,jugador:'erick soto',nombre:'Erick Soto',numero:80,jugo:false},{id:945,jugador:'ana diaz',nombre:'Ana Díaz',numero:null,jugo:true}]},
 visita:{equipo:'Unión la Villa',fuente:'plantilla',plantel:[{id:null,jugador:'luis vera',nombre:'Luis Vera',numero:null,jugo:false}]},
 timer:null,goles:[{id:1,lado:'local',jugador:'ana diaz',nombre:'Ana Díaz',minuto:3,segundo:0,periodo:1}],tarjetas:[],mvp:[]};
const armar=()=>{const llamadas=[];let filas=[{id:944}];const l=new Liga({mock:false,ahora:()=>0,fetchFn:async(u,o)=>{llamadas.push([u,o]);
 const json=/\/login$/.test(u)?{access_token:'acc',refresh_token:'ren',expires_in:3600,usuario:{email:'a@b.cl',admin:true,puede_planillar:true}}:/partido\?fixture_id/.test(u)?structuredClone(partido):/planillas_equipos/.test(u)?filas:null;
 return {ok:true,status:200,json:async()=>json};}});return {l,llamadas,sinFilas:()=>{filas=[];}};};
const rest=(llamadas,tabla)=>llamadas.filter(([u])=>u.includes('/rest/v1/'+tabla)).map(([u,o])=>({q:Object.fromEntries(new URL(u).searchParams),o}));

test('alineación: marcar «jugó» crea la fila de estadísticas como el sitio, sin guardar nada local',async()=>{const {l,llamadas}=armar();await l.login('a@b.cl','x');await l.plantel(824);
 const r=await l.datosLocales({fixture_id:824,accion:'alineacion',jugador_id:'944',jugo:true},{anon:'pub'});assert.deepEqual(r,{ok:true,solo_local:false});
 const [p]=rest(llamadas,'estadisticas_partido_jugador');assert.equal(p.o.method,'POST');assert.equal(p.q.on_conflict,'fixture_id,jugador_normalizado');assert.match(p.o.headers.Prefer,/ignore-duplicates/);
 assert.equal(p.o.headers.Authorization,'Bearer acc');assert.equal(p.o.headers.apikey,'pub');
 assert.deepEqual(JSON.parse(p.o.body),{fixture_id:824,equipo:'Don Héctor FC',jugador_normalizado:'erick soto',jugador_nombre:'Erick Soto'});
 assert.deepEqual(l.extras,{},'en modo real no queda copia local');});

test('alineación: desmarcar borra la fila y los turnos de arquero; con goles no se puede',async()=>{const {l,llamadas}=armar();await l.login('a@b.cl','x');await l.plantel(824);
 await l.datosLocales({fixture_id:824,accion:'alineacion',jugador_id:'944',jugo:false},{anon:'pub'});
 const [e]=rest(llamadas,'estadisticas_partido_jugador'),[t]=rest(llamadas,'portero_turnos');
 for(const x of [e,t]){assert.equal(x.o.method,'DELETE');assert.equal(x.q.fixture_id,'eq.824');assert.equal(x.q.jugador_normalizado,'eq.erick soto');}
 await assert.rejects(l.datosLocales({fixture_id:824,accion:'alineacion',jugador_id:'945',jugo:false},{anon:'pub'}),/goles o tarjetas/);});

test('N° camiseta: va a planillas_equipos.numero_camiseta y exige una sola fila',async()=>{const {l,llamadas,sinFilas}=armar();await l.login('a@b.cl','x');await l.plantel(824);
 await l.datosLocales({fixture_id:824,accion:'numero',jugador_id:'944',numero:10},{anon:'pub'});
 const [p]=rest(llamadas,'planillas_equipos');assert.equal(p.o.method,'PATCH');assert.equal(p.q.id,'eq.944');assert.deepEqual(JSON.parse(p.o.body),{numero_camiseta:10});
 assert.equal((await l.plantel(824)).equipos.local.jugadores.length,2);
 await l.datosLocales({fixture_id:824,accion:'numero',jugador_id:'944',numero:null},{anon:'pub'});assert.deepEqual(JSON.parse(rest(llamadas,'planillas_equipos').at(-1).o.body),{numero_camiseta:null});
 await assert.rejects(l.datosLocales({fixture_id:824,accion:'numero',jugador_id:'944',numero:100},{anon:'pub'}),/inválido/);
 await assert.rejects(l.datosLocales({fixture_id:824,accion:'numero',jugador_id:'luis vera',numero:7},{anon:'pub'}),/planilla de la edición/);
 sinFilas();await assert.rejects(l.datosLocales({fixture_id:824,accion:'numero',jugador_id:'944',numero:9},{anon:'pub'}),/no encontró/);
 await assert.rejects(l.datosLocales({fixture_id:824,accion:'numero',jugador_id:'944',numero:9},{anon:''}),/clave pública/);});

test('simulación: alineación y número siguen locales',async()=>{const l=new Liga({mock:true});await l.login('a@b.cl','x');const f=l.actual.fixture_id;
 assert.deepEqual(await l.datosLocales({fixture_id:f,accion:'numero',jugador_id:'l10',numero:80}),{ok:true,solo_local:false});
 assert.equal((await l.plantel(f)).equipos.local.jugadores.find(j=>j.id==='l10').numero,80);});
