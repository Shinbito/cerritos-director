# Prueba de zoom de busqueda y 60 c/s en el iPhone

No se ha certificado el rendimiento fisico. Las pruebas automaticas verifican el controlador, el receptor y el
protocolo. El ensayo HTTP previo llego a 54.3 c/s con objetivo 60; no incluye captura, compresion ni OBS.

## Preparar la app

El proyecto que compila GitHub esta en `D:\cerritos-camera-ios`, repo privado `Shinbito/cerritos-camera-ios`.
Su workflow `.github/workflows/build.yml` compila en `macos-latest` con `Scripts/crear_ipa.sh`, sin firma, y publica
el artefacto `CerritosCamera-ipa`. Claude hace el push; esta tarea no hace commits ni dispara publicaciones.
Descargar el IPA de una ejecucion correcta que contenga los cambios de zoom/60, instalar con Sideloadly y abrir.

El punto 4 agregado a la tarea cambia CameraService, LocalRecorder y CerritosCameraApp, y agrega RecordingProfile.
Tambien corrige la fase Sources del proyecto Xcode e incorpora nueve pruebas Swift antes de compilar el IPA.
La copia al repo iOS queda pendiente: el entorno solo permite escribir dentro de este worktree. Ejecutar fuera
del entorno restringido `apps/iphone-obs/ios/Scripts/sincronizar_ios.ps1`; copia los ocho archivos necesarios,
sin commit/push, y verifica SHA256. Estado actual en `live/bench-resultados/ios-sincronizacion.json`.
Despues Claude puede revisar, hacer push y compilar. Esta sesion no ha compilado Swift ni publicado un IPA.

## Grabacion local HD60 HEVC (punto 4 de la tarea)

1. En una instalacion nueva debe mostrar **1080p60 HEVC, 18 Mbit/s**; Ajustes -> Permitir grabacion local en 4K
   debe estar apagado. Son unos 3 GB por tiempo de 22 min (objetivo de bitrate, tamano real variable).
2. Grabar 60 s, detener y comprobar en Fotos. Exportar el original y revisar:

   ```sh
   ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,width,height,avg_frame_rate,bit_rate -of json prueba.mp4
   ```

   Esperado: codec `hevc`, 1920x1080 en horizontal, promedio cerca de 60 fps. En vertical se intercambian dimensiones.
   Si el equipo no soporta ese formato, la app muestra el respaldo real (HD30 o 720p); no declarar 60 medidos.
3. Enviar `/fps` 30 mientras graba y volver a 60: USB cambia de tasa, el MP4 sigue con los fps del formato de camara.
4. Solo para comprobar el ajuste opcional, activar 4K sin grabar: se busca 4K60 y luego 4K30, con respaldo HD.
   Ver formato real, grabar un clip corto y verificar 3840x2160 si esta soportado. USB sigue hasta 1080p.
   Volver a apagar 4K para los partidos: no se cambia de formato a mitad de una grabacion.
5. Si HEVC no se admite, la app informa el error; no cambia silenciosamente a H.264. Comprobar espacio libre,
   temperatura y que todos los clips se puedan reproducir antes de grabar un partido completo.

Chequeo local sin SDK: `python3 apps/iphone-obs/ios/Scripts/verificar_proyecto.py`. Solo comprueba las cinco fuentes
en Sources; no compila. Se reviso ademas la sintaxis de los seis Swift y del shell con Tree-sitter, sin errores;
esa revision no valida tipos ni APIs del SDK. Git Bash no pudo iniciar por una restriccion del entorno Windows.
`crear_ipa.sh` compila/ejecuta las nueve pruebas de RecordingProfile con Swift en Mac/GitHub,
y luego compila la app. Ninguna de esas compilaciones fue ejecutada en este Windows.

## Zoom manual, sin seguimiento automatico

1. iPhone 12 por USB, desbloqueado y con confianza aceptada. Abrir Cerritos Cámara. Iniciar el receptor:

   ```sh
   python3 apps/iphone-obs/windows-python/recibir_iphone.py --listar
   python3 apps/iphone-obs/windows-python/recibir_iphone.py --udid UDID --puerto 8090
   ```

2. Consultar `curl http://127.0.0.1:8090/estado`. Dual-wide: `gran_angular=true`, `zoom_normal=2`, `zoom` cerca de 2.
   En pantalla eso corresponde a 1x. Con respaldo wide: `gran_angular=false`, `zoom_normal=1`.
3. Abrir angular (0.5x en dual-wide), observar la rampa y consultar el estado de nuevo:

   ```sh
   curl -X POST -H 'X-Cerritos: 1' -H 'Content-Type: application/json' -d '{"factor":1,"rate":2}' http://127.0.0.1:8090/zoom
   curl -X POST -H 'X-Cerritos: 1' -H 'Content-Type: application/json' -d '{"factor":2,"rate":2}' http://127.0.0.1:8090/zoom
   ```

4. Repetir diez veces mientras graba localmente. Verificar el MP4 guardado en Fotos: continuo, orientacion estable,
   sin perder la grabacion al cambiar lente. En wide ambas ordenes deben quedarse a zoom 1.

## Seguimiento y recuperacion

1. Abrir OBS y TOKQI, conectar el gimbal y habilitar el automatico en TOKQI. Iniciar una sola sesion:

   ```sh
   cd apps/gimbal-director/live
   npm test
   node main.mjs --gimbal --modelo v4_nano --resolucion 448
   ```

2. Consultar `/estado` del director (8096), o su SSE `/detecciones/stream?camara=central`.
   Ver pelota -> `SIGUIENDO`; taparla unos 0.3 s -> `PERDIDA`, sin abrir; taparla mas de 0.5 s -> `BUSCANDO`,
   `zoom_objetivo=1`. Reaparecer en un borde: `REENCONTRADA`, permanecer abierta hasta confirmar y centrar;
   volver suavemente a normal. No debe alternar lentes por una deteccion aislada.
3. Desconectar/reconectar el USB. Debe retomar cuadros y zoom real. Desconectar TOKQI: orden publicada cero.
   El formato `/detecciones` sigue siendo v1; un `n` repetido con `t_orden` nuevo es una orden entre detecciones.
4. En el panel se puede elegir Nano/Small/Medium y guardar para el proximo inicio. Reiniciar solo el director;
   retirar `--modelo`, `--resolucion` y `--fp16` de la orden de inicio si se quiere usar la seleccion guardada.
   En el lanzador general (8099) usar su selector Modelo: Nano y Small arrancan a 448 y reinician sus auxiliares.
   Para la prueba de memoria de una sola sesion usar main directamente: el lanzador anterior todavia inicia
   un proceso de gimbal y otro de director. No mezclar ambos modos al medir en el M1 de 8 GB.

## 30/60 c/s, OBS y temperatura (30 minutos)

```sh
curl -X POST -H 'X-Cerritos: 1' -H 'Content-Type: application/json' -d '{"fps":60}' http://127.0.0.1:8090/fps
# Respaldo para enlace o telefono que no sostenga 60:
curl -X POST -H 'X-Cerritos: 1' -H 'Content-Type: application/json' -d '{"fps":30}' http://127.0.0.1:8090/fps
```

En OBS usar una sola fuente Navegador `http://127.0.0.1:8090/`, 1920x1080, FPS personalizado 60. Grabar en el
iPhone a la vez y mantener OBS, VAR, tres receptores y director activos. Anotar cada minuto los fps de `/estado`
del receptor, detecciones/s central y latencia del director, desconexiones y temperatura/avisos del iPhone.
Filmar un reloj visible al principio y al final: la demora de OBS no debe crecer. Revisar presion de memoria del M1.

Pasar: al menos 54 cuadros recibidos/s como minimo operativo al pedir 60, sin caida sostenida ni aumento de
demora >250 ms entre inicio y final. Este umbral del 90% detecta regresiones; para declarar **60 sostenidos**
hay que medir una tasa cercana a 60 durante toda la prueba. El valor `fps` del receptor es un contador por ventanas
de aproximadamente un segundo, no mide por si solo la demora. Repetir el cambio 60 -> 30 -> 60 sin cortar el MP4.
Si no alcanza, registrar el fallo y usar 30; no aumentar la edad maxima de detecciones para ocultarlo.

El ensayo sintetico del receptor se puede repetir sin iPhone ni GPU:

```sh
python3 apps/iphone-obs/windows-python/prueba_larga.py --segundos 1800 --salida receptor-local.json
python3 -m unittest discover -s apps/iphone-obs/windows-python -p 'test_*.py' -v
node apps/iphone-obs/obs-windows/tests/contract_tests.mjs
```

La prueba de pelota <3% requiere ademas medir partidos completos distintos de la calibracion, con referencia
revisada a mano. Los recortes del simulador y el test de transporte no reemplazan esa prueba.
