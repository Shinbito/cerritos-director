import {crearReproductor} from './reproductor.mjs';
export function crearEditor({api,error,alGuardar,alConfirmar=null,partes=false}){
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
 // Controles de volumen (dB) y velocidad: se guardan como atributos del clip y se aplican al compilar (no se hornean). Solo en el editor de clips (no en el de partes del partido).
 const avanzado=document.createElement('div');avanzado.className='edicion-avanzada';
 const volNum=document.createElement('input'),volRango=document.createElement('input'),velNum=document.createElement('input');
 if(!partes){
  const volLabel=document.createElement('label');volLabel.textContent='Volumen (dB) ';
  volRango.type='range';volRango.min=-20;volRango.max=20;volRango.step=1;volRango.value=0;volRango.setAttribute('aria-label','Volumen en decibeles');
  volNum.type='number';volNum.min=-60;volNum.max=30;volNum.step=1;volNum.value=0;volNum.setAttribute('aria-label','Volumen en decibeles');
  volRango.oninput=()=>{volNum.value=volRango.value;};volNum.oninput=()=>{const v=Math.max(-20,Math.min(20,+volNum.value||0));volRango.value=v;};
  const volAyuda=document.createElement('span');volAyuda.className='suave';volAyuda.textContent=' 0 = sin cambio';
  volLabel.append(volRango,volNum,volAyuda);
  const velLabel=document.createElement('label');velLabel.textContent='Velocidad ';
  velNum.type='number';velNum.min=0.25;velNum.max=4;velNum.step=0.05;velNum.value=1;velNum.setAttribute('aria-label','Velocidad del video');
  const presets=document.createElement('div');presets.className='velocidad-presets';
  for(const v of [0.25,0.5,1,1.5,2]){const b=document.createElement('button');b.type='button';b.textContent=v+'×';b.onclick=()=>{velNum.value=v;};presets.append(b);}
  velLabel.append(velNum,presets);
  const velAyuda=document.createElement('p');velAyuda.className='suave';velAyuda.textContent='1 = velocidad normal. Menos de 1 = cámara lenta; más de 1 = acelerado. El volumen y la velocidad se aplican al armar el highlight (no cambian el recorte guardado).';
  avanzado.append(volLabel,velLabel,velAyuda);
 }
 const extras=document.createElement('div');let quitar=[];const listaCortes=document.createElement('div');
 const exacto=document.createElement('input');exacto.type='checkbox';
 if(partes){const l=document.createElement('label');l.append(exacto,' Corte exacto: recomprimir solo los bordes');const aviso=document.createElement('p');aviso.className='suave';aviso.textContent='Por defecto se copian los originales: los cortes se ajustan hacia fuera a fotogramas clave. La vista previa unida muestra los tiempos efectivos.';
  const desde=document.createElement('input'),hasta=document.createElement('input');for(const [el,t] of [[desde,'Inicio del tramo a quitar'],[hasta,'Fin del tramo a quitar']]){el.type='number';el.min=0;el.step='.001';el.placeholder=t;el.setAttribute('aria-label',t);}
  const agregar=document.createElement('button');agregar.textContent='Quitar tramo intermedio';agregar.onclick=()=>{const inicio=+desde.value,fin=+hasta.value;if(!desde.value||!hasta.value||inicio<+rangos[0].value||fin>+rangos[1].value||fin<=inicio||quitar.some(q=>inicio<q.fin&&fin>q.inicio)){error(Error('Elige un tramo dentro del recorte, sin superponer otros.'));return;}quitar.push({inicio,fin});quitar.sort((a,b)=>a.inicio-b.inicio);pintarCortes();};extras.append(l,aviso,desde,hasta,agregar,listaCortes);
 }
 function pintarCortes(){listaCortes.replaceChildren(...quitar.map((q,i)=>{const b=document.createElement('button');b.textContent=`Quitar ${q.inicio.toFixed(2)}–${q.fin.toFixed(2)} s ×`;b.onclick=()=>{quitar.splice(i,1);pintarCortes();};return b;}));}
 const acciones=document.createElement('div');acciones.className='barra';const estado=document.createElement('p');estado.className='suave';estado.setAttribute('role','status');
 function boton(texto,fn){const b=document.createElement('button');b.textContent=texto;b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){estado.textContent=e.message;error(e);}finally{b.disabled=false;}};acciones.append(b);return b;}
 boton('Probar recorte',()=>{player.video.currentTime=+rangos[0].value;limite=+rangos[1].value;return player.video.play();});
 const guardar=boton('Guardar',async()=>{
  acciones.inert=true;estado.textContent='Guardando recorte…';
  try{const d={id:clip.id,inicio:+rangos[0].value,fin:+rangos[1].value,...(partes?{quitar,exacto:exacto.checked}:{velocidad:+velNum.value||1,volumen_db:+volNum.value||0})};if(alConfirmar)await alConfirmar(clip,d);else{await api('/clips/editar',d);await api('/clips/confirmar',{id:clip.id});}modal.close();await alGuardar();}finally{acciones.inert=false;}
 });guardar.className='principal';
 boton('Cancelar',async()=>{if(!partes&&!alConfirmar)await api('/clips/cancelar',{id:clip.id});modal.close();});
 modal.append(titulo,nombre,visor,timeline,campos,avanzado,extras,acciones,estado);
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
  clip=c;quitar=structuredClone(c.edicion?.quitar||[]);exacto.checked=!!c.edicion?.exacto;pintarCortes();titulo.textContent=partes?'Recortar parte del partido':'Recortar jugada';nombre.textContent=c.archivo;estado.textContent='Arrastra las manijas amarillas para elegir el inicio y el fin.';miniaturas.replaceChildren();player?.video.pause();player=crearReproductor({src:c.url||'/clips/archivo/'+encodeURIComponent(c.archivo),fps:c.fps});visor.replaceChildren(player.elemento);
  player.video.ontimeupdate=()=>{if(limite!==null){const q=quitar.find(q=>player.video.currentTime>=q.inicio&&player.video.currentTime<q.fin);if(q)player.video.currentTime=q.fin;if(player.video.currentTime>=limite){player.video.pause();player.video.currentTime=limite;limite=null;}}};
  for(let i=0;i<2;i++){rangos[i].max=numeros[i].max=c.duracion;rangos[i].step=numeros[i].step=1/(c.fps||60);rangos[i].value=i?c.duracion:0;}
  cambiar(0,Number.isFinite(c.edicion?.inicio)?c.edicion.inicio:0);if(Number.isFinite(c.edicion?.fin))cambiar(1,c.edicion.fin);
  if(!partes){const vel=c.velocidad,db=c.volumen_db;velNum.value=Number.isFinite(vel)&&vel>0?vel:1;volNum.value=Number.isFinite(db)?db:0;volRango.value=Math.max(-20,Math.min(20,+volNum.value||0));}
  modal.showModal();dibujarMiniaturas(++generacion);
 }};
}
