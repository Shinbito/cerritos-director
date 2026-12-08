// FASE B en la cabina: aviso grande «¿Hago un corte?», estado de las cápsulas, highlight del 1T al aire,
// cámara fija para el bot y, al FINALIZAR, la pregunta Subir a YouTube / Seguir editando / Descartar.
const CSS=`
.ev-corte{position:fixed;left:50%;top:76px;transform:translateX(-50%);z-index:60;background:#2b2108;border:2px solid var(--oro);border-radius:8px;padding:16px 20px;display:flex;gap:16px;align-items:center;box-shadow:0 10px 40px #000a;max-width:calc(100vw - 32px);flex-wrap:wrap}
.ev-corte strong{font:900 30px 'Anton',Impact,sans-serif;color:#fff;text-transform:uppercase}
.ev-corte p{color:var(--suave);max-width:360px}
.ev-corte .si{background:var(--oro);color:#111;border-color:var(--oro);font-weight:700;min-width:120px}
.ev-caja{margin-top:10px;display:grid;gap:8px}
.ev-fila{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.ev-fila .suave{flex:1 1 220px}
.ev-alerta{color:var(--rojo)}
.ev-ok{color:#8fd19e}
dialog.ev-final{max-width:640px;width:calc(100vw - 32px);background:var(--panel);color:var(--texto);border:1px solid var(--oro);border-radius:8px;padding:20px}
dialog.ev-final::backdrop{background:#000b}
dialog.ev-final ul{margin:8px 0 12px;padding-left:20px;max-height:200px;overflow:auto}
dialog.ev-final .botones{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
dialog.ev-final .botones .principal{background:var(--oro);color:#111;border-color:var(--oro)}
`;
const mmss=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
function el(tag,props={},...hijos){const e=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==='class')e.className=v;else if(k==='text')e.textContent=v;else if(k.startsWith('on'))e[k]=v;else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v);}e.append(...hijos.filter(h=>h!=null));return e;}
// Electron no implementa window.prompt(): pedir un texto con un <dialog> propio. null = cancelado.
function pedirTexto(mensaje,valor=''){const d=document.createElement('dialog');d.className='pedir-texto';d.innerHTML='<form method="dialog"><p></p><input name="t" style="width:100%;font-size:15px" autocomplete="off"><menu style="display:flex;gap:8px;justify-content:flex-end;padding:0;margin:12px 0 0"><button value="no">Cancelar</button><button value="si">Guardar</button></menu></form>';
 d.querySelector('p').textContent=mensaje;const f=d.querySelector('form');f.t.value=valor;document.body.append(d);
 return new Promise(ok=>{d.onclose=()=>{ok(d.returnValue==='si'?f.t.value:null);d.remove();};d.showModal();f.t.focus();});}
export function iniciarEnVivo({api,error,cambiarPestana,prepararHighlight,alEstado=()=>{}}){
 document.head.append(el('style',{text:CSS}));
 const banner=el('div',{class:'ev-corte',role:'alertdialog','aria-label':'Corte para análisis',hidden:true},
  el('div',{},el('strong',{text:'¿Hago un corte?'}),el('p',{text:'Espera a que la pelota salga y pulsa Sí: los dos celulares cierran su video y empiezan otro al tiro. La copia del PC no queda con hueco.'})),
  el('button',{class:'si',text:'Sí, cortar',onclick:()=>accion('cortar')}),el('button',{text:'Ahora no',onclick:()=>accion('posponer')}));
 document.body.append(banner);
 const caja=el('div',{class:'caja ev-caja','aria-label':'Grabación automática del partido'});
 const linea=el('p',{class:'suave',role:'status',text:'Grabación automática: esperando INICIO en la planilla.'});
 const fCapsulas=el('p',{class:'suave'});
 const aire=()=>ultimo?.alAire?accion('volver'):prepararHighlight?prepararHighlight():accion('al-aire');
 const bAire=el('button',{text:'Preparar highlight',title:'Lo muestra a la izquierda en la pestaña Director; sale con «Sacar al aire» y vuelve solo al terminar',onclick:aire});
 const bBot=el('button',{text:'Enviar al bot',title:'Une la cámara fija completa (sin marcador ni animaciones) y la deja lista para pipeline/analizar.py',onclick:()=>accion('enviar-bot')});
 const bLink=el('button',{class:'discreto',text:'Link de subida al VPS',onclick:async()=>{const l=await pedirTexto('Link de subida firmado para las cápsulas de la cámara fija (puede llevar {nombre}). Vacío = no subir.');if(l!==null)accion('config',{link:l.trim()});}});
 const hl=el('p',{class:'suave'});
 const bRearmar=el('button',{class:'discreto',text:'Rearmar la línea',hidden:true,title:'Vuelve a armar la línea del partido (usa los videos del iPhone importados en la pestaña YouTube si calzan con la hora de cada tramo)',onclick:()=>{if(confirm('¿Rearmar la línea del partido? Se reemplazan los cambios hechos a mano.'))accion('rearmar');}});
 const bPregunta=el('button',{class:'discreto',text:'Ver resumen del final',hidden:true,onclick:()=>{if(ultimo){pintarFinal(ultimo);dlg.showModal();}}});
 caja.append(el('h3',{text:'Partido automático'}),linea,fCapsulas,el('div',{class:'ev-fila'},hl,bAire),el('div',{class:'ev-fila'},bPregunta,bRearmar),el('div',{class:'ev-fila'},el('p',{class:'suave',text:'Cámara fija: va aparte, completa, para el bot.'}),bBot,bLink));
 (document.getElementById('masDirector')||document.body).append(caja);
 // En la pestaña Highlight: revisar en la misma línea, compilar y recién ahí pasarlo al aire.
 const bAire2=el('button',{text:'Preparar highlight',onclick:aire}),hl2=el('p',{class:'suave'});
 document.getElementById('panelHighlight')?.prepend(el('div',{class:'caja ev-caja'},el('div',{class:'ev-fila'},hl2,bAire2)));
 // diálogo del final
 const dlg=el('dialog',{class:'ev-final','aria-label':'Partido terminado'});document.body.append(dlg);
 let ultimo=null,dialogoVisto=null,ocupado=false;
 async function accion(ruta,cuerpo={}){if(ocupado)return;ocupado=true;try{const r=await api('/en-vivo/'+ruta,cuerpo);if(ruta==='enviar-bot')alert('Listo para el bot:\n'+r.video+'\n\n'+r.comando);await tick(false);}catch(e){error(e);}finally{ocupado=false;}}
 function pintarFinal(e){const a=e.armado||{},faltan=a.faltan||[],huecos=a.huecos||[];
  dlg.replaceChildren(el('h2',{text:'Partido terminado'}),
   el('p',{text:a.estado==='listo'?`El partido quedó armado en la línea de tiempo (pestaña YouTube): ${a.clips} clip(s) del gimbal con animación de inicio, entretiempo${e.highlight1T?.estado==='listo'?' + resumen del 1T':''}, resumen final${a.resumenFinal===true?'':' (preparándose…)'} y cierre, con el marcador en la imagen.`:a.estado==='error'?'No se pudo armar el partido: '+a.error:a.estado==='sin video'?a.error:'Armando el partido en la línea de tiempo…'}),
   ...(a.estado==='listo'&&!a.clips?[el('p',{class:'ev-alerta',text:'No hay video del gimbal en la línea: importa los videos del iPhone en la pestaña YouTube y pulsa «Seguir editando».'})]:[]),
   ...(faltan.length||huecos.length?[el('p',{class:'ev-alerta',text:'Fallas de grabación:'}),el('ul',{},...faltan.map(f=>el('li',{text:`${f.periodo}T, cápsula ${f.capsula} (${mmss(f.segundos)}): ${f.motivo} — falta en la línea`})),...huecos.map(h=>el('li',{text:`${h.periodo}T, cápsula ${h.capsula}: hueco de ${mmss(h.segundos)} desde ${mmss(h.desde)}${h.t!=null?' (en la línea a los '+mmss(h.t)+')':''}`})))]:[el('p',{class:'ev-ok',text:'Sin fallas de grabación detectadas.'})]),
   el('div',{class:'botones'},
    el('button',{class:'principal',text:'Subir a YouTube',disabled:a.estado!=='listo'||!a.clips,onclick:()=>{dlg.close();accion('decidir',{decision:'subir'});}}),
    el('button',{text:'Seguir editando',onclick:()=>{dlg.close();accion('decidir',{decision:'seguir'});}}),
    el('button',{class:'discreto',text:'Descartar',title:'No se sube. Los videos quedan en la carpeta del partido.',onclick:()=>{if(confirm('¿Descartar la subida automática? Los videos quedan en la carpeta del partido.')){dlg.close();accion('decidir',{decision:'descartar'});}}})),
   el('p',{class:'suave',text:'Al subir se compila la línea (barra de progreso en la pestaña YouTube) y al terminar aparece el enlace.'}));}
 async function tick(seguir=true){
  try{const e=ultimo=await api('/en-vivo/estado');
   banner.hidden=!e.corte;alEstado(e);
   const est={esperando:'esperando INICIO en la planilla',grabando:'GRABANDO los dos celulares',pausado:'pausado (VAR / reloj detenido)',entretiempo:'ENTRETIEMPO (pausado)',finalizado:'partido FINALIZADO'}[e.estado]||e.estado;
   linea.textContent=e.fixture_id==null?'Grabación automática: esperando INICIO en la planilla.':`Fixture ${e.fixture_id} · ${est} · ${e.periodo}T`+(e.capsula?` · cápsula ${e.capsula.n} (${mmss(e.capsula.segundos)})`:'');
   const sub=Object.values(e.subidas||{}),subidas=sub.filter(s=>s.estado==='subida').length,err=sub.filter(s=>s.estado==='error');
   fCapsulas.textContent=`${e.tramos} tramo(s) grabados · cámara fija: ${sub.length} cápsula(s)${e.linkBot?`, ${subidas} subida(s) al VPS`:' (sin link de subida: quedan en el PC)'}${err.length?' · ⚠ '+err[0].error:''}`+(e.caidas?.length?' · ⚠ caídas: '+e.caidas.map(c=>c.camara+' '+c.segundos+' s').join(', '):'')+(e.errores?.[0]?' · '+e.errores[0]:'');
   const h=e.highlight1T;hl.textContent=h?{pendiente:'Highlight del 1T: esperando…',compilando:'Highlight del 1T: compilando…',listo:'Highlight del 1T listo (revísalo en la pestaña Highlight).','sin jugadas':'Highlight del 1T: no hay goles ni jugadas guardadas.','sin video':'Highlight del 1T: no se grabó nada.',error:'Highlight del 1T: '+h.error}[h.estado]||'':e.highlightArchivo?'Highlight listo: '+e.highlightArchivo:'El highlight del 1T se arma solo en el entretiempo.';
   for(const b of [bAire,bAire2]){b.disabled=!e.highlightArchivo&&!e.alAire;b.textContent=e.alAire?'Volver al partido':'Preparar highlight';b.classList.toggle('on',!!e.alAire);}
   hl2.textContent=(e.highlightArchivo?'Al aire va: '+e.highlightArchivo+'. ':'Compila el highlight para poder pasarlo al aire. ')+'Si lo cambias, vuelve a compilar antes de pasarlo.';
   bBot.disabled=!e.tramos;bBot.textContent=e.bot?'Enviar al bot (listo)':'Enviar al bot';
   bRearmar.hidden=bPregunta.hidden=!e.final;
   const clave=e.fixture_id+':'+(e.final?.desde||'');
   if(e.final?.pregunta){if(dialogoVisto!==clave){dialogoVisto=clave;try{cambiarPestana?.('youtube');}catch{}}pintarFinal(e);if(!dlg.open&&!document.querySelector('dialog[open]'))dlg.showModal();}
   else if(dlg.open&&!e.final?.pregunta)dlg.close();
  }catch(e){linea.textContent='Grabación automática: sin respuesta ('+e.message+')';}
  if(seguir)setTimeout(tick,document.hidden?5000:1500);
 }
 tick();
 return {estado:()=>ultimo};
}
