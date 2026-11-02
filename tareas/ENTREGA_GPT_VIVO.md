# Entrega GPT: vivo, tercera pasada (02-11-2026)

Rama vivo-mac, sin commits ni GPU. Conservados cambios previos; pipeline/ y var.mjs intactos.

- 12 ONNX Small/Nano (384/448/512, fp32/fp16) validados; 28 bench CPU contra Medium 448. Nano 448 candidato de dia: 16/18, 235 ms, RSS 350 MB; noche 14/34 frente a 22/34 Medium. Main/panel/lanzador permiten elegirlo.
- 54 candidatos calibrados por partido: Cuervos 1.8-2.2% fuera; Whisky 7.2-8.6%; IMG 2.0-22.3%. **Meta <3% sin cumplir.** No hay dos partidos completos con trayectoria; configuracion conservada.
- Punto 4 agregado: local **1080p60 HEVC, 18 Mbit/s** por defecto; 4K opcional apagado, calidad real visible. Corregidas fuentes Xcode. Nueve pruebas Swift preparadas para GitHub, sin ejecutar aqui.
- Pasan 94 comprobaciones vivo, 4 Python, 18 CCAM y 10 partido; cinco fuentes Swift en Sources verificadas. Integracion CPU: control ~20 Hz, MJPEG cuadro->orden 284 ms. Swift/IPA/hardware sin compilar/probar aqui.
- **Copias pendientes por permisos fuera del worktree:** modelos a D:/futbol-bot y Swift a D:/cerritos-camera-ios. Listos `Scripts/entregar_modelos.ps1` (gimbal-director) e `ios/Scripts/sincronizar_ios.ps1` (iphone-obs), con SHA256. Claude hace push/compilacion.

Tablas: `apps/gimbal-director/live/bench-resultados/TERCERA_PASADA.md`. Pasos iPhone/HEVC/zoom/60: `apps/gimbal-director/PRUEBA_IPHONE.md`. Detalle: OPTIMIZACION_MAC.md seccion 9. Graphify actualizado con advertencias previas de dos archivos y un temporal sin acceso.

## Calidad USB

Implementacion de TAREA_GPT_VIVO_4, sin commits ni procesos GPU del PC:

- JPEG iPhone de 0.65 a **0.90**, configurable 0.85..0.92 en Ajustes o `POST /calidad`. Ajuste automatico
  cada 5 s dentro de ese rango segun ritmo, ACK y estado termico. App y /estado muestran caudal MB/s,
  fps de captura/envio/recepcion, calidad y estado termico. iOS no expone temperatura Celsius.
- VideoToolbox **H.264 y HEVC**, 1080p hasta 60 c/s, 20 Mbit/s (15..25), GOP 0.5 s, sin B-frames.
  Una captura codificandose y tres ACK; descarte antes de codificar, clave al cambiar formato.
  Video requiere iOS 17.4; instalacion iOS 16 sigue con JPEG. Error de encoder vuelve a JPEG.
- CCAM v2 negociado desde JPEG v1 con APP15 ignorable. Conserva clientes viejos, comandos de grabacion,
  fps/zoom y salida HTTP OBS/detector. Receptor `--codec h264` o `hevc`; predeterminado MJPEG hasta medir.
  PyAV CPU decodifica y convierte YUV a MJPEG local qscale 2 (indice 95), dos hilos SLICE. Este camino
  mantiene recompresion JPEG local y la codificacion final de OBS: no es passthrough comprimido.
- Contratos `apps/iphone-obs/protocol/CCAM-v1.md` y `CCAM-v2.md`, fixture v2 y pruebas actualizados.
  **11 pruebas Python y 18 vectores JS pasan**. Ambos codecs se probaron con bitstreams reales en CPU,
  referencias P, fragmentacion, retorno a JPEG y limites HTTP. Seis fuentes incluidas en Xcode verificadas.
  23 comprobaciones Foundation Swift preparadas (9 previas + 14 USB); no ejecutadas, sin Xcode en este PC.
- Ensayo **sintetico CPU**, 60 cuadros 1080p: H.264 p50/p95 **13.42/19.16 ms**, 68.8 c/s aislados;
  HEVC **16.20/45.93 ms**, 48.9 c/s. Proyeccion de video ~2.38/2.36 MB/s a 60 c/s; **no USB medido**.
  JPEG sintetico 0.85/0.90/0.92 proyecta 32.0/43.8/51.0 MB/s; no representa CoreImage/iPhone real.
  Comparacion inicial Pillow e intermedia guardadas junto al resultado final en `windows-python/mediciones/`.
- **Medicion fisica pendiente:** usbmux enumero el iPhone, pero la app rechazo puerto 2345 (codigo 3)
  en dos intentos. `mediciones/base-instalada.json` registra que no hubo medicion. Sin medidas de estado
  termico real, maximo JPEG sostenible ni latencia captura->OBS; **60 sostenidos y <100 ms no validados**.
  `medir_usb.py` registra muestras y dato optico externo; `CALIDAD_USB.md` define comparacion contra v1,
  ensayo de al menos 22 min y criterio de elegir el JPEG maximo sostenible.
- **Copia solicitada a D:/cerritos-camera-ios intentada y denegada por permisos** del entorno en
  CameraService.swift. Fuentes y proyecto listos en `tareas/ENTREGA_USB_IOS.zip`, con SHA256.
  Fuera de este entorno ejecutar `apps/iphone-obs/ios/Scripts/sincronizar_ios.ps1` (diez archivos,
  verifica SHA256, sin commits/push). Claude compila/instala en GitHub y luego se mide en iPhone/OBS.

Uso y resultados completos: `apps/iphone-obs/windows-python/CALIDAD_USB.md`. La implementacion y
verificacion CPU estan hechas; copia externa, compilacion iOS y validacion fisica siguen pendientes
por las restricciones descritas, sin afirmar la tarea fisica como terminada.

Graphify actualizado: 3055 nodos y 6521 relaciones. Advertencias previas de permisos en temporal de
modelos y extraccion parcial de constants.d.ts/plugin.cpp; sin errores nuevos de sintaxis informados.

## Revision y video USB (Claude)

02-11-2026, sin commits, sin GPU. GPT ya habia dejado implementado tambien el punto 2 (H.264/HEVC); se reviso,
se corrigio y se midio con un iPhone simulado.

**Revision de lo de GPT.** `npm test` (live) 94 OK; FORMATO_DETECCIONES sigue en v1 (solo campos agregados en
`gimbal`; `jugadores` -> `buscando` en `gimbal.estado` lo pidio TAREA_GPT_VIVO_2 y no hay otro consumidor).
Grabacion local: **1080p60 HEVC 18 Mbit/s por defecto**, 4K solo con el interruptor de Ajustes (apagado; clave
ausente = HD), respaldo 1080p30/720p. Xcode: las 6 fuentes en Sources con IDs unicos (LocalRecorder faltaba).
Correcciones Swift (no se puede compilar aqui; revisadas a mano + llaves balanceadas):
- `USBVideoEncoder`: ya no exige iOS 17.4 (el iPhone SE 2 del clip tiene iOS 18.5, pero no hacia falta: en
  iOS el H.264/HEVC siempre es por hardware; la clave RequireHardware solo se usa si existe). Diccionarios
  CF con tipo explicito (el `[:]` heterogeneo podia no compilar). Solo AllowFrameReordering=false y bitrate son
  obligatorios; RealTime/MaxFrameDelayCount/GOP/perfil no tumban el encoder si el hardware no los acepta.
- `CameraService`: un cuadro descartado por VideoToolbox ya no manda toda la sesion a JPEG (pide clave; 5
  seguidos si). Vigia: VideoToolbox sin responder 1 s -> JPEG (antes quedaba mudo). Zoom normal se
  reaplica al cambiar formato (4K on/off). Ajuste automatico JPEG: baja si ACK > 30 ms o > 28 MB/s.
- Receptor: `low_delay` y tolerar 0/varios cuadros por paquete (antes un SPS de VideoToolbox sin
  reordenamiento declarado podia cortar y reconectar en bucle); si el video falla al decodificar, las
  reconexiones quedan en MJPEG (`/estado.fallo_video`). `procesado_ms` con perf_counter (monotonic en Windows
  tiene pasos de 16 ms). Pillow ya no es requisito del video (y el tope <13 excluia el 13.0 instalado).

**Video USB.** Receptor: decodifica y ACKea en el hilo de recepcion; el JPEG local (4 hilos SLICE) lo hace un
hilo Conversor con ranura de un cuadro (sin cola, nunca un cuadro viejo pisa uno nuevo). `--codec auto` por
defecto: H.264 si el venv tiene PyAV, si no MJPEG como antes (el lanzador no cambia). Multipart agrega
`X-Secuencia-iPhone`. Nuevos: `simular_iphone.py`, `medir_latencia_simulada.py`, `--directo HOST:PUERTO`.
Captura -> JPEG recibido por un cliente MJPEG, 30 s, video real 1080p60, USB 2 limitado a 35 MB/s
(`windows-python/mediciones/latencia-simulada.json`; supuestos JPEG 8 ms / VideoToolbox 6 ms en el iPhone):

| Modo | c/s | p50 / p95 ms | USB MB/s | CPU receptor |
|---|---:|---:|---:|---:|
| MJPEG 0.65 (antes) | 60.1 | 17.5 / 18.3 | 17.6 | 0.06 nucleos |
| MJPEG 0.90 (punto 1) | 59.6 | 36.2 / 49.8 | 32.7 | 0.13 |
| **H.264 20 Mbit/s** | 60.0 | 20.5 / 39.8 | 2.6 | 1.8 |
| HEVC 20 Mbit/s | 59.6 | 33.2 / 54.6 | 2.6 | 2.4 |

Todo < 100 ms; H.264 no empeora respecto de hoy y JPEG 0.90 a 60 c/s casi llena el cable USB 2 (duplica
latencia). Falta lo optico real (camara, usbmux, OBS): filmar reloj + OBS con el iPhone (CALIDAD_USB.md).
Costo a vigilar en el Mac: ~1-2 nucleos para decodificar + JPEG local junto al detector.
Pruebas: 13 Python (2 nuevas: respaldo a MJPEG y `auto`), 18 CCAM, 94 vivo, verificar_proyecto 6 fuentes.

**Modelos (CPU Ryzen, 2 hilos; dia 18 balones / noche 34):** Medium v3 448 243 ms, 16/18 y 22/34;
Small 448 239 ms, 17/18 y 15/34; Nano 448 235 ms, 16/18 y 14/34; Nano 384 169 ms, 14/18 y 12/34
(fp16 mas lento en CPU). Misma resolucion = casi igual velocidad (mismo backbone): Nano solo gana a 384.
Nano 448 vale de dia, no de noche. **Calibracion: meta < 3% NO alcanzada** (Cuervos, calibracion, 1.8-2.2%;
validacion Whisky 7.2-8.6%, IMG 2.0-22.3%); config.json no se cambio.

**Copia iOS hecha** a D:\cerritos-camera-ios con `sincronizar_ios.ps1` (6 Swift + pbxproj + crear_ipa.sh +
2 pruebas Swift, SHA256 verificado, sin git; autocrlf normaliza los CRLF). `tareas/ENTREGA_USB_IOS.zip` queda
VIEJO (Swift de GPT sin estas correcciones): no usarlo. Pendiente orquestador: push/compilacion en GitHub
(primer build real del Swift nuevo), copiar modelos con `Scripts/entregar_modelos.ps1`, prueba en iPhone.
