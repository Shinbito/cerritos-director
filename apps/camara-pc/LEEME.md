# Cerritos Cámara (PC) — app de escritorio Windows

Equivalente en el PC de la app "TOKQI Controller" del Mac: muestra la imagen del iPhone conectado por USB con la pelota
marcada y mueve el gimbal TOKQI siguiéndola. Ventana propia (Electron 43, como el Director), logo de Cerritos.

```
iPhone (app Cerritos Cámara) --USB--> recibir_iphone.py --MJPEG--> servidor.mjs (detector + seguidor) --> 127.0.0.1:8766
   salida "iPhone":         recibir_iphone.py --gimbal  --USB--> iPhone --su Bluetooth--> gimbal   (CCAM-GIMBAL.md)
   salida "Bluetooth PC":   gimbal_ble.py                           --Bluetooth del PC--> gimbal
```

## Archivos

| Archivo | Qué es |
|---|---|
| `main.cjs` | Electron: arranca `servidor.mjs` con el Node embebido, ventana "Cerritos Cámara", cierre limpio (`/salir`) |
| `servidor.mjs` | Arranca el receptor del iPhone y el puente del gimbal, detecta (detector.mjs), sigue (prediccion.mjs) y manda la orden 20 veces/s |
| `control.mjs` | Reglas puras: modos, PARAR, seguro de 300 ms, velocidad máxima, invertir ejes, zona del Suave |
| `pagina.html` | La pantalla |
| `tests.mjs` | 12 pruebas de `control.mjs` (`node tests.mjs`) |
| `probar.mjs` | Prueba integrada sin hardware (iPhone simulado + receptor + servidor), deja un JSON |
| `empaquetar.ps1` | `npm ci` + pruebas + electron-builder + acceso directo "Cerritos Camara.lnk" en el Escritorio |

## Uso

- **Modos**: Suave (por defecto: zona central grande, corrige solo cuando la pelota sale), Preciso (pelota al centro),
  Manual (joystick, flechas en pantalla o del teclado; usarlos pasa a Manual) y Reposo (quieto, se sigue viendo todo).
  Teclas: flechas, 1-4 = modos, Espacio = PARAR/REANUDAR.
- **PARAR**: `POST 8767/detener` (DETENER con prioridad, enganchado en los dos puentes; el iPhone lo cumple al instante) y
  la app solo manda quieto hasta REANUDAR.
- **Gimbal**: "Vía iPhone (USB)" (por defecto: el receptor con `--gimbal`) o "Bluetooth del PC" (`gimbal_ble.py`; el PC
  necesita Bluetooth). Indicador: conectado y latencia USB ida y vuelta (eco de `seq` del protocolo; por Bluetooth del PC
  no hay eco, no se mide).
- **Ajustes** (se guardan en `%APPDATA%\Cerritos Cámara\ajustes.json`): velocidad máxima, velocidad manual, invertir
  izquierda/derecha y arriba/abajo (solo cambia lo que sale al gimbal: el seguidor sigue pensando en sus ejes), tamaño
  de la zona central del Suave, nombre Bluetooth del gimbal (M0X), iPhone (UDID, o el primero por USB).
- **Seguridad**: sin imagen nueva en 300 ms, Suave/Preciso mandan quieto (medido: 295-298 ms). Manual: al soltar,
  frena a los 0,3 s. Si la app se cierra o se cae, el puente ve el socket cerrado y manda quieto; si se cae el receptor o
  el cable, el iPhone frena solo a los 300 ms (CCAM-GIMBAL.md). Las órdenes de la pantalla exigen `X-Cerritos: 1`.
- **Detector**: modelo v3 (los .onnx fuera de git, se buscan en `CERRITOS_MODELOS`, `apps/gimbal-director/models` y
  `D:/futbol-bot/apps/gimbal-director/models`). Si existe `D:\futbol-bot\gpu.lock` detecta en la **CPU** a 320 px
  (~8 detecciones/s, 105-125 ms) para no usar la GPU; si no, DirectML con la resolución de `config.json`.
- Si al abrir ya hay un receptor en 8090 o un puente en 8766/8767 (p. ej. **Cerritos Director abierto**), la app usa ese
  y lo avisa ("puente de otro programa"): no abrir las dos a la vez moviendo el mismo gimbal.

Puertos: pantalla 8089 (o el siguiente libre), receptor 8090, gimbal 8766/8767 (los mismos que el Director).
Registro: `%APPDATA%\Cerritos Cámara\logs\camara.log` y `app.log`.

## Compilar

```
powershell -ExecutionPolicy Bypass -File apps\camara-pc\empaquetar.ps1
```
Deja `dist\camara\Cerritos Camara.exe` (portable, ~126 MB, tarda ~20 s en abrir porque se descomprime) y
`dist\camara\win-unpacked\` (abre al tiro; el acceso directo del Escritorio apunta ahí). Necesita Node 22+ y el Python
del bot (`D:\futbol-bot\venv`, o `CERRITOS_PYTHON`) con `bleak` para la salida Bluetooth del PC.

Desde el repo: `cd apps\camara-pc && npm start` (o `node servidor.mjs` y abrir http://127.0.0.1:8089/).

## Probar sin hardware

```
node apps/camara-pc/tests.mjs
node apps/camara-pc/probar.mjs --video D:/futbol-bot/IMG_1679.MOV --salida tareas/VALIDACION_CAMARA_PC.json
```
A mano: `python iphone_gimbal_falso.py --puerto 23460 --video D:/futbol-bot/IMG_1679.MOV --desde 20` y
`npm start -- --directo 127.0.0.1:23460` (con `--receptor 18090 --gimbal-puertos 18766,18767` si el Director está abierto).
`CERRITOS_CAMARA_CAPTURA=archivo.png` guarda una captura de la ventana a los 12 s y cierra (para revisar la pantalla).
