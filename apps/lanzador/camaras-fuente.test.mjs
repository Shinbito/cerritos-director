import {resolve} from 'node:path';
// Pruebas de la elección de fuente de cámaras iPhone (app por USB / cámara nativa del Mac).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {join} from 'node:path';
import {leerFuente,guardarFuente,usaApp,usaNativa,rutaCamaraNativa,parsearNativas,argsNativa,indicadorFuente} from './camaras-fuente.mjs';

const tmp=()=>join(fs.mkdtempSync(join(os.tmpdir(),'fuente-')),'f.json');

test('por defecto usa la app; fuera del Mac siempre la app',()=>{
 const a=tmp();
 assert.equal(leerFuente(a,{},'darwin'),'app');
 guardarFuente(a,'nativa','darwin');
 assert.equal(leerFuente(a,{},'darwin'),'nativa');
 assert.equal(leerFuente(a,{},'win32'),'app');
 assert.equal(leerFuente(a,{CERRITOS_CAMARAS:'ambas'},'darwin'),'ambas');
 assert.equal(leerFuente(a,{CERRITOS_CAMARAS:'otra'},'darwin'),'nativa');
 fs.writeFileSync(a,'roto');assert.equal(leerFuente(a,{},'darwin'),'app');
});
test('guardar rechaza fuentes desconocidas y la nativa fuera del Mac',()=>{
 const a=tmp();
 assert.throws(()=>guardarFuente(a,'x','darwin'));
 assert.throws(()=>guardarFuente(a,'nativa','win32'));
 assert.equal(guardarFuente(a,'app','win32'),'app');
});
test('qué lista usa cada fuente',()=>{
 assert.deepEqual(['app','nativa','ambas'].map(f=>[usaApp(f),usaNativa(f,'darwin')]),[[true,false],[false,true],[true,true]]);
 assert.equal(usaNativa('nativa','linux'),false);
});
test('ruta del puente: compilado en el repo o empaquetado',()=>{
 assert.match(rutaCamaraNativa('/x',r=>/build[\\/]camara-nativa$/.test(r)),/build[\\/]camara-nativa$/);
 assert.equal(rutaCamaraNativa('/x',r=>r===resolve('/x/camara-nativa/camara-nativa')),resolve('/x/camara-nativa/camara-nativa'));
 assert.equal(rutaCamaraNativa('/x',()=>false),null);
});
test('lee la lista del puente y arma sus argumentos',()=>{
 const l=parsearNativas('271C133C-A81A-4D2B-8F18-BFD400000001 Cámara de iPhone de Ana\nbasura\n\n');
 assert.deepEqual(l,[{udid:'271C133C-A81A-4D2B-8F18-BFD400000001',nombre:'Cámara de iPhone de Ana',nativa:true}]);
 assert.deepEqual(argsNativa({udid:'A',puerto:8091}),['--id','A','--puerto','8091']);
 assert.deepEqual(argsNativa({udid:'A',puerto:8091},60),['--id','A','--puerto','8091','--fps','60']);
});
test('indicador para la cabina',()=>{
 assert.equal(indicadorFuente('nativa',{plataforma:'win32'}).mac,false);
 const i=indicadorFuente('ambas',{puente:'/p',nativas:1,app:2,plataforma:'darwin'});
 assert.equal(i.texto,'Cámaras iPhone: 2 por la app · 1 nativa');assert.equal(i.disponible,true);
 assert.match(indicadorFuente('nativa',{puente:null,plataforma:'darwin'}).texto,/sin compilar/);
});
