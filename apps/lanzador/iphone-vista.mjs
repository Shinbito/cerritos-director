// Pestaña «iPhone»: lo mismo que tenía la app iPhoneCam, dentro de Cerritos, para las cámaras nativas (Continuidad).
//  - Grabar: vista grande, botón Grabar/Detener con reloj, velocidad (30/60) y sonido, estado de la copia al iPhone.
//  - Videos: lista de lo grabado en el Mac (selección múltiple), reproductor al lado (separador arrastrable),
//    «Seleccionar los que faltan», «Copiar seleccionados al iPhone», copia automática y «Mostrar en Finder».
// Habla con /camaras/videos* (videos-nativa.mjs) y /camaras/ajustes (puente de la cámara).
import {tamano,fechaCorta,marcaIphone,textoEstado} from './camara-videos-vista.mjs';

export const reloj=s=>{s=Math.max(0,Math.floor(s));const h=Math.floor(s/3600),m=Math.floor(s/60)%60,x=s%60,d=n=>String(n).padStart(2,'0');return (h?h+':':'')+d(m)+':'+d(x);};
// Cámaras nativas en el estado de la cabina (ultimo.camaras).
export const nativasDe=ultimo=>(ultimo?.camaras||[]).filter(c=>c.nativa);

export function iniciarPanelIphone({api,error,panel=document.getElementById('panelIphone')}){
 panel.innerHTML=`<div class="caja iphone-caja">
  <div class="seccion-cabecera"><h2>iPhone</h2>
   <div class="iphone-sub" role="tablist"><button data-sub="grabar" class="on">Grabar</button><button data-sub="videos">Videos</button></div>
   <label class="iphone-cam" hidden>Cámara <select data-cam></select></label></div>
  <p class="suave" data-sin-camara hidden>No hay ningún iPhone como cámara nativa. En «Cámaras» elige «Cámara nativa» o «Las dos», y deja el iPhone cerca del Mac (misma cuenta de Apple, Wi-Fi y Bluetooth) o por cable.</p>
  <div data-vista="grabar" class="iphone-grabar">
   <div class="iphone-vivo"><img alt="Vista del iPhone"><span data-sin-imagen>Sin imagen todavía…</span></div>
   <div class="iphone-controles">
    <button data-grabar class="iphone-rec">● Grabar</button>
    <label>Velocidad <select data-fps><option value="30">30 fps</option><option value="60">60 fps</option></select></label>
    <label class="ajustes-check"><input type="checkbox" data-audio> Sonido</label>
    <span class="iphone-estado" data-estado role="status"></span>
   </div>
   <p class="suave" data-telefono></p>
  </div>
  <div data-vista="videos" class="iphone-videos" hidden>
   <div class="cam-fila">
    <button data-faltan class="discreto">Seleccionar los que faltan</button>
    <button data-copiar>Copiar seleccionados al iPhone</button>
    <button data-revisar class="discreto">Revisar iPhone</button>
    <button data-finder class="discreto">Mostrar en Finder</button>
    <label class="ajustes-check"><input type="checkbox" data-auto> Copiar solo al iPhone al terminar cada grabación</label>
   </div>
   <p class="suave" data-v-estado role="status"></p>
   <div class="iphone-split">
    <div class="iphone-lista"><table class="videos-tabla"><thead><tr><th><input type="checkbox" data-todos aria-label="Seleccionar todos"></th><th>Video</th><th>Fecha</th><th>Tamaño</th><th>iPhone</th></tr></thead><tbody></tbody></table>
     <p class="suave" data-vacio hidden>Todavía no hay videos grabados.</p></div>
    <div class="iphone-separador" role="separator" aria-orientation="vertical" tabindex="0" title="Arrastra para cambiar el ancho"></div>
    <div class="iphone-player"><video controls playsinline></video><p class="suave" data-player>Elige un video de la lista para verlo.</p></div>
   </div>
  </div></div>`;
 const $=s=>panel.querySelector(s);
 let enviando=false,abierta=false,sub='grabar',camaras=[],puerto=null,vivo=null,datos=null,elegidos=new Set(),viendo=null,desde=null,temporizador=null,timeout=null,grabandoAntes=false;
 const aviso=(sel,t)=>{$(sel).textContent=t;};
 const accion=(sel,fn)=>async()=>{try{await fn();}catch(e){aviso(sel,'⚠️ '+e.message);}};
 const q=r=>r+(r.includes('?')?'&':'?')+'puerto='+puerto;

 function cambiarSub(v){sub=v;for(const b of panel.querySelectorAll('[data-sub]'))b.classList.toggle('on',b.dataset.sub===v);
  for(const s of panel.querySelectorAll('[data-vista]'))s.hidden=s.dataset.vista!==v||!puerto;
  if(v!=='videos')$('video').pause();pintarVivo();if(v==='videos')cargar().catch(e=>aviso('[data-v-estado]','⚠️ '+e.message));}
 for(const b of panel.querySelectorAll('[data-sub]'))b.onclick=()=>cambiarSub(b.dataset.sub);

 // --- Grabar ---
 function pintarVivo(){
  const img=$('.iphone-vivo img'),src=abierta&&sub==='grabar'&&vivo?.conectado?'/vivo/camara/'+puerto:'';
  if(img.getAttribute('src')!==src){if(src)img.src=src;else img.removeAttribute('src');}
  $('[data-sin-imagen]').hidden=!!vivo?.conectado;
  $('[data-sin-imagen]').textContent=vivo?'Sin imagen: desbloquea el iPhone y déjalo quieto con la pantalla apagada (o conéctalo por cable).':'';
  if(enviando)return;
  const g=!!vivo?.grabando,b=$('[data-grabar]');
  if(g&&!grabandoAntes)desde=Date.now();if(!g)desde=null;
  if(grabandoAntes&&!g&&datos)setTimeout(()=>cargar().catch(()=>{}),2500);
  grabandoAntes=g;
  b.textContent=g?'■ Detener':'● Grabar';b.classList.toggle('grabando',g);b.disabled=!vivo?.conectado&&!g;
  $('[data-fps]').disabled=g;$('[data-audio]').disabled=g;
  const a=vivo?.ajustes;if(a&&document.activeElement!==$('[data-fps]')){$('[data-fps]').value=String(a.fps===60?60:30);$('[data-audio]').checked=a.audio!==false;}
  pintarReloj();
 }
 function pintarReloj(){
  const e=$('[data-estado]');
  if(!vivo)e.textContent='';
  else if(desde)e.textContent='● Grabando '+reloj((Date.now()-desde)/1000);
  else e.textContent=vivo.conectado?`Listo · ${vivo.ancho}×${vivo.alto} · ${vivo.fps} fps`:'Sin imagen';
  e.classList.toggle('rec',!!desde);
 }
 temporizador=setInterval(()=>{if(abierta&&desde)pintarReloj();},250);
 $('[data-grabar]').onclick=async()=>{const g=!!vivo?.grabando,b=$('[data-grabar]');enviando=true;
  // Cambia al instante, como iPhoneCam; si la orden falla, vuelve a lo que diga la cámara.
  b.textContent=g?'● Grabar':'■ Detener';b.classList.toggle('grabando',!g);desde=g?null:Date.now();grabandoAntes=!g;pintarReloj();
  try{await api('/grabacion/orden',{orden:g?'pausar':'grabar',puerto});}catch(e){desde=g?desde:null;grabandoAntes=g;aviso('[data-estado]','⚠️ '+e.message);}
  finally{enviando=false;}};
 async function ajustar(cambio){try{await api(q('/camaras/ajustes'),cambio);}catch(e){aviso('[data-estado]','⚠️ '+e.message);}}
 $('[data-fps]').onchange=()=>ajustar({fps:+$('[data-fps]').value});
 $('[data-audio]').onchange=()=>ajustar({audio:$('[data-audio]').checked});

 // --- Videos ---
 function pintarVideos(){
  if(!datos)return;
  $('[data-auto]').checked=!!datos.auto;$('[data-auto]').disabled=!datos.ayudante;
  const t=textoEstado(datos);aviso('[data-v-estado]',t);aviso('[data-telefono]',t);
  const nombres=new Set(datos.videos.map(v=>v.nombre));for(const n of [...elegidos])if(!nombres.has(n))elegidos.delete(n);
  $('tbody').replaceChildren(...datos.videos.map(v=>{
   const tr=document.createElement('tr'),m=marcaIphone(v,datos.copiando);tr.dataset.nombre=v.nombre;tr.classList.toggle('viendo',viendo===v.nombre);
   tr.innerHTML='<td><input type="checkbox"></td><td class="videos-nombre"></td><td></td><td></td><td></td>';
   const td=tr.children,cb=td[0].firstChild;cb.checked=elegidos.has(v.nombre);cb.disabled=v.en_curso;cb.setAttribute('aria-label','Seleccionar '+v.nombre);
   cb.onclick=e=>{e.stopPropagation();if(cb.checked)elegidos.add(v.nombre);else elegidos.delete(v.nombre);botones();};
   td[1].textContent=v.nombre;td[2].textContent=fechaCorta(v.fecha);td[3].textContent=tamano(v.bytes);td[4].textContent=m.texto;td[4].className='videos-'+m.clase;
   tr.onclick=()=>{if(!v.en_curso)ver(v.nombre);};return tr;}));
  $('[data-vacio]').hidden=datos.videos.length>0;$('.iphone-lista table').hidden=!datos.videos.length;
  botones();
 }
 function botones(){const listo=datos?.ayudante&&!datos.copiando;$('[data-copiar]').disabled=!listo||!elegidos.size;$('[data-revisar]').disabled=!listo;
  $('[data-copiar]').textContent=elegidos.size?`Copiar ${elegidos.size} al iPhone`:'Copiar seleccionados al iPhone';
  const elegibles=(datos?.videos||[]).filter(v=>!v.en_curso);$('[data-todos]').checked=elegibles.length>0&&elegibles.every(v=>elegidos.has(v.nombre));}
 function ver(nombre){viendo=nombre;const v=$('video');v.src=q('/camaras/videos/archivo?nombre='+encodeURIComponent(nombre));v.play().catch(()=>{});
  aviso('[data-player]',nombre);for(const tr of panel.querySelectorAll('tbody tr'))tr.classList.toggle('viendo',tr.dataset.nombre===nombre);}
 $('video').onerror=()=>{if($('video').getAttribute('src'))aviso('[data-player]','No se puede reproducir aquí: usa «Mostrar en Finder».');};
 async function cargar(){if(!puerto)return;datos=await api(q('/camaras/videos'));pintarVideos();
  clearTimeout(timeout);if(abierta)timeout=setTimeout(()=>cargar().catch(()=>{}),datos.copiando?3000:15000);}
 $('[data-todos]').onchange=()=>{for(const v of datos?.videos||[])if(!v.en_curso){if($('[data-todos]').checked)elegidos.add(v.nombre);else elegidos.delete(v.nombre);}pintarVideos();};
 $('[data-faltan]').onclick=()=>{elegidos=new Set((datos?.videos||[]).filter(v=>!v.en_curso&&v.en_iphone!==true).map(v=>v.nombre));pintarVideos();};
 $('[data-copiar]').onclick=accion('[data-v-estado]',async()=>{await api(q('/camaras/videos/copiar'),{nombres:[...elegidos]});elegidos.clear();await cargar();});
 $('[data-revisar]').onclick=accion('[data-v-estado]',async()=>{$('[data-revisar]').disabled=true;aviso('[data-v-estado]','Revisando el iPhone…');try{await api(q('/camaras/videos/iphone'),{});}finally{await cargar();}});
 $('[data-finder]').onclick=accion('[data-v-estado]',()=>api(q('/camaras/videos/abrir'),viendo?{nombre:viendo,finder:true}:{}));
 $('[data-auto]').onchange=accion('[data-v-estado]',async()=>{await api('/camaras/videos/auto',{auto:$('[data-auto]').checked});await cargar();});
 // Separador arrastrable entre la lista y el reproductor (el ancho se recuerda).
 const split=$('.iphone-split'),guardado=+localStorage.getItem('cerritos.iphone.lista')||0;if(guardado)split.style.setProperty('--lista',guardado+'px');
 $('.iphone-separador').onpointerdown=e=>{e.preventDefault();const sep=e.currentTarget;sep.setPointerCapture(e.pointerId);const x0=split.getBoundingClientRect().left;
  sep.onpointermove=m=>{const w=Math.max(380,Math.min(m.clientX-x0,split.clientWidth-200));split.style.setProperty('--lista',w+'px');localStorage.setItem('cerritos.iphone.lista',String(Math.round(w)));};
  sep.onpointerup=()=>{sep.onpointermove=null;};};

 // --- Cámara elegida ---
 $('[data-cam]').onchange=()=>{puerto=+$('[data-cam]').value;datos=null;elegidos.clear();viendo=null;$('video').removeAttribute('src');vivo=camaras.find(c=>c.puerto===puerto);cambiarSub(sub);};
 function elegirCamaras(lista){
  const firma=lista.map(c=>c.puerto+':'+(c.dispositivo||'')).join(),antes=camaras.map(c=>c.puerto+':'+(c.dispositivo||'')).join();camaras=lista;
  if(firma!==antes){const sel=$('[data-cam]');sel.replaceChildren(...lista.map(c=>{const o=document.createElement('option');o.value=c.puerto;o.textContent=(c.dispositivo||c.nombre)+' · puerto '+c.puerto;return o;}));
   if(!lista.some(c=>c.puerto===puerto)){puerto=lista[0]?.puerto??null;datos=null;elegidos.clear();viendo=null;}sel.value=String(puerto??'');
   $('.iphone-cam').hidden=lista.length<2;$('[data-sin-camara]').hidden=lista.length>0;cambiarSub(sub);}
  vivo=lista.find(c=>c.puerto===puerto)||null;
 }
 return {
  mostrar(v){abierta=v;if(!v){$('video').pause();clearTimeout(timeout);}pintarVivo();if(v&&sub==='videos')cargar().catch(e=>aviso('[data-v-estado]','⚠️ '+e.message));
   else if(v&&puerto&&!datos)cargar().catch(()=>{});},
  actualizar(ultimo){elegirCamaras(nativasDe(ultimo));if(abierta)pintarVivo();},
  parar(){clearInterval(temporizador);clearTimeout(timeout);}
 };
}
