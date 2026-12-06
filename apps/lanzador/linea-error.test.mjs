import test from 'node:test';
import assert from 'node:assert/strict';
import {lineaError} from './linea-error.mjs';
test('toma el mensaje y no la línea del stack con la ruta de la app',()=>{
 const err=`file:///Users/x/Cerritos.app/Contents/Resources/apps/gimbal-director/live/detector.mjs:41
 if(!nombres)throw Error('Falta clases.json junto al modelo');
                ^

Error: Falta clases.json junto al modelo (o clases.balon y clases.personas en config.json)
    at clasesDe (file:///Users/x/Cerritos.app/Contents/Resources/apps/gimbal-director/live/detector.mjs:41:17)
    at file:///Users/x/Cerritos.app/Contents/Resources/apps/gimbal-director/live/main.mjs:42:17

Node.js v22.11.0`;
 assert.equal(lineaError(err),'Error: Falta clases.json junto al modelo (o clases.balon y clases.personas en config.json)');
});
test('sin palabras clave, la última línea con texto',()=>{assert.equal(lineaError('uno\ndos\n'),'dos');assert.equal(lineaError(''),'');});
