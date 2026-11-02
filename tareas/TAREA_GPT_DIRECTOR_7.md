# Tarea GPT: Director — correcciones VISUALES de la planilla (feedback real del usuario)

Sin commits. Empieza despues de TAREA_GPT_DIRECTOR_6.md. Captura del usuario de como se ve HOY la planilla en el panel
(ancho ~440 px): tareas/capturas_admin/app-planilla-usuario-1.png. Referencia de como DEBE verse: capturas de
tareas/capturas_admin/admin-824-*.png. Problemas vistos por Claude en la captura del usuario:
1. Titulo "PLANILLA DEL PARTIDO" cortado arriba (sale del panel).
2. Controles sin estilo y amontonados: texto suelto "CRONOMETRO SIN INICIAR (1° 0:00)", chips de VAR que se parten en
   dos lineas ("Cuervos: VAR DISPONIBLE ↶ Corregir 3 Leches: / VAR DISPONIBLE ↶ Corregir"), botones del cronometro en
   varias filas desparejas, link subrayado "Abrir planilla en otra ventana" pegado a un boton.
3. "Restablecer partido de prueba" aparece en Simulacion (solo en partido PRUEBA APP en modo real; en simulacion,
   "Reiniciar simulacion" chico en ajustes).
4. Sesion/modo/elegir partido ocupan la parte de arriba: moverlos a una barra compacta o a un menu (⚙), dejando arriba lo
   que se usa en el partido.
5. Debe verse como la captura del admin: cabecera NEGRA con el cronometro grande centrado en caja con borde, chips de
   VAR en una fila (pastillas con borde amarillo, "< CORREGIR" al lado), marcador "Cuervos 0 – 0 3 Leches" en Anton
   cursiva blanco con los numeros grandes, y debajo la seccion clara "ALINEACION Y GOLES" en DOS COLUMNAS (en 440 px:
   pestanas Cuervos | 3 Leches, o columnas compactas) con filas de jugador como el admin (N°, nombre, chip negro ⚽ n,
   tarjetas). "+ GOL (AUTOR DESCONOCIDO)" y "+ AUTOGOL" como botones de ancho completo con borde (no gigantes).
6. Botones del cronometro como grupo segmentado de una fila: ▶ INICIAR | ⏸ PAUSAR | ENTRETIEMPO | FINALIZAR.
7. Probar en 3 anchos del panel: 380, 440 y 600 px, y en ventana aparte ("Abrir planilla en otra ventana" = boton secundario
   con icono, no link). Si no puedes capturar con navegador, construye la vista con HTML+CSS que replique la estructura del
   admin y describe en la entrega como queda en cada ancho.
Entrega en tareas/ENTREGA_GPT_DIRECTOR.md (seccion "Planilla visual").
- NO revertir: liga.mjs ya apunta a PRODUCCION por defecto (Claude, 02-11) y los tests usan https://ligacerritos.cl.

## TAMBIEN (quedaron pendientes de la sexta pasada): puntos D y E de TAREA_GPT_DIRECTOR_6.md
D. ventana chica del partido en vivo NEGRA en la escena "Repeticion" de OBS. E. camaras cruzadas (con UN iPhone, Al aire de
"iPhone 2" sacaba la escena del iPhone 1) + pantalla "Asignar camaras" por UDID. Hazlos PRIMERO (son bugs de transmision).
- AL SUBIR A YOUTUBE: llamar POST /api/app/partido/youtube {fixture_id, youtube_id, titulo} (ver tareas/TAREA_VPS_REVISOR_REMATES.md en D:\futbol-bot) para que el video quede en la pagina del partido y el bot pueda cargar candidatos.

## AGREGADO (usuario, 02-11): video del PARTIDO COMPLETO con animacion de inicio y final + highlights para INSTAGRAM
1. Partido completo (ya existe recibir/unir/subir de la sexta pasada): al unir 1T + 2T, agregar una ANIMACION DE INICIO y
   una de FINAL que el usuario va a entregar (archivos de video; dejar carpeta configurable
   `apps/lanzador/animaciones/inicio.*` y `final.*`, cualquier formato que lea ffmpeg, con o sin audio). Normalizar
   resolucion/fps/audio para concatenar sin saltos (recomprimir solo las animaciones si hace falta, el partido sin
   recomprimir si se puede). Si no hay animaciones, unir igual. Luego subir a YouTube (lo ya hecho).
2. Los HIGHLIGHTS ya NO van a YouTube: se exportan para INSTAGRAM: Reel vertical 1080x1920 (9:16) <= 90 s (y opcion
   cuadrado 1080x1080). Recorte vertical siguiendo la pelota/jugada (usar detecciones si existen; si no, centro) y los
   rotulos adaptados al vertical. Boton "Exportar para Instagram" que deja el MP4 en la carpeta del partido y "Abrir carpeta".
   (Subida automatica a IG queda fuera: la API de Instagram exige cuenta Business y app de Meta; dejar anotado.)
Tests de la concatenacion con animaciones sinteticas y del armado vertical.
3. (usuario) RESUMENES en el video del partido completo: orden final =
   [animacion inicio] + 1T + [RESUMEN 1T ~5 s] + 2T + [RESUMEN FINAL ~5 s] + [animacion final].
   Resumen 1T = placa `https://ligacerritos.cl/gol-obs.html?fixture=<ID>&ver=entretiempo&render=1` (cuadroEntretiempo) y
   resumen final = `...&ver=final`, renderizadas a 1920x1080 con Chrome sin ventana (viewport 1280x720, escala 1.5, ver
   tareas/DISENO_OBS_VPS.md) sobre fondo (ultimo cuadro del tiempo desenfocado u oscuro), duracion configurable (5 s por
   defecto). Ademas, en la grabacion: al pasar a ENTRETIEMPO y al FINALIZAR, seguir grabando 5 s antes de cortar
   (configurable) para que el cierre no quede cortado de golpe.
4. (usuario) Animaciones listas: apps/lanzador/animaciones/inicio.mp4 y final.mp4 (la MISMA, 3,4 s, 1920x1080 30 c/s con audio: convertir a los fps/audio del partido al unir). Los RESUMENES de entretiempo y final: usar la placa de la pagina via la API/gol-obs.html (ver=entretiempo / ver=final), no dibujarlos aparte.
5. (usuario) IMPORTAR VIDEOS YA GRABADOS (prueba con los del domingo): boton "Importar videos del partido" que acepta
   archivos sueltos y los ordena por nombre, con este formato:
   "<AAAA-MM-DD> <Local> vs <Visita> - 1T.mp4", "... - 1T (2).mp4" (si el tiempo quedo en varias partes), "... - 2T.mp4".
   Si no siguen el formato, mostrar la lista para asignar 1T/2T y el orden a mano. Partes del mismo tiempo se unen sin
   resumen entre ellas; el resumen va solo entre 1T y 2T y al final. Luego el mismo flujo: animaciones + resumenes + YouTube.
   PRECISION (usuario): la app debe NOMBRAR e importar los videos SEGUN EL FIXTURE de la liga: al grabar (y al recibir/importar) el archivo se llama con los nombres EXACTOS de los equipos del fixture (GET /api/app/partido: equipo_local/equipo_visitante, edicion, etapa) y el fixture_id queda en el indice del partido. Al importar sueltos, el usuario elige el partido de la lista del fixture (partidos-hoy o por fecha/jornada) y la app renombra los archivos a "<AAAA-MM-DD> <Local> vs <Visita> - 1T.mp4", etc. No depender de que el usuario escriba bien los nombres.
6. (usuario) RECORTAR antes de unir: los videos del iPhone vienen EN CRUDO (sobra antes del saque, despues del final, pausas). En el flujo de "Unir partido"/"Importar", cada parte se puede recortar (inicio y fin) con el MISMO editor de recorte de los clips (reproductor normal + linea de tiempo con miniaturas + manijas + "Probar"), y opcionalmente QUITAR tramos intermedios (ej. una pausa larga). Recorte sin recomprimir si se puede (cortes en keyframes con aviso; si el usuario pide corte exacto, recomprimir solo los bordes). Vista previa del resultado final (orden: animacion, 1T..., resumen, 2T..., resumen, animacion) antes de unir y subir.
7. (usuario) ORGANIZACION en PESTANAS nuevas del Director: pestana "YouTube" (importar/recibir videos del partido, recortar partes, quitar tramos, animaciones + resumenes, vista previa, unir y subir a YouTube, progreso y link final) y pestana "Highlight" (jugadas y goles guardados, editar/recortar, orden e inclusion, exportar Reel vertical para Instagram y cuadrado, abrir carpeta). La vista principal del Director queda para la transmision en vivo (camaras, al aire, grabar/pausar, VAR, repetir jugada, planilla). Mover ahi lo que ya existe, sin duplicar.
8. (usuario) CALIDAD SIEMPRE MAXIMA, lo mas parecida al original del iPhone y con la MAYOR cantidad de fps:
   - Partido completo: sin recomprimir (copia del original); animaciones/resumenes convertidos al MISMO codec, resolucion,
     fps (60) y audio del original del iPhone.
   - Highlights y Reels: cortar desde la GRABACION ORIGINAL del iPhone (no del buffer del VAR) cuando ya este copiada al
     Mac, usando los tiempos de cada clip; el buffer solo para la repeticion al aire durante el partido. Mantener 60 c/s
     (nunca bajar fps; la lenta a 0.5x de un original de 60 queda en 30 reales sin inventar cuadros), misma resolucion
     y codec del original (HEVC si el iPhone graba HEVC), calidad alta: x264/x265 software CRF 16-18 preset slow (o
     VideoToolbox con bitrate >= el del original, ej. 40-50 Mbps a 1080p60) — la que mas se acerque al original.
   - Sin selector "rapida": siempre maxima. Mostrar en la entrega los bitrates/fps del original vs exportado.
