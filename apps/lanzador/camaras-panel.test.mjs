// Textos de la pestaña Cámaras.
import test from 'node:test';
import assert from 'node:assert/strict';
import {estadoCamara,tipoCamara} from './camaras-panel.mjs';
test('estado de cada cámara',()=>{
 assert.equal(estadoCamara({conectado:false},null),'Desconectada');
 assert.equal(estadoCamara({conectado:true},{conectado:false}),'Conectada al Mac, sin imagen todavía');
 assert.equal(estadoCamara({},{conectado:true,ancho:1920,alto:1080,fps:60,grabando:true,nativa:true}),'Con imagen · 1920×1080 · 60 fps · ● grabando en el Mac');
 assert.equal(estadoCamara({},{conectado:true,fps:30}),'Con imagen · 30 fps');
});
test('tipo de cámara',()=>{assert.match(tipoCamara({nativa:true}),/nativa/);assert.match(tipoCamara({}),/App Cerritos/);});

test('cámara ignorada: texto de la tarjeta',async()=>{
 const {estadoCamara}=await import('./camaras-panel.mjs');
 assert.match(estadoCamara({conectado:true},{conectado:true,fps:30},true),/Ignorada/);
 assert.doesNotMatch(estadoCamara({conectado:true},{conectado:true,fps:30}),/Ignorada/);
});
