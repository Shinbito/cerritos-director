import {Director,BallTracker} from './engine.mjs';
export function runTests(){let n=0;const ok=(v,m)=>{if(!v)throw Error(m);n++};const obs=(id,t,conf=1,visible=true)=>({id,time:t,fresh:true,visible,conf,center:1,players:6});
let d=new Director();d.sync('A',0);ok(d.update([obs('A',1,.45),obs('B',1)],1)===null,'respetar permanencia');
ok(d.update([obs('A',3,.45),obs('B',3)],3)===null,'esperar confirmación');let r=d.update([obs('A',3.7,.45),obs('B',3.7)],3.7);ok(r?.id==='B','cambiar por ventaja');ok(d.current==='A','no confirmar antes de OBS');d.sync(r.id,3.7);ok(d.current==='B','confirmar escena');
d=new Director();d.sync('A',0);ok(!d.update([obs('A',4,.9),obs('B',4,1)],4),'no cambiar por diferencia pequeña');
d=new Director();d.sync('A',0);d.update([obs('A',.2,0,false),obs('B',.2)],.2);d.update([obs('A',.6,0,false),obs('B',.6)],.6);ok(d.update([obs('A',.8,0,false),obs('B',.8)],.8)?.id==='B','salida permite cambio antes de 3s');
d=new Director();d.sync('A',0);ok(!d.update([obs('A',1,0,false),obs('B',0)],1),'rechazar señales vencidas');ok(!d.update([obs('A',1,0,false),obs('B',2)],1),'rechazar señal del futuro');
d=new Director();d.sync('A',0);ok(!d.update([obs('A',5,0,false),obs('B',5,0,false)],5),'sin pelota mantener');
let b=new BallTracker();ok(!b.update([{x:.2,y:.2,conf:.9}],0),'evitar falso positivo de un cuadro');ok(!!b.update([{x:.21,y:.2,conf:.9}],.1),'confirmar balón consistente');ok(!b.update([],1),'no inventar balón perdido');return n;}
