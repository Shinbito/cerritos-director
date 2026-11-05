# TAREA (Claude en el Mac, Xcode 14.2): Cerritos Cámara mueve el gimbal TOKQI

Repo: `cerritos-camera-ios` (rama nueva, p. ej. `gimbal-puente`). Protocolo: `CCAM-GIMBAL.md` (este directorio, rama
`gimbal-via-iphone` de futbol-bot). El lado PC ya esta hecho y probado con un iPhone simulado
(`windows-python/iphone_gimbal_falso.py` = **implementacion de referencia**: copia su logica a Swift).

Xcode 14.2 = Swift 5.7, SDK iOS 16: nada de `@Observable`, macros, `if`/`switch` como expresion ni `Task.sleep(for:)`
dentro de codigo que compile `swiftc` de los Scripts (usar `DispatchQueue`/`DispatchSourceTimer`). Minimo iOS 16.
iPhone **y iPad** (`TARGETED_DEVICE_FAMILY = "1,2"` ya esta).

## 0. Nombres visibles (sin tocar bundle id, target, carpetas ni repo)

- `CerritosCamera/Info.plist`: `CFBundleDisplayName` "Cerritos Camera" -> **"Cerritos Cámara"**. NO cambiar
  `PRODUCT_BUNDLE_IDENTIFIER = cl.cerritos.camera.usb`, `PRODUCT_NAME`, el esquema `CerritosCamera` ni rutas.
- `CerritosCameraApp.swift:19` `Text("Cerritos Camera USB")` -> `"Cerritos Cámara USB"`;
  `VivoBLE.swift:119` "Ajustes > Cerritos Camera" -> "Ajustes > Cerritos Cámara". LEEME.md / VIVO.md igual.
- El programa del PC se llama **Cerritos Director** en los textos de la app ("Conectado a Cerritos Director por USB"),
  p. ej. el mensaje de `CameraService.swift` "OBS conectado por USB" puede quedar "Cerritos Director conectado por USB".

## 1. Constantes y anuncio (`CerritosCamera/CameraWire.swift`)

```swift
static let commandGimbal: UInt32 = 0xC0DE_0008       // + 16 bytes: seq, t_ms, pan i16, tilt i16, modo u8, flags u8, res u16
static let commandGimbalStop: UInt32 = 0xC0DE_0009   // + 8 bytes: seq, motivo (0 quieto, 1 DETENER enganchado)
static let commandGimbalConfig: UInt32 = 0xC0DE_000A // + uint32 largo (1..1024) + JSON
static let reservedLast: UInt32 = 0xC0DE_000F
static func gimbalStatus(json: Data, lastSeq: UInt32, uptimeNS: UInt64) -> Data?  // "CCGM",1,1,0x0018,len,lastSeq,uptime + json (<=4096)
```

- `CameraService.swift:311 nextSequence()`: saltar `commandRecord...CameraWire.reservedLast` (hoy salta hasta
  `commandBitrate`).
- `CameraService.swift:302` metrics del APP15: agregar `"gimbal": 1`. Asi el receptor sabe que puede mandar ordenes.

## 2. Leer las ordenes (`CameraService.swift`)

- `receiveACK` (linea ~215): ademas de zoom/fps/video/quality/bitrate, si `valor` es `commandGimbal`,
  `commandGimbalStop` o `commandGimbalConfig` ir a `receiveCommand`. **Nunca** tratarlos como ACK.
- `receiveCommand` (linea ~372): largo por orden: Gimbal 16, Stop 8; Config: primero 4 bytes de largo
  (1..1024, si no: `disconnect()`), luego el JSON. Pasar el cuerpo al puente (`gimbal.orden(codigo, cuerpo)`) en la
  cola del puente, no en `queue` de la camara (no bloquear la camara). Recordar que pueden llegar fragmentadas
  (el patron `partial` actual ya lo resuelve).
- Enviar el estado: el puente pide `enviarEstadoGimbal(Data)`; en `queue`, si `peer != nil`,
  `peer.send(content:completion:)` **sin** tocar `awaitingACK` (no es cuadro). Solo despues de la primera orden de
  gimbal de esta conexion. Los cuadros y el estado salen de la misma `queue` -> nunca se intercalan bytes.
- `disconnect()` (linea ~188) y `shutdown()`: `gimbal.usbCortado()` -> quieto inmediato.

## 3. Bluetooth central: archivo nuevo `CerritosCamera/GimbalPuente.swift`

Agregarlo al target en `CerritosCamera.xcodeproj/project.pbxproj` (`Scripts/verificar_proyecto.py` revisa que
esten todos los .swift). Reutilizar el protocolo de `apps/gimbal-director/Sources/TOKQIController/GimbalProtocol.swift`
(copiar el enum tal cual a `CerritosCamera/GimbalProtocol.swift`: servicio FFE0, escritura FFE1, notify FFE2,
`handshakeRaw` / `handshakeWrapped`, `stickFrame(x:y:)`, `isTOKQIM02`, `containsDeviceInfoPacket`).
El flujo probado esta en `BLEController.swift` del mismo directorio (escaneo linea ~162, descubrimiento ~752/794/803,
handshake ~465, escritura con `canSendWriteWithoutResponse` ~255/301) y en `gimbal_ble.py`.

`final class GimbalPuente: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate`, todo en su propia
`DispatchQueue(label: "cl.cerritos.gimbal", qos: .userInitiated)` (como `PerifericoVivo` en `VivoBLE.swift`):

1. `CBCentralManager(delegate:queue:)` creado recien al recibir `{"accion":"conectar","nombre":"M0X"}` (o al elegir
   AUTONOMO), para no pedir permiso a quien no usa gimbal. Estados `poweredOff` -> `bluetooth_apagado`,
   `unauthorized` -> `sin_permiso`.
2. Escaneo `scanForPeripherals(withServices: nil)`; aceptar nombre que empiece con el prefijo pedido tratando O y 0
   como iguales (`MOX-`/`M0X-`/`M02-`, `GimbalProtocol.isTOKQIM02`). Timeout 8 s y reintentar.
3. Conectar, descubrir FFE0 -> FFE1 (writeWithoutResponse) y FFE2 (setNotifyValue true).
4. Handshake: alternar `handshakeWrapped` / `handshakeRaw` cada 0,5 s (max 40) hasta la primera notificacion FFE2
   (`containsDeviceInfoPacket` o cualquier dato). Sin respuesta -> `error`, desconectar y reintentar en 3 s.
5. Ya `conectado`: `DispatchSourceTimer` de **50 ms** (20 Hz). En cada tick, si
   `peripheral.canSendWriteWithoutResponse`, escribir `stickFrame(x: 128 + Int(pan/1000*24), y: 128 + Int(tilt/1000*18))`
   con la orden vigente; si no puede, saltar (nunca encolar tramas viejas). Al desconectarse: reconectar solo.

Estado de las ordenes (copiar `PuenteIphone` de `iphone_gimbal_falso.py`):

- **CMD**: descartar si `seq` no es posterior (con wrap: `0 < (seq &- ultimo) < 0x8000_0000`) al ultimo CMD o al
  ultimo STOP. Guardar `ultimoSeq`, hora de llegada, `pan`/`tilt` limitados a `[-1000,1000]` y al limite de Ajustes
  (`gimbalMaxPan`, `gimbalMaxTilt`, 0..1, por defecto 1; nunca mas).
- **Seguro 300 ms**: en el tick, si pasaron > 0,300 s desde el ultimo CMD -> escribir quieto (128,128),
  `frenado = true`.
- **STOP**: al recibirlo escribir quieto EN ESE MOMENTO (fuera del tick), `stopSeq = seq`; motivo 1 ->
  `detenido = true` hasta `{"accion":"reanudar"}` o el boton Reanudar.
- Quieto tambien en: `usbCortado()`, `UIApplication.willResignActive` / segundo plano, perdida de Bluetooth.
- **gimbal_estado** (CCGM, `CCAM-GIMBAL.md`): cada 200 ms y al cambiar `conectado/estado/detenido/frenado`, JSON
  `{conectado, estado, nombre, bateria (null si no se decodifica), ultimo_seq, retenido_ms (ahora - llegada de
  ultimo_seq, ms), frenado, detenido, ble_hz, rtt_ms (null), error, modo_app, autonomo_activo}`.
  `retenido_ms` es lo que permite al PC medir la latencia con un solo reloj: **no** omitirlo.

## 4. Pantalla (`CerritosCameraApp.swift`)

- Fila "Gimbal": estado (`Buscando M0X…` / `Conectado M0X-1234` / `Sin Bluetooth`), origen de las ordenes
  (`Cerritos Director por USB` / `Autónomo`), y boton grande rojo **Detener gimbal** (Reanudar cuando esta detenido).
  El boton tiene prioridad sobre todo (Director y autonomo).
- Selector **Modo del gimbal**: `Puente (Cerritos Director)` (por defecto) | `Autónomo`. Interruptor
  "Pasar a autónomo si Cerritos Director calla (2 s)". Guardar en UserDefaults (`gimbalModo`, `gimbalAutoRespaldo`).
- `Info.plist`: `NSBluetoothAlwaysUsageDescription` ya existe (texto de la tablet): ampliarlo: "...y mueve el gimbal
  TOKQI por Bluetooth". `UIBackgroundModes`: agregar `bluetooth-central` solo si se quiere seguir en segundo plano;
  por seguridad la app frena el gimbal al irse al fondo, asi que NO es necesario.

## 5. Modo AUTONOMO (iPhone y iPad, sin PC)

- Detector: `VivoServicio` / `DetectorRFDETR` (`VivoDetector.swift`) con `VivoModelo.nano` (RFDETRNano CoreML que ya
  trae la app). Reutilizar `VivoServicio.ofrecer(_:grabando:)` (ya recibe cada `CMSampleBuffer` desde
  `CameraService`, linea ~49 `var vivo`) y la pelota suavizada de `VivoSeguimiento.swift`; agregar una salida
  `alPelota: ((x: Double, y: Double, t: Double)?) -> Void` (coordenadas normalizadas 0..1 de la imagen).
  A 10-15 detecciones/s basta; con `thermalState >= .serious` bajar a 5 (como hace hoy `ofrecer`).
- Control: archivo nuevo `CerritosCamera/GimbalSuave.swift`, logica pura (sin UIKit) portada de
  `apps/gimbal-director/live/prediccion.mjs` modo **suave**: `controlSuave(corrige, ex, ey, c, vx, vy)` (linea ~219),
  zona central grande con histeresis (`zonaAncho`, `zonaAlto`, `retorno`, `bordeUrgente`), prediccion por velocidad
  de la pelota, `maxAccelSuave` (limite de aceleracion) y vuelta a quieto si se pierde la pelota > 1 s. Parametros
  por defecto: los de `prediccionDefaults` + `MODOS.suave` de ese archivo (ver tambien `tests_modo_suave.mjs` para
  casos de prueba que conviene copiar). Salida pan/tilt en -1..1 -> mismas milesimas y el MISMO camino de escritura
  (limite, seguro, DETENER): el autonomo "se manda a si mismo" CMD internos, asi la seguridad es una sola.
- Mando: si llega un `gimbal_cmd` por USB, el autonomo se pausa al instante (`autonomo_activo=false`) y manda
  Cerritos Director. Con "pasar a autónomo" activado, tras 2 s sin `gimbal_cmd` (y sin DETENER) vuelve el autonomo.
  En modo Puente sin esa opcion, el gimbal nunca se mueve solo.

## 6. Pruebas

1. `Scripts/pruebas_gimbal.swift` (como `pruebas_usb.swift`, compilado con `swiftc -parse-as-library
   CerritosCamera/CameraWire.swift CerritosCamera/GimbalProtocol.swift CerritosCamera/GimbalSuave.swift
   Scripts/pruebas_gimbal.swift` y llamado desde `Scripts/crear_ipa.sh` como las otras), con los **vectores de
   `CCAM-GIMBAL.md`**: decodificar `c0de0008 00000007 000004d2 01f4 ff06 02 00 0000` -> seq 7, pan 500, tilt -250,
   modo 2; trama de pan 500 / tilt -250 = `01 09 06 48 06 01 8c 7c 83`; quieto `...80 80 87`; pan 1000 `...98 80 b7`;
   pan 5000 se limita a 1000; seguro: sin CMD 301 ms -> quieto; STOP motivo 1 -> CMD posterior no mueve hasta
   reanudar; CMD con seq viejo tras STOP se descarta; estado CCGM con cabecera `4343474d 01 01 0018`.
   Y casos de `GimbalSuave` (pelota dentro de la zona -> 0; fuera -> corrige hacia el centro; aceleracion limitada).
2. Con el PC (Windows o Mac), iPhone por USB, gimbal encendido:
   ```
   python recibir_iphone.py --gimbal --puerto 8090          (en el Mac: cerrar antes la app TOKQI, usa 8766)
   curl http://127.0.0.1:8767/estado                       -> "salida":"iphone","capacidad":true,"conectado":true
   ```
   Luego en el lanzador (Cerritos Director) elegir **Vía iPhone**; el indicador debe decir
   "Gimbal vía iPhone: conectado · latencia X ms" (esperado < 30 ms por USB). `node prueba_gimbal.mjs` (panel 8095)
   con las flechas manuales mueve el gimbal.
3. Seguridad con el gimbal real: (a) matar `recibir_iphone.py` -> el gimbal se detiene en <= 0,3 s; (b) desenchufar
   el cable -> quieto al instante; (c) boton Detener del Director y del iPhone -> quieto en el acto y no se mueve
   hasta Reanudar; (d) app al fondo -> quieto.
4. Autonomo: sin cable, modo Autónomo, pelota real o video en una pantalla: sigue suave, sin tirones; en iPad igual.
   Medir temperatura (`thermalState`) 20 min.
5. Compatibilidad: app nueva con receptor viejo (sin `--gimbal`) = video igual que hoy; app vieja con receptor
   nuevo `--gimbal` = video igual, `8767/estado` dice "actualiza Cerritos Cámara" y nunca se envian ordenes.

Commits en espanol en la rama del repo iOS; sin push/merge salvo que el usuario lo pida.
