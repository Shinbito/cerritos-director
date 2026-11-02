# Tarea GPT: PARTIDO COMPLETO -> unir y SUBIR A YOUTUBE automaticamente (lado Mac / app Cerritos)

## PRIMERO (pedidos del usuario, antes que lo de YouTube)
A. **Entretiempo = PAUSAR la grabacion**: cuando el cronometro de la liga pasa a "entretiempo" la app PAUSA la grabacion
   (lo mismo que el boton Pausar; cierra el archivo del 1T) y al iniciar el 2T vuelve a GRABAR sola. Revisa que el flujo
   nuevo del Director (flujo.mjs / partido.mjs / iphones.mjs) lo haga de verdad, que el boton muestre el estado
   "PAUSADO - ENTRETIEMPO", y que funcione igual con el mock y con /api/en-vivo/timer?fixture_id=N. Test.
B. **Planilla del partido EXACTAMENTE igual a la del admin del sitio**: copia la interfaz de planillar de
   tareas/diseno_ligacerritos/partido-detalle.html (la seccion del admin para editar resultados: marcador, listas de
   jugadores por equipo, goles/asistencias, tarjetas, MVP, botones y como se ven) con su mismo HTML/CSS (estilos de
   estilos-comunes.css y los <style> de esa pagina), mismas etiquetas, orden, colores e interacciones; solo cambia que
   llama a nuestra API local en vez de Supabase. Saca captura de la pagina real (ligacerritos.cl/partido-detalle.html con
   un fixture finalizado, ej. ?id=824 si aplica, sin login se vera lo publico; usa el HTML descargado para la parte admin)
   y de tu version lado a lado en tareas/capturas/ y ajusta hasta que se vean iguales. En la ventana del Director va como
   panel lateral desplegable o ventana aparte (boton "Planilla"), sin tapar las camaras.


Worktree D:\futbol-bot-director, sin commits. Empieza despues de terminar TAREA_GPT_DIRECTOR_5.md.
Contexto: cada iPhone graba en local 1080p60 segun la botonera de la liga (1T y 2T = 2 archivos, ver partido.mjs). El
lado iPhone (mandar el archivo grabado al Mac por el mismo tunel USB al cerrar cada grabacion) lo hace OTRO agente en la
rama vivo-mac (apps/iphone-obs/...): coordina el protocolo en `apps/iphone-obs/protocol/TRANSFERENCIA.md` (si no existe
aun, propon el formato ahi: anuncio {nombre, bytes, sha256, fixture, periodo}, envio por bloques reanudable con ACK, y
confirmacion para que el iPhone pueda marcar el archivo como copiado). Aqui haces:
1. Recepcion: el receptor/cerritos guarda el archivo en la carpeta del partido ("<fecha> <Local> vs <Visita>/partido/"),
   verifica tamano y sha256, muestra progreso en el Director (MB/s, minutos restantes), reanuda si se corta.
2. Al finalizar el partido (cronometro "finalizado") y con 1T y 2T recibidos: unir con ffmpeg SIN recomprimir (concat
   demuxer; si los parametros difieren, recomprimir con videotoolbox) -> "<fecha> <Local> vs <Visita> - Partido completo.mp4";
   opcional: placa inicial/final de gol-obs.html (como el highlight).
3. SUBIR A YOUTUBE: YouTube Data API v3 con OAuth del canal de la liga (flujo de app instalada con loopback
   http://127.0.0.1:8099/youtube/callback + PKCE; client_id/secret en archivo local ignorado por git; refresh token en
   el llavero del sistema o archivo local ignorado). Subida reanudable (resumable upload) con progreso y reintentos.
   Titulo "<Local> vs <Visita> | <Etapa> | Liga Cerritos <edicion>", descripcion con marcador y goles (de la planilla),
   playlist por edicion opcional. Privacidad configurable (por defecto "no listado"). OJO documentar: los proyectos de
   Google Cloud NO verificados solo pueden subir videos PRIVADOS hasta pasar la auditoria de la API de YouTube.
   Cuota: cada subida ~1600 unidades de 10.000/dia.
   Tambien subir el highlight (opcional, casilla).
4. Opcional (casilla): mandar el link de YouTube a la cola de analisis del VPS (API publica /api/partidos, ver
   D:\futbol-bot\tareas\TAREA_VPS_INTEGRACION.md) para que el bot lo analice solo.
5. Todo con botones en el Director: "Recibir videos", "Unir partido", "Subir a YouTube" y un modo automatico
   (encadenado) con estado visible; nunca bloquear la transmision (prioridad baja; si hay otro partido al aire, esperar).
Tests node:test con archivos sinteticos (recepcion por bloques, reanudacion, concat, armado de la subida con un servidor
falso de YouTube). Documenta en apps/LEEME.md y USO.md. Entrega en tareas/ENTREGA_GPT_DIRECTOR.md (seccion nueva).

NOTA para B (planilla): la vista de planillar es solo para admins: no se puede capturar sin sesion. El HTML descargado
(tareas/diseno_ligacerritos/partido-detalle.html) SI trae el codigo de la parte admin (clases admin-*, planilla,
planillero; oculto para no admins): replica desde ese codigo. Las capturas reales como admin las deja el usuario en
tareas/capturas_admin/ (usalas como referencia visual principal si existen); si Claude del VPS manda el codigo, estara
en tareas/ADMIN_PLANILLA_VPS.md.

ACTUALIZACION de B: tareas/diseno_ligacerritos/partido-detalle.html esta RE-DESCARGADO (02-11, version de produccion
con el cambio de hoy). Para VER la vista admin sin sesion: copia local que fuerce `ES_ADMIN=true` (asi lo hizo el VPS)
abriendo `partido-detalle.html?fixture=824&modo=editar` (datos publicos de Supabase) en Chrome headless y captura:
vista completa, modal "¿Quien jugo este partido?" (alineacion), modal de asistencia al anotar gol, tarjetas y MVP.
Flujo admin: Alineacion -> tarjetas de jugador -> gol con modal de asistencia -> tarjetas -> jugadas -> MVP.
NUEVO en produccion: en el modal de Alineacion cada jugador tiene casillero "N° camiseta" (58x34 px) que guarda
planillas_equipos.numero_camiseta; al marcar un jugador sin numero el cursor salta a su N° y Enter guarda. Replicalo
(si /api/app no tiene endpoint para numero_camiseta, dejalo en la UI con TODO y anotalo en la entrega para pedirlo al VPS).

CAPTURAS REALES DE ADMIN (las bajo el usuario): tareas/capturas_admin/ (admin-824-escritorio.png = vista completa,
admin-824-asistencia.png = modal "GOL DE <JUGADOR>" con lista "Sin asistencia" + companeros, admin-824-alineacion.png,
admin-824-movil.png, admin-855-escritorio.png). Lo que Claude vio y debe quedar IGUAL en la planilla de la app
(componentes, en este orden, adaptado a panel lateral):
1. Cabecera oscura: cronometro grande ("CRONOMETRO FINALIZADO (2° 22:53)"), chips de VAR por equipo
   ("DON HECTOR FC: VAR DISPONIBLE" + "< CORREGIR"), marcador "Local 4 – 3 Visita" en Anton cursiva, estado (select).
2. "ALINEACION Y GOLES": dos columnas (una por equipo, titulo en Anton cursiva subrayado), boton "ALINEACION" (abre el
   modal "¿Quien jugo este partido?" con N° camiseta). Cada fila: casillero N°, nombre, chip negro "⚽ n" con "–" para
   restar (click en el chip suma gol -> modal de asistencia), icono tarjeta amarilla y roja (marcadas si tiene),
   insignias chicas (MVP/amarillas). Debajo: "+ GOL (AUTOR DESCONOCIDO)" y "+ AUTOGOL (AUTOR DESCONOCIDO)" (rojo).
3. Modal de gol: borde amarillo, titulo "GOL DE <NOMBRE>" en Anton cursiva, boton cerrar ×, opcion punteada
   "⚽ Sin asistencia" y botones-lista con los companeros.
4. "JUGADAS DESTACADAS" (lista editable: minuto, segundo, jugador, autogol, asistencia, borrar) — en la app puede ir
   plegada.
5. "ARQUERO" por equipo: arquero actual ("ATAJANDO"), "SALIO DEL ARCO", "DESHACER ULTIMO".
6. "PODIO MVP": recomendado (TOP1..TOP3 con puntos) y 3 selects 10/5/3 pts.
(El "MVP 2.0" de votos por planilla y el "Resumen estadistico" pueden ir en una pestana secundaria o quedar fuera.)
Fondo claro de la seccion con textos oscuros como en la captura, cabecera negra con amarillo #F7B618.

C. (pedido del usuario, depende del VPS) GOL DE AUTOR DESCONOCIDO DIFERIDO: en la planilla de la app, un gol anotado sin
   autor queda "pendiente de autor" (contador de 3 min visible); boton para completar autor + asistencia y GUARDAR, que
   llama PATCH /api/app/gol/{id} {jugador, asistencia} (lo esta agregando el VPS; ver tareas/API_LIGA_VPS.md cuando llegue;
   mientras, en el mock). Al guardar, el clip del gol en la lista toma el nombre y rotulo del autor.

D. BUG URGENTE (lo vio el usuario en OBS): en la escena "Repeticion" el partido en vivo chico queda NEGRO.
   Claude reviso con obs-websocket: el clip se veia sin escalar (1080x1920 en vertical) y "Cámara 1" (escena anidada) quedaba
   en 1344,734 sin limites -> casi todo fuera del lienzo. Claude ya puso a mano limites (repeticion 1920x1080 SCALE_INNER en 0,0;
   vivo 576x324 en 1320,724) y probo tambien la fuente "IPhone 1" directa (item 4) en vez de la escena anidada (item 3, apagado),
   pero en GetSourceScreenshot de "Repeticion" la ventana chica SIGUE NEGRA aunque "IPhone 1" sola si se ve. Investiga y
   arregla en obs-repeticion.mjs (orden de capas: la repeticion debe ir DEBAJO del vivo chico; fuentes navegador que no
   renderizan en escenas no activas; usar la fuente de la camara al aire o la escena anidada segun funcione; verifica con
   GetSourceScreenshot de la escena y deja una prueba). Disenos A y B deben verse bien con clips verticales y horizontales.

E. BUG (usuario): "las camaras estan invertidas": en el Director, poner AL AIRE el "iPhone 2" saca en OBS la camara que esta
   grabando (deberia ser al reves). Mapeo actual: config.dos.json iphone1 -> escena "Cámara 1" / fuente "IPhone 1" / 8090;
   iphone2 -> "Cámara 2" / "IPhone 2" / 8091; cerritos.mjs asigna puertos a los iPhones por ORDEN de deteccion USB
   (CAMARAS.puertos(), etiqueta 'iPhone '+(i+1)), asi que el nombre puede no coincidir con el telefono fisico ni con la escena.
   Revisa de punta a punta (tarjeta del Director -> id -> escena OBS -> fuente -> puerto -> telefono) y corrige.
   Ademas: identificar cada iPhone por su UDID/nombre del dispositivo y guardar la asignacion (iPhone fisico -> Camara 1/2,
   escena, puerto) en un archivo local editable desde la app ("Asignar camaras": mostrar la imagen en vivo de cada una y
   elegir cual es Camara 1/Gimbal y cual Camara 2), para que no se inviertan al reconectar. Test.
   Y que soporte N camaras (minimo 4), no solo 2: cada iPhone nuevo que se conecte aparece en "Asignar camaras" para darle
   nombre y escena (crear la escena/fuente en OBS si falta), con su buffer de VAR y tarjeta en el Director. Medir y
   documentar el costo por camara (CPU/RAM: receptor + ffmpeg del buffer + vista) para saber cuantas aguanta el M1 de 8 GB.
   DATO: el usuario tiene UN SOLO iPhone conectado (receptor 8090). Aun asi, poner al aire "iPhone 2" en el Director sacaba en OBS la imagen de ese unico iPhone (escena "Cámara 1"): el Director esta cruzando tarjeta/escena. Reproducelo con un solo receptor y corrigelo; con una camara ausente, su tarjeta debe decir "sin camara" y su boton Al aire debe estar deshabilitado.
