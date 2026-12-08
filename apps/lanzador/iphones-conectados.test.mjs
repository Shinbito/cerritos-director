import test from 'node:test';import assert from 'node:assert/strict';import {resolverIphones} from './iphones-conectados.mjs';
const modos=(m={})=>({de:(k,d)=>m[k]||d}),U='00008101-AAAA',P={udid:'PANT-1',nombre:'Pantalla de iPhone de Ana',nativa:true},C={udid:'CONT-1',nombre:'iPhone de Ana',nativa:true},nombres={[U]:'iPhone de Ana'};
const usando=r=>r.filas.find(f=>f.clave===U)?.usando;
test('automático: la pantalla que macOS deja de listar no hace ir y volver a la app',()=>{const previas={};
 const ver=(nativas,appAbierta={})=>resolverIphones({usb:[U],nombres,nativas,modos:modos(),appAbierta,previas});
 for(const n of [[P],[],[],[P],[],[P]]){const r=ver(n);assert.equal(usando(r),'nativa');assert.deepEqual(r.usar,{app:[],nativas:[P]});}
 assert.deepEqual(ver([P,C]).usar.nativas,[P],'no cambia de cámara a mitad');
 assert.equal(usando(ver([],{[U]:true})),'app','con la app abierta se pasa a la app');
 assert.equal(usando(ver([])),'app','y no recuerda la pantalla anterior');});
test('al desconectar el cable se olvida; sin nativa usa la app; lo elegido a mano manda',()=>{const previas={};
 resolverIphones({usb:[U],nombres,nativas:[P],modos:modos(),previas});assert.ok(previas[U]);
 resolverIphones({usb:[],nombres,nativas:[],modos:modos(),previas});assert.deepEqual(previas,{});
 assert.equal(usando(resolverIphones({usb:[U],nombres,nativas:[],modos:modos(),previas})),'app');
 assert.equal(usando(resolverIphones({usb:[U],nombres,nativas:[P],modos:modos({[U]:'no'}),previas})),null);
});
test('cámara nativa elegida a mano: tampoco se suelta cuando macOS deja de listarla',()=>{const previas={},m=modos({[U]:'nativa'});
 const ver=nativas=>resolverIphones({usb:[U],nombres,nativas,modos:m,appAbierta:{[U]:true},previas});
 assert.equal(usando(ver([])),null,'todavía no apareció');
 for(const n of [[P],[],[],[P],[]]){const r=ver(n);assert.equal(usando(r),'nativa');assert.deepEqual(r.usar,{app:[],nativas:[P]});}});
