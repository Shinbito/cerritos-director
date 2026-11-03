// Solo lectura. Este modulo no manda ordenes al puente TOKQI.
const limitar=n=>Number.isFinite(n)?Math.max(-1,Math.min(1,n)):0;
const punto=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)?{x:Math.max(0,Math.min(1,p.x)),y:Math.max(0,Math.min(1,p.y))}:null;
export function normalizarSeguimiento(d={},ahora=Date.now()){
 const panel=d.seguimiento||d.gimbal;
 const g=d.director?.gimbal||panel?.gimbal||panel;
 if(!g)return {estado:'SIN DATOS',pan:0,tilt:0,objetivo:null,prediccion:null,balon:null};
 const viejo=g.orden!==undefined;
 const orden=viejo?g.orden:g;
 const atrasado=Number.isFinite(g.enviado_ms)&&ahora-g.enviado_ms>1500;
 const pan=atrasado?0:limitar(orden?.pan),tilt=atrasado?0:limitar(orden?.tilt);
 const clave=String(g.estado||g.kind||'').toLowerCase().replaceAll('_',' ');
 let estado=/camara fija/.test(clave)?'CÁMARA FIJA':/calibr/.test(clave)?'CALIBRANDO':/busc|gran angular/.test(clave)?'BUSCANDO · GRAN ANGULAR':/perdid|lost/.test(clave)?'PELOTA PERDIDA':/sigui|ball|balon|tracking/.test(clave)?'SIGUIENDO':/quiet|stop|idle/.test(clave)?'QUIETO':pan||tilt?'SIGUIENDO':'QUIETO';
 if(viejo&&g.control==='quieto')estado='QUIETO';
 if(atrasado)estado='SIN DATOS';
 return {pan,tilt,estado,objetivo:punto(g.objetivo),prediccion:punto(g.prediccion),balon:punto(g.balon||panel?.balon),camara:g.camara??g.camara_id??panel?.camara,puerto:g.puerto??panel?.puerto,fuente:g.fuente??panel?.fuente,demo:!!g.demo};
}
export function camaraSeguimiento(k,puerto,i,s){
 if(s.puerto!=null)return Number(s.puerto)===Number(puerto);
 if(s.camara!=null)return [k?.id,k?.escena,String(puerto)].includes(String(s.camara));
 if(s.fuente){try{return Number(new URL(s.fuente).port)===Number(puerto);}catch{}}
 return !!k?.gimbal||i===0;
}
export function demoSeguimiento(t){
 const fase=Math.floor(t/4000)%4,a=t/1400;
 return {gimbal:{demo:true,estado:['siguiendo','pelota perdida','buscando','quieto'][fase],pan:fase===3?0:Math.sin(a)*.85,tilt:fase===3?0:Math.cos(a)*.45,balon:fase===0?{x:.5+Math.sin(a)*.2,y:.56}:null,objetivo:{x:.5+Math.sin(a)*.2,y:.56},prediccion:{x:.5+Math.sin(a+.3)*.2,y:.54}}};
}
export function geometriaFlecha(pan,tilt,w,h){
 const intensidad=Math.min(1,Math.hypot(pan,tilt)),norma=Math.hypot(pan,tilt)||1,largo=Math.min(w,h)*.32*intensidad;
 return {x:w/2,y:h/2,dx:pan/norma*largo,dy:tilt/norma*largo,intensidad};
}
export function dibujarSeguimiento(x,s,{w,h,ox=0,oy=0}){
 x.save();x.translate(ox,oy);
 for(const [p,color,nombre] of [[s.balon,'#ff685f','Pelota'],[s.objetivo,'#F7B618','Objetivo'],[s.prediccion,'#66d9ef','Predicción']]){
  if(!p)continue;x.strokeStyle=color;x.fillStyle=color;x.lineWidth=2;x.setLineDash(nombre==='Predicción'?[4,3]:[]);x.beginPath();x.arc(p.x*w,p.y*h,nombre==='Pelota'?12:7,0,Math.PI*2);x.stroke();x.setLineDash([]);x.font='12px Arial';x.fillText(nombre,p.x*w+10,p.y*h-10);
 }
 const f=geometriaFlecha(s.pan,s.tilt,w,h);
 if(f.intensidad>.015){const ang=Math.atan2(f.dy,f.dx),ex=f.x+f.dx,ey=f.y+f.dy;x.strokeStyle='#F7B618';x.fillStyle='#F7B618';x.lineWidth=3+f.intensidad*5;x.beginPath();x.moveTo(f.x,f.y);x.lineTo(ex,ey);x.stroke();x.beginPath();x.moveTo(ex,ey);x.lineTo(ex-16*Math.cos(ang-.5),ey-16*Math.sin(ang-.5));x.lineTo(ex-16*Math.cos(ang+.5),ey-16*Math.sin(ang+.5));x.closePath();x.fill();}
 x.font='bold 13px Arial';x.fillStyle='rgba(20,20,20,.9)';x.fillRect(7,7,Math.min(w-14,340),51);x.fillStyle='#F7B618';x.fillText((s.demo?'DEMO · ':'')+s.estado,15,27);x.fillStyle='#D9D6CC';x.font='12px Arial';x.fillText('Pan '+s.pan.toFixed(2)+' · Tilt '+s.tilt.toFixed(2)+' · solo lectura',15,46);x.restore();
}
