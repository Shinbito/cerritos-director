import {Director,BallTracker,Seguidor} from './engine.mjs';
function seguidorTests(ok){
 let s=new Seguidor();s.observe({x:.52,y:.58,vx:0,vy:0},[],0);let r;for(let t=0;t<1;t+=.05)r=s.step(t);ok(r.pan===0&&r.tilt===0,'zona muerta: pelota casi al centro no mueve');
 s=new Seguidor();s.observe({x:.9,y:.58,vx:0,vy:0},[],0);r=s.step(0.05);ok(r.pan>0&&r.pan<=0.16,'arranca suave (limite de aceleracion)');for(let t=.1;t<.6;t+=.05)r=s.step(t);ok(r.pan>0.5,'gira hacia la pelota a la derecha');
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
let b=new BallTracker();ok(!b.update([{x:.2,y:.2,conf:.9}],0),'evitar falso positivo de un cuadro');ok(!!b.update([{x:.21,y:.2,conf:.9}],.1),'confirmar balón consistente');ok(!b.update([],1),'no inventar balón perdido');seguidorTests(ok);return n;}
