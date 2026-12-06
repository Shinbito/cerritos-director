import '../../seguridad-pruebas.mjs';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {SeguidorPredictivo} from './prediccion.mjs';
import {Publicador,estadoGimbal} from './publicar.mjs';
import {ZoomReceptor} from './zoom_receptor.mjs';
import {FuenteMJPEG} from './fuente_mjpeg.mjs';
import {ejecutarInferencias} from './flujo_live.mjs';
import {construirDatos,simular} from './simulacion_gimbal.mjs';
export async function runSecondTests(){let n=0;const ok=(v,m)=>{assert.ok(v,m);n++;};
 const s=new SeguidorPredictivo({busqueda:true,latenciaCamara:0});s.step(0);s.registrar(0,0,0);
 s.observe(null,[],0,[{x:.5,y:.5,conf:.95}]);s.step(.05);ok(s.estado==='siguiendo','pelota vista');
 s.step(.3);ok(s.estado==='perdida'&&s.zoomDeseado===2,'perdida breve mantiene lente');
 for(let t=.35;t<.9;t+=.05){s.step(t);s.registrar(0,0,t);}
 ok(s.fase==='BUSCANDO'&&s.zoomDeseado===1,'perdida larga abre');
 s.actualizarZoom(1,2,.9);
 for(let t=.9;t<2.5;t+=.05){s.observe(null,[],t,[{x:.5,y:.5,conf:.95}],1,2);s.step(t);s.registrar(0,0,t);}
 ok(s.fase==='REENCONTRADA'&&s.zoomDeseado===2,'confirma y centra antes de cerrar');
 s.actualizarZoom(2,2,2.5);s.step(2.5);ok(s.fase==='SIGUIENDO','rampa terminada');
 const z=new SeguidorPredictivo({latenciaCamara:0});z.actualizarZoom(1,2,0);z.observe(null,[],0,[{x:.6,y:.5,conf:.95}],1,2);
 ok(Math.abs(z.foto.x-.7)<1e-8,'zoom amplio convierte a coordenadas normales');
 z.actualizarZoom(2,2,1);z.actualizarZoom(1,2,.5);ok(z.zoom===2,'no retroceder metadatos de cuadros antiguos');
 const pub=new Publicador();pub.ordenar('g',z,{pan:.2,tilt:-.1},1);const p=pub.ultimo;
 ok(p.v===1&&p.n===null&&p.gimbal.pan===.2&&p.gimbal.zoom===2,'SSE disponible antes de primera deteccion');
 pub.publicar({...p,n:10,t_cuadro:Date.now()-100,balones:[[0,0,1,1,.9]]});pub.ordenar('g',z,{pan:.4,tilt:0},2);
 ok(pub.ultimo.n===10&&pub.ultimo.balones.length===1&&pub.ultimo.gimbal.pan===.4,'orden nueva conserva deteccion v1');
 ok(['siguiendo','perdida','buscando','quieto'].includes(estadoGimbal(z,{pan:0,tilt:0}).estado),'estado publico valido');
 const d=construirDatos({ancho:100,alto:100,fps:10,clases:{0:'balon'}},
  [{frame:100,x:40,y:50,visible:true},{frame:101,x:50,y:50,visible:true}],
  [{frame:100,x1:39,x2:41,y1:49,y2:51,conf:.9,class_id:0}],1);
 ok(d.duracion===.1&&d.verdad(0).x===.4&&d.verdad(.1).x===.5,'tramo con cuadros absolutos no repite principio');
 const conZoom=simular({duracion:4,fps:25,zoom:true,ruido:0,opciones:{busqueda:true,buscarTras:.2},
  pelota:t=>t<.5?{x:.5,y:.5}:t<1.5?null:{x:1.1,y:.5},guardarRegistro:true});
 ok(conZoom.registro.some(r=>r.zoom<1.5)&&conZoom.reencuentros>0,'simulador ve pelota fuera del recorte normal al abrir');
 const visual=new SeguidorPredictivo({compensarVisual:true,latenciaCamara:0});
 const players=[.2,.4,.6,.8].map(x=>({x,y:.6}));
 visual.compensarCamara(players,0,{ox:0,oy:0},1);visual.g={t:.1,ox:.03,oy:0,vx:.3,vy:0};
 const giro={ox:.03,oy:0};visual.compensarCamara(players,.1,giro,1);
 ok(Math.abs(visual.g.ox)<1e-8&&Math.abs(giro.ox)<1e-8,'corrige giro ficticio si jugadores estables indican un tope');
 let correr=true,veces=0;const edades=[],cam={id:'g',lastUsed:-1};
 const capturar=()=>{cam.latest={n:(cam.latest?.n??0)+1,time:performance.now()/1000,image:1};};capturar();
 const reloj=setInterval(capturar,2);
 try{await ejecutarInferencias({det:{preparar:async()=>1,inferir:async()=>{await new Promise(r=>setTimeout(r,veces++===0?140:5));return {}; }},
  camaras:[cam],gimbal:cam,cfg:{maxFrameAge:1,maxPreparedWait:.05},seguir:()=>correr,
  procesar:async(c,f)=>{edades.push(performance.now()/1000-f.time);if(edades.length===3)correr=false;}});
 }finally{correr=false;clearInterval(reloj);}
 ok(edades[1]<.07,'tras inferencia lenta se usa cuadro reciente, no el tensor que espero en cola');
 // Ejercitar SSE y zoom HTTP reales: sin GPU ni servicios del usuario.
 const llamadas=[];let fallar=true;
 const srv=http.createServer(async(q,r)=>{if(q.url==='/zoom'){let texto='';for await(const b of q)texto+=b;
  llamadas.push({body:JSON.parse(texto),cab:q.headers['x-cerritos']});r.writeHead(fallar?503:200,{'Content-Type':'application/json'});r.end(JSON.stringify({ok:!fallar}));}
  else {r.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=cuadro'});r.end('--cuadro\r\nContent-Length: 4\r\nX-Zoom: 1.5\r\nX-Zoom-Normal: 2\r\n\r\n'+String.fromCharCode(255,216,255,217),'latin1');}});
 srv.listen(0,'127.0.0.1');await once(srv,'listening');const url='http://127.0.0.1:'+srv.address().port;
 const zs=new SeguidorPredictivo({busqueda:true}),cliente=new ZoomReceptor(url,zs);zs.zoomDeseado=1;
 const esperar=async()=>{for(let k=0;k<100&&cliente.pendiente;k++)await new Promise(r=>setTimeout(r,5));};
 let fuente;
 try{cliente.ordenar(0);cliente.ordenar(.01);await esperar();ok(llamadas.length===1&&cliente.error,'una sola peticion y error visible');
  fallar=false;cliente.ordenar(1);await esperar();ok(llamadas.length===2&&cliente.enviado===1&&!cliente.error,'reintentar despues del error');
  cliente.ordenar(2);await esperar();ok(llamadas.length===2&&llamadas[1].cab==='1','no repetir orden confirmada');
  fuente=new FuenteMJPEG(url);const f=await fuente.siguiente();ok(f.zoom===1.5&&f.zoomNormal===2,'metadatos de zoom del cuadro fragmentable');
 }finally{fuente?.cerrar();srv.closeAllConnections();await new Promise(r=>srv.close(r));}
 return n;
}
