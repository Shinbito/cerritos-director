# Tarea GPT: Director de escena unico + Grabar/Pausar + VAR automatico + planilla de la liga

Trabajas en `D:\futbol-bot-director` (rama director-app). Escribe en espanol (tambien la interfaz). NO hagas commits
(Claude local revisa y comitea). Otro agente cambia en otra rama la DETECCION/SEGUIMIENTO del gimbal
(`apps/gimbal-director/live/engine.mjs`, la logica de deteccion de `main.mjs`, y un modulo nuevo `prediccion.mjs`):
no reescribas esa logica, solo interfaz y flujo. Hay un archivo a medias `apps/lanzador/flujo.mjs` de un intento
anterior: usalo si sirve o reemplazalo.

## Contexto
App de transmision "Cerritos" (Node, Windows y Mac): `apps/lanzador/cerritos.mjs` sirve la ventana
http://127.0.0.1:8099 con pestanas Gimbal y Director; arranca `apps/gimbal-director/live/prueba_gimbal.mjs`
(panel gimbal, 8095, incluye panel de grabacion de iPhones) y `main.mjs` (director OBS, 8096). Ya existe: VAR por
buffer circular de ffmpeg (`apps/lanzador/var.mjs`), grabacion automatica segun el cronometro de la pagina de la liga
(`apps/lanzador/partido.mjs`, lee GET /api/en-vivo/timer; tests en `partido.test.mjs`), diseno Cerritos Pro.
Lee `apps/LEEME.md`, los .mjs de `apps/lanzador` y `apps/gimbal-director/live`, y `git log -15 -- apps`.

## Pedido del usuario (fallo en la transmision de hoy)
1. **Sin redundancia**: hoy hay pestana Gimbal y ademas el Director tiene otro gimbal. Dejar UNA vista
   "Director de escena" que integre el control del gimbal (flechas/teclado, AUTO, eleccion de camara) dentro del
   director, sin perder funciones.
2. **Botones Grabar y Pausar** en el Director de escena (grabacion de los iPhones como se hace hoy), con estado claro.
3. **Iniciar sesion en ligacerritos** desde la app (admin/planillero) y **planillar ahi**: ventana pequena (panel
   lateral o flotante que no tape las camaras) con el plantel de ambos equipos del partido al aire para anotar
   **goles con asistencia, tarjetas amarilla/roja y MVP**, como el "editar resultados" del admin del sitio, con deshacer.
4. **VAR automatico**: al pedir VAR (desde la pagina o desde la app) se **corta la grabacion**, se saca el clip
   (var.mjs), se **reproduce automaticamente** (en la ventana y/o en una escena "VAR" de OBS por WebSocket con fuente
   multimedia) y al reanudar el partido **vuelve a grabar solo**.

## API de la liga (todavia no llega)
Se le pidio a Claude del VPS el login y los endpoints (ver `tareas/TAREA_VPS_PLANILLA_DIRECTOR.md` en
D:\futbol-bot\tareas). Mientras: modulo cliente `apps/lanzador/liga.mjs` con interfaz clara
(login(email, clave), partidoActual(), plantel(fixture), gol(...), deshacerGol(id), tarjeta(...), deshacerTarjeta(id),
mvp(...), cambiarEstado(estado)) y una implementacion **simulada** (datos de ejemplo; se activa si no hay
credenciales o con CERRITOS_LIGA_MOCK=1). Tokens solo en memoria o en archivo local ignorado por git, nunca en el repo,
y solo se envian al servidor de la liga. Marca con TODO exactamente lo que falta conectar. Las llamadas van desde Node.

## Pruebas
node:test para la maquina de estados del VAR (grabando -> VAR pedido -> corta -> clip -> reproduce -> reanuda -> graba)
y para la planilla con el mock. Los tests existentes (`partido.test.mjs`, `npm test` en live) deben seguir pasando.
Comprueba que `node apps/lanzador/cerritos.mjs` arranca sin OBS ni iPhones y que el HTML servido se ve bien.
Actualiza `apps/LEEME.md`.

## Entrega
Al final escribe `tareas/ENTREGA_GPT_DIRECTOR.md`: que cambio en la interfaz, archivos tocados, como probar,
resultado de los tests, y que queda pendiente del VPS.

## ACTUALIZACION: ya llego la API real del VPS
Esta en `tareas/API_LIGA_VPS.md`. Implementa en `liga.mjs` el cliente REAL contra esa API (login + refresco automatico,
partido, plantel, gol/deshacer, tarjeta/deshacer, mvp, cronometro incl. var y resolver_var) ademas del mock.
**La base es la misma que produccion**: el modo por defecto debe ser el MOCK; el real solo con login explicito en la
ventana, mostrando claramente "MODO REAL: anota en el partido de verdad". NO hagas escrituras reales en tus pruebas
(solo lecturas GET como partidos-hoy y partido?fixture_id=824 si hay red). El VAR desde la app usa accion var/resolver_var.

## ACTUALIZACION 2 (pedido del usuario)
- **Login con Google obligatorio** (el usuario entra con Google, sin contrasena). Deja el boton "Iniciar con Google" en la
  ventana: abre el navegador del sistema y recibe la sesion en un callback local `http://127.0.0.1:8099/auth/callback`
  (OAuth PKCE de Supabase o un endpoint del VPS que redirige con los tokens; el VPS confirmara cual). Implementa la ruta
  del callback y el manejo de tokens de forma que sirva para ambos casos; marca con TODO las URLs exactas hasta que lleguen.
  Mantener tambien email+contrasena.
- Las pruebas de escritura reales se haran en partidos de PRUEBA nuevos de la edicion 1 (los creara el VPS). Permite
  elegir el partido de una lista (partidos-hoy o fixture_id manual) en vez de solo "el partido al aire".

## ACTUALIZACION 3
`tareas/API_LIGA_VPS.md` ya trae el flujo EXACTO de Google (PKCE) y los partidos de prueba (es_prueba, ?pruebas=1,
timer?fixture_id=N, prueba/reset, numero puede ser null). Implementalo tal cual. La anon key publica: leela de una
variable de entorno CERRITOS_SUPABASE_ANON o de un archivo local ignorado por git (no la escribas en el codigo).

## ACTUALIZACION 4 (problema grave de la transmision): imagen atrasada y trabada en el Director
Hoy la ventana muestra las camaras pidiendo `foto.jpg` cada 100-300 ms (main.mjs:75 usa GetSourceScreenshot de OBS por
WebSocket; prueba_gimbal.mjs igual): cada cuadro es una captura JPEG que OBS comprime, pasa en base64 por el WebSocket,
Node la reenvia y el navegador la pide de nuevo. Resultado: llega bastante despues que en OBS y se ve a saltos.
Arreglo pedido para la VISTA (no la deteccion):
- Mostrar cada camara con video en vivo directo del receptor del iPhone: `<img src="http://127.0.0.1:PUERTO/stream.mjpg">`
  (recibir_iphone.py ya sirve MJPEG en 8090, 8091, ...; si hace falta, proxy desde cerritos.mjs para el mismo origen).
  El navegador reproduce MJPEG fluido y con poco retraso. Para camaras que no son iPhone (ej. Nikon en OBS), dejar el
  metodo actual como respaldo, pero a menor resolucion.
- Las cajas de deteccion, el objetivo del gimbal y los puntajes se dibujan en un <canvas> encima del video, con los
  datos que llegan por SSE o WebSocket (JSON chico), sin volver a mandar imagenes.
- Mide antes y despues el retraso (ej. reloj en pantalla filmado, o timestamp en el JSON vs llegada) y los fps de la vista,
  y ponlo en la entrega.

## ACTUALIZACION 5 (pedido del usuario): REPETICION AUTOMATICA DE GOLES en el Director de escena
Misma tecnologia del clip del VAR (buffer circular de var.mjs). Detalle tambien en D:\futbol-bot\ROADMAP.md (seccion
"Transmision en vivo: repeticion automatica de goles").
1. Al anotar un gol en la planilla de la app (POST /api/app/gol, o con el mock), esperar ~5 s (configurable) y sacar clip
   de los ultimos ~12-15 s (configurable) de la camara que estaba al aire en el momento del gol (o la que vio la pelota
   cerca del arco si hay detecciones). Boton manual "Repetir ultimo gol" / "Repetir jugada" tambien.
2. Camara lenta real: el buffer debe grabar a 60 c/s cuando la camara lo entrega (hoy argsBuffer fuerza fps=30) y el clip
   se reproduce a media velocidad (setpts=2*PTS) en el tramo del remate (ej. ultimos 5 s) y el resto a velocidad normal;
   sin interpolar cuadros. Cuidar el costo en el Mac M1 (h264_videotoolbox).
3. Escena "Repeticion" en OBS por WebSocket, con DOS disenos a elegir con un boton en la app:
   (A) repeticion GRANDE + partido en vivo chico en una esquina;  (B) partido en vivo GRANDE de fondo + repeticion en
   ventana chica. Crear/configurar la escena y sus fuentes si no existen (fuente multimedia para el clip, la camara al
   aire como fuente o escena anidada). Rotulo "GOL de #10 Nombre, min 13" con los datos del gol (si numero es null, sin numero).
   Al terminar el clip vuelve sola a la escena anterior. Si se pide VAR o hay otra repeticion en curso, manejar la cola
   sin cortar mal.
4. Tests node:test de la maquina de estados de la repeticion (gol -> espera -> clip -> escena -> vuelta) y de los argumentos
   de ffmpeg; documentar en apps/LEEME.md.

## ACTUALIZACION 6 (pedido del usuario, define el flujo FINAL de "Repetir jugada" y del VAR; reemplaza lo anterior donde choque)
### Repetir jugada (biblioteca de clips)
- Pasa una jugada linda (cano, globito...) -> el operador aprieta "Repetir jugada" -> se guarda un CLIP (de la camara al
  aire, ultimos ~15 s configurables; a 60 c/s) en una lista de "Jugadas guardadas" del Director. NO sale al aire solo.
- Cada clip en la lista: miniatura, hora/minuto del partido, camara, y:
  * EDITAR: recortar inicio y fin (dos manijas sobre una linea de tiempo con vista previa); el recorte se aplica con ffmpeg
    sin recomprimir si se puede (o rapido con videotoolbox), guardando el original hasta confirmar.
  * AL AIRE: lo reproduce en la escena "Repeticion" de OBS (disenos A/B ya pedidos; camara lenta opcional por clip:
    boton "Lenta") y al terminar vuelve sola a la escena anterior.
  * BORRAR (con confirmacion).
- Se pueden acumular varias jugadas; la lista persiste mientras dure el partido (carpeta por partido) y queda para el
  resumen final.
- Los goles anotados en la planilla tambien crean su clip automaticamente en esta misma lista (marcado "GOL", con rotulo);
  la salida al aire automatica del gol queda como opcion (interruptor "Repetir goles automaticamente").
### VAR
- Boton "VAR" (o VAR marcado en la pagina): crea el clip del VAR (ultimos N minutos/segundos configurables) y lo deja
  listo en la lista, marcado "VAR", con el equipo que lo pidio. La grabacion se corta como ya se pidio.
- Cuando llega el profe/arbitro a la cabina: boton "Reproducir VAR" -> el video se ve MAXIMIZADO en la ventana del
  Director (pantalla completa, con controles: pausa, adelantar/retroceder, camara lenta, cuadro a cuadro) y opcionalmente al aire.
- Al final, dos botones grandes: "MANTIENE VAR" y "PIERDE VAR" -> llaman al cronometro de la liga
  (POST /api/app/cronometro accion resolver_var {"tenia_razon": true|false}: mantiene = true, pierde = false; con el mock
  si no hay sesion), cierran el VAR, reanudan el partido y vuelve a grabar automaticamente.
Tests de la lista de clips (guardar, recortar, al aire, borrar, varios) y del flujo VAR completo con el mock.

## ACTUALIZACION 7 (pedido del usuario): guardar SIEMPRE los clips y armar el HIGHLIGHT del partido
- Todos los clips (goles, jugadas guardadas, VAR) quedan guardados de forma PERMANENTE en disco, en una carpeta por partido
  (ej. ~/Movies/Cerritos/<edicion>/<fecha> <Local> vs <Visita>/, Windows: Videos), con un indice JSON
  (tipo gol/jugada/var, minuto, periodo, jugador/asistencia si es gol, recorte aplicado, camara, archivo). No se borran al
  cerrar la app; "Borrar" en la lista pide confirmacion.
- Boton "Armar highlight" en el Director (durante o al final del partido): junta en orden cronologico los clips marcados
  (por defecto todos los goles + las jugadas guardadas; casillas para incluir/excluir y reordenar), respetando el recorte
  de cada uno, con una placa al inicio (escudos/nombres de equipos, marcador final, fecha) y rotulos por clip
  ("GOL de Nombre, min 13" / "Jugada"), transiciones simples y la lenta opcional del remate. Sale un MP4 1080p
  (60 c/s si los clips lo son) listo para subir; usar ffmpeg (videotoolbox en Mac). Que no bloquee la transmision
  (prioridad baja / hacerlo despues del partido si el Mac va justo).
- Tests del indice y del armado (lista de entradas ffmpeg / concat) con clips sinteticos cortos.
- AUTOMATICO (aclaracion del usuario): el highlight se arma SOLO, sin apretar nada, cuando el cronometro del partido
  pasa a "finalizado" (o al detener la grabacion por fin de partido): todos los goles + jugadas guardadas, en orden.
  El boton "Armar highlight" queda solo para rehacerlo a mano (por ejemplo despues de recortar o quitar clips). Avisar en la
  ventana cuando este listo y donde quedo el archivo.

## ACTUALIZACION 8 (pedido del usuario): los GOLES con la MISMA mecanica que las jugadas
Al anotar un gol en la planilla se crea su clip en la lista de "Jugadas guardadas" (marcado GOL, con rotulo del goleador y
minuto), con los MISMOS botones que cualquier jugada: EDITAR (recortar), AL AIRE (con Lenta y disenos A/B) y BORRAR.
Por defecto el gol NO sale al aire solo: el operador lo recorta y aprieta "Al aire" (el interruptor "Repetir goles
automaticamente" queda apagado por defecto). Si se deshace el gol en la planilla, preguntar si borrar tambien su clip.
- El highlight usa SIEMPRE la version recortada por el operador (la ultima edicion de cada clip); si un clip se recorta despues de armado el highlight, ofrecer rehacerlo.

## ACTUALIZACION 9: diseno oficial para el highlight (y rotulos de gol en repeticiones)
Ver `tareas/DISENO_OBS_VPS.md`: la placa inicial (ver=previa), la placa final con resumen (ver=final) y la barra de gol
se renderizan desde https://ligacerritos.cl/gol-obs.html con Chrome sin ventana (viewport 1280x720, escala 1.5 ->
1920x1080, fondo transparente) y se superponen al video con ffmpeg. Usa ese metodo (Puppeteer/CDP o chrome-headless-shell;
busca Chrome/Edge instalado en Mac/Windows; si no hay, cae a una placa simple propia con los mismos colores y letras).
Highlight: placa previa al inicio, cada gol con la barra oficial animada sobre su clip, placa final con resumen al cierre.
Ojo con la convencion invertida de equipo en autogoles entre goles_obs y /api/app.

## ACTUALIZACION 10 (CORRECCION IMPORTANTE del usuario, reemplaza el punto 1 del pedido original)
NO integrar el gimbal dentro del Director. La app/pestana del GIMBAL que ya existe funciona bien y se queda tal cual
(separada). Lo redundante era el gimbal que aparece DENTRO del Director: QUITALO del Director.
En el Director solo se AGREGAN los botones GRABAR y PAUSAR (ademas de planilla, VAR, jugadas/goles y highlight).
Si ya moviste controles del gimbal al Director, revierte eso y deja la pestana Gimbal como estaba en el commit base
(e746ea4), salvo correcciones necesarias para que siga funcionando.
- Partidos de prueba listos: 855, 856, 857 (ver API_LIGA_VPS.md). Agrega en la app un boton "Resetear partido de prueba" visible solo si es_prueba=true.
- A FUTURO la pestana "Gimbal" de la ventana Cerritos va a desaparecer (el gimbal se maneja en su propia app). No inviertas en ella; deja el codigo de modo que quitarla sea simple (ej. una opcion/constante que la oculte) y que nada del Director dependa de esa pestana.
- CAMBIO: QUITA la pestana "Gimbal" de la ventana Cerritos EN ESTA PASADA (pedido del usuario). Ojo: solo la pestana/UI; el proceso de seguimiento del gimbal (prueba_gimbal.mjs / gimbal_ble.py en Windows) debe seguir arrancando y funcionando sin ventana, porque el seguimiento automatico lo usa (el otro agente lo esta unificando en main.mjs). El control manual del gimbal queda en su propia app (TOKQI en el Mac). Documentalo en apps/LEEME.md.
