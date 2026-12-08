// Pestaña «Cámaras»: todo lo de las cámaras en un solo lugar.
//  - de dónde salen los iPhones (app Cerritos Cámara / cámara nativa del Mac)
//  - cada cámara: vista, nombre, escena y fuente de OBS, cuál lleva el gimbal y (si es nativa) su video y grabación
//  - gimbal (seguimiento y salida) y modelo de detección: sus botones viven aquí y director.mjs los pinta como antes
// Reemplaza la ventana «Asignar cámaras» (camaras-vista.mjs), que ya no tenía botón para abrirse.
import {montarAjustes} from './camara-ajustes-vista.mjs';

// Texto de estado de una cámara para su tarjeta (exportado para probarlo).
export function estadoCamara(c,vivo,ignorada=false){
 if(ignorada)return 'Ignorada: Cerritos no se conecta a esta cámara aunque el Mac la ofrezca';
 if(!vivo?.conectado)return c.conectado?'Conectada al Mac, sin imagen todavía':'Desconectada';
 const partes=['Con imagen'];
 if(vivo.ancho&&vivo.alto)partes.push(vivo.ancho+'×'+vivo.alto);
 if(vivo.fps)partes.push(vivo.fps+' fps');
 if(vivo.grabando)partes.push(vivo.nativa?'● grabando en el Mac':'● grabando');
 return partes.join(' · ');
}
export const tipoCamara=vivo=>vivo?.nativa?'Cámara nativa (sin app)':'App Cerritos Cámara (USB)';

export function iniciarPanelCamaras({api,error,panel=document.getElementById('panelCamaras')}){
 const lista=panel.querySelector('[data-cam-lista]'),aviso=panel.querySelector('[data-cam-aviso]'),guardar=panel.querySelector('[data-cam-guardar]');
 let datos=[],sucio=false,vivos=[],ignoradas=[],sinGrabar=[],sinGrabarHasta=0,abierta=false,firma=null;
 const marcar=v=>{sucio=v;guardar.disabled=!v;aviso.textContent=v?'Hay cambios sin guardar.':'';};

 function tarjeta(c){
  const a=document.createElement('article');a.className='cam-config';a.dataset.udid=c.udid;a.dataset.puerto=c.puerto;
  a.innerHTML=`<div class="cam-config-vista"><img alt=""></div>
   <div class="cam-config-datos">
    <div class="cam-config-cab"><b data-titulo></b><span class="etiqueta" data-tipo></span></div>
    <div class="cam-grabar"><button type="button" data-cam-grabar>● Grabar</button><p class="suave" data-estado role="status"></p></div>
    <div class="ajustes-grilla">
     <label>Nombre en la cabina<input name="nombre"></label>
     <label>Escena de OBS<input name="escena"></label>
     <label>Fuente de OBS<input name="fuente"></label>
     <label class="ajustes-check" hidden><input type="radio" name="gimbal"> Esta cámara va en el gimbal</label>
    </div>
    <p class="suave cam-config-id"></p>
    <label class="ajustes-check" data-sin-grabar><input type="checkbox" name="sinGrabar"> No grabar en este iPhone (sólo transmite; para teléfonos sin espacio)</label>
    <div class="cam-ignorar"><button type="button" data-cam-ignorar>Ignorar esta cámara</button></div>
    <details data-video><summary>Video y grabación</summary><div data-ajustes></div></details>
    <p class="suave" data-videos>Grabar, últimos videos y copia al iPhone: pestaña <a href="#iphone" data-ir-iphone>iPhone</a>.</p>
    <p class="suave" data-video-app>Resolución y velocidad de esta cámara: en la app Cerritos Cámara del iPhone.</p>
   </div>`;
  const $=s=>a.querySelector(s);
  $('img').alt='Vista de '+c.nombre;
  // Si la vista no carga, no se reintenta en cada vuelta (se vuelve a probar al volver a la pestaña).
  $('img').onerror=()=>{$('img').dataset.fallo=$('img').getAttribute('src')||'';$('img').removeAttribute('src');};
  $('[data-titulo]').textContent=c.nombre;
  for(const k of ['nombre','escena','fuente'])$(`[name=${k}]`).value=c[k]||'';
  $('[name=gimbal]').checked=!!c.gimbal;
  $('.cam-config-id').textContent=(c.dispositivo||'iPhone')+' · puerto '+c.puerto+' · id '+c.udid;
  a.addEventListener('input',e=>{if(e.target.name==='sinGrabar')return;if(e.target.name==='nombre')$('[data-titulo]').textContent=e.target.value;if(e.target.closest('[data-ajustes]'))return;marcar(true);});
  // radio de gimbal: uno solo en toda la lista
  $('[name=gimbal]').addEventListener('change',()=>{for(const r of lista.querySelectorAll('[name=gimbal]'))if(r!==$('[name=gimbal]'))r.checked=false;});
  let ajustes=null;
  $('[data-video]').addEventListener('toggle',()=>{if(!$('[data-video]').open||ajustes)return;ajustes=montarAjustes($('[data-ajustes]'),{api,puerto:c.puerto});ajustes.cargar().catch(e=>{ajustes=null;$('[data-ajustes]').textContent=e.message;});});
  // Grabar/Detener sólo esta cámara (misma orden que el botón de su cuadro en la cabina).
  $('[data-cam-grabar]').onclick=async()=>{const b=$('[data-cam-grabar]'),v=vivos.find(x=>x.puerto===c.puerto);const g=!!v?.grabando;b.disabled=true;b.dataset.ocupado='1';b.textContent=g?'● Grabar':'■ Detener grabación';b.classList.toggle('grabando',!g);
   try{await api('/grabacion/orden',{orden:v?.grabando?'pausar':'grabar',puerto:c.puerto});}catch(e){error(e);}finally{b.dataset.ocupado='';b.disabled=false;}};
  // Ignorar: Cerritos deja de conectarse a esta cámara (p. ej. un iPhone cercano que la Continuidad ofrece sin usarse).
  $('[data-cam-ignorar]').onclick=async()=>{const b=$('[data-cam-ignorar]'),ign=ignoradas.includes(c.udid);
   if(!ign&&!confirm('¿Ignorar «'+($('[name=nombre]').value||c.nombre)+'»?\nCerritos deja de conectarse a esta cámara hasta que pulses «Volver a usar».'))return;
   b.disabled=true;try{const r=await api('/camaras/ignorar',{udid:c.udid,ignorar:!ign});ignoradas=r.ignoradas||[];pintarEstados();}catch(e){error(e);}finally{b.disabled=false;}};
  // Se guarda al marcarla, sin «Guardar».
  $('[name=sinGrabar]').onchange=async()=>{const x=$('[name=sinGrabar]');
   // Desmarcarla hace que el próximo «Grabar» llene el teléfono: se confirma.
   if(!x.checked&&!confirm('¿Permitir que «'+($('[name=nombre]').value||c.nombre)+'» grabe en el iPhone?\nEl próximo «Grabar» o partido guardará video en ese teléfono.')){x.checked=true;return;}
   x.disabled=true;sinGrabarHasta=Infinity;try{sinGrabar=(await api('/camaras/sin-grabar',{udid:c.udid,sinGrabar:x.checked})).sinGrabar||[];}catch(e){error(e);}finally{sinGrabarHasta=Date.now()+3000;x.disabled=false;pintarEstados();}};
  $('[data-ir-iphone]').onclick=e=>{e.preventDefault();document.getElementById('verIphone')?.click();};
  return a;
 }
 function pintarEstados(){
  for(const a of lista.querySelectorAll('.cam-config')){
   const c=datos.find(d=>d.udid===a.dataset.udid),v=vivos.find(x=>x.puerto===+a.dataset.puerto);
   const ign=ignoradas.includes(a.dataset.udid);a.classList.toggle('ignorada',ign);
   a.querySelector('[data-estado]').textContent=estadoCamara(c||{},v,ign)+(!ign&&!v?.nativa&&sinGrabar.includes(a.dataset.udid)?' · NO graba en el iPhone':'');
   const bi=a.querySelector('[data-cam-ignorar]');bi.textContent=ign?'Volver a usar esta cámara':'Ignorar esta cámara';
   bi.title=ign?'Cerritos vuelve a conectarse a esta cámara cuando el Mac la ofrezca':'Cerritos deja de conectarse a esta cámara (no la quita de macOS)';
   const sg=!v?.nativa&&sinGrabar.includes(a.dataset.udid),cs=a.querySelector('[name=sinGrabar]');if(!cs.disabled)cs.checked=sinGrabar.includes(a.dataset.udid);a.querySelector('[data-sin-grabar]').hidden=!!v?.nativa;
   a.querySelector('[data-cam-grabar]').hidden=ign||sg&&!v?.grabando;
   a.querySelector('[data-tipo]').textContent=tipoCamara(v);
   a.classList.toggle('sin-imagen',!v?.conectado);
   const g=!!v?.grabando,bg=a.querySelector('[data-cam-grabar]');if(bg.dataset.ocupado!=='1'){bg.textContent=g?'■ Detener grabación':'● Grabar';bg.classList.toggle('grabando',g);
   bg.title=g?'Detiene la grabación de esta cámara':'Empieza a grabar sólo esta cámara';if(!g&&!v?.conectado)bg.disabled=true;else bg.disabled=false;}
   const nativa=!!v?.nativa;a.querySelector('[data-video]').hidden=!nativa;a.querySelector('[data-videos]').hidden=!nativa;a.querySelector('[data-video-app]').hidden=nativa||!v?.conectado;
   // La vista en vivo sólo mientras la pestaña está a la vista (cada una es un video abierto).
   const img=a.querySelector('img'),src=abierta&&v?.conectado?'/vivo/camara/'+a.dataset.puerto:'';
   if(src&&img.dataset.fallo===src)continue;
   if(img.getAttribute('src')!==src){if(src)img.src=src;else img.removeAttribute('src');}
  }
 }
 async function cargar(){
  datos=await api('/camaras/asignaciones');
  lista.replaceChildren(...datos.map(tarjeta));
  panel.querySelector('[data-cam-vacio]').hidden=datos.length>0;
  marcar(false);pintarEstados();
 }
 guardar.onclick=async()=>{
  try{
   const nueva=[...lista.querySelectorAll('.cam-config')].map(a=>({udid:a.dataset.udid,...Object.fromEntries(['nombre','escena','fuente'].map(k=>[k,a.querySelector(`[name=${k}]`).value.trim()])),gimbal:a.querySelector('[name=gimbal]').checked}));
   await api('/camaras/asignaciones',nueva);await cargar();aviso.textContent='Guardado.';
  }catch(e){aviso.textContent=e.message;}
 };
 panel.querySelector('[data-cam-recargar]').onclick=()=>{if(sucio&&!confirm('Hay cambios sin guardar. ¿Volver a leer la lista igual?'))return;cargar().catch(error);};
 return {
  async mostrar(v){abierta=v;if(v)await cargar().catch(error);else pintarEstados();},
  // Se llama en cada vuelta del estado de la cabina.
  actualizar(ultimo){
   vivos=ultimo?.camaras||[];ignoradas=ultimo?.camarasIgnoradas||[];
   // Un /estado pedido antes del clic trae la lista vieja: no debe devolver la casilla a como estaba.
   if(Date.now()>sinGrabarHasta)sinGrabar=ultimo?.camarasSinGrabar||[];
   // Se vuelve a leer la lista sólo si cambiaron las cámaras conocidas (se conectó un iPhone nuevo), no en cada vuelta.
   const ahora=(ultimo?.asignaciones||[]).map(c=>c.udid).join(),cambio=firma!==null&&ahora!==firma;firma=ahora;
   if(!abierta)return;
   if(cambio&&!sucio)cargar().catch(error);else pintarEstados();
  }
 };
}
