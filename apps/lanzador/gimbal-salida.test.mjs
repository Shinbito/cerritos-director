import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import {join} from 'node:path';
import {leerSalida,guardarSalida,usarBle,argsReceptor,indicadorGimbal} from './gimbal-salida.mjs';
test('salida del gimbal: ble por defecto, se guarda, el entorno manda',()=>{
 const d=fs.mkdtempSync(join(os.tmpdir(),'gs-')),f=join(d,'gimbal-salida.json');
 assert.equal(leerSalida(f),'ble');guardarSalida(f,'iphone');assert.equal(leerSalida(f),'iphone');
 assert.equal(leerSalida(f,{CERRITOS_GIMBAL_SALIDA:'ble'}),'ble');assert.throws(()=>guardarSalida(f,'wifi'));
 fs.writeFileSync(f,'{malo');assert.equal(leerSalida(f),'ble');fs.rmSync(d,{recursive:true,force:true});
});
test('iphone: sin gimbal_ble y solo el receptor del iPhone del gimbal lleva --gimbal',()=>{
 assert.equal(usarBle('ble',true),true);assert.equal(usarBle('iphone',true),false);assert.equal(usarBle('ble',false),false);
 const c={udid:'U1',puerto:8090,gimbal:true},o={udid:'U2',puerto:8091,gimbal:false};
 assert.deepEqual(argsReceptor('r.py',c,'iphone').slice(-1),['--gimbal']);
 assert.ok(!argsReceptor('r.py',o,'iphone').includes('--gimbal'));assert.ok(!argsReceptor('r.py',c,'ble').includes('--gimbal'));
});
test('indicador: conectado con latencia, detenido, sin receptor',()=>{
 assert.equal(indicadorGimbal('iphone',{conectado:true,latencia_ms:17.6}).texto,'Gimbal vía iPhone: conectado · latencia 18 ms');
 assert.equal(indicadorGimbal('iphone',{conectado:true,detenido:true}).texto,'Gimbal vía iPhone: DETENIDO');
 assert.match(indicadorGimbal('iphone',null).texto,/sin receptor/);
 assert.match(indicadorGimbal('iphone',{conectado:false,bluetooth:'iPhone: buscando'}).texto,/buscando/);
 assert.equal(indicadorGimbal('ble',{listo:true,bluetooth:'conectado',gimbal:'M0X-1'}).conectado,true);
});
