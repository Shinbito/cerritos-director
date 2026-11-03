import fs from 'node:fs';import assert from 'node:assert/strict';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:18399';if(new URL(base).hostname!=='127.0.0.1'||new URL(base).port==='8099')throw Error('Usa una instancia aislada.');
const evidencia={fecha:new Date().toISOString(),base,rutas:[]};
for(const ruta of ['/','/director.mjs','/completo-vista.mjs','/importacion-vista.mjs','/partes-modelo.mjs','/editor-clips.mjs','/clips-vista.mjs','/director.css']){const r=await fetch(base+ruta);assert.equal(r.status,200);const texto=await r.text();assert.ok(texto.length>10);if(ruta==='/')for(const id of ['panelVivo','panelYoutube','panelHighlight'])assert.ok(texto.includes('id="'+id+'"'));evidencia.rutas.push({ruta,status:r.status,tipo:r.headers.get('content-type')});}
const api=async(ruta,d)=>{const r=await fetch(base+ruta,d===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(d)});const json=await r.json();assert.equal(r.status,200,json.error);return json;};
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});const pl=await api('/liga/planilla'),id=pl.partido.fixture_id;
const elegido=await api('/partido-completo/elegir',{fixture_id:id,fecha:'2026-11-01'});assert.equal(elegido.partido.equipo_local,pl.partido.equipo_local);assert.equal(elegido.partido.fecha,'2026-11-01');
const antes=await api('/liga/planilla');await api('/partido-completo/config',{resumenSegundos:0,automatico:false});const despues=await api('/liga/planilla');assert.deepEqual(despues.partido,antes.partido);evidencia.fixture=eligidoSeguro(elegido);
const a=await api('/partido-completo/importar',{fixture_id:id,nombre:'IMG_QA.MOV',modificado:1,bytes:8,camara:'iPhone importado',periodo:1,segmento:1,ultimo_del_periodo:true});
const r=await fetch(base+`/partido-completo/bloque?fixture=${id}&id=${a.id}&offset=0`,{method:'POST',headers:{'X-Cerritos':'1'},body:Buffer.from('original')});assert.equal(r.status,200);assert.equal((await r.json()).offset,8);evidencia.bloque={offset:8};
// El medio es texto: no se confirma como video ni se llama a FFmpeg en este smoke HTTP.
const mal=await fetch(base+'/partido-completo/config',{method:'POST',headers:{'X-Cerritos':'1'},body:JSON.stringify({fixture_id:'otro',resumenSegundos:2})});assert.equal(mal.status,400);
assert.equal((await fetch(base+'/partido-completo/importar',{method:'POST',body:'{}'})).status,403);assert.equal((await fetch(base+'/grabacion/orden',{method:'POST',headers:{'X-Cerritos':'1'},body:'{}'})).status,409);
await api('/liga/logout',{});fs.writeFileSync('tareas/VALIDACION_HTTP_DIRECTOR8.json',JSON.stringify(evidencia,null,2));console.log('HTTP Director 8: pestañas, módulos, fixture independiente, copia por bloques y protecciones correctos.');
function eligidoSeguro(j){return {id:j.fixture_id,equipo_local:j.partido.equipo_local,equipo_visitante:j.partido.equipo_visitante,fecha:j.partido.fecha};}
