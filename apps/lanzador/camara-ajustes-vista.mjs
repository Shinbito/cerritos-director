// Menú de ajustes de una cámara nativa (iPhone como cámara del Mac): resolución, fps, Mbps, códec, audio y calidad de
// la imagen en vivo. Habla con Cerritos (/camaras/ajustes?puerto=N), que lo pasa al puente de esa cámara.
const NOMBRE_RES={'1280x720':'720p · 1280×720','1920x1080':'1080p · 1920×1080 (recomendado)','1920x1440':'1440 · 1920×1440 (4:3, más alto)'};
const NOMBRE_FPS={25:'25 fps',30:'30 fps',50:'50 fps · menos parpadeo con focos',60:'60 fps · jugadas rápidas'};
const MBPS=[0,10,15,20,25,30,40,50];
// Tamaño aproximado por hora de grabación (para que se vea cuánto disco usa cada opción).
export function gbPorHora(mbps){return Math.round(mbps*3600/8/100)/10;}
export function mbpsAuto({fps,codec,resolucion}){const [w,h]=String(resolucion).split('x').map(Number);const escala=Math.max((w*h||1920*1080)/(1920*1080),0.25);return Math.round((fps>=50?20:15)*escala*(codec==='hevc'?0.6:1));}

export function crearAjustesCamara({api,error}){
 let dlg=null,puerto=null;
 const $=s=>dlg.querySelector(s);
 function armar(){
  dlg=document.createElement('dialog');dlg.className='ajustes-camara';dlg.setAttribute('aria-labelledby','ajustesCamaraTitulo');
  dlg.innerHTML=`<h2 id="ajustesCamaraTitulo">Ajustes de cámara</h2><p class="suave" data-dispositivo></p>
  <div class="ajustes-grilla">
   <label>Resolución<select name="resolucion"></select></label>
   <label>Velocidad<select name="fps"></select></label>
   <label>Calidad de grabación<select name="mbps"></select></label>
   <label>Formato del archivo<select name="codec"><option value="h264">H.264 · se abre en todo</option><option value="hevc">HEVC · mitad de tamaño</option></select></label>
   <label class="ajustes-check"><input type="checkbox" name="audio"> Grabar el sonido del iPhone</label>
   <label>Imagen en vivo (OBS, VAR): <b data-vista-num></b><input type="range" name="vista" min="60" max="95" step="5"></label>
  </div>
  <p class="suave" data-resumen></p><p class="rec" data-aviso role="status"></p>
  <div class="barra"><button data-guardar class="on">Guardar y aplicar</button><button data-cerrar>Cerrar</button></div>`;
  document.body.append(dlg);
  $('[data-cerrar]').onclick=()=>dlg.close();
  dlg.addEventListener('input',resumen);
  $('[data-guardar]').onclick=guardar;
 }
 function leer(){return {resolucion:$('[name=resolucion]').value,fps:+$('[name=fps]').value,mbps:+$('[name=mbps]').value,codec:$('[name=codec]').value,audio:$('[name=audio]').checked,vista:+$('[name=vista]').value};}
 function resumen(){
  const a=leer(),m=a.mbps||mbpsAuto(a);
  $('[data-vista-num]').textContent=a.vista+' %';
  $('[name=mbps]').options[0].textContent='Automática ('+mbpsAuto(a)+' Mbps)';
  $('[data-resumen]').textContent=`Graba ${a.resolucion.replace('x','×')} a ${a.fps} fps en ${a.codec==='hevc'?'HEVC':'H.264'}, ${m} Mbps: unos ${gbPorHora(m)} GB por hora${a.audio?'':' (sin sonido)'}.`;
 }
 function opciones(sel,valores,nombre,actual){
  sel.replaceChildren(...valores.map(v=>{const o=document.createElement('option');o.value=v;o.textContent=nombre(v);return o;}));
  if(!valores.map(String).includes(String(actual))){const o=document.createElement('option');o.value=actual;o.textContent=nombre(actual);sel.append(o);}
  sel.value=String(actual);
 }
 function pintar(d){
  const a=d.ajustes,o=d.opciones||{};
  $('[data-dispositivo]').textContent=(d.dispositivo||'Cámara nativa')+(d.activo?.ancho?` · ahora ${d.activo.ancho}×${d.activo.alto}, ${d.activo.fps} fps`:' · sin imagen todavía');
  opciones($('[name=resolucion]'),o.resoluciones?.length?o.resoluciones:[a.resolucion],v=>NOMBRE_RES[v]||String(v).replace('x','×'),a.resolucion);
  opciones($('[name=fps]'),o.fps||[30,60],v=>NOMBRE_FPS[v]||v+' fps',a.fps);
  opciones($('[name=mbps]'),MBPS,v=>v?v+' Mbps':'Automática',a.mbps);
  $('[name=codec]').value=a.codec;$('[name=audio]').checked=a.audio;$('[name=vista]').value=a.vista;
  // Mientras graba sólo se puede cambiar la imagen en vivo: el archivo no puede cambiar a medias.
  for(const n of ['resolucion','fps','mbps','codec','audio'])$(`[name=${n}]`).disabled=!!d.grabando;
  $('[data-aviso]').textContent=d.grabando?'Está grabando: detén la cámara para cambiar resolución, velocidad, calidad, formato o sonido.':'';
  resumen();
 }
 async function guardar(){
  const b=$('[data-guardar]');b.disabled=true;$('[data-aviso]').textContent='Aplicando…';
  try{const d=await api('/camaras/ajustes?puerto='+puerto,leer());$('[data-aviso]').textContent='Listo. La imagen puede tardar un par de segundos en volver.';pintar({...await api('/camaras/ajustes?puerto='+puerto),ajustes:d.ajustes});$('[data-aviso]').textContent='Guardado.';}
  catch(e){$('[data-aviso]').textContent=e.message;}
  finally{b.disabled=false;}
 }
 return {async abrir(c){
  if(!dlg)armar();puerto=c.puerto;
  $('#ajustesCamaraTitulo').textContent='Ajustes de '+(c.nombre||'cámara');
  try{pintar(await api('/camaras/ajustes?puerto='+puerto));dlg.showModal();}catch(e){error(e);}
 }};
}
