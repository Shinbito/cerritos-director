import {pintarVideo, conectarVivo} from '/vista.mjs';
import {iniciarBiblioteca} from '/clips-vista.mjs';
import {iniciarRevisionVar} from '/var-vista.mjs';
import {iniciarPlanilla} from '/planilla-vista.mjs';
import {normalizarSeguimiento, camaraSeguimiento, demoSeguimiento} from '/seguimiento.mjs';

const $ = id => document.getElementById(id);
const demo = new URLSearchParams(location.search).get('demo') === '1';
let seguimiento = normalizarSeguimiento(), ultimoSSE = 0;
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
  const r = await fetch(url, datos === undefined ? {} : {
    method: 'POST', headers: {'X-Cerritos': '1', 'Content-Type': 'application/json'}, body: JSON.stringify(datos)
  });
  const texto = await r.text();
  let json;
  try {json = JSON.parse(texto);} catch {json = {ok: r.ok, error: r.ok ? null : texto};}
  if (!r.ok || json?.error) throw Error(json.error || 'No se pudo completar la acción.');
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
const visorVar = iniciarRevisionVar({api, error, activo: () => ultimo.flujo,
  partido: () => datosPartido, configurar: configurarVar, duracion: () => +$('segundosVar').value});

function vistaVar(ver) {
  if (ver) visorVar.abrir().catch(error); else visorVar.cerrar();
  $('verVar').classList.toggle('on', ver);
  $('verDirector').classList.toggle('on', !ver);
}
$('verDirector').onclick = () => vistaVar(false);
$('verVar').onclick = () => vistaVar(true);
$('verPlanilla').onclick = () => {
  const oculta = $('estructura').classList.toggle('sin-planilla');
  $('verPlanilla').setAttribute('aria-pressed', String(!oculta));
};

async function pedirVar() {
  try {
    if (ultimo.flujo?.fase && ultimo.flujo.fase !== 'normal') {await visorVar.abrir(); return;}
    visorVar.preparar();
    await api('/var/clip?min=' + $('segundosVar').value / 60, {});
    ultimo = await api('/estado');
    visorVar.actualizar(ultimo.flujo);
    await visorVar.abrir();
  } catch (e) {error(e);}
}
$('pedirVar').onclick = pedirVar;
$('segundosVar').value = localStorage.varSegundos || 30;
$('segundosVar').onchange = () => configurarVar(+$('segundosVar').value).catch(error);
configurarVar(+$('segundosVar').value).catch(error);

for (const orden of ['grabar', 'pausar']) $(orden).onclick = () => api('/grabacion/orden', {orden}).catch(error);
document.querySelectorAll('[data-modelo]').forEach(b => b.onclick = () => api('/modelo?m=' + b.dataset.modelo, {}).catch(error));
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
  if (tecla === 'v') pedirVar();
  if (tecla === 'a') $('autoDirector').click();
  if (tecla === 'g') $('grabar').click();
  if (tecla === 'p') $('pausar').click();
  if (/^[1-9]$/.test(tecla) && ultimo.flujo?.fase === 'normal') {
    const camara = director?.camaras?.[+tecla - 1];
    if (camara) api('/control/director/cortar?id=' + encodeURIComponent(camara.id), {}).catch(error);
  }
});

function pintarCamaras() {
  const phones = demo ? [
    {nombre: 'Seguimiento automático · DEMO', puerto: 8090, conectado: true, fps: 60},
    {nombre: 'Gran angular · DEMO', puerto: 8091, conectado: true, fps: 60}
  ] : ultimo.camaras || [];
  const camaras = [...phones, ...(director?.camaras || []).slice(phones.length)
    .map(k => ({obsCam: k, nombre: k.id, conectado: k.edad != null}))];
  $('vacio').hidden = camaras.length > 0;
  const presentes = new Set();
  for (const [i, c] of camaras.entries()) {
    const k = c.obsCam || director?.camaras?.[i];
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
    box.dataset.camara = k?.id || '';
    box.dataset.puerto = c.puerto || '';
    box.classList.toggle('aire', !!k?.alAire);
    box.querySelector('b').textContent = c.nombre;
    box.querySelector('.etiqueta').textContent = demo ? 'DEMO' : k?.alAire ? 'AL AIRE' : c.grabando ? '● GRABANDO' : 'EN ESPERA';
    const acciones = box.querySelector('.acciones'); acciones.replaceChildren();
    const b = boton(k?.alAire ? 'AL AIRE' : 'AL AIRE (' + (i + 1) + ')', () => api('/control/director/cortar?id=' + encodeURIComponent(k.id), {}));
    b.disabled = demo || !k || !!k.alAire || ultimo.flujo?.fase !== 'normal'; acciones.append(b);
    if (c.puerto) {
      const rec = boton(c.grabando ? 'Pausar cámara' : 'Grabar cámara', () =>
        api('/grabacion/orden', {orden: c.grabando ? 'pausar' : 'grabar', puerto: c.puerto}));
      rec.disabled = demo || !c.conectado || ultimo.flujo?.fase !== 'normal'; acciones.append(rec);
    }
    box.querySelector('.datos').textContent = (demo ? 'Vista simulada' : c.conectado
      ? c.grabando ? 'Grabando en Fotos' : c.puerto ? 'Lista · sin grabar' : 'Respaldo OBS · 640 px · máx. 2 fps' : 'Sin imagen')
      + (c.fps ? ' · flujo ' + c.fps + ' fps' : '')
      + (k ? ' · puntaje ' + k.puntaje + ' · pelota ' + (k.pelota ? 'sí' : 'no') + ' · jugadores ' + k.jugadores + ' · datos de hace ' + k.edad + ' ms' : '');
    pintarVideo(box, {puerto: c.puerto, id: k?.id, conectado: c.conectado, camara: k, gimbal, activa, seguimiento, demo});
  }
  for (const box of document.querySelectorAll('.cam')) if (!presentes.has(box.id)) box.remove();
}

conectarVivo(d => {
  ultimoSSE = Date.now(); director = d.director; gimbal = d.gimbal;
  if (!demo) seguimiento = normalizarSeguimiento(d);
  for (const box of document.querySelectorAll('.cam')) {
    const puerto = Number(box.dataset.puerto) || null;
    const k = director?.camaras?.find(k => k.id === box.dataset.camara);
    const c = ultimo.camaras?.find(c => c.puerto === puerto);
    pintarVideo(box, {puerto, id: k?.id, conectado: c?.conectado || (!puerto && k?.edad != null),
      camara: k, gimbal, activa: box.dataset.seguimiento === 'true', seguimiento, demo});
  }
});
setInterval(() => {
  if (demo) {seguimiento = normalizarSeguimiento(demoSeguimiento(performance.now())); pintarCamaras();}
  else if (ultimoSSE && Date.now() - ultimoSSE > 1800) {seguimiento = normalizarSeguimiento(); pintarCamaras();}
}, 100);

async function tick() {
  try {
    ultimo = await api('/estado');
    const f = ultimo.flujo, activo = f.fase !== 'normal';
    $('grabando').textContent = ultimo.grabando ? 'GRABANDO en los iPhones'
      : ultimo.camaras?.some(c => c.conectado) ? 'Ⅱ Grabación pausada' : 'Esperando cámaras';
    $('grabando').classList.toggle('rec', ultimo.grabando);
    $('conexion').textContent = 'iPhones ' + ultimo.iphones + ' · OBS ' + (ultimo.obs ? 'conectado' : 'sin conectar');
    $('partido').textContent = ultimo.partido;
    const nombres = {normal: 'Listo', cortando: 'Deteniendo grabación…', clip: 'VAR: guardando clip…',
      listo: 'VAR listo para el árbitro', reproduciendo: 'Reproduciendo VAR', reanudando: 'Volviendo al partido…', error: 'VAR requiere atención'};
    $('fase').textContent = nombres[f.fase] + ' · ' + ultimo.grabacion.motivo + (f.error ? ' · ' + f.error : '');
    $('reproducirVar').disabled = !f.clip;
    $('grabar').disabled = $('pausar').disabled = activo;
    const p = ultimo.datosPartido || {};
    datosPartido = {...datosPartido, ...p, logo_local: p.logo_local || datosPartido.logo_local, logo_visita: p.logo_visita || datosPartido.logo_visita};
    visorVar.actualizar(f);
    if (activo && !varActivoAntes) visorVar.abrir().catch(error);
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
    document.querySelectorAll('[data-auto]').forEach(b => b.classList.toggle('on', ultimo.auto[b.dataset.auto]));
  } catch (e) {$('conexion').textContent = 'Sin respuesta del control: ' + e.message;}
  setTimeout(tick, 700);
}
tick();
if(new URLSearchParams(location.search).has('var'))visorVar.abrir().catch(error);
$('reproducirVar').onclick = () => visorVar.abrir().catch(error);
iniciarBiblioteca({api, error, reproducirVar: c => visorVar.abrir(typeof c === 'string' ? c : c?.id)});
iniciarPlanilla({api, error, boton, alPartido: p => datosPartido = {...datosPartido, ...p}});
