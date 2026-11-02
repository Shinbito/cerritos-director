# Calidad USB: uso y verificacion

JPEG iPhone sube de 0.65 a **0.90** por defecto. Ajustes permite techo 0.85..0.92, ajuste automatico
por fps/ACK/estado termico y bitrate video 15..25 Mbit/s. La app informa MB/s, enviados/capturados,
ACK y estado termico. iOS no ofrece temperatura en grados por API publica.

La app incorpora VideoToolbox H.264 y HEVC: 20 Mbit/s por defecto, sin B-frames, GOP 0.5 s,
lado mayor 1920, ventana tres y una captura en codificacion. Video funciona desde iOS 16 (revision
Claude: ya no exige 17.4; en iOS el H.264/HEVC siempre es por hardware). Xcode incluye el encoder nuevo.
El script de IPA ejecuta primero las pruebas Foundation de grabacion y CCAM (23 comprobaciones
preparadas, sin ejecutar en Windows).

## Empezar

Usar el Python del venv del receptor. Los paquetes ya estaban en el venv de este PC; no se instalaron
paquetes globales ni se ejecuto GPU del PC. Si hace falta, instalar `requirements-video.txt` en ese venv.

```powershell
# Primero compilar/instalar la app nueva. En el Mac/PC receptor:
python recibir_iphone.py --puerto 8090        # --codec auto: H.264 si hay PyAV, si no MJPEG
# OBS Navegador: http://127.0.0.1:8090/ ; seleccionar 60 c/s en OBS.
# OBS Fuente multimedia: http://127.0.0.1:8090/stream.mjpg ; comparar sin buffer.
# Detector conserva la misma URL de MJPEG; /foto.jpg y /estado tambien se mantienen.
```

Sin `--codec` (= `auto`) se pide H.264 si el venv tiene PyAV; si no, MJPEG v1 como antes (el lanzador
no cambia). `--codec mjpeg` fuerza JPEG. Receptor nuevo con app antigua no manda orden video; app nueva
con plugin OBS C++ recibe JPEG v1. Un fallo de VideoToolbox vuelve a JPEG y muestra aviso; un fallo al
decodificar en el receptor deja MJPEG en las reconexiones (`/estado.fallo_video`). No reintenta en bucle.

PyAV decodifica en CPU (hilo de recepcion, ACK apenas decodifica) y otro hilo (Conversor, ranura de
un cuadro, sin cola) convierte directamente YUV a JPEG local con encoder MJPEG de FFmpeg,
hasta cuatro hilos SLICE y Huffman de una pasada. `--jpeg-local 95` es **indice**, qscale 2 (90 -> 3; 100 -> 1),
no porcentaje CoreImage/Pillow. No usa RGB/Pillow en la ruta de video. YUV420 conserva el submuestreo
del video. OBS sigue codificando al transmitir/grabar: este camino no es passthrough ni elimina
todas las compresiones. JPEG v1 se reenvia sin modificarlo.

Controles (PowerShell, receptor abierto):

```powershell
$cabecerasUSB = @{ 'X-Cerritos' = '1' }
Invoke-RestMethod http://127.0.0.1:8090/calidad -Method Post -Headers $cabecerasUSB -ContentType application/json -Body '{"calidad":92}'
Invoke-RestMethod http://127.0.0.1:8090/video -Method Post -Headers $cabecerasUSB -ContentType application/json -Body '{"codec":"h264"}'
Invoke-RestMethod http://127.0.0.1:8090/bitrate -Method Post -Headers $cabecerasUSB -ContentType application/json -Body '{"mbps":20}'
```

## Medir en el iPhone real

1. Abrir app nueva en primer plano, USB con confianza y 1080p60; fijar escena, luz y configuracion OBS.
2. Medir MJPEG 0.85, 0.90 y 0.92 durante al menos 10 minutos cada uno; desactivar ajuste automatico para
   comparar niveles fijos, y luego probarlo activado durante un tiempo completo (22 minutos o mas).
   Repetir grabando localmente: el segundo encoder tambien puede afectar temperatura/fps.
3. Registrar MB/s, fps capturados/enviados/recibidos, estado termico y ACK. Elegir el mayor JPEG que
   mantenga ~60 c/s (al menos 57 c/s en 95% de ventanas, sin calentamiento alto persistente ni cortes).
   Este es el criterio de ensayo, no una medida conseguida aqui.
4. Repetir H.264/HEVC a 15/20/25 Mbit/s. H.264 es el primer candidato por los ensayos CPU de abajo.
5. Filmar juntos un reloj con milisegundos (o destello) y la pantalla de OBS que lo reproduce. Contar
   cuadros entre el evento real y su copia. Usar 120/240 fps de otra camara si esta disponible;
   60 fps solo distingue intervalos de ~16.7 ms. Tomar al menos 30 eventos por modo y comparar p50/p95.
   Aceptar video solo si no empeora la referencia MJPEG y queda <100 ms. Guardar grabacion y valores.

```powershell
# Sin receptor abierto: ocupa exclusivamente el canal USB y guarda muestras cada segundo.
python medir_usb.py --segundos 600 --fps 60 --calidad 90 --salida mediciones/iphone-jpeg90.json
python medir_usb.py --segundos 600 --codec h264 --fps 60 --salida mediciones/iphone-h264.json
# Con receptor y OBS ya abiertos: no abre un segundo enlace USB ni cambia configuracion.
python medir_usb.py --url http://127.0.0.1:8090 --segundos 600 --salida mediciones/obs-h264.json
# --latencia-optica-ms acepta un dato medido por fuera; no lo calcula del ACK.
```

`procesado_p50_ms/p95_ms` es tiempo del receptor tras leer cabecera, incluyendo cuerpo y conversion.
`ack_ms` es ida y vuelta en reloj iPhone. Ninguno demuestra latencia optica. `latencia_extremo_ms`
queda null en /estado. No restar uptime iPhone de monotonic del PC.

## Resultados de esta tarea

`mediciones/base-instalada.json`: iPhone presente en usbmux, pero puerto 2345 rechazado con codigo 3
en dos intentos. No se consiguieron cuadros ni mediciones reales. No se midio temperatura, maximo
JPEG sostenible ni captura->OBS. Se pidio abrir la app; la nueva version aun requiere compilar/instalar.

Ensayo sintetico CPU, 60 cuadros 1920x1080, PyAV 19.0.2, textura reproducible:

| Ruta | p50 procesado | p95 | Rendimiento secuencial aislado |
|---|---:|---:|---:|
| H.264 + Pillow inicial | 21.96 ms | 37.37 ms | 41.4 c/s |
| HEVC + Pillow inicial | 25.38 ms | 82.08 ms | 19.9 c/s |
| H.264 + YUV/MJPEG final | 13.42 ms | 19.16 ms | 68.8 c/s |
| HEVC + YUV/MJPEG final | 16.20 ms | 45.93 ms | 48.9 c/s |

JSON completos: `mediciones/cpu-1080p.json` (Pillow inicial), `cpu-1080p-optimizado.json`
(ensayo intermedio de MJPEG un hilo) y `cpu-1080p-slice.json` (codigo final).
Los ~2.38/2.36 MB/s del video son proyecciones a 60 c/s de los bytes comprimidos sinteticos,
**no USB medido**. Los JPEG sinteticos a 0.85/0.90/0.92 proyectan 32.0/43.8/51.0 MB/s;
dependen mucho de la escena y del encoder, y no predicen los bytes de CoreImage en el iPhone.
La referencia a 0.65 proyecta 14.0 MB/s. No usar estos numeros para afirmar 60 sostenidos o <100 ms.

## Latencia con iPhone simulado (Claude, 02-11-2026)

```powershell
python medir_latencia_simulada.py --modos mjpeg65 mjpeg90 h264 hevc --segundos 30 --salida mediciones/latencia-simulada.json
```

Captura -> JPEG recibido en `/stream.mjpg`, p50/p95: MJPEG 0.65 17.5/18.3 ms; MJPEG 0.90 36.2/49.8 ms
(32.7 MB/s: llena USB 2); H.264 20.5/39.8 ms (2.6 MB/s, ~1.8 nucleos del Ryzen); HEVC 33.2/54.6 ms
(~2.4 nucleos). Los cuatro a ~60 c/s. Supuestos, metodo y limites en `../protocol/CCAM-v2.md`
("Medicion simulada"). Por eso el receptor pide H.264 por defecto si tiene PyAV, y el ajuste automatico
JPEG de la app ahora baja la calidad si el caudal pasa de 28 MB/s o el ACK de 30 ms.

## Pruebas y entrega iOS

```powershell
python -m unittest discover -s apps/iphone-obs/windows-python -p 'test_*.py'
node apps/iphone-obs/obs-windows/tests/contract_tests.mjs
python apps/iphone-obs/windows-python/bench_calidad_usb.py --cuadros 60 --salida mediciones/cpu.json
# Desde este worktree, fuera del entorno restringido:
& ./apps/iphone-obs/ios/Scripts/sincronizar_ios.ps1
```

11 pruebas Python pasan, incluyendo ambos codecs reales en CPU, referencias P, video fragmentado,
fallback, limites y HTTP; 18 vectores JS v1 pasan. Fixture v2 BE compartido por Swift/Python en
`../protocol/fixtures-v2.json`. Xcode contiene las seis fuentes Swift, verificado por sus referencias.
Pruebas Swift/IPA no ejecutadas aqui: falta Xcode. `tareas/ENTREGA_USB_IOS.zip` lleva las fuentes,
proyecto y scripts con manifiesto SHA256; la copia a D:/cerritos-camera-ios se intento y fue denegada
en CameraService.swift por los permisos del entorno. El script copia diez archivos y verifica hashes,
sin commit ni push. Claude debe sincronizarlo y compilarlo en GitHub antes de las pruebas fisicas.
