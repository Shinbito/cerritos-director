// Reglas causales: solo usan detecciones presentes y anteriores.
export const defaults={minHold:3,margin:18,confirm:0.6,lossGrace:0.3,maxAge:0.65,ballThreshold:0.45};
export function score(o){if(!o||!o.fresh)return 0;return (o.visible?65*o.conf+20*o.center:0)+15*Math.min(o.players/6,1);}
export class Director {
 constructor(options={}){this.c={...defaults,...options};this.current=null;this.since=0;this.challenger=null;this.challengeSince=0;this.lostSince=null;}
 sync(id,t){if(this.current!==id){this.current=id;this.since=t;this.challenger=null;this.lostSince=null;}}
 update(obs,t){const a=obs.map(o=>({...o,fresh:t-o.time<=this.c.maxAge&&o.time<=t}));const cur=a.find(o=>o.id===this.current);const best=a.filter(o=>o.fresh&&o.visible).sort((a,b)=>score(b)-score(a))[0];
 if(cur?.fresh&&cur.visible)this.lostSince=null;else this.lostSince??=t;
 if(!best||best.id===this.current){this.challenger=null;return null;}
 const emergency=!cur?.fresh||(this.lostSince!==null&&t-this.lostSince>=this.c.lossGrace);
 if(!emergency&&(t-this.since<this.c.minHold||score(best)-score(cur)<this.c.margin)){this.challenger=null;return null;}
 if(this.challenger!==best.id){this.challenger=best.id;this.challengeSince=t;}
 if(t-this.challengeSince<(emergency?0.15:this.c.confirm))return null;
 return {id:best.id,reason:emergency?'pelota perdida o señal vencida':'ventaja sostenida',score:score(best)};
 }
}
export class BallTracker {
 constructor(){this.last=null;this.time=-Infinity;this.hits=0;}
 update(candidates,t){const near=this.last&&t-this.time<0.4;const valid=candidates.filter(b=>b.conf>=0.45&&Number.isFinite(b.x)&&Number.isFinite(b.y));
 valid.sort((a,b)=>(b.conf-(near?Math.hypot(b.x-this.last.x,b.y-this.last.y):0))-(a.conf-(near?Math.hypot(a.x-this.last.x,a.y-this.last.y):0)));
 const b=valid[0];if(!b){if(t-this.time>0.3)this.hits=0;return null;}
 const consistent=near&&Math.hypot(b.x-this.last.x,b.y-this.last.y)<0.3;this.hits=consistent?this.hits+1:1;this.last=b;this.time=t;return this.hits>=2?b:null;
 }
}
export function observation(id,frame,roi,time){const b=frame.ball;const inside=b&&b.x>=roi.x&&b.x<=roi.x+roi.w&&b.y>=roi.y&&b.y<=roi.y+roi.h;const bx=inside?(b.x-roi.x)/roi.w:0.5,by=inside?(b.y-roi.y)/roi.h:0.5;return {id,time,fresh:true,visible:!!inside,conf:inside?b.conf:0,center:inside?Math.max(0,1-Math.hypot(bx-0.5,by-0.5)/0.707):0,players:frame.players.filter(p=>p.x>=roi.x&&p.x<=roi.x+roi.w&&p.y>=roi.y&&p.y<=roi.y+roi.h).length,bx,by};}
export class Gimbal {
 constructor(){this.x=0.175;this.y=0.175;this.vx=0;this.vy=0;}
 update(ball,dt){dt=Math.max(0,Math.min(dt,0.1));let tx=0,ty=0;if(ball){const ex=(ball.x-this.x)/0.65-0.5,ey=(ball.y-this.y)/0.65-0.5;tx=Math.abs(ex)>0.09?Math.max(-0.3,Math.min(0.3,ex*0.8)):0;ty=Math.abs(ey)>0.09?Math.max(-0.2,Math.min(0.2,ey*0.5)):0;}const ramp=(v,t)=>v+Math.max(-dt*0.6,Math.min(dt*0.6,t-v));this.vx=ramp(this.vx,tx);this.vy=ramp(this.vy,ty);this.x=Math.max(0,Math.min(0.35,this.x+this.vx*dt));this.y=Math.max(0,Math.min(0.35,this.y+this.vy*dt));return {x:this.x,y:this.y,w:0.65,h:0.65};}
}
