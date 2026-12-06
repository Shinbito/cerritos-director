// Pruebas de la camara fija, la calibracion del gimbal (manual y por barrido) y la fusion en el seguidor.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {once} from 'node:events';
import {EntradaCamaraFija,ReceptorCamaraFija,FusionCamaraFija,codificarCuadro,decodificarCuadro,Reensamblador,validarMuestra} from './camara_fija.mjs';
import {aMundo,ajustarModelo,homografiaDLT,aplicarH,puntosConocidos,CalibracionGimbal,modeloPrevio} from './calibracion_gimbal.mjs';
import {renderizarVista,vistaDesdeRGB,mascaraBlanca} from './lineas_cancha.mjs';
import {BarridoGimbal,planBarrido} from './barrido_gimbal.mjs';
import {crearRutasCamaraFija} from './rutas_camara_fija.mjs';
import {SeguidorPredictivo} from './prediccion.mjs';
import {estadoGimbal,estadoSeguimiento} from './publicar.mjs';
import {simularFusion,ceguerasCada,calibracionManual,GIMBAL_REAL} from './simulacion_camara_fija.mjs';
import {reiniciarAzar,rnd} from './simulacion_gimbal.mjs';

const REAL={tipo:'angulos',p:{cx:12,cy:17,h:2.8,a:0.5,kx:0.75,b:0.4,ky:1.33}};
const errorMax=(a,b)=>{let e=0;for(let x=0;x<=28;x+=2)for(let y=0;y<=15;y+=1.5){const p=aMundo(a,x,y),q=aMundo(b,x,y);e=Math.max(e,Math.hypot(p.x-q.x,p.y-q.y));}return e;};

export async function runCamaraFijaTests(){let n=0;const ok=(v,m)=>{assert.ok(v,m);n++;};
 // ---- protocolo Cerritos Vivo (CUADRO) ----
 const cuadro=codificarCuadro({seq:7,t_ms:123456,visible:true,pelota:{x:0.5,y:0.25},detecciones:[{id:3,clase:1,conf:0.8,x:0.1,y:0.9}]});
 let d=decodificarCuadro(cuadro);ok(d.seq===7&&d.t_ms===123456&&d.visible&&Math.abs(d.pelota.x-0.5)<1e-4&&Math.abs(d.pelota.y-0.25)<1e-4,'CUADRO: pelota y reloj');
 ok(d.detecciones.length===1&&d.detecciones[0].clase===1&&Math.abs(d.detecciones[0].conf-0.8)<0.01,'CUADRO: detecciones de 8 bytes');
 assert.throws(()=>decodificarCuadro(cuadro.subarray(0,15)),/incompleto/);n++;
 const re=new Reensamblador(),mitad=Math.ceil(cuadro.length/2);
 ok(re.agregar(Buffer.concat([Buffer.from([9,0x01]),cuadro.subarray(0,mitad)]))===null,'fragmento 1 de 2: espera');
 ok(re.agregar(Buffer.concat([Buffer.from([9,0x11]),cuadro.subarray(mitad)]))?.equals(cuadro),'fragmentos BLE reensamblados');
 // camara fija: 4 esquinas de la imagen = 4 esquinas de la cancha -> centro de la imagen = centro de la cancha
 const entrada=new EntradaCamaraFija({latencia:0.1});
 const rec=new ReceptorCamaraFija({entrada,calibracion:{imagen:[[0,0],[1,0],[1,1],[0,1]],cancha:[[0,0],[28,0],[28,15],[0,15]]}});
 const q=rec.recibir(codificarCuadro({t_ms:1000,pelota:{x:0.5,y:0.5}}),10);ok(Math.abs(q.x-14)<0.01&&Math.abs(q.y-7.5)<0.01,'receptor USB pasa a metros');
 ok(rec.recibir(codificarCuadro({t_ms:1100,visible:false}),10.1).visible===false,'cuadro sin pelota');
 // ---- entrada en metros ----
 assert.throws(()=>validarMuestra({t_ms:1,x_m:'a',y_m:2}),/numeros/);assert.throws(()=>validarMuestra({x_m:50,y_m:2}),/fuera/);assert.throws(()=>validarMuestra({x_m:5,y_m:2,conf:2}),/conf/);n+=3;
 const e=new EntradaCamaraFija({latencia:0.1});
 // iPhone con su reloj (t_ms desde 5e6), pelota a 4 m/s en x; llega con 0.1-0.15 s de retraso variable
 for(let i=0;i<12;i++){const t=i/12;e.recibir({t_ms:5e6+t*1000,x_m:5+4*t,y_m:7,visible:true,conf:0.9},t+0.1+0.05*(i%3)/2);}
 let p=e.posicionEn(1.0);ok(p&&Math.abs(p.vx-4)<0.2&&Math.abs(p.vy)<0.2,'velocidad de la camara fija ('+p?.vx.toFixed(2)+' m/s)');
 ok(Math.abs(p.x-(5+4*1.0))<0.25,'reloj del iPhone a local y prediccion ('+p.x.toFixed(2)+' m)');
 ok(e.posicionEn(2)===null,'muestra vencida no se usa');
 e.recibir({t_ms:100,x_m:1,y_m:1},1.2);ok(Math.abs(e.posicionEn(1.2).x-1)<0.5,'reinicio del reloj del iPhone');
 // ---- calibracion manual ----
 const pc=puntosConocidos(),nombres=Object.keys(pc);const pts=nombres.slice(0,5).map(k=>{const w=aMundo(REAL,...pc[k]);return {nombre:k,x_m:pc[k][0],y_m:pc[k][1],wx:w.x,wy:w.y};});
 let m=ajustarModelo(pts);ok(m.tipo==='angulos'&&errorMax(m,REAL)<0.02,'5 puntos: modelo de angulos (error max '+errorMax(m,REAL).toFixed(4)+')');
 ok(homografiaDLT([{x:0,y:0,u:0,v:0},{x:28,y:0,u:1,v:0},{x:14,y:7.5,u:.5,v:.5},{x:0,y:15,u:0,v:1}])===null,'4 puntos con 3 alineados: rechaza');
 const Hm=homografiaDLT([[0,0],[28,0],[28,15],[0,15]].map(([x,y])=>({x,y,...(w=>({u:w.x,v:w.y}))(aMundo(REAL,x,y))})));ok(Math.abs(aplicarH(Hm,28,15).x-aMundo(REAL,28,15).x)<1e-6,'homografia exacta en 4 esquinas');
 const archivo=resolve('prueba-calibracion-'+process.pid+'.json');
 try{const c=new CalibracionGimbal({archivo,cancha:'cerritos'});for(const k of nombres.slice(0,6)){const w=aMundo(REAL,...pc[k]);c.agregar({nombre:k},{x:w.x,y:w.y});}
  assert.throws(()=>c.agregar({nombre:'no_existe'},{x:0,y:0}),/desconocido/);n++;
  c.ajustar();await c.guardar();const otra=new CalibracionGimbal({archivo,cancha:'otra'});c.modelo&&await otra.cargar();ok(!otra.modelo,'calibracion guardada por cancha');
  const misma=new CalibracionGimbal({archivo,cancha:'cerritos'});ok(await misma.cargar()&&misma.puntos.length===6&&errorMax(misma.modelo,REAL)<0.02,'cargar la calibracion guardada');}
 finally{await fs.rm(archivo,{force:true});}
 // ---- fusion en el seguidor ----
 // pelota vista al centro 1 s; despues el gimbal no la ve y la camara fija la tiene a la derecha (mundo x = 0.9)
 let ext={x:0.9,y:0.5,vx:0,vy:0};const s=new SeguidorPredictivo({latenciaCamara:0});s.usarCamaraFija(()=>ext);
 for(let t=0;t<1;t+=0.05){s.observe(null,[],t,[{x:0.5,y:0.5,conf:0.9}]);s.step(t);s.registrar(0,0,t);}
 ok(s.estado==='siguiendo','con pelota propia no usa la camara fija');
 let r;for(let t=1;t<1.4;t+=0.05){r=s.step(t);s.registrar(0,0,t);}ok(s.estado!=='camara_fija','antes de 0.5 s sigue con su prediccion');
 for(let t=1.4;t<2;t+=0.05){r=s.step(t);s.registrar(0,0,t);}
 ok(s.estado==='camara_fija'&&s.fase==='CAMARA_FIJA'&&r.kind==='camara_fija'&&r.pan>0,'perdida > 0.5 s: apunta a la camara fija');
 ok(estadoGimbal(s,r).estado==='camara_fija'&&estadoSeguimiento({kind:'camara_fija'})==='camara_fija','estado publico camara_fija');
 // re-enganche: una deteccion media (0.6 < confInmediata) cerca del punto de la camara fija basta
 s.observe(null,[],2,[{x:0.9,y:0.5,conf:0.6}]);r=s.step(2.05);ok(s.estado==='siguiendo'&&r.kind!=='camara_fija','reencuentra y vuelve a su seguimiento');
 const sinFija=new SeguidorPredictivo({latenciaCamara:0});for(let t=0;t<1;t+=0.05){sinFija.observe(null,[],t,[{x:0.5,y:0.5,conf:0.9}]);sinFija.step(t);}for(let t=1;t<2;t+=0.05)sinFija.step(t);
 ok(sinFija.estado!=='camara_fija','sin camara fija: igual que antes');
 ext=null;const s2=new SeguidorPredictivo({latenciaCamara:0});s2.usarCamaraFija(()=>ext);for(let t=0;t<2;t+=0.05)s2.step(t);ok(s2.estado==='quieto','camara fija sin pelota: no inventa');
 // deriva: el gimbal ve la pelota en x+0.1 respecto del modelo -> la fusion corrige el offset
 const ef=new EntradaCamaraFija({latencia:0}),fu=new FusionCamaraFija({entrada:ef,calibracion:{modelo:REAL}});const w0=aMundo(REAL,10,7);
 for(let i=0;i<60;i++){const t=i*0.1;ef.recibir({x_m:10,y_m:7},t);fu.actualizar({foto:{t,x:w0.x+0.1,y:w0.y},visto:t});}
 ok(Math.abs(fu.deriva.x-0.1)<0.01&&Math.abs(fu.en(6).x-(w0.x+0.1))<0.01,'correccion de deriva ('+fu.deriva.x.toFixed(3)+')');
 // ---- simulacion: pelota que va y viene por la cancha, cegueras de 3 s del detector del gimbal ----
 const pelotaM=t=>({x:14+11*Math.sin(t*0.5),y:7.5+5*Math.sin(t*0.9)});const ceg=ceguerasCada(40,8,3);reiniciarAzar(5);const manual=calibracionManual(GIMBAL_REAL);
 const sin=simularFusion({pelotaM,duracion:40,cegueras:ceg,usarFija:false}),con=simularFusion({pelotaM,duracion:40,cegueras:ceg,modelo:manual,origen:{x:0.06,y:-0.02}});
 ok(con.fuera<sin.fuera*0.5&&con.media<sin.media,`simulacion: fuera de cuadro ${(con.fuera*100).toFixed(1)} % con camara fija vs ${(sin.fuera*100).toFixed(1)} % sin`);
 ok(con.uso_camara_fija>0.05&&Math.abs(con.deriva.x-0.06)<0.04,'simulacion: usa la camara fija y estima la deriva ('+con.deriva.x+')');
 // ---- barrido automatico: limites, detener y ajuste con vistas sinteticas ----
 const plan=planBarrido({panMin:-0.4,panMax:0.4,tiltMin:-0.1,tiltMax:0.2,columnas:5,filas:3});ok(plan.length===15&&plan[5].dx===0.4,'plan en serpentina');
 const c0=aMundo(REAL,14,7.5);const giro={ox:c0.x-0.5,oy:c0.y-0.5};// el operador dejo el gimbal mirando el centro
 const b=new BarridoGimbal({panMin:-0.4,panMax:0.4,tiltMin:-0.1,tiltMax:0.2,columnas:5,filas:3,campoPan:0.9,campoTilt:0.9,vistasMin:5});b.iniciar(giro,0);
 let maxOrden=0,fuera=false,t=0;
 for(;t<200&&b.activo();t+=0.05){const o=b.step(t,giro);maxOrden=Math.max(maxOrden,Math.abs(o.pan),Math.abs(o.tilt));giro.ox+=o.pan*0.9*0.05;giro.oy+=o.tilt*0.9*0.05;
  const dx=giro.ox-b.origen.x,dy=giro.oy-b.origen.y;if(dx<-0.48||dx>0.48||dy<-0.18||dy>0.28)fuera=true;
  if(b.pideVista){const v=b.pideVista;b.entregarVista(vistaDesdeRGB(renderizarVista(REAL,v.wx,v.wy,{manchas:10,azar:rnd}),320,180,{wx:v.wx,wy:v.wy}),t);}}
 ok(b.estado==='ajustando'&&b.vistas.length===15&&!fuera&&maxOrden<=0.25+1e-9,'barrido: 15 vistas, lento y dentro de los limites');
 const previo=modeloPrevio({posicion:{x_m:13,y_m:16,altura_m:2.2},w0:{x:0.5+b.origen.x,y:0.5+b.origen.y},hfov:1.15});
 const res=await b.ajustarEnHilo(previo,{rondas:2});ok(res.ok&&b.estado==="listo"&&errorMax(res.modelo,REAL)<0.02,`barrido: ajuste con lineas en otro hilo (${(res.calidad.acierto*100).toFixed(0)} % calzan, error max ${errorMax(res.modelo,REAL).toFixed(3)})`);
 const b2=new BarridoGimbal({campoPan:0.9});const g2={ox:0,oy:0};b2.iniciar(g2,0);b2.step(0.05,g2);ok(b2.detener().pan===0&&b2.estado==='detenido'&&!b2.activo(),'boton detener');
 b2.iniciar(g2,0);ok(b2.step(0.1,{ox:2,oy:0}).pan===0&&b2.estado==='detenido'&&/limites/.test(b2.mensaje),'seguridad: giro fuera de limites detiene');
 const negro=Buffer.alloc(320*180*3,40);ok(mascaraBlanca(negro,320,180).every(v=>v===0),'sin lineas: mascara vacia');
 // ---- rutas HTTP ----
 const cal=new CalibracionGimbal({archivo:resolve('prueba-rutas-'+process.pid+'.json')});const ent=new EntradaCamaraFija();
 const atender=crearRutasCamaraFija({tokenControl:"a".repeat(64),entrada:ent,receptor:new ReceptorCamaraFija({entrada:ent,calibracion:{imagen:[[0,0],[1,0],[1,1],[0,1]],cancha:[[0,0],[28,0],[28,15],[0,15]]}}),
  fusion:new FusionCamaraFija({entrada:ent,calibracion:cal}),calibracion:cal,barrido:new BarridoGimbal(),ahora:()=>performance.now()/1000,giro:()=>({ox:0.1,oy:0,escala:1}),iniciarBarrido:()=>{throw Error('sin puente');}});
 const srv=http.createServer((q,r)=>{if(!atender(q,r)){r.writeHead(404);r.end();}});srv.listen(0,'127.0.0.1');await once(srv,'listening');const base='http://127.0.0.1:'+srv.address().port;
 try{let rr=await fetch(base+'/pelota_cancha',{method:'POST',headers:{Authorization:'Bearer '+ 'a'.repeat(64),'Content-Type':'application/json'},body:JSON.stringify({t_ms:10,x_m:3,y_m:4,visible:true,conf:0.9})});
  ok(rr.status===200&&ent.ultima.x===3,'POST /pelota_cancha');
  rr=await fetch(base+'/pelota_cancha',{method:'POST',headers:{Authorization:'Bearer '+ 'a'.repeat(64),'Content-Type':'text/plain'},body:'{}'});ok(rr.status===415,'otra pagina no puede mandar pelota');
  rr=await fetch(base+'/pelota_cancha',{method:'POST',headers:{Authorization:'Bearer '+ 'a'.repeat(64),'Content-Type':'application/json'},body:JSON.stringify({x_m:99,y_m:4})});ok(rr.status===400,'muestra invalida: 400');
  rr=await fetch(base+'/camara_fija/cuadro',{method:'POST',headers:{Authorization:'Bearer '+ 'a'.repeat(64),'Content-Type':'application/octet-stream'},body:codificarCuadro({t_ms:20,pelota:{x:0.25,y:0.5}})});
  ok(rr.status===200&&Math.abs((await rr.json()).pelota.x_m-7)<0.01,'POST /camara_fija/cuadro');
  ok((await (await fetch(base+'/camara_fija')).json()).conectada===true,'GET /camara_fija');
  rr=await fetch(base+'/calibracion_gimbal/punto?nombre=centro',{method:'POST'});ok(rr.status===403,'calibracion sin encabezado: 403');
  rr=await fetch(base+'/calibracion_gimbal/punto?nombre=centro',{method:'POST',headers:{Authorization:'Bearer '+'a'.repeat(64),'X-Cerritos':'1'}});ok(rr.status===200&&cal.puntos[0].wx===0.6,'punto con el giro actual');
  rr=await fetch(base+'/calibracion_gimbal/barrido',{method:'POST',headers:{Authorization:'Bearer '+'a'.repeat(64),'X-Cerritos':'1'}});ok(rr.status===400&&/puente/.test((await rr.json()).error),'barrido sin puente: error claro');
  ok((await (await fetch(base+'/calibracion_gimbal')).json()).puntos.length===1,'GET /calibracion_gimbal');}
 finally{srv.close();}
 return n;}
