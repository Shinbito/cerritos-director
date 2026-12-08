// Pestaña Director estilo OBS. Izquierda: lo que se está PREPARANDO (no sale). Derecha: lo que está AL AIRE.
// Todo lo que se elige (cámara, escena, repetición, highlight) pasa primero por la izquierda y sale con «Sacar al aire».
import {fuentesClip} from './angulos.mjs';
const el=(tag,props={},...hijos)=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==='class')e.className=v;else if(k==='text')e.textContent=v;else if(k.startsWith('on'))e[k]=v;else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v);}e.append(...hijos.filter(h=>h!=null));return e;};
// Por qué no se puede sacar al aire ahora (null = se puede). Función pura: también la usan las pruebas.
export function impedimento(prep,{obs={},control=true,camaras=[],enVar=false}={}){
 if(!prep)return 'Elige una cámara o una jugada.';
 if(!control)return 'El control local no responde.';if(!obs.conectado)return 'OBS no está conectado.';if(enVar)return 'Hay un VAR en curso.';if(obs.bloqueo)return obs.bloqueo;
 if(prep.tipo==='camara'&&!camaras.some(c=>c.id===prep.id&&c.conectado))return 'Esa cámara se desconectó.';
 if(prep.tipo==='escena'&&!obs.escenas?.includes(prep.escena))return 'Esa escena ya no está en OBS.';
 return null;}
// Lo que se ve al aire, dicho en palabras: «Partido · Cámara 1».
export const textoAire=obs=>!obs?.conectado?'OBS sin conectar':[obs.programa,...(obs.alAire||[]).filter(n=>n!==obs.programa)].filter(Boolean).join(' · ');
export function iniciarEstudio({api,error,boton,demo=false,visible=()=>true,irAlDirector=()=>{},alCambiar=()=>{}}){
 const $=id=>document.getElementById(id),izq=$('pantallaPreparar'),der=$('pantallaAire'),bAire=$('sacarAlAire');
 let obs={conectado:false},prep=null,camaras=[],control=true,enVar=false,lienzo=null,ocupado=false,envivo=null,clips=[],video=null,fotoIzq='',ajustando=0;
 const img=c=>c.querySelector('img');
 const escenaDe=p=>p?.tipo==='escena'?p.escena:null;
 const diseno=()=>$('disenoRepeticion')?.value||'A';
 function soltarVideo(){if(video){video.pause();video.removeAttribute('src');video.load();video.remove();video=null;}}
 // Siempre sin sonido: si OBS captura el audio del Mac, la revisión saldría al aire.
 function ponerVideo(tramos,velocidad=1){soltarVideo();let i=0;const v=video=el('video',{controls:true,playsinline:true});v.muted=true;v.defaultPlaybackRate=velocidad;
  const cargar=()=>{const f=tramos[i];v.src=f.url;v.onloadedmetadata=()=>{v.playbackRate=velocidad;if(f.inicio)v.currentTime=f.inicio;v.play().catch(()=>{});};};
  v.ontimeupdate=()=>{const f=tramos[i];if(f.duracion&&v.currentTime>=f.inicio+f.duracion){if(i+1<tramos.length){i++;cargar();}else v.pause();}};v.onended=()=>{if(i+1<tramos.length){i++;cargar();}};
  v.onerror=()=>{if(video===v)$('prepararAviso').textContent='No se puede abrir este video para revisarlo.';};izq.querySelector('.es-lienzo').append(v);cargar();}
 function preparar(p){prep=p;soltarVideo();lienzo?.remove();lienzo=null;fotoIzq='';img(izq).hidden=true;$('prepararAviso').textContent='';
  if(p?.tipo==='clip'){const c=p.clip;ponerVideo(fuentesClip(c).map(f=>({...f,url:'/clips/archivo/'+encodeURIComponent(f.archivo)+(p.fixture?'?fixture='+encodeURIComponent(p.fixture):'')})),p.velocidad||1);}
  if(p?.tipo==='highlight')ponerVideo([{url:'/en-vivo/highlight?v='+encodeURIComponent(p.nombre),inicio:0}]);
  // Cámara: el video directo del iPhone, fluido y sin depender de OBS. Se copia del cuadro de abajo para no abrir otra conexión.
  if(p?.tipo==='camara'&&!demo){lienzo=el('canvas',{class:'es-directo'});izq.querySelector('.es-lienzo').append(lienzo);copiar(lienzo,p.id);}
  pintar();leerEstado();}
 function copiar(c,id){if(c!==lienzo)return;requestAnimationFrame(()=>copiar(c,id));if(!visible())return;const i=document.querySelector('#camaras .cam[data-id="'+CSS.escape(id)+'"] .video img');if(!i?.naturalWidth)return;
  if(c.width!==i.naturalWidth||c.height!==i.naturalHeight){c.width=i.naturalWidth;c.height=i.naturalHeight;}try{c.getContext('2d').drawImage(i,0,0);}catch{}}
 const prepararClip=(clip,{velocidad=1,fixture=''}={})=>{irAlDirector();preparar({tipo:'clip',clip,velocidad,fixture,titulo:clip.rotulo});};
 const prepararHighlight=()=>{if(!envivo?.highlightArchivo)return error(Error('Todavía no hay un highlight compilado.'));irAlDirector();preparar({tipo:'highlight',nombre:envivo.highlightArchivo,titulo:'Highlight: '+envivo.highlightArchivo});};
 const prepararCamara=c=>preparar({tipo:'camara',id:c.id,escena:c.escena,titulo:c.nombre});
 async function sacar(){const motivo=impedimento(prep,{obs,control,camaras,enVar});if(motivo||ocupado)return;ocupado=true;pintar();const p=prep,antes=camaras.find(c=>c.obsCam?.alAire);
  try{if(p.tipo==='clip')await api('/clips/aire'+(p.fixture?'?fixture='+encodeURIComponent(p.fixture):''),{id:p.clip.id,diseno:diseno(),velocidad:p.velocidad||1});
   else if(p.tipo==='highlight')await api('/en-vivo/al-aire',{});
   else{const r=await api('/estudio/aire',p.tipo==='camara'?{camara:p.id}:{escena:p.escena});
    // Como en OBS: lo que estaba al aire queda a la izquierda, listo para volver.
    if(prep===p){if(p.tipo==='camara'&&antes&&antes.id!==p.id&&r.antes===r.programa)prepararCamara(antes);else if(r.antes&&r.antes!==r.programa)preparar({tipo:'escena',escena:r.antes,titulo:r.antes});}}
   if(prep===p&&(p.tipo==='clip'||p.tipo==='highlight'))preparar(null);}
  catch(e){error(e);}finally{ocupado=false;await leerEstado();alCambiar();}}
 bAire.onclick=sacar;const cortarRepeticion=async()=>{const b=$('volverPartido');b.disabled=true;try{await api('/estudio/volver',{});await leerEstado();}catch(e){error(e);}finally{b.disabled=false;}};$('volverPartido').onclick=cortarRepeticion;
 $('abrirObs').onclick=async()=>{const b=$('abrirObs');b.disabled=true;try{await api('/estudio/abrir-obs',{});$('obsEstado').textContent='Abriendo OBS…';}catch(e){error(e);}finally{setTimeout(()=>b.disabled=false,2000);}};
 $('transmitir').onclick=async()=>{const activa=!obs.transmision?.activa;try{let t='';if(activa&&!demo)try{const k=await api('/kick/estado');if(k.conectado&&k.siguiente?.titulo)t='\n\nTítulo que se pondrá en Kick: '+k.siguiente.titulo;}catch{}
   if(!confirm(activa?'¿Empezar a transmitir? Cualquiera podrá ver el canal.'+t:'¿Terminar la transmisión? Se corta para todos los que están viendo.'))return;
   await api('/estudio/transmitir',{activa,confirmado:true});await leerEstado();}catch(e){error(e);}};
 $('transicionNombre').onchange=e=>api('/estudio/transicion',{nombre:e.target.value}).catch(error);$('transicionTiempo').onchange=e=>api('/estudio/transicion',{duracion:+e.target.value}).catch(error);
 $('prepararHighlight').onclick=prepararHighlight;
 $('disenoRepeticion')?.addEventListener('change',()=>pintar());
 const firmas={};const siCambia=(k,v,f)=>{const s=JSON.stringify(v);if(firmas[k]!==s){firmas[k]=s;f();}};
 function pintar(){const motivo=impedimento(prep,{obs,control,camaras,enVar}),escena=escenaDe(prep),pip=prep?.tipo==='clip';
  izq.classList.toggle('con-algo',!!prep);izq.dataset.diseno=pip?diseno():'';$('prepararTitulo').textContent=prep?prep.titulo:'Nada preparado';$('prepararVacio').hidden=!!prep;
  img(izq).hidden=!(pip||escena&&fotoIzq===escena);
  // El mismo marco que pone OBS encima.
  siCambia('marco',pip?[diseno(),prep.clip.id]:null,()=>{izq.querySelector('iframe')?.remove();if(pip)izq.querySelector('.es-lienzo').append(el('iframe',{class:'es-marco',title:'Marco de la repetición',tabindex:-1,src:'/repeticion-marco?'+new URLSearchParams({diseno:diseno(),rotulo:prep.clip.rotulo||'Jugada'})}));});
  bAire.disabled=!!motivo||ocupado;bAire.textContent=ocupado?'Sacando…':'Sacar al aire';$('motivoAire').textContent=motivo&&prep?motivo:'';
  const vivo=!!obs.transmision?.activa;der.classList.toggle('en-vivo',vivo);$('aireTitulo').textContent=textoAire(obs);$('aireMarca').textContent=!obs.conectado?'SIN OBS':vivo?(obs.transmision.reconectando?'RECONECTANDO':'● EN VIVO '+(obs.transmision.tiempo||'')):'SIN TRANSMITIR';
  $('aireVacio').hidden=!!obs.conectado||demo;img(der).hidden=!obs.conectado;
  const rep=obs.repeticion?.fase&&obs.repeticion.fase!=='normal'?obs.repeticion:null;$('volverPartido').hidden=!rep&&!envivo?.alAire&&!obs.resumen;$('repeticionAire').textContent=rep?(rep.fase==='reproduciendo'?'Repetición al aire: ':rep.fase==='vuelta'?'Volviendo al vivo: ':'Saliendo: ')+(rep.titulo||'')+(rep.pendientes?' (+'+rep.pendientes+')':''):obs.repeticion?.error?'La repetición falló: '+obs.repeticion.error:'';$('prepararHighlight').disabled=!envivo?.highlightArchivo;$('prepararHighlight').title=envivo?.highlightArchivo||'Compila el highlight en su pestaña';
  $('obsEstado').textContent=obs.conectado?'OBS conectado':'OBS sin conectar';$('obsEstado').classList.toggle('ok',!!obs.conectado);$('abrirObs').classList.toggle('principal',!obs.conectado);
  const t=$('transmitir');t.disabled=!obs.conectado;t.textContent=vivo?'Terminar transmisión':'Iniciar transmisión';t.classList.toggle('rojo',vivo);
  const tr=obs.transicion;$('transicionNombre').disabled=$('transicionTiempo').disabled=!tr;
  if(tr)siCambia('transicion',tr,()=>{if(document.activeElement!==$('transicionNombre'))$('transicionNombre').replaceChildren(...tr.lista.map(n=>new Option(n,n,false,n===tr.actual)));if(document.activeElement!==$('transicionTiempo'))$('transicionTiempo').value=tr.duracion??'';$('transicionTiempo').disabled=tr.duracion==null;});
  pintarAudio();pintarCams();}
 function pintarAudio(){const l=obs.audio||[];siCambia('audios',l.map(a=>a.nombre),()=>$('mezclador').replaceChildren(...l.map(a=>{
   const r=el('input',{type:'range',min:-60,max:0,step:.5,'aria-label':'Volumen de '+a.nombre}),m=el('button',{type:'button',class:'es-mudo'}),f=el('div',{class:'es-audio','data-audio':a.nombre},el('div',{class:'es-audio-cab'},el('span',{text:a.nombre}),el('output')),el('div',{class:'es-nivel'},el('i')),el('div',{class:'es-audio-mandos'},r,m));
   let enviando=false,otra=false;const mandar=async()=>{if(enviando){otra=true;return;}enviando=true;do{otra=false;ajustando=Date.now()+1500;try{await api('/estudio/sonido',{nombre:a.nombre,db:+r.value});}catch(e){error(e);}}while(otra);enviando=false;};
   r.oninput=()=>{f.querySelector('output').textContent=(+r.value<=-60?'−∞':r.value)+' dB';mandar();};m.onclick=async()=>{const x=obs.audio?.find(x=>x.nombre===a.nombre);try{await api('/estudio/sonido',{nombre:a.nombre,mudo:!x?.mudo});await leerEstado();}catch(e){error(e);}};return f;}),...(l.length?[]:[el('p',{class:'suave',text:'Sin fuentes de audio.'})])));
  for(const f of $('mezclador').querySelectorAll('[data-audio]')){const a=l.find(a=>a.nombre===f.dataset.audio);if(!a)continue;if(Date.now()>ajustando){f.querySelector('input').value=a.db;f.querySelector('output').textContent=(a.db<=-60?'−∞':a.db)+' dB';}f.classList.toggle('mudo',a.mudo);const m=f.querySelector('.es-mudo');m.textContent=a.mudo?'🔇':'🔊';m.setAttribute('aria-label',(a.mudo?'Activar ':'Silenciar ')+a.nombre);m.setAttribute('aria-pressed',String(a.mudo));}}
 // OBS sólo mide las fuentes que suenan ahora; las demás se guardan en «Otras» para no llenar el mezclador.
 function pintarNiveles(n){const hay=Object.keys(n).length>0;for(const f of $('mezclador').querySelectorAll('[data-audio]')){const v=n[f.dataset.audio];f.hidden=hay&&v===undefined&&!$('verTodoAudio').checked;f.querySelector('i').style.width=v===undefined?'0':Math.max(0,(v+60)/60*100)+'%';f.querySelector('i').classList.toggle('alto',v>-6);}}
 function pintarCams(){for(const b of document.querySelectorAll('#camaras .cam'))b.classList.toggle('preparada',prep?.tipo==='camara'&&b.dataset.id===prep.id);for(const b of document.querySelectorAll('#clipsVivo .cam'))b.classList.toggle('preparada',prep?.tipo==='clip'&&b.dataset.clip===String(prep.clip.id));}
 async function borrarClip(c){if(!confirm('¿Borrar «'+c.rotulo+'» del computador? No se puede recuperar.'+(c.tipo==='gol'?'\n\nEl gol sigue anotado en la planilla.':'')))return;
  if(prep?.tipo==='clip'&&prep.clip.id===c.id)preparar(null);await api('/clips/borrar',{id:c.id,confirmado:true});clips=clips.filter(x=>x.id!==c.id);pintarClips();alCambiar();}
 // Jugadas guardadas: mismos cuadros que las cámaras, la más nueva primero.
 function pintarClips(){const l=clips.filter(c=>c.tipo!=='var').slice(-24).reverse();$('tituloJugadas').textContent='Jugadas guardadas'+(l.length?' ('+clips.filter(c=>c.tipo!=='var').length+')':'');
  siCambia('clips',l.map(c=>[c.id,c.rotulo,c.miniatura,c.duracion]),()=>$('clipsVivo').replaceChildren(...l.map(c=>{const b=boton('Preparar',()=>prepararClip(c));b.className='boton-aire';
   const basura=boton('🗑',()=>borrarClip(c));basura.className='es-basura';basura.title='Borrar este clip del computador';basura.setAttribute('aria-label','Borrar '+c.rotulo);
   const v=el('div',{class:'video',title:'Ver a la izquierda antes de sacarla al aire'},c.miniatura?el('img',{src:'/clips/archivo/'+encodeURIComponent(c.miniatura),alt:''}):el('span',{class:'suave',text:'Sin miniatura'}));v.onclick=()=>prepararClip(c);
   return el('article',{class:'cam jugada','data-clip':c.id},el('div',{class:'cab'},el('b',{text:c.rotulo}),el('span',{class:'etiqueta',text:c.tipo==='gol'?'GOL':'JUGADA'})),v,el('div',{class:'acciones'},b,basura));}),...(l.length?[]:[el('p',{class:'suave',text:'Los goles y jugadas que guardes aparecen aquí.'})])));pintarCams();}
 let leyendo=null;
 function leerEstado(){return leyendo||=(async()=>{const de=escenaDe(prep);try{const o=await api('/estudio/estado'+(de?'?escena='+encodeURIComponent(de):''));obs={...o,de};}catch(e){obs={conectado:false,error:e.message};}pintar();})().finally(()=>{const de=escenaDe(prep);leyendo=null;if(obs.conectado&&obs.de!==de)leerEstado();});}
 const bucle=async(f,ms)=>{for(;;){try{if(!document.hidden&&visible())await f();}catch{}await new Promise(r=>setTimeout(r,ms()));}};
 // OBS entrega fotos de cada escena, no de la mezcla: al cambiar de escena se repite aquí la misma transición.
 let escenaVista=null;
 function transicionar(n,i){const antes=escenaVista;escenaVista=n;const t=obs.transicion;if(!antes||!n||antes===n||!i.src||!t?.duracion)return;const c=i.cloneNode();c.removeAttribute('data-url');c.alt='';c.className='es-sale';c.style.transition='opacity '+t.duracion+'ms linear';i.after(c);requestAnimationFrame(()=>requestAnimationFrame(()=>c.style.opacity=0));setTimeout(()=>c.remove(),t.duracion+120);}
 async function foto(donde,escena){const r=await fetch('/estudio/imagen'+(escena?'?escena='+encodeURIComponent(escena):''),{signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('sin imagen');const u=URL.createObjectURL(await r.blob()),i=img(donde);if(donde===der)transicionar(r.headers.get('X-Escena'),i);
  if(donde===izq&&escena&&escenaDe(prep)!==escena)return URL.revokeObjectURL(u);const vieja=i.dataset.url;i.dataset.url=u;i.src=u;if(vieja)setTimeout(()=>URL.revokeObjectURL(vieja),5500);if(donde===izq&&escena&&fotoIzq!==escena){fotoIzq=escena;pintar();}}
 // Un pedido a la vez: el navegador sólo abre 6 conexiones y cada cámara en vivo ocupa una.
 if(!demo){bucle(async()=>{if(!obs.conectado)return;await foto(der,null).catch(()=>{});const e=escenaDe(prep);if(e)await foto(izq,e).catch(()=>{});else if(prep?.tipo==='clip'&&img(der).src){img(izq).src=img(der).src;}pintarNiveles(await api('/estudio/niveles'));},()=>obs.conectado?110:800);}
 bucle(leerEstado,()=>1200);pintar();pintarClips();
 return {prepararClip,prepararHighlight,prepararCamara,sacar,leerEstado,cortarRepeticion(){if(!$('volverPartido').hidden)cortarRepeticion();},
  // Corte directo con las teclas 1 a 9 (sin pasar por la izquierda), con las mismas protecciones.
  async directo(c){const m=impedimento({tipo:'camara',id:c.id},{obs,control,camaras,enVar});if(m)throw Error(m);await api('/estudio/aire',{camara:c.id});await leerEstado();},
  actualizar(d){camaras=d.camaras;control=d.control;enVar=d.enVar;pintar();},enVivo(e){envivo=e;pintar();},clips(l){clips=l;pintarClips();},
  pausar(){video?.pause();},get preparado(){return prep;}};
}
