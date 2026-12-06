import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import fs from 'node:fs';
import {crearSeguridadLocal,autenticarSaludoControl,tokenControl} from '../seguridad-local.mjs';
import {crearRutasCamaraFija} from '../gimbal-director/live/rutas_camara_fija.mjs';
import {validarDestinoSubida} from './subida-destinos.mjs';
import {subirFirmado} from './en-vivo-media.mjs';
import {destinoSubidaPrueba} from './subida-pruebas.mjs';
import {EnVivo} from './en-vivo-director.mjs';
import {Liga} from './liga.mjs';
import {tiempoPlanilla,ponerTiempoGol} from './tiempo-planilla.mjs';
const token='a'.repeat(64),auth={Authorization:'Bearer '+token};
async function servidor(atender,fn){const s=http.createServer(atender);s.listen(0,'127.0.0.1');await once(s,'listening');try{await fn('http://127.0.0.1:'+s.address().port);}finally{s.closeAllConnections();await new Promise(ok=>s.close(ok));}}
function pedido(base,{method='GET',path='/estado',headers={},body}={}){
 return new Promise((ok,mal)=>{const q=http.request(base+path,{method,headers},r=>{let data='';r.on('data',b=>data+=b);r.on('end',()=>ok({status:r.statusCode,headers:r.headers,body:data}));});q.on('error',mal);q.end(body);});
}
test('#5: el simulador tampoco acepta pedidos HTTP ni registra la credencial como orden',()=>{
 assert.equal(autenticarSaludoControl('POST / HTTP/1.1\r\n\r\n{"pan":1}',token),false);
 assert.equal(autenticarSaludoControl('{"pan":1,"tilt":0}',token),false);
 assert.equal(autenticarSaludoControl(JSON.stringify({auth:token}),token),true);
 const s=fs.readFileSync(new URL('../gimbal-director/live/simular_obs.mjs',import.meta.url),'utf8');
 assert.match(s,/autenticarSaludoControl\(linea\)/);assert.match(s,/autorizado=true;c.setTimeout\(0\);continue/);
 const dir=fs.mkdtempSync(new URL('./.local-seguridad-token-',import.meta.url)),archivo=dir+'/control-token';
 const antes=process.env.CERRITOS_CONTROL_TOKEN,rutaAntes=process.env.CERRITOS_CONTROL_TOKEN_FILE;
 try{
  delete process.env.CERRITOS_CONTROL_TOKEN;process.env.CERRITOS_CONTROL_TOKEN_FILE=archivo;
  const generado=tokenControl();assert.match(generado,/^[a-f0-9]{64}$/);assert.equal(tokenControl(),generado);
  assert.deepEqual(fs.readdirSync(dir),['control-token']);
  fs.writeFileSync(archivo,'corto');assert.throws(()=>tokenControl(),/inválido/);assert.equal(fs.readFileSync(archivo,'utf8'),'corto');
 }finally{
  if(antes===undefined)delete process.env.CERRITOS_CONTROL_TOKEN;else process.env.CERRITOS_CONTROL_TOKEN=antes;
  if(rutaAntes===undefined)delete process.env.CERRITOS_CONTROL_TOKEN_FILE;else process.env.CERRITOS_CONTROL_TOKEN_FILE=rutaAntes;
  if(fs.existsSync(archivo))fs.unlinkSync(archivo);fs.rmdirSync(dir);
 }
});
test('#6: Host, Origin, métodos y sesión protegen estado, fotos, SSE y escrituras',async()=>{
 const seguridad=crearSeguridadLocal({token});let cambios=0;
 await servidor((q,r)=>{if(!seguridad(q,r,{pagina:true}))return;if(q.method==='POST')cambios++;r.end(q.url==='/'?'panel':'datos privados');},async base=>{
  for(const path of ['/estado','/foto/central.jpg','/eventos','/modo']){
   assert.equal((await pedido(base,{path,headers:{...auth,Host:'atacante.invalid'}})).status,403);
   assert.equal((await pedido(base,{path,headers:{...auth,Origin:'https://atacante.invalid'}})).status,403);
   assert.equal((await pedido(base,{path,headers:{...auth,Origin:'null'}})).status,403);
   assert.equal((await pedido(base,{path})).status,403);
   assert.equal((await pedido(base,{path,method:'OPTIONS',headers:auth})).status,405);
   assert.equal((await pedido(base,{path,headers:auth})).status,200);
  }
  assert.equal((await pedido(base,{method:'POST',headers:{'X-Cerritos':'1'}})).status,403);
  assert.equal(cambios,0);
  const panel=await pedido(base,{path:'/'}),cookie=panel.headers['set-cookie'][0];
  assert.match(cookie,/HttpOnly; SameSite=Strict/);assert.ok(!panel.body.includes(token));
  assert.equal((await pedido(base,{headers:{Cookie:cookie.split(';')[0]}})).status,200);
  assert.equal((await pedido(base,{method:'POST',headers:{...auth,Origin:'http://127.0.0.1:8099'}})).status,200);assert.equal(cambios,1);
  assert.equal((await pedido(base,{path:'/',headers:{'Sec-Fetch-Site':'cross-site'}})).status,403);
  assert.equal((await pedido(base,{headers:{...auth,Host:'localhost:1'}})).status,403);
  assert.equal((await pedido(base,{headers:{Authorization:'Bearer incorrecto',Cookie:'cerritos_control='+token}})).status,403);
 });
 // Los servidores reales aplican la política antes de atender publicadores o rutas.
 for(const name of ['main.mjs','prueba_gimbal.mjs']){
  const s=fs.readFileSync(new URL('../gimbal-director/live/'+name,import.meta.url),'utf8');
  assert.ok(s.indexOf('if(!seguridadPanel(q,r,{pagina:true}))return;')<s.lastIndexOf('publicador.atender(q,r)'));
  assert.match(s,/write\(saludoControl\(\)\)/);
 }
});
test('#7: el MIME falso y X-Cerritos no permiten escribir observaciones ni cuadros',async()=>{
 let muestras=0,cuadros=0;
 const rutas=crearRutasCamaraFija({tokenControl:token,entrada:{recibir:()=>muestras++},receptor:{recibir:()=>{cuadros++;}},ahora:()=>1});
 await servidor((q,r)=>{if(!rutas(q,r)){r.writeHead(404);r.end();}},async base=>{
  const enviar=(path,tipo,headers={})=>pedido(base,{path,method:'POST',headers:{'Content-Type':tipo,...headers},body:'{}'});
  for(const path of ['/pelota_cancha','/camara_fija/cuadro']){
   assert.equal((await enviar(path,'application/json',{'X-Cerritos':'1'})).status,403);
   assert.equal((await enviar(path,'text/plain; application/json',auth)).status,415);
   assert.equal((await enviar(path,'text/plain; application/octet-stream',auth)).status,415);
  }
  assert.equal(muestras+cuadros,0);
  assert.equal((await enviar('/pelota_cancha','Application/JSON; charset=utf-8',auth)).status,200);
  assert.equal((await enviar('/camara_fija/cuadro','application/octet-stream',auth)).status,200);
  assert.equal(muestras,1);assert.equal(cuadros,1);
 });
});
test('#12: subidas HTTPS con destino configurado; rechazo antes de leer archivo o contactar red',async()=>{
 const previo=process.env.CERRITOS_SUBIDA_ORIGENES;process.env.CERRITOS_SUBIDA_ORIGENES='https://subida.example';
 try{
  const malos=['http://subida.example/u','https://atacante.invalid/u','https://subida.example.atacante.invalid/u','https://subida.example:444/u','https://usuario:clave@subida.example/u','https://subida.example/u#token'];
  for(const link of malos){assert.throws(()=>validarDestinoSubida(link));let llamadas=0;await assert.rejects(subirFirmado(link,'archivo-inexistente',{fetchFn:()=>{llamadas++;}}));assert.equal(llamadas,0);}
  assert.equal(validarDestinoSubida('https://subida.example/u?firma=ok').origin,'https://subida.example');
  // La configuración HTTP del navegador usa exactamente el mismo validador.
  const director=Object.create(EnVivo.prototype);director.validarDestino=validarDestinoSubida;director.config={link:null};
  for(const link of malos)assert.throws(()=>director.configurar({link}));assert.equal(director.config.link,null);
  const prueba=destinoSubidaPrueba('http://127.0.0.1:12345/u');assert.equal(prueba('http://127.0.0.1:12345/u/fin').port,'12345');
  assert.throws(()=>prueba('http://127.0.0.1:12346/u'));assert.throws(()=>destinoSubidaPrueba('http://atacante.invalid/u'));
  const llamadas=[];
  const archivo=new URL('./seguridad-director.test.mjs',import.meta.url);
  await subirFirmado('https://subida.example/u?firma=ok',archivo,{fetchFn:async(url,op)=>{
   llamadas.push({url,op});assert.equal(new URL(url).origin,'https://subida.example');assert.equal(op.redirect,'error');
   return {status:200,json:async()=>({recibidos:op.method==='GET'?0:fs.statSync(archivo).size})};
  }});
  assert.deepEqual(llamadas.map(c=>c.op.method),['GET','PUT','POST']);
  assert.match(new URL(llamadas.at(-1).url).pathname,/\/fin$/);
 }finally{if(previo===undefined)delete process.env.CERRITOS_SUBIDA_ORIGENES;else process.env.CERRITOS_SUBIDA_ORIGENES=previo;}
});
test('#13: tipos y rangos de planilla; los valores del input se asignan por DOM',async()=>{
 const ataque='0" autofocus onfocus="alert(1)';
 for(const malo of [ataque,'12',{},[],true,-1,181,1.5,Infinity,NaN])assert.throws(()=>tiempoPlanilla({minuto:malo}));
 for(const malo of [ataque,'30',-1,60,1.5])assert.throws(()=>tiempoPlanilla({segundo:malo}));
 assert.deepEqual(tiempoPlanilla({minuto:180,segundo:59}),{minuto:180,segundo:59});
 const campos=new Map();const fila={querySelector:k=>{if(!campos.has(k))campos.set(k,{});return campos.get(k);}};
 ponerTiempoGol(fila,{minuto:ataque,segundo:ataque});assert.equal(campos.get('[data-minuto]').value,'0');assert.equal(campos.get('[data-segundo]').value,'0');
 ponerTiempoGol(fila,{minuto:12,segundo:34});assert.equal(campos.get('[data-minuto]').value,'12');assert.equal(campos.get('[data-segundo]').value,'34');
 const vista=fs.readFileSync(new URL('./planilla-vista.mjs',import.meta.url),'utf8');
 assert.ok(!vista.includes('value="${g.minuto')&&!vista.includes('value="${g.segundo'));
 const paquete=JSON.parse(fs.readFileSync(new URL('../escritorio/package.json',import.meta.url),'utf8'));
 for(const plataforma of ['win','mac'])assert.ok(paquete.build[plataforma].extraResources.some(r=>r.to==='apps'&&r.filter.includes('seguridad-local.mjs')&&r.filter.includes('seguridad_local.py')));
 const respuesta={fixture:{id:1},local:{equipo:'A',plantel:[]},visita:{equipo:'B',plantel:[]},goles:[{id:1,minuto:ataque,segundo:0}]};
 const l=new Liga({mock:false,ahora:()=>0,fetchFn:async url=>({ok:true,status:200,json:async()=>String(url).includes('login')?{access_token:'falso',refresh_token:'falso',expires_at:3600,usuario:{admin:true,puede_planillar:true}}:respuesta})});
 await l.login('demo@example.invalid','prueba');await assert.rejects(l.partidoActual(),/Minuto/);
 respuesta.goles=[{id:1,minuto:12,segundo:60}];await assert.rejects(l.partidoActual(),/Segundo/);
 respuesta.goles=[{id:1,minuto:12,segundo:34}];await l.partidoActual();assert.equal((await l.plantel(1)).goles[0].segundo,34);
});
