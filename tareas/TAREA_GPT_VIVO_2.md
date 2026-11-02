# Tarea GPT: seguimiento vivo — SEGUNDA PASADA

Mismo worktree `D:\futbol-bot-vivo` (rama vivo-mac), sin commits. Tu primera entrega: `tareas/ENTREGA_GPT_VIVO.md`.
Implementa las ACTUALIZACIONES 1 a 3 de `tareas/TAREA_GPT_VIVO.md` (leelas completas) en este orden:
1. URGENTE (ACT. 3): la imagen del gimbal en OBS se va ATRASANDO con el tiempo -> receptor sin acumulacion (siempre el
   ultimo cuadro por cliente, SO_SNDBUF chico), prueba larga que demuestre que el retraso no crece, y envio a 60 c/s.
2. Publicar en `/estado` y el SSE (FORMATO_DETECCIONES.md, sin romper v1) un bloque `gimbal`: {pan, tilt (orden enviada,
   -1..1 o la escala real), estado: siguiendo|perdida|buscando|quieto, objetivo (x,y), prediccion (x,y), zoom} a cada orden:
   el Director lo dibuja como flechitas (otro agente, otra rama).
3. ACT. 1: bajar la pelota fuera de cuadro a < 3% a 20-30 det/s calibrando con partidos completos de cache/.
4. ACT. 2: gran angular de busqueda (iOS dual-wide + comando ZOOM + estados en el seguidor + simulacion).
Nota del usuario: este PC es MAS LENTO que el M1 para inferir: optimizar aqui sirve. Mide todo tambien en modo solo-CPU
(proxy pesimista del Mac) y busca bajar latencia total cuadro->orden (preparado, cola, hilo, MJPEG). No uses la GPU para
pruebas largas sin revisar si hay un analisis corriendo (python analizar.py). Al final reescribe tareas/ENTREGA_GPT_VIVO.md (corto).

## ESTADO al lanzar (02-11 ~09:15, Claude)
- Ya hecho por Claude (commit afbf5ed): receptor con SO_SNDBUF chico (sin acumulacion; FALTA la prueba larga que lo
  demuestre) y `gimbal.estado` en publicar.mjs (punto 2 de esta tarea: solo revisa que este bien).
- AGREGADO: cuando existan `D:\futbol-bot\resultados_v4_small\checkpoint_best_total.pth` y `resultados_v4_nano\...`
  (se estan entrenando ahora; registro D:\futbol-bot\cache\cadena_livianos.log), adapta Scripts/exportar_onnx.py para
  RF-DETR Small/Nano (hoy es solo Medium), exportalos (384/448/512, fp32/fp16, clases.json) y medilos con bench.mjs
  (ms, recall balon dia/noche, RSS) junto a v3 Medium 448. Si aun no existen al llegar a este punto, dejalo listo y anotado.
- GPU OCUPADA entrenando Small/Nano hasta ~12:00: no la uses para pruebas largas; bench en CPU si (proxy del Mac lento).
- Orden: 60 c/s + prueba larga del receptor -> Small/Nano -> calibracion < 3% -> gran angular.
- AGREGADO (usuario): la app iOS se instalara con SIDELOADLY desde Windows (firma con su Apple ID). Sideloadly necesita un
  .ipa SIN firmar. Deja: (a) `apps/iphone-obs/ios/Scripts/crear_ipa.sh` que en un Mac con Xcode compile Release sin firma
  (xcodebuild ... CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO) y arme Payload/CerritosCamera.app -> CerritosCamera.ipa;
  (b) un workflow de GitHub Actions `.github/workflows/ios-ipa.yml` (runner macos-latest) que haga lo mismo y suba el .ipa
  como artefacto, por si el usuario prefiere compilar en la nube sin Mac. Documenta ambos en apps/iphone-obs/ios/LEEME.md.

## AGREGADO 2 (usuario): mandar el video GRABADO del iPhone al Mac por USB (para unir el partido y subirlo a YouTube)
En la app iOS (LocalRecorder.swift / CameraService.swift / CameraWire.swift) y el receptor (recibir_iphone.py): al cerrar
cada grabacion (1T, 2T), el iPhone ofrece el archivo al receptor por el tunel USB existente y lo envia por bloques
reanudables con sha256; el receptor lo guarda donde le diga la app Cerritos. Protocolo en
apps/iphone-obs/protocol/TRANSFERENCIA.md (lo coordina con el agente del Director, rama director-app, que hace la
recepcion/union/subida en Node: si el archivo ya existe en esa rama, respeta su formato). La transmision en vivo tiene
prioridad: la transferencia va mas lenta o se pausa mientras haya video en vivo. El archivo queda tambien en Fotos.
Prueba con un emulador de iPhone en Python (como prueba_larga.py) enviando un archivo de 2 GB con cortes.
