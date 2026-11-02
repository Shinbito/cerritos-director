// Usa una instancia aislada, sin dispositivos, en un puerto distinto al del operador.
import assert from 'node:assert/strict';import fs from 'node:fs';import {resolve} from 'node:path';import {createHash} from 'node:crypto';
const base=process.env.CERRITOS_QA_URL||'http://127.0.0.1:8199';if(new URL(base).hostname!=='127.0.0.1'||new URL(base).port==='8099')throw Error('Usa el puerto aislado de prueba.');
const evidencia={fecha:new Date().toISOString(),base,rutas:[]};
async function api(ruta,datos){const r=await fetch(base+ruta,datos===undefined?{}:{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/json'},body:JSON.stringify(datos)});const d=await r.json();assert.ok(r.ok,d.error);return d;}
for(const ruta of ['/','/planilla-sitio.css','/planilla-panel.css','/completo-vista.mjs']){const r=await fetch(base+ruta);assert.ok(r.ok);evidencia.rutas.push({ruta,status:r.status,tipo:r.headers.get('content-type')});}
await api('/liga/login',{email:'qa@ejemplo.cl',clave:'simulada'});let pl=await api('/liga/planilla');const fixture=pl.partido.fixture_id;
await api('/liga/estado',{estado:'corriendo'});await new Promise(r=>setTimeout(r,2200));await api('/liga/estado',{estado:'entretiempo'});await new Promise(r=>setTimeout(r,2200));const estado=await api('/estado');assert.equal(estado.grabacion.deseado,false);assert.equal(estado.grabacion.motivo,'PAUSADO - ENTRETIEMPO');evidencia.entretiempo=estado.grabacion;
const bytes=Buffer.from('transferencia HTTP sintetica'),sha256=createHash('sha256').update(bytes).digest('hex');const a=await api('/partido-completo/anuncio',{fixture,periodo:1,camara:'iPhone 1',bytes:bytes.length,sha256,nombre:'prueba.mov'});
if(!a.completo){const r=await fetch(base+`/partido-completo/bloque?id=${a.id}&offset=0`,{method:'POST',headers:{'X-Cerritos':'1'},body:bytes});assert.equal(r.status,200);}
const confirmacion=await api('/partido-completo/confirmar',{id:a.id});assert.equal(confirmacion.verificado,true);evidencia.transferencia=confirmacion;
const no=await fetch(base+'/partido-completo/accion',{method:'POST',body:'{}'});assert.equal(no.status,403);evidencia.sinCabecera=no.status;
await api('/liga/reset',{fixture_id:fixture});await api('/liga/logout',{});
fs.writeFileSync(resolve('tareas/VALIDACION_HTTP_DIRECTOR6.json'),JSON.stringify(evidencia,null,2)+'\n');console.log('HTTP Director 6: módulos, pausa, recepción y protección verificados.');
