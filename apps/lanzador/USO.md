# Cerritos · Guía de cabina

## Director estilo OBS (08-12-2026)

- **Izquierda (Preparar):** elige una cámara, escena, repetición o highlight y revísalo. Nada sale hasta pulsar **Sacar al aire** (tecla T).
- **Derecha (Al aire):** lo que está saliendo por OBS. Teclas 1 a 9: cámara directa al aire.
- **iPhones conectados:** sin marcar «Grabar en el celu», ese teléfono sólo da imagen.
- **VAR (tecla V):** abre la revisión en otra ventana y pone al aire el cartel «Revisión de VAR». La liga pasa a VAR al elegir qué equipo lo pidió.
  «Transmitir el análisis» muestra al público tu revisión; al resolver, vuelve lo que había.
- **Repeticiones:** salen con los marcos «Repetición» y «En vivo».

## Partido automático (FASE B)

- **INICIO** en la planilla: graban los dos iPhones (gimbal = el de seguimiento en Asignaciones; el otro = cámara fija).
  **VAR**, **ENTRETIEMPO** o reloj pausado cierran el tramo; al seguir se abre otro. Cada tramo queda anotado por
  cámara y periodo (caja «Partido automático» del Director). Si la app se cierra, al abrirla sigue el mismo partido.
- Copia en el PC: los trozos del búfer del VAR de cada cámara que caen en un tramo se guardan en
  `<partido>/.cerritos/pc/`. Con ellos se arma el partido aunque el iPhone no entregue su archivo.
- **¿Hago un corte?** aparece cada 7 min de grabación: esperar que la pelota salga y pulsar **Sí, cortar** (los dos
  iPhones cierran y vuelven a grabar al tiro); **Ahora no** pregunta de nuevo en 1 min. Cada cápsula de la cámara fija
  queda en `<partido>/camara_fija/capsulas/` con su `.json` y, con **Link de subida al VPS** configurado (link firmado,
  puede llevar `{nombre}`), se sube sola.
- **Entretiempo**: se arma y compila solo el highlight del 1T (goles y jugadas del 1T, nunca el VAR) en la pestaña
  Highlight (`Highlight 1T.mp4`). Revisarlo ahí, compilar de nuevo si se cambió y **Pasar highlight al aire** (escena
  «Highlight» de OBS; vuelve sola al terminar o con **Volver al partido**).
- **FINALIZAR**: la app pasa sola a la pestaña YouTube con la línea armada (inicio, 1T, entretiempo + resumen del 1T,
  2T, resumen final, cierre; sólo el gimbal; marcador en la imagen) y pregunta **Subir a YouTube** / **Seguir
  editando** / **Descartar**, con la lista de tramos que faltan y huecos (marcados ▲ en la regla).
  **Rearmar la línea** usa los MOV del iPhone importados si su hora calza con cada tramo (±20 s).
- **Enviar al bot**: une la cámara fija completa (sin marcador ni animaciones) en
  `<partido>/camara_fija/<partido> - camara fija.mp4` + `camara_fija.json` (fixture, tramos, pausas por VAR) y la anota
  en `.local/cola-bot.json` con el comando `python pipeline/analizar.py "<video>"`.

## Pestaña YouTube en orden (08-12-2026)

Esto reemplaza lo que más abajo se diga de **Unir partido**, **Vista previa final**, **Ver orden de montaje** e **Importar videos del partido**.

1. **Partido**: pulsa la jornada y después el partido (o el día en **Calendario**).
2. **Mesa de trabajo**: **Importar videos** los deja en la mesa. Pásalos a la línea con **+ A la línea** o arrastrándolos.
3. **Línea**: goles y tarjetas se arrastran a su momento real. Con tu confirmación, el nuevo minuto también se guarda en la liga. Los resúmenes se rehacen
   solos; **Rehacer resúmenes** además vuelve a leer la liga.
4. **Exportar**: **Compilar video** primero; después **Highlight del partido** o el de cada equipo.
5. **YouTube**: **Iniciar sesión**, **Subir video**, **Subir todos los videos de la fecha**.

Transmisión en vivo, Kick, privacidad, playlist y cliente de Google están en **Otras opciones**, al final.

## Editor con línea de tiempo (YouTube y Highlight)

En **YouTube**, después de **Cargar partido**, la sección **2. Editar el partido (línea de tiempo)** permite: **Importar videos del PC** (botón o arrastrar varios MOV/MP4; en la app de escritorio se usan en su lugar, sin copiar), revisarlos con el cabezal, **Dividir** (S), **Borrar** (Supr), recortar arrastrando los bordes, reordenar arrastrando, Zoom, **Deshacer/Rehacer** (Ctrl+Z / Ctrl+Y) y **Pegar animación de entretiempo** (E). La animación inicial y la final se ponen solas (casillas para quitarlas). **Compilar video** muestra %, etapa, tiempo restante y **Cancelar**; **Subir a YouTube** muestra %, MB, MB/s y el enlace. En **Highlight**, la misma línea arma goles y jugadas (sin VAR) con transiciones 1→5 (`animaciones/transiciones/`). Paso a paso: `tareas/ENTREGA_EDITOR_TIMELINE.md`. Prueba: `node apps/lanzador/probar-editor.mjs <largo.mov> <corto.mov>` contra una instancia aislada (8199, `--sin-dispositivos`).

### Marcador igual al de Kick y animaciones de resumen (08-11-2026)

- **Marcador en la imagen** (casilla del editor, activa por defecto): se quema la MISMA página del marcador de OBS/Kick
  (`ligacerritos.cl/gol-obs.html`, con escudos y nombres cortos del VPS), renderizada en Chrome/Edge sin ventana y superpuesta
  con ffmpeg (`marcador-html.mjs`): mismo diseño, letras, colores, posición, reloj (con el latido del punto), destello GOL y
  barras de gol. Queda en `<partido>/.cerritos/marcador/*-kick.mp4`. La vista previa del editor muestra esa misma página
  sobre el video. Los videos grabados por OBS (índice de OBS o nombre `AAAA-MM-DD HH-MM-SS`) no reciben otro marcador.
  Sin Chrome/Edge o sin conexión se usa el marcador nativo de respaldo y la compilación lo avisa.
- **Entretiempo**: «Pegar animación de entretiempo» (y la línea automática) usa la animación con el resumen del 1T y logo
  de Liga Cerritos. **Final**: antes de la animación del logo (`final.mp4`) va sola la animación con el resumen del partido.
  Estadísticas del bot opcionales: `estadisticas-1T.json` / `estadisticas.json` en la carpeta del partido.
- Pruebas: `node apps/lanzador/probar-marcador-html.mjs <video> <carpeta>` (compara con la página) y
  `node apps/lanzador/probar-marcador-resumen.mjs <video> <trabajo> <capturas> [estadisticas.json]` (compila de punta a punta).

## Director 8: videos ya grabados

La ventana tiene tres vistas. **Director** conserva cámaras, grabación, VAR, planilla y el panel **Repetición** (REPETIR JUGADA, Repetir último gol, diseño, segundos de clip, espera tras gol y repetición automática de goles). **YouTube** prepara el partido completo. **Highlight** edita las jugadas y exporta Instagram; los highlights no se suben a YouTube.

1. En YouTube, pulsa **Actualizar fixture**, elige el partido de la jornada y **Cargar partido** (si es de otra jornada, escribe el ID del fixture). Puedes filtrar la lista por equipo, edición o jornada. La selección de archivo no cambia el partido que estás planillando ni el que está al aire. Si la liga no tiene fecha, indica la fecha de grabación.
2. **Importar videos del partido** permite elegir MOV, MP4, M4V o MKV. Se ordenan por nombre con números naturales. Si terminan en ` - 1T.mp4`, ` - 1T (2).mp4`, ` - 2T.mp4`, se propone el tiempo y orden. Para los IMG del iPhone, asigna tiempo y orden en la lista. También puedes importar un tiempo ahora y el otro después.
3. Pulsa **Copiar partes originales**. La copia usa bloques de 4 MiB y comprueba SHA-256 en el servidor local, sin cargar un video entero en memoria. Si se corta, vuelve a seleccionar los mismos archivos y reintenta. Los originales del teléfono o de la carpeta de origen se conservan. Las copias se nombran con la fecha y los equipos exactos del fixture, por ejemplo `2026-11-01 Cuervos vs 3 Leches - 1T (2).mp4`, en una subcarpeta por cámara. El índice conserva fixture, edición, etapa y nombre original.
4. **Recortar / quitar tramos** abre el mismo reproductor y editor de las jugadas, con miniaturas, manijas, inicio/fin y **Probar recorte**. Para quitar una pausa, indica su inicio/fin y agrégala a la lista. Puedes retirar un corte con su botón ×. Guardar cambia la edición, sin modificar el original.
5. Por defecto se copia el video y los cortes se ajustan hacia fuera a fotogramas clave. Una pausa más corta que un GOP puede conservarse. **Corte exacto** recomprime los GOP de los bordes y conserva el interior por copia. La previa muestra el resultado efectivo; comprueba también los intervalos y avisos del resultado. La copia lee el original directo (un 1T de 2 GB con una pausa quitada: ~46 s en disco mecánico) y descarta el audio/cuadros previos ocultos por la edit list, para que el audio no se desfase. En corte exacto los MOV del iPhone se remultiplexan antes para reconstruir su índice y el resultado queda en .ts para que el montaje no reescriba sus cabeceras HEVC.
6. **Ver orden de montaje** muestra inicio, partes del 1T, resumen 1T, partes del 2T, resumen final y final. No hay resumen entre segmentos del mismo tiempo. **Vista previa final** construye el montaje completo con los resúmenes oficiales y permite reproducirlo antes de subir. Esta acción desactiva el automático y no sube nada. Bajo el video aparecen botones para saltar al inicio de cada pieza (animación, 1T, resumen 1T, 2T, resumen final, animación final). Si no hay Chrome o conexión para renderizar las placas oficiales, muestra el error; no inventa un resumen. Pon resumen en 0 solo si quieres omitirlo.
7. **Unir partido** deja el MP4 completo; **Subir a YouTube** usa la conexión y privacidad configuradas. Los cambios de recorte, cámara o animaciones invalidan la unión previa. No se modifica una versión ya publicada desde el editor.

En **Highlight**, puedes abrir el partido elegido en YouTube o volver al del vivo. **Crear jugada desde original** abre la grabación copiada y guarda hasta 120 s como jugada. Después puedes recortarla, ordenar, incluir/quitar, seleccionar ángulo o lenta y exportar Reel o cuadrado. El Reel mantiene el límite de 90 s. Abrir carpeta muestra los MP4 finales.

Para jugadas capturadas durante el vivo, se busca su intervalo en la grabación original mediante las marcas de tiempo del receptor. Si no hay sincronización o la jugada cruza archivos, abre **Original del iPhone para exportar** y vincula el archivo y el segundo donde comienza el clip completo, antes de recortarlo. Sin ese vínculo la exportación usa el clip del búfer como respaldo y lo avisa en el estado (menor calidad), para que el highlight automático del final no falle. Cada ángulo tiene su vínculo. Las repeticiones al aire siguen usando el búfer.

La unión conserva video y audio originales por copia; si las partes tienen codec, tamaño, fps, color o audio incompatibles, se detiene. Las animaciones y placas se convierten al formato del partido. Un original de 60 c/s conserva esos cuadros; una fuente de menos fps no gana cuadros reales por cambiar el contenedor. Highlights y Reels usan el original, HEVC cuando corresponde, fps de salida de al menos 60 y sin interpolación: en Windows CRF 16 preset slow en CPU (dos hilos); en Mac VideoToolbox (motor de medios, no la GPU de la detección) con bitrate ≥ máx(50 Mbps, original). El VAR, REPETIR JUGADA y los recortes de la biblioteca NO usan ese modo: deben estar listos en segundos (Mac VideoToolbox 20 Mbps, Windows x264 ultrafast CRF 18). Una lenta 0,5× tiene la mitad de cuadros reales por segundo. Se conserva el audio de las jugadas y se adapta su velocidad en la lenta. El panel informa codec, resolución, fps y bitrate original/exportado. No hay selector de calidad rápida.

La recepción automática del teléfono sigue dependiendo del puente `vivo-mac` y del contrato `../iphone-obs/protocol/TRANSFERENCIA.md`. La importación de archivos funciona sin ese puente. HEVC necesita un navegador con soporte de ese codec para la vista previa.

La copia de archivos locales sincroniza a disco cada 64 MiB (el índice nunca adelanta lo sincronizado); la recepción del iPhone sigue sincronizando cada bloque.

Prueba real de punta a punta (Claude): con una instancia aislada `CERRITOS_CLIPS_DIR=<temporal> node apps/lanzador/cerritos.mjs --puerto 8199 --sin-dispositivos`, ejecutar `node apps/lanzador/probar-importar8.mjs "<carpeta fecha 3>"` importa IMG_1720 (1T), IMG_1721 (2T) e IMG_1722 (2T (2)) en Simulación, recorta (copia + pausa quitada + corte exacto) y hace la vista previa unida, sin subir. Informe: `tareas/VALIDACION_DIRECTOR8_CLAUDE_REAL.json`.

Pruebas: `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs`; `powershell -NoProfile -File apps/lanzador/probar-director8.ps1` usa dos MOV reales de fecha 3, solo CPU, sin publicar. Con `-SinIphone` genera medios sintéticos. Salidas de prueba en `.cache/`; informe en `tareas/VALIDACION_DIRECTOR8_MEDIA.json`. La app debe reiniciarse después de actualizar sus módulos.

## Cambios vigentes de Director 7

Estas reglas reemplazan las indicaciones anteriores sobre pausa inmediata y subida del highlight.

- **Asignar cámaras:** identifica cada teléfono por imagen y UDID. Edita nombre, escena y fuente; marca el que sigue la pelota. La asignación queda en `.local/camaras.json`, conserva su puerto y no cambia por el orden USB. Una cámara sin imagen no permite Al aire. Hay soporte para N cámaras; el límite práctico requiere medir el Mac.
- **Planilla:** ajustes de sesión/modo/partido bajo ⚙; ↗ Ventana abre una planilla aparte. En paneles de 380/440 px hay pestañas por equipo; desde 500 px, dos columnas. Reiniciar simulación sólo aparece en ajustes; Restablecer partido de prueba sólo en modo real PRUEBA APP.
- **Partido completo:** pon tus videos en `animaciones/inicio.*` y `final.*`, o elige otra carpeta. Orden: inicio, 1T, resumen 1T, 2T, resumen final, final. Sin animaciones continúa. Resumen y cierre de grabación: 5 s por defecto, configurables 0–30 s por partido. Los resúmenes requieren Chrome/Edge y acceso a `ligacerritos.cl/gol-obs.html`; si fallan, corrige y reintenta. Con duración 0 se omiten explícitamente.
- **YouTube:** sólo partido completo; después registra su ID en la página del fixture. Si falla ese registro se puede reintentar sin repetir la subida.
- **Instagram:** elige Reel vertical 9:16 o cuadrado 1:1, pulsa Exportar para Instagram y luego Abrir carpeta. Máximo 90 s, siguiendo la pelota cuando existen detecciones guardadas y centrado cuando faltan. El archivo queda junto al partido. Al finalizar se exporta el Reel. La subida automática a Instagram queda fuera; exige cuenta Business y app de Meta.

Comprobación local: `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` y `powershell -ExecutionPolicy Bypass -File apps/lanzador/probar-director7.ps1`. Vista HTML de anchos: `node apps/lanzador/planilla-qa7.mjs`, luego abrir `tareas/capturas/director7-comparacion.html`.

Con OBS conectado: `node apps/lanzador/probar-obs7.mjs horizontal.mp4 vertical.mp4` guarda cuatro capturas de A/B y restaura la escena. En Mac: `sh apps/lanzador/medir-camaras-mac.sh 1 60 > costo-1.csv`; repetir con 2 y 4 cámaras. Aquí no se midió el Mac ni se comprobó el video físico. Reinicia Cerritos después de actualizar los módulos del servidor.

## Antes del partido

1. Conecta los iPhones por USB y abre Cerritos Cámara. El control manual del gimbal queda en TOKQI.
2. Abre OBS con WebSocket activo y abre Cerritos desde su lanzador o con `node apps/lanzador/cerritos.mjs`.
3. Abre `http://127.0.0.1:8099/`. Elige Día o Noche. Comprueba imagen, grabación y cámara AL AIRE.
4. Abre Planilla e inicia sesión. Simulación sirve para practicar; Real requiere administrador. Google abre el navegador del sistema: vuelve a Cerritos al terminar.
5. Elige el partido correcto antes de anotar. El dominio de pruebas comparte la base real. Usa PRUEBA APP para las pruebas autorizadas.

No hay controles manuales de gimbal en esta ventana. El indicador de seguimiento es de solo lectura.

## Practicar sin dispositivos

```powershell
node apps/lanzador/cerritos.mjs --sin-dispositivos --puerto 8199
# http://127.0.0.1:8199/?demo=1
```

La demo vive en la memoria de cada pestaña: permite grabar/pausar, cambiar cámara, practicar la planilla, pedir VAR, ver jugadas, probar diseños A/B y preparar un highlight simulado. Sus órdenes no llegan a dispositivos ni a la liga. Recargar borra esa práctica. Los dos ángulos usan el mismo video sintético. Si falta `demo.mp4`, `capturas.mjs` lo genera con FFmpeg.

No cierres la instancia 8099 del operador para probar. Los puertos alternos usan un búfer independiente.

## Durante el partido

- GRABAR (G) inicia todos los iPhones conectados. El estado rojo pulsante confirma la grabación del teléfono.
- PAUSAR (P) cierra el archivo actual en Fotos. Grabar crea otro. Los controles se bloquean durante VAR y cuando no aplican.
- AL AIRE (1 a 9) cambia de cámara. El borde rojo identifica la emitida. Requiere OBS y director conectados.
- Cortes automáticos (A) activa o desactiva la selección automática de cámara.
- REPETIR JUGADA (R) guarda los últimos segundos y agrega la jugada a la biblioteca. Inicialmente son 15 s. Usa Al aire en la tarjeta para emitirla.

Si el control deja de responder, aparece un aviso y se bloquean las órdenes mientras se reconecta. Las anotaciones fallidas no se repiten automáticamente, para evitar duplicados.

## Planilla

Iniciar/seguir, pausar reloj, entretiempo y finalizar controlan el reloj. Finalizar pide confirmación y prepara el highlight; el resultado oficial del admin se finaliza por separado.

Selecciona jugador, minuto, tiempo y asistencia para un gol. También hay amarilla, roja, MVP y deshacer. Al deshacer un gol puedes borrar su clip o cancelar la captura pendiente. Borrar clips pide confirmación. La liga solo permite deshacer la última tarjeta de cada tipo para un jugador.

Si se corta internet, se conserva la grabación y el último partido conocido. Reintenta las anotaciones que dieron error cuando vuelva la conexión. No cambies el fixture para resolver una caída de red.

## VAR

1. Pulsa V o VAR. Se abre la revisión y se guarda un único clip, de 30 s por defecto. Otro pedido enfoca el mismo VAR.
2. Elige quién lo pidió: local o visita. Se marca ese equipo en el cronómetro.
3. Revisa el video. Las pestañas cambian de ángulo conservando la posición respecto del final. El reproductor funciona sin emitir por OBS.
4. MANTIENE VAR / PIERDE VAR resuelve, vuelve al partido y reanuda la grabación. Poner al aire es opcional y necesita OBS.

Antes de elegir equipo puedes cancelar y reanudar. Cerrar con Esc o Volver al Director no resuelve el VAR: V lo abre de nuevo. Un error de captura queda visible y permite salir o reintentar la salida.

El clip sale del búfer del PC y termina en el instante en que se pidió el VAR, aunque el corte parta unos segundos después. Cuando algo falla (revisión del 21-11, `tareas/REVISION_VAR_2111.md`):

- **Un iPhone no confirma la pausa**: el clip se guarda igual y la ventana lo avisa con ⚠; ese iPhone puede seguir grabando.
- **No se pudo guardar el clip** (aún no había video, falló ffmpeg): **Reintentar guardar el clip**, o V otra vez. Se corta la misma ventana de tiempo del pedido original.
- **La liga no responde al resolver** (sin internet): el VAR sigue pendiente y MANTIENE/PIERDE se pueden reintentar. Si el partido se reanuda igual, **Volver a grabar sin avisar a la liga** hace que las cámaras graben de nuevo; el VAR se resuelve después en el sitio.
- **OBS o el director de cámaras no responden**: el VAR se guarda y se resuelve igual; si OBS no volvió a su escena queda anotado en el registro.
- Un VAR pedido sin partido al aire (amistoso, prueba) queda abierto hasta que lo canceles; ya no se cierra solo.

Prueba completa sin iPhones ni OBS: `node apps/lanzador/probar-var.mjs` (unos 12 min; Director real con iPhones y OBS falsos, todo aislado en `.cache/prueba-var`). Necesita cerrados el Director y OBS.

La duración se configura en Ajustes o en el modal. Reducirla permite recortar el clip actual; aumentarla configura el siguiente. Los VAR archivados se revisan sin cambiar el reloj.

## Jugadas, cámaras y highlight

Los goles y las jugadas nuevas conservan los ángulos disponibles, con la cámara al aire como principal. Los clips antiguos con un solo ángulo siguen funcionando.

El selector de cada tarjeta elige Cámara principal, una cámara guardada o Ambas: una tras otra. La selección queda en el índice y se usa en Ver clip, Al aire y highlight. Con dos iPhones y respaldo OBS, Ambas usa los dos iPhones. Los originales se conservan.

Editar recorte muestra video, miniaturas, manijas y tiempos de inicio/fin. Editas sobre la cámara principal; el mismo intervalo se aplica a los otros ángulos, alineados por el final. Probar reproduce la selección, Guardar confirma y Cancelar conserva el archivo anterior. Lenta reproduce el tramo final a media velocidad, sin interpolación.

Diseño A: repetición grande y vivo pequeño. B: vivo grande y repetición pequeña. OBS vuelve automáticamente a la escena anterior. El VAR tiene prioridad y conserva pendiente la repetición interrumpida. Una caída breve al restaurar la escena se reintenta tres veces. Si persiste, revisa OBS y vuelve a emitir el clip guardado.

Los goles se capturan 5 s después de anotarlos. Puedes ajustar espera y duración. Autoemitir goles empieza apagado.

El highlight se arma al finalizar o cerrar el seguimiento del partido. Espera los goles pendientes y respeta inclusión, orden, cámara, recorte confirmado y lenta. Un cambio lo marca obsoleto; Rehacer highlight lo actualiza. Abrir MP4 aparece al terminar. Si falla, se conservan los clips para reintentar.

## Si algo se desconecta

- iPhone: revisa cable y Cerritos Cámara. Se consulta su estado y se aplica la grabación deseada cuando vuelve. Una cámara que todavía no entregó imagen no aporta video al búfer.
- OBS: abre OBS con WebSocket. Las cámaras y clips siguen disponibles; la emisión queda bloqueada mientras no responde.
- Internet / liga: sigue la grabación y se conserva el último partido. Reintenta las anotaciones fallidas; no se envían después por su cuenta.
- Control local: aparece un aviso persistente. Se bloquean las órdenes hasta que se reconecta; los clips guardados siguen en disco.

Las consultas y los flujos se recuperan solos. Un video que nunca llegó al PC o una captura pendiente interrumpida al apagarlo no puede recuperarse del búfer: revisa también Fotos. Las pruebas simuladas no sustituyen la prueba física antes del partido.

## Atajos y reproductor

Pulsa ? para abrir la ayuda. G/P: grabar/pausar; V: VAR; R: guardar jugada; 1–9: cámara al aire; A: cortes automáticos. Se suspenden mientras escribes o tienes un diálogo abierto.

En el reproductor: espacio reproduce/pausa; flechas saltan ±5 s; coma/punto retroceden/avanzan un cuadro según los fps medidos. Velocidad: 0,25/0,5/1×. Hay volumen, barra y pantalla completa nativos. Esc cierra el diálogo.

## Archivos y cierre

Mac: `~/Movies/Cerritos/<fecha> <Local> vs <Visita>/`. Windows: `Videos/Cerritos/...`. `CERRITOS_CLIPS_DIR` cambia la raíz.

Nombres legibles: `GOL 23' Diego Soto.mp4`, `VAR 12' Cuervos.mp4`, `Jugada 15'.mp4`; los repetidos llevan sufijo. El recorte reemplaza el nombre y conserva el original en `.cerritos/respaldo/`. Índice y miniaturas están en `.cerritos/`. El índice se sincroniza a disco antes de reemplazar el anterior.

Salir pide confirmación. No borra los clips. Las capturas pendientes necesitan que la app permanezca abierta.

## Comprobaciones técnicas

```powershell
node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs
npm test --prefix apps/gimbal-director/live
powershell -NoProfile -File apps/lanzador/probar-media.ps1
powershell -NoProfile -File apps/lanzador/probar-angulos.ps1

# QA: requiere acceso a npm y permiso para arrancar Chromium
npm install --prefix apps/lanzador/qa
node apps/lanzador/capturas.mjs
node apps/lanzador/medir-cpu.mjs --puerto 8199
node apps/lanzador/medir-cpu.mjs --puerto 8199 --lento
node apps/lanzador/medir-cpu.mjs --puerto 8199 --solo-node
```

Capturas: `tareas/capturas/`, 1280×800 y 1920×1080, con informe y galería. La medición dura cinco minutos; --lento limita la CPU del renderizador 6×, sin equivaler a un Mac específico. La medición arranca su propia instancia y necesita un puerto libre.

Las fuentes oficiales son locales. El highlight intenta renderizar las gráficas de la liga con Chrome/Edge en CPU; si falla, usa placas simples y avisa. `CERRITOS_CHROME` elige el ejecutable. Google necesita `CERRITOS_SUPABASE_ANON` o `supabase_anon.txt`; OBS usa `OBS_PASSWORD` o `obs_password.txt`. No guardes esos archivos privados en git.

Resultados y bloqueos: `tareas/ENTREGA_GPT_DIRECTOR.md`. La revisión visual y las mediciones del navegador/Mac siguen pendientes en este entorno.

## Entretiempo y planilla del sitio

Al pasar el cronómetro a **Entretiempo**, se manda la misma pausa que con el botón Pausar: cierra el archivo del 1T y muestra **PAUSADO - ENTRETIEMPO**. No espera cinco segundos. Iniciar / seguir después del entretiempo inicia la grabación del 2T. Si falla internet, conserva la última orden confirmada y reintenta la lectura. Esto funciona con la sesión simulada y con el timer del fixture elegido, incluidos los PRUEBA APP.

**Planilla** despliega el panel sin cubrir las cámaras. El enlace **Abrir planilla en otra ventana** permite usar todo el ancho para planillar. Primero abre **Alineación**, marca quién jugó y completa **N° camiseta**. Al marcar sin número, el cursor salta al casillero; Enter termina y guarda la edición. Un jugador con goles o tarjetas no se puede desmarcar.

Cada jugador tiene un chip negro de gol: tocarlo abre **GOL DE …**, con **Sin asistencia** y compañeros. Los botones de tarjeta y sus restas funcionan en la misma fila. **Jugadas destacadas** permite revisar/borrar y, en simulación, editar tiempo y autogol. **Arquero** permite elegir quién ataja, anotar Salió del arco y Deshacer último. **Podio MVP** ofrece la recomendación del sitio y tres puestos (10/5/3 puntos).

**Alineación y N° camiseta van a la liga (11-12-2026):** igual que la página del partido del sitio, con la sesión del administrador: «jugó» es una fila en `estadisticas_partido_jugador` (al desmarcar se borran también sus turnos de arquero) y el número es `planillas_equipos.numero_camiseta` (por edición). Un jugador de un equipo sin planilla de la edición no tiene fila: su número se pone desde el admin del sitio. Lo que se hubiera guardado antes sólo en `.local/planilla-extras.json` ya no se muestra en modo real; si hace falta, hay que volver a marcarlo.

**Campos locales:** el contrato del VPS todavía no tiene endpoints de turnos de arquero, marcador manual/estado administrativo ni corrección libre de disponibilidad VAR. Esos campos se conservan en este equipo, en `.local/planilla-extras.json`; la pantalla lo advierte. No cambian el sitio. Los goles, tarjetas, cronómetro y MVP sí usan la API de la liga. No confundir Guardar marcador manual con finalizar el cronómetro. Faltan endpoints del VPS para editar el minuto/autogol de un gol existente; en modo real se informa ese límite.

**Gol sin autor:** los botones de autor desconocido anotan el marcador y muestran un contador de tres minutos. En Jugadas destacadas, pulsa **Completar autor + asistencia**, elige los nombres y **Guardar**. Se usa `PATCH /api/app/gol/{id} {jugador, asistencia}`. El VPS informó que la migración ya está aplicada el 02-11; falta validarla con una sesión admin real. Si rechaza la operación, la app informa el error y no cambia el clip. El autor y rótulo se corrigen incluso si el clip estaba pendiente de captura. Esto no vuelve a ponerlo al aire. Después de los tres minutos puede completarse el dato; la barra OBS no vuelve a salir, según la regla del VPS.

## Recibir y unir el partido completo

Mantén abiertos Cerritos y el receptor USB. En **Partido completo**:

1. **Recibir videos** consulta los archivos cerrados de cada iPhone. Muestra MB recibidos, MB/s y minutos restantes. Un corte conserva el offset confirmado en disco; volver a recibir continúa desde ahí. El original del iPhone sólo se marca copiado después de verificar tamaño y SHA-256.
2. Elige la cámara que grabó el partido. Se usa esa misma cámara para 1T y 2T; no se mezclan dos ángulos automáticamente.
3. Cuando el cronómetro está **finalizado** y llegaron ambos tiempos, pulsa **Unir partido**. Se crea `<fecha> <Local> vs <Visita> - Partido completo.mp4`. Si hubo segmentos por VAR/pausas, espera todos los segmentos consecutivos y la marca de último del periodo. El receptor debe implementarla según `apps/iphone-obs/protocol/TRANSFERENCIA.md`.
4. La unión usa concat demuxer con copia de video/audio. Si difieren los formatos, normaliza a 1080p60 con H.264 VideoToolbox en Mac y AAC estéreo; conserva la duración completa del video. Los originales permanecen en `partido/`.

### Carpeta de la fecha (todo lo compilado, junto)
Cada partido completo y cada highlight que se compila (línea de tiempo, **Unir partido** o el highlight de Clips) queda
también en la carpeta común de su fecha, dentro de la carpeta de partidos (`Videos/Cerritos`, en este PC
`D:\Cerritos-partidos`):

```
Edición 9/Fecha 6/Liga Cerritos 9°edición ｜ Fecha 6° ｜ Tres Leches FC vs Paltas FC.mp4
Edición 9/Fecha 6/Highlight Tres Leches FC vs Paltas FC.mp4      (y «Highlight 1T …», «… vertical 9x16»)
```

- La edición y la fecha salen de la liga (`edicion` y `etapa` del fixture: «Jornada 6» → «Fecha 6°»). Una etapa que no
  es jornada va tal cual (`Edición 9/Semifinal/…`). Un partido sin edición (de prueba) no se copia y lo avisa.
- `|` no se puede usar en un nombre de archivo de Windows: va «｜», que se ve igual.
- Es el **mismo archivo** que el de la carpeta del partido (enlace duro): no ocupa espacio extra. Borrar uno de los dos
  no borra el otro. El Director sigue usando el de la carpeta del partido para YouTube, OBS y la vista previa.
- Al compilar de nuevo, el de la carpeta de la fecha se reemplaza. Un archivo que pusiste a mano con el mismo nombre no
  se toca: el del Director queda como «(2)».
- Lo compilado antes del 23-11-2026: `node apps/lanzador/ordenar-compilados.mjs` muestra el plan y con `--aplicar` lo
  hace (con el Director cerrado). Solo agrega enlaces; también devuelve a su partido los videos que se movieron a mano.

La recepción física depende de la implementación de TRANSFERENCIA.md en `vivo-mac`. Si aparece “falta implementar el contrato”, actualizar el receptor; no es un error de cable. Este trabajo no cambia la app Swift ni el receptor Python del otro agente.

## Conectar YouTube una vez

Guía paso a paso para crear el client_id en Google Cloud: [apps/LEEME.md](../LEEME.md#conectar-youtube-crear-tu-client_id-en-google-cloud-paso-a-paso-06-11-2026). Resumen: habilita YouTube Data API v3, configura el consentimiento OAuth y crea un cliente **App de escritorio**. Pega su client_id y secreto en **Partido completo → Cliente de Google** (se guardan sólo en `.local/youtube-client.json`), o guarda ahí el JSON descargado conservando el objeto `installed`, o usa las variables `CERRITOS_YOUTUBE_CLIENT_ID`/`CERRITOS_YOUTUBE_CLIENT_SECRET`. Nunca lo subas a git. Sin client_id todo sigue igual que antes.

Pulsa **Conectar canal de YouTube** (sólo subidas) o **Conectar para transmitir** (además permite crear la transmisión en vivo: permiso `youtube.force-ssl`) y autoriza el canal correcto en el navegador del sistema. La vuelta normal es `http://127.0.0.1:8099/youtube/callback`, protegida con PKCE. En una instancia aislada, la carpeta es `.local-<puerto>/` y el callback usa ese puerto. La sesión de la liga y la del canal son independientes. **Desconectar canal** elimina el token guardado localmente; para revocar también el acceso en Google, usa los permisos de tu cuenta.

El token de acceso sólo está en memoria. El token de renovación queda en `youtube-token.json`, dentro de `.local*/`, ignorado por git y sin ruta HTTP pública. Las sesiones reanudables y los offsets quedan en `.cerritos/completo.json`, junto al partido. No copies esos archivos a una carpeta compartida.

**Auditoría:** los proyectos de API no verificados pueden tener los videos restringidos a **privados** hasta completar la auditoría de YouTube. El valor solicitado por defecto es No listado; la app muestra la privacidad que devuelve Google y no envía al bot un video que Google confirmó como privado. Ver la [regla de proyectos sin verificar](https://developers.google.com/youtube/data/revision_history#july-28-2020).

**Cuota:** la tarea original presupuestaba unas 1600 unidades por subida sobre 10.000/día. Esa es una cifra histórica; la [documentación actual de Google](https://developers.google.com/youtube/data/getting-started) describe un cupo separado para `videos.insert` (100 llamadas/día por defecto), además de 10.000 unidades para otros métodos. Revisa los límites reales del proyecto en Cloud Console antes de una jornada; subir el highlight agrega otra subida. El Director no fija una cifra antigua en código.

Fuentes técnicas: [OAuth de escritorio y PKCE](https://developers.google.com/identity/protocols/oauth2/native-app), [protocolo de subida reanudable](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol).

## Subir y modo automático

Elige **No listado**, **Privado** o **Público** antes de empezar. **Subir a YouTube** prepara título de equipos/etapa/edición y descripción con marcador, goles y asistencias de la planilla. Envía bloques de 4 MiB y guarda cada avance confirmado. Ante cortes consulta el offset del servidor; con 401 renueva OAuth, con 429/5xx reintenta con espera creciente. Un video ya confirmado no se vuelve a subir al reiniciar.

Para una playlist, pega su ID antes de conectar el canal (se solicita el permiso adicional necesario) o vuelve a autorizar. El ID queda configurado para ese partido/edición. **Subir también el highlight** espera que haya un highlight listo y actualizado, y usa otra sesión reanudable. Las placas inicial/final del partido completo son opcionales y no se agregan en esta versión; los highlights conservan su diseño actual.

**Enviar al bot de análisis** llama a `/api/partidos` con el enlace YouTube y el fixture, usando la sesión de la liga en Node. Necesita un enlace público o no listado. No envía el video al VPS. La cola puede tardar horas y no frena la transmisión.

La planilla y el timer usan `https://ligacerritos.cl` por defecto, según la actualización recibida del VPS; `CERRITOS_LIGA_URL` y `CERRITOS_TIMER_URL` permiten elegir el sitio de prueba. La cola de análisis todavía está sólo en `liga-web.srv1727399.hstgr.cloud`. Si el envío al bot queda sin confirmación, revisa su cola antes de repetirlo. Si no aparece, desmarca y vuelve a marcar la casilla; la app evita reenviarlo automáticamente a ciegas.

**Modo automático** encadena recepción → fin del partido → 1T/2T verificados → unión → subida → opciones marcadas. Guarda su configuración por fixture y la recupera al abrir Cerritos. Si entra otro partido al aire, deja el trabajo esperando; una unión en curso se interrumpe y se prepara de nuevo, y las subidas continúan después desde el ACK. Los subprocesos de FFmpeg usan prioridad baja. Tras seis fallos del trabajo, muestra Requiere atención; corrige la causa y vuelve a activar el modo o pulsa la acción para reintentar. No cierres Cerritos mientras esperas que continúe.

Para verificar sin hardware ni publicaciones:

```powershell
$env:CERRITOS_CLIPS_DIR='D:/futbol-bot-director/apps/lanzador/.prueba-director6/clips'
node apps/lanzador/cerritos.mjs --sin-dispositivos --puerto 8199
# En otra terminal:
node apps/lanzador/probar-http6.mjs
node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs
powershell -NoProfile -File apps/lanzador/probar-partido.ps1
node apps/lanzador/capturas6.mjs
```

Capturas6 guarda un informe, referencia admin local forzada desde el HTML descargado y una comparación lado a lado en `tareas/capturas/director6-comparacion.html`. Sólo tendrá capturas nuevas si Chromium puede arrancar. La referencia bloquea peticiones de escritura al sitio. Es necesario reiniciar la app tras actualizar su servidor para que sirva los módulos y CSS nuevos; no basta recargar una instancia antigua.

## Grabación limpia de OBS (escena "Partido")

Programa normal = escena **Partido**: la cámara elegida (escenas "Cámara N" dentro, una visible) + marcador `gol-obs.html` con las barras de gol encima. Repetición y VAR son escenas aparte. Cerritos arma "Partido" solo al conectar OBS y el director corta la cámara **dentro** de Partido. El filtro **Source Record** ("Cerritos Grabación limpia") graba Partido aunque al aire haya una repetición. Grabar/Pausar/VAR/entretiempo/fin lo controlan igual que a los iPhones. Los archivos quedan en `<carpeta del partido>/obs/<fecha> <Local> vs <Visita> - 1T limpio <hora>.mp4`, y el índice en `.cerritos/obs-grabacion.json`.

Sin el plugin, la cabina muestra **⚠ SIN Source Record**: graba el programa y anota cuándo estuvo al aire Repetición/VAR para quitar esos tramos (esos segundos de juego se pierden). Cómo instalar el plugin y qué ajusta Cerritos en el perfil de OBS: `tareas/ENTREGA_OBS_LIMPIO.md`. Si necesitas desactivar la escena Partido, usa `CERRITOS_ESCENA_PARTIDO=0`. Para probar sin OBS: `node apps/lanzador/probar-obs-limpio.mjs`.

**Partido completo (pestaña YouTube) — de dónde sale el video.** El selector **Fuente del video** y la línea "Fuente:" de la pestaña dicen cuál se usa:
- **Automática** (por defecto): si OBS grabó el 1T y el 2T de ese fixture, se usa la grabación de OBS; si no, los videos del iPhone. Si OBS sigue grabando (cierre de 5 s), espera.
- **Grabación limpia de OBS** (Source Record): se une tal cual, sin recomprimir. Ya trae marcador y barras de gol.
- **Grabación del programa** (sin el plugin): se quitan las repeticiones/VAR con el concat de ffmpeg (`listaConcat`, por copia, 2 s de margen por corte).
- **iPhone + marcador**: sin grabación de OBS, cada parte del iPhone se recomprime con el marcador y el reloj nativos (`quemarMarcador`). El marcador es obligatorio, así que pide la planilla (goles). El reloj sale del registro del timer (`.cerritos/timer.json`). Sin ese registro se estima desde el inicio del recorte y la unión lo avisa. Lo quemado queda en `.cerritos/marcador/`, se reusa si no cambia nada y se borra al terminar la subida.
- En el highlight, el ángulo "Al aire" (Replay Buffer de OBS) se exporta desde ese clip: no necesita original del iPhone.

## Kick: título y categoría automáticos (una vez por PC/Mac)

OBS sigue transmitiendo a Kick con su clave, como siempre. El Director sólo cambia el **título** y la **categoría**
del directo con la API de Kick:

1. En kick.com → Configuración → Desarrollador, crea una app con permisos de canal (lectura y escritura) y la URL de
   redirección `http://localhost:8099/kick/callback` (la app la muestra exacta en Partido completo → Kick).
2. En el Director: Partido completo → Kick → «App de Kick», pega el Client ID y el Client Secret y pulsa
   «Guardar app». Se guardan sólo en la carpeta local del Mac/PC.
3. «Conectar Kick» abre el navegador; autoriza el canal.

Desde ahí, cuando OBS empieza a transmitir, el Director pone el título («Local vs Visita | Jornada | Liga Cerritos N»)
y la categoría de deporte (la primera que exista entre «Sports», «Soccer» y «Football»; se puede fijar otra con
`CERRITOS_KICK_CATEGORIA`, id o nombre exacto). También está el botón «Poner título en Kick ahora» para dejarlo listo
antes de salir al aire.

**Qué partido pone** (lo mismo para Kick y para YouTube en vivo), en este orden:

1. El partido **en vivo**: el del cronómetro en juego o el que la liga marca en vivo.
2. El que **elegiste en el Director** (primero el de la planilla, después el de Partido completo), sólo si es de hoy y no
   ha terminado. Si van atrasados, elige el partido y ese manda. Una elección que quedó de otra fecha no cuenta.
3. El **horario** de la liga: el primero por jugar, con hasta 30 min de atraso.

**Varios partidos sin cortar OBS:** el título de Kick cambia solo cuando el cronómetro del partido siguiente empieza a
correr, una vez por partido. Hay que usar el cronómetro de la liga; si elegiste un partido en la planilla, elige el
siguiente (o «Usar el partido al aire») para que el Director lo vea empezar. Mirar la planilla de otro partido no cambia el
título. YouTube en vivo no cambia solo: usa «Preparar» para cada partido.

**Si algo falla:** sin categoría, el título se pone igual y se avisa («Falta la categoría»). Si Kick no responde, se
reintenta a los 15 s, 1 min y 3 min y después se deja; queda el aviso en el registro y el botón para ponerlo a mano. La
transmisión, la grabación y la planilla siguen igual.

## Sesiones guardadas y subida de toda la fecha (08-12-2026)

- **Liga (Cerritos):** después de entrar una vez con Google (o correo y clave), la sesión queda guardada en la carpeta
  local del Mac/PC (`liga-sesion.json`: sólo la renovación y el correo, nunca la clave). Al abrir el Director se
  retoma sola. «Cerrar sesión» la borra. Si la liga la rechaza (vencida o revocada) hay que entrar de nuevo.
- **YouTube:** ya quedaba guardado (`youtube-token.json`). Son dos permisos distintos aunque sea el mismo Gmail: se
  conecta cada uno una vez por Mac/PC. Si la app de Google Cloud está en modo «prueba», Google corta la sesión de
  YouTube a los 7 días: hay que publicarla («En producción») para que no caduque.
- **Subir los partidos de la fecha** (Partido completo): pone en cola TODOS los partidos completos ya compilados de la
  misma edición y fecha que el partido elegido y los sube uno tras otro. No sube highlights. Dice cuáles quedaron en
  cola y cuáles no y por qué (ya está en YouTube, falta compilarlo, falta cargar su planilla).
- **Título en YouTube del partido completo:** «Liga Cerritos 9°edición | Fecha 6° | Local vs Visita», igual que el
  archivo compilado. El highlight, Kick y YouTube en vivo siguen con «Local vs Visita | Jornada 6 | Liga Cerritos 9».
