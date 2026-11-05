# Entrega: "Cerritos Cámara" para el PC (05-11-2026)

Tarea: `D:\futbol-bot\tareas\TAREA_APOYO_CAMARA_PC.md`. Rama `gimbal-via-iphone` (worktree `D:\futbol-bot-gimbal-iphone`),
sin merge. Sin GPU (había `gpu.lock`: el detector corrió en CPU).

![Cerritos Cámara](capturas/camara_pc.jpg)

## Cómo se usa

1. Doble clic en **"Cerritos Camara"** del Escritorio (reemplaza a "Cerritos Camara (PC).lnk", que abría
   `recibir_iphone.py` en una consola). Abre `dist\camara\win-unpacked\Cerritos Camara.exe`. También está el portable
   de un solo archivo `dist\camara\Cerritos Camara.exe` (~126 MB, tarda ~20 s en abrir).
2. Conectar el iPhone por cable con la app Cerritos Cámara abierta (aceptar "Confiar"). La imagen aparece sola; la
   pelota se marca con un círculo rojo, los jugadores con cuadros grises y la zona del Suave con línea punteada.
3. Gimbal: **Vía iPhone (USB)** (por defecto; el iPhone lo mueve por su Bluetooth) o **Bluetooth del PC**. Arriba se ve
   "Gimbal conectado · X ms" (latencia USB ida y vuelta, eco del protocolo).
4. Modos: **Suave** (por defecto), **Preciso**, **Manual** (joystick, flechas o teclado), **Reposo**. Botón grande
   **PARAR** (o Espacio) = DETENER inmediato y enganchado hasta **REANUDAR**.
5. Ajustes: velocidad máxima, velocidad manual, invertir ejes, zona central del Suave, nombre Bluetooth, iPhone (UDID).

Detalle técnico: [apps/camara-pc/LEEME.md](../apps/camara-pc/LEEME.md).

## Qué se hizo

- `apps/camara-pc/` nuevo: `main.cjs` (Electron 43, ventana "Cerritos Cámara", logo, instancia única, cierre limpio),
  `servidor.mjs` (arranca receptor/puente, detector + seguidor, órdenes a 20 Hz), `control.mjs` (reglas), `pagina.html`,
  `tests.mjs`, `probar.mjs`, `empaquetar.ps1` (compila y crea el acceso directo), `LEEME.md`.
- **Reusa el motor** sin reescribirlo: `detector.mjs`, `prediccion.mjs` (modos preciso/suave con `setModo`; la zona y la
  velocidad máxima se ajustan sobre `seguidor.c`), `fuente_mjpeg.mjs`, `engine.mjs` (BallTracker). La salida es la misma
  de siempre (JSON por línea a 127.0.0.1:8766, estado en 8767), así sirven `recibir_iphone.py --gimbal` y `gimbal_ble.py`.
- `gimbal_ble.py`: nuevo `--puertos ordenes,estado` (por defecto 8766,8767: sin cambios para el Director).
- `iphone_gimbal_falso.py`: nuevo `--video/--cuadros/--desde/--fps` para mandar cuadros reales (probar la pelota en la
  vista previa). Sin `--video` hace lo mismo que antes.

## Qué se probó (sin hardware)

- `node apps/camara-pc/tests.mjs`: 12/12 (modos, PARAR, seguro 300 ms, límites, invertir, estado de los puentes).
- `node apps/camara-pc/probar.mjs --video D:/futbol-bot/IMG_1679.MOV`: **15/15**, en `tareas/VALIDACION_CAMARA_PC.json`:
  imagen 12-21 fps, gimbal vía iPhone conectado, detector CPU 8/s (113 ms), pelota marcada en 16 de 30 muestras (en el
  tramo del video hay momentos sin pelota a la vista), orden manual llega al puente (pan 0,6 / tilt -0,3), al soltar
  frena (311 ms), invertir, PARAR deja el puente DETENIDO y quieto en 1 ms aunque se siga apretando, Reanudar, Reposo,
  **sin imagen frena en 295 ms**, el iPhone vuelve y todo se reconecta solo, Salir cierra receptor y puente.
- A mano: salida "Bluetooth del PC" arranca `gimbal_ble.py` y muestra "este PC no tiene Bluetooth"; volver a "Vía iPhone"
  reconecta. Órdenes sin `X-Cerritos` se rechazan (403).
- La ventana Electron, desde el repo y el `.exe` empaquetado: abre, muestra imagen + pelota + estados (captura arriba)
  y cierra sin dejar procesos ni puertos abiertos.
- `test_gimbal.py` + `test_receptor.py`: 11/11 siguen pasando.

## Qué falta / límites

- **No se probó con el iPhone real ni con el gimbal físico** (no hay hardware aquí): falta conectar el iPhone con la
  app que trae el puente (`CerritosCamera-gimbal-puente.ipa`) y el TOKQI M0X, y revisar: sentido de giro (si va al revés,
  usar "Invertir"), latencia real (esperado < 30 ms por USB), que PARAR y desenchufar frenen el gimbal de verdad.
- "Bluetooth del PC": este PC no tiene Bluetooth; solo se probó que arranca y avisa.
- Detector en CPU (por `gpu.lock`): ~8 detecciones/s a 320 px. Con la GPU libre usa DirectML (más rápido); no se midió.
  El círculo de la pelota va ~130-170 ms atrás del video (es la edad de la detección).
- Si Cerritos Director está abierto, ocupa 8090/8766/8767: la app usa esos (lo avisa), pero no hay que mover el gimbal
  desde los dos a la vez.
- Sin firma de código: SmartScreen puede avisar la primera vez ("Más información" → "Ejecutar de todas formas").
- El zoom automático del Director (búsqueda gran angular) está apagado en esta app (`busqueda:false`).
