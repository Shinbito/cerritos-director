// Modulo del navegador: el MJPEG vive en <img>; el canvas solo dibuja metadatos.
import {dibujarSeguimiento} from './seguimiento.mjs';
export function conectarVivo(recibir){const stream=new EventSource('/vivo/eventos');let n=0,desde=performance.now();stream.onmessage=e=>{const d=JSON.parse(e.data);n++;const ahora=performance.now();if(ahora-desde>=1000){stream.fps=n*1000/(ahora-desde);n=0;desde=ahora;}recibir({...d,transporte_ms:Math.max(0,Date.now()-d.enviado_ms),json_fps:stream.fps||0});};return stream;}
export function pintarVideo(box,{puerto,id,conectado,camara,gimbal,activa,seguimiento,demo=false}){
 if(document.hidden)return;
 const im=box.querySelector('.video img'),cv=box.querySelector('canvas');const ahora=Date.now();
 const url=puerto?'/vivo/camara/'+puerto:id?'/vivo/respaldo/'+encodeURIComponent(id)+'.jpg':null;
 if((!url||!conectado)&&!demo){if(im.hasAttribute('src'))im.removeAttribute('src');delete im.dataset.url;delete im.dataset.dibujo;cv.getContext('2d').clearRect(0,0,cv.width,cv.height);return;}
 if(demo){if(im.hasAttribute('src'))im.removeAttribute('src');}else if(puerto){
  if(im.dataset.url!==url||im.dataset.fallo&&ahora-Number(im.dataset.fallo)>3000){im.dataset.url=url;delete im.dataset.fallo;im.onerror=()=>im.dataset.fallo=String(Date.now());im.src=url;}
 }else if(!im.dataset.cargando&&ahora-Number(im.dataset.ultimo||0)>=500){im.dataset.cargando='1';im.onload=im.onerror=()=>{delete im.dataset.cargando;im.dataset.ultimo=String(Date.now());};im.src=url+'?t='+ahora;}
 const W=Math.max(1,im.clientWidth),H=Math.max(1,im.clientHeight);const firma=JSON.stringify([W,H,im.naturalWidth,im.naturalHeight,camara?.personas,camara?.balon,activa,gimbal?.personas,gimbal?.balon,seguimiento]);if(im.dataset.dibujo===firma)return;im.dataset.dibujo=firma;if(cv.width!==W)cv.width=W;if(cv.height!==H)cv.height=H;const x=cv.getContext('2d');x.clearRect(0,0,W,H);
 const nw=im.naturalWidth||1280,nh=im.naturalHeight||720,escala=Math.min(W/nw,H/nh),w=nw*escala,h=nh*escala,ox=(W-w)/2,oy=(H-h)/2;
 x.lineWidth=2;x.strokeStyle='#b8c0c1';const k=camara;
 if(k)for(const p of k.personas||[])x.strokeRect(ox+p[0]*w,oy+p[1]*h,(p[2]-p[0])*w,(p[3]-p[1])*h);
 else if(activa)for(const p of gimbal?.personas||[])x.strokeRect(ox+(p.x-p.w/2)*w,oy+(p.y-p.h/2)*h,p.w*w,p.h*h);
 const balon=k?.balon||(activa?gimbal?.balon:null);if(balon){x.strokeStyle='#ff685f';x.lineWidth=3;x.beginPath();x.arc(ox+balon.x*w,oy+balon.y*h,12,0,7);x.stroke();}
 if(activa&&seguimiento)dibujarSeguimiento(x,seguimiento,{w,h,ox,oy});
}
