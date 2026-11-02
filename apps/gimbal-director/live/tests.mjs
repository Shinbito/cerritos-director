import {Director,BallTracker,Seguidor} from './engine.mjs';
import {SeguidorPredictivo} from './prediccion.mjs';
import {simular,reiniciarAzar,rnd} from './simulacion_gimbal.mjs';
function seguidorTests(ok){
 let s=new Seguidor();s.observe({x:.52,y:.5,vx:0,vy:0},[],0);let r;for(let t=0;t<1;t+=.05)r=s.step(t);ok(r.pan===0&&r.tilt===0,'zona muerta: pelota casi al centro no mueve');
 s=new Seguidor();s.observe({x:.9,y:.5,vx:0,vy:0},[],0);r=s.step(0.05);ok(r.pan>0&&r.pan<=0.45,'arranca con limite de aceleracion');for(let t=.1;t<.6;t+=.05)r=s.step(t);ok(r.pan>0.5,'gira hacia la pelota a la derecha');
 s=new Seguidor();s.observe(null,[{x:.1,y:.5},{x:.2,y:.5},{x:.15,y:.5}],0);for(let t=0;t<.8;t+=.05)r=s.step(t);ok(r.pan<0&&r.kind==='jugadores','sin pelota sigue a los jugadores');
 s=new Seguidor();s.observe({x:.9,y:.5,vx:0,vy:0},[],0);for(let t=0;t<.5;t+=.05)s.step(t);for(let t=.5;t<3;t+=.05)r=s.step(t);ok(r.pan===0&&r.kind==='quieto','sin nada reciente frena y se queda quieto');
 s=new Seguidor();const a=new Seguidor();s.observe({x:.6,y:.5,vx:.5,vy:0},[],0);a.observe({x:.6,y:.5,vx:0,vy:0},[],0);ok(s.aim(.3).x>a.aim(.3).x,'adelanta el giro segun la velocidad y el retraso');
 const b=new BallTracker();b.update([{x:.2,y:.2,conf:.9}],0);ok(b.update([{x:.25,y:.2,conf:.9}],.1).vx>0,'el tracker estima la velocidad de la pelota');
}
export function runTests(){let n=0;const ok=(v,m)=>{if(!v)throw Error(m);n++};const obs=(id,t,conf=1,visible=true)=>({id,time:t,fresh:true,visible,conf,center:1,players:6});
let d=new Director();d.sync('A',0);ok(d.update([obs('A',1,.45),obs('B',1)],1)===null,'respetar permanencia');
ok(d.update([obs('A',3,.45),obs('B',3)],3)===null,'esperar confirmación');let r=d.update([obs('A',3.7,.45),obs('B',3.7)],3.7);ok(r?.id==='B','cambiar por ventaja');ok(d.current==='A','no confirmar antes de OBS');d.sync(r.id,3.7);ok(d.current==='B','confirmar escena');
d=new Director();d.sync('A',0);ok(!d.update([obs('A',4,.9),obs('B',4,1)],4),'no cambiar por diferencia pequeña');
d=new Director();d.sync('A',0);d.update([obs('A',1.6,0,false),obs('B',1.6)],1.6);d.update([obs('A',2,0,false),obs('B',2)],2);ok(d.update([obs('A',2.2,0,false),obs('B',2.2)],2.2)?.id==='B','salida permite cambio antes de 3s');
d=new Director();d.sync('A',0);d.update([obs('A',.2,0,false),obs('B',.2)],.2);d.update([obs('A',.6,0,false),obs('B',.6)],.6);ok(!d.update([obs('A',.8,0,false),obs('B',.8)],.8),'pelota perdida no corta antes de 1,5 s al aire');
d=new Director();d.sync('A',0);ok(!d.update([obs('A',1,0,false),obs('B',0)],1),'rechazar señales vencidas');ok(!d.update([obs('A',1,0,false),obs('B',2)],1),'rechazar señal del futuro');
d=new Director();d.sync('A',0);ok(!d.update([obs('A',5,0,false),obs('B',5,0,false)],5),'sin pelota mantener');
let b=new BallTracker();ok(!b.update([{x:.2,y:.2,conf:.9}],0),'evitar falso positivo de un cuadro');ok(!!b.update([{x:.21,y:.2,conf:.9}],.1),'confirmar balón consistente');ok(!b.update([],1),'no inventar balón perdido');seguidorTests(ok);prediccionTests(ok);return n;}

// Prediccion (prediccion.mjs) con el simulador: gimbal real con 150 ms de retraso, detector a 10 imagenes/s.
function prediccionTests(ok){
 const real={latencia:.15,campoPan:.8,campoTilt:.8,tau:.1,latenciaCamara:.05};
 const correr=(o,s)=>{reiniciarAzar(7);return simular({duracion:4,fps:10,real,desde:1,...o,seguidor:s});};
 // 1. pelota rectilinea (0.6 anchos/s): con prediccion el error de apuntado baja a menos de la mitad
 let p=t=>({x:.5+.6*t,y:.5});let v=correr({pelota:p},'viejo'),q=correr({pelota:p},'predictivo');
 ok(q.media<0.5*v.media&&q.media<0.1&&q.fuera===0,'prediccion: pelota recta centrada (error '+(q.media*100).toFixed(1)+' % vs '+(v.media*100).toFixed(1)+' %)');
 // 2. rebote: reacciona antes que el seguidor viejo y no pierde la pelota del cuadro
 p=t=>({x:t<2?.5+.45*t:1.4-.45*(t-2),y:.5+.1*Math.sin(t)});v=correr({pelota:p},'viejo');q=correr({pelota:p},'predictivo');
 const giro=r=>r.registro.find(x=>x.t>2&&x.pan<0)?.t??9;ok(q.fuera===0&&giro(q)<giro(v),'prediccion: rebote, invierte el giro antes ('+giro(q).toFixed(2)+' s vs '+giro(v).toFixed(2)+' s)');
 // 3. oclusion de 0.5 s: sigue girando con la prediccion y la retoma al reaparecer
 p=t=>({x:.5+.5*t,y:.5});const oc=t=>t>=2&&t<2.5?null:p(t);q=correr({pelota:oc,verdad:p},'predictivo');
 const dur=q.registro.filter(x=>x.t>=2.15&&x.t<2.5);ok(dur.some(x=>x.kind==='prediccion')&&dur.every(x=>x.pan>0.2),'prediccion: oclusion de 0,5 s sigue girando');
 ok(q.media<0.1&&q.fuera===0,'prediccion: oclusion, error medio bajo ('+(q.media*100).toFixed(1)+' %)');
 // 4. detecciones falsas (60 % de las imagenes, en cualquier parte, confianza 0.5-0.8): no se roban la pista
 q=correr({pelota:p,falsos:()=>rnd()<.6?[{x:rnd(),y:rnd(),conf:.5+.3*rnd()}]:[]},'predictivo');const limpio=correr({pelota:p},'predictivo');
 ok(q.media<limpio.media+0.03&&q.fuera===0,'prediccion: rechaza detecciones falsas ('+(q.media*100).toFixed(1)+' % vs '+(limpio.media*100).toFixed(1)+' % sin falsas)');
 // 5. pelota perdida 3 s con jugadores a un lado: pasa suave al centro de los jugadores (sin saltos del objetivo)
 const jug=[{x:.2,y:.6},{x:.3,y:.65},{x:.25,y:.55}];
 q=correr({pelota:t=>t<1.5?{x:.6,y:.5}:null,jugadores:()=>jug,duracion:4.5,desde:9},'predictivo');
 // salto del objetivo en coordenadas de la cancha (imagen + posicion de la camara)
 let salto=0,prev=null;for(const x of q.registro.filter(x=>x.t>=1.5)){const w=x.target&&{x:x.target.x+x.C.x,y:x.target.y+x.C.y};if(w&&prev)salto=Math.max(salto,Math.hypot(w.x-prev.x,w.y-prev.y));prev=w;}
 const fin=q.registro.at(-1),kinds=new Set(q.registro.map(x=>x.kind));
 ok(fin.kind==='jugadores'&&kinds.has('mezcla')&&salto<0.06,'prediccion: sin pelota pasa suave a los jugadores (salto max '+salto.toFixed(3)+')');
 let dpan=0;for(let i=1;i<q.registro.length;i++)dpan=Math.max(dpan,Math.abs(q.registro[i].pan-q.registro[i-1].pan));ok(dpan<=6*0.05+1e-6,'prediccion: limite de aceleracion');
 // 6. compensa el giro propio: pelota quieta y gimbal girando a mano -> la pelota no "se mueve" en el filtro
 class Manual extends SeguidorPredictivo{step(t){super.step(t);return {pan:.5,tilt:0,kind:'manual'};}}
 const m=new Manual({latencia:.15,campoPan:.8,tauGimbal:.1});reiniciarAzar(7);simular({pelota:()=>({x:.9,y:.5}),duracion:1.2,fps:10,real,seguidor:m});
 const s0=new Manual({latencia:.15,campoPan:1e-9,tauGimbal:.1});reiniciarAzar(7);simular({pelota:()=>({x:.9,y:.5}),duracion:1.2,fps:10,real,seguidor:s0});
 ok(m.kx&&Math.abs(m.kx.v)<0.1&&Math.abs(s0.kx.v)>0.25,'prediccion: descuenta el giro del gimbal (v '+m.kx.v.toFixed(2)+' vs '+s0.kx.v.toFixed(2)+' sin descontar)');
 // 7. ordenes registradas en cero (puente apagado): no inventa giro; objetivo de la pelota en la imagen tal cual
 const z=new SeguidorPredictivo();for(let t=0;t<1;t+=.05){z.step(t);z.registrar(0,0,t);if(Math.round(t*20)%2===0)z.observe(null,[],t,[{x:.8,y:.5,conf:.9}]);}
 ok(Math.abs(z.giroEn(1).ox)<1e-9&&Math.abs(z.target.x-.8)<0.02,'prediccion: sin puente no supone giro');
 // 8. pelota a menos de la zona muerta: quieto
 const c=new SeguidorPredictivo();let r;for(let t=0;t<1;t+=.05){if(Math.round(t*20)%2===0)c.observe(null,[],t,[{x:.52,y:.5,conf:.9}]);r=c.step(t);}ok(r.pan===0&&r.tilt===0,'prediccion: zona muerta');
}
