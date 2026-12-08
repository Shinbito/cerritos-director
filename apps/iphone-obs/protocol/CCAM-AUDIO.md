# CCAM audio: micrófono del iPhone por USB (08-11-2026)

Mismo TCP USB/usbmux (puerto 2345) que CCAM v1/v2. El audio es opcional y solo se envía si el receptor lo pide,
así un receptor antiguo nunca ve un mensaje que no conoce.

## Negociación
1. El anuncio APP15 (CCAM-v2.md) agrega `"audio": ["pcm_s16le_48k_mono"]` si la app tiene micrófono con permiso.
2. El receptor manda `0xC0DE000B` + uint32 BE: 1 = enviar audio, 0 = apagado. Por defecto lo pide
   (`recibir_iphone.py --sin-audio` no lo pide). Cada conexión nueva empieza sin audio.
3. `0xC0DE000B` está dentro de las secuencias reservadas `0xC0DE0001..0xC0DE000F` (CCAM-GIMBAL.md).

## Mensaje de audio (iPhone -> PC): 24 bytes de cabecera + PCM
Enteros BE, mismo formato de cabecera que v1 y que el estado del gimbal (`>4sBBHIIQ`):

| Offset | Bytes | Contenido |
|---|---:|---|
| 0 | 4 | `CCAU` |
| 4 | 1 | versión 1 |
| 5 | 1 | flags 0 |
| 6 | 2 | 24 |
| 8 | 4 | largo del PCM (2..65536, par) |
| 12 | 4 | secuencia propia del audio (no es la de los cuadros) |
| 16 | 8 | tiempo de captura del bloque en el iPhone, ns |

Cuerpo: PCM 16 bit con signo little endian, mono, 48000 Hz (el iPhone convierte con AVAudioConverter).
**Sin ACK**: no ocupa la ventana de 3 cuadros del video. El receptor corta la conexión si llega audio sin pedirlo,
con versión/largo inválidos o largo impar.

## Receptor
- `GET /audio.pcm`: flujo crudo desde el presente (sin audio viejo); un cliente atrasado se corta y reconecta.
- La página `/?audio=1` (fuente Navegador de OBS; la URL la pone el Director) reproduce el audio con un colchón de ~60 ms; si se atrasa más de 300 ms
  salta al presente. En OBS: "Controlar audio mediante OBS" (`reroute_audio`, lo pone el Director) para tener la
  fuente en el mezclador. OBS solo mezcla el audio de las fuentes en la escena al aire.
- Para que no suene doble, `/` a secas es solo imagen en OBS: otra fuente del mismo receptor queda muda. En un navegador
  normal no suena hasta hacer clic en la imagen. La vista del Director usa solo `/stream.mjpg`, sin audio.
- `/audio.pcm` sigue las reglas de `/stream.mjpg`: sin credencial, solo este equipo, con Host/Origin válidos. Se cierra
  tras 5 s sin audio (la página reconecta) y responde 503 con `--sin-audio`.
- `/estado` agrega `audio`: `recibiendo`, `esperando`, `la app no envia audio` o `apagado`.

## Grabación local
El MP4 del iPhone lleva una pista AAC con los ajustes recomendados por AVCaptureAudioDataOutput. Sin permiso de
micrófono graba igual, sin sonido. El audio anterior al primer cuadro de video se descarta.
