# TOKQI Controller — proyecto fuente

Aplicación nativa macOS en SwiftUI para el gimbal TOKQI (M0X): control **manual** (mouse, flechas, mandos) y modo
**autónomo** que sigue la pelota con el detector RF-DETR (Nano 2.0 o Medium) en CoreML. Desde la 0.2.0 usa el mismo
control del gimbal que la app del iPhone "Cerritos Cámara" (archivos copiados tal cual, ver abajo). No incluye la `.app`
compilada ni los modelos (fuera de git).

## Contenido

- `Sources/TOKQIController/`: vistas, aplicación SwiftUI, lógica BLE/HID/GameController, codec M0X y autónomo.
- `Scripts/pruebas_gimbal.swift` (copia del iPhone) y `Scripts/pruebas_tokqi.swift`: pruebas sin hardware; las corre `build-app.sh`.
- `Scripts/preparar_modelos.sh`: busca o baja Nano 2.0 y Medium y los deja compilados en el `.app`.
- `Scripts/medir_modelos.sh`: ms por cuadro de cada detector en el Mac (para elegir el de por defecto).
- `Package.swift`: paquete ejecutable SwiftPM; Xcode puede abrir este archivo directamente.
- `Resources/Info.plist`: metadatos y descripciones de permisos Bluetooth del bundle.
- `Scripts/build-app.sh`: compila en Release, arma el bundle `.app` y aplica firma local ad hoc.
- `docs/PROTOCOLO-BLE.md`: UUID, inicio de protocolo, trama PAN/TILT, checksum y parada.
- `docs/REGISTRO-PRUEBAS.md`: pruebas de hardware confirmadas y límites de los registros disponibles.

## Requisitos y compilación

- macOS 13 o posterior.
- Xcode con Swift 5.9 o posterior, o Xcode Command Line Tools.
- No hay paquetes Swift de terceros. Solo se usan frameworks de Apple: SwiftUI, CoreBluetooth, GameController, AppKit, IOKit/HID y UniformTypeIdentifiers.

**No se puede compilar en Windows.** En el Mac, desde esta carpeta (o con `mac/compilar_apps_mac.sh` del repo, que la
deja en el Escritorio):

```sh
bash Scripts/build-app.sh
```

Pasos: pruebas sin hardware (si fallan, para), `swift build -c release`, bundle, modelos (`Scripts/preparar_modelos.sh`:
`Modelos/` de esta carpeta o `gh` desde `Shinbito/cerritos-camera-ios`: Nano 2.0 de la rama `iphone-completa`, Medium del
release `modelos-v1`; necesita `gh auth login`) y firma ad hoc. Sin modelos la app igual abre y funciona en manual.

El resultado se crea en `outputs/TOKQI Controller.app`. Para abrir el ejecutable en modo desarrollo:

```sh
swift run TOKQIController
```

La app se firma ad hoc con `codesign -` y no está notarizada. No se usan ni se incluyen certificados privados, llaveros, contraseñas o claves de firma. Para compartir fuera del Mac de compilación puede ser necesario firmar/notarizar con una identidad propia.

## Control (igual que el gimbal de Cerritos Cámara)

- Todas las órdenes (mouse, flechas, mandos, entrada externa 8766 y autónomo) pasan por `MandoGimbal`
  (`GimbalMando.swift` del iPhone): **velocidad máxima** de giro y arriba/abajo (deslizadores 10-100 %, límite, no
  escala; claves `gimbalMaxPan`/`gimbalMaxTilt`), **escala del stick** 24 PAN / 18 TILT por defecto = máximo probado,
  ajustable 1-100 en "Más opciones" (`gimbalEscalaPan`/`gimbalEscalaTilt`), **seguro de 300 ms** (sin orden nueva, quieto)
  y **DETENER** enganchado (botón rojo o Espacio; nada mueve hasta REANUDAR).
- Ojo: antes el manual llegaba a 128 ± 127; ahora a fondo es 128 ± 24 (PAN) / ± 18 (TILT), lo probado en el gimbal.
  Para ir más rápido, subir la escala (queda marcado "sobre lo probado").
- Curva del mando físico: zona muerta 5 % y subida en cuadrado (la de siempre). Mouse y flechas: lineal.
- Autónomo: Manual / Autónomo arriba; detector Nano 2.0 o Medium (se recuerda), cámara elegible (iPhone por Continuity
  Camera, capturadora o webcam: la que va en el gimbal), 5-15 cuadros analizados/s (12) en su propia cola, vista previa con
  cajas (naranja pelota, celeste jugadores). Seguidor = modo Suave del iPhone (`GimbalSuave.swift`). El manual siempre
  gana: tocar el stick, el mouse o las flechas lo suspende y vuelve 2 s después de soltar. Sin cuadro analizado en 300 ms,
  quieto. "Invertir PAN/TILT del autónomo" por si el gimbal gira al revés.

Archivos copiados sin cambios del iPhone (`Shinbito/cerritos-camera-ios`, rama `iphone-completa`, bca3947; no editarlos
aquí, volver a copiarlos): `GimbalProtocol`, `GimbalMando`, `GimbalSuave`, `CameraWire` (solo se usa `word`),
`VivoPostproceso`, `VivoDetector` y `Scripts/pruebas_gimbal.swift`.

## Arquitectura rápida

- `BLEController.swift`: escaneo y conexión CoreBluetooth, descubrimiento de servicios/características, notificaciones FFE2, envío sin respuesta a FFE1, controles de mouse/teclas/mandos, exportación de paquetes recibidos.
- `GimbalProtocol.swift`: UUID, handshake M0X, encuadre/checksum PAN-TILT y validación de telemetría.
- `ControlManual.swift`: reglas propias (curva, flechas, joystick, el manual gana, cuadro fresco), sin Bluetooth.
- `VisionAutonoma.swift`: cámara (AVCaptureDevice), detector en cola propia, vista previa y cajas.
- `ContentView.swift`: interfaz simple y sección avanzada plegable.
- `TOKQIControllerApp.swift`: punto de entrada SwiftUI.

La entrada externa (Cerritos Director, `127.0.0.1:8766`, casilla "Entrada externa") sigue igual que antes.

## Probar en el Mac

1. `bash Scripts/build-app.sh` (las pruebas imprimen "N comprobaciones … correctas").
2. `bash Scripts/medir_modelos.sh --imagen cuadro.jpg` → tabla ms/cuadro de Nano 2.0 y Medium (el autónomo pide ≥ 10/s).
3. Manual con el gimbal: mouse, flechas, mando; "Probar PAN" debe dar `TX PAN 138`; DETENER (y Espacio) frena todo.
4. Autónomo: montar el iPhone en el gimbal, Continuity Camera, elegirlo en "Cámara", modo Autónomo; aceptar el permiso
   de cámara. Pelota a la derecha del cuadro → el gimbal gira a la derecha (si no, "Invertir PAN del autónomo"). Tocar el
   stick toma el control; a los 2 s vuelve el autónomo. Tapar la cámara o apagarla → quieto en 300 ms.

Consulta [`docs/PROTOCOLO-BLE.md`](docs/PROTOCOLO-BLE.md) y [`docs/REGISTRO-PRUEBAS.md`](docs/REGISTRO-PRUEBAS.md) antes de modificar el formato BLE.
