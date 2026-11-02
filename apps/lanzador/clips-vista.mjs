import {verClip} from './preview-repeticion.mjs';
import {crearEditor} from './editor-clips.mjs';
// Biblioteca del navegador. El video original nunca se sustituye hasta confirmar el recorte.
export function iniciarBiblioteca({api,error,reproducirVar,puedeEmitir=()=>true}){
 const cont=document.getElementById('biblioteca');cont.innerHTML='<h2>Jugadas guardadas</h2><div class="barra"><button id="guardarJugada">REPETIR JUGADA <kbd>R</kbd></button><button id="ultimoGol">Repetir último gol</button><select id="disenoRepeticion" aria-label="Diseño de repetición"><option value="A">Repetición grande + vivo chico</option><option value="B">Vivo grande + repetición chica</option></select></div><div class="fila"><label>Segundos de clip<input id="clipSeg" type="number" min="3" max="120" value="15"></label><label>Espera tras gol<input id="golEspera" type="number" min="0" max="120" value="5"></label></div><label style="margin:10px 0"><input id="autoGoles" type="checkbox" style="display:inline;width:auto"> Repetir goles automáticamente</label><button id="highlight">Armar highlight</button><p id="highlightEstado" class="suave"></p><p id="repeticionEstado" class="suave"></p><div id="listaClips" class="lista-clips"></div>';
 const editor=crearEditor({api,error,alGuardar:()=>cargar(true)});
 const $=id=>document.getElementById(id);let lista=[],firma='',configCargada=false;
 const url=n=>'/clips/archivo/'+encodeURIComponent(n);
 function boton(t,fn,refrescar=true){const b=document.createElement('button');b.type='button';b.textContent=t;b.onclick=async()=>{b.disabled=true;try{await fn();if(refrescar)await cargar(true);}catch(e){error(e);}finally{b.disabled=false;}};return b;}
 async function config(){await api('/clips/config',{segundos:+$('clipSeg').value,demora:+$('golEspera').value,autoGoles:$('autoGoles').checked,diseno:$('disenoRepeticion').value});}
 for(const id of ['clipSeg','golEspera','autoGoles','disenoRepeticion'])$(id).onchange=()=>config().catch(error);
 $('guardarJugada').onclick=async()=>{try{await api('/clips/guardar',{});await cargar(true);}catch(e){error(e);}};
 $('ultimoGol').onclick=async()=>{try{const c=[...lista].reverse().find(c=>c.tipo==='gol');if(!c)throw Error('Todavía no hay un gol guardado.');await api('/clips/aire',{id:c.id,diseno:$('disenoRepeticion').value});}catch(e){error(e);}};
 $('highlight').onclick=()=>api('/clips/highlight',{}).then(()=>cargar()).catch(error);
 async function cargar(forzar=false){const d=await api('/clips/lista');lista=[...d.clips].sort((a,b)=>a.orden-b.orden);if(!configCargada){$('clipSeg').value=d.config.segundos;$('golEspera').value=d.config.demora;$('autoGoles').checked=d.config.autoGoles;$('disenoRepeticion').value=d.config.diseno;configCargada=true;}$('repeticionEstado').textContent='Repetición: '+d.repeticion.fase+' · en cola '+d.repeticion.pendientes+(d.repeticion.error?' · '+d.repeticion.error:'');
  const h=d.highlight;$('highlight').textContent=h?.obsoleto?'Rehacer highlight (hay cambios)':'Armar highlight';$('highlightEstado').textContent=h?.estado==='listo'?'Highlight listo: '+h.ruta+(h.obsoleto?' · Hay recortes o cambios nuevos; puedes rehacerlo.':'')+(h.aviso?' · '+h.aviso:''):h?.estado==='armando'?'Armando highlight en segundo plano…':h?.estado==='error'?'Highlight: '+h.mensaje:'Los goles y jugadas incluidos se unirán al finalizar el partido.';
  if(h?.estado==='listo'){const enlace=document.createElement('a');enlace.href=url(h.archivo);enlace.textContent='Abrir MP4';enlace.target='_blank';$('highlightEstado').append(' ',enlace);}
  $('highlight').disabled=h?.estado==='armando'||!lista.some(c=>c.incluir);$('ultimoGol').disabled=!puedeEmitir()||!lista.some(c=>c.tipo==='gol');
  const nueva=JSON.stringify([lista,d.carpeta]);if(!forzar&&nueva===firma)return;firma=nueva;$('listaClips').replaceChildren();
  for(const [indice,c] of lista.entries()){const card=document.createElement('article');card.className='clip';card.dataset.tipo=c.tipo;const title=document.createElement('b');title.textContent=c.rotulo+' · '+c.periodo+'T · '+(c.minuto??'?')+'′ · '+(c.camara||c.archivos[0]?.camara||'')+(c.equipo?' · pedido por '+c.equipo:'')+' · '+new Date(c.creado).toLocaleTimeString();card.append(title);
   if(c.miniatura){const im=document.createElement('img');im.src=url(c.miniatura);im.alt=c.rotulo;card.append(im);}const line=document.createElement('div');line.className='barra';
   const incluir=document.createElement('input');incluir.type='checkbox';incluir.checked=c.incluir;incluir.onchange=()=>api('/clips/actualizar',{id:c.id,incluir:incluir.checked}).catch(error);const label=document.createElement('label');label.append(incluir,' Incluir en highlight');line.append(label);
   const angulo=document.createElement('select');angulo.setAttribute('aria-label','Cámara de '+c.rotulo);angulo.append(new Option('Cámara principal','principal'),...(c.archivos||[]).map(a=>new Option(a.camara,a.camara)));if(c.archivos?.length>1)angulo.append(new Option('Ambas: una tras otra','ambas'));angulo.value=c.angulo||'principal';angulo.onchange=()=>api('/clips/actualizar',{id:c.id,angulo:angulo.value}).then(()=>cargar(true)).catch(error);line.append(angulo,boton('Ver clip',()=>verClip({...c,angulo:angulo.value}),false));
   line.append(boton(c.lenta?'Lenta: sí':'Lenta',()=>api('/clips/actualizar',{id:c.id,lenta:!c.lenta})),boton('Al aire',async()=>{await api('/clips/aire',{id:c.id,diseno:$('disenoRepeticion').value});if(new URLSearchParams(location.search).get('demo')==='1')verClip({...c,angulo:angulo.value},$('disenoRepeticion').value);}));
   line.lastElementChild.classList.add('emitir-clip');line.lastElementChild.disabled=!puedeEmitir();
   if(c.tipo==='var')line.append(boton('Reproducir VAR',()=>reproducirVar(c)));
   for(const [texto,delta] of [['↑',-1],['↓',1]])line.append(boton(texto,async()=>{const otro=lista[indice+delta];if(!otro)return;await api('/clips/actualizar',{id:c.id,orden:otro.orden+delta*.01});}));
   line.append(boton('Borrar',async()=>{if(confirm('¿Borrar permanentemente este clip y sus recortes?'))await api('/clips/borrar',{id:c.id,confirmado:true});}));card.append(line);
   line.append(boton('Editar recorte',()=>editor.abrir(c),false));const info=document.createElement('p');info.className='suave';info.textContent=c.archivo+' · '+c.duracion.toFixed(1)+' s · '+(c.fps?c.fps.toFixed(2)+' fps reales':'FPS sin medir');card.append(info);$('listaClips').append(card);
  }
 }
 cargar().catch(()=>{});setInterval(()=>{if(!document.hidden)cargar().catch(()=>{});},2500);
}
