import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import {resolve} from 'node:path';
import {CamarasIgnoradas} from './camaras-ignoradas.mjs';

test('cámaras ignoradas: se guardan, filtran la lista y se pueden volver a usar',()=>{
 const archivo=resolve(fs.mkdtempSync(resolve(os.tmpdir(),'ignoradas-')),'camaras-ignoradas.json');
 const i=new CamarasIgnoradas(archivo);assert.deepEqual(i.lista(),[]);
 const mati='271C133C-A81A-4D2B-8F18-BFD400000001',otro='B04944EA-5F89-4DCF-8C17-5EF400000001';
 i.poner(mati,true);
 assert.deepEqual(i.filtrar([{udid:mati,nativa:true},{udid:otro,nativa:true},'00008101-000369823643001E']).map(d=>d.udid||d),[otro,'00008101-000369823643001E']);
 assert.deepEqual(new CamarasIgnoradas(archivo).lista(),[mati],'se recuerda al reabrir');
 i.poner(mati,false);assert.equal(i.tiene(mati),false);assert.deepEqual(new CamarasIgnoradas(archivo).lista(),[]);
 assert.throws(()=>i.poner('../x',true),/desconocida/);
 fs.writeFileSync(archivo,'no es json');assert.deepEqual(new CamarasIgnoradas(archivo).lista(),[]);
});
