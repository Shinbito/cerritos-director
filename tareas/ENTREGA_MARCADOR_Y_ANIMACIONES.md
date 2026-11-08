# Entrega: marcador igual al de Kick + animaciones de entretiempo y final (08-11-2026)

Rama `director-app`. App: Cerritos Director (Electron, `apps/escritorio`; lógica en `apps/lanzador`).

## 0. Cambios sin comitear que había en el repo
Había un WIP de otra sesión en `fuente-partido.mjs`, `linea-editor.mjs`, `linea-media.mjs`, `linea-vista.mjs`, `linea.css`
(+ `marcador-ajuste.test.mjs` sin seguimiento): ajuste manual del reloj («Ajustar reloj aquí»), marcador en la vista
previa (una caja CSS propia), placas oficiales de gol-obs.html (resumen 1T y del partido) y entretiempo de 8 s.
Con esos cambios los tests pasaban (201/201) y los módulos cargaban, así que se comitearon tal cual en
`cdd5ce8 Editor: cambios pendientes encontrados sin comitear (WIP de otra sesión)`. Encima se construyó lo de abajo
(se conservó todo: el ajuste del reloj sigue; la caja CSS se reemplazó por la página real; las placas quedaron de respaldo).

## 1. Marcador EXACTAMENTE igual al de OBS/Kick
- `apps/lanzador/marcador-html.mjs` (nuevo): renderiza **la misma página** del marcador de OBS
  (`https://ligacerritos.cl/gol-obs.html`, modo `render=1`, 1280x720 x1.5 = 1920x1080, fondo transparente) en Chrome/Edge
  sin ventana (CDP, CPU) y la superpone con ffmpeg. No se dibuja nada propio:
  1. marcador chico: un PNG por estado distinto (cada segundo del reloj, goles, PAUSA/VAR/FINAL, destello «GOL» a 30 c/s)
     en una lista `concat` de ffmpeg con su duración;
  2. latido del punto rojo del reloj (la animación `latido` de la página, 1,6 s) en bucle mientras el reloj corre;
  3. barras de GOL (las de la página, como antes).
  Escudos y nombres cortos: `goles_obs()` del VPS pedido desde la propia página (los mismos datos que usa OBS); si no
  responde o es otro partido (p. ej. Simulación), los del Director. Goles y reloj: la misma configuración de antes
  (`configMarcador`, con el ajuste manual del reloj si lo hay).
- `apps/lanzador/marcador-estado.mjs` (nuevo, sin dependencias): estado del marcador en un segundo del video. Lo usan el
  quemado y la vista previa, así lo que se ve al editar es lo que sale. `marcador-nativo.mjs` reusa su reloj.
- Caché como antes: `<partido>/.cerritos/marcador/<video>-<firma>-kick.mp4` (el sufijo `-kick` evita reusar quemados del
  marcador viejo). Sin Chrome/Edge o sin conexión: marcador nativo de respaldo (`-nativo.mp4`) y aviso en la compilación.
- Se usa en el editor (casilla «Marcador en la imagen», activa por defecto) y en la fuente «iPhone + marcador»
  (`partido-completo.mjs`).
- **Videos de OBS**: no se les agrega otro marcador. Se reconocen por el índice `.cerritos/obs-grabacion.json` del partido
  o por el nombre por defecto de OBS (`2026-11-08 10-15-30.mp4`); la vista previa lo indica.
- **Vista previa del editor**: un iframe con la misma página (servida por la app en
  `/partido-completo/linea/gol-obs.html`, copia del sitio con `<base>` al sitio; si no hay conexión usa
  `tareas/diseno_ligacerritos/gol-obs.html`), escalado y calzado sobre el área del video.
- Arreglos de paso (bugs que impedían compilar con marcador):
  - el video quemado puede durar unos cuadros menos (iPhone VFR) → «Recorte fuera de la parte»: ahora el corte se limita
    a la duración del quemado;
  - con marcador, las animaciones se normalizaban al formato del ORIGINAL (HEVC) y no al del video quemado (H.264) →
    «Las partes tienen formatos distintos»: ahora se toma el formato del video tal como se une;
  - el gol del 2T salía sin barra (se mezclaba `largo_1t`=1400 del VPS con los 23 min de la página).

## 2. Animación de ENTRETIEMPO (resumen del 1T)
- `apps/lanzador/animacion-resumen.mjs` (nuevo): animación de 8 s generada **por partido con los datos reales**: logo de
  **LIGA CERRITOS** (`animaciones/logo-liga-cerritos.png`, bajado de `ligacerritos.cl/icon-512.png`; NO el de Cerritos
  Pro), «ENTRETIEMPO · Resumen del 1er tiempo · Jornada N», marcador del 1T con escudos y nombres cortos, goles con autor,
  minuto (23+1' como en Kick) y asistencia, tarjetas del 1T y, si hay datos del bot, posesión / remates / pases completos /
  recuperaciones. Estilo de `inicio.mp4` y las transiciones: fondo oscuro que entra y sale desde negro, ámbar #F7B618,
  letras del sitio. Se dibuja en HTML con Chrome/Edge cuadro a cuadro (30 c/s) y se codifica con ffmpeg (~25 s).
- El editor la usa sola: «Pegar animación de entretiempo» (además la genera en segundo plano para verla en la vista previa)
  y el flujo automático (la línea armada sola ya trae la pieza «Entretiempo»). Reemplaza a la placa de 4 s y manda sobre
  `entretiempo.*` de la carpeta. Se guarda en `<partido>/.cerritos/animaciones/entretiempo-<firma>.mp4`.
- Si falla (sin Chrome/Edge): placa oficial de gol-obs.html; si tampoco, placa con el logo de **Liga Cerritos** (ya no el
  de Cerritos Pro) y ENTRETIEMPO.

## 3. Animación FINAL (resumen del partido)
- Misma animación en modo final: «FINAL DEL PARTIDO», resultado oficial, goles y asistencias de los dos tiempos, autogoles,
  tarjetas, **figura del partido** (MVP puesto 1 de la planilla) y estadísticas del bot si hay.
- Va **justo antes de la animación final del logo** (`final.mp4`, que se mantiene). La pone sola `compilarLinea` en toda
  compilación del partido (editor y flujo automático), como pieza «Resumen del partido (estadísticas)».
- Estadísticas del bot (opcionales): `estadisticas.json` (final) y `estadisticas-1T.json` (entretiempo) del bot
  (`pipeline/eventos`) en la carpeta del partido, o en `.cerritos/`, `camara_fija/` o `analisis/`. equipo1 = local salvo
  que el archivo traiga `"equipos"` con el lado.

## 4. Cómo se usa
1. YouTube → Cargar partido → «Editar el partido»: importar los MOV del iPhone. «Marcador en la imagen» viene marcado.
2. La vista previa muestra el marcador de Kick sobre el video (si el reloj sale corrido: «Ajustar reloj aquí»).
3. «Pegar animación de entretiempo» (E) entre el 1T y el 2T. La animación final del resumen se agrega sola al compilar.
4. «Compilar video». Requiere Chrome o Edge instalado e internet (como OBS) para la página y los escudos.
Reiniciar la app Director para que tome los módulos nuevos (no se reinició la que estaba abierta).

## 5. Pruebas hechas (de verdad, sin subir nada)
- `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` → **206/206 OK** (309 s).
  Nuevo: `apps/lanzador/marcador-resumen.test.mjs` (estado del marcador, tramos, latido, contenido del resumen,
  estadísticas, orden de compilación con las animaciones).
- `node apps/lanzador/probar-marcador-html.mjs <video> <carpeta>`: quema el marcador en 50 s de un video real del iPhone
  con el partido real 824 (Don Héctor FC vs Unión la Villa) y compara contra gol-obs.html renderizado por su cuenta
  (`window.cuadro` de la página) sobre el mismo cuadro. PSNR del marcador 35,5–38,8 dB en 7 momentos (la diferencia es
  sólo la compresión del video; el diseño, letras, escudos, posición y textos son idénticos).
- `node apps/lanzador/probar-marcador-resumen.mjs <video> <trabajo> <capturas> [estadisticas.json]`: `EditorLinea.compilar`
  real con dos partes del iPhone (1T y 2T) del 824 → video de 78 s:
  `Animación inicial @0 | 1T con marcador @3,4 | Entretiempo (resumen 1T) @33,4 | 2T con marcador @41,4 |
  Resumen del partido (estadísticas) @66,5 | Animación final (final.mp4) @74,5`, sin avisos.
- `node apps/lanzador/probar-vista-marcador.mjs <video h264> <png>` contra una instancia aislada 8199 en Simulación:
  captura la vista previa del editor con el marcador encima.

## 6. Capturas (todas en `tareas/capturas/marcador_y_animaciones/`; pasadas a JPG para no pesar en git, los `informe.json` las nombran .png)
- `00-orden-del-video.jpg`: una imagen de cada pieza, en orden (inicio, 1T, entretiempo, 2T, resumen final, final.mp4).
- `01-1T-marcador-corriendo.jpg`, `02-1T-gol-destello.jpg`, `03-1T-barra-gol.jpg`: marcador quemado (1T).
- `04-entretiempo-entrada.jpg`, `05-entretiempo-resumen-1T.jpg`: animación de entretiempo (logo Liga Cerritos).
- `06-2T-marcador.jpg`, `07-2T-gol-destello-y-barra.jpg`: marcador quemado (2T, destello GOL + barra de gol).
- `08-final-resumen-partido.jpg`: animación final con el resumen y estadísticas; `09-final-mp4-logo.jpg`: final.mp4 después.
- `10-vista-previa-editor.jpg`: vista previa del editor (página real de Kick sobre el video, Simulación «Cuervos vs 3 Leches»).
- `comparacion_kick/comparar-*.jpg`: arriba el video quemado, abajo la página gol-obs.html sola sobre el mismo cuadro
  (marcador arriba a la izquierda y barra de gol), en antes del saque, corriendo, destello GOL, barra, PAUSA, VAR y después;
  `comparacion_kick/informe.json` con el PSNR de cada una.
- `informe.json`: marcas del video compilado y rutas de las animaciones generadas.

## 7. Pendientes / ojo
- Necesita Chrome/Edge e internet (la página y los escudos vienen de ligacerritos.cl, igual que en OBS). Sin eso usa los
  respaldos y lo avisa en la compilación.
- Tiempo: render del marcador ≈ 0,1 s por estado (un video de 25 min ≈ 1.500 estados ≈ 2,5 min) + ~12 s por gol para la
  barra; la codificación cuesta lo mismo que antes. Animaciones de resumen ≈ 25 s cada una (se reusan si no cambian).
- El latido del punto rojo arranca en una fase cualquiera (en OBS también depende de cuándo cargó la página).
- En el entretiempo/final OBS muestra pantallas grandes; en el video esos tramos normalmente se cortan. Si quedan, el
  marcador chico muestra «ENTRETIEMPO»/«FINAL» como hasta ahora.
- Estadísticas del bot: a la hora del entretiempo normalmente no existen (el bot corre después); se muestran sólo si está
  el archivo. No se probó con una sesión real del VPS ni con la app reiniciada en la cabina.
- `probar-fase-b.mjs` / la simulación en vivo ahora generan las animaciones de verdad (Chrome), por eso tardan ~1 min más.
