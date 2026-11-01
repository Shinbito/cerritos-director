// Reglas causales: solo usan detecciones presentes y anteriores.
export const defaults={minHoldLoss:1.5,minHold:3,margin:18,confirm:0.6,lossGrace:0.3,maxAge:0.65,ballThreshold:0.45};
export function score(o){if(!o||!o.fresh)return 0;return (o.visible?65*o.conf+20*o.center:0)+15*Math.min(o.players/6,1);}
export class Director {
 constructor(options={}){this.c={...defaults,...options};this.current=null;this.since=0;this.challenger=null;this.challengeSince=0;this.lostSince=null;}
 sync(id,t){if(this.current!==id){this.current=id;this.since=t;this.challenger=null;this.lostSince=null;}}
 update(obs,t){const a=obs.map(o=>({...o,fresh:t-o.time<=this.c.maxAge&&o.time<=t}));const cur=a.find(o=>o.id===this.current);const best=a.filter(o=>o.fresh&&o.visible).sort((a,b)=>score(b)-score(a))[0];
 if(cur?.fresh&&cur.visible)this.lostSince=null;else this.lostSince??=t;
 if(!best||best.id===this.current){this.challenger=null;return null;}
 // pelota perdida: se puede cortar antes de minHold, pero nunca antes de minHoldLoss (si no, parpadea entre camaras)
 const emergency=t-this.since>=this.c.minHoldLoss&&(!cur?.fresh||(this.lostSince!==null&&t-this.lostSince>=this.c.lossGrace));
 if(!emergency&&(t-this.since<this.c.minHold||score(best)-score(cur)<this.c.margin)){this.challenger=null;return null;}
 if(this.challenger!==best.id){this.challenger=best.id;this.challengeSince=t;}
 if(t-this.challengeSince<(emergency?0.15:this.c.confirm))return null;
 return {id:best.id,reason:emergency?'pelota perdida o señal vencida':'ventaja sostenida',score:score(best)};
 }
}
export class BallTracker {
 constructor(){this.last=null;this.time=-Infinity;this.hits=0;this.vx=0;this.vy=0;}
 update(candidates,t){const near=this.last&&t-this.time<0.4;const valid=candidates.filter(b=>b.conf>=0.45&&Number.isFinite(b.x)&&Number.isFinite(b.y));
 valid.sort((a,b)=>(b.conf-(near?Math.hypot(b.x-this.last.x,b.y-this.last.y):0))-(a.conf-(near?Math.hypot(a.x-this.last.x,a.y-this.last.y):0)));
 const b=valid[0];if(!b){if(t-this.time>0.3)this.hits=0;return null;}
 const consistent=near&&Math.hypot(b.x-this.last.x,b.y-this.last.y)<0.3;
 // velocidad suavizada (fraccion de imagen por segundo): sirve para adelantar el giro y compensar el retraso
 if(consistent&&t>this.time){const k=0.5;this.vx=k*(b.x-this.last.x)/(t-this.time)+(1-k)*this.vx;this.vy=k*(b.y-this.last.y)/(t-this.time)+(1-k)*this.vy;}else{this.vx=0;this.vy=0;}
 this.hits=consistent?this.hits+1:1;this.last=b;this.time=t;return this.hits>=2?{...b,vx:this.vx,vy:this.vy}:null;
 }
}
// Seguimiento en vivo del gimbal: decide A DONDE apuntar y con que velocidad, separado de la deteccion.
// Objetivo: la pelota (adelantada por su velocidad y el retraso medido); si no hay pelota, el centro de los jugadores;
// si no hay nada reciente, se queda quieto (no vuelve al centro: la jugada suele seguir donde estaba).
// Ajuste del usuario (01-11): pelota SIEMPRE al centro y reaccion rapida: zona muerta chica (3 %), ganancia alta,
// aceleracion rapida (slew 8/s) y poco suavizado. Si con el gimbal real oscila (se pasa de un lado a otro), bajar gain o
// slew en config.json -> "seguidor": {...}.
export const seguidorDefaults={tiltTarget:0.5,deadzone:0.03,gain:3.5,tiltGain:2.5,maxSpeed:1,slew:8,smooth:0.6,ballHold:0.6,playersHold:1.2,maxLead:0.5};
export class Seguidor {
 constructor(o={}){this.c={...seguidorDefaults,...o};this.ball=null;this.players=null;this.target=null;this.pan=0;this.tilt=0;this.last=null;}
 // ball: {x,y,vx,vy} confirmado por BallTracker o null; players: [{x,y}]; t: hora de la IMAGEN (no de la deteccion)
 observe(ball,players,t){if(ball)this.ball={...ball,t};if(players?.length>=2){const xs=players.map(p=>p.x).sort((a,b)=>a-b),ys=players.map(p=>p.y).sort((a,b)=>a-b);
  // mediana: un jugador suelto en un borde no arrastra la camara
  this.players={x:xs[xs.length>>1],y:ys[ys.length>>1],t};}}
 aim(t){const c=this.c;const b=this.ball&&t-this.ball.t<=c.ballHold?this.ball:null;
  if(b){const lead=Math.min(c.maxLead,t-b.t);return {x:b.x+b.vx*lead,y:b.y+b.vy*lead,kind:'pelota'};}
  const p=this.players&&t-this.players.t<=c.playersHold?this.players:null;return p?{x:p.x,y:p.y,kind:'jugadores'}:null;}
 // devuelve {pan,tilt} en [-1,1] (velocidad); llamar seguido (20 veces por segundo) aunque no haya deteccion nueva
 step(t){const c=this.c;const dt=this.last===null?0.05:Math.max(0,Math.min(0.2,t-this.last));this.last=t;const a=this.aim(t);
  if(a){const x=Math.max(0,Math.min(1,a.x)),y=Math.max(0,Math.min(1,a.y));this.target=this.target?{x:this.target.x+(x-this.target.x)*c.smooth,y:this.target.y+(y-this.target.y)*c.smooth,kind:a.kind}:{x,y,kind:a.kind};}else this.target=null;
  const want=v=>Math.abs(v)<=c.deadzone?0:Math.sign(v)*(Math.abs(v)-c.deadzone);
  const tp=this.target?Math.max(-c.maxSpeed,Math.min(c.maxSpeed,want(this.target.x-0.5)*c.gain)):0;
  const tt=this.target?Math.max(-c.maxSpeed,Math.min(c.maxSpeed,want(this.target.y-c.tiltTarget)*c.tiltGain)):0;
  // limite de aceleracion: sin tirones al arrancar, frenar o cambiar de lado
  const ramp=(v,w)=>v+Math.max(-c.slew*dt,Math.min(c.slew*dt,w-v));this.pan=ramp(this.pan,tp);this.tilt=ramp(this.tilt,tt);
  return {pan:+this.pan.toFixed(3),tilt:+this.tilt.toFixed(3),kind:this.target?.kind||'quieto'};}
}
export function observation(id,frame,roi,time){const b=frame.ball;const inside=b&&b.x>=roi.x&&b.x<=roi.x+roi.w&&b.y>=roi.y&&b.y<=roi.y+roi.h;const bx=inside?(b.x-roi.x)/roi.w:0.5,by=inside?(b.y-roi.y)/roi.h:0.5;return {id,time,fresh:true,visible:!!inside,conf:inside?b.conf:0,center:inside?Math.max(0,1-Math.hypot(bx-0.5,by-0.5)/0.707):0,players:frame.players.filter(p=>p.x>=roi.x&&p.x<=roi.x+roi.w&&p.y>=roi.y&&p.y<=roi.y+roi.h).length,bx,by};}
export class Gimbal {
 constructor(){this.x=0.175;this.y=0.175;this.vx=0;this.vy=0;}
 update(ball,dt){dt=Math.max(0,Math.min(dt,0.1));let tx=0,ty=0;if(ball){const ex=(ball.x-this.x)/0.65-0.5,ey=(ball.y-this.y)/0.65-0.5;tx=Math.abs(ex)>0.09?Math.max(-0.3,Math.min(0.3,ex*0.8)):0;ty=Math.abs(ey)>0.09?Math.max(-0.2,Math.min(0.2,ey*0.5)):0;}const ramp=(v,t)=>v+Math.max(-dt*0.6,Math.min(dt*0.6,t-v));this.vx=ramp(this.vx,tx);this.vy=ramp(this.vy,ty);this.x=Math.max(0,Math.min(0.35,this.x+this.vx*dt));this.y=Math.max(0,Math.min(0.35,this.y+this.vy*dt));return {x:this.x,y:this.y,w:0.65,h:0.65};}
}
