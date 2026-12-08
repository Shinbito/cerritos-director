import {unirCamaras} from '/camaras-modelo.mjs';
import {iniciarPanelCamaras} from '/camaras-panel.mjs';
import {iniciarPanelIphone} from '/iphone-vista.mjs';
import {crearAjustesCamara} from '/camara-ajustes-vista.mjs';
import {crearDemoApi} from '/demo-api.mjs';
import {estadoCabina,textoContexto} from '/cabina.mjs';
import {pintarVideo, conectarVivo} from '/vista.mjs';
import {iniciarBiblioteca} from '/clips-vista.mjs';
import {iniciarRevisionVar} from '/var-vista.mjs';
import {iniciarPlanilla} from '/planilla-vista.mjs';
import {iniciarCompleto} from '/completo-vista.mjs';
import {iniciarVentanaYoutube} from '/ventana-youtube.mjs';
import {crearVentanaVar} from '/ventana-var.mjs';
import {iniciarEstudio} from '/estudio-vista.mjs';
import {iniciarGol} from '/gol-rapido.mjs';
import {iniciarResumen} from '/resumen-vista.mjs';
import {iniciarEnVivo} from '/en-vivo-vista.mjs';
import {normalizarSeguimiento, camaraSeguimiento, demoSeguimiento} from '/seguimiento.mjs';

const $ = id => document.getElementById(id);
const demo = new URLSearchParams(location.search).get('demo') === '1';
document.body.classList.toggle('planilla-sola',new URLSearchParams(location.search).get('planilla')==='1');
const apiDemo=demo?crearDemoApi():null;
let seguimiento = normalizarSeguimiento(), ultimoSSE = 0, controlDisponible = true;
let estudio = null;
const vistas = new Set();
let ultimo = {}, director = null, gimbal = null, varActivoAntes = false, datosPartido = {};

function error(e) {
  $('mensaje').hidden = false;
  $('mensaje').textContent = e.message || e;
  clearTimeout(error.timer);
  error.timer = setTimeout(() => $('mensaje').hidden = true, 9000);
  const modal = document.querySelector('dialog[open]');
  if (modal) {
    let alerta = modal.querySelector('.error-modal');
    if (!alerta) {alerta = document.createElement('p'); alerta.className = 'error-modal aviso'; alerta.setAttribute('role', 'alert'); modal.prepend(alerta);}
    alerta.textContent = e.message || e;
  }
}

async function api(url, datos) {
  if(apiDemo){const r=await apiDemo(url,datos);if(url==='/grabacion/orden')refrescarYa();return r;}
  const r = await fetch(url, datos === undefined ? {signal:AbortSignal.timeout(30000)} : {  // 16-11: 5 s era poco con el PC cargado (la mesa daba "signal timed out")
    signal: AbortSignal.timeout(120000), method: 'POST', headers: {'X-Cerritos': '1', 'Content-Type': 'application/json'}, body: JSON.stringify(datos)
  });
  const texto = await r.text();
  let json;
  try {json = JSON.parse(texto);} catch {json = {ok: r.ok, error: r.ok ? null : texto};}
  if (!r.ok || json?.error) throw Error(json.error || 'No se pudo completar la acción.');
  // Grabar/detener: el estado se vuelve a leer al tiro (si no, el botón tardaba hasta 1,5 s en cambiar).
  if (url === '/grabacion/orden') refrescarYa();
  if (url === '/var-aire/iniciar' || url === '/var-aire/terminar') ultimo.varAire = json.activo;
  return json;
}

function boton(texto, accion) {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = texto;
  b.onclick = () => Promise.resolve().then(accion).catch(error);
  return b;
}

async function configurarVar(segundos) {
  if (!Number.isFinite(segundos) || segundos < 3 || segundos > 600) throw Error('Elige entre 3 y 600 segundos.');
  await api('/var/config?min=' + segundos / 60, {});
  $('segundosVar').value = segundos;
  localStorage.varSegundos = segundos;
}
const visorVar = iniciarRevisionVar({api, error, puedeEmitir:()=>controlDisponible&&!!ultimo.obs, activo: () => ultimo.flujo,
  analisis: () => !!ultimo.varAire, partido: () => datosPartido, configurar: configurarVar, duracion: () => +$('segundosVar').value});

// El VAR se revisa en su propia ventana; si el sistema no la deja abrir (o en la demo), se abre aquí como antes.
const ventanaVar = demo ? null : crearVentanaVar();
async function revisarVar(id) {
  if (ventanaVar && await ventanaVar.abrir(id).catch(() => false)) return true;
  await visorVar.abrir(id); return false;
}
const panelCamaras = iniciarPanelCamaras({api, error});
const panelIphone = iniciarPanelIphone({api, error});
function vistaVar(ver) {
  if(ver)cambiarPestana('vivo');
  if (ver) visorVar.abrir().catch(error); else visorVar.cerrar();
  $('verVar').classList.toggle('on', ver);
  $('verDirector').classList.toggle('on', !ver);
}
function cambiarPestana(vista){
 for(const [nombre,id,boton] of [['vivo','panelVivo','verDirector'],['youtube','panelYoutube','verYoutube'],['highlight','panelHighlight','verHighlight'],['camaras','panelCamaras','verCamaras'],['iphone','panelIphone','verIphone']]){const activo=vista===nombre;$(id).hidden=!activo;$(boton).classList.toggle('on',activo);$(boton).setAttribute('aria-pressed',String(activo));}
 $('estructura').classList.toggle('postproduccion',vista!=='vivo');
 if(vista!=='vivo')estudio?.pausar();
 if(vista!=='youtube')$('panelYoutube').querySelectorAll('video').forEach(v=>v.pause());
 panelCamaras.mostrar(vista==='camaras');
 panelIphone.mostrar(vista==='iphone');
 // Recargar la página mantiene la pestaña (#youtube, #highlight, #camaras, #iphone).
 history.replaceState(null,'',vista==='vivo'?location.pathname+location.search:'#'+vista);
}
$('verDirector').onclick = () => {cambiarPestana('vivo');vistaVar(false);};
$('verYoutube').onclick = () => {vistaVar(false);cambiarPestana('youtube');};
$('verHighlight').onclick = () => {vistaVar(false);cambiarPestana('highlight');};
$('verCamaras').onclick = () => {vistaVar(false);cambiarPestana('camaras');};
$('verIphone').onclick = () => {vistaVar(false);cambiarPestana('iphone');};
$('verVar').title = 'Se abre en otra ventana, para tenerlo en otra pantalla';
$('verVar').onclick = () => demo ? vistaVar(true) : revisarVar().catch(error);
if(['#youtube','#highlight','#camaras','#iphone'].includes(location.hash))cambiarPestana(location.hash.slice(1));
$('verPlanilla').onclick = () => {
  const oculta = $('estructura').classList.toggle('sin-planilla');
  $('verPlanilla').setAttribute('aria-pressed', String(!oculta));
};

// «iPhones conectados»: una fila por iPhone con su estado y cómo entra al Director (app / cámara nativa / automático).
let firmaIphones = null;
function pintarIphonesConectados(filas) {
  const caja = $('iphonesConectados'); caja.hidden = !filas; $('camarasFuenteBotones').hidden = !!filas;
  if (!filas) return;
  const firma = JSON.stringify(filas); if (firma === firmaIphones || caja.contains(document.activeElement)) return; firmaIphones = firma;
  caja.replaceChildren();
  if (!filas.length) { const p = document.createElement('p'); p.className = 'suave'; p.textContent = 'Ningún iPhone a la vista. Conéctalo por cable, desbloquéalo y acepta «Confiar».'; caja.append(p); return; }
  for (const f of filas) {
    const fila = document.createElement('div'); fila.className = 'iphone-conectado';
    const nombre = document.createElement('strong'); nombre.textContent = f.nombre;
    const estado = document.createElement('span'); estado.className = 'suave';
    estado.textContent = [f.cable ? 'por cable' : 'sin cable (Continuidad)', f.cable ? (f.appAbierta ? 'app Cerritos Cámara abierta' : f.modo === 'auto' || f.modo === 'app' ? 'app cerrada' : '') : '', f.cable && !f.nativaDisponible ? 'sin cámara nativa ni pantalla por cable' : '',
      f.usando === 'app' ? '→ usando la APP' : f.usando === 'nativa' ? (f.pantalla ? '→ usando la PANTALLA del iPhone (graba en el Mac)' : '→ usando la CÁMARA NATIVA') : '→ sin usar'].filter(Boolean).join(' · ');
    const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Cómo entra ' + f.nombre);
    for (const [v, t] of f.cable ? [['auto', 'Automático (app si está abierta)'], ['app', 'App Cerritos Cámara'], ['nativa', f.pantalla ? 'Pantalla del iPhone (cable, graba en el Mac)' : 'Cámara nativa'], ['no', 'No usar']] : [['nativa', 'Cámara nativa'], ['no', 'No usar']]) sel.add(new Option(t, v));
    sel.value = f.modo;
    sel.onchange = () => api('/camaras/modo', {clave: f.clave, modo: sel.value}).then(() => { firmaIphones = null; }).catch(e => { sel.value = f.modo; error(e); });
    fila.append(nombre, estado, sel); caja.append(fila);
  }
}

async function pedirVar() {
  try {
    if (ultimo.flujo?.fase && ultimo.flujo.fase !== 'normal') {
      // Quedó en error sin clip: pedirlo otra vez lo reintenta (la misma ventana de tiempo). Si no, solo se enfoca la revisión.
      if (ultimo.flujo.fase === 'error' && !ultimo.flujo.clip) {
        await api('/var/clip', {}).catch(error);
        ultimo = await api('/estado'); visorVar.actualizar(ultimo.flujo);
      }
      await revisarVar(); return;
    }
    const aparte = ventanaVar && await ventanaVar.abrir().catch(() => false);
    if (!aparte) visorVar.preparar();
    await api('/var/clip?min=' + $('segundosVar').value / 60, {});
    ultimo = await api('/estado');
    if(demo)director=ultimo.director;
    visorVar.actualizar(ultimo.flujo);
    varActivoAntes = true;
    if (!aparte) await visorVar.abrir();
  } catch (e) {error(e);}
}
$('pedirVar').onclick = pedirVar;
$('segundosVar').value = localStorage.varSegundos || 30;
$('segundosVar').onchange = () => configurarVar(+$('segundosVar').value).catch(error);
configurarVar(+$('segundosVar').value).catch(error);

$('verAyuda').onclick = () => $('ayuda').showModal();
$('repetirJugada').onclick = () => biblioteca.guardarJugada();
for (const orden of ['grabar', 'pausar']) $(orden).onclick = () => api('/grabacion/orden', {orden}).catch(error);
document.querySelectorAll('[data-modelo]').forEach(b => b.onclick = () => api('/modelo?m=' + b.dataset.modelo, {}).catch(error));
document.querySelectorAll('[data-seguimiento]').forEach(b => b.onclick = () => api('/seguimiento/modo?m=' + b.dataset.seguimiento, {}).catch(error));
document.querySelectorAll('[data-salida-gimbal]').forEach(b => b.onclick = () => api('/gimbal/salida?s=' + b.dataset.salidaGimbal, {}).catch(error));
const ajustesCamara = crearAjustesCamara({api, error});
document.querySelectorAll('[data-fuente-camaras]').forEach(b => b.onclick = () => api('/camaras/fuente?f=' + b.dataset.fuenteCamaras, {}).catch(error));
document.querySelectorAll('[data-gimbal-detener]').forEach(b => b.onclick = () => api('/gimbal/' + (ultimo.gimbalSalida?.detenido ? 'reanudar' : 'detener'), {}).catch(error));
document.querySelectorAll('[data-auto]').forEach(b => b.onclick = () =>
  api('/auto?' + b.dataset.auto + '=' + (ultimo.auto?.[b.dataset.auto] ? 0 : 1), {}).catch(error));
$('salir').onclick = async () => {
  if (!confirm('¿Apagar Cerritos y detener sus cámaras?')) return;
  await api('/salir', {});
  document.body.textContent = 'Cerritos apagado. Ya puedes cerrar esta ventana.';
};
$('autoDirector').onclick = () => api('/control/director/modo?auto=' + !director?.auto, {}).catch(error);
addEventListener('keydown', e => {
  if (e.target.closest('input,select,textarea,dialog') || document.querySelector('dialog[open]') || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const tecla = e.key.toLowerCase();
  if (tecla === '?') {$('verAyuda').click(); e.preventDefault();}
  if($('panelVivo').hidden)return;
  if (tecla === 'r') $('repetirJugada').click();
  if (tecla === 'v') $('pedirVar').click();
  if (tecla === 'a') $('autoDirector').click();
  if (tecla === 'g') $('grabar').click();
  if (tecla === 'p') $('pausar').click();
  if (tecla === 't') $('sacarAlAire').click();
  if (tecla === 'escape') estudio.cortarRepeticion();
  if (/^[1-9]$/.test(tecla) && ultimo.flujo?.fase === 'normal') {
    const tarjeta = conectadas()[+tecla - 1];
    if (tarjeta && controlDisponible && !estadoCabina(ultimo).aire) estudio.directo(tarjeta).catch(error);
  }
});

// Sólo las cámaras con imagen: los iPhone desconectados no ocupan lugar. El número de tecla es el de la lista que se ve.
function conectadas() {
  const phones = demo ? [
    {id:'iPhone 1',nombre: 'Seguimiento automático · DEMO', puerto: 8090, conectado: true, fps: 30},
    {id:'iPhone 2',nombre: 'Gran angular · DEMO', puerto: 8091, conectado: true, fps: 30}
  ] : ultimo.camaras || [];
  return unirCamaras(phones, director?.camaras || [], demo ? [] : ultimo.asignaciones || []).filter(c => c.conectado);
}
// Lista de la izquierda: iPhones enchufados y la casilla «Grabar en el celu».
let guardandoCelu = 0, firmaLista = '';
function pintarListaIphones() {
  const lista = demo ? conectadas() : (ultimo.asignaciones || []).filter(a => a.conectado);
  const filas = lista.map(a => {
    const c = demo ? a : (ultimo.camaras || []).find(c => c.puerto === a.puerto);
    return {udid: a.udid, nombre: a.nombre, imagen: !!c?.conectado, grabando: !!c?.grabando, nativa: !!c?.nativa, graba: !(ultimo.camarasSinGrabar || []).includes(a.udid)};
  });
  const firma = JSON.stringify(filas);
  if (firma === firmaLista || guardandoCelu) return; firmaLista = firma;
  const caja = $('listaIphones'); caja.replaceChildren();
  if (!filas.length) {const p = document.createElement('p'); p.className = 'suave'; p.textContent = 'Ningún iPhone conectado.'; caja.append(p); return;}
  for (const f of filas) {
    const fila = document.createElement('div'); fila.className = 'es-iphone' + (f.imagen ? '' : ' sin-imagen');
    const cab = document.createElement('div'), nombre = document.createElement('strong'), estado = document.createElement('span');
    nombre.textContent = f.nombre; estado.className = f.grabando ? 'rec' : 'suave';
    estado.textContent = !f.imagen ? 'Sin imagen: abre Cerritos Cámara' : f.grabando ? '● Grabando' : 'Listo';
    cab.append(nombre, estado); fila.append(cab);
    if (f.nativa) {const p = document.createElement('span'); p.className = 'suave'; p.textContent = 'Graba en el Mac, no en el celu'; fila.append(p);}
    else {
      const l = document.createElement('label'), x = document.createElement('input'), t = document.createElement('span');
      x.type = 'checkbox'; x.checked = f.graba; x.disabled = demo || !f.udid;
      t.textContent = f.graba ? 'Grabar en el celu' : 'No grabar con este celu'; l.classList.toggle('no-graba', !f.graba);
      x.onchange = async () => {
        // Marcarla hace que el próximo «Grabar» guarde video en ese teléfono: se confirma, igual que en Cámaras.
        if (x.checked && !confirm('¿Permitir que «' + f.nombre + '» grabe en el iPhone?\nEl próximo «Grabar» o partido guardará video en ese teléfono.')) {x.checked = false; return;}
        guardandoCelu++; x.disabled = true;
        try {const r = await api('/camaras/sin-grabar', {udid: f.udid, sinGrabar: !x.checked}); ultimo.camarasSinGrabar = r.sinGrabar || [];} catch (e) {error(e);}
        guardandoCelu--; firmaLista = ''; pintarListaIphones();
      };
      l.append(x, t); fila.append(l);
    }
    caja.append(fila);
  }
}
function pintarCamaras() {
  const camaras = conectadas();
  pintarListaIphones();
  estudio?.actualizar({camaras, control: controlDisponible, enVar: !!ultimo.flujo?.fase && ultimo.flujo.fase !== 'normal'});
  $('vacio').hidden = camaras.length > 0;
  const presentes = new Set();
  for (const [i, c] of camaras.entries()) {
    const k = c.obsCam;
    const activa = camaraSeguimiento(k, c.puerto, i, seguimiento);
    const boxId = 'cam' + (c.puerto || k.id);
    presentes.add(boxId);
    let box = $(boxId);
    if (!box) {
      box = document.createElement('article'); box.id = boxId; box.className = 'cam';
      box.innerHTML = '<div class="cab"><b></b><span class="etiqueta"></span></div>'
        + '<div class="video"><img alt="Video en vivo"><canvas></canvas></div>'
        + '<div class="acciones"></div><div class="datos suave"></div>';
      $('camaras').append(box);
    }
    box.dataset.seguimiento = String(activa);
    box.querySelector('.video').classList.toggle('demo', demo);
    box.dataset.camara = k?.id || ''; box.dataset.id = c.id;
    box.querySelector('.video').onclick = () => estudio.prepararCamara(c);
    box.dataset.puerto = c.puerto || '';
    box.classList.toggle('aire', !!k?.alAire);
    box.querySelector('b').textContent = c.nombre;
    box.querySelector('.etiqueta').textContent = demo ? 'DEMO' : !c.conectado ? 'SIN CÁMARA' : k?.alAire ? 'AL AIRE' : c.grabando ? '● GRABANDO' : 'EN ESPERA';
    const acciones = box.querySelector('.acciones');
    const firma = JSON.stringify([k?.id,k?.alAire,c.grabando,c.conectado,ultimo.obs,ultimo.flujo?.fase,controlDisponible,!!c.nativa]);
    if (acciones.dataset.firma !== firma) {
    acciones.dataset.firma = firma;acciones.replaceChildren();
    const b = boton(k?.alAire ? 'AL AIRE' : 'Preparar', () => estudio.prepararCamara(c));
    b.className = 'boton-aire'; b.title = 'La muestra a la izquierda. Tecla ' + (i + 1) + ': directo al aire'; acciones.append(b);
    if (c.puerto) {
      const rec = boton(c.grabando ? 'Pausar cámara' : 'Grabar cámara', () => {
        rec.textContent = c.grabando ? 'Pausando…' : '● Grabando…'; rec.disabled = true;  // cambia al instante
        return api('/grabacion/orden', {orden: c.grabando ? 'pausar' : 'grabar', puerto: c.puerto}).finally(() => {acciones.dataset.firma = ''; rec.disabled = false;});});
      rec.disabled = !controlDisponible || !c.conectado || ultimo.flujo?.fase !== 'normal'; acciones.append(rec);
    }
    if (c.puerto && c.nativa && !demo) { const aj = boton('⚙ Ajustes', () => ajustesCamara.abrir(c)); aj.title = 'Resolución, fps, calidad de grabación, formato y sonido de esta cámara'; acciones.append(aj); }
    }
    box.querySelector('.datos').textContent = (demo ? 'Vista simulada' : c.conectado
      ? c.grabando ? (c.nativa ? 'Grabando en el Mac' : c.contexto?.ok ? 'Grabando para el PC' : 'Grabando en Fotos') : c.puerto ? 'Lista · sin grabar' : 'Respaldo OBS · 640 px · máx. 2 fps' : 'Sin imagen')
      + (c.fps ? ' · flujo ' + c.fps + ' fps' : '')
      + (demo ? '' : textoContexto(c));
    pintarVideo(box, {puerto: c.puerto, id: k?.id, conectado: c.conectado, demo});
  }
  for (const box of document.querySelectorAll('#camaras .cam')) if (!presentes.has(box.id)) box.remove();
}

if(!demo)conectarVivo(d => {
  if(document.hidden)return;
  ultimoSSE = Date.now(); director = d.director; gimbal = d.gimbal;
  if (!demo) seguimiento = normalizarSeguimiento(d);
  for (const box of document.querySelectorAll('#camaras .cam')) {
    const puerto = Number(box.dataset.puerto) || null;
    const k = director?.camaras?.find(k => k.id === box.dataset.camara);
    const c = ultimo.camaras?.find(c => c.puerto === puerto);
    pintarVideo(box, {puerto, id: k?.id, conectado: c?.conectado || (!puerto && k?.edad != null),
      demo});
  }
});
// La demo anima solo la superposición. Los controles no se reconstruyen.
setInterval(() => {
  if (document.hidden) return;
  if (demo) {
    seguimiento = normalizarSeguimiento(demoSeguimiento(performance.now()));
    for (const box of document.querySelectorAll('#camaras .cam')) pintarVideo(box,{demo:true});
  } else if (ultimoSSE && Date.now() - ultimoSSE > 1800) {
    ultimoSSE = 0; seguimiento = normalizarSeguimiento(); pintarCamaras();
  }
}, 250);
function conexiones(fallo=false) {
 controlDisponible=!fallo;
 // Un iPhone que nunca se conectó no es una falla; uno que estaba y se cayó, sí se avisa.
 for(const c of ultimo.camaras||[])if(c.conectado)vistas.add(c.puerto);
 const c=estadoCabina({...ultimo,camaras:(ultimo.camaras||[]).filter(c=>c.conectado||vistas.has(c.puerto))},fallo,demo);
 $('avisosConexion').textContent=c.avisos.join(' · ');$('avisosConexion').hidden=!c.avisos.length;
 $('grabar').disabled=c.grabar;$('pausar').disabled=c.pausar;
 $('pedirVar').disabled=c.capturar && !c.activo;
 $('pedirVar').classList.toggle('var-activo',c.activo);
 $('pedirVar').setAttribute('aria-pressed',String(c.activo));
 $('repetirJugada').disabled=c.capturar;
 {const b=$('ultimoGol');if(b)b.disabled=b.dataset.hayGol!=='1';}
 
}


let proximoTick = null, enTick = false, otraVez = false;
// Lee el estado ahora, sin esperar la vuelta de 1,5 s (después de grabar/detener).
function refrescarYa() {if (enTick) {otraVez = true; return;} clearTimeout(proximoTick); tick();}
async function tick() {
  enTick = true;
  try {
    ultimo = await api('/estado');
    if(demo)director=ultimo.director;
    const f = ultimo.flujo, activo = f.fase !== 'normal';
    $('pausar').innerHTML = ultimo.grabacion.motivo === 'PAUSADO - ENTRETIEMPO' ? 'PAUSADO - ENTRETIEMPO <kbd>P</kbd>' : 'PAUSAR <kbd>P</kbd>';
    $('grabando').textContent = !ultimo.grabando && ultimo.grabacion.motivo === 'PAUSADO - ENTRETIEMPO' ? 'PAUSADO - ENTRETIEMPO' : ultimo.grabando ? 'GRABANDO en los iPhones'
      : ultimo.camaras?.some(c => c.conectado) ? 'Ⅱ Grabación pausada' : 'Esperando cámaras';
    $('grabando').classList.toggle('rec', ultimo.grabando);
    const og = ultimo.obsGrabacion; // grabacion de OBS: limpia (Source Record) o programa (respaldo, avisa)
    $('conexion').textContent = 'iPhones ' + ultimo.iphones + ' · OBS ' + (ultimo.obs ? 'conectado' : 'sin conectar') + (ultimo.obs && og?.modo ? ' · ' + (og.error ? '⚠ ' + og.error : og.modo === 'limpia' ? 'grabación limpia' : '⚠ SIN Source Record: graba programa') + ' ' + ({grabando: 'REC', pausado: 'pausada', detenido: 'detenida'}[og.estado] || '') : '') + (ultimo.ia ? ' · ⚠ ' + ultimo.ia : '');
    $('conexion').title = og?.aviso || '';
    $('partido').textContent = ultimo.partido;
    const nombres = {normal: 'Listo', cortando: 'Deteniendo grabación…', clip: 'VAR: guardando clip…',
      listo: 'VAR listo para el árbitro', reproduciendo: 'Reproduciendo VAR', reanudando: 'Volviendo al partido…', error: 'VAR requiere atención'};
    $('fase').textContent = nombres[f.fase] + ' · ' + ultimo.grabacion.motivo + (f.error ? ' · ' + f.error : '') + (f.aviso ? ' · ⚠ ' + f.aviso : '');
    $('reproducirVar').disabled = !f.clip;
    conexiones();
    const p = ultimo.datosPartido || {};
    datosPartido = {...datosPartido, ...p, logo_local: p.logo_local || datosPartido.logo_local, logo_visita: p.logo_visita || datosPartido.logo_visita};
    visorVar.actualizar(f);
    if (activo && !varActivoAntes) revisarVar().catch(error);
    varActivoAntes = activo;
    if (!ultimo.director) director = null;
    $('autoDirector').disabled = !director || activo;
    $('autoDirector').classList.toggle('on', !!director?.auto);
    $('info').textContent = director ? 'Al aire: ' + director.escena + ' · ' + director.det + ' detecciones/s'
      : demo ? 'DEMO · Cámaras simuladas. El indicador de seguimiento es de solo lectura.'
        : ultimo.iphones ? 'Esperando OBS o el director. Las cámaras no dependen del detector.' : '';
    $('cortes').textContent = (director?.historial || []).map(h =>
      h.hora + ' → ' + h.escena + ' · ' + h.motivo + (h.aplicado ? '' : ' (observación)')).join('\n');
    $('registro').textContent = ultimo.registro.join('\n');
    pintarCamaras();
    document.querySelectorAll('[data-modelo]').forEach(b => b.classList.toggle('on', b.dataset.modelo === ultimo.modelo));
    document.querySelectorAll('[data-seguimiento]').forEach(b => b.classList.toggle('on', b.dataset.seguimiento === ultimo.modoSeguimiento));
    {const f = ultimo.camarasFuente; // cámaras iPhone: app por USB / cámara nativa del Mac (sólo se muestra en el Mac)
     $('camarasFuenteCaja').hidden = !f?.mac;
     pintarIphonesConectados(ultimo.iphonesConectados);
     if (f) { document.querySelectorAll('[data-fuente-camaras]').forEach(b => b.classList.toggle('on', b.dataset.fuenteCamaras === f.fuente)); $('camarasFuente').textContent = f.texto || ''; $('camarasFuente').classList.toggle('rec', f.fuente !== 'app' && !f.disponible); }}
    {const g = ultimo.gimbalSalida || {}; // indicador: 'Gimbal vía iPhone: conectado · latencia X ms'
     document.querySelectorAll('[data-salida-gimbal]').forEach(b => b.classList.toggle('on', b.dataset.salidaGimbal === g.salida));
     $('gimbalSalida').textContent = g.texto || ''; $('gimbalSalida').classList.toggle('rec', g.salida === 'iphone' && !g.conectado);
     document.querySelectorAll('[data-gimbal-detener]').forEach(b => {b.textContent = g.detenido ? 'Reanudar gimbal' : 'Detener gimbal'; b.classList.toggle('on', !!g.detenido);});}
    panelCamaras.actualizar(ultimo);
    panelIphone.actualizar(ultimo);
    document.querySelectorAll('[data-auto]').forEach(b => b.classList.toggle('on', ultimo.auto[b.dataset.auto]));
  } catch (e) {$('conexion').textContent = 'Sin respuesta del control: ' + e.message; conexiones(true);$('autoDirector').disabled=true;pintarCamaras();}
  enTick = false; clearTimeout(proximoTick);
  proximoTick = setTimeout(tick, otraVez ? 0 : document.hidden ? 5000 : 1500); otraVez = false;
}
tick();
if(new URLSearchParams(location.search).has('var'))visorVar.abrir().catch(error);
{const gol = iniciarGol({api, error, boton, alGuardar: refrescarYa}); $('anotarGol').onclick = () => gol().catch(error);}
$('reproducirVar').onclick = () => revisarVar().catch(error);
const biblioteca=iniciarBiblioteca({api, error, puedeEmitir:()=>controlDisponible&&!estadoCabina(ultimo).aire, reproducirVar: c => revisarVar(typeof c === 'string' ? c : c?.id),
  preparar: (c, o) => estudio.prepararClip(c, o), alClips: l => estudio?.clips(l)});
estudio = iniciarEstudio({api, error, boton, demo, visible: () => !$('panelVivo').hidden && !document.body.classList.contains('planilla-sola'),
  irAlDirector: () => {if ($('panelVivo').hidden) cambiarPestana('vivo');}, alCambiar: refrescarYa});
iniciarResumen({api, error, boton: $('resumenAire'), demo});
iniciarPlanilla({api, error, boton, alPartido: p => datosPartido = {...datosPartido, ...p}});
const completo=iniciarCompleto({api,error});
if(demo)document.querySelector('[data-yt-ventana]').hidden=true;else iniciarVentanaYoutube({panel:$('panelYoutube'),completo,error});
if(!demo)iniciarEnVivo({api,error,cambiarPestana,prepararHighlight:()=>estudio.prepararHighlight(),alEstado:e=>estudio.enVivo(e)});

