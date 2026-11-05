// Pruebas de las reglas de Cerritos Cámara (sin red ni hardware): node tests.mjs
import assert from 'node:assert/strict';
import {AJUSTES_DEFECTO,validarAjustes,decidir,aplicarInversion,resumenGimbal,zonaSuave,permitido,SEGURO_S} from './control.mjs';
let n=0;const prueba=(t,f)=>{f();n++;console.log('ok -',t);};
const aj=o=>validarAjustes(o);

prueba('por defecto: modo Suave y salida vía iPhone',()=>{assert.equal(AJUSTES_DEFECTO.modo,'suave');assert.equal(AJUSTES_DEFECTO.salida,'iphone');});
prueba('ajustes fuera de rango se limitan y lo desconocido se ignora',()=>{
 const a=aj({velMax:5,zona:0,modo:'turbo',salida:'wifi',invertirPan:'true',gimbalNombre:'<script>',udid:'a b'});
 assert.equal(a.velMax,1);assert.equal(a.zona,0.15);assert.equal(a.modo,'suave');assert.equal(a.salida,'iphone');
 assert.equal(a.invertirPan,true);assert.equal(a.gimbalNombre,'M0X');assert.equal(a.udid,'');});
prueba('PARAR manda quieto en cualquier modo',()=>{for(const modo of ['suave','preciso','manual'])
 assert.deepEqual(decidir({ajustes:aj({modo}),parado:true,ahora:10,edadCuadro:0.01,auto:{pan:1,tilt:1},manual:{pan:1,tilt:1,t:10}}),{pan:0,tilt:0,control:'parado'});});
prueba('Reposo: quieto aunque haya pelota',()=>{const o=decidir({ajustes:aj({modo:'reposo'}),ahora:1,edadCuadro:0,auto:{pan:.8,tilt:0}});assert.equal(o.pan,0);assert.equal(o.control,'reposo');});
prueba('Suave/Preciso siguen al seguidor con imagen fresca',()=>{const o=decidir({ajustes:aj({modo:'preciso'}),ahora:1,edadCuadro:0.05,auto:{pan:.4,tilt:-.2}});assert.deepEqual([o.pan,o.tilt],[.4,-.2]);});
prueba(`sin imagen más de ${SEGURO_S*1000} ms: frena`,()=>{
 for(const e of [0.301,1,null])assert.equal(decidir({ajustes:aj({modo:'suave'}),ahora:1,edadCuadro:e,auto:{pan:.5,tilt:.5}}).pan,0);
 assert.equal(decidir({ajustes:aj({modo:'suave'}),ahora:1,edadCuadro:0.29,auto:{pan:.5,tilt:.5}}).pan,.5);});
prueba('velocidad máxima limita automático y manual',()=>{
 assert.equal(decidir({ajustes:aj({modo:'suave',velMax:.3}),ahora:1,edadCuadro:0,auto:{pan:-1,tilt:.1}}).pan,-.3);
 assert.equal(decidir({ajustes:aj({modo:'manual',velMax:.5}),ahora:1,manual:{pan:1,tilt:-1,t:1}}).tilt,-.5);});
prueba('Manual: se mueve solo mientras llegan órdenes (0,3 s) y no necesita imagen',()=>{
 const a=aj({modo:'manual'});assert.equal(decidir({ajustes:a,ahora:5.2,edadCuadro:null,manual:{pan:.6,tilt:0,t:5}}).pan,.6);
 assert.equal(decidir({ajustes:a,ahora:5.31,edadCuadro:0,manual:{pan:.6,tilt:0,t:5}}).pan,0);
 assert.equal(decidir({ajustes:a,ahora:5,edadCuadro:0,auto:{pan:1,tilt:1}}).pan,0);});
prueba('invertir ejes solo cambia lo que sale al gimbal',()=>{
 assert.deepEqual(aplicarInversion({pan:.5,tilt:-.25},aj({invertirPan:true})),{pan:-.5,tilt:-.25});
 assert.deepEqual(aplicarInversion({pan:.5,tilt:-.25},aj({invertirTilt:true})),{pan:.5,tilt:.25});
 assert.deepEqual(aplicarInversion({pan:0,tilt:0},aj({invertirPan:true,invertirTilt:true})),{pan:0,tilt:0});});
prueba('zona central del Suave',()=>{assert.deepEqual(zonaSuave(.5),{zonaAncho:.5,zonaAlto:.45});});
prueba('estado del puente: iPhone y Bluetooth del PC',()=>{
 const i=resumenGimbal({salida:'iphone',conectado:true,latencia_ms:4.2,latencia_p95_ms:9,bluetooth:'conectado via iPhone',gimbal:'M0X-1'},'iphone');
 assert.equal(i.conectado,true);assert.equal(i.latencia_ms,4.2);assert.equal(i.nombre,'M0X-1');
 const b=resumenGimbal({salida:'ble',listo:false,bluetooth:'buscando gimbal'},'ble');assert.equal(b.conectado,false);assert.equal(b.latencia_ms,null);
 assert.equal(resumenGimbal(null,'iphone').responde,false);});
prueba('órdenes solo con X-Cerritos: 1',()=>{assert.equal(permitido({'x-cerritos':'1'}),true);assert.equal(permitido({}),false);});
console.log(`${n} pruebas ok`);
