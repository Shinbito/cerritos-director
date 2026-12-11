# Bitacora de trabajo (lo mas nuevo arriba)

Para retomar en un chat nuevo: leer `ESTADO.md` (foto general), `pipeline/CONTRATO.md` (reglas) y esta bitacora
(que se estaba haciendo y como seguir). Cada entrada: que se hizo, resultado medido y el siguiente paso.

---

## EN CURSO (actualizar al empezar/terminar algo)
- 11-12 Claude: **planilla completa en la cámara** (tarjetas, MVP, alineación, N°) y **alineación + N° camiseta a la liga** desde Director y
  cámara, igual que el sitio. Ramas `director-alineacion-sitio` y `camara-planilla-completa` (cerritos-camera-ios). Ver
  `tareas/ENTREGA_PLANILLA_CAMARA_1112.md`. Falta: compilar IPA en el Mac y probar en PRUEBA APP.
- 08-12 (tarde) Claude (Mac, con el dueño), rama local `union-mac-windows-0812`: **une** lo del Mac con `director-camara-pro-0612` (d0cf4d1,
  volumen/velocidad, Traer highlight, marcas, highlight por equipo) y **limpia la pestaña YouTube**: Partido (edición y jornada o calendario, dos
  clics, la lista se trae sola) → Mesa de trabajo (único «Importar videos»; ya NO van a la línea) → línea → Exportar (Compilar video, Highlight del
  partido, Highlight de cada equipo; incluyen las marcas ⭐) → YouTube (Iniciar sesión, Subir video, Subir todos los videos de la fecha). Se quitaron
  «Unir partido», «Vista previa final», «Ver orden de montaje» y la segunda importación; en vivo, Kick, privacidad, cliente de Google y pedir videos al
  iPhone quedan en «Otras opciones». **Tarjetas** movibles como los goles (`d.tarjetasTiempo`; con confirmación se guarda en la liga como lo hace partido-detalle.html,
  `Liga.tiempoTarjeta`, y si no se puede queda sólo en el proyecto; sin probar contra la liga real) y con su barra en el video. **Rehacer resúmenes**: relee la liga, resultado nunca menor que los goles anotados (salía 0-0), cambia la URL
  del video, se repite si llega otro pedido, se rehace solo al mover goles/tarjetas, muestra avance y error, y genera los dos a la vez (15,5 → 9,5 s).
  Probado con Electron y servidor aislado (datos simulados); 432/432. `obs-grabacion.test.mjs` («Source Record») es intermitente, sin relación.
  Pendiente: probar con un partido real, con sesión de YouTube y con dos pantallas.
- 08-12 Claude (Mac, con el dueño), rama `director-camara-pro-0612-nativa` (repo cerritos-director) + `camara-pro-marcador` (repo cerritos-camera-ios). **Esta rama es la que está instalada en el Mac** (Kick + cámara nativa unidos, `6f38228`, más lo de abajo). Detalle y PENDIENTES para la otra cuenta: sección «2026-12-08 Mac» más abajo. El dueño pidió NO correr pruebas (pocos tokens): **nada de lo del 08-12 pasó por `node --test`**; correrlas es el primer pendiente.
- 06-12 Claude, director-camara-pro-0612-nativa: botón «Ignorar esta cámara» en la pestaña Cámaras (la Continuidad ofrecía el iPhone de Mati sin imagen y el puente reintentaba); lista en local/camaras-ignoradas.json. Probado en demo; siguiente: probar con el iPhone real.
- 06-12 Claude, director-camara-pro-0612-nativa: pestaña «iPhone» para la cámara nativa, como la app iPhoneCam: Grabar (vista, reloj, fps, sonido) y Videos (lista, reproductor, separador), copia por cable a VLC › Cerritos (iphonecam-push) y copia automática. Probado: ayudante lista el iPhone real (30,9 GB libres); 5 pruebas nuevas. Siguiente: probar una grabación real y su copia.
- 08-12 Claude (.claude-tati, coordinador + 7 subagentes), director-camara-pro-0612, commit f24666a (ronda) + 2º commit
  (T7): ronda de editor / Highlight / YouTube pedida por el dueño. (1) EDITOR: volumen (dB) y velocidad por clip en
  «Editar recorte». Modelo **SIN HORNEAR** (T7, aprobado por el dueño): se guardan como ATRIBUTOS del clip y se aplican
  EN CADA COMPILADO — línea de tiempo del highlight (`linea-media.compilarLinea` rama highlight), highlight horizontal
  viejo (`media.argsPreparar`←armarHighlight) e Instagram — no en el archivo. `argsRecorte` vuelve a ser recorte simple;
  filtros vía `filtrosEdicion`/`cadenaAtempo`; `mediosHighlight` expone velocidad/volumen y `crearClip` los hereda
  (`velVolDe`), con `duracionItem`/`itemEn` velocidad-aware. (2) HIGHLIGHT: calendario por fecha (reusa `crearSelectorFecha`) para elegir partido y borrar
  clips mal grabados; botón «Traer highlight» trae un clip por cada gol + cada marca, cortado por los segundos
  antes/después, SIN compilar (`linea-editor.traerHighlight`, ruta `/partido-completo/linea/traer-highlight`; referencia
  los videos originales, `mediosHighlight` origen 'partido'); interruptor «Transiciones con el logo». (3) YOUTUBE/línea:
  botones «Pegar animación de inicio/cierre»; botón «⭐ Marcar highlight» con protagonista (Local/Visita/Ambos) ->
  `d.linea.marcasHighlight` (ruta `/partido-completo/linea/marcas`). (4) PROTAGONISTA: campo por clip
  (`linea-modelo.mjs` validarLinea/`extrasClip`), editable en el Highlight, y botones «Armar highlight de [equipo]» que
  compilan sólo los clips del equipo ('ambos' entra en los dos) a «Highlight <Equipo>.mp4» sin pisar el completo
  (`compilar()` generalizado con `extra`). **385/385 node:test** (antes 366; T7 sumó 2 pruebas). T7 (volumen/velocidad
  en todos los compilados) HECHO. Siguiente paso: compilar en el Mac y probar en la app real.
- 07-12 Claude (.claude-tati), director-camara-pro-0612, SIN COMMIT: la transmisión es por **Kick** (OBS ya tiene la clave de Kick; el video sigue por OBS). El Director pone solo el título del **partido siguiente** de la liga + categoría de deporte directo con la API de Kick, al empezar a transmitir OBS y con el botón «Poner título en Kick ahora». Lo mismo para YouTube en vivo (categoría 17). 366/366 node:test. Detalle en «2026-12-07 Kick» más abajo.
- 07-12 Claude (.claude2), revisión de lo de Kick: 366/366 otra vez; API de Kick igual a docs.kick.com; entra sola al
  empaquetado del Mac. El dueño pidió mandarlo al Mac para compilar y probar: commit y push a `director`
  (`director-camara-pro-0612`). Cámara del iPhone: `camara-pro-marcador` 747e2fd ya estaba subida. Problemas conocidos
  SIN arreglar: (1) si no encuentra la categoría en Kick tampoco pone el título; (2) con más de 30 min de atraso toma
  el partido siguiente del horario, no el elegido en el Director; (3) un solo título por transmisión de OBS.
  Siguiente paso: compilar en el Mac, crear la app en kick.com y probar con el canal real.
- 08-12 Claude (.claude2), pedido del dueño «sube solo los 5 partidos, y que suba con la estructura que definimos»:
  (1) botón «Subir los partidos de la fecha» (`PartidosCompletos.pedirFecha`, `POST /partido-completo/subir-fecha`):
  encola los partidos completos compilados de la misma edición y fecha, sin highlights; (2) título del partido subido
  = «Liga Cerritos 9°edición | Fecha 6° | Local vs Visita» (`metadatosYoutube(...,{estructura:true})`; highlight, Kick
  y vivo sin cambio); (3) sesión de la liga guardada en `.local/liga-sesion.json` y retomada al abrir
  (`Liga.restaurarSesion`). Pruebas: 369/369 (`subida-fecha.test.mjs`, 3 nuevas). No probado contra YouTube ni la liga
  real. Siguiente paso: compilar en el Mac y subir una fecha real.
- 06-12 claude2, director-camara-pro-0612: «lo que no borraste, unelo todo a los programas finales»: seguridad/subida del Director (seguridad-director 3436e59) integrada sobre el final (VAR + Cámara pro); conflictos a favor del final + credencial en sus llamadas (también el acuse /copiado de transferencias.mjs, que la rama no cubría). 360/360 node:test (355+5), live 195, Python 28/28 + 6/6. Falta: compilar Swift/instaladores, configurar CERRITOS_SUBIDA_ORIGENES real y QA físico.
- 06-12 claude2, director-camara-pro-0612: lado Director de la Cámara pro (d146109) llevado sobre arreglos-2211 (VAR 21-11); contrato con la cámara revisado campo por campo; GET /grabaciones?clips=1 (la Cámara pro con un Director viejo trababa la copia del partido), clip malo ya no frena los demás, {limpiar:true} sin partido. 355/355 node:test, puente 5/5. Compilación Mac apuntando a director-camara-pro-0612 + camara-pro-marcador (sin push ni flujos). Siguiente: la cámara oculta clips sin ?clips=1 (D:\_cerritos\AVISOS.md) y prueba con iPhone/OBS/liga reales (tareas/DIRECTOR_CAMARA_PRO_0612.md).
- 06-12 Claude, camara-nativa: cámara nativa del Mac (Continuidad, sin app en el iPhone) como segunda fuente de cámaras en Cerritos, con el mismo HTTP que recibir_iphone.py (OBS/VAR/gimbal/Partido completo sin cambios). Puente Swift apps/camara-nativa, selector en la cabina. Probado: stream 1080p, 60 fps, grabar/tramos/SHA/descarga por rangos, endpoint y botones (8319). Falta: varios iPhones a la vez, partido real con OBS, bitrate con movimiento.
- 10-11 Claude apoyo, nombres-grabacion: toda grabación del partido en vivo queda "<fecha> <local> vs <visita> - 1T parte n - <cámara>.mp4" (iPhone, copia al PC, tramos, cápsulas+.json+VPS, OBS). Causa de los nombres genéricos: recibir_iphone.py daba 403 a /contexto (puente sin integrar) y Fotos sin originalFilename -> IMG_xxxx; ahora contexto cada 2 s con reintentos y estado en la cabina. 232/232 node:test, FASE B 6 min: 9/9 archivos VPS con nombre nuevo, iOS Python 13/13 + punta a punta 5/5. Siguiente: compilar la app en el Mac y probar con los iPhones (tareas/ENTREGA_NOMBRES_GRABACION.md).
- 13-11 GPT, seguridad-director: corregidos #5/#6/#7/#12/#13, copias del receptor/simulador y empaquetado; 5 Node de seguridad, 6 Python nuevas, 20 Python existentes y 195 live correctas. General 245 pasan/6 FFmpeg EPERM/1 omitida; los seis también fallan con HEAD. Falta FFmpeg sin bloqueo, compilar Swift/instaladores y QA físico. Sin commits/GPU/pipeline/servicios reales. Ver ENTREGA_SEGURIDAD_DIRECTOR.md.
- 02-11 GPT, director-app, Director 7: D/E primero (capas/límites de repetición y cámaras por UDID), planilla visual 380/440/600, animaciones/resúmenes/cierre 5 s y exportación Instagram. 111/111 pruebas + 59 live; FFmpeg CPU unión por copia 2.075667 s y Reel/cuadrado verificados. Sin commits/GPU/pipeline/8099. Falta QA físico OBS/Mac, medición M1 y render web real; scripts y vista HTML en entrega, sección Planilla visual.
- 02-11 GPT, director-app, Director 6: pausa inmediata en entretiempo, planilla admin y autor diferido, recepción reanudable SHA-256, unión y OAuth/subida YouTube con cola automática. 100/100 node:test + 21 live; FFmpeg CPU copia y normalización con audio: 2,021333 s. Falta puente físico vivo-mac, Google real y QA visual (Chromium bloqueado). Protocolo en apps/iphone-obs/protocol/TRANSFERENCIA.md; entrega nueva en tareas/ENTREGA_GPT_DIRECTOR.md. Sin commits/GPU/pipeline ni cerrar 8099.
- 02-11 GPT, director-app, quinta pasada: seleccion persistente de angulos para vista/aire/highlight, recuperacion de fallos, ayuda y demo aislada; 76/76 pruebas + 21 live. FFmpeg dos angulos 1080p60/2,983 s; Node 300 s = 0,573 % de un nucleo. Capturas y CPU de navegador/Mac bloqueadas por permisos/red; seguir con capturas.mjs en entorno habilitado. Sin commits/GPU/pipeline/8099. Ver tareas/ENTREGA_GPT_DIRECTOR.md.
- 02-11 GPT, director-app: TAREA_GPT_DIRECTOR_4 implementada: VAR único de 30 s con selección posterior, reproductor/editor nuevos, nombres legibles y diseño oficial offline. 66/66 pruebas + 21 live; recortes reales 25/60 fps y highlight 1080p60 comprobados. QA visual pendiente por navegador no disponible/rechazo automático de Opera; detalle en tareas/ENTREGA_GPT_DIRECTOR.md y ENTREGA_GPT_REDISENO.md. Sin commits, GPU, pipeline ni cambios en 8099.
- 02-11 GPT, rama director-app: Director sin controles gimbal; Grabar/Pausar, Google, planilla, MJPEG/SSE, clips permanentes, VAR manual, repeticiones y highlight automatico con CDP/fallback. Suite final 58/58 (incluye archivo con 10 pruebas de partido) y 21 del director correctas. Indicador de seguimiento solo lectura y VAR elegido maximizado. FFmpeg sintetico 1080p60 validado. Siguiente: Google real, diseno oficial y cancha; pruebas VPS 855-857 ya creadas. Entrega en tareas/ENTREGA_GPT_DIRECTOR.md. Sin commits ni GPU.
- 31-10 ~01:30 (se corto por limite de uso): lote_01 revisado por Claude 145/155 (531 cambios), faltan las
  hojas 144-154: `cd etiquetado\_revision_local; python numerar.py lote_01 144 12`, `listar.py lote_01 "#N"`,
  anotar en correcciones.json, `aplicar.py lote_01`. Despues: dataset/ train/valid/test (lotes dataset_train,
  dataset_valid, dataset_test; imagenes 512x512) igual. Luego `subir_ls.py lote_01` para que el usuario lo vea.
  Label Studio: proyecto 3 = lote_02_noche corregido.
- 31-10: **cancha_02_noche TERMINADO** (939 imagenes). Entrenar dia+noche cuando la GPU quede libre (tras el analisis base).
- 31-10: **lote_02_noche_revisado TERMINADO** (Claude reviso las 367; 438 cambios de clase, ver su LEEME.md).
  Siguiente: armar carpeta de entrenamiento (dataset/ + lote_01 + lote_02_noche_revisado) y entrenar RF-DETR en local
  cuando la GPU quede libre. OJO: lote_01 tiene ~20% de errores de clase sin revisar.
- **Puntos de la cancha de noche** (agente C3): scripts en `pipeline/cancha/anotar_noche/`, salida en
  `etiquetado/cancha_02_noche/`. Si el chat se corta: revisar que hay en esas dos carpetas (LEEME.md, NOTAS.md);
  si no hay LEEME.md, no termino. Para seguir: adaptar `pipeline/cancha/anotar_auto/` (metodo de C2: lineas ->
  semillas -> homografia -> propagar) con umbrales para luz artificial. Solo CPU.

  30-10 23:00: las propagaciones terminaron (PvC 2a pasada: 3083 buenos, antes 1039; primitos: solo 38 de 5152).
  `armar.py` CORRIENDO para pulpos_vs_cuervos y primitos_vs_pulpos (logs `_trabajo/armar_*.log`). Despues:
  `revisar.py previas`, `coco.py` (ver NOTAS.md de anotar_noche).
- **Analisis completo de Pulpos vs Cuervos** (pedido del usuario): `pipeline\analizar.py` arranca solo cuando termina
  la 2a pasada de don_hector (~00:15, falta RAM antes). Log: `cache\analizar_pulpos_vs_cuervos.log` / `.err`.
  Si se corta: volver a correr `analizar.py "<ruta>\edicion 9\fecha 2\Pulpos vs Cuervos.mp4"` (retoma).
  Despues: `armar.py` de don_hector y paltas_vs_whisky (cuando termine paltas, ~01:10) y `coco.py`.
  (31-10 00:01: arranco; 00:25 DETENIDO a pedido del usuario al ~5%: prefirio Cuervos vs 3 Leches.)
- **Analisis de Cuervos vs 3 Leches** (ed9 fecha 1, DIA, sin marcador; el usuario lo pidio desde YouTube pero ya
  estaba en disco): `analizar.py` corriendo desde 00:25, log `cache\analizar_cuervos_vs_3_leches.log`.
  locales.json: Cuervos = morado (local = nombrado primero), 3Leches = blanco.
- **ORDEN ACORDADO (31-10 00:45, manda sobre el plan de abajo):**
  1. Dataset perfecto: Claude revisa lote_02_noche (HECHO), lote_01 (155) y dataset/ train+valid+test (360).
  2. Optimizado sobre Cuervos vs 3Leches (`--variante rapido --rapido`) y comparar con la base.
  3. Entrenar el detector (local) con todo lo revisado (+ cancha dia+noche).
  4. Cuervos vs 3Leches con modelo nuevo: normal 2.0 vs optimizado 2.0; comparar mejoras.
  5. Un partido de NOCHE normal vs optimizado (ver si el optimizado falla de noche; usar uno que no este
     en el entrenamiento si se puede).
- **PLAN DE 4 VIDEOS (acordado con el usuario):** Cuervos vs 3 Leches x {modelo actual, reentrenado} x {lento, rapido}:
  1. base (corriendo): `cache/cuervos_vs_3_leches`
  2. `analizar.py VIDEO --variante rapido --rapido`  (deteccion --fp16 --lote 4; probar antes en 1-2 min)
  3. `analizar.py VIDEO --variante nuevo --detector <pesos reentrenados>`
  4. `analizar.py VIDEO --variante nuevo_rapido --rapido --detector <pesos reentrenados>`
  Comparar: `pipeline/evaluacion/comparar_variantes.py cuervos_vs_3_leches cuervos_vs_3_leches__rapido ...`
  Cambios para esto: detectar.py (--fp16 --lote --compilar), comun.PESOS acepta env DETECTOR_PESOS,
  roles.py/reporte.py ignoran "__variante" al buscar el partido en locales.json.
- **TODO LOCAL, sin Roboflow** (lo pidio el usuario). El detector ya se entreno en este PC (resultados/, 28-10,
  dataset/ = export de Roboflow 360 imgs). Revision del lote de noche en Label Studio local: ver
  `etiquetado/_revision_local/LEEME.md` (proyecto 2, 367 imagenes; el usuario corrige, Claude revisa en paralelo con
  `hojas.py` y sube notas con `notas_a_ls.py`; revisadas por Claude: 0-11). Despues: exportar a COCO, juntar con
  dataset/ + lote_01 y entrenar RF-DETR en local (OJO: pulpos_vs_cuervos esta en el lote: no sirve para medir).


## 2026-12-08 Mac (madrugada): audio por USB, recuperación de la cámara, 60 c/s, Kick y disco lleno
Trabajo SIN COMMIT en `~/cerritos-build/fases/director` (sobre `b080301`) y `~/cerritos-build/fases/camara` (sobre `61dc017`). Instalado en el Mac y en dos iPhone 12. OBS (mezclador) y Kick reales sin probar.

HECHO
- **Disco lleno**: cada arranque del director automático dejaba una copia del modelo de ~330 MB en la carpeta temporal (36 GB en una noche). `temporales_coreml.mjs` borra la propia al terminar de cargar o al cerrarse, y las de procesos muertos al arrancar. Probado: carga, detecta y quedan 0.
- **Reinicios del director** (82 en 48 min): un iPhone en «automático» con la app cerrada iba y volvía entre «app» y «pantalla por cable». `resolverIphones` recuerda la nativa (`previas`) y sólo pasa a la app si está abierta. 2 pruebas nuevas.
- **Procesos del director que no morían** (~90 % de un núcleo cada uno): SIGTERM recién cargado el modelo y sin manejador de JS. `cierre.mjs` en `main.mjs` y `prueba_gimbal.mjs`, y `parar()` mata a los 10 s. Reproducido antes, corregido después.
- **Gimbal**: si falta `rfdetr-medium-448.onnx` usa el `rfdetr-medium.onnx` original (142-165 ms por inferencia en el M1, con el Mac cargado).
- **Audio por USB** (CCAM-AUDIO.md): iPhone -> receptor -> fuente de OBS con `/?audio=1` y `reroute_audio`. Probado con iPhone simulado.
- **60 c/s**: la app comprime hasta 2 cuadros a la vez y mide el ritmo con la hora de captura; en el Mac el receptor decodifica con VideoToolbox (sintético: 4-5 veces más rápido que la CPU, mismo color; `CERRITOS_VIDEO_CPU=1` lo apaga). Los c/s reales están sin medir.
- **Cámara sin imagen**: `CameraVigilante.swift` reintenta sola si pasan 3 s sin cuadros; la grabación queda abierta. La causa original sigue siendo hipótesis.
- **Kick**: título aunque falte la categoría; manda el partido en juego, después el elegido de hoy, después el horario; cambia al empezar otro partido (`kick-vivo.mjs`).
- **Puente nativo**: al cerrarse detiene la captura y suelta el iPhone. **ffmpeg**: la app prefiere `ffmpeg-full` (ya instalado en este Mac). La app instalada el 08-12 se compiló antes del arreglo de `var.mjs`: lo toma por los accesos en `~/cerritos/bin`.

- **«No grabar en este iPhone»** (pestaña Cámaras, `local/camaras-sin-grabar.json`, `POST /camaras/sin-grabar`): ese iPhone sólo transmite, para teléfonos sin espacio. El partido completo de esa cámara no se guarda en ningún lado (sólo el búfer del VAR en el Mac).
- **iPhone real (iPhone 12, app por USB)**: 60 c/s estables en H.264 y audio «recibiendo» (antes 37-45 c/s). La pantalla por cable no da cuadros si el teléfono está bloqueado; con el Director abierto macOS la deja de listar por ratos (causa sin encontrar): `previas` vale también para el modo «nativa».

- **«No grabar», casilla**: desmarcarla pide confirmación y un `/estado` atrasado ya no la devuelve a como estaba (el 08-12 a las 2:58 grabó 3 s en el iPhone de David con la casilla desmarcada en el servidor). No bloquea el botón de grabar del teléfono.
- **YouTube en otra ventana** (`/youtube-ventana`, `ventana-youtube.mjs`): botón en la pestaña; se abre en la segunda pantalla si hay. Mientras está abierta, la pestaña queda bloqueada (Web Locks) para que los dos editores no se pisen; al cerrarla se vuelve a leer. Falta probar con dos pantallas reales.

Pruebas: lanzador 408/408 con `ffmpeg-full`, live 195, receptor 32/32, seguridad del gimbal 6/6.

PENDIENTE: probar con iPhone real (recuperación tras Continuidad, audio y sincronía, c/s, pantalla por cable al cerrar), OBS real (mezclador, dos iPhones), Kick real. Sin portar del 08-11: «cámara fija», apagar el BLE a la tablet, `coreml-gpu` por defecto y `v4_nano` de 2 clases. El VAR y los clips siguen sin audio.

## 2026-12-08 Mac: sesión con el dueño (Kick + nativa unidos, VAR, «iPhones conectados», pantalla del iPhone)
Rama `director-camara-pro-0612-nativa`. Para compilar en el Mac: `cd ~/cerritos-build/cerritos-director-0612 && git pull && bash apps/camara-nativa/compilar.sh && cd apps/escritorio && npm ci && CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --arm64 --publish never` (el .dmg sale en `dist/`). `mac/compilar_apps_mac.sh` sigue apuntando a `director-camara-pro-0612` (sin cámara nativa): usar `RAMA_DIRECTOR=director-camara-pro-0612-nativa`.

HECHO (instalado en /Applications/Cerritos.app; probado a mano sólo donde dice)
- Unión de Kick (`312a7c4`) con la cámara nativa (4 commits + lo que estaba sin confirmar del 06-12, `1730035`): `6f38228`. Único conflicto: esta bitácora.
- Simulación (`liga.mjs`): la liga simulada no llevaba el tiempo y la planilla quedaba en 0:00 con «CRONÓMETRO CORRIENDO». Ahora `partidoActual()` entrega `segundos` y `segundos_base`; pausa detiene; el 2T parte de 0:00; se reinicia con resetPrueba/usarModo. Probado con reloj falso en node.
- VAR (`reproductor.mjs`, `var-vista.mjs`, `director.css`, `escritorio/main.cjs`): en el VAR ← → = un cuadro (mantener = cámara lenta), Mayús+← → = 5 s; zoom del video con Option + / − / 0, botones − ＋ 1×, Option+rueda/pellizco y **Cmd + / − / 0** (main.cjs lo intercepta: si hay reproductor a la vista acerca el video, si no la ventana); arrastrar con zoom; pantalla completa PROPIA (botón ⛶ o tecla F) porque en la del navegador el zoom no se aplica. El dueño confirmó que el zoom funciona en la pestaña; la pantalla completa propia no la ha confirmado.
- Cámaras → «iPhones conectados» (`iphones-conectados.mjs` nuevo, `cerritos.mjs`, `director.mjs/html/css`): sólo Mac con el puente. Una fila por iPhone con selector Automático / App Cerritos Cámara / Cámara nativa / No usar (guardado en `local/camaras-modo.json`, ruta `POST /camaras/modo`). Detecta sola si la app está abierta preguntando a usbmux por el puerto 2345 (sólo sondea los iPhones en «automático» sin receptor conectado). Junta el UDID por cable con su cámara nativa por el nombre (`idevicename`, libimobiledevice). Reemplaza en el Mac a los tres botones app/nativa/las dos. Probado: detectó app abierta en un iPhone y cerrada en el otro.
- Pantalla del iPhone por cable (`apps/camara-nativa/main.swift`): el puente pide a macOS los dispositivos de captura de pantalla (`kCMIOHardwarePropertyAllowScreenCaptureDevices`, `.external` + `.muxed`, modelID «iOS Device») y los lista como «Pantalla de <nombre>». No pide la misma cuenta de Apple ni app, y nada se guarda en el teléfono (pedido del dueño: «celulares sin memoria»). Probado suelto: abrió a 60 c/s, 1170×2532.
- Cámara del iPhone (`CameraProVista.swift`, repo cerritos-camera-ios): el reloj de 1 s de la vista era propiedad de instancia y se recreaba con cada redibujo (REC en 00:00:00, batería/espacio/marcador sin actualizar); ahora es `static`. **Sin confirmar por el dueño** (ver pendiente 5).
- PyAV 19 instalado en el python3 del Mac (`pip --user`): el receptor ya recibe H.264 (3 MB/s por USB en vez de 19).
- La app del iPhone se instaló sin Sideloadly: `xcodebuild -allowProvisioningUpdates DEVELOPMENT_TEAM=<equipo del certificado del Mac> PRODUCT_BUNDLE_IDENTIFIER=cl.cerritos.camera.usb.<equipo>`, copiar los `.mlmodelc` de la .ipa, volver a firmar con `codesign` y `xcrun devicectl device install app`. Perfil de 7 días.

PENDIENTE (para la otra cuenta; el dueño lo descarga y compila en el Mac)
1. Correr `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`. Antes de lo del 08-12: 386 pasan, fallan 2 en el Mac por ffmpeg sin `drawtext` (linea.test, marcador-nativo.test). `obs-grabacion.test` («grabación LIMPIA con Source Record») falla al correr todo junto y pasa sola: sin diagnosticar. `reproductor.test.mjs` no se volvió a correr tras los cambios; faltan pruebas de `iphones-conectados.mjs` (resolverIphones es pura) y del reloj simulado.
2. **Audio en vivo de la app por USB** (pedido del dueño): hoy el micrófono del iPhone sólo va a la grabación local; `CameraWire` no tiene paquete de audio y `recibir_iphone.py` no recibe ninguno. Hay que definir el paquete, mandarlo desde `CameraService`, recibirlo y decidir por dónde lo toman OBS y el VAR.
3. **60 c/s por la app** (pedido del dueño): con MJPEG llegan 42-45; con H.264 37-39 (el receptor tarda 17 ms por cuadro: decodifica y vuelve a JPEG de a uno; la app comprime de a un cuadro y descarta el que llega mientras `encoding`). La cámara captura a 60.
4. Pantalla del iPhone: tras cortar la captura de golpe (kill), macOS dejó de ofrecer las pantallas hasta reconectar el cable: hacer que el puente la suelte ordenadamente al cerrar. Ver si la imagen gira con el teléfono de lado. No trae micrófono (sólo el sonido que reproduce el teléfono). En el selector, desactivar «Cámara nativa» con el motivo cuando no está disponible (hoy deja elegirla y queda «sin usar»).
5. Cámara del iPhone: tras abrir el mismo iPhone como Cámara de Continuidad desde el Director, la app quedó sin entregar cuadros (11 y paró; el Director conectaba pero sin imagen) hasta reiniciarla: no se recupera sola. Puede ser también la causa real del REC en 00:00:00.
6. VAR: el dueño dijo «no me deja hacer click en VAR» en simulación; no se reprodujo (`#pedirVar` activo en Chrome sin ventana). Preguntar qué botón/pantalla.
7. Mac: el ffmpeg de Homebrew no trae `drawtext` (textos de compilados y marcador de respaldo); falta `rfdetr-medium-448.onnx` en el paquete (el gimbal automático no arranca: «No encuentro el modelo v3 448»).
8. Cada iPhone ocupa un lugar distinto según entre por app o por nativa (otro puerto y otra fuente de OBS): evaluar que conserve su lugar.
9. Kick sigue sin probar contra el servicio real (los 3 problemas conocidos del 07-12 siguen).

## 2026-12-08 Mac (tarde): transiciones elegibles e inicio/cierre en el highlight
- Highlight: botón «Transiciones» con muestra y explicación de cada efecto; se elige una para todas, ninguna, que se alternen, o una distinta
  con clic en la transición de la línea. Se guarda y la usan «Traer highlight» y los highlight exportados/por equipo.
- Las transiciones llevan el logo de LIGA CERRITOS (antes Cerritos Pro); regeneradas con generar_transiciones.py.
- El highlight lleva al principio y al final las mismas animaciones `inicio.*` y `final.*` del partido (se pueden quitar).
- «Pegar animación de inicio/cierre» avisa si falta el archivo. `inicio.mp4`/`final.mp4` NO van en git (*.mp4): se copian a
  apps/lanzador/animaciones antes de compilar la app.

## 2026-12-08 Mac (noche): pestaña Director estilo OBS, ventana y cartel del VAR, marcos de repetición
- Director (`estudio-obs.mjs`, `estudio-vista.mjs`, `estudio.css`): barra fija; izquierda «Abrir OBS» + iPhones conectados con «Grabar en el
  celu»; derecha la planilla (conserva «Ventana»); abajo PREPARAR | «Sacar al aire» (T) | AL AIRE, cámaras, escenas, fuentes, audio, repeticiones
  y controles. Teclas 1-9: cámara directa al aire. No usa el modo estudio de OBS (duplica la escena y rompería cortes, VAR y repeticiones).
  Las dos pantallas son fotos seguidas de OBS, no video fluido.
- «Revisar VAR» abre su ventana (`/var-ventana`), en la otra pantalla si hay dos. Queda abierta entre un VAR y otro.
- Cartel al aire «Revisión de VAR · Cerritos PRO» con efecto (`var-aire.mjs/html`, escena «Revisión VAR» que se crea sola): entra al pedir el VAR y
  sale al resolverlo. Se apaga en Más opciones → «Cartel de VAR al aire». «Transmitir el análisis» muestra dentro del recuadro lo mismo que se revisa.
- Repetición (`repeticion-marco.html`): marcos con logo y colores de la liga, «Repetición» y «En vivo», en los dos diseños.
- Pruebas de rutas corregidas para Windows (camaras-fuente, videos-nativa). Suite 446/446 en el Mac. Todo probado con OBS FALSO: falta OBS real.

- Segunda vuelta (pedidos del dueño): Grabar, Pausar, Repetir, VAR y **Gol** (equipo → jugador → asistencia, `gol-rapido.mjs`) sobre las dos pantallas; jugadas
  guardadas en cuadros bajo las cámaras; sin paneles Escenas/Fuentes (eso queda en OBS). «Preparar cámara» muestra el video directo del iPhone, sin OBS.
- **Cámara en negro en OBS**: la fuente quedaba con la página muerta hasta «Actualizar caché». Ahora el receptor cuenta los OBS que lo leen (`obs` en /estado)
  y el Director recarga la fuente solo (`obs-fuentes.mjs`). Además, al cortar se apagan también las cámaras de iPhones desconectados.
- Gimbal y modelo de detección ocultos por ahora; el seguimiento del gimbal no arranca (volver: CERRITOS_GIMBAL=1 y quitar `hidden` en director.html).

PENDIENTE pedido por el dueño (Cerritos Cámara, iPhone): **ahorro de batería**
- Cuando el Director manda a grabar, bajar el brillo de la pantalla y pasar a modo ahorro. Lo mismo en el iPhone que sólo se usa de cámara (no graba).
- Hoy la app sólo evita que la pantalla se apague (`isIdleTimerDisabled`); no toca el brillo.
- Idea: `UIScreen.brightness` al mínimo + pantalla negra con lo justo (REC, batería); tocar la pantalla la recupera un rato; devolver el brillo
  original al parar, al salir de la app o al perder el Director. No dibujar la vista previa mientras está oscura.
- Límite de iOS: una app NO puede activar el «Modo de bajo consumo» del sistema; sólo leerlo (`isLowPowerModeEnabled`). Se activa a mano o con un
  atajo de Atajos. Medir antes si ese modo baja los fps de la cámara.
- Con la Cámara de Continuidad (nativa) no corre nuestra app: ahí no se puede controlar el brillo.

## 2026-12-10 Windows: interfaz con el aspecto de ligacerritos.cl (rama interfaz-sitio-1012)
- Pedido del dueño: «mejorar la interfaz, dejarla más parecida a la página». Hoja nueva `apps/lanzador/sitio.css` (va al final en
  director.html, youtube-ventana.html y var-ventana.html; servida en cerritos.mjs).
- Barra superior → barra lateral negra como la del sitio: escudo + «LIGA CERRITOS», secciones Transmisión (Director, Revisar VAR, Cámaras,
  iPhone), Edición (YouTube, Highlight), La liga (Planilla, Ayuda) y Salir abajo; íconos de línea; la vista activa en píldora ámbar;
  la Planilla muestra un punto ámbar cuando está visible. Bajo 1180 px queda sólo con íconos. Mismos ids: director.mjs no cambió.
- Fondo claro #F4F5F7 con el escudo de marca de agua, tarjetas blancas redondeadas (16/12 px), botones como .lc-btn/.lc-btn2,
  títulos Archivo cursiva negra en tinta, textos ámbar oscuro #7A5800. Pantallas de video, pista de la línea y miniaturas siguen oscuras.
- Suite 462/462 en Windows. Capturas antes/después: D:\Cerritos-entregas\interfaz-sitio-1012\. Falta mirarlo en el Mac y en la app
  de escritorio (WebKit/Electron; usa :has()).

## SIGUIENTE PASO
1. Cuando exista `etiquetado/cancha_02_noche/` completo: entrenar la cancha con dia + noche en UNA corrida de GPU
   (`--datos` ya acepta varias carpetas separadas por coma):
   `venv\Scripts\python.exe -u pipeline\cancha\puntos\entrenar.py --datos etiquetado\cancha_01,etiquetado\cancha_02_noche --desde pipeline\cancha\puntos\pesos\mejor.pth --entrada 960x544 --epocas 20 --lr 5e-4 --inferir whisky_vs_union_la_villa_600s-720s,img_1679`
   Antes copiar `pesos/mejor.pth` a `pesos/dia_1.pth` (entrenar lo sobrescribe).
   Despues: `pipeline\cancha\puntos\error_metros.py --split test` y `--split valid` (error en metros), y
   `--datos etiquetado\cancha_02_noche --split valid` (error de noche aparte).
2. Remates (1 de 4): la pelota en el aire se proyecta mal. Idea: usar solo los 2-4 cuadros justo despues del
   pateo (pelota todavia baja), o estimar altura por el tamano de la pelota. Medir con `pipeline\eventos\comparar.py`.

---

## 2026-10-31 16:20
- Detector v2 (noche) ENTRENADO: `resultados_v2/checkpoint_best_total.pth` (71 min; valid mAP50:95 0.60).
  Falta medir viejo vs nuevo en dataset_v2/test. Casi todo el dataset es de NOCHE (626/725): se esta armando
  lote de dia `etiquetado/_trabajo_dia/` (204 cuadros pre-etiquetados con ONNX en CPU; falta armar.py colores ->
  partidos.json -> armar.py armar -> revision Claude) para reentrenar dia+noche (decision del usuario).
- Reglas nuevas en eventos: arqueros por ARCO (no color); remate dentro del AREA = franja de 4.04 m (linea blanca
  que cruza el ancho, la dijo el usuario); desde fuera = "remate de fuera del area" o pase largo si lo recibe un
  companero. Interactivo: pestanas por version, planillas/<partido>.json (nombres), jugadas con video, "#N?".
- Anotacion de remates del usuario: `anotaciones/whisky_remates_1T_07-15.xlsx` (+ .json en segundos de video,
  `pipeline/evaluacion/remates_verdad.py`). El MARCADOR cambia 5-27 s DESPUES del gol.
  Corriendo: `analizar.py Whisky --inicio 400 --fin 890 --rapido` -> cache/whisky_vs_union_la_villa_400s-890s.
  Al terminar: `venv_etiquetar\Scripts\python.exe pipeline\evaluacion\remates_verdad.py anotaciones\whisky_remates_1T_07-15.xlsx --partido whisky_vs_union_la_villa --nombre whisky_vs_union_la_villa_400s-890s`

## 2026-10-31 14:20 - ENTRENANDO DETECTOR v2 (local)
- Primer tiempo Cuervos vs 3Leches, 3 variantes TERMINADAS: `cache/comparacion_cuervos_vs_3_leches_0s-1315s.txt`.
  Posesion igual (57/43); deteccion optimizada = misma salida que normal; 12 c/s deteccion 3x mas rapida;
  pases normal ~15% menos (uso roles del partido entero). Tracking (OCR dorsales) = cuello de botella (4-7 h).
- `etiquetado/_revision_local/armar_dataset.py` -> `dataset_v2/` (hardlinks): train 725, valid 134, test 88
  (test incluye paltas_vs_pulmone noche ENTERO: nunca visto en entrenamiento).
- `pipeline/entrenar_detector.py` (afina desde resultados/checkpoint_best_total.pth, 30 epocas, ~3.5 min/epoca)
  corriendo desde 14:17 -> `resultados_v2/`. Log `entrenar_detector.log/.err`. Epoca 0: valid mAP50:95 0.48.
- Despues: medir modelo viejo vs nuevo en dataset_v2/test; luego paso 4 (Cuervos vs 3Leches 2.0 normal vs optimizado).

## 2026-10-31 05:30 - DATASET DE DETECCION COMPLETO REVISADO POR CLAUDE
Todo en `etiquetado/<lote>_revisado/_annotations.coco.json` (las imagenes no se copian; file_name relativo):
| lote | imagenes | cajas | cambios |
|---|---|---|---|
| dataset_train (Roboflow) | 248 (3 fuera: solo pelota) | 2124 | 25 clase, 3 borradas, 20 agregadas, 35 duplicadas |
| dataset_valid | 71 (1 fuera) | 539 | 4 clase, 6 agregadas, 9 duplicadas |
| dataset_test | 36 | 282 | 1 clase, 3 agregadas, 7 duplicadas |
| lote_01 | 155 | 1656 | 547 clase, 6 borradas |
| lote_02_noche | 437 | 4671 | 438 clase, 3 borradas, 9 agregadas |
Roboflow venia bastante bien (errores: duplicadas, arbitro sin caja al fondo, algun arquero/banca).
Las de dataset/ son 512x512 aplastadas (Roboflow); las demas 1920x1080. Siguiente: armar carpeta de entrenamiento
rfdetr (train = dataset_train + lote_01 + lote_02_noche; valid = dataset_valid + ~15% de los lotes; test = dataset_test).

## 2026-10-31 05:20 - COMPARACION SOLO PRIMER TIEMPO (pedido del usuario), 0-1315 s (mitad del video; sin marcador)
- Deteccion partido entero: normal 126 min (8.3 c/s), optimizada 75.2 min (14.0 c/s) -> 40% mas rapida.
- `pipeline/recortar_cache.py NOMBRE 0 1315` arma el tramo desde la deteccion entera (sin redetectar).
- Corriendo (logs `cache/analizar_cuervos_vs_3_leches_0s-1315s*.log`):
  base `cuervos_vs_3_leches_0s-1315s`, optimizado `..__rapido`, 12 c/s `..__12fps` (video
  `videos/12fps/Cuervos vs 3 Leches.mp4`, deteccion --rapido). Ojo: los 3 comparten CPU/GPU, tiempos aproximados.
- Al terminar: `pipeline/evaluacion/comparar_variantes.py cuervos_vs_3_leches_0s-1315s cuervos_vs_3_leches_0s-1315s__rapido cuervos_vs_3_leches_0s-1315s__12fps`
- Los analisis del partido entero quedaron detenidos (base en tracking paso 3; rapido tras la deteccion).

## 2026-12-07 Kick: título y categoría automáticos (Claude, .claude-tati)

Pedido del dueño: «que el Director ponga automático el título del partido siguiente y la categoría acorde, de
deporte»; la transmisión se hace en **Kick**, con OBS ya conectado a la cuenta de Kick; el Director se usa
**principalmente en el Mac** (app Electron, `apps/escritorio`, empaqueta `apps/lanzador/**`).

Qué se hizo (rama `director-camara-pro-0612`, **sin commit**, `git status` lo muestra):
- `apps/lanzador/kick.mjs` (nuevo): `KickCanal`. OAuth 2.1 de Kick (id.kick.com, código + PKCE S256 + client_secret,
  permisos `user:read channel:read channel:write`); cliente/token/categoría/último título sólo en `.local/kick-*.json`
  (en el Mac, `CERRITOS_LOCAL_DIR` de la app). `ponerTitulo(partido)` → `PATCH https://api.kick.com/public/v1/channels`
  `{stream_title, category_id}`. Categoría: primera con nombre EXACTO entre Sports/Soccer/Football
  (`GET /public/v2/categories?name=`), se guarda; `CERRITOS_KICK_CATEGORIA` (id o nombre) la fija.
  Título = mismo formato que YouTube: «Local vs Visita | Jornada | Liga Cerritos N» (máx. 100).
- `apps/lanzador/kick-api.mjs` (nuevo): `GET /kick/estado`, `GET /kick/callback`, POST (con `X-Cerritos: 1`)
  `/kick/cliente`, `/kick/olvidar-cliente`, `/kick/conectar`, `/kick/desconectar`, `/kick/titulo`.
- `cerritos.mjs`: `KICK` con callback `http://localhost:${PUERTO}/kick/callback`; al pasar OBS a transmitir
  (`StreamStateChanged` y al reconectar) pone el título UNA vez por partido; si Kick falla sólo queda en el log.
- `completo-api.mjs`: `partidoVivo(completos)` exportada = partido siguiente de la liga (`siguientePartido` de
  `youtube-vivo.mjs`: en vivo primero; si no, el primero por jugar desde hace 30 min, hora de Chile; si no hay sesión
  o lista, el elegido en Partido completo). YouTube en vivo usa lo mismo + `videos.update` categoryId 17;
  `GET /youtube/en-vivo/siguiente`.
- `completo-vista.mjs`: bloque «Kick» en Partido completo (app de Kick, Conectar, Poner título ahora, título que se
  va a poner, último puesto) y aviso del próximo título de YouTube. `USO.md`: «Kick: título y categoría automáticos».
- Pruebas: `kick.test.mjs` (4, Kick falso local) y 2 nuevas en `youtube-oauth.test.mjs`. Suite: **366/366**.

Pendiente:
1. El dueño crea la app en kick.com → Configuración → Desarrollador (permisos de canal, redirección
   `http://localhost:8099/kick/callback`), pega Client ID/Secret en el Director del Mac y pulsa «Conectar Kick».
2. Probar con el canal real (la doc de Kick no publica ids de categoría: verificar cuál toma; no está probado contra
   Kick de verdad). Si el Director abre en otro puerto (había otro Cerritos), la redirección cambia.
3. Compilar el Director del Mac (GitHub Actions bloqueado por facturación → `mac/compilar_apps_mac.sh`).
4. Commit cuando el dueño lo autorice.

---

## 2026-10-31 (madrugada)
- lote_01 revisado COMPLETO por Claude (155; 547 cambios de clase) -> `etiquetado/lote_01_revisado/`, en Label
  Studio proyecto 4. Falta revisar dataset/ (train 252, valid 72, test 36).
- Base Cuervos vs 3 Leches: deteccion 126 min (sola, GPU). detectar.py quedo pegado al cerrar (ROCm) 1.5 h;
  analizar.py ahora mata la etapa si el resultado esta y el proceso no termina en 2 min.
  Tracking estimado ~10-13 h (OCR de dorsales; Whisky 120 s tardaba ~35 min). El usuario eligio dejarlo correr.
- Optimizado (`--variante rapido --rapido`) corriendo en paralelo desde 03:58.
- Conducciones agregadas (con_cancha.conduccion, eventos tipo "conduccion", reporte). Regates: despues.
- Velocidad de deteccion (pruebas, `pipeline/evaluacion/prueba_preparar.py`): CPU < 0.2 cuadros/s (> 87 h el partido);
  GPU 8 cuadros/s. Decodificar en GPU (d3d11va/d3d12va/dxva2) MAS LENTO que CPU (~690 cuadros/s, no es cuello);
  convertir en GPU +1-3%; TORCH_ROCM_AOTRITON_ENABLE_EXPERIMENTAL=1 +2-3%; ffmpeg achicando a 576x576 +16% pero
  cambia 10% de las cajas. El modelo mismo (~120 ms/cuadro) es el limite. Siguiente a probar: 12 cuadros/s.

## 2026-10-30 (noche, 23:00-)
- Cancha de noche: PvC 400 aceptadas (2a pasada), primitos 15. 2as pasadas COB_MIN=0.28 de DHvP y PW corriendo.
- `entrenar.py --datos` acepta varias carpetas (dia,noche).
- REPORTE de partido: `pipeline/analizar.py VIDEO [--inicio --fin]` corre las 8 etapas en orden (retoma si se
  corta) y deja `cache/NOMBRE/reporte.txt`: posesion total y por bloques de 5 min, pases acertados/errados,
  remates (al arco/atajados/bloqueados/desviados), recuperaciones. `pipeline/eventos/reporte.py NOMBRE` lo rehace.
  Probado solo en Whisky 600-720 (mismos numeros que antes). NUNCA se corrio el pipeline en un partido entero.
- Partidos de noche en disco: edicion 9 solo los 3 ya usados (+ 2o tiempo de Paltas vs Pulmone). Sin usar:
  `final/Don Hector Vs Paltas.mp4` (noche, ed8) y 2o tiempo de `final/Pulmone vs 3Leches.mp4`. El resto
  (Cuervos vs 3 Leches, Beibilactivos vs UlV, Pulmone Sucio vs Volachos, Volachos vs DH, TresLeches vs Beibi) es de dia.

## 2026-10-30
- Lote de deteccion de NOCHE terminado: `etiquetado/lote_02_noche/` (440 imagenes, 7 partidos, 4670 cajas,
  126 revisadas a mano). El usuario debe revisarlo y subirlo a Roboflow. Detalle y como retomar:
  `etiquetado/_trabajo_noche/NOTAS.md`. Truco: el modelo exportado a ONNX corre 30x mas rapido en CPU.
- Cancha 960x544 entrenada con 709 imagenes reales (sin volteo, lado derecho con sus propias medidas, vistas del
  arco derecho x3). Pesos: `pipeline/cancha/puntos/pesos/mejor.pth` (copias anteriores: parcial_1.pth, parcial_2.pth).
  Error medido en metros: test 0.34 m, valid 0.25 m. Ya sabe que arco defiende cada equipo.
- `cancha_suave.parquet` (suavizado temporal) y `pipeline/eventos/con_cancha.py` (remates). Remates: 1 de 4.
- Conversaciones con el usuario sobre grabacion (ver ESTADO.md, pendiente 4): iPhone 12 sigue la pelota,
  camara fija alta (SE o Nikon D3500 con capturadora + OBS; truco: grabar en la tarjeta para que la Nikon no
  se apague ~60 min).

## 2026-10-29
- Arreglado el "cuelgue" de la deteccion: era KeyError por class_id 9 + procesos de ROCm que no terminan.
- Frentes en paralelo (agentes): equipos (B), tracking (D), pelota (E), cancha (C/C2), evaluacion (G), etiquetado.
- Eventos (frente F, `pipeline/eventos/`): posesion, pases, recuperaciones, pase con la mano, pelota muerta.
  Ajustado con la anotacion del usuario de Whisky 10:17-12:16 -> 22 de 27 pases (81%).
- Nombres corregidos: en Whisky vs Union la Villa, rayas = Whisky (local).

## 2026-10-31
- Cancha dia+noche (cancha_01 + cancha_02_noche, desde dia_1.pth, 20 epocas) -> pesos/mejor.pth (ya lo usa el pipeline).
  Error en metros (antes dia_1 -> ahora): DIA test 0.34 -> 0.37 m (93% -> 87% bajo 0.5 m);
  NOCHE valid 0.45 -> 0.36 m (69% -> 85% bajo 0.5 m, peor imagen 1.27 -> 0.81 m). Se queda el nuevo.
  OJO: medido A MITAD del entrenamiento. FINAL (20:53): DIA 0.35 m (93% bajo 0.5 m, peor 0.54);
  NOCHE 0.33 m (91% bajo 0.5 m, peor 0.85). Detector v3 entrenando desde 20:55 (cache/entrenar_v3.log).
- Lote de dia (lote_03_dia, 204 imagenes) revisado por Claude: 264 cambios de clase, 19 borradas, 11 agregadas.
  Error mas comun: jugadores en cancha marcados banca y arqueros sin clase de arquero. -> dataset_v3
  (train 905, valid 158, test 88). Entrenar detector v3 cuando se libere la GPU.
- Remates por trayectoria calibrados por GPT (7/9, 4 falsos). Pendiente: zona dentro/fuera del area.
- Prueba de calidad de GPT revisando etiquetas: corto por limite de uso de ChatGPT (hasta las 21:41), sin entregar.
