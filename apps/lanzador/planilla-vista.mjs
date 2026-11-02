// Planilla: los tokens quedan en Node. Esta vista solo trabaja con datos publicos del partido.
export function iniciarPlanilla({api,error,boton,alPartido}) {
  const $ = id => document.getElementById(id);
  let planilla = null, fixture = null, mvpHistoria = [], sesionAnterior = false, escudos = {}, fixtureEscudos = null;
  const normalizar = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

  function nombre(id) {
    for (const equipo of Object.values(planilla?.equipos || {})) {
      const jugador = equipo.jugadores.find(j => j.id === id);
      if (jugador) return (jugador.numero ?? 'Sin dorsal') + ' · ' + jugador.nombre;
    }
    return 'Sin jugador';
  }

  function asistencia() {
    const id = $('jugador').value;
    const equipo = Object.values(planilla.equipos).find(e => e.jugadores.some(j => j.id === id));
    const anterior = $('asistencia').value;
    $('asistencia').replaceChildren(new Option('Sin asistencia', ''),
      ...(equipo?.jugadores || []).filter(j => j.id !== id).map(j =>
        new Option((j.numero ?? 'Sin dorsal') + ' · ' + j.nombre, j.id)));
    if ([...$('asistencia').options].some(o => o.value === anterior)) $('asistencia').value = anterior;
  }
  $('jugador').onchange = asistencia;

  async function cargar() {
    const d = await api('/liga/planilla');
    const ses = d.sesion;
    if (d.partido) {
      const p = d.partido;
      alPartido({...p, logo_local: p.logo_local || escudos[normalizar(p.equipo_local)], logo_visita: p.logo_visita || escudos[normalizar(p.equipo_visitante)]});
      if (fixtureEscudos !== p.fixture_id) {
        fixtureEscudos = p.fixture_id;
        api('/liga/escudos').then(logos => {if(fixtureEscudos!==p.fixture_id)return;escudos = logos; alPartido({...p, logo_local: p.logo_local || logos[normalizar(p.equipo_local)], logo_visita: p.logo_visita || logos[normalizar(p.equipo_visitante)]});}).catch(() => {});
      }
    }
    $('modoLiga').value = ses.simulado ? 'mock' : 'real';
    $('simulado').textContent = ses.simulado
      ? 'SIMULACIÓN · Datos de ejemplo. Nada se envía a la liga. Usa un correo y una clave de prueba.'
      : d.partido?.es_prueba
        ? 'PRUEBA APP · Recuerda restablecer este partido al terminar.'
        : 'MODO REAL · Las anotaciones se guardan en este partido de la liga.';
    $('entrar').textContent = ses.simulado ? 'Iniciar sesión simulada' : 'Iniciar sesión en la liga';
    $('login').hidden = $('opcionesLogin').hidden = ses.conectado;
    $('sesion').hidden = !ses.conectado;
    const nueva = ses.conectado && !sesionAnterior;
    sesionAnterior = ses.conectado;
    if (!ses.conectado) return;
    if (nueva) cargarPartidos().catch(error);
    $('usuario').textContent = ses.usuario;
    const anterior = fixture;
    fixture = d.partido?.fixture_id;
    if ($('periodo').dataset.actual !== String(d.partido?.periodo)) {
      $('periodo').value = String(d.partido?.periodo || 1);
      $('periodo').dataset.actual = String(d.partido?.periodo);
    }
    planilla = d.planilla;
    $('anotar').hidden = !planilla;
    if (!planilla) {
      $('resumen').textContent = 'Sin partido disponible';
      $('planteles').replaceChildren();
      $('eventos').replaceChildren();
      $('resetPrueba').hidden = true;
      return;
    }
    $('estadoLiga').textContent = d.partido.estado + ' · ' + d.partido.periodo + 'T';
    $('resumen').textContent = d.partido.equipo_local + ' ' + planilla.goles.filter(g => g.equipo === 'local').length
      + ' – ' + planilla.goles.filter(g => g.equipo === 'visita').length + ' ' + d.partido.equipo_visitante;
    $('resetPrueba').hidden = !d.partido.es_prueba;
    $('planteles').replaceChildren(...Object.values(planilla.equipos).map(e => {
      const div = document.createElement('div'), b = document.createElement('b');
      b.textContent = e.nombre;
      div.append(b);
      for (const j of e.jugadores) {
        const p = document.createElement('div');
        p.textContent = (j.numero ?? 'Sin dorsal') + ' · ' + j.nombre;
        div.append(p);
      }
      return div;
    }));
    if (anterior !== fixture) mvpHistoria = [];
    if (anterior !== fixture || !$('jugador').options.length) {
      $('jugador').replaceChildren(...Object.values(planilla.equipos).flatMap(e => e.jugadores.map(j =>
        new Option(e.nombre + ' · ' + (j.numero ?? 'Sin dorsal') + ' ' + j.nombre, j.id))));
      asistencia();
    }
    pintarEventos();
  }

  function pintarEventos() {
    $('eventos').replaceChildren();
    for (const g of planilla.goles) {
      const div = document.createElement('div');
      div.textContent = '⚽ ' + nombre(g.jugador_id) + (g.asistencia_id ? ' · asistencia ' + nombre(g.asistencia_id) : '')
        + (g.minuto != null ? ' · ' + g.minuto + '′' : '');
      div.append(boton('Deshacer', async () => {
        await api('/liga/deshacerGol', {id: g.id});
        if (confirm('El gol fue deshecho. ¿Borrar también su clip o cancelar la captura pendiente?'))
          await api('/clips/borrarGol', {gol_id: g.id, confirmado: true});
        await cargar();
      }));
      $('eventos').append(div);
    }
    for (const t of planilla.tarjetas) {
      const div = document.createElement('div');
      div.textContent = (t.tipo === 'amarilla' ? '🟨 ' : '🟥 ') + nombre(t.jugador_id);
      div.append(boton('Deshacer', async () => {await api('/liga/deshacerTarjeta', {id: t.id}); await cargar();}));
      $('eventos').append(div);
    }
    if (planilla.mvp) {
      const div = document.createElement('div');
      div.textContent = '★ MVP: ' + nombre(planilla.mvp);
      div.append(boton('Quitar MVP', async () => {
        const r = await api('/liga/mvp', {fixture_id: fixture, jugador_id: null});
        mvpHistoria.push(r.anterior);
        await cargar();
      }));
      $('eventos').append(div);
    }
    if (mvpHistoria.length) $('eventos').append(boton('Deshacer cambio de MVP', async () => {
      await api('/liga/mvp', {fixture_id: fixture, jugador_id: mvpHistoria.at(-1)});
      mvpHistoria.pop();
      await cargar();
    }));
  }

  async function cargarPartidos() {
    const lista = await api('/liga/partidos?pruebas=' + ($('soloPruebas').checked ? 1 : 0));
    const antes = $('elegirFixture').value;
    $('elegirFixture').replaceChildren(new Option('Partido al aire', ''), ...lista.map(p =>
      new Option((p.es_prueba ? 'PRUEBA · ' : '') + p.id + ' · ' + p.equipo_local + ' vs ' + p.equipo_visitante, String(p.id))));
    if ([...$('elegirFixture').options].some(o => o.value === antes)) $('elegirFixture').value = antes;
  }
  $('recargarPartidos').onclick = $('soloPruebas').onchange = () => cargarPartidos().catch(error);
  $('elegirFixture').onchange = async () => {
    try {await api('/liga/elegir', {id: $('elegirFixture').value || null}); await cargar();} catch (e) {error(e);}
  };
  $('usarFixture').onclick = async () => {
    try {
      if (!$('fixtureManual').value) throw Error('Escribe el ID del fixture.');
      await api('/liga/elegir', {id: $('fixtureManual').value});
      await cargar();
    } catch (e) {error(e);}
  };
  $('modoLiga').onchange = async () => {
    try {
      await api('/liga/modo', {simulado: $('modoLiga').value === 'mock'});
      $('clave').value = '';
      mvpHistoria = [];
      await cargar();
    } catch (e) {error(e);}
  };
  $('google').onclick = async () => {
    try {
      const d = await api('/auth/google', {});
      $('googleEnlace').href = d.url;
      $('googleAviso').hidden = false;
      await cargar();
      if (!d.abierto) error('No se pudo abrir el navegador. Usa el enlace para iniciar con Google.');
    } catch (e) {error(e);}
  };
  $('resetPrueba').onclick = async () => {
    if (!confirm('¿Restablecer el partido PRUEBA APP y borrar sus anotaciones de prueba?')) return;
    try {await api('/liga/reset', {fixture_id: fixture}); mvpHistoria = []; await cargar();} catch (e) {error(e);}
  };
  $('login').onsubmit = async e => {
    e.preventDefault();
    const clave = $('clave').value;
    $('clave').value = '';
    try {await api('/liga/login', {email: $('email').value, clave}); await cargar(); await cargarPartidos();} catch (e) {error(e);}
  };
  $('logout').onclick = async () => {
    try {await api('/liga/logout', {}); await cargar();} catch (e) {error(e);}
  };
  $('anotar').onsubmit = e => e.preventDefault();
  document.querySelectorAll('[data-jugada]').forEach(b => b.onclick = async e => {
    e.preventDefault();
    b.disabled = true;
    try {
      const tipo = b.dataset.jugada;
      const d = {fixture_id: fixture, jugador_id: $('jugador').value,
        minuto: $('minuto').value === '' ? null : +$('minuto').value, periodo: +$('periodo').value};
      if (tipo === 'gol') await api('/liga/gol', {...d, asistencia_id: $('asistencia').value || null});
      else if (tipo === 'mvp') {const r = await api('/liga/mvp', d); mvpHistoria.push(r.anterior);}
      else await api('/liga/tarjeta', {...d, tipo});
      await cargar();
    } catch (e) {error(e);} finally {b.disabled = false;}
  });
  document.querySelectorAll('[data-estado]').forEach(b => b.onclick = async () => {
    try {await api('/liga/estado', {estado: b.dataset.estado}); await cargar();} catch (e) {error(e);}
  });
  cargar().catch(error);
  setInterval(() => cargar().catch(() => {}), 4000);
}
