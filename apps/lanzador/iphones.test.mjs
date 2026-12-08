import '../seguridad-pruebas.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {Iphones} from './iphones.mjs';
function equipo({confirma=true}={}){const estados=new Map([[8090,false],[8091,false]]),ordenes=[];const i=new Iphones(()=>[...estados.keys()],{intentos:2,esperar:async()=>{},fetchFn:async(url,op)=>{const u=new URL(url),p=+u.port;if(op?.method==='POST'){const grabar=u.pathname==='/grabar';ordenes.push([p,grabar]);if(confirma)estados.set(p,grabar);return {ok:true};}return {ok:true,json:async()=>({conectado:true,grabando:estados.get(p)})};}});return {i,estados,ordenes};}
test('espera estado confirmado y no repite ordenes innecesarias',async()=>{const {i,ordenes}=equipo();await i.aplicar(()=>true);await i.aplicar(()=>true);assert.equal(ordenes.length,2);await i.aplicar(()=>false);assert.equal(ordenes.length,4);});
test('sin confirmacion devuelve error, no finge un corte',async()=>{const {i}=equipo({confirma:false});await assert.rejects(i.aplicar(()=>true),/confirmaron/);});
test('las ordenes individuales persisten y el cambio global de VAR las limpia',async()=>{const {i,estados}=equipo();await i.aplicar(()=>true);await i.aplicar(()=>false,8090);await i.aplicar(()=>true);assert.equal(estados.get(8090),false);assert.equal(estados.get(8091),true);i.individuales.clear();await i.aplicar(()=>false);await i.aplicar(()=>true);assert.ok([...estados.values()].every(Boolean));});
test('una orden pendiente evalua el deseo actual para no grabar despues del corte',async()=>{const {i,estados}=equipo();let q=true;const p=i.aplicar(()=>q);q=false;await p;assert.ok([...estados.values()].every(v=>v===false));});
test('«No grabar en este iPhone»: nunca recibe /grabar, los demás sí, y si estaba grabando se detiene',async()=>{const {i,estados,ordenes}=equipo();i.noGrabar=p=>p===8091;
 await i.aplicar(()=>true);assert.deepEqual([...estados.values()],[true,false]);assert.ok(!ordenes.some(([p,g])=>p===8091&&g));
 await assert.rejects(i.aplicar(()=>true,8091),/No grabar/);assert.equal(estados.get(8091),false);
 estados.set(8091,true);await i.aplicar(()=>true);assert.deepEqual([...estados.values()],[true,false]);});
