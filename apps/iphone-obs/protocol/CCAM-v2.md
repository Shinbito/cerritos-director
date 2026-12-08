# CCAM v2: calidad USB y video (02-11-2026)

Mismo TCP USB/usbmux, puerto iPhone 2345, loopback y ACK BE que v1. Audio opcional: CCAM-AUDIO.md.
No cambia la grabacion local HEVC a Fotos, independiente del envio USB.

## Negociacion y respaldo

1. Toda conexion empieza con JPEG CCAM **v1**, incluso si se solicita video.
2. La app nueva agrega inmediatamente despues de SOI `FF D8` un APP15:
   `FF EF`, largo uint16 BE (incluye sus dos bytes), ASCII `CCAM2`, JSON UTF-8 (hasta 1024 bytes).
   Largo APP15 = 7 + largo JSON. Sigue el resto del JPEG original. Un lector antiguo ignora APP15.
3. JSON: `codecs:["h264","hevc"]`, `termico:0..3`, `calidad:0.85..0.92`,
   `captura_fps`, `envio_fps`, `usb_MB_s` (MB decimal por segundo, cabecera incluida), `ack_ms`.
   Son capacidades de implementacion; si el hardware rechaza VideoToolbox se vuelve a JPEG.
4. Solo tras ver este anuncio el receptor puede enviar `0xC0DE0005` + uint32 BE codec:
   0 = JPEG/v1, 1 = H.264/v2, 2 = HEVC/v2. El ACK del JPEG va primero.
   Python requiere PyAV para solicitar video. Predeterminado `--codec auto` (revision Claude 02-11):
   H.264 si el receptor tiene PyAV, si no MJPEG v1. Con iPhone simulado H.264 no empeora la latencia
   de MJPEG 0.65 y mejora mucho la de JPEG 0.90 en USB 2 (ver "Medicion simulada" abajo).
5. Puede haber hasta tres JPEG ya en vuelo antes del primer video. Se aceptan ambas versiones
   durante las transiciones. El primer video siempre es clave con parametros, sin mensaje de configuracion aparte.
6. Si falla el encoder (error al crear la sesion, 5 cuadros seguidos sin paquete, o 1 s sin respuesta de
   VideoToolbox), el iPhone regresa a JPEG v1, con aviso visible. Un cuadro suelto descartado por
   VideoToolbox no corta el video: no se envia nada y el siguiente cuadro sale clave.
   Si el RECEPTOR no puede decodificar, cierra la conexion y en las reconexiones pide solo MJPEG hasta
   reiniciarse (`/estado.fallo_video`); no hay renegociacion automatica repetitiva. El usuario puede
   reintentar `POST /video`. App antigua con receptor nuevo nunca recibe comandos nuevos. App nueva con
   plugin OBS C++ antiguo sigue enviando JPEG v1.

## Cabecera video: 48 bytes

Enteros BE. Validar tamano/version/flags antes de leer el cuerpo (maximo 8 MiB).

| Offset | Bytes | Contenido |
|---|---:|---|
|0|4|`CCAM`|
|4|1|version 2|
|5|1|flags v1: grabando, dual-wide, zoom cuantizado|
|6|2|48|
|8|4|tamano del cuerpo (1..8 MiB)|
|12|4|secuencia uint32, compartida con JPEG|
|16|8|uptime del iPhone al recibir captura, ns|
|24|1|codec 1 H.264 / 2 HEVC|
|25|1|0 P / 1 clave|
|26|1|estado termico: 0 normal, 1 templado, 2 alto, 3 critico|
|27|1|calidad JPEG configurada efectiva x100: 85..92|
|28|2|ancho par, >=2; lado mayor <=1920|
|30|2|alto par, >=2|
|32|4|bitrate objetivo en bit/s: 15.000.000..25.000.000|
|36|2|fps capturados x100 (ventana ~1 s)|
|38|2|fps enviados x100 (ventana ~1 s)|
|40|4|ultimo ACK de ida y vuelta, microsegundos|
|44|4|reservado: cero|

Cuerpo = **un access unit completo Annex B** (NAL con prefijo `00 00 00 01`), sin contenedor.
Cada clave incluye SPS/PPS (H.264) o VPS/SPS/PPS (HEVC) antes de los NAL de imagen.
VideoToolbox: AllowFrameReordering=false y AverageBitRate obligatorios (si el encoder los rechaza: JPEG);
RealTime=true, MaxFrameDelayCount=0, GOP de hasta 0.5 s (30 capturas a 60 fps), ExpectedFrameRate y
perfil High/Main se piden pero un hardware que no acepte alguna no pierde el video. 20 Mbit/s por
defecto (15..25 configurable). Funciona desde iOS 16 (minimo de la app): en iOS el H.264/HEVC siempre
es por hardware; desde iOS 17.4 ademas se exige con `RequireHardwareAcceleratedVideoEncoder`.
Captura local 4K se reduce a lado mayor 1920 solo para USB. Cambiar orientacion/fps/bitrate reinicia
el encoder con clave. PyAV valida dimensiones reales y decodifica con `low_delay` (sin retener cuadros
aunque el SPS no declare reordenamiento). Si un paquete no entrega cuadro se ACKea igual y no se publica;
si entregara varios se publica el mas nuevo. No se corta el enlace por eso (`retenidos` lo cuenta).

Ventana de tres ACK y como maximo una captura codificandose. Al llenarse, descartar capturas
**antes** de VideoToolbox; nunca saltar un P ya codificado. Sin colas de referencias perdidas.
ACK por paquete tras DECODIFICAR (todos, en orden). El JPEG local para OBS/detector lo hace otro hilo
(Conversor) con una ranura de un cuadro: si se atrasa, publica el mas nuevo y descarta el viejo; un
orden de publicacion creciente impide que un cuadro viejo pise a uno nuevo. Asi decodificar y
convertir se solapan sin cola y el iPhone no espera el JPEG local para enviar el siguiente.
Plazo individual 2 s desde el envio, mantenido para todos los codecs. Ordenes y ACK salen de un solo hilo.
Secuencias `0xC0DE0001..0xC0DE0007` reservadas; wrap permitido; repetidas/atrasadas se rechazan.

## Calidad y controles

Ordenes adicionales, solo despues del anuncio (uint32 BE orden + uint32 BE valor):

|Orden|Valor|
|---|---|
|`0xC0DE0005`|codec: 0 JPEG, 1 H.264, 2 HEVC|
|`0xC0DE0006`|calidad JPEG en entero: 85..92|
|`0xC0DE0007`|bitrate video en Mbit/s entero: 15..25|

HTTP local con `X-Cerritos: 1` y JSON (igual que zoom/fps):

- `POST /video {"codec":"h264"}` (`mjpeg` o `hevc` tambien).
- `POST /calidad {"calidad":92}`. Es el techo del ajuste JPEG automatico.
- `POST /bitrate {"mbps":20}`.
- App sin capacidades nuevas: 409; valores invalidos: 400; sin encabezado propio: 403.
- `GET /estado`: agrega codec, capacidades, telemetria, usb_MB_s, usb_fps, bytes_usb,
  cuadros_usb, procesado_p50_ms, procesado_p95_ms y latencia_extremo_ms=null.

iOS Ajustes: techo JPEG 0.85..0.92, automatico activado por defecto, bitrate 15..25.
Cada 5 s JPEG sube 0.01 hacia el techo si envia >=95% de min(fps objetivo,capturados), ACK <30 ms,
caudal < 28 MB/s (`CameraWire.usbBudgetMBps`, ~80% de USB 2 por usbmux) y estado termico <alto.
Si no, baja 0.01 hasta 0.85. Desactivar automatico fija el valor elegido. (Revision Claude: antes era
ACK <50 ms sin mirar el caudal, y JPEG 0.90 a 60 c/s llenaba el cable USB 2 sin bajar la calidad.)
No promete 60 c/s si captura/CPU/USB no alcanza. El bitrate no se ajusta automaticamente.
Datos termicos de ProcessInfo.thermalState: **iOS no expone grados Celsius por API publica**.

## Salida OBS / detector y medicion

Ruta elegida: PyAV CPU (dos hilos SLICE dentro de un cuadro, sin FRAME threading) -> Conversor en otro
hilo: MJPEG FFmpeg directo en YUV420 con hasta 4 hilos SLICE (1080p qscale 2: 17 ms con 1 hilo, 8 con 2,
6 con 4 en el Ryzen 3600X) -> `/stream.mjpg`, `/foto.jpg` y navegador OBS existentes. El multipart agrega
`X-Secuencia-iPhone` (secuencia CCAM del cuadro) para medir latencia. `--jpeg-local 90..100`
ajusta solo esta conversion: indice 95 por defecto equivale a qscale 2, 90 a 3 y 100 a 1; no es
el porcentaje JPEG de CoreImage/Pillow. Huffman de una pasada, sin alterar la cuantizacion.
v1 se reenvia sin recomprimir. No necesita ffmpeg externo ni una GPU del PC.
Este camino reduce trafico USB al usar video; mantiene una conversion con perdida a JPEG local y la
codificacion final de OBS. No equivale a passthrough H.264/HEVC ni elimina todas las compresiones.

`procesado_ms` mide desde cabecera recibida hasta JPEG publicado (incluye cuerpo y decodificacion).
`ack_ms` mide envio->ACK en reloj iPhone. Ninguno mide captura->pantalla OBS. Relojes PC/iPhone
no estan sincronizados: no restar directamente sus timestamps. La meta <100 ms requiere
filmar simultaneamente un reloj/marca y su reproduccion en OBS, comparando con v1 en la misma escena.
Ver `../windows-python/CALIDAD_USB.md` para ensayo, criterios y resultados con limites declarados.

## Medicion simulada (Claude, 02-11-2026)

`windows-python/medir_latencia_simulada.py` lanza `simular_iphone.py` (iPhone CCAM simulado: video real
IMG_1679 1080p60 del iPhone SE 2, ventana 3, APP15, orden de codec, enlace limitado a 35 MB/s sin rafagas =
USB 2 Lightning) y el receptor real `recibir_iphone.py --directo`, y lee `/stream.mjpg` como OBS/detector.
El video va pre-codificado (libx264/libx265 sin B-frames, IDR cada 30) y la codificacion del iPhone se
modela como demora fija (JPEG 8 ms, VideoToolbox 6 ms: supuestos). Mismo reloj; 30 s por modo; Ryzen
3600X con ~40-60% de CPU ocupada por otros trabajos. Captura -> JPEG recibido por el cliente HTTP:

| Modo | c/s cliente | p50 ms | p95 ms | max ms | USB MB/s | CPU receptor |
|---|---:|---:|---:|---:|---:|---:|
| MJPEG 0.65 (app anterior) | 60.1 | 17.5 | 18.3 | 34.7 | 17.6 | 0.06 nucleos |
| MJPEG 0.90 (punto 1) | 59.6 | 36.2 | 49.8 | 67.7 | 32.7 | 0.13 |
| H.264 20 Mbit/s | 60.0 | 20.5 | 39.8 | 74.3 | 2.6 | 1.8 |
| HEVC 20 Mbit/s | 59.6 | 33.2 | 54.6 | 91.5 | 2.6 | 2.4 |

H.264 queda a la par de MJPEG 0.65 y mejor que JPEG 0.90 (que llena el cable USB 2 y duplica la
latencia), con 12 veces menos trafico. HEVC cuesta mas CPU de decodificar en el PC: preferir H.264.
Todo < 100 ms. NO incluye exposicion/ISP de la camara, usbmux real ni render de OBS (iguales para los
cuatro modos): la cifra optica final sigue pendiente de filmar reloj + OBS con el iPhone real.
Resultado: `windows-python/mediciones/latencia-simulada.json`. El error 10054 que anota el simulador al
final es el cierre del receptor por el medidor, no un fallo.

Referencias de implementacion: [Apple: live streaming](https://developer.apple.com/documentation/videotoolbox/encoding-video-for-live-streaming),
[Apple: desactivar reordenamiento](https://developer.apple.com/documentation/videotoolbox/kvtcompressionpropertykey_allowframereordering),
[PyAV: codecs](https://pyav.org/docs/stable/api/codec.html).
