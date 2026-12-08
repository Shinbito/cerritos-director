// Editor con línea de tiempo tipo Premiere/DaVinci. El MISMO componente sirve para el partido (pestaña YouTube) y para
// el highlight (pestaña Highlight): cambian los videos de la bandeja y las piezas automáticas (animaciones o transiciones).
import {posiciones,duracionTotal,itemEn,crearClip,mover,moverVarios,recortar,dividir,borrar,conAnimaciones,insertarEntretiempo,Historial,reloj,duracionItem,nuevoId,EFECTOS,conPiezasHighlight,transicionFija} from '/linea-modelo.mjs';
import {estadoMarcador,textoRelojEn,relojEn,unirDatos} from '/marcador-estado.mjs';
import {golesEnHighlight,textoMinuto} from '/goles-linea.mjs';
import {armarHighlight} from '/highlight-auto.mjs';
const VIDEO_IMPORTABLE=/\.(mov|mp4|m4v|mkv|mpg|mpeg|ts|mts|m2ts|avi|wmv|vob|webm)$/i,NATIVO=/\.(mov|mp4|m4v|webm)$/i;
const BLOQUE=4*1024**2;
const mb=b=>(b/1048576).toFixed(b>1e9?0:1);
const natural=(a,b)=>String(a).localeCompare(String(b),'es',{numeric:true});
function el(tag,props={},...hijos){const e=document.createElement(tag);for(const [k,v] of Object.entries(props)){if(k==='class')e.className=v;else if(k==='text')e.textContent=v;else if(k.startsWith('on'))e[k]=v;else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v);}e.append(...hijos.filter(h=>h!=null));return e;}
export function crearLinea({cont,api,error,modo='partido'}){
 const highlight=modo==='highlight';
 let iman=true,jAcel=2,jUltimo=0,selMulti=new Set();
 let suelta=null,datos=null,fixture=null,items=[],ops={},sel=null,t=0,pps=4,ajustado=false,reproduciendo=false,guardarTimer=null,ultimoGuardado='',subiendo=false,proxys={},usarProxy=false,arrastre=null,marcas=[];
 const hist=new Historial([]);let pedidasAnim=null;
 const raiz=el('div',{class:'editor-linea'+(highlight?' modo-highlight':''),tabindex:'-1'});
 raiz.innerHTML=`<div class="el-arriba"><div class="el-bandeja"><h3>${highlight?'Goles y jugadas (sin VAR)':'Mesa de trabajo <span class="el-mesa-nombre"></span> <span class="suave el-mesa-cuenta"></span>'}</h3>
 ${highlight?`<div class="el-auto"><label title="Segundos del clip antes del gol">Antes del gol <input type="number" data-n="antes" min="1" max="60" step="1" value="8"> s</label><label title="Segundos después del gol (celebración)">Después <input type="number" data-n="despues" min="0" max="30" step="1" value="4"> s</label><label title="El armado ajusta solo las ventanas (y quita jugadas si sobra) para llegar a esta duración">Duración <select data-n="objetivo"><option value="0">Libre</option><option value="60">1 min</option><option value="180">3 min</option><option value="300">5 min</option></select></label><label><input type="checkbox" data-o="jugadas" checked> Jugadas</label><label title="Además del horizontal, deja una copia vertical 9:16 (Instagram/TikTok) al compilar"><input type="checkbox" data-o="vertical"> También vertical 9:16</label></div><button class="el-grande principal" data-a="traerDirector" title="Trae los goles y jugadas que elegiste en el Resumen del Director">Traer lo elegido en Director</button><button class="el-grande" data-a="armar">Armar con goles y jugadas</button><button class="el-grande" data-a="traer" title="Trae un clip por cada gol de la planilla y cada marca manual, cortado de los videos originales del partido (no hace falta compilar antes). Usa los segundos «Antes del gol» y «Después».">Traer highlight</button><p class="suave el-auto-aviso">Orden cronológico, nunca el VAR. Revisa, reordena o recorta; entre los clips va la transición que elijas en «Transiciones».</p>`:`<label class="el-grande el-importar">Importar videos<input type="file" accept=".mov,.mp4,.m4v,.mkv,.mpg,.mpeg,.ts,.mts,.m2ts,.avi,.wmv,.vob,.webm,video/*" multiple hidden></label><p class="suave el-soltar">o arrástralos aquí. Quedan en la mesa; pásalos a la línea con «+ A la línea» o arrastrándolos.</p><progress class="el-copia" max="1" hidden></progress><p class="el-copia-estado suave" role="status"></p>`}
 ${highlight?'<div class="el-medios"></div>':'<div class="el-mesa" tabindex="-1"><div class="el-mesa-lista"></div><details class="el-mesa-mas"><summary>Guardar o cargar mesas</summary><div class="el-mesa-acciones"><button data-m="nueva" title="Empieza una mesa vacía y sin nombre (no borra videos ni mesas guardadas)">Nueva mesa</button><button data-m="guardar" title="Guardar la mesa activa (Ctrl+S con el foco en la mesa)">Guardar <kbd>Ctrl+S</kbd></button><button data-m="como">Guardar mesa como…</button><button data-m="cargar">Cargar mesa…</button></div></details></div>'}</div>
 <div class="el-visor"><div class="el-pantalla"><video playsinline preload="auto"></video><div class="el-pieza" hidden><img alt=""><strong></strong></div><iframe class="el-marcador" hidden tabindex="-1" aria-hidden="true" title="Marcador (el mismo de Kick)"></iframe><small class="el-marcador-nota" hidden></small><p class="el-sinvideo">Agrega videos a la línea de tiempo</p></div>
 <div class="el-transporte"><button data-a="inicio" title="Ir al inicio (Inicio)">|◀</button><button data-a="atras" title="Atrás 5 s (←)">◀◀ 5 s</button><button class="el-grande el-play" data-a="play">▶ Reproducir <kbd>Espacio</kbd></button><button data-a="adelante" title="Adelante 5 s (→)">5 s ▶▶</button><span class="el-tiempo">0:00 / 0:00</span>${highlight?'':'<label class="el-proxy"><input type="checkbox" data-o="proxy"> Vista liviana</label>'}</div></div></div>
 <div class="el-herramientas">${highlight?'<button data-a="transiciones" class="el-grande el-pegar" title="Elige el efecto que va entre los clips">Transiciones</button><button data-a="pegarInicio" class="el-pegar" title="Vuelve a poner la animación de inicio si la borraste de la línea sin querer">Pegar animación de inicio</button><button data-a="pegarCierre" class="el-pegar" title="Vuelve a poner la animación de cierre (final) si la borraste de la línea sin querer">Pegar animación de cierre</button>':''}<button data-a="dividir" class="el-grande">Dividir en el cabezal <kbd>S</kbd></button>${highlight?'':'<button data-a="reloj" title="Si el video viene cortado y el reloj del marcador queda corrido: fija cuánto marca el reloj en este punto del video.">Ajustar reloj aquí</button>'}<button data-a="borrar" class="el-grande">Borrar clip <kbd>Supr</kbd></button><button data-a="deshacer">Deshacer <kbd>Ctrl+Z</kbd></button><button data-a="rehacer">Rehacer <kbd>Ctrl+Y</kbd></button><span class="el-sep"></span><button data-a="iman" class="activo" title="Imán (N): al recortar o mover el cabezal se pega a los cortes, a los goles y al cabezal">🧲 Imán</button><button data-a="alejar" title="Alejar (−)">Zoom −</button><button data-a="ajustar">Ver todo</button><button data-a="acercar" title="Acercar (+)">Zoom +</button>
 ${highlight?'':'<span class="el-sep"></span><button data-a="marcarHighlight" class="el-grande el-marcar" title="Pone una marca en el punto del cabezal con su protagonista (Local, Visita o Ambos) para armar después el highlight por equipo. El cabezal debe estar sobre un video.">⭐ Marcar highlight</button><span class="el-sep"></span><button data-a="entretiempo" class="el-grande el-pegar">Pegar animación de entretiempo <kbd>E</kbd></button><button data-a="pegarInicio" class="el-pegar" title="Vuelve a poner la animación de inicio si la borraste de la línea sin querer">Pegar animación de inicio</button><button data-a="pegarCierre" class="el-pegar" title="Vuelve a poner la animación de cierre (final) si la borraste de la línea sin querer">Pegar animación de cierre</button><button data-a="resumenes" title="Vuelve a leer el partido en la liga, rehace los resúmenes (entretiempo y final) y agrega el resumen final a la línea si no está">Rehacer resúmenes</button><span class="el-anim suave" role="status"></span>'}</div>
 ${highlight?`<div class="el-prot-editor" hidden><span class="suave">Protagonista de este clip:</span><div class="el-prot-botones"><button data-prot="local"></button><button data-prot="visita"></button><button data-prot="ambos">Ambos</button><button data-prot="" class="discreto">— Ninguno</button></div></div>`:''}
 <div class="el-linea"><div class="el-lienzo"><div class="el-regla"></div><div class="el-pista"></div><div class="el-goles" aria-label="Goles y tarjetas de la planilla"></div><div class="el-marcas" aria-label="Marcas para el highlight"></div><div class="el-cabezal"><span></span></div></div></div>
 <div class="el-goles-lista" aria-live="polite"></div>
 ${highlight?'':'<details class="el-atajos"><summary>Atajos de teclado y ayuda</summary>'}<p class="el-ayuda suave"><kbd>Espacio</kbd> reproducir · <kbd>J</kbd>/<kbd>K</kbd>/<kbd>L</kbd> atrás/pausa/adelante (L otra vez = más rápido) · <kbd>I</kbd>/<kbd>O</kbd> entrada/salida del clip en el cabezal · <kbd>C</kbd> o <kbd>S</kbd> cortar · <kbd>↑</kbd>/<kbd>↓</kbd> corte anterior/siguiente · <kbd>N</kbd> imán · Ctrl+clic selección múltiple (arrastra uno y se mueven todos juntos) · <kbd>Supr</kbd> borrar.<br>Arrastra un clip para cambiar su orden · arrastra sus bordes para recortar el inicio o el fin · clic en la regla para mover el cabezal · ${highlight?'clic en una transición para cambiarla':'la animación inicial y la final se ponen solas; antes de la final va sola la animación con el resumen y las estadísticas del partido'}.${highlight?'':'<br>⭐ <strong>Marcar highlight</strong>: pon el cabezal sobre un video y pulsa el botón para marcar una jugada; elige de quién es (Local, Visita o Ambos). Las marcas salen sobre la línea con una estrella: clic en una para borrarla.'}</p>${highlight?'':'</details>'}
 <div class="el-opciones">${highlight?'<label><input type="checkbox" data-o="inicio"> Animación inicial</label><label><input type="checkbox" data-o="final"> Animación final</label>':'<label><input type="checkbox" data-o="inicio"> Animación inicial</label><label title="Animación con el resumen y las estadísticas del partido, justo antes de la animación final"><input type="checkbox" data-o="resumen"> Resumen final (estadísticas)</label><label><input type="checkbox" data-o="final"> Animación final</label><label title="Recomprime sólo los bordes de cada corte (más lento). Sin marcar, los cortes se ajustan a fotogramas clave."><input type="checkbox" data-o="exacto"> Corte exacto</label><label title="Recomprime todo el video con el marcador de la planilla (lento en CPU)."><input type="checkbox" data-o="marcador"> Marcador en la imagen</label>'}<span class="el-resumen suave"></span></div>
 <div class="el-trabajo">${highlight?'':'<h3>Exportar</h3>'}<div class="el-fila"><button class="el-grande principal" data-a="compilar">${highlight?'Compilar highlight':'Compilar video'}</button>${highlight?'<button class="el-grande el-equipo" data-a="equipoLocal" title="Compila un video sólo con los clips de este equipo (y los de «Ambos»), sin tocar el highlight completo"></button><button class="el-grande el-equipo" data-a="equipoVisita" title="Compila un video sólo con los clips de este equipo (y los de «Ambos»), sin tocar el highlight completo"></button>':'<button class="el-grande" data-a="exportarHighlight">Highlight del partido</button><button class="el-grande" data-a="exportarLocal"></button><button class="el-grande" data-a="exportarVisita"></button>'}<button data-a="cancelar" hidden>Cancelar</button><button data-a="carpeta">Abrir carpeta</button></div>${highlight?'':'<div class="el-fila el-exportar"><label>Highlights: <input type="number" data-x="antes" min="1" max="60" step="1" value="10" aria-label="Segundos antes de cada gol"> s antes</label><label>y <input type="number" data-x="despues" min="0" max="30" step="1" value="5" aria-label="Segundos después de cada gol"> s después de cada gol o jugada ⭐</label></div><p class="el-exportar-estado suave" role="status"></p>'}<div class="el-progreso" hidden><progress max="100"></progress><p role="status"></p></div></div>
 <div class="el-trabajo el-youtube">${highlight?'':'<h3>YouTube</h3>'}<div class="el-fila">${highlight?'':'<button class="el-grande" data-a="sesion">Iniciar sesión</button>'}<button class="el-grande principal" data-a="subir">${highlight?'Subir highlight a YouTube':'Subir video'}</button>${highlight?'':'<button class="el-grande" data-a="subirFecha" title="Sube uno tras otro los partidos ya compilados de la misma fecha (sin highlights)">Subir todos los videos de la fecha</button>'}<span class="el-canal suave"></span></div><div class="el-progreso-subida" hidden><progress max="100"></progress><p role="status"></p></div><p class="el-enlace"></p>${highlight?'':'<p class="el-fecha suave" role="status"></p>'}</div>`;
 cont.append(raiz);
 const $=s=>raiz.querySelector(s),video=$('video'),pista=$('.el-pista'),regla=$('.el-regla'),lienzo=$('.el-lienzo'),cabezal=$('.el-cabezal'),zonaLinea=$('.el-linea');
 const q=()=>'fixture='+encodeURIComponent(fixture??'');
 const medios=()=>highlight?datos?.mediosHighlight||[]:datos?.medios||[];
 // MPG/AVI/TS…: el visor no los reproduce; la vista previa usa la versión liviana (proxy) que se crea sola al importar.
 const noNativo=id=>{const m=medios().find(x=>x.id===id);return !!m&&!NATIVO.test(String(m.ruta||m.nombre||''));};
 const medio=id=>medios().find(m=>m.id===id);
 const urlVideo=id=>`/partido-completo/linea/video?${q()}&medio=${encodeURIComponent(id)}${(usarProxy||noNativo(id))&&proxys[id]?.estado==='listo'?'&proxy=1':''}`;
 const urlFoto=(id,s)=>`/partido-completo/linea/miniatura?${q()}&medio=${encodeURIComponent(id)}&t=${Math.round(s/2)*2}`;
 const avisar=fn=>Promise.resolve().then(fn).catch(error);
 // ---------- piezas automáticas ----------
 function normalizar(l){
  if(!datos)return l;const p=datos.piezas||{};
  if(highlight)return conPiezasHighlight(l,ops,p);
  return conAnimaciones(l,{inicio:ops.inicio!==false&&p.inicio?.duracion?{duracion:p.inicio.duracion}:null,final:ops.final!==false&&p.final?.duracion?{duracion:p.final.duracion}:null,
   resumen:ops.resumen!==false?{duracion:p.resumenPartido?.duracion||8}:null,entretiempo:ops.entretiempo!==false?{duracion:p.entretiempo?.duracion||8}:null});
 }
 function aplicar(nuevo,{historial=true}={}){nuevo=normalizar(nuevo);if(historial)hist.hacer(nuevo);else hist.actual=nuevo;items=nuevo;t=Math.min(t,duracionTotal(items));pintar();vista(t);programarGuardado();}
 function programarGuardado(){clearTimeout(guardarTimer);guardarTimer=setTimeout(guardar,500);}
 async function guardar(){const cuerpo={fixture_id:fixture,tipo:modo,items,opciones:ops};const f=JSON.stringify(cuerpo);if(f===ultimoGuardado)return;try{await api('/partido-completo/linea/guardar',cuerpo);ultimoGuardado=f;if(!highlight)cargarMarcador();}catch(e){error(e);}}
 // ---------- bandeja ----------
 function pintarMedios(){if(!highlight){pintarMesa();return;}
  const lista=[...medios()].sort((a,b)=>highlight?(a.orden-b.orden):natural(a.nombre,b.nombre));
  $('.el-medios').replaceChildren(...(lista.length?lista.map(m=>{
   const usado=items.some(it=>it.medio===m.id),px=proxys[m.id];
   const tarjeta=el('div',{class:'el-medio'+(usado?' usado':''),draggable:'true',title:m.carpeta?m.carpeta+'\\'+m.nombre:m.nombre},
    el('img',{src:urlFoto(m.id,Math.min(1,m.duracion/2)),alt:'',loading:'lazy'}),
    el('div',{class:'el-medio-txt'},el('strong',{text:m.nombre}),el('span',{text:`${reloj(m.duracion)}${m.bytes?' · '+mb(m.bytes)+' MB':''}${m.calidad?.alto?' · '+m.calidad.alto+'p'+Math.round(m.calidad.fps||0):''}${m.tipo?' · '+(m.tipo==='gol'?'Gol':'Jugada'):''}${usado?' · en la línea':''}${px?.estado==='trabajando'?' · vista liviana '+(px.porcentaje||0)+'%':px?.estado==='en_cola'?' · vista liviana en cola':px?.estado==='listo'?' · vista liviana lista':''}`})),
    el('button',{text:'+ Agregar',title:'Agregar al final de la línea',onclick:()=>agregarMedios([m.id])}),
    ...(!highlight&&m.origen!=='parte'&&!usado?[el('button',{text:'Quitar',class:'discreto',onclick:()=>avisar(async()=>{await api('/partido-completo/linea/quitar-medio',{fixture_id:fixture,id:m.id});await cargar();})})]:[]));
   tarjeta.ondragstart=e=>{e.dataTransfer.setData('text/x-medio',m.id);e.dataTransfer.effectAllowed='copy';};return tarjeta;}):[el('p',{class:'suave',text:highlight?'Todavía no hay goles ni jugadas guardadas en este partido.':'Importa los videos del partido (botón o arrastrar).'})]));
 }
 // ---------- Mesa de trabajo: videos importados de todos los partidos (persisten en disco) ----------
 async function desdeMesa(id,posicion=null){if(!fixture)throw Error('Primero elige el partido (arriba).');const r=await api('/partido-completo/linea/mesa/agregar',{fixture_id:fixture,ids:[id]});
  if(r.errores?.length)throw Error(r.errores.join('; '));await cargar();agregarMedios([id],posicion);
  // MPG, AVI…: la vista previa necesita una versión liviana
  if(noNativo(id)&&proxys[id]?.estado!=='listo'){proxys[id]=await api('/partido-completo/linea/proxy',{fixture_id:fixture,id});estadoMesa('Preparando una versión liviana de ese video para poder verlo aquí.');}}
 async function quitarMesa(m,borrarArchivo=false){let r=await api('/partido-completo/linea/mesa/quitar',{id:m.id,borrarArchivo});
  if(r.confirmar){if(!confirm(r.mensaje+(borrarArchivo?'':' ¿Quitar de la mesa?')))return;r=await api('/partido-completo/linea/mesa/quitar',{id:m.id,borrarArchivo,confirmado:true});}
  await cargar();$('.el-copia-estado').textContent=r.borrado?`Archivo borrado: ${m.nombre}`:`Quitado de la mesa: ${m.nombre} (el archivo sigue en el disco)`;}
 // ---------- Mesas guardadas (como proyectos/colecciones de DaVinci) ----------
 function dialogoMesa(html,alAbrir){let d=raiz.querySelector('dialog.el-mesa-dialogo');if(!d){d=el('dialog',{class:'el-reloj el-mesa-dialogo'});raiz.append(d);
   // 16-11: la sección «Partido completo» escucha 'change' de todos los [name] y reescribe sus valores al refrescar:
   // con eso el nombre de la mesa se borraba al pulsar Guardar («Completa este campo»). Los diálogos de la mesa no salen.
   for(const t of ['change','input'])d.addEventListener(t,e=>e.stopPropagation());}
  d.innerHTML=html;return new Promise(ok=>{d.onclose=()=>ok(d.returnValue);d.returnValue='';d.showModal();alAbrir?.(d);});}
 async function pedirNombre(titulo,valor=''){let nombre=valor;const r=await dialogoMesa(`<form method="dialog"><h3></h3><label>Nombre de la mesa<input class="em-nombre" maxlength="80" required autocomplete="off"></label><p class="suave">Por ejemplo «Fecha 3 Pulpos vs Cuervos» o «Goles del mes». Sólo se guarda la lista de videos: los archivos no se mueven.</p><menu><button value="cancelar" formnovalidate>Cancelar</button><button value="ok" class="principal">Guardar</button></menu></form>`,
  d=>{d.querySelector('h3').textContent=titulo;const i=d.querySelector('input');i.value=valor;i.focus();i.select();i.oninput=()=>{nombre=i.value;};});return r==='ok'&&String(nombre||'').trim()?String(nombre).trim():null;}
 const tresOpciones=mensaje=>dialogoMesa(`<form method="dialog"><h3>Cambios sin guardar</h3><p class="em-msg"></p><menu><button value="cancelar">Cancelar</button><button value="descartar">Descartar cambios</button><button value="guardar" class="principal">Guardar y seguir</button></menu></form>`,d=>{d.querySelector('.em-msg').textContent=mensaje;});
 const estadoMesa=t=>{$('.el-copia-estado').textContent=t;};
 async function guardarComo(){const a=datos?.mesaActiva;
  // 16-11: sin nombre, el campo venía vacío y «Guardar» mostraba «Completa este campo». Ahora trae un nombre sugerido (editable).
  const hoy=new Date(),dd=String(hoy.getDate()).padStart(2,'0'),mm=String(hoy.getMonth()+1).padStart(2,'0'),hh=String(hoy.getHours()).padStart(2,'0'),mi=String(hoy.getMinutes()).padStart(2,'0');
  const sugerido=a?.nombre||`Mesa ${dd}-${mm} ${hh}.${mi}`;
  const n=await pedirNombre(a?.nombre?'Guardar mesa como…':'Ponle nombre a la mesa',sugerido);if(!n)return false;let r=await api('/partido-completo/linea/mesa/guardar',{nombre:n});
  if(r.confirmar){if(!confirm(r.mensaje))return false;r=await api('/partido-completo/linea/mesa/guardar',{nombre:n,sobrescribir:true});}await cargar();estadoMesa(`Mesa guardada: «${r.nombre}» (${r.videos} video${r.videos===1?'':'s'}).`);return true;}
 async function guardarMesa(){const r=await api('/partido-completo/linea/mesa/guardar',{});if(r.pedirNombre)return guardarComo();await cargar();estadoMesa(`Mesa guardada: «${r.nombre}».`);return true;}
 async function cargarMesa(clave,modo){let r=await api('/partido-completo/linea/mesa/cargar',{clave,modo});
  if(r.confirmar){const op=await tresOpciones(r.mensaje);if(op!=='guardar'&&op!=='descartar')return false;if(op==='guardar'&&!await guardarMesa())return false;r=await api('/partido-completo/linea/mesa/cargar',{clave,modo,descartar:true});}
  await cargar();estadoMesa(modo==='unir'?`Se agregaron ${r.agregados} video(s) de «${r.nombre}» a la mesa actual.`:`Mesa cargada: «${r.nombre}» (${r.videos} video${r.videos===1?'':'s'}).`);return true;}
 async function nuevaMesa(){let r=await api('/partido-completo/linea/mesa/nueva',{});
  if(r.confirmar){const op=await tresOpciones(r.mensaje);if(op!=='guardar'&&op!=='descartar')return false;if(op==='guardar'&&!await guardarMesa())return false;r=await api('/partido-completo/linea/mesa/nueva',{descartar:true});}
  await cargar();estadoMesa('Mesa nueva, vacía y sin nombre. Los videos que importes quedarán aquí; guárdala con «Guardar mesa como…».');return true;}
 async function abrirMesas(){const {guardadas}=await api('/partido-completo/linea/mesa/guardadas');let accion=null;
  const filas=guardadas.map(g=>`<tr data-clave="${g.clave}"><td><strong></strong>${g.activa?' <span class="suave">(activa)</span>':''}</td><td>${g.videos}</td><td class="suave">${g.modificado?new Date(g.modificado).toLocaleString('es-CL',{dateStyle:'short',timeStyle:'short'}):'—'}</td>
   <td><button value="reemplazar">Cargar</button> <button value="unir" title="Agrega sus videos a la mesa actual">Agregar a la actual</button> <button value="renombrar">Renombrar</button> <button value="borrar" title="Borra sólo la mesa guardada; los videos no se tocan">Borrar</button></td></tr>`).join('');
  await dialogoMesa(`<form method="dialog"><h3>Mesas guardadas</h3>${guardadas.length?`<table class="em-tabla"><tr><th>Nombre</th><th>Videos</th><th>Modificada</th><th></th></tr>${filas}</table>`:'<p class="suave">Todavía no hay mesas guardadas: usa «Guardar mesa como…».</p>'}<menu><button value="cerrar">Cerrar</button></menu></form>`,
   d=>{d.querySelectorAll('tr[data-clave]').forEach((tr,i)=>{tr.querySelector('strong').textContent=guardadas[i].nombre;tr.querySelectorAll('button').forEach(b=>b.onclick=()=>{accion={clave:tr.dataset.clave,nombre:guardadas[i].nombre,que:b.value};});});});
  if(!accion)return;const {clave,nombre,que}=accion;
  if(que==='reemplazar'||que==='unir')await cargarMesa(clave,que);
  else if(que==='renombrar'){const n=await pedirNombre('Renombrar «'+nombre+'»',nombre);if(n){await api('/partido-completo/linea/mesa/renombrar',{clave,nombre:n});await cargar();estadoMesa(`Mesa renombrada: «${n}».`);}await abrirMesas();}
  else if(que==='borrar'){if(confirm(`¿Borrar la mesa guardada «${nombre}»? Sólo se borra la lista: los videos no se tocan.`)){await api('/partido-completo/linea/mesa/borrar-guardada',{clave});await cargar();estadoMesa(`Mesa guardada borrada: «${nombre}» (los videos siguen en el disco).`);}await abrirMesas();}}
 {const m=$('.el-mesa');if(m){m.querySelector('.el-mesa-acciones').onclick=e=>{const b=e.target.closest('button[data-m]');if(!b)return;avisar(b.dataset.m==='nueva'?nuevaMesa:b.dataset.m==='guardar'?guardarMesa:b.dataset.m==='como'?guardarComo:abrirMesas);};
  m.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();e.stopPropagation();avisar(guardarMesa);}});}}
 function pintarMesa(){const lista=$('.el-mesa-lista');if(!lista)return;// en la misma lista van los videos del partido que no se importaron a la mesa (los que manda el iPhone)
  const enMesa=datos?.mesa||suelta?.medios||[],ids=new Set(enMesa.map(m=>m.id)),mesa=[...enMesa,...medios().filter(m=>!ids.has(m.id)).map(m=>({...m,propio:true,enPartido:true}))].sort((a,b)=>natural(a.nombre,b.nombre));
  const act=datos?.mesaActiva||suelta?.activa,nom=$('.el-mesa-nombre');nom.textContent=(act?.nombre?'«'+act.nombre+'»':'(sin nombre)')+(act?.cambios?' ●':'');nom.title=act?.cambios?'Tiene cambios sin guardar':'Guardada';nom.classList.toggle('sin-guardar',!!act?.cambios);
  $('.el-mesa-cuenta').textContent=mesa.length?`(${mesa.length} video${mesa.length>1?'s':''}${mesa.some(m=>m.falta)?' · '+mesa.filter(m=>m.falta).length+' sin archivo':''})`:'';
  lista.replaceChildren(...(mesa.length?mesa.map(m=>{const enLinea=items.some(it=>it.medio===m.id),usado=m.usadoEn?.length?' · en la línea de '+m.usadoEn.join(', '):enLinea?' · en la línea':'',px=proxys[m.id],agregar=()=>m.propio?agregarMedios([m.id]):avisar(()=>desdeMesa(m.id));
   const tarjeta=el('div',{class:'el-medio el-mesa-medio'+(m.falta?' falta':'')+(enLinea?' usado':''),draggable:m.falta?'false':'true',title:m.ruta},
    m.falta?el('div',{class:'el-mesa-sin',text:'Sin archivo'}):el('img',{src:m.propio?urlFoto(m.id,Math.min(1,m.duracion/2)):'/partido-completo/linea/mesa/miniatura?id='+encodeURIComponent(m.id),alt:'',loading:'lazy',draggable:'false'}),
    el('div',{class:'el-medio-txt'},el('strong',{text:m.nombre}),el('span',{text:`${m.duracion?reloj(m.duracion):'—'}${m.bytes?' · '+mb(m.bytes)+' MB':''}${m.carpeta?' · '+m.carpeta:''}${m.falta?' · el archivo ya no existe':''}${m.propio?' · recibido del iPhone':''}${usado}${['trabajando','en_cola'].includes(px?.estado)?' · preparando vista liviana '+(px.porcentaje||0)+' %':''}`})),
    el('div',{class:'el-mesa-botones'},el('button',{text:'+ A la línea',title:'Agregar al final de la línea de este partido',disabled:m.falta,onclick:agregar}),...(m.propio?[]:[
    el('button',{text:'Quitar',class:'discreto',title:'Quitar de la mesa (no borra el archivo)',onclick:()=>avisar(()=>quitarMesa(m))}),
    el('button',{text:'Borrar archivo…',class:'discreto',title:'Borra el archivo del disco (pide confirmación)',disabled:m.falta,onclick:()=>avisar(()=>quitarMesa(m,true))})])));
   if(!m.falta)tarjeta.ondragstart=e=>{e.dataTransfer.setData(m.propio?'text/x-medio':'text/x-mesa',m.id);e.dataTransfer.effectAllowed='copy';};return tarjeta;}):[el('p',{class:'suave',text:'Vacía. Los videos que importes quedan aquí.'})]));}
 function agregarMedios(ids,posicion=null){const nuevos=ids.map(medio).filter(Boolean).map(m=>crearClip(m));if(!nuevos.length)return;let l=[...items];
  if(posicion==null){posicion=l.length;if(l.at(-1)?.animacion==='final')posicion--;}
  l.splice(posicion,0,...nuevos);sel=nuevos[0].id;aplicar(l);if(ajustado)verTodo();}
 async function importar(files){
  files=[...files].filter(f=>VIDEO_IMPORTABLE.test(f.name)).sort((a,b)=>natural(a.name,b.name));if(!files.length)throw Error('Elige videos (MOV, MP4, MPG, MKV, AVI, TS…).');
  const rutas=files.map(f=>{try{return window.cerritosEscritorio?.ruta?.(f)||null;}catch{return null;}});
  const estado=$('.el-copia-estado');let errores=[],n=0;
  if(rutas.every(Boolean)){estado.textContent='Revisando '+files.length+' video(s)…';const r=await api('/partido-completo/linea/mesa/importar',{rutas});errores=r.errores||[];n=r.agregados.length;}
  else{// navegador sin rutas: se copian por bloques (lento con videos de varios GB; mejor la app de escritorio)
   if(!fixture)throw Error('Primero elige el partido (arriba): los videos se copian a su carpeta.');
   const barra=$('.el-copia');barra.hidden=false;const total=files.reduce((s,f)=>s+f.size,0);let hecho=0;
   try{for(const f of files){let off=0;while(off<f.size){const r=await fetch(`/partido-completo/linea/bloque?${q()}&nombre=${encodeURIComponent(f.name)}&offset=${off}&total=${f.size}`,{method:'POST',headers:{'X-Cerritos':'1','Content-Type':'application/octet-stream'},body:f.slice(off,Math.min(f.size,off+BLOQUE))});const d=await r.json();if(!r.ok)throw Error(d.error||'Falló la copia.');off=d.offset;barra.value=(hecho+off)/total;estado.textContent=`Copiando ${f.name} · ${mb(hecho+off)} / ${mb(total)} MB`;}hecho+=f.size;n++;}}
   finally{barra.hidden=true;}}
  await cargar();estado.textContent=(n?`${n} video${n===1?'':'s'} en la mesa de trabajo.`:'No se importó ningún video.')+(errores.length?' No se pudieron usar: '+errores.join('; '):'');}
 if(!highlight){const input=$('input[type=file]');input.onchange=()=>avisar(async()=>{try{await importar(input.files);}finally{input.value='';}});}
 raiz.addEventListener('dragover',e=>{if([...e.dataTransfer.types].some(x=>x==='Files'||x==='text/x-medio'||x==='text/x-mesa')){e.preventDefault();raiz.classList.add('soltando');}});
 raiz.addEventListener('dragleave',e=>{if(!raiz.contains(e.relatedTarget))raiz.classList.remove('soltando');});
 raiz.addEventListener('drop',e=>{raiz.classList.remove('soltando');const mesa=e.dataTransfer.getData('text/x-mesa');if(mesa){e.preventDefault();const pos=zonaLinea.contains(e.target)?indiceEn(e.clientX):null;avisar(()=>desdeMesa(mesa,pos));return;}const id=e.dataTransfer.getData('text/x-medio');if(id){e.preventDefault();agregarMedios([id],zonaLinea.contains(e.target)?indiceEn(e.clientX):null);return;}if(!highlight&&e.dataTransfer.files.length){e.preventDefault();avisar(()=>importar(e.dataTransfer.files));}});
 // ---------- línea ----------
 const xDe=s=>s*pps,sDe=x=>x/pps;
 // Imán: puntos donde se pega (bordes de clips, goles, cabezal) si quedan a menos de 8 px. Alt = sin imán.
 function imantar(s,{sin=null,cabezal=true}={}){const puntos=[0,duracionTotal(items)];for(const p of posiciones(items))if(p.id!==sin)puntos.push(p.t0,p.t1);for(const g of eventosVista())if(g.t!=null)puntos.push(g.t);if(cabezal)puntos.push(t);
  let mejor=s,dist=sDe(8);for(const x of puntos)if(Math.abs(x-s)<dist){dist=Math.abs(x-s);mejor=x;}return mejor;}
 // Lo que no se arrastra: transiciones y, en el partido, las animaciones fijas (inicio, final, resúmenes).
 const esFijo=it=>it.tipo==='transicion'||(it.tipo==='animacion'&&it.animacion!=='entretiempo');
 function indiceEn(clientX){const x=clientX-lienzo.getBoundingClientRect().left,s=sDe(x),p=posiciones(items);let i=p.findIndex(it=>s<(it.t0+it.t1)/2);if(i<0)i=p.length;if(items[0]?.animacion==='inicio')i=Math.max(1,i);if(items.at(-1)?.animacion==='final')i=Math.min(items.length-1,i);return i;}
 function paso(){const objetivo=90/pps;return [1,2,5,10,15,30,60,120,300,600,900,1800,3600].find(x=>x>=objetivo)||3600;}
 function pintar(){
  const total=duracionTotal(items),ancho=Math.max(zonaLinea.clientWidth-20,xDe(total)+160);lienzo.style.width=ancho+'px';
  const p=paso(),marcas=[];for(let s=0;s<=sDe(ancho);s+=p)marcas.push(el('span',{class:'el-marca',style:`left:${xDe(s)}px`,text:reloj(s)}));
  // huecos de grabación del armado automático (celular desconectado): marca roja en la regla
  if(!highlight)for(const h of datos?.linea?.huecos||[])if(h.t!=null)marcas.push(el('span',{class:'el-marca el-hueco',style:`left:${xDe(h.t)}px;color:#E5564E;font-weight:700`,title:`Hueco de ${Math.round(h.segundos)} s (${h.periodo}T, cápsula ${h.capsula})`,text:'▲ hueco'}));regla.replaceChildren(...marcas);
  pista.replaceChildren(...posiciones(items).map((it,i)=>{
   const w=Math.max(8,xDe(it.t1-it.t0)),fijo=esFijo(it);
   const caja=el('div',{class:`el-item el-${it.tipo}${it.animacion?' el-'+it.animacion:''}${sel===it.id||selMulti.has(it.id)?' sel':''}${fijo?' fijo':''}`,style:`left:${xDe(it.t0)}px;width:${w}px`,'data-i':i,title:`${it.nombre} · ${reloj(duracionItem(it))}${it.tipo==='clip'?` (desde ${reloj(it.inicio)} hasta ${reloj(it.fin)} del video)`:''}`});
   if(it.tipo==='clip'){const n=Math.max(1,Math.min(24,Math.floor(w/110)));const fotos=el('div',{class:'el-fotos'});if(w>40){const paso=(it.fin-it.inicio)/n,g=2**Math.ceil(Math.log2(Math.max(2,paso)));for(let k=0;k<n;k++)fotos.append(el('img',{src:urlFoto(it.medio,Math.min(it.fin,Math.max(it.inicio,Math.round((it.inicio+(k+.5)*paso)/g)*g))),alt:'',loading:'lazy',draggable:'false'}));}const md=medio(it.medio);if(md?.duracion>0&&w>30)caja.append(el('div',{class:'el-onda',style:`background-image:url('/partido-completo/linea/onda?${q()}&medio=${encodeURIComponent(it.medio)}');background-size:${xDe(md.duracion)}px 100%;background-position:${-xDe(it.inicio)}px 0`}));caja.append(fotos,el('div',{class:'el-borde izq',title:'Arrastra para recortar el inicio'}),el('div',{class:'el-borde der',title:'Arrastra para recortar el fin'}));}
   else if(datos?.piezas?.logo)caja.append(el('img',{class:'el-logo',src:'/partido-completo/linea/logo'+(it.tipo==='animacion'?'?cual=liga':''),alt:'',draggable:'false'}));
   caja.append(el('span',{class:'el-nombre',text:w>50?`${it.nombre} · ${reloj(duracionItem(it))}`:''}));
   if(highlight&&it.tipo==='clip'&&it.protagonista)caja.append(el('span',{class:'el-prot prot-'+it.protagonista,title:'Protagonista: '+nombreProtagonista(it.protagonista),text:nombreProtagonista(it.protagonista)}));return caja;}));
  const e=sel&&items.find(it=>it.id===sel);
  $('[data-a="dividir"]').disabled=!(itemEn(items,t)?.item.tipo==='clip');$('[data-a="borrar"]').disabled=(!e||e.tipo==='transicion')&&selMulti.size<2;
  $('[data-a="deshacer"]').disabled=!hist.puedeDeshacer;$('[data-a="rehacer"]').disabled=!hist.puedeRehacer;
  // Los botones de re-pegar inicio/cierre quedan deshabilitados cuando esa animación ya está en la línea (sólo en partido).
  {const bi=$('[data-a="pegarInicio"]'),bf=$('[data-a="pegarCierre"]');if(bi)bi.disabled=items.some(it=>it.animacion==='inicio');if(bf)bf.disabled=items.some(it=>it.animacion==='final');}
  const clips=items.filter(it=>it.tipo==='clip');const lv=datos?.linea,av=!highlight&&lv?.automatica?` · armado solo al finalizar${lv.faltan?.length?' · ⚠ faltan '+lv.faltan.length+' tramo(s)':''}${lv.huecos?.length?' · ⚠ '+lv.huecos.length+' hueco(s)':''}`:highlight&&datos?.lineaHighlight?.alcance==='1T'?' · highlight del 1T (entretiempo)':'';
  $('.el-resumen').textContent=`${clips.length} clip(s) · duración total ${reloj(total)}${av}`;
  {const b=$('[data-a="transiciones"]'),f=transicionFija(ops);if(b)b.textContent='Transiciones: '+(f===0?'ninguna':f?EFECTOS[f-1].nombre:'se alternan');}
  pintarCabezal();pintarMedios();pintarGoles();pintarMarcas();pintarProtagonista();
 }
 // ---------- protagonista del clip seleccionado (sólo modo highlight) ----------
 // Con un clip seleccionado muestra cuatro opciones: Local / Visita / Ambos / — (Ninguno, quita el campo). Al elegir,
 // actualiza ese clip y llama aplicar(): re-normaliza y guarda (el servidor conserva `protagonista` con extrasClip).
 function pintarProtagonista(){const ed=$('.el-prot-editor');if(!ed)return;const it=sel&&items.find(x=>x.id===sel&&x.tipo==='clip');
  ed.hidden=!it;if(!it)return;
  ed.querySelector('[data-prot="local"]').textContent=nombreProtagonista('local');
  ed.querySelector('[data-prot="visita"]').textContent=nombreProtagonista('visita');
  for(const b of ed.querySelectorAll('button[data-prot]'))b.classList.toggle('activo',(b.dataset.prot||'')===(it.protagonista||''));}
 function fijarProtagonista(prot){const i=items.findIndex(x=>x.id===sel&&x.tipo==='clip');if(i<0)return;
  const it={...items[i]};if(prot)it.protagonista=prot;else delete it.protagonista;const l=[...items];l[i]=it;aplicar(l);
  $('.el-resumen').textContent=prot?`Protagonista del clip: ${nombreProtagonista(prot)}.`:'Clip sin protagonista.';}
 // ---------- marcas para el highlight (estrellas sobre la línea, sólo modo partido) ----------
 // Cada marca apunta a un punto de un video original (medio + segundo tv). Para dibujarla hay que pasarla al instante de
 // la LÍNEA: se busca el clip de ese video que contiene tv y se le suma su t0. Si quedó recortado fuera, no se dibuja.
 function instanteDeMarca(m){for(const it of posiciones(items))if(it.tipo==='clip'&&it.medio===m.medio&&m.tv>=it.inicio-1e-3&&m.tv<=it.fin+1e-3)return it.t0+(m.tv-it.inicio);return null;}
 const nombreProtagonista=p=>p==='local'?(datos?.partido?.equipo_local||'Local'):p==='visita'?(datos?.partido?.equipo_visitante||'Visita'):'Ambos';
 function pintarMarcas(){const capa=$('.el-marcas');if(!capa)return;if(highlight){capa.replaceChildren();return;}
  capa.replaceChildren(...marcas.map(m=>{const inst=instanteDeMarca(m);if(inst==null)return null;
   return el('div',{class:'el-marca-h prot-'+m.protagonista,style:`left:${xDe(inst)}px`,'data-marca':m.id,title:`Marca para el highlight · ${nombreProtagonista(m.protagonista)} · ${reloj(inst)} de la línea\nClic para borrarla`},el('span',{text:'⭐ '+nombreProtagonista(m.protagonista)}));}).filter(Boolean));}
 // Diálogo chico para elegir el protagonista de la jugada (mismo patrón de diálogos del archivo).
 function dialogoProtagonista(){let d=raiz.querySelector('dialog.el-marca-dialogo');if(!d){d=el('dialog',{class:'el-reloj el-marca-dialogo'});raiz.append(d);}
  d.innerHTML=`<form method="dialog"><h3>¿De quién es esta jugada?</h3><p class="suave">Se guarda una marca en el cabezal para armar después el highlight por equipo.</p><menu class="em-prot"><button value="local" class="el-grande"></button><button value="visita" class="el-grande"></button><button value="ambos" class="el-grande">Ambos</button><button value="" class="discreto" formnovalidate>Cancelar</button></menu></form>`;
  d.querySelector('[value="local"]').textContent=nombreProtagonista('local');d.querySelector('[value="visita"]').textContent=nombreProtagonista('visita');
  return new Promise(ok=>{d.onclose=()=>ok(['local','visita','ambos'].includes(d.returnValue)?d.returnValue:null);d.returnValue='';d.showModal();});}
 async function guardarMarcas(){if(fixture==null)return;try{const r=await api('/partido-completo/linea/marcas',{fixture_id:fixture,marcasHighlight:marcas});marcas=r.marcasHighlight||marcas;pintarMarcas();}catch(e){error(e);}}
 async function borrarMarca(id){const m=marcas.find(x=>x.id===id);if(!m)return;if(!confirm('¿Borrar esta marca para el highlight?'))return;marcas=marcas.filter(x=>x.id!==id);pintarMarcas();await guardarMarcas();}
 // ---------- goles de la planilla en la línea (líneas amarillas) ----------
 // Partido: el servidor ubica cada gol de la planilla en la línea con el mismo reloj del marcador quemado (goles-linea.mjs).
 // Highlight: cada clip de gol lleva su línea cerca del final. Clic = ir unos segundos antes y reproducir para comprobar;
 // arrastrar la línea o «El gol fue aquí» = corregir el tiempo del gol en la planilla (pide confirmación).
 let golSel=null;const ANTES_S=4,ICONO={gol:'⚽',amarilla:'🟨',roja:'🟥'};
 const golesVista=()=>highlight?golesEnHighlight(items,medios()).map(g=>({...g,clase:'gol',clave:'g'+g.id,etiqueta:g.nombre})):(marc?.ok?marc.goles||[]:[]).map(g=>({...g,clase:'gol',clave:'g'+g.id,etiqueta:`${g.periodo}T ${textoMinuto(g)} · ${g.jugador||'Autor sin anotar'}${g.en_contra?' (autogol)':''} · ${g.equipo||''}`}));
 // Tarjetas: se ven y se mueven igual que los goles (clave propia: un gol y una tarjeta pueden tener el mismo id).
 const tarjetasVista=()=>highlight||!marc?.ok?[]:(marc.tarjetas||[]).map(x=>({...x,clase:x.tipo,clave:'t'+x.id,etiqueta:`${x.minuto==null?'Sin minuto':x.periodo+'T '+textoMinuto(x)} · ${x.jugador} · ${x.equipo||''}`}));
 const eventosVista=()=>[...golesVista(),...tarjetasVista()];
 function pintarGoles(){const capa=$('.el-goles'),lista=$('.el-goles-lista');if(!capa)return;const gs=golesVista(),ts=tarjetasVista();
  capa.replaceChildren(...[...gs,...ts].filter(g=>g.t!=null).map(g=>el('div',{class:'el-gol'+(g.clase==='gol'?'':' el-tarjeta-'+g.clase)+(golSel===g.clave?' sel':'')+(g.aprox?' aprox':''),style:`left:${xDe(g.t)}px`,'data-gol':g.clave,title:`${g.clase==='gol'?'GOL':'TARJETA '+g.clase.toUpperCase()} ${g.etiqueta}\nClic: ver desde ${ANTES_S} s antes${highlight?'':' · Arrástrala si fue en otro momento'}`},el('span',{text:ICONO[g.clase]+' '+(highlight?g.etiqueta:`${textoMinuto(g)} ${g.jugador||''}`)}))));
  if(!lista)return;if(highlight||!gs.length&&!ts.length){lista.replaceChildren(...(!highlight&&marc&&!marc.ok&&fixture!=null?[el('p',{class:'suave',text:'Goles: '+(marc.mensaje||'sin planilla')})]:[]));return;}
  // Goles corregidos aquí que la liga todavía no tiene (la liga rechazó el cambio): botón para enviarlos cuando acepte.
  const pend=marc?.pendientes||[],falta=new Set(pend.map(p=>String(p.id)));
  lista.replaceChildren(el('div',{class:'el-gol-cab'},el('strong',{text:`Goles de la planilla (${gs.length})`}),...(pend.length?[el('button',{class:'el-pendientes',text:`Enviar goles corregidos a la liga (${pend.length})`,title:'Estos goles se corrigieron en este proyecto pero la planilla de la liga (y la página) todavía tiene el tiempo anterior. Muestra la lista y pide confirmar; el video no cambia.',onclick:()=>avisar(enviarPendientes)})]:[])),...gs.map(g=>el('div',{class:'el-gol-fila'+(golSel===g.clave?' sel':'')},
   el('span',{class:'el-gol-txt',text:`⚽ ${g.etiqueta}${g.t==null?' — '+(g.motivo||'no está en la línea'):' · en la línea '+reloj(g.t)}${falta.has(String(g.id))?' · corregido aquí, falta enviarlo a la liga':''}`}),
   el('button',{text:'Ver',disabled:g.t==null,title:`Ir ${ANTES_S} s antes del gol y reproducir`,onclick:()=>verGol(g)}),
   el('button',{text:'El gol fue aquí',title:'Usa la posición del cabezal como el momento real del gol (se guarda en la planilla, con confirmación)',onclick:()=>avisar(()=>corregirGol(g,t))}))),
   ...(ts.length?[el('div',{class:'el-gol-cab'},el('strong',{text:`Tarjetas de la planilla (${ts.length})`})),...ts.map(g=>el('div',{class:'el-gol-fila el-fila-'+g.clase+(golSel===g.clave?' sel':'')},
    el('span',{class:'el-gol-txt',text:`${ICONO[g.clase]} ${g.etiqueta}${g.t==null?' — '+(g.motivo||'no está en la línea'):' · en la línea '+reloj(g.t)}${g.movida&&!g.enLiga?' · movida aquí, falta en la liga':''}`}),
    el('button',{text:'Ver',disabled:g.t==null,onclick:()=>verGol(g)}),
    el('button',{text:'La tarjeta fue aquí',title:'Usa la posición del cabezal como el momento real de la tarjeta (se guarda en la liga, con confirmación)',onclick:()=>avisar(()=>corregirTarjeta(g,t))})))]:[]));}
 // Lista + confirmación (o sólo «Cerrar» para el resultado). Devuelve true si se aceptó.
 function dialogoLista(titulo,intro,lineas,boton=null){let d=raiz.querySelector('dialog.el-dialogo-lista');if(!d){d=el('dialog',{class:'el-reloj el-dialogo-lista'});raiz.append(d);}
  d.innerHTML='<form method="dialog"><h3></h3><p class="dl-intro"></p><ul class="dl-lista"></ul><menu></menu></form>';d.querySelector('h3').textContent=titulo;d.querySelector('.dl-intro').textContent=intro;
  d.querySelector('.dl-lista').replaceChildren(...lineas.map(t=>el('li',{text:t})));d.querySelector('menu').replaceChildren(...(boton?[el('button',{value:'cancelar',type:'submit',text:'Cancelar'}),el('button',{value:'ok',type:'submit',class:'el-grande',text:boton})]:[el('button',{value:'cerrar',type:'submit',class:'el-grande',text:'Cerrar'})]));
  return new Promise(ok=>{d.onclose=()=>ok(d.returnValue==='ok');d.returnValue='';d.showModal();});}
 async function enviarPendientes(){if(fixture==null)return;let r=await api('/partido-completo/linea/goles-pendientes',{fixture_id:fixture});
  if(r.confirmar){const n=r.lista.length;if(!await dialogoLista('Enviar goles corregidos a la liga',`Se enviará a la planilla de la liga el tiempo corregido de ${n} gol${n===1?'':'es'} (así la página muestra lo mismo que el video). El video y este proyecto no cambian.`,r.lista.map(x=>x.texto),'Enviar a la liga'))return;
   r=await api('/partido-completo/linea/goles-pendientes',{fixture_id:fixture,confirmado:true});}
  await cargarMarcador();if(r.nada){$('.el-resumen').textContent=r.mensaje;return;}
  const ok=r.enviados.length,resumen=`Entraron a la liga ${ok} gol${ok===1?'':'es'}${r.pendientes?`; ${r.pendientes===1?'queda 1 pendiente':'quedan '+r.pendientes+' pendientes'} (no se pierde nada: siguen corregidos en este proyecto)`:''}.`;$('.el-resumen').textContent=resumen;
  await dialogoLista('Goles enviados a la liga',resumen+(r.fallidos.length?' No entraron:':' La página de la liga ya muestra estos tiempos:'),r.fallidos.length?r.fallidos.map(f=>`${f.nombre}: ${f.motivo}`):r.enviados.map(x=>x.texto));}
 function verGol(g){golSel=g.clave;if(reproduciendo)parar();vista(Math.max(0,g.t-ANTES_S),{tocar:true});seguirCabezal();pintarGoles();play();}
 // Diálogo de confirmación con el valor anterior y el nuevo (la escritura va a la planilla de la liga).
 function dialogoGol(g,c){let d=raiz.querySelector('dialog.el-dialogo-gol');if(!d){d=el('dialog',{class:'el-reloj el-dialogo-gol'});raiz.append(d);}
  const esGol=g.clase==='gol',f=x=>x.minuto==null?'Sin minuto':`${x.periodo?x.periodo+'T ':''}${textoMinuto(x)}`;d.innerHTML=`<form method="dialog"><h3>Corregir el tiempo ${esGol?'del gol':'de la tarjeta'}</h3><p class="dg-quien"></p><table class="dg-tabla"><tr><th>Antes (planilla)</th><td class="dg-antes"></td></tr><tr><th>Nuevo</th><td class="dg-nuevo"></td></tr></table><p class="suave">Se guarda en la planilla de la liga. El marcador quemado, los resúmenes y el highlight usan el nuevo tiempo al volver a compilar.</p><menu><button value="cancelar" type="submit">Cancelar</button><button value="guardar" type="submit" class="el-grande principal">Guardar en la planilla</button></menu></form>`;
  d.querySelector('.dg-quien').textContent=`${ICONO[g.clase]} ${g.jugador||'Autor sin anotar'} · ${g.equipo||''}`;d.querySelector('.dg-antes').textContent=f(c.antes);d.querySelector('.dg-nuevo').textContent=f(c.nuevo);
  return new Promise(ok=>{d.onclose=()=>ok(d.returnValue==='guardar');d.returnValue='';d.showModal();});}
 // Tras mover un gol o una tarjeta los resúmenes se rehacen solos.
 const rehacerResumenes=(releer=false)=>api('/partido-completo/linea/animaciones',{fixture_id:fixture,releer}).then(cargar);
 async function corregirTarjeta(g,tLinea){if(highlight)return;if(reproduciendo)parar();clearTimeout(guardarTimer);await guardar();
  const cuerpo={fixture_id:fixture,tarjeta_id:g.id,t:tLinea},q=await api('/partido-completo/linea/tarjeta-tiempo',cuerpo);if(!await dialogoGol(g,q.cambio)){pintarGoles();return;}
  const r=await api('/partido-completo/linea/tarjeta-tiempo',{...cuerpo,confirmado:true});golSel=g.clave;await cargarMarcador();
  await rehacerResumenes();$('.el-resumen').textContent=`Tarjeta de ${g.jugador} movida a ${r.nuevo.periodo}T ${textoMinuto(r.nuevo)} ${r.solo_local?'sólo en este video. En la liga no se guardó: '+r.motivo:'en la liga y en este video'}.`;}
 async function corregirGol(g,tLinea){if(highlight)return;if(fixture==null)throw Error('Carga primero el partido.');if(reproduciendo)parar();clearTimeout(guardarTimer);await guardar();
  const r=await api('/partido-completo/linea/gol-tiempo',{fixture_id:fixture,gol_id:g.id,t:tLinea});if(!r.confirmar){$('.el-resumen').textContent='El gol ya tenía ese tiempo en la planilla.';return;}
  if(!await dialogoGol(g,r.cambio)){pintarGoles();return;}
  const w=await api('/partido-completo/linea/gol-tiempo',{fixture_id:fixture,gol_id:g.id,t:tLinea,confirmado:true});golSel=g.clave;await cargarMarcador();await rehacerResumenes();$('.el-resumen').textContent=`Gol corregido ${w?.solo_local?'en este proyecto (la planilla de la liga no cambió todavía; queda pendiente de enviar)':'en la planilla'}: ${r.cambio.antes.periodo}T ${textoMinuto(r.cambio.antes)} → ${r.cambio.nuevo.periodo}T ${textoMinuto(r.cambio.nuevo)}${w?.reenviados?.length?` · además entraron a la liga ${w.reenviados.length} gol(es) que estaban pendientes`:''}`;}
 // ---------- marcador en la vista previa ----------
 // La MISMA página del marcador de OBS/Kick (gol-obs.html, servida por la app) en un iframe 1280x720 escalado sobre
 // el video, con el mismo estado que se quema (marcador-estado.mjs): lo que se ve aquí es lo que sale en el video.
 let marc=null,paginaDe=null,paginaLista=false;
 const relojDe=(tv,cfg)=>textoRelojEn(tv,cfg);
 async function cargarMarcador(){if(highlight||fixture==null){marc=null;pintarMarcador();pintarGoles();return;}try{marc=await api('/partido-completo/linea/marcador?'+q());}catch(e){marc={ok:false,mensaje:e.message};}if(ops.marcador)prepararPagina();pintarMarcador();pintarGoles();}
 function prepararPagina(){const fr=$('.el-marcador');if(!fr||!marc?.ok||!ops.marcador)return;const firma=JSON.stringify([fixture,marc.datos]);if(paginaDe===firma)return;paginaDe=firma;paginaLista=false;  // sin datos cargados, la página falla al dibujar
  fr.onload=async()=>{try{const w=fr.contentWindow;for(let i=0;i<100&&typeof w.cargarDatos!=='function';i++)await new Promise(r=>setTimeout(r,50));
    // los mismos datos que OBS (goles_obs pedido desde la página); si es otro partido o no hay conexión, los del Director
    let d=null;try{d=await w.eval(`(async()=>{try{const q=new URLSearchParams({apikey:KEY,p_fixture:${JSON.stringify(String(marc.datos?.fixture_id??''))}});const r=await fetch(URL_API+'?'+q,{cache:'no-store'});return r.ok?await r.json():null;}catch{return null;}})()`);}catch{}
    const n=s=>String(s??'').trim().toLowerCase();if(!(d?.ok&&n(d.local)===n(marc.datos?.local)&&n(d.visitante)===n(marc.datos?.visitante)))d=marc.datos;
    // goles y tarjetas salen siempre del proyecto (lo mismo que se quema al compilar)
    else d=unirDatos(d,marc.datos);
    w.cargarDatos(d);paginaLista=true;}catch{}pintarMarcador();};
  fr.src='/partido-completo/linea/gol-obs.html?render=1&duracion=10';}
 // Calza con el área donde se ve el video (object-fit: contain deja bandas si el visor no es 16:9).
 function escalarMarcador(){const fr=$('.el-marcador'),p=$('.el-pantalla');if(!fr||!p)return;const W=p.clientWidth,H=p.clientHeight,ar=(video.videoWidth&&video.videoHeight)?video.videoWidth/video.videoHeight:16/9;
  const w=Math.min(W,H*ar),h=w/ar;fr.style.left=((W-w)/2)+'px';fr.style.top=((H-h)/2)+'px';fr.style.transform=`scale(${w/1280})`;}
 function tiempoVideo(){const e=itemEn(items,t);return e&&e.item.tipo==='clip'?{e,tv:e.item.inicio+(t-e.t0)}:null;}
 // Config del marcador de un clip: la de su grupo de reloj (gruposReloj) o, en proyectos sin divisiones, la de su video.
 const cfgDe=it=>marc?.porMedio?.[marc.grupos?.[it.id]||it.medio]||null;
 function pintarMarcador(){const fr=$('.el-marcador'),nota=$('.el-marcador-nota');if(!fr)return;const x=tiempoVideo(),cfg=x&&marc?.ok?cfgDe(x.e.item):null,obs=!!(x&&marc?.obs?.includes(x.e.item.medio));
  if(!ops.marcador||highlight||!x||obs){fr.hidden=true;nota.hidden=!(x&&obs&&ops.marcador&&!highlight);nota.textContent='Grabación de OBS: ya trae el marcador (no se agrega otro)';return;}
  if(!cfg){fr.hidden=true;nota.hidden=false;nota.textContent=marc?.mensaje||'Cargando marcador…';return;}
  nota.hidden=!(cfg.manual||cfg.estimado);nota.textContent=cfg.manual?'Reloj ajustado a mano':'Reloj estimado (sin cronómetro de la liga): ajústalo con «Ajustar reloj aquí»';
  let w=null;try{w=fr.contentWindow;}catch{}if(!paginaLista||!w||typeof w.__estadoMarcador!=='function'||typeof w.cuadro!=='function'){fr.hidden=true;return;}
  escalarMarcador();w.cuadro(cfg.periodo||1,relojEn(x.tv,cfg));w.__estadoMarcador(estadoMarcador(x.tv,cfg));fr.hidden=false;}
 function pintarCabezal(){pintarMarcador();const total=duracionTotal(items);cabezal.style.left=xDe(t)+'px';cabezal.firstChild.textContent=reloj(t);$('.el-tiempo').textContent=`${reloj(t)} / ${reloj(total)}`;}
 function seguirCabezal(){const x=xDe(t),z=zonaLinea;if(x<z.scrollLeft+20||x>z.scrollLeft+z.clientWidth-40)z.scrollLeft=Math.max(0,x-z.clientWidth/3);}
 function zoom(f,centro=t){const z=zonaLinea,antes=xDe(centro)-z.scrollLeft;pps=Math.max(.02,Math.min(80,pps*f));ajustado=false;pintar();z.scrollLeft=Math.max(0,xDe(centro)-antes);}
 function verTodo(){const total=duracionTotal(items)||60;pps=Math.max(.02,Math.min(80,(zonaLinea.clientWidth-60)/total));ajustado=true;pintar();zonaLinea.scrollLeft=0;}
 // Recorte: muestra el cuadro del borde que se arrastra SIN mover el cabezal ni recargar el video (si ya está cargado
 // ese mismo archivo, sólo se cambia currentTime). Al soltar se vuelve al cuadro del cabezal.
 function asomar(medio,s){const src=urlVideo(medio);if(video.dataset.src===src&&video.readyState>=1){try{video.currentTime=Math.max(0,s);}catch{}}}
 // ---------- vista previa ----------
 let actual=null,cargaPendiente=null,relojPieza=0;
 function vista(s,{tocar=false}={}){
  t=Math.max(0,Math.min(s,duracionTotal(items)));pintarCabezal();const e=itemEn(items,t);
  $('.el-sinvideo').hidden=!!e;const pieza=$('.el-pieza');
  if(!e){video.pause();video.removeAttribute('src');video.dataset.src='';pieza.hidden=true;actual=null;return;}
  actual=e;
  let src=null,local=e.local;
  if(e.item.tipo==='clip')src=urlVideo(e.item.medio);
  else{const clave=e.item.tipo==='transicion'?'transicion_'+e.item.numero:e.item.animacion,p=datos?.piezas,archivo=e.item.tipo==='transicion'?p?.transiciones?.[e.item.numero-1]?.archivo:p?.[clave]?.archivo;
   if(archivo){src=`/partido-completo/linea/pieza?${q()}&clave=${clave}&v=${encodeURIComponent(archivo)}`;local=t-e.t0;}}
  pieza.hidden=!!src;
  if(!src){video.pause();pieza.querySelector('strong').textContent=e.item.nombre;pieza.querySelector('img').src=e.item.tipo==='animacion'&&/^(entretiempo|resumenPartido)$/.test(e.item.animacion)?'/partido-completo/linea/logo?cual=liga':datos?.piezas?.logo?'/partido-completo/linea/logo':'';relojPieza=performance.now()-(t-e.t0)*1000;return;}
  if(video.dataset.src!==src){video.dataset.src=src;video.src=src;cargaPendiente=local;video.onloadedmetadata=()=>{if(cargaPendiente!=null){video.currentTime=cargaPendiente;cargaPendiente=null;}if(reproduciendo)video.play().catch(()=>{});};}
  else if(Math.abs(video.currentTime-local)>(reproduciendo&&!tocar?.6:.04)){if(video.readyState>=1)video.currentTime=local;else cargaPendiente=local;}
  if(reproduciendo&&video.paused&&video.readyState>=2)video.play().catch(()=>{});
 }
 video.addEventListener('loadedmetadata',()=>escalarMarcador());
 video.onerror=()=>{if(!highlight&&actual?.item.tipo==='clip'&&!usarProxy)error(Error('Este video no se puede reproducir aquí (por ejemplo HEVC sin decodificador). Marca «Vista liviana» para preparar una copia liviana solo para revisar; el video final usa el original.'));};
 function bucle(){if(!reproduciendo)return;const e=actual;
  if(e){const fin=e.t1;let ahora;
   if(!$('.el-pieza').hidden)ahora=e.t0+(performance.now()-relojPieza)/1000;
   // mientras el video carga o busca el cuadro (currentTime todavía en 0 o en el punto viejo), el cabezal no se mueve:
   // si no, saltaba al inicio del clip un instante y «El gol fue aquí» tomaba ese tiempo equivocado
   else if(cargaPendiente!=null||video.seeking||video.readyState<2){requestAnimationFrame(bucle);return;}
   else ahora=e.item.tipo==='clip'?e.t0+(video.currentTime-e.item.inicio):e.t0+video.currentTime;
   if(video.ended&&$('.el-pieza').hidden)ahora=fin;
   if(ahora>=fin-.03){if(fin>=duracionTotal(items)-.01){parar();vista(fin);}else vista(fin+.001);}
   else{t=Math.max(e.t0,ahora);pintarCabezal();seguirCabezal();}}
  requestAnimationFrame(bucle);}
 function play(){if(!items.length)return;if(t>=duracionTotal(items)-.05)t=0;reproduciendo=true;$('.el-play').textContent='❚❚ Pausa';$('.el-play').append(' ',el('kbd',{text:'Espacio'}));vista(t,{tocar:true});video.play().catch(()=>{});requestAnimationFrame(bucle);}
 function parar(){reproduciendo=false;video.pause();$('.el-play').textContent='▶ Reproducir';$('.el-play').append(' ',el('kbd',{text:'Espacio'}));}
 // ---------- ratón: recortar, mover, cabezal ----------
 lienzo.addEventListener('pointerdown',e=>{
  if(e.button!==0)return;const lmh=e.target.closest('.el-marca-h');
  if(lmh){avisar(()=>borrarMarca(lmh.dataset.marca));return;}
  const lg=e.target.closest('.el-gol');
  if(lg){const g=eventosVista().find(x=>x.clave===lg.dataset.gol);if(!g)return;const x0=e.clientX;try{lienzo.setPointerCapture(e.pointerId);}catch{}golSel=g.clave;
   arrastre={tipo:'gol',mover:ev=>{if(highlight||Math.abs(ev.clientX-x0)<4)return;lg.classList.add('moviendo');lg.style.left=Math.max(0,Math.min(xDe(duracionTotal(items)),xDe(g.t)+ev.clientX-x0))+'px';$('.el-tiempo').textContent=`${g.clase==='gol'?'Gol':'Tarjeta'} → ${reloj(sDe(parseFloat(lg.style.left)))} de la línea`;},
    soltar:ev=>{if(highlight||Math.abs(ev.clientX-x0)<4){verGol(g);return;}const nt=Math.max(0,Math.min(duracionTotal(items),g.t+sDe(ev.clientX-x0)));vista(nt,{tocar:true});avisar(()=>g.clase==='gol'?corregirGol(g,nt):corregirTarjeta(g,nt)).finally(()=>pintarGoles());}};return;}
  const caja=e.target.closest('.el-item');
  if(!caja){if(reproduciendo)parar();const mover_=ev=>{const s=sDe(ev.clientX-lienzo.getBoundingClientRect().left);vista(iman&&!ev.altKey?imantar(s,{cabezal:false}):s,{tocar:true});};mover_(e);try{lienzo.setPointerCapture(e.pointerId);}catch{}arrastre={tipo:'cabezal',mover:mover_};return;}
  const i=+caja.dataset.i,it=items[i];
  if((e.ctrlKey||e.metaKey||e.shiftKey)&&it.tipo!=='transicion'){if(sel&&!selMulti.size)selMulti.add(sel);selMulti.has(it.id)?selMulti.delete(it.id):selMulti.add(it.id);sel=it.id;pintar();return;}
  // Clic sobre un clip que ya está en la selección múltiple: se conserva la selección para arrastrarla entera
  // (si fue un clic sin arrastre, al soltar queda seleccionado sólo ese). Un borde (recorte) siempre es de un solo clip.
  const borde=e.target.closest('.el-borde'),grupo=!(borde&&it.tipo==='clip')&&selMulti.size>1&&selMulti.has(it.id);
  if(!grupo){selMulti.clear();sel=it.tipo==='transicion'?sel:it.id;}
  try{lienzo.setPointerCapture(e.pointerId);}catch{}const x0=e.clientX;
  if(borde&&it.tipo==='clip'){const izq=borde.classList.contains('izq'),base={inicio:it.inicio,fin:it.fin},origen=items;if(reproduciendo)parar();
   const p0=posiciones(origen).find(x=>x.id===it.id);
   arrastre={tipo:'recorte',mover:ev=>{let d=sDe(ev.clientX-x0);if(iman&&!ev.altKey){const borde0=izq?p0.t0:p0.t1,pegado=imantar(borde0+d,{sin:it.id});d=pegado-borde0;}items=recortar(origen,it.id,izq?{inicio:base.inicio+d}:{fin:base.fin+d});const n=items.find(x=>x.id===it.id),p=posiciones(items).find(x=>x.id===it.id);pintar();asomar(it.medio,izq?n.inicio:n.fin-.04);$('.el-tiempo').textContent=`${izq?'Inicio':'Fin'}: ${reloj(izq?n.inicio:n.fin)} del video · clip de ${reloj(n.fin-n.inicio)}`;},
    soltar:()=>{aplicar(items);vista(t,{tocar:true});}};return;}
  const fijo=caja.classList.contains('fijo'),cajas=grupo?[...pista.querySelectorAll('.el-item')].filter(c=>selMulti.has(items[+c.dataset.i]?.id)&&!c.classList.contains('fijo')):[caja];
  const A={tipo:'clic',mover:ev=>{if(fijo||Math.abs(ev.clientX-x0)<6)return;A.tipo='mover';for(const c of cajas){c.classList.add('moviendo');c.style.transform=`translateX(${ev.clientX-x0}px)`;}const destino=indiceEn(ev.clientX);pista.querySelectorAll('.el-destino').forEach(x=>x.remove());const p=posiciones(items),x=destino<p.length?p[destino].t0:duracionTotal(items);pista.append(el('div',{class:'el-destino',style:`left:${xDe(x)-2}px`}));A.destino=destino;},
   soltar:ev=>{if(A.tipo==='mover'){if(grupo){const n=moverVarios(items,[...selMulti],A.destino,{fijo:esFijo});if(n!==items)aplicar(n);else pintar();$('.el-resumen').textContent=`${cajas.length} clips movidos juntos`;}else{let d=A.destino;if(d>i)d--;aplicar(mover(items,i,d));}}else{if(grupo){selMulti.clear();sel=it.id;}if(reproduciendo)parar();vista(sDe(ev.clientX-lienzo.getBoundingClientRect().left),{tocar:true});pintar();if(highlight&&it.tipo==='transicion')avisar(()=>elegirTransicion(it.id.slice(3)));}}};arrastre=A;
 });
 lienzo.addEventListener('pointermove',e=>arrastre?.mover?.(e));
 const soltar=e=>{const a=arrastre;arrastre=null;if(a?.soltar)a.soltar(e);};lienzo.addEventListener('pointerup',soltar);lienzo.addEventListener('pointercancel',()=>{arrastre=null;pintar();});
 zonaLinea.addEventListener('wheel',e=>{if(e.ctrlKey){e.preventDefault();zoom(e.deltaY<0?1.25:.8,sDe(e.clientX-lienzo.getBoundingClientRect().left));}},{passive:false});
 new ResizeObserver(()=>{if(ajustado)verTodo();else pintar();}).observe(zonaLinea);
 new ResizeObserver(escalarMarcador).observe($('.el-pantalla'));
 // Diálogo «Ajustar reloj aquí» (dentro de la página: Electron no implementa prompt()).
 function dialogoReloj({periodo=1,reloj:valor='',donde=''}){let d=raiz.querySelector('dialog.el-reloj-marcador');  // 16-11: antes 'dialog.el-reloj' también encontraba el diálogo de la mesa o del gol (misma clase de estilo) y fallaba «Cannot set properties of undefined»
  if(!d){d=el('dialog',{class:'el-reloj el-reloj-marcador'});d.innerHTML=`<form method="dialog"><h3>Reloj del marcador</h3><p class="suave er-donde"></p>
   <p>En este punto del video el reloj del partido marca:</p>
   <div class="er-campos"><label>Tiempo <select name="periodo"><option value="1">1T</option><option value="2">2T</option></select></label>
   <label>Reloj (min:seg) <input name="reloj" inputmode="numeric" placeholder="12:30" autocomplete="off" size="6"></label></div>
   <p class="suave">El reloj y el tiempo (1T/2T) se aplican sólo a este clip: las otras partes del mismo video (por ejemplo tras «Dividir») no cambian. Reloj vacío = se calcula solo.</p><p class="er-error" role="alert"></p>
   <menu><button value="auto" type="submit" class="discreto">Volver a automático</button><button value="cancelar" type="submit" formnovalidate>Cancelar</button><button value="guardar" type="submit" class="el-grande">Guardar</button></menu></form>`;raiz.append(d);}
  const f=d.querySelector('form');f.periodo.value=String(periodo===2?2:1);f.reloj.value=valor;d.querySelector('.er-donde').textContent=donde;d.querySelector('.er-error').textContent='';
  return new Promise(ok=>{
   f.onsubmit=e=>{const b=e.submitter?.value;if(b!=='guardar')return;const v=f.reloj.value.trim(),m=/^(\d{1,2})(?::(\d{1,2}))?$/.exec(v);
    if(v&&(!m||+(m[2]||0)>59)){e.preventDefault();d.querySelector('.er-error').textContent='Escribe el reloj como min:seg, por ejemplo 12:30.';f.reloj.focus();}};
   d.onclose=()=>{const b=d.returnValue;if(b==='guardar'){const v=f.reloj.value.trim(),m=/^(\d{1,2})(?::(\d{1,2}))?$/.exec(v);ok({periodo:+f.periodo.value,reloj:v&&m?(+m[1])*60+(+(m[2]||0)):null});}else if(b==='auto')ok({auto:true});else ok(null);};
   d.returnValue='';d.showModal();f.reloj.focus();f.reloj.select();});}
 // ---------- acciones ----------
 // «Armar highlight de <equipo>»: pide al servidor compilar un video sólo con los clips de ese equipo (y los de
 // «Ambos»), a un archivo propio «Highlight <Equipo>.mp4», sin tocar el highlight completo. Progreso igual que al compilar.
 async function armarEquipo(equipo){if(!highlight)return;await guardar();
  await api('/partido-completo/linea/compilar-equipo',{fixture_id:fixture,equipo});
  $('.el-resumen').textContent=`Armando el highlight de ${nombreProtagonista(equipo)}…`;await cargar();}
 const PRIVACIDAD={unlisted:'no listado',private:'privado',public:'público'};
 // Highlight del partido (equipo null) o de un equipo: un clip por gol y por jugada ⭐, cortado del video ya compilado.
 async function exportar(equipo){const n=k=>{const v=Number($(`input[data-x="${k}"]`)?.value);return Number.isFinite(v)?v:undefined;},cuerpo={fixture_id:fixture,antes:n('antes'),despues:n('despues'),...(equipo?{equipo}:{})};await guardar();
  let r=await api('/partido-completo/linea/exportar-highlight',cuerpo);
  if(r.confirmar){if(!confirm(r.mensaje+(r.avisos?.length?' Sin: '+r.avisos.join('; '):'')))return;r=await api('/partido-completo/linea/exportar-highlight',{...cuerpo,confirmado:true});}
  exportado={...r,fixture};await cargar();}
 // Elegir transición: todas, o sólo la que va después de un clip (clic en una transición de la línea, o clip seleccionado).
 async function elegirTransicion(clipId=null){const sig=id=>{const l=items.filter(x=>x.tipo!=='transicion'),i=l.findIndex(x=>x.id===id);return i>=0&&l[i].tipo==='clip'&&l[i+1]?.tipo==='clip'?l[i]:null;},esta=sig(clipId),clip=esta||sig(sel);
  let d=raiz.querySelector('dialog.el-trans');if(!d){d=el('dialog',{class:'el-reloj el-trans'});raiz.append(d);for(const ev of ['change','input'])d.addEventListener(ev,e=>e.stopPropagation());}
  const archivo=n=>datos?.piezas?.transiciones?.[n-1]?.archivo,tarjeta=(v,nombre,texto)=>el('button',{type:'submit',value:String(v),class:'et-op','data-v':v},archivo(v)?el('video',{src:`/partido-completo/linea/pieza?${q()}&clave=transicion_${v}&v=${encodeURIComponent(archivo(v))}`,muted:true,loop:true,autoplay:true,playsinline:true}):el('span',{class:'et-sin',text:v===0?'▌▐':v==='alternar'?'1 → 5':'Logo'}),el('strong',{text:nombre}),el('span',{text:texto}));
  const alcance=el('div',{class:'et-alcance'});if(clip)alcance.append(...[['una',`Sólo después de «${clip.nombre}»`],['todas','Todas las transiciones']].map(([v,t])=>{const i=el('input',{type:'radio',name:'et-alcance',value:v});i.checked=(v==='una')===!!esta;i.onchange=marcar;return el('label',{},i,' '+t);}));
  const solo=()=>!!clip&&alcance.querySelector('input:checked')?.value==='una';
  function marcar(){const f=solo()?clip.transicion??null:transicionFija(ops);for(const b of d.querySelectorAll('.et-op'))b.classList.toggle('sel',b.dataset.v===(f==null?'alternar':String(f)));const a=d.querySelector('[data-v="alternar"]');a.querySelector('strong').textContent=solo()?'Igual que las demás':'Se alternan';a.lastChild.textContent=solo()?'Usa lo que esté elegido para todas.':'Va cambiando sola: una distinta entre cada par de clips.';}
  d.replaceChildren(el('form',{method:'dialog'},el('h3',{text:'Transición entre clips'}),alcance,el('div',{class:'et-lista'},tarjeta('alternar','Se alternan',''),tarjeta(0,'Ninguna','Corte directo: un clip pegado al otro.'),...EFECTOS.map((e,i)=>tarjeta(i+1,e.nombre,e.texto))),el('menu',{},el('button',{value:'cancelar',type:'submit',text:'Cancelar'}))));
  marcar();for(const v of d.querySelectorAll('video')){v.muted=true;v.play().catch(()=>{});}
  const v=await new Promise(ok=>{d.onclose=()=>ok(d.returnValue);d.returnValue='cancelar';d.showModal();}),una=solo();d.replaceChildren();if(v==='cancelar'||v==='')return;
  if(una)aplicar(items.map(x=>{if(x.id!==clip.id)return x;const c={...x};if(v==='alternar')delete c.transicion;else c.transicion=+v;return c;}));
  else{ops.transiciones=v!=='0';ops.transicion=v==='alternar'?0:+v;aplicar(items.map(x=>{if(x.transicion==null)return x;const c={...x};delete c.transicion;return c;}));}}
 const acciones={
  transiciones:()=>elegirTransicion(),
  equipoLocal:()=>armarEquipo('local'),equipoVisita:()=>armarEquipo('visita'),
  // Electron no tiene window.prompt(): diálogo propio con el tiempo (1T/2T) y el reloj (min:seg) de ESTE video.
  // Sólo el clip bajo el cabezal (reloj y 1T/2T): las otras partes del mismo video, p. ej. tras «Dividir», no cambian.
  reloj:async()=>{const x=tiempoVideo();if(!x)throw Error('Pon el cabezal sobre un clip del partido.');const clip=x.e.item,cfg=cfgDe(clip);
   const actual=cfg?relojDe(x.tv,cfg).replace(/^[12]T /,'').replace(/ .*$/,''):'',per=cfg?.periodo||x.e.item.periodoManual||1;
   const r=await dialogoReloj({periodo:per,reloj:/^\d+:\d+$/.test(actual)?actual:'',donde:reloj(t)+' de la línea · '+(x.e.item.nombre||'video')+' '+reloj(x.tv)});if(!r)return;
   clearTimeout(guardarTimer);await guardar();
   const res=await api('/partido-completo/linea/ajuste-reloj',{fixture_id:fixture,item:clip.id,video_s:x.tv,reloj_s:r.auto||r.reloj==null?null:r.reloj,periodo:r.auto?null:r.periodo});
   aplicar(res.items);clearTimeout(guardarTimer);await guardar();await cargarMarcador();pintarMarcador();},
  // «Marcar highlight»: pone una marca en el cabezal (si está sobre un video) con el protagonista elegido y la guarda.
  marcarHighlight:async()=>{if(highlight)return;const x=tiempoVideo();if(!x)throw Error('Pon el cabezal sobre un video del partido para marcar la jugada.');
   const prot=await dialogoProtagonista();if(!prot)return;
   marcas=[...marcas,{id:nuevoId(),medio:x.e.item.medio,tv:Math.round(x.tv*10)/10,protagonista:prot}];pintarMarcas();
   $('.el-resumen').textContent=`Marca para el highlight puesta (${nombreProtagonista(prot)}) en ${reloj(t)} de la línea.`;await guardarMarcas();},
  play:()=>reproduciendo?parar():play(),inicio:()=>{vista(0,{tocar:true});seguirCabezal();},atras:()=>{vista(t-5,{tocar:true});seguirCabezal();},adelante:()=>{vista(t+5,{tocar:true});seguirCabezal();},
  dividir:()=>{const n=dividir(items,t);if(n===items)return;aplicar(n);},
  marcarEntrada:()=>{const e=itemEn(items,t);if(e?.item.tipo!=='clip')throw Error('Pon el cabezal sobre un clip para marcar la entrada (I).');const nuevo=recortar(items,e.item.id,{inicio:e.item.inicio+(t-e.t0)});aplicar(nuevo);const p=posiciones(items).find(x=>x.id===e.item.id);if(p)vista(p.t0,{tocar:true});},
  marcarSalida:()=>{const e=itemEn(items,t);if(e?.item.tipo!=='clip')throw Error('Pon el cabezal sobre un clip para marcar la salida (O).');aplicar(recortar(items,e.item.id,{fin:e.item.inicio+(t-e.t0)}));},
  iman:()=>{iman=!iman;$('[data-a="iman"]').classList.toggle('activo',iman);},
  borrar:()=>{if(selMulti.size>1){let l=items;for(const id of selMulti){const x=l.find(y=>y.id===id);if(!x||x.tipo==='transicion')continue;if(x.tipo==='animacion'){ops[x.animacion==='resumenPartido'?'resumen':x.animacion]=false;}l=borrar(l,id);}selMulti.clear();sel=null;sincronizarOpciones();aplicar(l);return;}
   const it=items.find(x=>x.id===sel);if(!it||it.tipo==='transicion')return;if(it.tipo==='animacion'){ops[it.animacion==='resumenPartido'?'resumen':it.animacion]=false;sincronizarOpciones();}sel=null;aplicar(borrar(items,it.id));},
  deshacer:()=>{const l=hist.deshacer();if(l){items=l;pintar();vista(t);programarGuardado();}},rehacer:()=>{const l=hist.rehacer();if(l){items=l;pintar();vista(t);programarGuardado();}},
  acercar:()=>zoom(1.5),alejar:()=>zoom(1/1.5),ajustar:verTodo,
  // 16-11: rehace las animaciones de resumen con los datos actuales (goles corregidos, estadísticas) y, si el resumen
  // final no está en la línea, lo vuelve a poner (como marcar «Resumen final»).
  resumenes:async()=>{if(fixture==null)throw Error('Primero elige el partido (arriba).');
   const cb=raiz.querySelector('input[data-o="resumen"]');if(cb&&!cb.checked){cb.checked=true;cb.dispatchEvent(new Event('change',{bubbles:true}));}
   pedidasAnim=String(fixture);await rehacerResumenes(true);},
  entretiempo:()=>{if(fixture!=null&&!datos?.piezas?.entretiempo?.generado)api('/partido-completo/linea/animaciones',{fixture_id:fixture}).catch(()=>{});const d=datos?.piezas?.entretiempo?.duracion||4;const yaHabia=items.some(it=>it.animacion==='entretiempo');const n=insertarEntretiempo(items,t,d);aplicar(n);const it=n.find(x=>x.animacion==='entretiempo');sel=it.id;const p=posiciones(items).find(x=>x.id===it.id);if(p){vista(p.t0);seguirCabezal();}pintar();$('.el-resumen').textContent+=yaHabia?' · Entretiempo movido':' · Entretiempo pegado';},
  // Vuelven a poner la animación de inicio o de cierre (final) si se borró de la línea sin querer: marcan la opción,
  // sincronizan el checkbox y re-normalizan. conAnimaciones no duplica (si ya está, no cambia nada).
  pegarInicio:()=>{if(items.some(it=>it.animacion==='inicio'))return;if(!datos?.piezas?.inicio?.duracion)throw Error('Falta la animación de inicio en este computador: pon el video «inicio.mp4» en '+(datos?.piezas?.carpeta||'la carpeta de animaciones')+'.');ops.inicio=true;sincronizarOpciones();aplicar(items);$('.el-resumen').textContent+=' · Animación de inicio puesta';},
  pegarCierre:()=>{if(items.some(it=>it.animacion==='final'))return;if(!datos?.piezas?.final?.duracion)throw Error('Falta la animación de cierre en este computador: pon el video «final.mp4» en '+(datos?.piezas?.carpeta||'la carpeta de animaciones')+'.');ops.final=true;sincronizarOpciones();aplicar(items);$('.el-resumen').textContent+=' · Animación de cierre puesta';},
  armar:()=>{const p=datos?.piezas||{},r=armarHighlight(medios(),{antes:+ops.antes||8,despues:ops.despues??4,objetivo:+ops.objetivo||0,jugadas:ops.jugadas!==false,transicion:n=>p.transiciones?.[n-1]?.duracion||1});
   if(!r.items.length)throw Error(r.avisos[0]||'No hay goles ni jugadas guardadas.');if(items.some(it=>it.tipo==='clip')&&!confirm('¿Reemplazar la línea actual por el armado automático?'))return;
   sel=null;aplicar(r.items.filter(it=>it.tipo==='clip'));verTodo();$('.el-auto-aviso').textContent=`Armado: ${r.usados} clip(s), ${reloj(duracionTotal(items))} con transiciones.${r.avisos.length?' '+r.avisos.join(' '):''}`;},
  // «Traer highlight»: pide al servidor un clip por gol de la planilla y por marca manual, cortado de los videos
  // originales del partido (sin compilar antes). El servidor arma la línea del highlight; aquí sólo se recarga.
  traer:async()=>{if(!highlight)return;const cuerpo={fixture_id:fixture,antes:+ops.antes||8,despues:ops.despues??4};
   let r=await api('/partido-completo/linea/traer-highlight',cuerpo);
   if(r.confirmar){if(!confirm(r.mensaje+(r.avisos?.length?' Sin: '+r.avisos.join('; '):'')))return;r=await api('/partido-completo/linea/traer-highlight',{...cuerpo,confirmado:true});}
   await cargar();$('.el-auto-aviso').textContent=`Traídos ${r.clips} clip(s) de ${r.goles} gol(es) y ${r.marcas} marca(s): ${reloj(r.total)} con transiciones.${r.avisos?.length?' Sin: '+r.avisos.join('; '):''}`;},
  // Lo elegido en el Resumen del Director pasa a esta línea; luego clic en un clip para elegir su protagonista.
  traerDirector:async()=>{if(!highlight)return;const c={fixture_id:fixture};let r=await api('/partido-completo/linea/traer-director',c);if(r.confirmar){if(!confirm(r.mensaje))return;r=await api('/partido-completo/linea/traer-director',{...c,confirmado:true});}
   await cargar();$('.el-auto-aviso').textContent=`Traídos ${r.clips} clip(s) del Director. Haz clic en cada uno para elegir su protagonista y después compila.`;},
  compilar:async()=>{await guardar();if(!items.some(it=>it.tipo==='clip'))throw Error('Agrega al menos un clip.');if(ops.marcador&&!confirm('El marcador recomprime todo el video: en este PC puede tardar bastante (más que el largo del partido). ¿Seguir?'))return;await api('/partido-completo/linea/compilar',{fixture_id:fixture,tipo:modo});await cargar();},
  cancelar:async()=>{if(!confirm('¿Cancelar el trabajo en curso?'))return;await api('/partido-completo/linea/cancelar',{fixture_id:fixture});await cargar();},
  carpeta:()=>api('/partido-completo/linea/carpeta',{fixture_id:fixture}),
  // Un clip por gol, cortado del video YA compilado del partido (antes/después configurables); se arma en la línea del
  // highlight y se compila por el camino de siempre (pestaña Highlight: revisar, vertical 9:16, subir a YouTube).
  exportarHighlight:()=>exportar(null),exportarLocal:()=>exportar('local'),exportarVisita:()=>exportar('visita'),
  sesion:async()=>{if(datos?.oauth?.conectado){if(!confirm('¿Cerrar la sesión de YouTube en este computador?'))return;await api('/youtube/desconectar',{});}
   else{if(datos&&!datos.oauth?.configurado)throw Error('Falta el cliente de Google: complétalo abajo, en «Otras opciones».');const d=await api('/youtube/conectar',{playlist:!!document.querySelector('[name="playlist"]')?.value});if(d.url&&!d.abierto)window.open(d.url,'_blank');$('.el-canal').textContent='Autoriza el canal en el navegador que se abrió y vuelve aquí.';return;}await cargar();},
  subirFecha:async()=>{if(!confirm(`¿Subir a YouTube todos los partidos ya compilados de esta fecha (${PRIVACIDAD[datos?.privacidad]||'con la privacidad de cada partido'})?`))return;
   const r=await api('/partido-completo/subir-fecha',{});$('.el-fecha').textContent=`${r.fecha}: ${r.encolados.length} en cola${r.encolados.length?' ('+r.encolados.join(', ')+')':''}${r.omitidos.length?' · no se suben: '+r.omitidos.map(o=>o.partido+' ('+o.motivo+')').join('; '):''}`;await cargar();},
  subir:async()=>{if(!datos.oauth?.configurado||!datos.oauth?.conectado){const d=await api('/youtube/conectar',{});if(d.url&&!d.abierto)window.open(d.url,'_blank');throw Error('Autoriza el canal de YouTube en el navegador que se abrió (con la cuenta del canal de la liga) y vuelve aquí.');}
   if(highlight)await api('/partido-completo/linea/subir-highlight',{fixture_id:fixture});else{if(!datos.unido)throw Error('Primero compila el video.');if(!confirm(`¿Subir «${datos.partido?.equipo_local||'Local'} vs ${datos.partido?.equipo_visitante||'Visita'}» a YouTube (${PRIVACIDAD[datos.privacidad]||datos.privacidad})?`))return;await api('/partido-completo/accion',{accion:'subir',fixture_id:fixture});}await cargar();},
 };
 raiz.addEventListener('click',e=>{const b=e.target.closest('button[data-a]');if(!b||b.disabled)return;const fn=acciones[b.dataset.a];if(fn)avisar(fn);});
 raiz.addEventListener('click',e=>{const b=e.target.closest('button[data-prot]');if(!b||b.disabled)return;avisar(()=>fijarProtagonista(b.dataset.prot||''));});
 function sincronizarOpciones(){for(const c of raiz.querySelectorAll('input[data-o]'))if(c.dataset.o!=='proxy')c.checked=['inicio','final','resumen','jugadas','transiciones'].includes(c.dataset.o)?ops[c.dataset.o]!==false:!!ops[c.dataset.o];
  for(const c of raiz.querySelectorAll('[data-n]'))if(ops[c.dataset.n]!=null)c.value=String(ops[c.dataset.n]);}
 raiz.addEventListener('change',e=>{const nn=e.target.closest('[data-n]');if(nn){e.stopPropagation();const v=Number(nn.value);if(Number.isFinite(v)){ops[nn.dataset.n]=v;programarGuardado();}return;}const c=e.target.closest('input[data-o]');if(!c)return;e.stopPropagation();
  if(c.dataset.o==='proxy'){usarProxy=c.checked;if(usarProxy)avisar(async()=>{for(const id of new Set(items.filter(it=>it.tipo==='clip').map(it=>it.medio)))if(proxys[id]?.estado!=='listo'){try{proxys[id]=await api('/partido-completo/linea/proxy',{fixture_id:fixture,id});}catch(e){if(!/otra vista/.test(e.message))throw e;}}pintarMedios();});video.dataset.src='';vista(t);return;}
  ops[c.dataset.o]=c.checked;aplicar(items);if(c.dataset.o==='marcador')cargarMarcador();});
 // Atajos (solo con el editor visible y sin estar escribiendo).
 addEventListener('keydown',e=>{if(!raiz.offsetParent||e.target?.closest?.('input,select,textarea')||document.querySelector('dialog[open]'))return;const k=e.key.toLowerCase(),c=e.ctrlKey||e.metaKey;let hecho=true;
  if(c&&k==='z'&&!e.shiftKey)acciones.deshacer();else if(c&&(k==='y'||(k==='z'&&e.shiftKey)))acciones.rehacer();else if(c||e.altKey)hecho=false;
  else if(k===' ')acciones.play();else if(k==='s'||k==='c')acciones.dividir();
  else if(k==='k'){if(reproduciendo)parar();video.playbackRate=1;}
  else if(k==='l'){if(!reproduciendo){video.playbackRate=1;play();}else video.playbackRate=Math.min(4,video.playbackRate*2);$('.el-tiempo').textContent=`▶ x${video.playbackRate}`;}
  else if(k==='j'){if(reproduciendo)parar();jAcel=(Date.now()-jUltimo<700)?Math.min(30,jAcel*2):2;jUltimo=Date.now();vista(t-jAcel,{tocar:true});seguirCabezal();}
  else if(k==='i'||k==='o')acciones[k==='i'?'marcarEntrada':'marcarSalida']();
  else if(k==='arrowup'||k==='arrowdown'){const cortes=[0,...posiciones(items).map(p=>p.t1)];const n=k==='arrowup'?cortes.filter(x=>x<t-.05).at(-1):cortes.find(x=>x>t+.05);if(n!=null){vista(n,{tocar:true});seguirCabezal();}}
  else if(k==='n'){iman=!iman;$('[data-a="iman"]')?.classList.toggle('activo',iman);$('.el-resumen').textContent=`Imán ${iman?'activado':'desactivado'} (N)`;}else if(k==='delete'||k==='backspace')acciones.borrar();else if(k==='e'&&!highlight)acciones.entretiempo();
  else if(k==='+'||k==='=')zoom(1.5);else if(k==='-')zoom(1/1.5);else if(k==='arrowleft'){vista(t-(e.shiftKey?10:1),{tocar:true});seguirCabezal();}else if(k==='arrowright'){vista(t+(e.shiftKey?10:1),{tocar:true});seguirCabezal();}
  else if(k==='home')acciones.inicio();else if(k==='end'){vista(duracionTotal(items));seguirCabezal();}else hecho=false;
  if(hecho){e.preventDefault();e.stopImmediatePropagation();}},true);
 // ---------- estado del servidor ----------
 let exportado=null,exFixture=null;
 function pintarExportar(){const p=$('.el-exportar-estado');if(!p)return;const c=datos.compilacion,ex=datos.lineaHighlight?.exportado,enCurso=c?.estado==='trabajando'||c?.estado==='en_cola';
  const falta=!datos.unido?.linea?'Para los highlights, primero compila el video.':datos.unido.cambiado?'La línea cambió: vuelve a compilar el video antes de sacar highlights.':'';
  for(const [a,t] of [['exportarHighlight','Highlight del partido'],['exportarLocal','Highlight de '+nombreProtagonista('local')],['exportarVisita','Highlight de '+nombreProtagonista('visita')]]){const b=$(`[data-a="${a}"]`);b.textContent=t;b.disabled=enCurso||!!falta;b.title=falta||'Un clip por gol y por jugada ⭐, cortado del video compilado';}
  // los campos parten con lo último exportado en este partido (sin pisar lo que se esté escribiendo)
  if(ex&&exFixture!==fixture){exFixture=fixture;for(const k of ['antes','despues']){const i=$(`input[data-x="${k}"]`);if(i&&document.activeElement!==i&&Number.isFinite(+ex[k]))i.value=ex[k];}}
  const x=exportado&&String(exportado.fixture)===String(fixture)?exportado:null;
  p.textContent=falta||(x?`${x.equipo?'Highlight de '+nombreProtagonista(x.equipo):'Highlight del partido'}: ${x.clips} clip${x.clips===1?'':'s'}, ${reloj(x.total)}.${x.avisos?.length?' No entraron: '+x.avisos.join('; '):''}`:'');}
 // Resúmenes (entretiempo y final): avance, resultado o error a la vista; al terminar se recarga lo que se está mirando.
 let animAntes=null;
 function pintarAnimacion(){const s=$('.el-anim');if(!s)return;const a=datos.animacion,trabaja=a?.estado==='trabajando';raiz.classList.toggle('animando',trabaja);$('[data-a="resumenes"]').disabled=trabaja;s.classList.toggle('error',a?.estado==='error');
  s.textContent=trabaja?`Rehaciendo resúmenes… ${Math.max(0,Math.round((Date.now()-a.desde)/1000))} s`:a?.estado==='listo'?'Resúmenes al día ✓'+(a.aviso?' · '+a.aviso:''):a?.estado==='error'?'No se pudieron rehacer los resúmenes: '+a.mensaje:'';
  const k=a?fixture+a.estado+(a.fin||''):null;if(k!==animAntes){const primera=animAntes==null;animAntes=k;if(!trabaja&&!primera){cargarMarcador();if(actual&&actual.item.tipo!=='clip')vista(t);}}}
 function pintarTrabajo(){
  pintarExportar();pintarAnimacion();
  const c=datos.compilacion,prog=$('.el-progreso'),mio=c&&(!highlight||c.tipo===modo),activo=(c?.estado==='trabajando'||c?.estado==='en_cola')&&mio;const propio=mio,hl=!highlight&&c?.tipo==='highlight',que=hl?(c.equipo?'Highlight de '+(c.equipoNombre||nombreProtagonista(c.equipo)):'Highlight del partido')+' · ':'',otra=!highlight&&datos.otraCompilacion;
  prog.hidden=!propio&&!otra;
  // Compilación de OTRO partido en curso: se muestra su avance (y «Compilar» deja este en cola).
  raiz.classList.toggle('trabajando',activo);$('[data-a="cancelar"]').hidden=!activo;const bc=$('[data-a="compilar"]');bc.disabled=!!datos.cola;bc.textContent=activo?(datos.cola?'Compilación siguiente en cola':'Encolar otra compilación (con los cambios)'):(highlight?'Compilar highlight':'Compilar video');
  if(highlight){const bl=$('[data-a="equipoLocal"]'),bv=$('[data-a="equipoVisita"]'),hayClips=items.some(it=>it.tipo==='clip');
   if(bl){bl.textContent='Armar highlight de '+(datos.partido?.equipo_local||'Local');bl.disabled=activo||!!datos.cola||!hayClips;}
   if(bv){bv.textContent='Armar highlight de '+(datos.partido?.equipo_visitante||'Visita');bv.disabled=activo||!!datos.cola||!hayClips;}}
  if(otra&&!(propio&&c.estado==='trabajando')){prog.querySelector('progress').value=otra.porcentaje||0;prog.querySelector('p').textContent=`${propio&&c.estado==='en_cola'?c.detalle+' · ':''}Compilando otro partido (${otra.partido}): ${(otra.porcentaje||0).toFixed(1)} % · ${otra.detalle||''}${otra.restante!=null?' · faltan ~'+reloj(otra.restante):''}`;prog.classList.remove('error');}
  else if(propio){prog.querySelector('progress').value=c.porcentaje||0;const etapas={preparando:'Preparando',uniendo:'Uniendo',animaciones:'Animaciones',codificando:'Codificando'};
   prog.querySelector('p').textContent=que+(c.estado==='trabajando'?`${datos.cola?'(hay otra compilación en cola) ':''}Compilando en segundo plano (puedes seguir editando; se compila la línea como estaba al pulsar Compilar) · ${(c.porcentaje||0).toFixed(1)} % · ${etapas[c.etapa]||c.etapa||''}: ${c.detalle||''} · paso ${c.paso||1} de ${c.pasos||'?'} · ${c.restante!=null?'faltan ~'+reloj(c.restante):'calculando tiempo…'} · lleva ${reloj(c.transcurrido||0)}`:c.estado==='listo'?`Listo: ${c.archivo} (${reloj(c.duracion)}).${c.exportado?` También en la carpeta de la fecha: ${c.exportado}.`:''} ${highlight?'Ya puedes revisarlo, pasarlo al aire o subirlo.':hl?(c.equipo?'Está en la carpeta del partido.':'Para editarlo o subirlo, abre la pestaña Highlight.'):'Ya puedes subirlo a YouTube.'}${!highlight&&!hl&&datos.unido?.cambiado?' Ojo: la línea cambió después de compilar; vuelve a compilar para incluir los cambios.':''}`:c.estado==='cancelado'?'Compilación cancelada.':c.estado==='en_cola'?c.detalle:c.estado==='interrumpida'?c.mensaje:'Error: '+(c.mensaje||''));
   prog.classList.toggle('error',c.estado==='error'||c.estado==='interrumpida');}
  const s=highlight?datos.subidaHighlight:datos.subida,ps=$('.el-progreso-subida'),yt=highlight?datos.highlightYoutube:datos.youtube;
  ps.hidden=!s;if(s){ps.querySelector('progress').value=s.porcentaje??(s.total?s.bytes/s.total*100:0);ps.querySelector('p').textContent=s.estado==='listo'?'Subida terminada.':s.estado==='error'?'Error al subir: '+s.mensaje:s.estado==='cancelado'?'Subida cancelada.':`Subiendo a YouTube · ${(s.porcentaje??0).toFixed(1)} % · ${s.mb??mb(s.bytes||0)} / ${s.total_mb??mb(s.total||0)} MB · ${s.mb_s!=null?s.mb_s.toFixed(2)+' MB/s':''}${s.restante!=null?' · faltan ~'+reloj(s.restante):''}`;}
  subiendo=highlight?!!s?.activo:datos.estado==='Subiendo a YouTube';raiz.classList.toggle('subiendo',subiendo);
  // Sin canal conectado el botón sirve para conectarlo (aunque todavía no haya video compilado o se esté compilando).
  const listo=highlight?datos.highlight?.estado==='listo':!!datos.unido,porConectar=highlight&&!!datos.oauth?.configurado&&!datos.oauth?.conectado,conectado=!!datos.oauth?.conectado,bs=$('[data-a="subir"]');
  if(!highlight){const b=$('[data-a="sesion"]');b.textContent=conectado?'Cerrar sesión':'Iniciar sesión';b.classList.toggle('principal',!conectado);$('[data-a="subirFecha"]').disabled=!conectado;}
  bs.disabled=porConectar?false:subiendo||activo||!listo||(!highlight&&(!!yt||!conectado));bs.textContent=porConectar?'Conectar canal de YouTube':highlight?'Subir highlight a YouTube':'Subir video';
  $('.el-canal').textContent=!datos.oauth?.configurado?(highlight?'Falta el cliente de Google (youtube-client.json): ver USO.md':'Falta el cliente de Google: complétalo abajo, en «Otras opciones»'):!datos.oauth?.conectado?(highlight?'Canal sin conectar: pulsa Conectar y autoriza en el navegador':'Sin sesión: inicia sesión con la cuenta del canal'):!listo?(highlight?'Compila el highlight para subirlo':'Compila el video para subirlo'):yt?'Ya está en YouTube':(!highlight&&datos.error&&datos.estado==='Requiere atención'?'Atención: '+datos.error:'Canal conectado');
  $('.el-enlace').replaceChildren(...(yt?[el('a',{href:yt.url,target:'_blank',rel:'noreferrer',text:(highlight?'Highlight':'Partido')+' en YouTube: '+yt.url+' ('+yt.privacidad+')'})]:[]));
 }
 let revHighlight=0;
 async function cargar(){
  // revision del highlight: «Exportar highlight» (desde el editor del partido) lo arma en el servidor; la pestaña
  // Highlight vuelve a cargar su línea en vez de quedarse con la que tenía (y pisarla al guardar).
  let d;try{d=await api('/partido-completo/linea/estado');}catch(e){if(highlight||!/Elige un partido/.test(e.message))throw e;
   // sin partido elegido la mesa de trabajo igual se puede usar
   suelta=await api('/partido-completo/linea/mesa');pintarMesa();sinPartido(e);return;}
  const rev=highlight?d.lineaHighlight?.revision||0:0;const cambio=String(d.fixture_id)!==String(fixture)||rev!==revHighlight;revHighlight=rev;datos=d;fixture=d.fixture_id;
  // las animaciones de resumen (entretiempo y final) se generan solas para verlas en la vista previa
  if(!highlight&&fixture!=null&&d.linea?.opciones?.marcador!==undefined&&(!d.piezas?.entretiempo?.generado||!d.piezas?.resumenPartido?.archivo)&&pedidasAnim!==String(fixture)){pedidasAnim=String(fixture);api('/partido-completo/linea/animaciones',{fixture_id:fixture}).catch(()=>{});}
  if(!highlight)try{proxys=await api('/partido-completo/linea/proxys?'+q());}catch{}
  if(cambio){ops={...(highlight?d.lineaHighlight.opciones:d.linea.opciones)};marcas=d.linea?.marcasHighlight||[];sincronizarOpciones();const guardados=(highlight?d.lineaHighlight:d.linea).items;items=normalizar(guardados);hist.reiniciar(items);ultimoGuardado=JSON.stringify({fixture_id:fixture,tipo:modo,items,opciones:ops});sel=null;t=0;verTodo();vista(0);if(JSON.stringify(items)!==JSON.stringify(guardados))programarGuardado();if(highlight&&!items.length&&medios().some(m=>m.origen!=='compilado'))acciones.armar();}
  else pintarMedios();
  pintarTrabajo();
  if(cambio||!marc)cargarMarcador();
 }
 let ocupado=false;async function sondeo(){if(ocupado||!raiz.offsetParent&&!subiendo)return;ocupado=true;try{await cargar();}catch{}finally{ocupado=false;}}
 setInterval(()=>{if(document.hidden)return;const rapido=raiz.classList.contains('trabajando')||raiz.classList.contains('subiendo')||raiz.classList.contains('animando');if(rapido||Date.now()%3000<1100)sondeo();},1000);
const sinPartido=e=>{$('.el-resumen').textContent=/Elige un partido/.test(e.message)?'Elige el partido (arriba) para editar su video.':e.message;};
 cargar().catch(sinPartido);
 return {guardarYa:async()=>{clearTimeout(guardarTimer);if(fixture!=null)await guardar();},recargar:()=>{fixture=null;return cargar().catch(sinPartido);},get items(){return items;}};
}
