import test from 'node:test';import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {once} from 'node:events';
import {registrar,matarTodos,cantidadVivos} from './procesos.mjs';
test('procesos: matarTodos termina los hijos vivos (ffmpeg/Chrome al Salir) y olvida los que ya terminaron',async()=>{
 const largo=registrar(spawn(process.execPath,['-e','setTimeout(()=>{},60000)'],{stdio:'ignore',windowsHide:true}));
 const corto=registrar(spawn(process.execPath,['-e',''],{stdio:'ignore',windowsHide:true}));await once(corto,'exit');
 assert.equal(cantidadVivos(),1,'el que terminó solo se olvida');
 const fin=once(largo,'exit');assert.equal(matarTodos(),1);await fin;assert.notEqual(largo.exitCode===0&&largo.signalCode==null,true,'no terminó por su cuenta');
 assert.equal(cantidadVivos(),0);
});
