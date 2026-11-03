# Entrega Director — TAREA_GPT_DIRECTOR_5

## Octava pasada (Claude) — 02-11-2026 — puntos 5, 6, 7 y 8 de TAREA_GPT_DIRECTOR_7

Punto de partida: GPT dejó la octava pasada casi completa pero sin entregar (se le acabó el cupo): importación por bloques con
nombres del fixture, editor de recorte para partes, pestañas YouTube/Highlight, calidad máxima y exportaciones desde el original.
Claude la revisó, la probó de punta a punta con los crudos reales de fecha 3 y corrigió lo siguiente. Sin commits; la app del
usuario (8099, D:\futbol-bot) no se tocó; todo en una instancia aislada 8199 `--sin-dispositivos`, en Simulación, sin subir.

### Correcciones de transmisión (graves)
- **VAR y REPETIR JUGADA lentísimos**: GPT pasó `media.codec()` (VAR, repetir jugada, recortes de la biblioteca) a
  `libx264 -preset slow -crf 16` en 2 hilos, también en el Mac (`mac=false` fijo). Medido aquí: **77 s para 10 s de 1080p60**
  (un VAR de 30 s ≈ 4 min) contra **5 s** con ultrafast. Vuelve a ser rápido: Mac `h264_videotoolbox 20 Mbps`,
  Windows `x264 ultrafast CRF 18`. La calidad máxima queda solo para exportaciones.
- **Controles del vivo escondidos en Highlight** (Repetir último gol, diseño de repetición, segundos de clip, espera tras gol,
  repetir goles automáticamente): volvieron al Director, panel **Repetición**. REPETIR JUGADA y último gol siempre actúan sobre
  el partido en vivo aunque Highlight muestre otro partido.
- **Highlight/Instagram fallaban sin el original del iPhone** (el highlight automático del final fallaba siempre, porque los
  videos llegan después): ahora usan el original si está vinculado y, si no, el clip del búfer **con aviso** visible; el
  resultado guarda `fuentes: original|bufer`.

### Correcciones encontradas con los videos reales (IMG_1720/1721/1722: HEVC 1080p 59,99 c/s ~11,7 Mbps, AAC 44,1 kHz)
1. **Desfase audio/video de 1 s** en los recortes por copia: `-ss` con copia deja ~1 s de audio previo y B-frames ocultos por la
   edit list; el demuxer concat ignora edit lists y el video quedaba 1,005 s atrasado. Se descartan esos paquetes (pts<0 y
   ≥ largo, video y audio) y la unión usa la duración exacta de cada tramo. Resultado real: inicio de video 0,023 s vs audio 0.
2. **Corte exacto con cuadros dañados**: el GOP copiado terminaba justo antes de una clave CRA y sus imágenes RASL quedaban sin
   referencia (~3 cuadros dañados). Ahora el tramo copiado incluye esa clave y la cola recomprimida empieza un cuadro después.
3. **Corte exacto dañaba cada GOP en el montaje final** (969 errores «Could not find ref» en 5 min = ~3 cuadros perdidos por
   segundo): `hevc_mp4toannexb` sobre un MP4 hev1 reinsertaba la cabecera de x265 antes de cada clave. El corte exacto HEVC queda
   ahora en `.ts` y el montaje no lo reconvierte. También `r_frame_rate` 120/1 (vaivén de marcas) se rechazaba como formato
   distinto: la compatibilidad compara fps nominal redondeado. El error de formatos ahora dice qué parte y qué difiere.
4. **Recorte por copia rechazado** («no coincide con el intervalo»): cada tramo copiado dura ~5 cuadros más (+0,083 s medido);
   tolerancia de copia máx(0,5 s; 0,25 s por tramo). El mensaje ahora incluye esperado/resultado.
5. **Recorte por copia lentísimo**: escribía cada parte ~5 veces (remux+faststart del MOV, trozos, unión+faststart): >10 min para
   un 1T de 2 GB en este disco. Ahora copia cada tramo leyendo el original directo (sin remux; el remux queda solo para corte
   exacto) y une sin faststart: **46 s** para el 1T (2 tramos). Se descartó el demuxer concat con inpoint/outpoint (agregaba ~1,1 s).
6. **Fotogramas clave**: el escaneo completo tardó 117 s para 23 min y el timeout era 120 s (un tiempo de 45 min fallaba siempre).
   Ahora solo ventanas de ±12 s alrededor de cada corte (`-read_intervals`): 21 s, mismo resultado; si falta una clave en la
   ventana, escaneo completo con 15 min de límite.
7. **Copia de archivos**: fsync + índice en cada bloque de 4 MiB → ~7 MB/s. Importaciones locales: sincroniza cada 64 MiB y al
   terminar (el índice nunca adelanta lo sincronizado; se reanuda desde ahí). La recepción del iPhone mantiene su contrato
   (cada bloque). 1T de 1,94 GB: 259 s → 46 s.
8. **Windows `EPERM`** al renombrar `transferencias.json.tmp` cortó la importación: `guardarJSON` reintenta (EPERM/EACCES/EBUSY).
9. **Resumen final transparente**: `gol-obs.html` con `render=1` no pinta la pantalla FINAL (no existe `cuadroFinal` y la carga en
   vivo está apagada). Se pinta con las funciones de la página (mismo estado final que `cuadroEntretiempo`); si el sitio agrega
   `window.cuadroFinal(t)` se usa esa. **Pedir al VPS** `window.cuadroFinal` para no depender de funciones internas.
10. Fondo de las placas: `-sseof -0.1` no entregaba cuadro con un `.ts`; ahora decodifica los últimos 2 s y queda el último.

### Agregados
- Importar: además de la lista de la jornada (`partidos-hoy`), campo «ID del fixture» para partidos de otra jornada.
- Vista previa final: botones para saltar al inicio de cada pieza (animación, 1T, resumen 1T, 2T, resumen final, animación
  final), con la duración real de cada pieza (`unido.marcas`).
- Pestaña recordada en la URL (`#youtube`, `#highlight`).
- Mac: highlight y Reel con VideoToolbox (motor de medios) a ≥ máx(50 Mbps, original) y `hvc1`; Windows sigue x265/x264 CRF 16
  slow. Partes, animaciones y placas del partido siguen en software (pocos segundos).

### Prueba real de punta a punta (sin subir)
`node apps/lanzador/probar-importar8.mjs "<...\cerritosleague\edicion 9\fecha 3>"` contra la instancia 8199:
- Fixture elegido de la lista (Simulación: Cuervos vs 3 Leches), fecha 2026-11-01. Importados y renombrados:
  IMG_1720.MOV → `2026-11-01 Cuervos vs 3 Leches - 1T.mp4`, IMG_1721.MOV → `... - 2T.mp4`, IMG_1722.MOV → `... - 2T (2).mp4`
  (SHA-256 verificado; carpeta `partido/iPhone importado/`).
- Recortes: 1T 30 s → fin−20 s quitando 600–660 s (copia; efectivo 28,94–600,26 + 660,00–1372,21 por claves), 2T desde 10 s
  (copia), 2T (2) 5,3 s → fin−3,7 s con **corte exacto** (1,0 s recomprimido en bordes).
- Montaje: animación inicio 0:00 (3,4 s) · 1T 0:03 (21:23) · resumen 1T 21:26 (5 s) · 2T 21:31 (9:36) · 2T (2) 31:07 (5:03) ·
  resumen final 36:11 (5 s) · animación final 36:16 (3,4 s). Total 2180,08 s, 3,23 GB, **método copia**.
- Calidad: originales HEVC 1920×1080 59,99 c/s 11,69 / 11,70 / 11,69 Mbps → exportado HEVC 1920×1080 59,99 c/s 11,63 Mbps
  (partido sin recomprimir; animaciones/placas convertidas a HEVC 60 c/s AAC 44,1 kHz estéreo como el original).
- Decodificación continua sin errores en todas las uniones (0 «Could not find ref»); video/audio 2180,04/2180,08 s.
- Tiempo de unión en este PC (disco mecánico compartido con otros procesos): ~12 min. En el SSD del Mac debería ser mucho menos.
- Informe: `tareas/VALIDACION_DIRECTOR8_CLAUDE_REAL.json`. Cuadros del montaje: `tareas/capturas/claude8-montaje-real.jpg`.
  Capturas de las pestañas: `tareas/capturas/claude8-director.png`, `claude8-youtube.png`, `claude8-highlight.png`
  (`node apps/lanzador/capturas8.mjs http://127.0.0.1:8199`).

### Tests
`node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` → **136/136 pasan** (128 al recibir el trabajo de
GPT; nuevos de Claude en `director8.test.mjs`: codec del vivo vs exportación, marcas de la vista previa, separación
Director/Highlight, sincronización por lotes + reintento de rename, ventanas de fotogramas clave, recorte por copia sin remux con
validación de duración, fps nominal, `.ts` del corte exacto; ajustados: respaldo del búfer y reanudación de la importación).

### Pendientes
- Probar en el Mac (VideoToolbox de exportación, HEVC en el navegador del Director para el editor/vista previa, tiempos con SSD).
- Pedir al VPS `window.cuadroFinal(t)` en gol-obs.html (hoy se pinta con funciones internas de la página).
- Instagram en HEVC: subir desde la web de Instagram podría preferir H.264; probar con un Reel real.
- Highlights/Reel con originales reales no se probaron de punta a punta (no hay jugadas guardadas de fecha 3); los tests cubren
  el armado y el respaldo del búfer.
- TAREA_GPT_DIRECTOR_9 (marcador quemado, grabación de OBS como fuente principal) no se tocó.

## Director 7 — 02-11-2026 — Planilla visual

Esta sección reemplaza las limitaciones y comportamientos de Director 6 indicados más abajo. Trabajo en `director-app`, sin commits, sin cambios en `pipeline/`, sin ejecutar modelos/GPU y sin cerrar la app en 8099. Se conservaron la URL de producción de `liga.mjs` y los cambios previos del usuario en la tarea y su lanzador.

**D y E se hicieron primero.** Repetición usa la fuente física de la cámara al aire, mantiene activos los navegadores de OBS fuera de su escena y restablece alineación, recorte, rotación y límites. El elemento grande queda debajo del pequeño en ambos diseños. A: repetición grande/vivo pequeño; B: vivo grande/repetición pequeña. Se desactivan fuentes antiguas y se restaura la escena al salir. Pruebas con OBS simulado verifican transforms y orden de capas. `node apps/lanzador/probar-obs7.mjs horizontal.mp4 vertical.mp4` deja cuatro capturas reales con `GetSourceScreenshot` cuando OBS está conectado; aquí no hay servidor en 4455 y no se afirma haber comprobado el vivo físico.

Las tarjetas se unen por ID/puerto, nunca por posición. La cámara sin imagen dice SIN CÁMARA y no permite Al aire ni su atajo; el servidor también rechaza el corte. **Asignar cámaras** muestra imagen, UDID y puerto, permite nombre, escena, fuente y cámara de seguimiento. Guarda en `apps/lanzador/.local/camaras.json`; al reconectar conserva la asignación aunque cambie el orden USB. La configuración del director se genera en `.local/director-camaras.json`, sin modificar `main.mjs` ni `config.dos.json`. Crea escenas/fuentes si faltan y desactiva otras fuentes de cámara antiguas en una escena reasignada. Soporta N cámaras, con cuatro UDID probados. Cada cámara añade receptor y buffer propios.

**Planilla visual:** cabecera negra; título dentro del panel; reloj centrado con borde y tiempo grande; chips de VAR en una fila, sin partir sus textos; grupo segmentado Iniciar/Pausar/Entretiempo/Finalizar; marcador blanco cursivo con números grandes. Sesión, modo y partido quedan bajo ⚙. El botón secundario ↗ Ventana abre la misma planilla aparte. El restablecimiento PRUEBA APP sólo aparece en modo real; simulación tiene Reiniciar simulación dentro de ajustes. La zona Alineación y goles es clara, con dorsal, nombre, chip negro de goles, tarjetas e insignias. Los botones de gol/autogol desconocido tienen ancho completo y borde discreto. Se conservaron asistencia, alineación, arqueros, jugadas y MVP.

Se reemplazó `@scope` por prefijos CSS ordinarios y se corrigieron selectores rotos `modal-…-:scope`, para que los estilos del admin no dependan de ese soporte del navegador. La adaptación final está en `planilla-visual.css`.

| Ancho del panel | Composición |
|---|---|
| 380 px | Pestañas Cuervos / 3 Leches; una lista compacta visible. Cuatro botones del reloj en una fila. |
| 440 px | Mismas pestañas, más espacio para nombres y controles. |
| 600 px | Dos equipos en columnas simultáneas; filas compactas. |
| Ventana aparte | Misma vista; cambia por el ancho de su contenedor. |

**Evidencia visual alternativa autorizada por la tarea:** [comparación HTML](capturas/director7-comparacion.html), con la captura real del admin y tres paneles de 380/440/600 px. [Vista HTML](capturas/director7-planilla.html) usa el HTML/CSS de la app y el render de `planilla-vista.mjs`, con jugadores, gol y tarjeta simulados. Se regenera con `node apps/lanzador/planilla-qa7.mjs`. No es una captura ni prueba de igualdad visual: computer-use informó que no están disponibles el pipe nativo ni el host de navegadores. Se requiere revisión visual final en un navegador habilitado.

## Director 7 — Video completo, resúmenes e Instagram

Comprobación HTTP adicional en 8319: planilla, CSS sin `@scope`, módulos de cámaras, login simulado, listado de asignaciones y rechazo de cortes en modo sin dispositivos. Instancia cerrada; 8099 intacto. La revisión automática rechazó borrar las tres carpetas temporales `tareas/capturas/puente7-*` con «blocked by policy»; se conservaron sus registros de prueba.

Orden implementado: `[inicio.*] + 1T + resumen 1T + 2T + resumen final + [final.*]`. Carpeta predeterminada `apps/lanzador/animaciones/`; configurable en Partido completo o `CERRITOS_ANIMACIONES`. Admite formatos de FFmpeg con/sin audio; si faltan animaciones sigue uniendo. Las animaciones se normalizan al formato del partido, agregando silencio cuando hace falta; los tiempos H.264 compatibles se copian. Si no son compatibles, se conserva el camino de normalización completa de Director 6. Se valida la duración final y se mantienen los originales.

Resúmenes de 5 s por defecto, configurables 0–30 s por fixture: página oficial `gol-obs.html?fixture=ID&ver=entretiempo|final&render=1`, viewport 1280×720, escala 1.5, fuente transparente a 1920×1080. Entretiempo invoca `cuadroEntretiempo(1)` para capturar su placa desplegada. Se superponen al último cuadro del tiempo, desenfocado y oscurecido. Si Chrome o la página fallan, el trabajo muestra el error para reintentar; no publica un partido que omitió silenciosamente las placas. Valor 0 permite omitirlas explícitamente.

El cierre del 1T y del partido deja grabar 5 s antes de detener, configurable en Partido completo o `CERRITOS_CIERRE_SEG`; 0 recupera la pausa inmediata anterior. El 2T vuelve a grabar. No arranca una grabación detenida sólo para cerrar. Al subir el partido se llama `POST /api/app/partido/youtube {fixture_id,youtube_id,titulo}` con la sesión de la liga. Registro idempotente separado de la subida: si falla, reintenta sin volver a subir el mismo archivo.

Los highlights **ya no se suben a YouTube**. Se exportan como Reel 1080×1920 o cuadrado 1080×1080, máximo 90 s, a `Instagram Reel.mp4` / `Instagram Cuadrado.mp4` en la carpeta del partido. Botones Exportar para Instagram y Abrir carpeta; al finalizar se prepara el Reel automáticamente. Respeta orden, cámara(s), recortes y lenta de los clips incluidos; rótulos divididos en líneas y alejados del borde inferior. Se bloquean ediciones durante la exportación y se avisa si cambia la revisión después.

El recorte usa las posiciones normalizadas de pelota ya disponibles en el director y las guarda por clip/cámara en `.cerritos/pelota.json`; interpola el centro sin salir de los límites de la imagen. Se limita el historial en memoria a 130 s/650 puntos por cámara. No ejecuta detección adicional. También acepta ese archivo si ya existe. Sin posiciones válidas usa el centro. La captura de posiciones depende de que el director haya entregado detecciones durante la jugada. No se implementó publicación automática en Instagram; queda fuera de alcance por requerir cuenta Business y app de Meta.

**Pruebas:** 111/111 `node:test` del lanzador; 59 comprobaciones de `apps/gimbal-director/live`. Incluyen un solo receptor, cuatro UDID/reinicio/orden inverso, cámara sin imagen, capas A/B, cierre de 5 s/0 s, POST YouTube exacto contra fetch simulado, render CDP simulado de ambas placas, detecciones existentes y recorte a 90 s. Informe: `tareas/director7-tests.txt`.

**FFmpeg real en CPU:** `powershell -ExecutionPolicy Bypass -File apps/lanzador/probar-director7.ps1`. Usa las funciones de producción con un puente PowerShell porque `spawn` desde Node devuelve EPERM en este entorno. Animaciones sintéticas vertical/horizontal, 24/25 fps, con/sin audio; dos tiempos H.264+AAC 320×180/30 fps y dos placas sintéticas de 0.2 s. Resultado: seis partes, unión por copia, **2.075667 s** para 2 s nominales (padding AAC); sin animaciones **0.821333 s**. Decodificación completa comprobada. Reel **1080×1920/0.4 s** y cuadrado **1080×1080/0.4 s** comprobados con ffprobe. Archivos y [resultado JSON](capturas/director7-media/resultado.json). Las placas oficiales se verificaron por contrato CDP simulado; no se afirma haber renderizado la web real aquí.

**Costo por cámara:** falta medir el M1 de 8 GB porque no está conectado a este entorno. No se inventaron cifras ni un máximo de cámaras soportable. Se dejó `sh apps/lanzador/medir-camaras-mac.sh N 60 > costo-N.csv` para repetir con N=1,2,4; separa CPU/RSS de receptores, buffers, navegador y director. Comparar deltas de 1→2 y 2→4 con las mismas vistas y modelo; cerrar otras ventanas de Chrome/Edge para que el total del navegador sea atribuible a la cabina. No equivale a una medición ya hecha.

**Pendiente de hardware/servicios:** comprobar el vivo pequeño en OBS real y reconexión de los iPhones; medir Mac; render web real de placas; OAuth/subida real y puente Swift/receptor de transferencia de Director 6. No se hicieron publicaciones ni escrituras a la liga. El grafo local se actualizó sin LLM: 3400 nodos/7308 aristas en la primera actualización; avisó extracción parcial de dos archivos ajenos (`constants.d.ts` y `plugin.cpp`) y 66 archivos sin símbolos.

---

02-11-2026. Worktree `D:\futbol-bot-director`, rama `director-app`. **Sin commits.** No se modificó `pipeline/`, no se iniciaron detectores ni trabajos de GPU y no se cerró la instancia 8099. Las instancias propias de medición y prueba HTTP usaron 8199, sin dispositivos, y se cerraron al terminar.

## Resultado y límite principal

Se implementaron cámaras múltiples para jugadas/repeticiones/highlight, controles de cabina, recuperación y avisos, ayuda, demo aislada y optimizaciones de dibujo. Pasan **76/76 pruebas node:test** (las 66 anteriores más 10 nuevas) y las **21 comprobaciones de live**.

**La tarea no está completamente cerrada:** no fue posible generar capturas nuevas del Director ni medir CPU del navegador en este entorno. Tampoco hay acceso a un Mac M1 de 8 GB o a un Mac lento para medirlos. No se afirma revisión visual terminada ni rendimiento medido en Mac.

## 1. Capturas y diseño

- `apps/lanzador/capturas.mjs` recorre login, principal, planilla, pregunta VAR, reproductor, decisiones y resolución mantiene/pierde, jugadas, editor, al aire A/B, highlight, ajustes y ayuda, en 1280×800 y 1920×1080.
- Usa Chromium real mediante Puppeteer, guarda PNG, informe de desbordes/errores y galería. También intenta capturar el sitio público y las referencias HTML locales. El recorrido visual está escrito pero no pudo ejecutarse; debe verificarse en un entorno con navegador disponible.
- Ajustes CSS: cuatro acciones principales con espacio y atajo, botones Al aire de 52 px, diálogo VAR flexible para reservar espacio al video y decisiones, ajuste de cabecera, avisos persistentes y selector de ángulos por tarjeta.
- Se revisaron las fuentes/estilos locales y una captura de referencia administrativa disponible en `tareas/capturas_admin/`. Esa captura no fue generada por esta tarea y no acredita revisión del Director.
- **PNG nuevos del Director generados: 0.** `tareas/capturas/informe.json` registra el intento fallido; `index.html` queda sin imágenes. No se inventaron capturas.

Bloqueos comprobados: npm primero estaba en modo only-if-cached; con instalación normal, Puppeteer falla por `ECONNREFUSED 127.0.0.1:9`. Playwright ya disponible tampoco pudo iniciar Edge: `spawn EPERM`. Edge invocado directamente terminó por acceso denegado en sus canales internos. El navegador conectado informa `The browser access host is unavailable`; captura nativa: `Computer Use native pipe is unavailable`. La web pública tampoco fue accesible con la herramienta web.

## 2. Cabina y ayuda

- GRABAR G / PAUSAR P, VAR V y REPETIR JUGADA R grandes, con atajo visible. El estado de grabación confirmado conserva su rojo pulsante; VAR activo tiene estado accesible y resaltado.
- AL AIRE 1–9 tiene botón grande y estado de cámara emitida. Se bloquea sin OBS, durante VAR y cuando no aplica. Los controles de grabación respetan cámaras conectadas y estado confirmado.
- Se bloquean órdenes ante caída del control local. Los errores de conexión se muestran en un aviso persistente, además del detalle del fallo.
- Finalizar partido pide confirmación. Se conservan las confirmaciones de borrado y salida.
- Ayuda con `?`, navegación de teclado y guía de operador reescrita en `apps/lanzador/USO.md`.

## 3. Segunda cámara

- Jugadas y goles conservan todos los ángulos recibidos y la cámara al aire como principal. Si la principal era el respaldo de OBS, conserva esa prioridad.
- Selector persistente por clip: principal, cámara concreta o Ambas. Con dos iPhones y respaldo OBS, Ambas usa los dos iPhones seguidos.
- La selección se usa en Ver clip, Al aire y highlight. Las fuentes se alinean por el final; el intervalo recortado del principal se traslada a los otros ángulos. Los originales se conservan.
- Preparación común con resolución/fps compatibles y concatenación. Limpia los auxiliares de ambas cámaras, incluso si falla la preparación.
- Demo con vistas A/B para practicar sin OBS; sus ángulos comparten una fuente sintética.

FFmpeg real CPU, `probar-angulos.ps1`: fuentes de 25/60 fps, ambas de 3 s; intervalo común 0,5–2 s, 1,5 s por ángulo. Salida **1920×1080, 60 fps, 2,983333 s**, para 3 s pedidos. Evidencia: `tareas/VALIDACION_ANGULOS_DIRECTOR5.json`.

## 4. Fallos y conservación

- Reconexión MJPEG corregida: desconectar limpia la URL guardada y permite abrir el mismo flujo cuando vuelve. SSE mantiene reconexión nativa.
- iPhone que vuelve recibe la grabación deseada sin reenviar órdenes al que ya estaba grabando. Probado con un cable simulado fuera/dentro.
- OBS informa error de reproducción, conserva el clip y reintenta tres veces la restauración de escena ante una caída breve. Conserva la escena pendiente si hay otro intento de emisión.
- Se evita encolar dos emisiones simultáneas del mismo clip. VAR mantiene prioridad.
- Internet: se conserva la grabación y el último partido conocido; las anotaciones fallidas requieren reintento del operador para no duplicarlas.
- Índice: escritura temporal sincronizada con `fsync`, seguida de reemplazo. Selección de cámara, archivos y metadatos se reabren tras reconstruir la biblioteca.
- Pruebas simulan caídas de cámara, OBS, control y liga; error de preparación; reinicio de biblioteca y conservación de archivos.

Límite: un video que nunca llegó al PC o una captura pendiente que se interrumpe al apagar la app no queda garantizado por el búfer. Las pruebas con iPhones/OBS físicos y cortes prolongados siguen pendientes.

## 5. Rendimiento

- Demo: anima la superposición a 4 Hz; eliminada la reconstrucción de controles de cámara a 10 Hz.
- Canvas: compara geometría/metadatos y no redibuja si no cambian. Solo redimensiona el lienzo cuando cambia su tamaño. No dibuja con la pestaña oculta.
- Consultas sin solapamiento de estado cada 1,5 s, 5 s con pestaña oculta. Biblioteca cada 2,5 s y planilla cada 4 s, suspendidas cuando la pestaña está oculta. Planteles y eventos no se reconstruyen sin cambios. No hay un temporizador de 16 ms.
- `medir-cpu.mjs` mide cinco minutos: Node, tareas del renderizador y procesos de Chromium; `--lento` limita la CPU del renderizador 6×. No equivale a medir un Mac concreto.
- Medición realmente ejecutada: **300,010 s**, servidor Windows/Node 22 con consultas HTTP sintéticas; **0,573 % de un núcleo**, RSS **59,2–68,2 MB**, estabilizada cerca de 68 MB al final. Evidencia: `tareas/MEDICION_CPU_DIRECTOR5_NODE.json`.
- CPU del navegador, Mac M1 8 GB y Mac lento: **no medidos**, por los bloqueos descritos. El resultado de Node no representa todo el sistema de cámaras o un partido con video.

## Verificaciones finales

- 76/76 casos node:test, con log en `tareas/pruebas-director5.txt`. Se amplió el chequeo de referencias de interfaz para incluir la biblioteca dinámica y el doble de DOM del reproductor para eventos nativos y avisos de error.
- 21/21 comprobaciones live.
- HTTP real en 8199: HTML, siete módulos nuevos/existentes con MIME correcto, estado/errorLiga, video demo con Range 206 de 100 bytes y bloqueo 409 de órdenes de hardware. Se cerró solo esa instancia.
- Highlight real CPU: **1920×1080, 60 fps, 8,183333 s**, con recorte y lenta. Sigue pasando `probar-media.ps1`.
- Dos cámaras reales sintéticas: resultado indicado arriba.
- Graphify actualizado por la regla del proyecto: 3080 nodos y 6520 aristas en la actualización final. Su extractor avisó de dos archivos ajenos parcialmente interpretados y tuvo que trabajar secuencialmente por permisos. No se modificaron esas fuentes.

## Cómo repetir lo pendiente

```powershell
node apps/lanzador/cerritos.mjs --sin-dispositivos --puerto 8199
# Otra terminal; requiere acceso a npm y permiso para iniciar Chromium:
npm install --prefix apps/lanzador/qa
node apps/lanzador/capturas.mjs
# Mirar las imágenes, corregir y repetir. Después cerrar la instancia de prueba.

# Puerto libre: la medición inicia su propio servidor aislado.
node apps/lanzador/medir-cpu.mjs --puerto 8199
node apps/lanzador/medir-cpu.mjs --puerto 8199 --lento
node apps/lanzador/medir-cpu.mjs --puerto 8199 --solo-node
node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs
npm test --prefix apps/gimbal-director/live
powershell -NoProfile -File apps/lanzador/probar-angulos.ps1
powershell -NoProfile -File apps/lanzador/probar-media.ps1
```

Pendientes: ejecutar y corregir el recorrido de capturas con navegador real; medir navegador y ambos Mac durante cinco minutos; comprobar controles nativos en macOS; iPhones/OBS físicos y Google/admin real. No se hicieron escrituras externas.

La revisión automática rechazó la limpieza recursiva de la caché temporal de QA. Se dejó en `.cache/`, ignorada por git; el archivo auxiliar de prueba se retiró mediante una edición puntual. No se pidieron permisos ni se cambió la configuración de seguridad.

## Entrega nueva — TAREA_GPT_DIRECTOR_6 (02-11-2026)

Rama `director-app`, worktree `D:\futbol-bot-director`, **sin commits**. Se conservaron los cambios previos de Director 5. No se modificó `pipeline/`, no se usó GPU y no se cerró la instancia del operador en 8099. Pruebas HTTP sólo en 8199, sin dispositivos y con biblioteca propia bajo `.prueba-director6/`.

**Estado honesto:** la implementación del lado Director está hecha y probada con dobles y medios sintéticos. La tarea completa todavía requiere validar la igualdad visual con Chromium habilitado, integrar el puente físico del otro agente y probar Mac/iPhone/Google reales. Los bloqueos de navegador y mediciones Mac pendientes de Director 5 continúan; no se los considera resueltos por pruebas de backend.

### A. Entretiempo

- `Partido` pausa desde la primera respuesta de entretiempo, sin la demora antigua de cinco segundos. `Grabacion` cambia a automático al entrar al entretiempo y al iniciar 2T; no borra una pausa manual por simplemente pausar el reloj.
- Limpia las órdenes individuales al cambiar de tiempo y usa el mismo envío `/detener` y confirmación que Pausar. El botón/estado muestra **PAUSADO - ENTRETIEMPO** y 2T vuelve a `/grabar`.
- `cronometro.mjs` alimenta el mismo flujo con sesión mock o `GET /api/en-vivo/timer?fixture_id=N`. Tests incluyen HTTP de loopback y confirmaciones simuladas del receptor. Smoke del servidor real aislado verificó el motivo y la orden deseada de pausa.
- Antes de grabar se envía contexto de fixture/periodo/cámara al puente propuesto. Entretiempo/finalizado marcan el cierre de periodo, incluso si un VAR ya había pausado esa cámara. Un receptor antiguo puede responder 404: se avisa y la grabación sigue funcionando.

### B. Planilla admin

- `planilla-sitio.css` copia el bloque admin del HTML descargado y la paleta/estados de controles de estilos-comunes.css, limitados con `@scope` a la planilla. `planilla-panel.css` adapta el ancho sin cambiar la cabina. Tipografías oficiales locales ya existentes. Se quitaron las reglas de la planilla antigua que interferían con las clases nuevas.
- Cabecera negra/amarilla, reloj, VAR/corrección, marcador, estado; Alineación y goles en columnas; modal de asistencia con Sin asistencia; tarjetas/restas/insignias por jugador; jugadas plegables/editables en mock; arqueros y podio de tres puestos.
- Alineación abre **¿Quién jugó este partido?**, con camiseta 58×34, foco al marcar sin número y Enter para guardar. No permite desmarcar jugadores con goles/tarjetas. La recomendación MVP usa los pesos del sitio (+1,5 gol, +1 asistencia, −0,5 autogol/amarilla, −3 roja, absorción de doble amarilla).
- Disponible al costado de las cámaras y en ventana separada `/?planilla=1`. La ventana separada usa ancho completo y scroll de página.
- **Dependencias VPS pendientes:** faltan endpoints para alineación, numero_camiseta, turnos de arquero, marcador/estado administrativo y corrección libre de VAR. Se guardan sólo en `.local/planilla-extras.json` y la pantalla lo avisa expresamente. Goles, tarjetas, reloj y los tres MVP usan la API remota existente. Edición de minuto/autogol de un gol existente sólo en mock, con aviso del endpoint faltante en real. No se inventaron rutas remotas.
- Se inspeccionaron las capturas admin del usuario (824 escritorio y asistencia, más la captura app suministrada). **No se afirma igualdad visual final.** La trama de fondo del sitio no estaba descargada: se conserva fondo claro y cabecera negra locales.

### Capturas y límite de entorno

`capturas6.mjs` prepara una referencia local del HTML actual con ES_ADMIN=true, vista pública, cabina, planilla completa, alineación, asistencia, tarjetas y MVP, en 1280×800 y 1920×1080. La referencia bloquea métodos de escritura incluso si se abre su HTML por separado. Genera informe y comparación lado a lado en `tareas/capturas/director6-comparacion.html`.

Intentos reales de esta tarea: navegador conectado sin host/pipe; npm/Puppeteer devuelve ECONNREFUSED 127.0.0.1:9; Edge headless directo termina por acceso denegado en crashpad/mojo. No se cambiaron permisos ni protecciones. Resultado: **0 capturas nuevas**, registrado en `director6-informe.json`. La comparación conserva la referencia admin real del usuario y explica que falta la captura de la app. El recorrido de referencia/modal aún debe ejecutarse y ajustarse en un entorno habilitado.

### C. Autor desconocido diferido

Gol sin jugador por lado, contador de 180 s en mock y lectura de `autor_pendiente_hasta` del VPS. Completar autor/asistencia llama exactamente `PATCH /api/app/gol/{id} {jugador, asistencia}`; se respeta el 409 si ya tiene autor. Al completar, cambia metadatos, nombre del archivo y rótulo del clip. También funciona si la captura estaba esperando: se aplica antes y después de extraer. No encola otra repetición.

Durante el trabajo se recibió actualización en `API_LIGA_VPS.md`: migración aplicada y planilla/timer habilitados en producción. Se conservaron los ajustes de BASE/BASE_COLA recibidos; el timer por defecto también apunta a producción. La cola de análisis sigue en el sitio de prueba. Todo se probó con transportes falsos; **no hubo escrituras reales**.

### Recepción, unión, YouTube y automatización

- `transferencias.mjs`: bloques de hasta 4 MiB, serialización, ACK después de fsync, repetición idempotente, offset persistido, comprobación SHA-256 en flujo y tamaño antes de confirmar copiado. Corrupción reinicia desde 0 sin confirmar al teléfono. Los nombres remotos no forman rutas. Archivos en `<partido>/partido/<id>.mp4`; metadatos conservan nombres originales, cámara, periodo y segmento.
- Protocolo propuesto para `vivo-mac`: `apps/iphone-obs/protocol/TRANSFERENCIA.md`. `recibirDeReceptor` usa `/grabaciones`, Range 206 y `/copiado` sobre el HTTP local del mismo receptor USB. Contexto `/contexto`; segmentos explícitos necesitan `ultimo_del_periodo:true` en el último, para no unir antes de tiempo. **Swift y Python del otro agente no se modificaron; falta implementar y acordar físicamente este contrato allí.**
- `partido-media.mjs`: exige tiempos completos de una misma cámara y cronómetro finalizado. Sondea parámetros/extradata/audio; concat demuxer con `-c copy` si coinciden. Si difieren, normaliza video y audio, VideoToolbox en Mac / CPU en Windows, y concatena. Verifica duración, usa salida temporal y conserva originales. No se agregaron placas opcionales al partido completo.
- `youtube.mjs`: OAuth instalado con loopback, PKCE S256, state aleatorio de un uso, refresh serializado, archivos locales ignorados. Access token sólo en memoria. Cliente `installed` en `.local/youtube-client.json`; renovación en `.local/youtube-token.json` con modo 0600 donde el sistema lo aplica. No se sirven secretos por HTTP.
- Subida reanudable con progreso, sesión/offset persistidos, ACK 308, consulta al retomar, renovación 401 y espera creciente para fallos transitorios. No sigue redirecciones con credenciales; valida el host de la sesión. Título equipos/etapa/edición y descripción desde planilla, privacidad inicial No listado. Playlist y highlight opcionales; el highlight debe estar listo y actualizado. Un video ya confirmado no se duplica al reiniciar.
- Panel con **Recibir videos / Unir partido / Subir a YouTube**, cámara, privacidad, playlist, highlight, análisis y modo automático. Trabajos por fixture persistidos; si entra otro fixture al aire, espera, aborta la unión en curso para rehacerla luego y conserva la subida para continuar desde ACK. FFmpeg usa prioridad baja.
- Enlace opcional al bot mediante multipart `datos` en `/api/partidos`, Bearer sólo en Node. No envía un video confirmado privado. Si la solicitud queda sin confirmación, pide revisar la cola y evita reenviarla automáticamente.
- `USO.md` documenta la auditoría/restricción de videos privados de proyectos sin verificar y distingue las 1600 unidades históricas de la tarea de los cupos actuales publicados por Google. Debe revisarse Cloud Console; no se impone una cifra antigua en el código.

### Verificación final y cómo repetir

- **100/100 node:test**: 76 previos + 24 nuevos. Log: `tareas/pruebas-director6.txt`. Incluyen recepción/reinicio/hash/rangos, timer, cierre de periodo durante VAR, concat, OAuth, servidor HTTP falso de YouTube con reanudación y playlist sin duplicar, autor diferido/clip pendiente, persistencia y suspensión al entrar otro partido.
- **21/21 comprobaciones live**, sin detectores ni GPU.
- **FFmpeg real CPU**, dos fuentes sintéticas de 1 s con audio: copia **320×180, 30 fps, H.264+AAC, 2,021333 s**; formatos distintos normalizados **1920×1080, 60 fps, H.264+AAC, 2,021333 s**. Evidencia: `tareas/VALIDACION_PARTIDO_DIRECTOR6.json`. La prueba de VideoToolbox valida argumentos con doble; requiere Mac para ejecutarlo realmente.
- **HTTP real 8199 sin hardware:** HTML/CSS/JS con MIME correcto, sesión mock, entretiempo, recepción binaria y confirmación SHA, bloqueo 403 sin cabecera. Evidencia: `tareas/VALIDACION_HTTP_DIRECTOR6.json`. Biblioteca y perfil separados de la app del operador.
- Capturas nuevas / Google real / iPhones físicos / Mac: **pendientes**. No se crearon publicaciones ni se inició sesión con credenciales del usuario.

```powershell
node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs
node apps/gimbal-director/live/run-tests.mjs
powershell -NoProfile -File apps/lanzador/probar-partido.ps1
# Servidor aislado según USO.md, después:
node apps/lanzador/probar-http6.mjs
node apps/lanzador/capturas6.mjs
```

Después de actualizar, reiniciar Cerritos para que su servidor incorpore las rutas nuevas de CSS/módulos. Recargar una instancia antigua puede mostrar la planilla sin estilos. No se reinició ni cerró la instancia del usuario en 8099.

Graphify actualizado por la regla del proyecto: **3197 nodos y 6811 aristas**. El extractor volvió a avisar de interpretación parcial de dos archivos ajenos (constants.d.ts y plugin.cpp), que no se tocaron, y ejecutó la extracción en secuencia por permisos. El chequeo de espacios de los archivos de la app pasó teniendo en cuenta sus finales CRLF. La instancia propia de prueba 8199 se cerró al terminar.
