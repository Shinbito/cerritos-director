// Prueba del auxiliar SIN OBS ni gimbal reales: un OBS falso (WebSocket v5) que entrega 3 "camaras" desde carpetas
// de JPG (a 12 cuadros/s) y un TOKQI falso (127.0.0.1:8766) que registra las ordenes del gimbal.
// Uso: node simular_obs.mjs CARPETA   (archivos izq_0000.jpg, der_0000.jpg, gim_0000.jpg ...)
// y en otra consola: node main.mjs --auto --gimbal   (con config.prueba.json copiado como config.json)
import fs from 'node:fs/promises';import net from 'node:net';import {WebSocketServer} from 'ws';
import {autenticarSaludoControl} from '../../seguridad-local.mjs';
const dir=process.argv[2];const archivos=(await fs.readdir(dir)).filter(f=>f.endsWith('.jpg')).sort();
const fuentes={'Cam Izquierda':'izq','Cam Derecha':'der','Cam Gimbal':'gim'};
const cuadros=Object.fromEntries(Object.values(fuentes).map(p=>[p,archivos.filter(f=>f.startsWith(p+'_'))]));
const inicio=Date.now();let escena='Central';const log={cambios:[],gimbal:[]};
const wss=new WebSocketServer({host:'127.0.0.1',port:4455});
wss.on('connection',ws=>{ws.send(JSON.stringify({op:0,d:{obsWebSocketVersion:'5.0.0',rpcVersion:1}}));
 ws.on('message',async raw=>{const m=JSON.parse(raw);if(m.op===1)return ws.send(JSON.stringify({op:2,d:{negotiatedRpcVersion:1}}));
  if(m.op!==6)return;const {requestType:t,requestId:id,requestData:d}=m.d;let r={};
  if(t==='GetSourceScreenshot'){const lista=cuadros[fuentes[d.sourceName]];const i=Math.floor((Date.now()-inicio)/1000*12)%lista.length;
   r={imageData:'data:image/jpg;base64,'+(await fs.readFile(dir+'/'+lista[i])).toString('base64')};}
  else if(t==='GetCurrentProgramScene')r={currentProgramSceneName:escena};
  else if(t==='SetCurrentProgramScene'){escena=d.sceneName;log.cambios.push({s:+((Date.now()-inicio)/1000).toFixed(1),escena});}
  ws.send(JSON.stringify({op:7,d:{requestType:t,requestId:id,requestStatus:{result:true,code:100},responseData:r}}));});});
net.createServer(c=>{let buf='',autorizado=false;c.setTimeout(3000,()=>c.destroy());
 c.on('data',b=>{buf+=b;if(Buffer.byteLength(buf)>8192)return c.destroy();let k;
  while((k=buf.indexOf('\n'))>=0){const linea=buf.slice(0,k);buf=buf.slice(k+1);
   if(!autorizado){if(!autenticarSaludoControl(linea))return c.destroy();autorizado=true;c.setTimeout(0);continue;}
   try{const o=JSON.parse(linea);if(!Number.isFinite(o.pan)||!Number.isFinite(o.tilt))return c.destroy();log.gimbal.push(o);}catch{return c.destroy();}
  }});c.on('error',()=>{});}).listen(8766,'127.0.0.1');
setInterval(()=>{const g=log.gimbal;const mov=g.filter(o=>o.pan||o.tilt).length;
 console.log(JSON.stringify({s:Math.round((Date.now()-inicio)/1000),escena,cambios:log.cambios,ordenes_gimbal:g.length,con_movimiento:mov,ultima:g.at(-1)}));},5000);
