import {crearReproductor} from './reproductor.mjs';
import {fuentesClip} from './angulos.mjs';
export function verClip(c,diseno=null) {
 const modal=document.createElement('dialog');modal.className='preview-clip';modal.setAttribute('aria-label',diseno?'Al aire · DEMO · diseño '+diseno:'Ver jugada');
 const titulo=document.createElement('h1');titulo.textContent=diseno?'AL AIRE · DEMO · diseño '+diseno:'Ver jugada';
 const nombre=document.createElement('p');nombre.className='suave';
 const escenario=document.createElement('div');escenario.className='escenario-preview'+(diseno?' diseno-'+diseno:'');
 const fuentes=fuentesClip(c);let indice=0;
 const p=crearReproductor({fps:c.fps});escenario.append(p.elemento);
 if(diseno){const vivo=document.createElement('div');vivo.className='vivo-demo';vivo.textContent='VIVO · DEMO';escenario.append(vivo);}
 function cargar(){const f=fuentes[indice];nombre.textContent=c.rotulo+' · '+f.camara+' · '+(indice+1)+' / '+fuentes.length;p.video.src='/clips/archivo/'+encodeURIComponent(f.archivo)+(c.fixture?'?fixture='+encodeURIComponent(c.fixture):'');p.video.onloadedmetadata=()=>{p.video.currentTime=f.inicio;};}
 function siguiente(){if(indice+1<fuentes.length){indice++;cargar();p.video.onloadedmetadata=()=>{p.video.currentTime=fuentes[indice].inicio;p.video.play().catch(()=>{});};}else p.video.pause();}
 p.video.ontimeupdate=()=>{const f=fuentes[indice];if(p.video.currentTime>=f.inicio+f.duracion)siguiente();};p.video.onended=siguiente;
 const cerrar=document.createElement('button');cerrar.textContent='Volver a la cabina';cerrar.className='principal';cerrar.onclick=()=>modal.close();
 const teclado=e=>{if(modal.open)p.teclado(e);};addEventListener('keydown',teclado);
 modal.onclose=()=>{p.video.pause();p.video.removeAttribute('src');p.video.load();removeEventListener('keydown',teclado);modal.remove();};
 modal.append(titulo,nombre,escenario,cerrar);document.body.append(modal);modal.showModal();cargar();
}
