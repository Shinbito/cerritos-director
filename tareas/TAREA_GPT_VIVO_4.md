# Tarea GPT: MEJOR CALIDAD de la imagen iPhone -> OBS (lo que se transmite y se graba)
Worktree D:\futbol-bot-vivo, sin commits. Hoy el iPhone manda JPEG cuadro a cuadro (MJPEG) por USB y OBS recomprime:
doble compresion. Pedido del usuario:
1. YA: subir la calidad del JPEG en la app iOS (CameraService/CameraWire: calidad de compresion ~0.85-0.92, configurable),
   midiendo MB/s por USB, fps sostenidos (meta 60) y temperatura/estado termico del iPhone; ajustar el maximo que aguante.
2. SIGUIENTE: enviar VIDEO H.264/HEVC por el tunel USB en vez de MJPEG (VideoToolbox en el iPhone: baja latencia, GOP corto,
   sin B-frames, 15-25 Mbps 1080p60) y en el receptor (recibir_iphone.py) decodificar/reenviar para OBS y el detector
   (opciones: servir a OBS como fuente de medios por SRT/RTSP/MPEG-TS local con latencia minima, o decodificar con PyAV a
   cuadros y seguir sirviendo MJPEG local de alta calidad para la vista/detector). Mantener compatibilidad con MJPEG
   (negociacion de version CCAM) y medir latencia extremo a extremo: no empeorarla respecto de hoy (meta < 100 ms).
Actualizar protocol/CCAM*.md, tests, y copiar el Swift cambiado a D:\cerritos-camera-ios (Claude compila en GitHub).
Entrega: tareas/ENTREGA_GPT_VIVO.md (seccion "Calidad USB").
