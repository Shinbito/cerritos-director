# Diseno de las pantallas de OBS de la liga (respuesta del VPS, 02-11-2026) — para placas/rotulos del highlight

Pagina publica (fuente navegador de OBS, disenada a 1280x720 con fondo transparente): https://ligacerritos.cl/gol-obs.html
Parametros: ?fixture=824 (partido fijo; sin esto sigue el de transmision) &ver=previa (placa inicio: COMIENZA EN BREVE,
escudos, nombres, VS, etapa) &ver=final (FINAL, marcador, etapa, RESUMEN con goles minuto/autor/asistencia y tarjetas)
&ver=entretiempo &fijo=1 &duracion=10 (s de la barra de gol) &marcador=0 (oculta marcador chico) &entretiempo=0
&ancho=230 (franjas laterales px) &render=1 (modo video: sin datos en vivo, se controla cuadro a cuadro).

**1920x1080: viewport 1280x720 con deviceScaleFactor 1.5** (NO viewport 1920: rompe la composicion).
Placas (captura simple, PNG transparente):
  chrome-headless-shell --headless --hide-scrollbars --window-size=1280,720 --force-device-scale-factor=1.5 --default-background-color=00000000 --virtual-time-budget=6000 --screenshot=final.png "https://ligacerritos.cl/gol-obs.html?fixture=824&ver=final"
  (idem ver=previa). Fecha en la placa final (el diseno no la trae): en la copia local cambiar
  document.querySelector('#centro .c-sub').textContent = 'JORNADA 3 · 01/11/2026' (fixture.fecha_hora viene vacio: usar finalizado_en).

Rotulos de gol en video (CDP/Puppeteer, igual que el generador de video del VPS):
 1. Abrir https://ligacerritos.cl/gol-obs.html?render=1&marcador=0 ; Emulation.setDeviceMetricsOverride {width:1280,height:720,deviceScaleFactor:1.5};
    Emulation.setDefaultBackgroundColorOverride {color:{r:0,g:0,b:0,a:0}}
 2. Esperar window.cuadro y document.readyState "complete"; antes del primer cuadro, document.fonts.ready y <img> de escudos cargados.
 3. window.cargarDatos(<JSON de goles_obs>)
 4. window.cuadro(mitad, t): t = s desde el inicio de ESA mitad (el 2T parte en t=0 aunque el minuto guardado sea 23+).
    Ej: gol 11:52 del 1T -> cuadro(1,712) empieza a entrar; cuadro(1,714) quieto y completo.
    window.cuadroEntretiempo(t): placa resumen 1T animada desde t=0. window.momentosAnimados(mitad) -> [[desde,hasta],...]
    tramos que necesitan cuadros seguidos (el resto es estatico).

Datos: GET https://vbaatmyggrsytncseslz.supabase.co/rest/v1/rpc/goles_obs?p_fixture=824&apikey=<anon key publica (esta dentro de gol-obs.html)>
 -> {ok, fixture_id, estado_partido, finalizado_en, etapa, fase, numero_partido, local, visitante, local_corto, visitante_corto,
     goles_local, goles_visitante, logo_local, logo_visitante, reloj, largo_1t, largo_2t,
     goles:[{id, equipo, equipo_corto, equipo_jugador, logo, jugador, asistencia, autogol, minuto, segundo, periodo, goles_jugador_partido}],
     tarjetas:[...], tarjetas_eventos:[...], jugadas:[]}
 OJO autogol: aqui "equipo" = BENEFICIADO y "equipo_jugador" = del autor (en goles_partido y /api/app es al reves). jugador null = autor desconocido.
 Minuto: 2T desde el 23 (periodo=1 y minuto>=23 se muestra 23+N'). goles_jugador_partido>1 -> "Doblete"/"Hat-trick".

Diseno (si se rehace nativo): amarillo #F7B618, negro #141414, gris #2A2A2A, rojo #E5564E, panel rgba(20,20,20,.84),
tarjeta amarilla #E8B10C, textos #D9D6CC #BDB9AE #8A867D. Letras: "Anton" = Archivo variable cursiva wdth 99 wght 900
size-adjust 93%; "Space Mono" = Archivo wdth 100 wght 515 mayusculas; "Inter" = Helvetica Neue/Arimo (Archivo de Google Fonts).
Estilos completos en el <style> de gol-obs.html.
Animaciones: barra de gol entra desde la derecha 0.6 s cubic-bezier(.2,.9,.25,1.08), dura 10 s, sale 0.5 s (video);
varias en cola separadas 0.8 s. Destello GOL 3 s. Placas: franjas desde los costados 0.6 s, caja central baja 24 px 0.5 s,
panel sube 30 px 0.6 s; en modo video todo 0.6 s ease-out cubico.
