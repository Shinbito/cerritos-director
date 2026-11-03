import test from 'node:test';import assert from 'node:assert/strict';import {Liga} from './liga.mjs';
// La lista del fixture del Director debe traer tambien los partidos ya jugados (ruta de la etapa 7),
// y caer a la jornada actual si el servidor aun no tiene esa ruta.
const sesion={access_token:'a',refresh_token:'r',expires_in:3600,usuario:{email:'qa@ejemplo.cl',admin:true,puede_planillar:true}};
async function liga(responder){const pedidas=[];const l=new Liga({mock:false,fetchFn:async url=>{pedidas.push(new URL(url).pathname+new URL(url).search);return url.endsWith('/login')?Response.json(sesion):responder(new URL(url));}});await l.login('qa@ejemplo.cl','clave-de-prueba-123');return {l,pedidas};}
test('fixture: usa analisis/partidos (incluye partidos ya jugados)',async()=>{
 const {l,pedidas}=await liga(u=>u.pathname.endsWith('/analisis/partidos')?Response.json({partidos:[{id:811,equipo_local:'Cuervos CSD',equipo_visitante:'Tres Leches FC',estado_partido:'finalizado'}]}):Response.json({error:'x'},{status:500}));
 const lista=await l.partidos({pruebas:true});
 assert.equal(lista[0].id,811);assert.ok(pedidas.some(p=>p==='/api/app/analisis/partidos?pruebas=1'));assert.ok(!pedidas.some(p=>p.includes('partidos-hoy')));
});
test('fixture: sin la ruta nueva (404) cae a partidos-hoy',async()=>{
 const {l}=await liga(u=>u.pathname.endsWith('/analisis/partidos')?Response.json({error:'no_existe'},{status:404}):Response.json([{id:900,equipo_local:'A',equipo_visitante:'B'}]));
 assert.equal((await l.partidos())[0].id,900);
});
test('fixture: un error real del servidor no se esconde',async()=>{
 const {l}=await liga(()=>Response.json({error:'caido'},{status:500}));
 await assert.rejects(l.partidos(),/caido|500/);
});
