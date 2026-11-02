# CCAM v1 — enlace de cámara Cerritos

Actualizacion Calidad USB (02-11-2026): JPEG por defecto 0.90, configurable 0.85..0.92.
La app nueva agrega APP15 `CCAM2` (ignorable por cualquier lector JPEG) para anunciar capacidades
y estado termico. La cabecera v1 sigue intacta. Video H.264/HEVC requiere negociacion explicita:
ver [CCAM-v2.md](CCAM-v2.md). Plugin OBS C++ y receptores antiguos conservan JPEG sin enviar ordenes nuevas.

Transporte: cliente OBS conecta por USB/usbmux al puerto TCP 2345 de la app iOS. Cada iPhone tiene su propio UDID. La app escucha solo en loopback IPv4 127.0.0.1; no publica Bonjour ni un servidor de cámara Wi-Fi. El acceso USB usa el soporte de Apple y la relación de confianza del dispositivo.

Por cada cuadro, la app envía una cabecera de 24 bytes y a continuación el JPEG. Todos los enteros de más de un byte son BIG ENDIAN.

| Offset | Bytes | Valor |
| --- | ---: | --- |
| 0 | 4 | ASCII CCAM |
| 4 | 1 | Versión 1 |
| 5 | 1 | Flags (ver extensiones) |
| 6 | 2 | Tamaño de cabecera 24 |
| 8 | 4 | Tamaño del JPEG, 1..8 MiB |
| 12 | 4 | Secuencia uint32, reinicia al abrir app y admite wrap |
| 16 | 8 | Captura en uptime del iPhone, nanosegundos uint64 |

La orientación se aplica a los píxeles antes de generar JPEG. No se depende de EXIF ni hay audio en v1. El receptor rechaza cabeceras inválidas y límites de tamaño antes de reservar memoria.

Tras recibir el JPEG, el receptor Python devuelve la secuencia uint32 BE de 4 bytes como ACK, sin esperar a OBS. El iPhone permite hasta TRES cuadros en vuelo; al llenarse esa ventana descarta nuevas capturas y no comprime ni encola otra imagen. Los ACK deben llegar en orden. Cada cuadro conserva su plazo original de 2 s; ACK de otro cuadro no renueva ese plazo. Un ACK incorrecto o vencido cierra el enlace. Compatible con receptores que devuelven un ACK por cuadro y con el iPhone anterior de ventana uno.

El reloj de captura del iPhone NO es comparable directamente con el reloj del PC. OBS asigna os_gettime_ns() al recibir/sacar cada cuadro. Este prototipo no mide latencia de una sola dirección ni garantiza sincronía de tres iPhones; hay que medir y ajustar el retardo en OBS.

Un USB puede fragmentar cualquier cabecera, cuerpo o ACK en varias lecturas TCP. Nunca se supone que recv devuelve un mensaje completo.

## Extensión: grabación controlada desde el PC (01-11-2026)
- Byte 5 de la cabecera (flags): bit 0 = el iPhone está grabando su copia local (1080p 60 fps a Fotos).
- Además de los ACK, el receptor puede enviar por el mismo canal un uint32 BE de orden: 0xC0DE0001 = empezar a grabar,
  0xC0DE0002 = detener. No reemplazan al ACK del cuadro pendiente ni cambian la secuencia.

## Extension compatible: zoom y envio a 60 c/s (02-11-2026)

Se mantienen version 1 y cabecera de 24 bytes. Flags: bit 0 grabando; bit 1 dispositivo dual-wide;
bits 2..7 = round((zoom - 1) * 16), solo si bit 1 esta activo. Zoom informado = 1 + (flags >> 2)/16.
En dual-wide: factor 1 = ultra gran angular (0.5x), 2 = normal (1x). Respaldo wide: bit 1 y bits altos
cero, factor y normal = 1. La cuantizacion informa el factor REAL durante la rampa, no solo la orden.
Actualizar el receptor C++ junto a la app: el antiguo rechazaba flags de grabacion incluso antes de esta extension.

Ordenes BE en el mismo canal de ACK, desde un solo escritor:

| Orden uint32 | Cuerpo adicional | Uso |
| --- | --- | --- |
| 0xC0DE0003 | float32 factor + float32 rate (8 bytes) | ZOOM: factor 1..2, rate >0..10; rampa suave AVFoundation |
| 0xC0DE0004 | uint32 fps (4 bytes) | 30 o 60; solo cambia envio USB, no grabacion local |

Cada mensaje puede llegar fragmentado. Las ordenes no cuentan como ACK ni liberan la ventana.
El emisor reserva las secuencias 0xC0DE0001..4 para evitar ambiguedad en sesiones largas.
`targetFPS` por defecto 60; UserDefaults `targetFPS=30` o POST `/fps` para bajar a 30.
La camara puede entregar menos si no admite 60, se calienta o tarda mucho en comprimir.

Receptor HTTP local (exige `X-Cerritos: 1`, JSON, camara conectada):
- `POST /zoom` con `{"factor":1,"rate":2}`; conserva solo ultima orden pendiente de zoom.
- `POST /fps` con `{"fps":30}`; conserva solo ultima orden pendiente de fps.
- `GET /estado` agrega `zoom`, `zoom_normal`, `gran_angular`; `fps` es el ritmo USB recibido.
- Cada parte MJPEG agrega `X-Zoom`, `X-Zoom-Normal`, `X-Cuadro-N`, `X-Cuadro-Monotonic`.
  Este ultimo reloj es SOLO del receptor: no compararlo con uptime del iPhone ni con performance.now de Node.

Fixtures en `protocol/fixtures.json`; pruebas de referencia JS en `obs-windows/tests/contract_tests.mjs`
y pruebas del receptor real en `windows-python/test_receptor.py`.
