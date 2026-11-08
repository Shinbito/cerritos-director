// Pruebas de las reglas de Cerritos Cámara (sin red ni hardware): node tests.mjs
import assert from 'node:assert/strict';
import {AJUSTES_DEFECTO,validarAjustes,decidir,aplicarInversion,resumenGimbal,zonaSuave,permitido,SEGURO_S,MANUAL_GANA_S,
 curvaMando,corregirMando,ejesMando,acercar,ordenPrueba,stick,escalaDistinta,ESCALA_PROBADA} from './control.mjs';
let n=0;const prueba=(t,f)=>{f();n++;console.log('ok -',t);};
const aj=o=>validarAjustes(o);
const hex=({x,y})=>{const cs=((0x06^0x01^x^y)+x)&0xff;return Buffer.from([1,9,6,0x48,6,1,x,y,cs]).toString('hex');};

prueba('por defecto: modo Suave, salida vía iPhone, Nano 2.0 y escala probada 24/18',()=>{
 assert.equal(AJUSTES_DEFECTO.modo,'suave');assert.equal(AJUSTES_DEFECTO.salida,'iphone');assert.equal(AJUSTES_DEFECTO.detector,'nano2');
 assert.deepEqual([AJUSTES_DEFECTO.escalaPan,AJUSTES_DEFECTO.escalaTilt],[24,18]);
 assert.deepEqual([AJUSTES_DEFECTO.invertirPanMando,AJUSTES_DEFECTO.invertirTiltMando],[true,true]);});
prueba('ajustes fuera de rango se limitan y lo desconocido se ignora',()=>{
 const a=aj({maxPan:5,maxTilt:0,zona:0,modo:'turbo',salida:'wifi',invertirPan:'true',gimbalNombre:'<script>',udid:'a b',escalaPan:500,escalaTilt:0,detector:'yolo',x:1});
 assert.equal(a.maxPan,1);assert.equal(a.maxTilt,0.1);assert.equal(a.zona,0.15);assert.equal(a.modo,'suave');assert.equal(a.salida,'iphone');
 assert.equal(a.invertirPan,true);assert.equal(a.gimbalNombre,'M0X');assert.equal(a.udid,'');assert.equal(a.escalaPan,100);assert.equal(a.escalaTilt,1);
 assert.equal(a.detector,'nano2');assert.equal('x' in a,false);});
prueba('ajustes viejos (velMax, velManual) pasan a velocidad máxima de giro y arriba/abajo',()=>{
 const a=validarAjustes({},{velMax:.4,velManual:.5,modo:'manual'});assert.deepEqual([a.maxPan,a.maxTilt],[.4,.4]);
 assert.equal('velMax' in a,false);assert.equal('velManual' in a,false);assert.equal(a.modo,'manual');
 assert.equal(validarAjustes({detector:'medium'}).detector,'medium');});
prueba('PARAR manda quieto en cualquier modo, aunque se use el manual',()=>{for(const modo of ['suave','preciso','manual','reposo'])
 assert.deepEqual(decidir({ajustes:aj({modo}),parado:true,ahora:10,edadCuadro:0.01,auto:{pan:1,tilt:1},manual:{pan:1,tilt:1,t:10,tMueve:10}}),{pan:0,tilt:0,control:'parado'});});
prueba('Reposo: quieto aunque haya pelota',()=>{const o=decidir({ajustes:aj({modo:'reposo'}),ahora:1,edadCuadro:0,auto:{pan:.8,tilt:0}});assert.equal(o.pan,0);assert.equal(o.control,'reposo');});
prueba('Suave/Preciso siguen al seguidor con imagen fresca',()=>{const o=decidir({ajustes:aj({modo:'preciso'}),ahora:1,edadCuadro:0.05,auto:{pan:.4,tilt:-.2}});assert.deepEqual([o.pan,o.tilt],[.4,-.2]);});
prueba(`sin imagen más de ${SEGURO_S*1000} ms: frena`,()=>{
 for(const e of [0.301,1,null])assert.equal(decidir({ajustes:aj({modo:'suave'}),ahora:1,edadCuadro:e,auto:{pan:.5,tilt:.5}}).pan,0);
 assert.equal(decidir({ajustes:aj({modo:'suave'}),ahora:1,edadCuadro:0.29,auto:{pan:.5,tilt:.5}}).pan,.5);});
prueba('velocidad máxima de giro y arriba/abajo limitan automático y manual (límite, no escala)',()=>{
 assert.equal(decidir({ajustes:aj({modo:'suave',maxPan:.3}),ahora:1,edadCuadro:0,auto:{pan:-1,tilt:.1}}).pan,-.3);
 assert.equal(decidir({ajustes:aj({modo:'suave',maxPan:.3}),ahora:1,edadCuadro:0,auto:{pan:-.2,tilt:.1}}).pan,-.2);
 assert.equal(decidir({ajustes:aj({modo:'manual',maxTilt:.5}),ahora:1,manual:{pan:1,tilt:-1,t:1,tMueve:1}}).tilt,-.5);});
prueba('Manual: se mueve solo mientras llegan órdenes (0,3 s) y no necesita imagen',()=>{
 const a=aj({modo:'manual'});assert.equal(decidir({ajustes:a,ahora:5.2,edadCuadro:null,manual:{pan:.6,tilt:0,t:5,tMueve:5}}).pan,.6);
 assert.equal(decidir({ajustes:a,ahora:5.31,edadCuadro:0,manual:{pan:.6,tilt:0,t:5,tMueve:5}}).pan,0);
 assert.equal(decidir({ajustes:a,ahora:5,edadCuadro:0,auto:{pan:1,tilt:1}}).pan,0);
 assert.equal(decidir({ajustes:a,ahora:5.05,edadCuadro:0,manual:{pan:0,tilt:0,t:5,tMueve:4.9}}).pan,0);});
prueba(`el manual gana en Suave y el autónomo vuelve ${MANUAL_GANA_S} s después de soltar`,()=>{
 const a=aj({modo:'suave'}),auto={pan:.7,tilt:0};
 assert.equal(decidir({ajustes:a,ahora:10,edadCuadro:0,auto,manual:{pan:-.5,tilt:0,t:10,tMueve:10}}).pan,-.5);
 const o=decidir({ajustes:a,ahora:11,edadCuadro:0,auto,manual:{pan:0,tilt:0,t:10.1,tMueve:10}});
 assert.equal(o.pan,0);assert.match(o.control,/vuelve en 1 s/);
 assert.equal(decidir({ajustes:a,ahora:12.01,edadCuadro:0,auto,manual:{pan:0,tilt:0,t:10.1,tMueve:10}}).pan,.7);});
prueba('Invertir PAN/TILT del autónomo: solo el autónomo, no el manual',()=>{
 const a=aj({invertirPan:true});
 assert.deepEqual(aplicarInversion({pan:.5,tilt:-.25,control:'suave'},a),{pan:-.5,tilt:-.25});
 assert.deepEqual(aplicarInversion({pan:.5,tilt:-.25,control:'manual'},a),{pan:.5,tilt:-.25});
 assert.deepEqual(aplicarInversion({pan:.5,tilt:-.25,control:'preciso'},aj({invertirTilt:true})),{pan:.5,tilt:.25});
 assert.deepEqual(aplicarInversion({pan:0,tilt:0,control:'suave'},aj({invertirPan:true,invertirTilt:true})),{pan:0,tilt:0});});
prueba('curva del mando físico (TOKQI): zona muerta 5 % y cuadrado',()=>{
 assert.equal(curvaMando(.05),0);assert.equal(curvaMando(-.04),0);assert.equal(curvaMando(1),1);assert.equal(curvaMando(-1),-1);
 assert.ok(Math.abs(curvaMando(.525)-.25)<1e-9);assert.equal(curvaMando(3),1);assert.equal(curvaMando(NaN),0);});
prueba('ajustes del mando: por defecto invierte los dos ejes; intercambiar',()=>{
 assert.deepEqual(corregirMando(.3,-.2,aj({})),{pan:-.3,tilt:.2});
 assert.deepEqual(corregirMando(.3,-.2,aj({intercambiarMando:true,invertirPanMando:false,invertirTiltMando:false})),{pan:-.2,tilt:.3});});
prueba('palancas del mando (Gamepad API): izquierda, derecha separada y cruceta',()=>{
 assert.deepEqual(ejesMando([.5,-.4,0,.9],[],false),{x:.5,y:.4});
 assert.deepEqual(ejesMando([.5,-.4,0,-.9],[],true),{x:.5,y:.9});
 const cruz=[];cruz[15]={pressed:true};cruz[12]={pressed:true};assert.deepEqual(ejesMando([0,0],cruz),{x:1,y:1});});
prueba('movimiento suave: acelera y frena por pasos',()=>{
 let v=0;for(let i=0;i<40;i++)v=acercar(v,1);assert.equal(v,1);
 assert.equal(acercar(0,1),.052);assert.equal(acercar(1,0),.895);assert.equal(acercar(.05,0),0);});
prueba('Probar PAN/TILT: 138 con la escala vigente',()=>{
 for(const e of [10,18,24,25,40,48,50,100])assert.equal(stick(ordenPrueba(e),0,e,e).x,138,'escala '+e);
 assert.equal(stick(ordenPrueba(5),0,5,5).x,133);});
prueba('bytes del stick = vectores de Cerritos Cámara (pruebas_gimbal.swift)',()=>{
 assert.equal(hex(stick(0,0)),'010906480601808087');assert.equal(hex(stick(1,0)),'0109064806019880b7');
 assert.equal(hex(stick(.5,-.25)),'0109064806018c7c83');assert.equal(hex(stick(1,0,48,36)),'010906480601b080e7');
 assert.deepEqual(stick(-1,1),{x:104,y:146});assert.deepEqual(stick(5,0),stick(1,0));
 assert.deepEqual(ESCALA_PROBADA,{pan:24,tilt:18});});
prueba('zona central del Suave',()=>{assert.deepEqual(zonaSuave(.5),{zonaAncho:.5,zonaAlto:.45});});
prueba('estado del puente: iPhone y Bluetooth del PC',()=>{
 const i=resumenGimbal({salida:'iphone',conectado:true,latencia_ms:4.2,latencia_p95_ms:9,bluetooth:'conectado via iPhone',gimbal:'M0X-1',escala_pedida:[24,18],escala_pan:24,escala_tilt:18},'iphone');
 assert.equal(i.conectado,true);assert.equal(i.latencia_ms,4.2);assert.equal(i.nombre,'M0X-1');assert.deepEqual(i.escala,[24,18]);assert.deepEqual(i.escala_iphone,[24,18]);
 const b=resumenGimbal({salida:'ble',listo:false,bluetooth:'buscando gimbal',encontrados:[{direccion:'AA',nombre:'M0X-1'}],gatt:[{servicio:'FFE0',uuid:'FFE2',propiedades:'Read, Notify'}],lectura_pan:-240,escala:[30,18]},'ble');
 assert.equal(b.conectado,false);assert.equal(b.latencia_ms,null);assert.equal(b.encontrados.length,1);assert.equal(b.gatt[0].uuid,'FFE2');assert.equal(b.lectura_pan,-240);
 assert.equal(escalaDistinta(b,aj({})),true);assert.equal(escalaDistinta(i,aj({})),false);assert.equal(escalaDistinta(resumenGimbal(null,'ble'),aj({})),true);
 assert.equal(resumenGimbal(null,'iphone').responde,false);});
prueba('órdenes solo con X-Cerritos: 1',()=>{assert.equal(permitido({'x-cerritos':'1'}),true);assert.equal(permitido({}),false);});
console.log(`${n} pruebas ok`);
