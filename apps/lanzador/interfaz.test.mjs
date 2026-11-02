import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
test('Director sirve módulos existentes y no conserva controles gimbal ni referencias a elementos eliminados',()=>{
 const html=fs.readFileSync(new URL('./director.html',import.meta.url),'utf8')+fs.readFileSync(new URL('./director.mjs',import.meta.url),'utf8')+fs.readFileSync(new URL('./planilla-vista.mjs',import.meta.url),'utf8'),ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 for(const m of html.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),'Elemento no encontrado: '+m[1]);
 for(const m of html.matchAll(/from '\/([^']+\.mjs)'/g))assert.ok(fs.existsSync(new URL('./'+m[1],import.meta.url)),m[1]);
 assert.ok(!html.includes('/control/gimbal/'));assert.ok(!html.includes('data-d='));assert.ok(!html.includes('id="vel"'));assert.ok(!html.includes('id="verGimbal"'));
 assert.ok(html.includes('demoSeguimiento'));assert.ok(html.includes('iniciarRevisionVar'));
});
