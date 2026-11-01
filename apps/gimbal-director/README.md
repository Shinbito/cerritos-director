# TOKQI Controller — proyecto fuente

Aplicación nativa macOS en SwiftUI. Esta carpeta contiene el código de la versión fuente más reciente que se compiló para el controlador del gimbal. No incluye la app `.app` compilada.

## Contenido

- `Sources/TOKQIController/`: vistas, aplicación SwiftUI, lógica BLE/HID/GameController y codec M0X.
- `Package.swift`: paquete ejecutable SwiftPM; Xcode puede abrir este archivo directamente.
- `Resources/Info.plist`: metadatos y descripciones de permisos Bluetooth del bundle.
- `Scripts/build-app.sh`: compila en Release, arma el bundle `.app` y aplica firma local ad hoc.
- `docs/PROTOCOLO-BLE.md`: UUID, inicio de protocolo, trama PAN/TILT, checksum y parada.
- `docs/REGISTRO-PRUEBAS.md`: pruebas de hardware confirmadas y límites de los registros disponibles.

## Requisitos y compilación

- macOS 13 o posterior.
- Xcode con Swift 5.9 o posterior, o Xcode Command Line Tools.
- No hay paquetes Swift de terceros. Solo se usan frameworks de Apple: SwiftUI, CoreBluetooth, GameController, AppKit, IOKit/HID y UniformTypeIdentifiers.

En Terminal, desde esta carpeta:

```sh
./Scripts/build-app.sh
```

El resultado se crea en `outputs/TOKQI Controller.app`. Para abrir el ejecutable en modo desarrollo:

```sh
swift run TOKQIController
```

La app se firma ad hoc con `codesign -` y no está notarizada. No se usan ni se incluyen certificados privados, llaveros, contraseñas o claves de firma. Para compartir fuera del Mac de compilación puede ser necesario firmar/notarizar con una identidad propia.

## Arquitectura rápida

- `BLEController.swift`: escaneo y conexión CoreBluetooth, descubrimiento de servicios/características, notificaciones FFE2, envío sin respuesta a FFE1, controles de mouse/teclas/mandos, exportación de paquetes recibidos.
- `GimbalProtocol.swift`: UUID, handshake M0X, encuadre/checksum PAN-TILT y validación de telemetría.
- `ContentView.swift`: interfaz simple y sección avanzada plegable.
- `TOKQIControllerApp.swift`: punto de entrada SwiftUI.

El control automático de pelota y la integración con OBS todavía no están implementados en esta versión; este proyecto es la base funcional sobre la que se pueden añadir.

Consulta [`docs/PROTOCOLO-BLE.md`](docs/PROTOCOLO-BLE.md) y [`docs/REGISTRO-PRUEBAS.md`](docs/REGISTRO-PRUEBAS.md) antes de modificar el formato BLE.
