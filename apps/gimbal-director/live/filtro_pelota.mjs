// Filtros de candidatos de pelota para el seguidor (modo Suave; opcionales en Preciso):
//  - fuera de la cancha: con la calibracion del gimbal (metros <-> mundo, calibracion_gimbal.mjs) se pasa cada candidato
//    a metros y se descarta si cae fuera de la cancha + margen (o sobre el horizonte).
//  - estaticos: un "balon" que no se mueve en varios segundos y esta lejos del juego (centro de jugadores) es un objeto
//    de fondo (cartel, bolso, auto rojo detras de la reja): se ignora mientras siga ahi.
// Coordenadas "mundo" del seguidor (anchos/altos de la imagen a zoom normal; ver prediccion.mjs).
import {aplicarH,invertirH,angulos,CANCHA} from './calibracion_gimbal.mjs';

// mundo -> metros (inversa de aMundo). null si el punto mira sobre el horizonte o no hay modelo.
export function aMetros(m,wx,wy){if(!m)return null;
 if(m.tipo==='homografia'){const Hi=invertirH(m.H);return Hi?aplicarH(Hi,wx,wy):null;}
 const p=Array.isArray(m.p)?m.p:['cx','cy','h','a','kx','b','ky'].map(k=>m.p[k]);const [cx,cy,h,a,kx,b,ky]=p,c=m.cancha||CANCHA;
 const az=(wx-a)/kx,el=(wy-b)/ky;if(!(el>0.005))return null;
 const base=angulos(p,c.largo/2,c.ancho/2,c).base,dist=h/Math.tan(el),rumbo=base+az;
 return {x:cx+dist*Math.sin(rumbo),y:cy-dist*Math.cos(rumbo)};}

// fn(wx,wy,t) -> true si hay que DESCARTAR el candidato. aMetrosFn(wx,wy,t) -> {x,y} en metros, o null/undefined si no se
// sabe (sin calibracion, o el punto esta sobre el horizonte: un globo alto) y entonces NO se descarta.
// La pelota se proyecta al piso: una pelota en el aire cae "mas lejos"; el margen lo tolera.
export function filtroCancha(aMetrosFn,{largo=28,ancho=15,margen=3}={}){
 return (wx,wy,t)=>{const q=aMetrosFn(wx,wy,t);if(!q||!Number.isFinite(q.x)||!Number.isFinite(q.y))return false;
  return q.x<-margen||q.x>largo+margen||q.y<-margen||q.y>ancho+margen;};}

export const estaticosDefaults={radio:0.03,tras:2,distJuego:0.25,olvido:1.5};
export class FiltroEstaticos{
 constructor(o={}){this.c={...estaticosDefaults,...o};this.grupos=[];}
 // lista: [{x,y,...}] en mundo; t: hora; juego: {x,y} centro de los jugadores en mundo o null. Devuelve los que quedan.
 filtrar(lista,t,juego){const c=this.c;this.grupos=this.grupos.filter(g=>t-g.ult<=c.olvido);const quedan=[];
  for(const z of lista){let g=this.grupos.find(g=>Math.hypot(z.x-g.x,(z.y-g.y)*9/16)<=c.radio);
   if(!g){g={x:z.x,y:z.y,ini:t,ult:t};this.grupos.push(g);}else{g.ult=t;g.x+=(z.x-g.x)*0.2;g.y+=(z.y-g.y)*0.2;}
   // sin jugadores a la vista no se sabe donde esta el juego: no se descarta nada
   const lejos=!!juego&&Math.hypot(z.x-juego.x,(z.y-juego.y)*9/16)>c.distJuego;
   g.estatico=t-g.ini>=c.tras&&lejos;if(!g.estatico)quedan.push(z);}
  if(this.grupos.length>40)this.grupos.splice(0,this.grupos.length-40);return quedan;}
 estaticos(){return this.grupos.filter(g=>g.estatico).map(g=>({x:g.x,y:g.y}));}
}
