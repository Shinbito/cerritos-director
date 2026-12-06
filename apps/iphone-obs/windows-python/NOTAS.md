# Receptor: segunda pasada GPT (02-11-2026)

## Seguridad del Director — 13-11-2026

`ccam_gimbal.py` rechaza HTTP en 8766 y pide un saludo autenticado antes de las velocidades; una conexión
rechazada no detiene la válida. Estado/control 8767 valida Host/Origin/método/sesión. `recibir_iphone.py` aplica
la política a las rutas copiadas del gimbal y a todas las escrituras; GET de imagen/MJPEG/estado conserva
compatibilidad con OBS sin token, validando Host/Origin. Token compartido en `~/.cerritos/control-token`,
o CERRITOS_CONTROL_TOKEN_FILE/TOKEN; los clientes actualizados lo envían automáticamente. CCAM USB no cambia.
20 pruebas existentes y 6 nuevas de seguridad pasan sin iPhone/USB/BLE físicos. Sin commits/GPU.
Detalle y pendientes: `../../../ENTREGA_SEGURIDAD_DIRECTOR.md`.

## Calidad USB (cuarta tarea, 02-11-2026)

JPEG iPhone 0.90 configurable 0.85..0.92 y ajuste por fps/ACK/estado termico. VideoToolbox H.264/HEVC
15..25 Mbit/s, GOP 0.5 s, sin B-frames; CCAM v2 se negocia por anuncio APP15 compatible con JPEG v1.
Receptor PyAV CPU con conversion directa YUV/MJPEG, dos hilos SLICE, conserva URLs OBS/detector.
11 pruebas Python + 18 JS pasan. Ensayo sintetico 1080p final: H.264 13.42/19.16 ms p50/p95,
68.8 c/s aislados; HEVC 16.20/45.93 ms, 48.9 c/s. No prueban 60 USB ni <100 ms extremo a extremo.
Detalle, comandos y limites: [CALIDAD_USB.md](CALIDAD_USB.md); contrato [CCAM-v2.md](../protocol/CCAM-v2.md).
Intento fisico: usbmux ve iPhone pero rechaza puerto de app (codigo 3). Copia iOS fuera del worktree
denegada por permisos. Pendiente Claude sincronizar/compilar, instalar y medir partido completo/latencia optica.

Cambios: ultimo JPEG por cliente, SO_SNDBUF 16 KiB y deadline .75 s, comandos /zoom y /fps con X-Cerritos,
metadatos de zoom actual en estado y multipart. CCAM conserva cabecera de 24 bytes y ACK inmediato.

Pruebas desde la raiz:
```
D:/futbol-bot/venv/Scripts/python.exe -m unittest discover -s apps/iphone-obs/windows-python -p test_*.py
D:/futbol-bot/venv/Scripts/python.exe apps/iphone-obs/windows-python/prueba_larga.py --segundos 1800 --salida apps/gimbal-director/live/bench-resultados/receptor-30min.json
node apps/iphone-obs/obs-windows/tests/contract_tests.mjs
```

Ensayo 1803.6 s: edad del cliente lento mediana 609/625 ms, crecimiento 0/-15 ms (objetivos 30/60),
maximos 735/812 ms; rapido p99 16 ms y 29.9/54.3 c/s. Lector detenido no freno a los demas.
Correcto en ese ensayo; prueba final de 30 s: no acumula, pero 53.6 c/s a objetivo 60 hace fallar el
requisito de ritmo (>54). No ocultar ese resultado ni prometer 60 sostenidos en el iPhone real.
Los JSON se guardan en apps/gimbal-director/live/bench-resultados/. No se uso GPU.

El ensayo usa JPEG sintetico y HTTP real; no incluye compresion/temperatura del iPhone ni render OBS.
En OBS preferir Navegador (60 c/s configurable); comparar contra multimedia sin buffer con reloj filmado.
Compilar app Swift y plugin C++ en sus plataformas; pasos detallados en OPTIMIZACION_MAC.md ?8.
