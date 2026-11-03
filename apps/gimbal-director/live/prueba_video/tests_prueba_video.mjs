// Pruebas de las funciones de calculo de la prueba con video (metricas y mundo estabilizado)
import assert from 'node:assert/strict';
import {pearson,retardo,rms,mismoSentido,jerk,suavizar,remuestrear,comparar,ventanas,calidadSeguimiento} from './metricas.mjs';
import {crearMundo} from './gimbal_en_video.mjs';
import {simular} from '../simulacion_gimbal.mjs';

export async function runPruebaVideoTests(){
 let n=0;const ok=(v,t)=>{assert.ok(v,t);n++;};const cerca=(a,b,e,t)=>ok(Math.abs(a-b)<=e,`${t}: ${a} vs ${b}`);
 const dt=0.05,T=[...Array(400).keys()].map(i=>i*dt),seno=T.map(t=>20*Math.sin(2*Math.PI*0.3*t));
 cerca(pearson(seno,seno),1,1e-12,'correlacion consigo misma');
 cerca(pearson(seno,seno.map(v=>-v)),-1,1e-12,'correlacion invertida');
 ok(pearson([1,1,1,1],[1,2,3,4])===null,'senal constante: sin correlacion');
 cerca(pearson([1,2,NaN,4,5],[2,4,100,8,10]),1,1e-12,'ignora NaN por pares');
 // gimbal atrasado 6 muestras (0.3 s): g[i]=h[i-6]
 const atrasada=seno.map((_,i)=>i>=6?seno[i-6]:NaN);const r=retardo(seno,atrasada,20);
 ok(r.k===6&&r.r>0.999,'retardo positivo = gimbal detras');
 ok(retardo(atrasada,seno,20).k===-6,'retardo negativo = gimbal adelante');
 cerca(rms([1,2,3],[1,2,3]),0,0,'rms nulo');cerca(rms([0,0],[3,4]),Math.sqrt(12.5),1e-12,'rms');
 cerca(mismoSentido([10,-10,10,1],[5,-1,-3,-9],3),2/3,1e-12,'mismo sentido solo cuando el humano se mueve');
 // jerk de una rampa de velocidad = 0; de una parabola v=t^3 -> d2v/dt2 = 6t
 cerca(jerk(T.map(t=>3*t),dt),0,1e-9,'jerk de rampa');
 ok(jerk(seno,dt)>jerk(suavizar(seno,9),dt)*0.9,'suavizar no aumenta el jerk');
 const s=suavizar([0,0,3,0,0],3);cerca(s[2],1,1e-12,'media movil');cerca(s[0],0,0,'borde');
 const rm=remuestrear([0,0.1,0.2,0.3],[1,2,3,NaN],[0.1,0.3,1],0.25);cerca(rm[0],2,1e-12,'remuestreo promedio');ok(rm[1]===3&&Number.isNaN(rm[2]),'remuestreo ignora NaN y huecos');
 const c=comparar(seno,atrasada,dt,{umbral:3,maxRetardo:1});cerca(c.retardo_s,0.3,1e-9,'comparar: retardo en s');ok(c.correlacion<c.correlacion_con_retardo,'comparar: mejora con retardo');
 assert.deepEqual(ventanas(25,10),[[0,10],[10,20],[20,25]]);n++;assert.deepEqual(ventanas(23,10),[[0,10],[10,20]]);n++;
 const q=calidadSeguimiento([0.1,0.3,NaN,0.2],[false,true,true,false],[false,false,true,true]);
 cerca(q.cobertura,0.75,1e-12,'cobertura');cerca(q.error_medio,0.2,1e-12,'error medio');cerca(q.fuera,1/3,1e-12,'fuera solo con referencia');cerca(q.sin_pelota,0.5,1e-12,'sin pelota');
 // mundo: ida y vuelta video <-> mundo, y pan del humano
 const W=1920,H=1080,f0=(W/2)/Math.tan(65*Math.PI/360),m=crearMundo({W,H,f0,ventana:1});
 cerca(m.Wg*180/Math.PI,65,1e-9,'recorte de ventana 1 = campo del video');
 const pose={pan:0.3,tilt:-0.05,f:f0*1.2};const w=m.aMundo(pose,1500,300),v=m.aVideo(pose,w.x,w.y);cerca(v.u,1500,1e-6,'ida y vuelta u');cerca(v.v,300,1e-6,'ida y vuelta v');
 cerca(m.aMundo(pose,W/2,H/2).x*m.Wg,0.3,1e-12,'centro del cuadro = pan del humano');
 const L=m.limites({pan:0,tilt:0,f:f0});cerca(L.x[1]-L.x[0],1,1e-9,'limites: el centro del recorte recorre el ancho del cuadro');
 // limites moviles en el simulador: el centro del recorte no sale de la ventana
 const sim=simular({duracion:2,pelota:t=>({x:.5+1.5*t,y:.5}),limites:t=>({x:[0,.6+.3*t],y:[0,1]}),inicio:{x:.5,y:.5},desde:.1,paso:.01});
 ok(sim.registro.every(x=>x.C.x<=.6+.3*x.t+1e-9)&&sim.registro.some(x=>x.C.x>.6+.3*x.t-1e-6&&x.t>.5),'limites como funcion del tiempo (y se llega al tope)');
 return n;
}
