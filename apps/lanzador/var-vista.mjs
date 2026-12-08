// Un solo modal de VAR: se abre al pedirlo, incluso mientras se guarda el clip.
import {crearReproductor} from './reproductor.mjs';
export function elegirVar(clips,id){const c=clips.find(c=>c.id===id&&c.tipo==='var');if(!c)throw Error('Elige un clip VAR guardado.');return c;}
// Reglas de los botones de la revisión (también usadas en las pruebas). e: /estado.flujo; actualId: clip cargado en la ventana.
export function reglasVar(e={},{actualId=null,puedeEmitir=true}={}){
 const activo=!!e?.fase&&e.fase!=='normal',vigente=activo&&!!actualId&&actualId===e.clip?.bibliotecaId;
 return {activo,vigente,
  // MANTIENE / PIERDE: con el clip ya cargado en la ventana (nadie resuelve en la liga antes de ver el video; mientras
  // se guarda quedan apagados) o, si la captura falló, igual: antes ese caso dejaba al operador sin ningún botón.
  decidir:activo&&!!e.lado&&e.fase!=='reanudando'&&(vigente||e.fase==='error'),
  cancelar:activo&&!e.lado,                         // sin equipo la liga no supo del VAR: se cancela y se reanuda
  reintentar:e?.fase==='error'&&!e.clip,            // no se guardó el clip: se vuelve a intentar (la misma ventana de tiempo)
  forzar:e?.fase==='error'&&!!e.lado,               // la liga no responde: volver a grabar sin resolver (salida de emergencia)
  aire:vigente&&!!puedeEmitir};
}
// Nombre del equipo que pidió el VAR. Un valor que no es local/visita se muestra tal cual (antes salía siempre el visitante).
export const textoPedido=(lado,p={})=>lado==='local'?p.equipo_local||'el local':lado==='visita'?p.equipo_visitante||'la visita':String(lado||'');
export function iniciarRevisionVar({api,error,activo,partido=()=>({}),configurar=()=>{},duracion=()=>30,puedeEmitir=()=>true,ventana=false,analisis=()=>false}){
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
  const b=boton(texto,async()=>{if(!reglas().decidir)throw Error('Elige primero quién pidió el VAR.');const r=await api('/var/reanudar',{tenia_razon});if(!r.pendiente)cerrar();});b.className=tenia_razon?'principal':'rojo';resolver.append(b);decisiones.push(b);
 }
 const cancelar=boton('Cancelar revisión y reanudar',async()=>{await api('/var/reanudar',{});cerrar();});resolver.append(cancelar);
 // Solo aparecen cuando algo falló (reglasVar): volver a intentar el clip, o volver a grabar si la liga no responde.
 const reintentar=boton('Reintentar guardar el clip',async()=>{mensaje.textContent='VAR: guardando clip…';await api('/var/clip',{});await api('/estado').then(d=>{anterior=d.flujo;});actual=null;await cargar();});reintentar.hidden=true;resolver.append(reintentar);
 const forzar=boton('Volver a grabar sin avisar a la liga',async()=>{await api('/var/reanudar',{forzar:true});cerrar();});forzar.hidden=true;forzar.title='Úsalo si la liga no responde (sin internet): las cámaras vuelven a grabar y el VAR se resuelve después en el sitio.';resolver.append(forzar);
 const aire=boton('Poner al aire',async()=>{await api('/var/reproducir?aire=1',{});});resolver.append(aire);
 // Al aire se ve lo mismo que aquí: cámara, pausa, cuadro a cuadro, velocidad y zoom (var-aire.mjs).
 let archivoVisto=null,enviada='',enviadaEn=0,enviandoVista=false;
 const vistaAire=()=>({archivo:archivoVisto,t:player.video.currentTime,pausa:player.video.paused,vel:player.video.playbackRate,...player.vista()});
 const transmitir=boton('Transmitir el análisis',async()=>{if(analisis()){await api('/var-aire/terminar',{});}else{if(!reglas().aire)throw Error('Espera a que el clip del VAR esté listo.');await api('/var-aire/iniciar',vistaAire());}enviada='';await api('/estado').then(d=>{anterior=d.flujo;});});transmitir.title='El público ve tu revisión en vivo: cámara, pausa, cuadro a cuadro y zoom';resolver.append(transmitir);
 setInterval(async()=>{if(!analisis()||!actual||!archivoVisto||enviandoVista)return;const v=vistaAire(),f=JSON.stringify(v.pausa?v:{...v,t:0}),ahora=Date.now();if(f===enviada&&ahora-enviadaEn<(v.pausa?2000:500))return;enviandoVista=true;enviada=f;enviadaEn=ahora;try{await api('/var-aire/vista',v);}catch{enviada='';}finally{enviandoVista=false;}},60);
 const recortar=boton('Aplicar duración a este clip',async()=>{const fin=actual.duracion,inicio=Math.max(0,fin-Number(segundos.value));await api('/clips/editar',{id:actual.id,inicio,fin});await api('/clips/confirmar',{id:actual.id});const id=actual.id;actual=null;await cargar(id);});resolver.append(recortar);
 const ajustes=document.createElement('label');ajustes.className='duracion-var';ajustes.textContent='Duración del VAR (s)';const segundos=document.createElement('input');segundos.type='number';segundos.min='3';segundos.max='600';segundos.value=duracion();segundos.onchange=()=>Promise.resolve(configurar(+segundos.value)).then(()=>actualizar()).catch(error);ajustes.append(segundos);
 barra.append(ajustes,boton(ventana?'Cerrar ventana':'Volver al Director',()=>ventana?window.close():cerrar()));panel.append(barra,mensaje,pregunta,pestanas,visor,resolver);
 function estado(){return anterior||activo();}
 function reglas(){return reglasVar(estado()||{},{actualId:actual?.id||null,puedeEmitir:puedeEmitir()});}
 // En su propia ventana no se cierra al resolver: queda lista para el próximo VAR.
 function cerrar(){player.video.pause();if(ventana)revisionActiva=false;else panel.close();}
 if(ventana)panel.addEventListener('cancel',e=>e.preventDefault());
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
  const r=reglas();
  mensaje.textContent=(e?.error?'VAR: '+e.error:archivado?'Clip archivado · '+actual.archivo:!actual?(revisionActiva?'VAR: guardando clip…':'Todavía no hay clips VAR guardados. Pide un VAR desde el Director.'):(e?.lado?'VAR pedido por '+textoPedido(e.lado,p)+' · ':'')+actual.duracion.toFixed(1)+' s · '+(actual.fps?actual.fps.toFixed(2)+' fps reales':'FPS sin medir'))
   +(r.activo&&e?.aviso?' · ⚠ '+e.aviso:'');
  for(const b of decisiones)b.disabled=!r.decidir;aire.disabled=!r.aire;{const si=!!analisis();transmitir.disabled=!si&&!r.aire;transmitir.textContent=si?'● Dejar de transmitir':'Transmitir el análisis';transmitir.classList.toggle('rojo',si);}recortar.hidden=!r.vigente||Number(segundos.value)>=actual.duracion;recortar.disabled=e?.fase==='reanudando';cancelar.hidden=!!e?.lado;cancelar.disabled=!r.cancelar;
  reintentar.hidden=!r.reintentar;forzar.hidden=!r.forzar;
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
   const viejo=player.video;const restante=Number.isFinite(viejo.duration)?viejo.duration-viejo.currentTime:null,pausa=viejo.paused,vel=viejo.playbackRate;viejo.pause();indice=i;archivoVisto=archivos[i].archivo;
   player=crearReproductor({src:'/clips/archivo/'+encodeURIComponent(archivos[i].archivo),fps:archivos[i].fps||actual.fps,flechasCuadro:true});visor.replaceChildren(player.elemento);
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
