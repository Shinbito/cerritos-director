import test from 'node:test';import assert from 'node:assert/strict';import http from 'node:http';import {atenderAuth} from './auth-api.mjs';
test('HTTP Google: inicia navegador, recibe callback local y no publica tokens',async()=>{
 let abierto='',canjeado=false,real=false;const servidor=http.createServer(async(q,r)=>{await atenderAuth(q,r,{google:{iniciar:()=> 'https://ejemplo.invalid/authorize?code_challenge=publico',callback:async d=>{assert.equal(d.code,'codigo');canjeado=true;return {access_token:'NO-EXPOSICION'};}},liga:{usarModo:m=>real=!m},abrir:async u=>abierto=u});});
 await new Promise(r=>servidor.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+servidor.address().port;
 try{assert.equal((await fetch(base+'/auth/google',{method:'POST'})).status,403);const r=await fetch(base+'/auth/google',{method:'POST',headers:{'X-Cerritos':'1'}});assert.equal((await r.json()).url,abierto);assert.equal(real,true);const c=await fetch(base+'/auth/callback?code=codigo');const html=await c.text();assert.equal(canjeado,true);assert.equal(c.headers.get('referrer-policy'),'no-referrer');assert.ok(html.includes('Cerritos'));assert.ok(!html.includes('NO-EXPOSICION'));}finally{await new Promise(r=>servidor.close(r));}
});
test('API local: solo atiende Host 127.0.0.1/localhost del puerto (DNS rebinding)',async()=>{
 const {hostLocal}=await import('./auth-api.mjs');
 for(const h of ['127.0.0.1:8099','localhost:8099','LOCALHOST:8099',undefined,''])assert.equal(hostLocal(h,8099),true,String(h));
 for(const h of ['evil.example:8099','127.0.0.1.evil.example:8099','127.0.0.1:8098','127.0.0.1','localhost'])assert.equal(hostLocal(h,8099),false,h);
});
