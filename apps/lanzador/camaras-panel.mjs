// Pestaña «Cámaras»: todo lo de las cámaras en un solo lugar.
//  - de dónde salen los iPhones (app Cerritos Cámara / cámara nativa del Mac)
//  - cada cámara: vista, nombre, escena y fuente de OBS, cuál lleva el gimbal y (si es nativa) su video y grabación
//  - gimbal (seguimiento y salida) y modelo de detección: sus botones viven aquí y director.mjs los pinta como antes
// Reemplaza la ventana «Asignar cámaras» (camaras-vista.mjs), que ya no tenía botón para abrirse.
import {montarAjustes} from './camara-ajustes-vista.mjs';

// Texto de estado de una cámara para su tarjeta (exportado para probarlo).
export function estadoCamara(c,vivo){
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
 let datos=[],sucio=false,vivos=[],abierta=false,firma=null;
 const marcar=v=>{sucio=v;guardar.disabled=!v;aviso.textContent=v?'Hay cambios sin guardar.':'';};

 function tarjeta(c){
  const a=document.createElement('article');a.className='cam-config';a.dataset.udid=c.udid;a.dataset.puerto=c.puerto;
  a.innerHTML=`<div class="cam-config-vista"><img alt=""></div>
   <div class="cam-config-datos">
    <div class="cam-config-cab"><b data-titulo></b><span class="etiqueta" data-tipo></span></div>
    <p class="suave" data-estado role="status"></p>
    <div class="ajustes-grilla">
     <label>Nombre en la cabina<input name="nombre"></label>
     <label>Escena de OBS<input name="escena"></label>
     <label>Fuente de OBS<input name="fuente"></label>
     <label class="ajustes-check"><input type="radio" name="gimbal"> Esta cámara va en el gimbal</label>
    </div>
    <p class="suave cam-config-id"></p>
    <details data-video><summary>Video y grabación</summary><div data-ajustes></div></details>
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
  a.addEventListener('input',e=>{if(e.target.name==='nombre')$('[data-titulo]').textContent=e.target.value;if(e.target.closest('[data-ajustes]'))return;marcar(true);});
  // radio de gimbal: uno solo en toda la lista
  $('[name=gimbal]').addEventListener('change',()=>{for(const r of lista.querySelectorAll('[name=gimbal]'))if(r!==$('[name=gimbal]'))r.checked=false;});
  let ajustes=null;
  $('[data-video]').addEventListener('toggle',()=>{if(!$('[data-video]').open||ajustes)return;ajustes=montarAjustes($('[data-ajustes]'),{api,puerto:c.puerto});ajustes.cargar().catch(e=>{ajustes=null;$('[data-ajustes]').textContent=e.message;});});
  return a;
 }
 function pintarEstados(){
  for(const a of lista.querySelectorAll('.cam-config')){
   const c=datos.find(d=>d.udid===a.dataset.udid),v=vivos.find(x=>x.puerto===+a.dataset.puerto);
   a.querySelector('[data-estado]').textContent=estadoCamara(c||{},v);
   a.querySelector('[data-tipo]').textContent=tipoCamara(v);
   a.classList.toggle('sin-imagen',!v?.conectado);
   const nativa=!!v?.nativa;a.querySelector('[data-video]').hidden=!nativa;a.querySelector('[data-video-app]').hidden=nativa||!v?.conectado;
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
   vivos=ultimo?.camaras||[];
   // Se vuelve a leer la lista sólo si cambiaron las cámaras conocidas (se conectó un iPhone nuevo), no en cada vuelta.
   const ahora=(ultimo?.asignaciones||[]).map(c=>c.udid).join(),cambio=firma!==null&&ahora!==firma;firma=ahora;
   if(!abierta)return;
   if(cambio&&!sucio)cargar().catch(error);else pintarEstados();
  }
 };
}
