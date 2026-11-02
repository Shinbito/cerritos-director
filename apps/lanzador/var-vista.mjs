// Un solo modal de VAR: se abre al pedirlo, incluso mientras se guarda el clip.
import {crearReproductor} from './reproductor.mjs';
export function elegirVar(clips,id){const c=clips.find(c=>c.id===id&&c.tipo==='var');if(!c)throw Error('Elige un clip VAR guardado.');return c;}
export function iniciarRevisionVar({api,error,activo,partido=()=>({}),configurar=()=>{},duracion=()=>30}){
 const panel=document.getElementById('revision');let actual=null,cargando=null,anterior=null,indice=0,revisionActiva=false,inicioPendiente=false;
 panel.setAttribute('aria-labelledby','tituloVar');panel.replaceChildren();
 const barra=document.createElement('div');barra.className='barra';const titulo=document.createElement('h1');titulo.id='tituloVar';titulo.textContent='Revisión VAR';barra.append(titulo);
 const mensaje=document.createElement('p');mensaje.className='estado-var';mensaje.setAttribute('role','status');
 const pregunta=document.createElement('div');pregunta.className='pedido-var';
 const h=document.createElement('h2');h.textContent='¿Quién pidió el VAR?';pregunta.append(h);
 const equipos=document.createElement('div');equipos.className='equipos-var';pregunta.append(equipos);
 function boton(texto,fn){const b=document.createElement('button');b.type='button';b.textContent=texto;b.onclick=async()=>{b.disabled=true;try{await fn();}catch(e){mensaje.textContent=e.message;error(e);}finally{b.disabled=false;actualizar();}};return b;}
 const botones={};
 for(const lado of ['local','visita']){
  const b=boton('',async()=>{await api('/var/equipo',{lado});await api('/estado').then(d=>{anterior=d.flujo;});if(actual){actual=null;await cargar();}});
  const img=document.createElement('img');img.alt='';img.hidden=true;const nombre=document.createElement('span');b.append(img,nombre);b.className='equipo-var';equipos.append(b);botones[lado]={b,img,nombre};
 }
 const pestanas=document.createElement('div');pestanas.className='barra angulos-var';pestanas.setAttribute('role','tablist');pestanas.setAttribute('aria-label','Ángulos de cámara');
 let player=crearReproductor();const visor=document.createElement('div');visor.append(player.elemento);
 const resolver=document.createElement('div');resolver.className='barra decisiones-var';
 const decisiones=[];
 for(const [texto,tenia_razon] of [['MANTIENE VAR',true],['PIERDE VAR',false]]){
  const b=boton(texto,async()=>{if(!vigente()||!estado()?.lado)throw Error('Elige primero quién pidió el VAR.');const r=await api('/var/reanudar',{tenia_razon});if(!r.pendiente)cerrar();});b.className=tenia_razon?'principal':'rojo';resolver.append(b);decisiones.push(b);
 }
 const cancelar=boton('Cancelar revisión y reanudar',async()=>{await api('/var/reanudar',{});cerrar();});resolver.append(cancelar);
 const aire=boton('Poner al aire',async()=>{await api('/var/reproducir?aire=1',{});});resolver.append(aire);
 const recortar=boton('Aplicar duración a este clip',async()=>{const fin=actual.duracion,inicio=Math.max(0,fin-Number(segundos.value));await api('/clips/editar',{id:actual.id,inicio,fin});await api('/clips/confirmar',{id:actual.id});const id=actual.id;actual=null;await cargar(id);});resolver.append(recortar);
 const ajustes=document.createElement('label');ajustes.className='duracion-var';ajustes.textContent='Duración del VAR (s)';const segundos=document.createElement('input');segundos.type='number';segundos.min='3';segundos.max='600';segundos.value=duracion();segundos.onchange=()=>Promise.resolve(configurar(+segundos.value)).then(()=>actualizar()).catch(error);ajustes.append(segundos);
 barra.append(ajustes,boton('Volver al Director',cerrar));panel.append(barra,mensaje,pregunta,pestanas,visor,resolver);
 function estado(){return anterior||activo();}
 function vigente(){return estado()?.fase!=='normal'&&!!actual&&actual.id===estado()?.clip?.bibliotecaId;}
 function cerrar(){player.video.pause();panel.close();}
 panel.addEventListener('close',()=>player.video.pause());
 addEventListener('keydown',e=>{if(panel.open)player.teclado(e);});
 function actualizar(f=activo()){
  if(f)anterior=f;const e=estado(),p=partido()||{};
  for(const [lado,{b,img,nombre}] of Object.entries(botones)){
   nombre.textContent=(lado==='local'?p.equipo_local:p.equipo_visitante)||(lado==='local'?'Equipo local':'Equipo visitante');
   const logo=lado==='local'?p.logo_local:p.logo_visita;if(logo&&/^https?:\/\//.test(logo)&&img.getAttribute('src')!==logo){img.src=logo;img.hidden=false;img.onerror=()=>img.hidden=true;}
   b.disabled=!!e?.lado||e?.fase==='normal';b.classList.toggle('on',e?.lado===lado);
  }
  const archivado=actual&&!revisionActiva;pregunta.hidden=!revisionActiva||!!e?.lado;
  if(e?.fase&&e.fase!=='normal')inicioPendiente=false;
  if(e?.fase==='normal'&&revisionActiva&&!inicioPendiente&&panel.open){cerrar();revisionActiva=false;return;}
  mensaje.textContent=e?.error?'VAR: '+e.error:archivado?'Clip archivado · '+actual.archivo:!actual?(revisionActiva?'VAR: guardando clip…':'Todavía no hay clips VAR guardados. Pide un VAR desde el Director.'):(e?.lado?'VAR pedido por '+(e.lado==='local'?p.equipo_local:p.equipo_visitante)+' · ':'')+actual.duracion.toFixed(1)+' s · '+(actual.fps?actual.fps.toFixed(2)+' fps reales':'FPS sin medir');
  for(const b of decisiones)b.disabled=!vigente()||!e?.lado||e?.fase==='reanudando';aire.disabled=!vigente();recortar.hidden=!vigente()||Number(segundos.value)>=actual.duracion;recortar.disabled=e?.fase==='reanudando';cancelar.hidden=!!e?.lado;cancelar.disabled=e?.fase==='normal';
  if(panel.open&&e?.clip?.bibliotecaId&&actual?.id!==e.clip.bibliotecaId&&!archivado)cargar().catch(error);
 }
 async function cargar(id=estado()?.clip?.bibliotecaId){
  if(!id||cargando===id||actual?.id===id)return;cargando=id;
  try{const d=await api('/clips/lista');actual=elegirVar(d.clips,id);indice=0;angulos();actualizar();}finally{cargando=null;}
 }
 function angulos(){
  player.video.pause();player=crearReproductor();
  pestanas.replaceChildren();const archivos=[{archivo:actual.archivo,camara:actual.camara||actual.archivos[0]?.camara,fps:actual.fps},...actual.archivos.slice(1)];
  function elegir(i){
   const viejo=player.video;const restante=Number.isFinite(viejo.duration)?viejo.duration-viejo.currentTime:null,pausa=viejo.paused,vel=viejo.playbackRate;viejo.pause();indice=i;
   player=crearReproductor({src:'/clips/archivo/'+encodeURIComponent(archivos[i].archivo),fps:archivos[i].fps||actual.fps});visor.replaceChildren(player.elemento);
   player.video.onloadedmetadata=()=>{if(restante!==null)player.video.currentTime=Math.max(0,player.video.duration-restante);player.video.playbackRate=vel;player.velocidad.value=String(vel);if(!pausa)player.video.play().catch(()=>{});};
   [...pestanas.children].forEach((b,n)=>{b.classList.toggle('on',n===i);b.setAttribute('aria-selected',String(n===i));});
  }
  for(const [i,a] of archivos.entries()){const b=boton(a.camara||'Cámara '+(i+1),()=>elegir(i));b.setAttribute('role','tab');pestanas.append(b);}elegir(indice);
 }
 async function abrir(id){
  revisionActiva=id?id===estado()?.clip?.bibliotecaId&&estado()?.fase!=='normal':!!estado()&&estado().fase!=='normal';
  if(!panel.open){segundos.value=duracion();panel.showModal();panel.classList.add('varmax');}
  if(id&&id!==actual?.id){actual=null;await cargar(id);}else if(!id&&estado()&&estado().fase!=='normal'){if(actual?.id!==estado()?.clip?.bibliotecaId)actual=null;await cargar();}
  else if(!id&&!actual){const d=await api('/clips/lista');const c=[...d.clips].reverse().find(c=>c.tipo==='var');if(c)await cargar(c.id);}
  actualizar();
 }
 return {abrir,cerrar,actualizar,preparar(){segundos.value=duracion();actual=null;anterior=null;revisionActiva=true;inicioPendiente=true;panel.classList.add('varmax');player.video.pause();visor.replaceChildren();if(!panel.open)panel.showModal();mensaje.textContent='VAR: guardando clip…';pregunta.hidden=false;}};
}
