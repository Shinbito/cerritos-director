import test from 'node:test';import assert from 'node:assert/strict';
import {normalizarSeguimiento,camaraSeguimiento,demoSeguimiento,geometriaFlecha,dibujarSeguimiento} from './seguimiento.mjs';
import {opciones} from './opciones.mjs';
test('seguimiento acepta contrato nuevo y orden real del panel anterior',()=>{
 const nuevo=normalizarSeguimiento({director:{gimbal:{pan:.6,tilt:-.4,estado:'pelota_perdida',objetivo:{x:.3,y:.4},prediccion:{x:.7,y:.5},camara:'central'}}});
 assert.equal(nuevo.estado,'PELOTA PERDIDA');assert.equal(nuevo.pan,.6);assert.equal(nuevo.prediccion.x,.7);assert.ok(camaraSeguimiento({id:'central'},null,1,nuevo));
 const viejo=normalizarSeguimiento({gimbal:{pan:.8,tilt:.7,orden:{pan:0,tilt:0},control:'quieto',kind:'ball'}});assert.equal(viejo.pan,0);assert.equal(viejo.estado,'QUIETO');
 assert.equal(normalizarSeguimiento({director:{gimbal:{pan:.3,tilt:0,estado:'camara_fija'}}}).estado,'CÁMARA FIJA');
 assert.equal(normalizarSeguimiento().estado,'SIN DATOS');assert.equal(normalizarSeguimiento({gimbal:{pan:.8,enviado_ms:100}},2000).pan,0);
});
test('flecha indica dirección e intensidad y demo muestra los cuatro estados',()=>{
 const a=geometriaFlecha(1,-.5,640,360),b=geometriaFlecha(.2,-.1,640,360);assert.ok(a.dx>0&&a.dy<0);assert.ok(Math.hypot(a.dx,a.dy)>Math.hypot(b.dx,b.dy));assert.equal(geometriaFlecha(0,0,640,360).dx,0);
 const estados=[0,4000,8000,12000].map(t=>normalizarSeguimiento(demoSeguimiento(t)).estado);assert.deepEqual(estados,['SIGUIENDO','PELOTA PERDIDA','BUSCANDO · GRAN ANGULAR','QUIETO']);
 const textos=[],x=new Proxy({fillText:t=>textos.push(t)},{get:(o,k)=>o[k]||(()=>{})});dibujarSeguimiento(x,normalizarSeguimiento(demoSeguimiento(0)),{w:640,h:360});assert.ok(textos.some(t=>t.includes('DEMO')));assert.ok(textos.includes('Predicción'));
});
test('puertos alternos y modo sin dispositivos usan buffer independiente',()=>{
 assert.deepEqual(opciones([] ,{}),{puerto:8099,sinDispositivos:false,buffer:'cerritos-var'});
 const o=opciones(['--puerto','8199','--sin-dispositivos'],{});assert.equal(o.puerto,8199);assert.notEqual(o.buffer,'cerritos-var');assert.equal(opciones([],{CERRITOS_PUERTO:'8200'}).puerto,8200);
 for(const p of ['NaN','0','8099.5','65536'])assert.throws(()=>opciones(['--puerto',p],{}));
});
