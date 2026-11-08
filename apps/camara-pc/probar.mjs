// Prueba integrada de Cerritos Cámara sin hardware: iPhone simulado (iphone_gimbal_falso.py, con cuadros de un video
// si se da --video) -> recibir_iphone.py --gimbal -> servidor.mjs. Usa puertos de prueba (no choca con el Director).
// Uso: node probar.mjs [--video D:/futbol-bot/IMG_1679.MOV] [--salida ../../tareas/VALIDACION_CAMARA_PC.json] [--sin-detector]
import fs from 'node:fs';import {spawn,execFileSync} from 'node:child_process';import {resolve,dirname,join} from 'node:path';import {fileURLToPath} from 'node:url';
const here=dirname(fileURLToPath(import.meta.url));
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:d;};
const PY=process.env.CERRITOS_PYTHON||'D:/futbol-bot/venv/Scripts/python.exe';
const VIDEO=arg('--video',null),SALIDA=arg('--salida',null);
const P={app:28089,rec:28090,po:28766,pe:28767,falso:28460};
const B=`http://127.0.0.1:${P.app}`,H={'X-Cerritos':'1'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const get=async u=>{try{return await (await fetch(u,{signal:AbortSignal.timeout(1500)})).json();}catch{return null;}};
const post=(r,c)=>fetch(B+r,{method:'POST',headers:c?{...H,'Content-Type':'application/json'}:H,body:c?JSON.stringify(c):undefined}).then(x=>x.json());
const hijos=[];
function lanzarFalso(){const p=spawn(PY,['-u',join(here,'..','iphone-obs','windows-python','iphone_gimbal_falso.py'),'--puerto',String(P.falso),
 ...(VIDEO?['--video',VIDEO,'--cuadros','90','--desde','20']:[])],{stdio:'ignore',windowsHide:true});hijos.push(p);return p;}
const matar=p=>{try{execFileSync('taskkill',['/PID',String(p.pid),'/T','/F'],{stdio:'ignore'});}catch{}};
async function esperar(fn,ms,paso=100){const fin=Date.now()+ms;while(Date.now()<fin){const v=await fn();if(v)return v;await sleep(paso);}return null;}
const r={fecha:new Date().toISOString(),video:VIDEO,pruebas:{}};
const ok=(k,cond,dato)=>{r.pruebas[k]={ok:!!cond,...(dato!==undefined?{dato}:{})};console.log((cond?'ok   ':'FALLA')+' '+k+(dato!==undefined?' '+JSON.stringify(dato):''));};
const datos=fs.mkdtempSync(join(process.env.TEMP||'/tmp','camara-prueba-'));
let falso=lanzarFalso();await sleep(VIDEO?6000:1000);
const srv=spawn(process.execPath,[join(here,'servidor.mjs'),'--puerto',String(P.app),'--receptor',String(P.rec),'--gimbal-puertos',`${P.po},${P.pe}`,
 '--directo',`127.0.0.1:${P.falso}`,'--datos',datos,...(process.argv.includes('--sin-detector')?['--sin-detector']:[])],{stdio:'ignore',windowsHide:true});hijos.push(srv);
try{
 const e1=await esperar(async()=>{const e=await get(B+'/estado');return e?.imagen?.conectado&&e.gimbal?.conectado?e:null;},40000);
 ok('imagen del iPhone llega y gimbal vía iPhone conectado',e1,e1&&{fps:e1.imagen.fps,gimbal:e1.gimbal.texto});
 const pagina=await (await fetch(B+'/')).text();ok('pantalla con nombre Cerritos Cámara',pagina.includes('Cerritos Cámara'));
 const foto=await fetch(B+'/foto.jpg');ok('imagen disponible para la pantalla',foto.ok&&(await foto.arrayBuffer()).byteLength>0);
 if(VIDEO){const d=await esperar(async()=>{const e=await get(B+'/estado');return e?.detector?.activo&&e.detector.detecciones_s>0?e:null;},60000);
  ok('detector funcionando',d,d&&{proveedor:d.detector.proveedor,por_s:d.detector.detecciones_s,ms:d.detector.msInferencia});
  let vistas=0;for(let i=0;i<30;i++){const e=await get(B+'/estado');if(e?.vista?.balon)vistas++;await sleep(200);}ok('pelota marcada en la imagen (muestras con pelota de 30)',vistas>0,vistas);}
 // manual: la orden llega al puente (8767/estado.pan) en milésimas iguales
 await post('/ajustes',{modo:'manual',maxPan:1,maxTilt:1,invertirPan:false,invertirTilt:false,escalaPan:24,escalaTilt:18});
 const mano=setInterval(()=>post('/mover?pan=0.6&tilt=-0.3').catch(()=>{}),100);
 const g=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e&&Math.abs(e.pan-0.6)<1e-6?e:null;},3000);clearInterval(mano);
 ok('Manual: la orden llega al puente del iPhone',g,g&&{pan:g.pan,tilt:g.tilt,modo:g.modo,latencia_ms:g.latencia_ms});
 const t0=Date.now();const q=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e&&e.pan===0?e:null;},2000,20);
 ok('Manual: al soltar frena',q,{ms:Date.now()-t0});
 // mando físico: "Ajustes del mando" invierte PAN por defecto (como TOKQI Controller)
 await post('/ajustes',{invertirPanMando:true});const mano2=setInterval(()=>post('/mover?pan=0.5&tilt=0&fuente=mando').catch(()=>{}),100);
 const gi=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e&&Math.abs(e.pan+0.5)<1e-6?e:null;},3000);clearInterval(mano2);
 ok('Ajustes del mando: invertir dirección PAN',gi,gi&&{pan:gi.pan});
 // el manual gana también en Suave (sin cambiar de modo)
 await post('/ajustes',{modo:'suave'});const mano4=setInterval(()=>post('/mover?pan=-0.4&tilt=0').catch(()=>{}),100);
 const gs=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e&&Math.abs(e.pan+0.4)<1e-6?e:null;},3000);clearInterval(mano4);
 const ms=await get(B+'/estado');ok('el manual gana en Suave y el modo no cambia',gs&&ms?.ajustes?.modo==='suave',gs&&{pan:gs.pan,modo:ms?.ajustes?.modo});
 await post('/ajustes',{modo:'manual'});await sleep(400);
 // velocidad máxima de giro: límite
 await post('/ajustes',{maxPan:0.3});const mano5=setInterval(()=>post('/mover?pan=1&tilt=0').catch(()=>{}),100);
 const gl=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e&&Math.abs(e.pan-0.3)<1e-6?e:null;},3000);clearInterval(mano5);
 ok('velocidad máxima de giro 30 % limita el manual',gl,gl&&{pan:gl.pan});await post('/ajustes',{maxPan:1});await sleep(400);
 // escala del stick: llega al iPhone por gimbal_config "escala"
 await post('/ajustes',{escalaPan:30,escalaTilt:20});
 const ge=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e?.escala_pedida?.[0]===30&&e.escala_pedida[1]===20?e:null;},3000);
 ok('escala del stick 30/20 llega al puente del iPhone',ge,ge&&{escala_pedida:ge.escala_pedida,escala_iphone:[ge.escala_pan,ge.escala_tilt]});
 await post('/ajustes',{escalaPan:24,escalaTilt:18});
 // Probar PAN: 10 bytes (138) con la escala probada = 0,417
 await post('/probar?eje=pan');
 const gp=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e&&Math.abs(e.pan-0.417)<1e-6?e:null;},3000,20);
 ok('Probar PAN manda 138 (0,417 con escala 24)',gp,gp&&{pan:gp.pan});
 const gpf=await esperar(async()=>{const e=await get(B+'/estado');return e?.prueba?.texto&&!/en curso/.test(e.prueba.texto)?e:null;},4000);
 ok('Probar PAN termina y avisa',gpf,gpf?.prueba?.texto);
 // selector de detector (se recuerda en ajustes)
 await post('/ajustes',{detector:'medium'});const dm=await esperar(async()=>{const e=await get(B+'/estado');return e?.detector?.nombre==='Medium'?e:null;},2000);
 ok('detector Medium elegido',dm,dm&&{nombre:dm.detector.nombre,activo:dm.detector.activo,error:dm.detector.error});
 await post('/ajustes',{detector:'nano2'});
 const pq=await get(B+'/paquetes');ok('paquetes FFE2: vía iPhone no hay (se avisa)',pq&&pq.disponible===false);
 // PARAR
 const mano3=setInterval(()=>post('/mover?pan=1&tilt=0').catch(()=>{}),100);await sleep(400);
 await post('/parar');const tp=Date.now();
 const det=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e?.detenido&&e.pan===0?e:null;},2000,20);
 ok('PARAR: el puente queda DETENIDO y quieto aunque se siga apretando',det,{ms:Date.now()-tp});
 await sleep(500);const sig=await get(`http://127.0.0.1:${P.pe}/estado`);ok('PARAR: sigue detenido',sig?.detenido&&sig.pan===0);
 clearInterval(mano3);await post('/reanudar');
 const re=await esperar(async()=>{const e=await get(`http://127.0.0.1:${P.pe}/estado`);return e&&!e.detenido?e:null;},2000);ok('Reanudar suelta el DETENER',re);
 // Reposo
 await post('/ajustes',{modo:'reposo'});await sleep(300);const rp=await get(B+'/estado');ok('Reposo: orden quieta',rp?.orden?.pan===0&&rp.orden.control==='reposo');
 // perder la imagen en modo Suave
 await post('/ajustes',{modo:'suave'});await sleep(2300);   // 2 s sin manual: vuelve el autónomo
 matar(falso);const tc=Date.now();
 const fr=await esperar(async()=>{const e=await get(B+'/estado');return e?.orden?.control?.startsWith('sin imagen')?e:null;},3000,20);
 ok('sin imagen: Suave frena (objetivo <= 300 ms + 50 ms de ciclo)',fr&&Date.now()-tc<=600,{ms:Date.now()-tc,edad_ms:fr?.imagen?.edad_ms});
 falso=lanzarFalso();
 const vuelve=await esperar(async()=>{const e=await get(B+'/estado');return e?.imagen?.conectado&&e.gimbal?.conectado?e:null;},40000);
 ok('el iPhone vuelve: imagen y gimbal se reconectan solos',vuelve);
 // salir
 await post('/salir').catch(()=>{});
 const libre=await esperar(async()=>!(await get(`http://127.0.0.1:${P.pe}/estado`))&&!(await get(B+'/estado')),8000);
 ok('Salir cierra receptor y puente',libre);
}finally{for(const p of hijos)matar(p);}
r.todas_ok=Object.values(r.pruebas).every(p=>p.ok);console.log(r.todas_ok?'TODAS OK':'HAY FALLAS');
if(SALIDA)fs.writeFileSync(resolve(SALIDA),JSON.stringify(r,null,1));
process.exit(r.todas_ok?0:1);
