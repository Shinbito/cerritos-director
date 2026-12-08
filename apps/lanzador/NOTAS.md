# Director de escena Cerritos

## Editor, Highlight y protagonista por equipo — 08-12-2026

Ronda pedida por el dueño (coordinada con subagentes). Resumen:
- **Editor «Editar recorte»** (editor-clips.mjs): volumen en dB y velocidad por clip. Modelo **SIN HORNEAR** (reescrito el
  08-12, antes se horneaba): se guardan como ATRIBUTOS del clip (`c.velocidad`/`c.volumen_db`, saneados con
  `velocidadDe`/`volumenDbDe` en `biblioteca.proponer/confirmar`; `c.duracion` vuelve a ser la de la fuente) y se aplican
  EN CADA COMPILADO, no en el archivo. `argsRecorte` es recorte simple otra vez (mudo, trim). Los filtros los dan
  `filtrosEdicion({velocidad,volumen_db})`→{vf:`setpts=PTS/vel`, af:cadena `atempo`+`volume=XdB`} y `cadenaAtempo` (encadena
  fuera de 0.5–2). Se aplican en: (1) línea de tiempo del highlight (`linea-media.compilarLinea` rama highlight, por clip,
  `-t (fin−inicio)/vel`); (2) highlight horizontal (`media.argsPreparar`←prepararAngulos←armarHighlight); (3) Instagram
  (`instagram.mjs`←argsPreparar). `mediosHighlight` expone velocidad/volumen del clip y `crearClip` los hereda (`velVolDe`),
  así `duracionItem`/`itemEn` del modelo ya cuentan la velocidad. Nota: si cambias la velocidad de un clip que YA está en
  la línea, re-agrégalo (el item no se refresca solo).
- **Highlight (clips-vista.mjs)**: calendario por fecha con `crearSelectorFecha` (`/liga/partidos`,`/liga/escudos`) para
  elegir partido pasado y borrar clips malos.
- **Línea de tiempo (linea-vista.mjs + linea-modelo.mjs + linea-editor.mjs)**:
  - clips aceptan `velocidad`/`volumen_db`/`protagonista` (validarLinea los preserva vía `extrasClip`).
  - Highlight: interruptor `ops.transiciones` («Transiciones con el logo»); backend lo persiste (whitelist de opciones).
  - Partido: botones «Pegar animación de inicio/cierre»; «⭐ Marcar highlight» crea marcas con protagonista en
    `d.linea.marcasHighlight` (ruta `/partido-completo/linea/marcas`, `validarMarcas`/`guardarMarcas`).
  - «Traer highlight» (`traerHighlight`, ruta `/partido-completo/linea/traer-highlight`): un clip por gol
    (`marcadorPrevia`) + por marca, ventana antes/después sobre los videos ORIGINALES (sin compilar); `mediosHighlight`
    los expone con origen 'partido' (excluidos del auto-armado en `elegibles`). Protagonista: gol=lado, marca=su valor.
  - Protagonista por clip editable en el Highlight; botones «Armar highlight de [equipo]»
    (`compilarHighlightEquipo`, ruta `/partido-completo/linea/compilar-equipo`, helper puro `filtrarPorEquipo`,
    'ambos' entra en los dos) → «Highlight <Equipo>.mp4» sin pisar el completo (`compilar()` generalizado con `extra`).
- **385/385 node:test.** Falta compilar/probar en el Mac. (T7 ya hecho: el volumen/velocidad llega a TODOS los
  compilados gracias al modelo sin hornear de arriba.)

## Seguridad integrada al final — 06-12-2026

La rama seguridad-director (3436e59) quedó dentro de director-camara-pro-0612. Toda llamada del Director a 8095/8096/8767
y las escrituras al receptor (/contexto, /grabar, /detener, /grabaciones/<id>/copiado) llevan `cabecerasControl()`;
GET /estado y /grabaciones del receptor siguen sin credencial (Host/Origin válidos). La credencial nunca se reenvía al
iPhone (puente_archivos.py solo pasa Range, X-Cerritos y Content-Type). Subidas: sin CERRITOS_SUBIDA_ORIGENES no se sube.

## Cámara pro — 06-12-2026

`clips-camara.mjs` pide `GET /grabaciones?clips=1` cada 1 s (la copia del partido pide `/grabaciones` a secas y nunca toma
clips), baja los clips gol/jugada/VAR del partido en vivo con SHA, los guarda en la Biblioteca antes del ACK y manda
`clip_revision`; un clip con metadatos malos se salta con un aviso. `Iphones.limpiarContexto`: `{"limpiar":true}` una vez
por iPhone cuando no hay partido. «Repetir al aire» a 0,5×/1× (OBS `speed_percent`). VAR de la cámara: nunca al highlight
ni inicia el VAR del Director. Contrato campo por campo y lo que no se garantiza (planilla): tareas/DIRECTOR_CAMARA_PRO_0612.md.

## Nombres de grabación — 10-11-2026

`partes-modelo.mjs` (`nombreGrabacion`, `limpiarNombre`, `nombreLibre`) es el único formato: "<fecha> <local> vs <visita> - 1T parte n - <cámara>.mp4", nunca pisa (" (2)"), sin partido deja el nombre de antes; `sugerirPartes` lee el nuevo y los antiguos. Lo usan transferencias.mjs, videoTramo/nombreTramo, cápsulas (en-vivo-director, `.json` con `capsula_archivo` y `vps`), OBS (`nombreSegmento`). `Iphones.sincronizarContexto` (cada 2 s) y `camaras[].contexto` en la cabina. El receptor reenvía /contexto y /grabaciones* (`puente_archivos.py`). Detalle: tareas/ENTREGA_NOMBRES_GRABACION.md.

## Seguridad del Director — 13-11-2026

Hallazgos #5/#6/#7/#12/#13 corregidos en la rama seguridad-director, sin commits. Credencial compartida en
`~/.cerritos/control-token` (o CERRITOS_CONTROL_TOKEN_FILE/TOKEN); clientes de auxiliares y receptor actualizados.
Subidas solo HTTPS con CERRITOS_SUBIDA_ORIGENES; excepción HTTP exclusiva de simulaciones. Planilla valida
enteros minuto/segundo y asigna valores por DOM. Empaquetados Win/Mac incluyen los módulos comunes.
5 pruebas Node de seguridad pasan; batería general: 245 correctas, 6 FFmpeg EPERM también reproducidos con HEAD,
1 omitida. Live 195; Python 20 existentes + 6 nuevas correctas. Swift y equipos físicos pendientes.
Detalle, configuración y comandos en `../../ENTREGA_SEGURIDAD_DIRECTOR.md`.

## Director 7 — 02-11-2026

D/E primero: OBS usa la fuente física al aire, navegador activo y capas/límites restablecidos; Asignaciones conserva UDID→ID/puerto/escena/fuente, soporta N cámaras y genera config local. Tarjetas y atajos por ID, sin prestar imágenes de otro receptor. Planilla con CSS compatible sin @scope, cabecera negra, sesión compacta en ajustes, pestañas a 380/440 y dos columnas a 600. Vista alternativa real de HTML/CSS en `tareas/capturas/director7-comparacion.html` porque no hay navegador disponible para capturas.

`partido-edicion.mjs`: inicio + 1T + resumen + 2T + resumen + final; animaciones configurables y copia de tiempos compatibles. Resúmenes oficiales CDP 1280×720/1.5 y fondo desenfocado; cierres de grabación de 5 s configurables, reemplazando la pausa inmediata de la sexta pasada. POST partido/youtube tras la subida. Instagram 1080×1920 o 1080×1080, hasta 90 s, rótulos y seguimiento con detecciones existentes guardadas por clip; sin modelo extra ni publicación en Instagram/YouTube de highlights.

111/111 pruebas del lanzador y 59 live. FFmpeg CPU real: seis partes por copia, 2.075667 s; sin animaciones 0.821333 s; ambas salidas IG de 0.4 s con dimensiones verificadas. Scripts probar-director7.ps1, probar-obs7.mjs y medir-camaras-mac.sh. Pendientes comprobación física OBS/iPhones, costo M1, render real de placas, OAuth real y puente de transferencia. Entrega completa en `tareas/ENTREGA_GPT_DIRECTOR.md`. Sin commits, GPU, pipeline ni cerrar 8099.

02-11-2026, rama director-app. Director con cámaras, grabación y planilla lateral. Corrección final de la tarea: SIN controles ni pestaña Gimbal; el seguimiento y Bluetooth siguen arrancando sin ventana. El control manual queda en TOKQI. No se tocaron main.mjs, engine.mjs, prueba_gimbal.mjs ni pipeline/.

02-11: vista iPhone por MJPEG continuo; superposición por SSE JSON, con objetivo del gimbal. Respaldo OBS a 640 px/2 fps. Medición local sintética: 3,19 → 21,45 cuadros recibidos/s; edad media del cuadro 183,05 → 32,23 ms. No representa fps renderizados ni latencia física. Script `medir_vista.mjs`; resultado en `tareas/MEDICION_VISTA_DIRECTOR.json`.

Ejecutar desde la raíz: `node apps/lanzador/cerritos.mjs`. Abrir http://127.0.0.1:8099/. `--abrir` abre la ventana; `--sin-dispositivos` permite revisar sin iniciar auxiliares de hardware.

Grabación y VAR: `flujo.mjs` decide; `iphones.mjs` serializa órdenes y espera confirmación USB. Pausar cierra el archivo actual del iPhone; Grabar crea otro en Fotos. El VAR corta, extrae y guarda el clip; espera al botón Reproducir VAR. Mantiene/Pierde resuelve el reloj y restaura grabación y escena. OBS al aire es opcional.

Biblioteca permanente por fixture: `biblioteca.mjs`, `clips-api.mjs`, `clips-vista.mjs`. Los goles usan los mismos controles de editar/recortar, lenta, Al aire y borrar que las jugadas; autoemisión apagada por defecto. `produccion.mjs` espera 5 s por gol, toma la cámara al aire y arma highlight automáticamente al finalizar o cerrar el partido. `repeticion.mjs` cede prioridad al VAR. `media.mjs` hace recorte, lenta real del remate y exporta 1080p/60 si corresponde. `diseno.mjs` renderiza previa/final/barras oficiales con CDP transparente 1280×720 a escala 1,5; si no puede ejecutar Chrome/Edge, usa diseño simple con paleta de la liga y deja aviso. La versión confirmada del recorte es la que usa el highlight; cambios posteriores lo marcan obsoleto.

Liga: mock por defecto (cualquier correo y clave de prueba). Selector Simulación/Real y login explícito con Google PKCE o correo/clave; solo admin. Google usa callback local y `CERRITOS_SUPABASE_ANON` o `supabase_anon.txt` ignorado. Contrato recibido durante la tarea: `tareas/API_LIGA_VPS.md`. El servidor de prueba comparte la base real; no se hicieron escrituras externas. Tokens privados en memoria, renovación con bloqueo y sin redirecciones. Lista de partidos, filtro PRUEBA APP, fixture manual y reset de prueba. El rol planillero todavía no existe en el VPS.

Pruebas: `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`. La opción evita el `spawn EPERM` del entorno restringido. Además, `npm test` en live. Resultados y límites de comprobación en `tareas/ENTREGA_GPT_DIRECTOR.md`.

Pendiente: probar iPhones, Bluetooth y OBS en el Mac y revisar visualmente en navegador. Se validaron recorte/lenta/alpha/highlight con ffmpeg real en CPU; falta el render oficial CDP y hardware. En VPS: fixtures de prueba ya creados 855/856/857; validar Google y primera escritura autorizada con admin, reset posterior y eventual rol planillero. DELETE tarjeta solo retira la última del tipo para ese jugador.

Segunda pasada cerrada: indicador de seguimiento de solo lectura (demo ?demo=1), VAR elegido con revision maximizada, confirmaciones/recortes protegidos, camara y fixture del gol conservados. 58/58 casos del runner (incluye archivo con 10 de partido) y 21 reglas live. FFmpeg real CPU: MP4 1080p60 de 8,183333 s, reproducible con probar-media.ps1. Smoke HTTP en 8199 sin dispositivos; 8099 intacto. Ver entrega para limites de UI/CDP y hardware. Sin commits ni GPU.

Tercera pasada y rediseño (02-11, TAREA_GPT_DIRECTOR_4): VAR único con elección posterior de equipo y modal HTML5; controles nativos, ángulos y atajos; editor con miniaturas/manijas. Biblioteca v2 con nombres legibles, índice/miniaturas/respaldos en .cerritos y migración de recortes antiguos. Búfer MJPEG con resolución temporal fina; recorte TS por decodificación precisa, también para OBS. Tipografías oficiales offline y HTML/CSS/JS separados; planilla en su módulo. 66/66 pruebas Node + 21 live. FFmpeg real: 25 fps → 49 cuadros/1,927433 s; 60 fps → 120/1,990233 s; highlight 1080p60 de 8,183333 s. Smoke HTTP 18199 sin hardware, cerrado. QA visual pendiente: navegador integrado no disponible, Edge con error al iniciar y revisión automática rechazó Opera. Descripción por pantalla en tareas/ENTREGA_GPT_REDISENO.md; evidencia y límites en tareas/ENTREGA_GPT_DIRECTOR.md. Sin commits/GPU/pipeline ni tocar 8099.
## Quinta pasada — 02-11-2026

Jugadas/goles conservan todos los ángulos, con selección persistente de cámara o Ambas para vista, emisión y highlight. Recorte común alineado por el final; FFmpeg real CPU validó 1080p60, 2,983333 s para 3 s pedidos. Cabina con R, ayuda ?, estados/deshabilitados y avisos persistentes. Reconexión MJPEG corregida; OBS informa errores y reintenta restaurar escena; índice sincronizado a disco. Demo aislada por pestaña, sin órdenes al hardware ni a la liga. Canvas sin redibujos iguales; controles y planilla sin reconstrucción repetida.

76/76 pruebas node:test y 21 live. Medición Node de 300 s: 0,573 % de un núcleo, RSS 59–68 MB, con sondeo sintético en Windows. HTTP en 8199 y highlight real 1080p60 verificados; instancias cerradas. No se afirma rendimiento en Mac ni CPU de navegador.

Capturas reales pendientes: npm sin red, Edge con EPERM/acceso denegado, navegador conectado y captura nativa no disponibles. `capturas.mjs` y `medir-cpu.mjs` permiten repetir fuera de este entorno. Informe registra 0 PNG; entrega detallada en `tareas/ENTREGA_GPT_DIRECTOR.md`. Sin commits/GPU/pipeline ni cambios en 8099.

## Director 6 — 02-11-2026

Entretiempo pausa sin los cinco segundos antiguos, limpia órdenes individuales y 2T vuelve a grabar; estado visible PAUSADO - ENTRETIEMPO. Lectura común de timer para mock/HTTP con fixture_id y confirmaciones del iPhone. Contexto del archivo y cierre de periodo llegan al receptor incluso si VAR ya había detenido la cámara.

Planilla con clases/CSS copiados del admin descargado, en panel lateral o ventana aparte: alineación/dorsal (foco y Enter), goles/asistencia modal, tarjetas, jugadas, arqueros, podio/recomendación. Los campos sin contrato remoto tienen persistencia local y aviso; no se inventaron rutas al VPS. Autor desconocido con tres minutos y PATCH del contrato, corrección del clip existente o pendiente sin emitirlo de nuevo. El VPS informó migración aplicada y producción habilitada durante el trabajo; se conservaron esos ajustes.

Módulos nuevos: transferencias.mjs, partido-media.mjs, youtube.mjs, partido-completo.mjs y sus API/vista. Bloques de 4 MiB con ACK durable, tamaño/hash final, reanudación de receptor y subida, concat con audio, normalización con VideoToolbox sólo en Mac. Trabajo por fixture guardado en disco, espera otro partido al aire y suspende la unión/subida. Cliente/token OAuth en .local*/ ignorado, sin rutas HTTP públicas. Propuesta para el otro agente en ../iphone-obs/protocol/TRANSFERENCIA.md; ese agente aún debe implementar el puente.

100/100 node:test, 21 live. FFmpeg real CPU: copia 320×180/30 fps y normalizado 1920×1080/60 fps, ambos H.264+AAC y 2,021333 s para 2 s pedidos. HTTP aislado 8199: CSS/módulos, pausa y transferencia verificada. Scripts probar-partido.ps1, probar-http6.mjs, capturas6.mjs. Evidencias y límites en entrega. Capturas nuevas: 0, por npm sin red y Edge/acceso nativo bloqueados; comparación preparada en tareas/capturas/director6-comparacion.html. No se afirma igualdad visual final, medición Mac ni OAuth/hardware real. Sin commits ni GPU/pipeline.

## Cambio acotado para los modelos del vivo (02-11-2026)

- El selector Modelo agrega v4_nano y v4_small; ambos pasan `--resolucion 448` a los auxiliares.
- Se rechazan nombres desconocidos y modelos livianos ausentes antes de reiniciar procesos.
- Se conservan Dia/v3 y Noche/v2. No se modifica var.mjs ni el cronometro del partido.
- Argumentos comunes en `../gimbal-director/live/perfiles_modelo.mjs`, cubiertos por `npm test` del vivo.
- Sintaxis del lanzador y las 10 pruebas de partido pasan. No se arranco el lanzador real: su limpieza inicial
  cierra procesos de sesiones anteriores del usuario.
- Sigue la arquitectura previa de dos auxiliares (gimbal/director). Para medir una unica sesion ONNX en M1,
  iniciar solo `main.mjs --gimbal` como indica `../gimbal-director/PROBAR_EN_MAC.md`.
- Sin commits. Detalle de modelos y mediciones: `../gimbal-director/live/bench-resultados/TERCERA_PASADA.md`.

## Director final (10-11-2026, rama director-final)
- Partido por fecha: `selector-fecha.mjs` (YouTube y planilla). Goles en la línea: `goles-linea.mjs` (minuto de planilla
  <-> instante de la línea con la config del marcador quemado) + `EditorLinea.corregirGol` + `Liga.tiempoGol`
  (PATCH gol/{id} minuto/segundo/periodo: confirmar en el VPS).
- Compilado: `compilarLinea` adapta los tramos de otro formato (`firmaUnion`/`adaptarClip`), `paramsColor` en las
  piezas, tope al largo real del video, chequeo de espacio, candado por salida, animaciones normalizadas en cache.
- Highlight automático: `highlight-auto.mjs`; vertical 9:16: `crearVertical`. Forma de onda: `formaOnda` (/linea/onda).
- Pruebas: `probar-compilar-real.mjs` (batería ffmpeg real), `capturas-final.mjs` y `probar-marcador-http.mjs` (8199).
  Detalle y tabla: `tareas/ENTREGA_DIRECTOR_FINAL.md`.

## Cámara nativa del Mac (06-12-2026, rama camara-nativa)
- Fuente de cámaras iPhone elegible en la cabina: app Cerritos Cámara (USB, por defecto), cámara nativa (Continuidad,
  sin app en el iPhone) o las dos. Lógica en `camaras-fuente.mjs` (pruebas en `camaras-fuente.test.mjs`); endpoint
  POST `/camaras/fuente?f=app|nativa|ambas`; `/estado` trae `camarasFuente`.
- El puente `../camara-nativa` habla el mismo HTTP que `recibir_iphone.py`; `vigilarIphones` lanza uno u otro según
  el id (`camaraCmd`). Graba en el Mac (la cabina dice "Grabando en el Mac"). Detalle: `../camara-nativa/LEEME.md`.
- Menú ⚙ Ajustes por cámara nativa (`camara-ajustes-vista.mjs`, ruta `/camaras/ajustes?puerto=N`):
  resolución, fps, Mbps, códec, audio y calidad de la vista.
- Sobre director-camara-pro-0612: el puente cumple la seguridad local (Host/Origin, POST con Authorization Bearer
  de ~/.cerritos/control-token o la cookie), acepta {"limpiar":true} en /contexto y no anuncia clips (?clips=1 = []).
  Compila para macOS 14+ y el flujo Escritorio de GitHub lo compila antes de empaquetar.
- Pestaña «Cámaras» (`camaras-panel.mjs`): fuente de los iPhones, cada cámara (vista, nombre, escena y fuente de OBS,
  gimbal, video de la nativa), gimbal (seguimiento, salida, detener) y modelo de detección. Esos botones salieron de la
  barra de arriba (queda solo «Detener gimbal»). Reemplaza camaras-vista.mjs (la ventana Asignar cámaras sin botón,
  que además cortaba el arranque de director.mjs con un error).
- Grabar/detener sin demora: los botones cambian al hacer clic y `api('/grabacion/orden')` llama a `refrescarYa()` (antes el
  botón esperaba la vuelta de 1,5 s). El puente nativo ya empezaba en el cuadro siguiente.
- Pestaña «Cámaras»: cada tarjeta tiene «● Grabar / ■ Detener grabación» sólo para esa cámara (/grabacion/orden con puerto).
- Pestaña «iPhone» (`iphone-vista.mjs` + `videos-nativa.mjs`), como la app iPhoneCam: Grabar (vista, reloj, fps, sonido) y
  Videos (lista, reproductor, copia por cable a VLC › Cerritos, copia automática). Ver `../camara-nativa/LEEME.md`.
- Desde una terminal la cámara no entrega cuadros (permiso de cámara de macOS): probar desde la app o un .app.

## Ignorar una cámara (06-12-2026)
- Botón «Ignorar esta cámara» en cada tarjeta de la pestaña Cámaras: Cerritos deja de conectarse a esa cámara aunque
  macOS la siga ofreciendo (la Continuidad lista cualquier iPhone cercano con la misma cuenta, y el puente reintentaba
  sin imagen). «Volver a usar esta cámara» la recupera. Se guarda en `local/camaras-ignoradas.json`.
- `camaras-ignoradas.mjs` (filtra `listar()` en cerritos.mjs), ruta POST `/camaras/ignorar {udid, ignorar}` (corta el
  receptor y el VAR al momento; no deja ignorar una cámara que está grabando), `/estado` trae `camarasIgnoradas`.
- Probado en la demo; falta probar con el iPhone de Mati.
