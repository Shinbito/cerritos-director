# Cerritos: Director de escena

Estado final de la tarea, incluidas las correcciones 5–10. No hay controles manuales ni pestaña Gimbal en esta ventana. Los procesos de seguimiento y Bluetooth siguen arrancando sin ventana; el control manual queda en TOKQI. El Director no depende de abrir una pestaña de gimbal.

## Abrir y probar

```powershell
node apps/lanzador/cerritos.mjs
# http://127.0.0.1:8099/

# Pruebas aisladas: no cerrar la app que usa el operador en 8099
node apps/lanzador/cerritos.mjs --sin-dispositivos --puerto 8319
# http://127.0.0.1:8319/

node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs
```

El puerto alterno y el modo sin dispositivos conservan un búfer temporal independiente. `npm test` en `apps/gimbal-director/live` comprueba las reglas existentes. Para cámaras/OBS se necesitan los modelos y las dependencias de live, como antes. Las pruebas no ejecutan detectores ni usan GPU.

Para comprobar ffmpeg/ffprobe con videos sintéticos reales en CPU: `powershell -NoProfile -File apps/lanzador/probar-media.ps1`. Genera un highlight 1080p60 con recorte y lenta, y verifica su duración. Los archivos quedan en `.prueba-media-director2/`, ignorada por git. No se comunica con cámaras, OBS o la liga.

## Indicador del seguimiento (solo lectura)

Sobre la cámara del gimbal se dibuja una flecha cuyo sentido y largo representan pan/tilt. Muestra SIGUIENDO, PELOTA PERDIDA, BUSCANDO · GRAN ANGULAR o QUIETO, junto con pelota detectada, objetivo y predicción. Lee `director.gimbal` del contrato nuevo o `orden` del proceso anterior; no manda movimientos. Si se pierde SSE muestra SIN DATOS. La selección de cámara viene de los metadatos; sin identificador usa la primera cámara.

Abrir `http://127.0.0.1:8319/?demo=1` muestra un ejemplo animado, marcado DEMO, sin dispositivos. El archivo `live/FORMATO_DETECCIONES.md` aún no estaba en este worktree: hay adaptación al contrato pedido y al estado actual, sin modificar la detección. Al arrancar el proceso propio de seguimiento se activa su modo automático sin abrir su panel. El control manual permanece en TOKQI.

## Cámara y grabación

- MJPEG continuo desde cada receptor iPhone, con proxy local sin recomprimir. Las cajas llegan por SSE JSON y se dibujan encima. El video no espera al detector.
- Otras fuentes de OBS: respaldo de capturas de hasta 640 px, como máximo 2 fps. Requiere sharp para reducir la imagen.
- Grabar/Pausar todos o cada iPhone. El estado es el confirmado por el teléfono. Pausar cierra el archivo; Grabar crea otro en Fotos.
- Teclas 1/2: al aire; G: grabar; P: pausar; A: cortes automáticos del Director; V: pedir VAR. Se suspenden atajos mientras se escribe.
- El búfer conserva los cuadros originales del receptor, incluidos 60 c/s cuando los entrega; no genera cuadros interpolados. ffprobe mide duración/fps al archivar cada clip.

## Planilla y sesión

Mock por defecto: correo y clave de prueba; no envía anotaciones a la liga. El selector Real exige sesión explícita. Tokens privados solo en memoria de Node y renovación automática; sin almacenamiento de contraseñas. El VPS exige administrador: aún no ofrece rol planillero.

Google usa PKCE: configurar `CERRITOS_SUPABASE_ANON` o `apps/lanzador/supabase_anon.txt` (ignorado por git), pulsar **Iniciar con Google**, completar en el navegador del sistema y volver a Cerritos. Callback local `/auth/callback`. También se mantiene correo/clave. `CERRITOS_LIGA_MOCK=0` inicia en modo real sin sesión; por defecto o con valor 1 inicia en simulación.

Elegir fixture de la lista, filtrar PRUEBA APP o cargar un ID manual. El reloj consulta ese fixture. Pruebas disponibles según el VPS: **855, 856 y 857**, edición 1, sin dorsales. El botón de reset solo aparece con `es_prueba=true`; restablecer al terminar la sesión. La base del dominio de prueba es la misma que producción: los partidos reales muestran aviso fuerte.

Goles con asistencia, amarilla/roja y MVP; deshacer y restaurar el MVP anterior. Al deshacer un gol se pregunta si se elimina también su clip/captura pendiente. El VPS solo puede deshacer la última tarjeta del tipo para el jugador. Finalizar el reloj no finaliza por sí solo el resultado oficial en el admin.

## Jugadas, goles y repeticiones

**Repetir jugada (guardar)** captura los últimos 15 s de la cámara al aire y la deja en la lista; no sale al aire sola. Cada gol anotado captura su clip tras 5 s, marcado GOL con jugador/minuto. Ambos tiempos se pueden configurar. Autoemitir goles está apagado por defecto.

Todos los clips tienen miniatura, período/minuto, cámara, inclusión en highlight, orden, Lenta, Al aire y Borrar con confirmación. Editar recorte abre un diálogo con vídeo grande, miniaturas, dos manijas y tiempos de inicio/fin/duración. Probar recorte reproduce solo la selección; Guardar genera y confirma el archivo. Cancelar conserva el clip anterior. El original se conserva. Lenta reproduce el tramo final del remate a media velocidad, sin interpolación.

OBS crea la escena Repeticion y sus fuentes. Diseño A: repetición grande/vivo chico; B: vivo grande/repetición chica. Regresa sola a la escena previa al terminar. La cola cede prioridad a un VAR y conserva la repetición pendiente.

## VAR

Pedir VAR abre de inmediato un modal a pantalla completa con «VAR: guardando clip…» y «¿Quién pidió el VAR?». El clip dura **30 s por defecto**; cambia la duración en Ajustes o en el modal. Otro pedido enfoca la misma revisión y nunca crea un clip adicional. Elegir local/visita marca el cronómetro con ese lado; nombres y escudos vienen de la liga (los escudos requieren red o una URL en los datos del partido).

El reproductor HTML5 tiene controles nativos: play/pausa, barra arrastrable, volumen y pantalla completa. Selector 0,25/0,5/1×; espacio reproduce/pausa, flechas saltan ±5 s y coma/punto avanzan un cuadro según los fps medidos. Las pestañas cambian de cámara conservando la posición respecto del final. Si reduces la duración en el modal, «Aplicar duración a este clip» recorta el VAR existente; aumentarla configura el próximo pedido.

**MANTIENE VAR / PIERDE VAR** envían `tenia_razon: true/false`, cierran el modal, reanudan el partido y la grabación. «Poner al aire» es opcional. Antes de elegir equipo se puede cancelar y reanudar sin marcar el VAR. Si la captura falla, el mensaje queda visible y sigue disponible esa salida. En modo Real se necesita sesión para elegir el equipo; por defecto se usa la simulación.

Los VAR archivados se revisan sin cambiar el reloj. Solo el clip activo permite resolver. Cerrar la revisión durante un VAR no lo resuelve: V vuelve a enfocar el mismo modal.

## Archivo y highlight

Archivo permanente: `~/Movies/Cerritos/<fecha> <Local> vs <Visita>/` en Mac; `Videos/Cerritos/...` en Windows. `CERRITOS_CLIPS_DIR` cambia la raíz. Vídeos legibles: `GOL 23' Diego Soto.mp4`, `VAR 12' Cuervos.mp4`, `Jugada 15'.mp4`; los repetidos llevan `(2)`. El recorte reemplaza el mismo nombre. Índice y miniaturas en `.cerritos/`, originales en `.cerritos/respaldo/`. La biblioteca migra los índices anteriores conservando originales y ángulos. El índice JSON guarda tipo, tiempo, jugador/asistencia, cámara, archivos, inclusión, orden y recorte confirmado. Nada se elimina al cerrar.

El highlight se arma **automáticamente** al finalizar el reloj o cerrar el seguimiento del partido. Espera los goles pendientes, toma goles/jugadas incluidos en orden y siempre usa el último recorte confirmado. Armar highlight sirve para rehacerlo; un cambio posterior marca el anterior como obsoleto y ofrece rehacerlo. Se avisa al terminar y aparece la ruta del MP4.

Salida 1080p, a 60 c/s si los clips lo son; placa inicial, rótulos y placa final con resumen, fundidos simples y lenta opcional. FFmpeg trabaja con prioridad baja y dos hilos de CPU en Windows; en Mac usa h264_videotoolbox. Las tareas no bloquean el hilo HTTP.

Diseño oficial según `tareas/DISENO_OBS_VPS.md`: Chrome/Edge sin ventana, CPU, CDP 1280×720 a escala 1,5, fondo transparente; previa/final y barras animadas de `gol-obs.html` superpuestas con ffmpeg. La conversión de autogol distingue beneficiado/autor. Si no se puede ejecutar el navegador o cargar la página, se usa placa simple con paleta de la liga y se deja aviso en el highlight. `CERRITOS_CHROME` permite indicar el ejecutable.

## Comprobaciones y pendientes

Entrega y resultados: `tareas/ENTREGA_GPT_DIRECTOR.md`. Medición sintética reproducible: `node apps/lanzador/medir_vista.mjs --guardar`; no equivale a fps renderizados ni latencia física. Falta revisar navegador, Google real, cámaras/OBS y diseño oficial completo en cancha. No se hicieron escrituras reales ni se inició la GPU durante esta implementación.

## Diseño y comprobación del búfer

HTML, estilos y lógica separados: `director.html`, `director.css`, `director.mjs`, `planilla-vista.mjs`. Archivo cursiva 900, etiquetas Archivo 515 y Arimo desde `fuentes/`, sin Google Fonts ni CDN. Diseño adaptado a 1280×800 y 1920×1080; la revisión visual en navegador sigue pendiente por limitaciones del entorno. Descripción de pantallas en `tareas/ENTREGA_GPT_REDISENO.md`.

`powershell -NoProfile -File apps/lanzador/probar-buffer.ps1` crea fuentes MJPEG de 25 y 60 fps, graba 5 s y comprueba recortes de 2 s en CPU. No fuerza la tasa de salida: el valor 1000 de la entrada MJPEG define una base fina de tiempo; wallclock y passthrough conservan los cuadros que llegan. El recorte decodifica antes de buscar para evitar saltos a fotogramas clave de TS. Resultados en `tareas/VALIDACION_BUFFER_DIRECTOR.json`.
