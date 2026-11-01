# CCAM v1 — enlace de cámara Cerritos

Transporte: cliente OBS conecta por USB/usbmux al puerto TCP 2345 de la app iOS. Cada iPhone tiene su propio UDID. La app escucha solo en loopback IPv4 127.0.0.1; no publica Bonjour ni un servidor de cámara Wi-Fi. El acceso USB usa el soporte de Apple y la relación de confianza del dispositivo.

Por cada cuadro, la app envía una cabecera de 24 bytes y a continuación el JPEG. Todos los enteros de más de un byte son BIG ENDIAN.

| Offset | Bytes | Valor |
| --- | ---: | --- |
| 0 | 4 | ASCII CCAM |
| 4 | 1 | Versión 1 |
| 5 | 1 | Flags 0 |
| 6 | 2 | Tamaño de cabecera 24 |
| 8 | 4 | Tamaño del JPEG, 1..8 MiB |
| 12 | 4 | Secuencia uint32, reinicia al abrir app y admite wrap |
| 16 | 8 | Captura en uptime del iPhone, nanosegundos uint64 |

La orientación se aplica a los píxeles antes de generar JPEG. No se depende de EXIF ni hay audio en v1. El receptor rechaza cabeceras inválidas y límites de tamaño antes de reservar memoria.

Tras decodificar y entregar el cuadro a OBS, el receptor devuelve SOLO la secuencia uint32 BE de 4 bytes como ACK. El iPhone no envía otro cuadro hasta recibir ese ACK. Mientras espera descarta nuevas capturas; no crea una cola. Sin ACK en 2 s desconecta y permite reconectar. Un ACK incorrecto cierra el enlace.

El reloj de captura del iPhone NO es comparable directamente con el reloj del PC. OBS asigna os_gettime_ns() al recibir/sacar cada cuadro. Este prototipo no mide latencia de una sola dirección ni garantiza sincronía de tres iPhones; hay que medir y ajustar el retardo en OBS.

Un USB puede fragmentar cualquier cabecera, cuerpo o ACK en varias lecturas TCP. Nunca se supone que recv devuelve un mensaje completo.

## Extensión: grabación controlada desde el PC (01-11-2026)
- Byte 5 de la cabecera (flags): bit 0 = el iPhone está grabando su copia local (1080p 60 fps a Fotos).
- Además de los ACK, el receptor puede enviar por el mismo canal un uint32 BE de orden: 0xC0DE0001 = empezar a grabar,
  0xC0DE0002 = detener. No reemplazan al ACK del cuadro pendiente ni cambian la secuencia.
