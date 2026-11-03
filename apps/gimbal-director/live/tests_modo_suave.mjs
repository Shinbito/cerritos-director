// Pruebas del modo Suave del gimbal, los filtros de candidatos y el guardado del modo.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {SeguidorPredictivo,controlSuave,prediccionDefaults,crearSeguidor} from './prediccion.mjs';
import {aMetros,filtroCancha,FiltroEstaticos} from './filtro_pelota.mjs';
import {aMundo,modeloPrevio} from './calibracion_gimbal.mjs';
import {guardarModo,leerModo,validarModo} from './modo_seguimiento.mjs';
import {simular,reiniciarAzar} from './simulacion_gimbal.mjs';

export async function runModoSuaveTests(){
 let n=0;const ok=(v,t)=>{assert.ok(v,t);n++;};
 const c={...prediccionDefaults};
 // dentro de la zona no corrige; al salir corrige hasta la linea de retorno; histeresis
 let h={x:false,y:false},r=controlSuave(h,0.2,0.1,c);ok(r.ex===0&&r.ey===0&&!h.x,'dentro de la zona no corrige');
 r=controlSuave(h,0.3,0,c);ok(h.x&&Math.abs(r.ex-(0.3-0.125))<1e-12,'fuera de la zona corrige hasta el retorno, no al centro');
 r=controlSuave(h,0.2,0,c);ok(h.x&&r.ex>0,'histeresis: sigue corrigiendo dentro de la zona hasta el retorno');
 r=controlSuave(h,0.1,0,c);ok(!h.x&&r.ex===0,'al llegar al retorno deja de corregir');
 r=controlSuave(h,-0.26,0,c);const lento=r.kx;r=controlSuave({x:false,y:false},-0.45,0,c);ok(r.kx>lento&&r.acel>c.maxAccelSuave&&r.ex<0,'cerca del borde reacciona fuerte');
 ok(controlSuave({x:true,y:true},0.3,0.3,c).ky<controlSuave({x:true,y:true},0.3,0.3,c).kx,'tilt mas tranquilo que pan');
 // seguidor: modo por config y cambio en vivo sin perder la pista
 const s=new SeguidorPredictivo({latenciaCamara:0,modo:'suave'});ok(s.c.modo==='suave'&&s.c.filtroEstaticos,'modo por config');
 s.observe(null,[],0,[{x:.6,y:.5,conf:.95}]);const kx=s.kx;s.setModo('preciso');ok(s.c.modo==='preciso'&&s.kx===kx&&!s.c.filtroEstaticos,'cambio en vivo conserva la pista');
 assert.throws(()=>s.setModo('loco'),/desconocido/);n++;
 ok(new SeguidorPredictivo({modo:'suave',modos:{suave:{zonaAncho:.6}}}).c.zonaAncho===.6,'config ajusta cada modo');
 ok(new SeguidorPredictivo({modo:'suave',filtroCancha:false}).c.filtroCancha===false,'la config manda sobre el preset del modo');
 ok((await crearSeguidor({prediccion:{modo:'suave'}})).c.modo==='suave','crearSeguidor lee el modo');
 // simulacion: pelota quieta dentro de la zona -> suave no se mueve, preciso si; pelota rapida -> suave la sigue
 const quieta={duracion:3,pelota:()=>({x:.65,y:.55}),inicio:{x:.5,y:.5},desde:.5,paso:.01};
 const mov=(m)=>(reiniciarAzar(7),simular({...quieta,seguidor:new SeguidorPredictivo({modo:m})}).registro.reduce((a,x)=>a+Math.abs(x.pan),0));
 {const ms=mov('suave'),mp=mov('preciso');ok(ms<0.05&&mp>1,'pelota en la zona: suave quieto, preciso centra ('+ms+' vs '+mp+')');}
 const rapida={duracion:6,pelota:t=>({x:.5+0.5*t,y:.5}),inicio:{x:.5,y:.5},desde:1,paso:.01};
 reiniciarAzar(7);const rs=simular({...rapida,seguidor:new SeguidorPredictivo({modo:'suave'})});ok(rs.fuera<0.05,'jugada rapida: suave no la pierde ('+rs.fuera+')');
 // filtros
 const m=modeloPrevio({posicion:{x_m:14,y_m:17,altura_m:2.5}});
 for(const [x,y] of [[3,4],[14,7.5],[25,12]]){const w=aMundo(m,x,y),q=aMetros(m,w.x,w.y);ok(Math.hypot(q.x-x,q.y-y)<1e-6,'aMetros invierte aMundo '+x+','+y);}
 const fuera=filtroCancha((wx,wy)=>aMetros(m,wx,wy),{margen:2});const w1=aMundo(m,14,7.5),w2=aMundo(m,14,-6);
 ok(!fuera(w1.x,w1.y)&&fuera(w2.x,w2.y),'filtro de cancha');ok(!fuera(w1.x,-50),'sobre el horizonte (globo) no se descarta');
 ok(!filtroCancha(()=>undefined)(0,0),'sin calibracion no filtra');
 const fe=new FiltroEstaticos({tras:2,distJuego:.25});let q=[];for(let t=0;t<=3;t+=.1)q=fe.filtrar([{x:2,y:.5}],t,{x:.5,y:.5});
 ok(q.length===0&&fe.estaticos().length===1,'objeto quieto lejos del juego se ignora');
 const fe4=new FiltroEstaticos();for(let t=0;t<=3;t+=.1)q=fe4.filtrar([{x:2,y:.5}],t,null);ok(q.length===1,'sin jugadores no se descarta');
 const fe2=new FiltroEstaticos({tras:2,distJuego:.25});for(let t=0;t<=3;t+=.1)q=fe2.filtrar([{x:.55,y:.5}],t,{x:.5,y:.5});ok(q.length===1,'pelota quieta entre los jugadores se mantiene');
 const fe3=new FiltroEstaticos({tras:2,distJuego:.25});for(let t=0;t<=3;t+=.1)q=fe3.filtrar([{x:2+t*.3,y:.5}],t,{x:.5,y:.5});ok(q.length===1,'una pelota que se mueve no es estatica');
 // modo en config.json
 const archivo=resolve('prueba-modo-'+process.pid+'.json');
 try{await fs.writeFile(archivo,JSON.stringify({obsUrl:'x',prediccion:{campoPan:.9}}));await guardarModo(archivo,'suave');const c2=JSON.parse(await fs.readFile(archivo,'utf8'));
  ok(c2.prediccion.modo==='suave'&&c2.prediccion.campoPan===.9&&c2.obsUrl==='x'&&await leerModo(archivo)==='suave','guarda el modo sin tocar lo demas');
  await assert.rejects(guardarModo(archivo,'rapido'));n++;assert.throws(()=>validarModo('x'));n++;}
 finally{await fs.rm(archivo,{force:true});}
 return n;
}
