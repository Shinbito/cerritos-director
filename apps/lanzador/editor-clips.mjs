import {crearReproductor} from './reproductor.mjs';
export function crearEditor({api,error,alGuardar}){
 const modal=document.createElement('dialog');modal.className='editor-clip';modal.setAttribute('aria-label','Editar recorte');document.body.append(modal);
 let clip=null,player=null,limite=null,generacion=0;
 const titulo=document.createElement('h1');titulo.textContent='Recortar jugada';const nombre=document.createElement('p');nombre.className='suave';
 const visor=document.createElement('div'),timeline=document.createElement('div');timeline.className='timeline';
 const miniaturas=document.createElement('div');miniaturas.className='miniaturas';timeline.append(miniaturas);
 const seleccion=document.createElement('div');seleccion.className='seleccion-recorte';timeline.append(seleccion);
 const campos=document.createElement('div');campos.className='tiempos-recorte';const rangos=[],numeros=[];
 const duracion=document.createElement('output');duracion.className='duracion-recorte';
 for(const [i,texto] of ['Inicio','Fin'].entries()){
  const rango=document.createElement('input');rango.type='range';rango.min=0;rango.setAttribute('aria-label',texto+' del recorte');rango.className=i?'manija fin':'manija inicio';
  const label=document.createElement('label');label.textContent=texto+' (s)';const numero=document.createElement('input');numero.type='number';numero.min=0;numero.setAttribute('aria-label',texto+' en segundos');label.append(numero);campos.append(label);rangos.push(rango);numeros.push(numero);timeline.append(rango);
  rango.oninput=()=>cambiar(i,+rango.value);numero.onchange=()=>cambiar(i,+numero.value);
 }
 campos.append(duracion);
 const acciones=document.createElement('div');acciones.className='barra';const estado=document.createElement('p');estado.className='suave';estado.setAttribute('role','status');
 function boton(texto,fn){const b=document.createElement('button');b.textContent=texto;b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){estado.textContent=e.message;error(e);}finally{b.disabled=false;}};acciones.append(b);return b;}
 boton('Probar recorte',()=>{player.video.currentTime=+rangos[0].value;limite=+rangos[1].value;return player.video.play();});
 const guardar=boton('Guardar',async()=>{
  acciones.inert=true;estado.textContent='Guardando recorte…';
  try{await api('/clips/editar',{id:clip.id,inicio:+rangos[0].value,fin:+rangos[1].value});await api('/clips/confirmar',{id:clip.id});modal.close();await alGuardar();}finally{acciones.inert=false;}
 });guardar.className='principal';
 boton('Cancelar',async()=>{await api('/clips/cancelar',{id:clip.id});modal.close();});
 modal.append(titulo,nombre,visor,timeline,campos,acciones,estado);
 modal.onclose=()=>{generacion++;player?.video.pause();};addEventListener('keydown',e=>{if(modal.open)player?.teclado(e);});
 function cambiar(i,valor){
  const paso=1/(clip.fps||60),otro=+rangos[1-i].value;
  valor=Number.isFinite(valor)?valor:0;rangos[i].value=i?Math.min(clip.duracion,Math.max(otro+paso,valor)):Math.max(0,Math.min(otro-paso,valor));
  for(let n=0;n<2;n++)numeros[n].value=(+rangos[n].value).toFixed(3);
  duracion.textContent=(+rangos[1].value-+rangos[0].value).toFixed(2)+' s de clip';
  seleccion.style.left=(100*+rangos[0].value/clip.duracion)+'%';seleccion.style.right=(100-100*+rangos[1].value/clip.duracion)+'%';
  player.video.pause();limite=null;player.video.currentTime=+rangos[i].value;
 }
 async function dibujarMiniaturas(token){
  const video=document.createElement('video');video.muted=true;video.preload='auto';video.src=player.video.src;
  const esperar=evento=>new Promise((ok,fail)=>{const t=setTimeout(()=>fin(Error('Sin miniatura')),4000);const fin=e=>{clearTimeout(t);video.removeEventListener(evento,bueno);video.removeEventListener('error',malo);e?fail(e):ok();};const bueno=()=>fin();const malo=()=>fin(Error('Sin imagen'));video.addEventListener(evento,bueno,{once:true});video.addEventListener('error',malo,{once:true});});
  try{await esperar('loadedmetadata');for(let i=0;i<8&&token===generacion;i++){
   const listo=esperar('seeked');video.currentTime=Math.max(.001,Math.min(video.duration-.03,(i+.5)*video.duration/8));await listo;
   if(token!==generacion)break;const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;canvas.getContext('2d').drawImage(video,0,0,160,90);miniaturas.append(canvas);
  }}catch{}finally{video.removeAttribute('src');video.load();}
 }
 return {abrir(c){
  clip=c;nombre.textContent=c.archivo;estado.textContent='Arrastra las manijas amarillas para elegir el inicio y el fin.';miniaturas.replaceChildren();player?.video.pause();player=crearReproductor({src:'/clips/archivo/'+encodeURIComponent(c.archivo),fps:c.fps});visor.replaceChildren(player.elemento);
  player.video.ontimeupdate=()=>{if(limite!==null&&player.video.currentTime>=limite){player.video.pause();player.video.currentTime=limite;limite=null;}};
  for(let i=0;i<2;i++){rangos[i].max=numeros[i].max=c.duracion;rangos[i].step=numeros[i].step=1/(c.fps||60);rangos[i].value=i?c.duracion:0;}
  cambiar(0,0);modal.showModal();dibujarMiniaturas(++generacion);
 }};
}
