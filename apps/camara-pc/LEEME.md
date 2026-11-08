# Cerritos Cámara (PC) — app de escritorio Windows

Equivalente en el PC de la app "TOKQI Controller" del Mac, **con la misma pantalla y el mismo control** (desde el
08-11-2026): encabezado, barra Manual / Autónomo + DETENER, GIMBAL y GIMBALS ENCONTRADOS, CONTROL (joystick, velocidad
máxima de giro y arriba/abajo, Detener y centrar) + MANDO FÍSICO, AUTÓNOMO con la vista previa y "Más opciones y
diagnóstico" (AJUSTES DEL MANDO, ESCALA DEL STICK, GATT / PROTOCOLO, PAQUETES RECIBIDOS · FFE2 con Exportar CSV/TXT).
Lo propio de Windows: imagen del iPhone por USB, salida vía iPhone o Bluetooth del PC, modos Suave/Preciso/Reposo.
Ventana propia (Electron 43, como el Director), logo de Cerritos.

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

- **Modos**: Manual / Autónomo arriba (como TOKQI). Autónomo = Suave (por defecto: zona central grande, corrige solo
  cuando la pelota sale) o Preciso (pelota al centro), en el panel AUTÓNOMO. Reposo (tecla 4) = quieto viendo todo.
  **El manual siempre gana**: mouse, flechas o mando mueven en cualquier modo y el autónomo vuelve 2 s después de soltar.
  Teclas: flechas, 1-4 = Suave/Preciso/Manual/Reposo, Espacio = DETENER/REANUDAR.
- **Mismos bytes que TOKQI Controller**: joystick (radio 60, derecha = PAN +, arriba = TILT +), flechas (→ PAN −,
  ↓ TILT −, como en el Mac), mando físico por la Gamepad API (curva de TOKQI: zona muerta 5 % y cuadrado; "Ajustes del
  mando": intercambiar, invertir PAN y TILT, los dos invertidos por defecto; "Usar palancas por separado"; "Movimiento
  suave"). El autónomo usa pan > 0 = derecha (CCAM) con "Invertir PAN/TILT del autónomo".
- **Velocidad**: "Velocidad máxima de giro / arriba/abajo" (10-100 %, límite de todo lo que sale) y **escala del stick**
  24 PAN / 18 TILT (máximo probado; 1-100 en "Más opciones"), igual que Cerritos Cámara del iPhone: por USB va como
  `gimbal_config {"accion":"escala"}` (POST 8767/escala) y por Bluetooth del PC la aplica gimbal_ble.py. "Probar PAN /
  TILT" manda 138 (10 sobre el centro) 1,26 s y compara la lectura de PAN (solo Bluetooth del PC la tiene).
- **PARAR**: `POST 8767/detener` (DETENER con prioridad, enganchado en los dos puentes; el iPhone lo cumple al instante) y
  la app solo manda quieto hasta REANUDAR.
- **Gimbal**: "Vía iPhone (USB)" (por defecto: el receptor con `--gimbal`) o "Bluetooth del PC" (`gimbal_ble.py`; el PC
  necesita Bluetooth). Indicador: conectado y latencia USB ida y vuelta (eco de `seq` del protocolo; por Bluetooth del PC
  no hay eco, no se mide).
- **Ajustes** (se guardan en `%APPDATA%\Cerritos Cámara\ajustes.json`; los viejos `velMax`/`velManual` se convierten
  solos): velocidad máxima de giro y arriba/abajo, escala del stick, detector (Nano 2.0 / Medium), ajustes del mando,
  movimiento suave, invertir PAN/TILT del autónomo, zona central del Suave, nombre Bluetooth del gimbal (M0X), iPhone
  (UDID, o el primero por USB).
- **Bluetooth del PC** (gimbal_ble.py): lista "Gimbals encontrados" (clic = conectar a ese), Buscar / Detener búsqueda /
  Reconectar / Desconectar, GATT / PROTOCOLO, paquetes FFE2 (últimos 120, exportar hasta 5000) y seguro de 0,3 s
  (`--vence 0.3`). Vía iPhone el Bluetooth es del iPhone: GATT y paquetes no llegan al PC (la pantalla lo avisa).
- **Seguridad**: sin imagen nueva en 300 ms, Suave/Preciso mandan quieto (medido: 295-298 ms). Manual: al soltar,
  frena a los 0,3 s. Si la app se cierra o se cae, el puente ve el socket cerrado y manda quieto; si se cae el receptor o
  el cable, el iPhone frena solo a los 300 ms (CCAM-GIMBAL.md). Las órdenes de la pantalla exigen `X-Cerritos: 1`.
- **Detector**: selector **Nano 2.0** (por defecto; 2 clases: balón + jugador en cancha, `models/v9_2c_nano/
  rfdetr-nano-448-fp16.onnx`) / **Medium** (Medium v3 de vivo, 8 clases, `models/medium_v3/rfdetr-medium-448-fp16.onnx`),
  se recuerda en ajustes. Los .onnx fuera de git (Nano 2.0: `Modelos/nano_2_0` de cerritos-camera-ios; Medium: rama
  `modelos` de cerritos-analisis-app); el `clases.json` de cada uno sí está en git. Se buscan en `CERRITOS_MODELOS`,
  `apps/gimbal-director/models` y `D:/futbol-bot/apps/gimbal-director/models`. Si existe `D:\futbol-bot\gpu.lock` detecta
  en la **CPU** (no usa la GPU del bot); si no, DirectML. `--modelo v3` fuerza el modelo viejo.

  Medido en este PC (Ryzen 5 3600X + RX 9060 XT, 50 cuadros reales de IMG_1679 a 448; `node medir_detectores.mjs`,
  resultados en `D:\Cerritos-entregas\camara-pc\mediciones_detectores.json`):

  | Modelo | Proveedor | p50 ms | p90 ms | cuadros/s | RAM | ≥ 10/s |
  |---|---|---:|---:|---:|---:|---|
  | Nano 2.0 | DirectML | 14,4 | 16,1 | 75,7 | 305 MB | sí |
  | Medium v3 | DirectML | 14,2 | 15,9 | 72,7 | 333 MB | sí |
  | Nano 2.0 | CPU 4 hilos | 215 | 231 | 4,8 | 435 MB | no |
  | Medium v3 | CPU 6 hilos | 192 | 222 | 5,2 | 449 MB | no |

  Por defecto **Nano 2.0 con DirectML** (menos RAM, solo balón y jugador: no apunta a la tribuna). Medium = opción de
  noche (en vivo ve más pelota de noche). Con gpu.lock (CPU) ninguno llega a 10/s a 448: ~5/s.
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
Sin abrir otra ventana (la app es de instancia única): `node servidor.mjs --puerto 18089 --receptor 18090
--gimbal-puertos 18766,18767 --directo 127.0.0.1:23471` y Edge sin ventana `--headless=new --screenshot` sobre
`http://127.0.0.1:18089/` (`#avanzado` abre "Más opciones"). Capturas del 08-11 en `D:\Cerritos-entregas\camara-pc\`.

## Paridad con TOKQI Controller (Mac)

| TOKQI Controller | Cerritos Cámara (PC) |
|---|---|
| Pantalla: encabezado, barra de modo, GIMBAL, GIMBALS ENCONTRADOS, CONTROL, MANDO FÍSICO, AUTÓNOMO, Más opciones, pie | igual (mismos textos y colores; logo de Cerritos en vez del ícono) |
| Joystick con mouse, flechas, mando GameController/HID | igual (mismos bytes); mando por la Gamepad API de Chromium |
| Velocidad máxima de giro / arriba-abajo, escala 24/18 (1-100), seguro 300 ms, DETENER (Espacio) | igual |
| Movimiento suave, palancas por separado, intercambiar/invertir ejes, Probar PAN/TILT | igual (Probar compara la lectura de PAN solo por Bluetooth del PC) |
| Buscar / lista de gimbals / Reconectar / Desconectar | igual por Bluetooth del PC; vía iPhone conecta el iPhone |
| GATT / PROTOCOLO y PAQUETES FFE2 con Exportar CSV/TXT y Limpiar | igual por Bluetooth del PC; vía iPhone no llegan al PC |
| Autónomo Nano 2.0 / Medium, vista previa con cajas, manual gana 2 s | igual; cámara = el iPhone por USB (no AVCaptureDevice); + Suave/Preciso y zona |
| Entrada externa 127.0.0.1:8766 (casilla) | no aplica: esta app ES la que manda en 8766 (si hay otro puente, lo avisa) |
