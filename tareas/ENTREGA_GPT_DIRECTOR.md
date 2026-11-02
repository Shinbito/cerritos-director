# Entrega Director — TAREA_GPT_DIRECTOR_5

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
