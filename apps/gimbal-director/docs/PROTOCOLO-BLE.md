# Notas del protocolo BLE M0X/TOKQI

La implementación ejecutable está en `Sources/TOKQIController/GimbalProtocol.swift` y el ciclo BLE en `BLEController.swift`.

## GATT observado

| Elemento | UUID | Uso observado / esperado |
|---|---|---|
| Servicio | `FFE0` | Servicio de control M0X |
| Escritura | `FFE1` | `Write Without Response` |
| Estado/notificaciones | `FFE2` | `Read` + `Notify` |

La app descubre los servicios y características, activa notificaciones de FFE2, lee las características legibles y elige FFE1 si ofrece `writeWithoutResponse`.

## Inicio de protocolo

La app alterna estas tramas por FFE1 cada 500 ms, hasta que FFE2 entrega una trama de información válida:

```text
48 04 00 04
01 09 04 48 04 00 04
```

La recepción continua de datos por FFE2 habilita el control en la app. No es un acuse de recibo individual para las órdenes PAN/TILT.

## Control PAN/TILT

La estructura usada por `GimbalProtocol.stickFrame(x:y:)` es:

```text
01 09 06 48 06 01 X Y CS
```

- `X`: velocidad PAN, byte entre `00` y `FF`; centro/quieto `80` (128).
- `Y`: velocidad TILT, mismo rango y centro.
- `CS = (06 XOR 01 XOR X XOR Y) + X`, módulo 256.
- Se envía a FFE1 con `CBCharacteristicWriteType.withoutResponse`.

Ejemplos generados por la misma función:

| Intención | X | Y | Trama |
|---|---:|---:|---|
| Centro/parada | 128 | 128 | `01 09 06 48 06 01 80 80 87` |
| PAN positivo de prueba | 138 | 128 | `01 09 06 48 06 01 8A 80 97` |
| TILT positivo de prueba | 128 | 138 | `01 09 06 48 06 01 80 8A 8D` |
| PAN observado en una prueba de usuario | 153 | 128 | `01 09 06 48 06 01 99 80 B7` |

Las direcciones físicas pueden invertirse en la capa de entrada; el byte de la trama expresa dirección/velocidad según el firmware del gimbal.

## Parada y centrado

La orden de reposo para ambos ejes es `X=128`, `Y=128`. `stopAndCenter()` la envía; con «Movimiento suave» activo, los valores intermedios se interpolan antes de emitir varias tramas finales centradas.

## Velocidad, seguro y DETENER (desde 0.2.0, igual que Cerritos Cámara)

- Las entradas dan milésimas (-1000..1000). `MandoGimbal` (GimbalMando.swift, copiado del iPhone) las limita con la
  velocidad máxima (0,1..1) y las pasa a byte: `128 + trunc(milésimas/1000 × escala)`, escala 24 PAN / 18 TILT por
  defecto (máximo probado; PAN 153 confirmado en el gimbal), ajustable 1..100. Vectores: quieto `010906480601808087`,
  PAN 1000 `0109064806019880b7`, PAN 500 TILT -250 `0109064806018c7c83`, PAN 1000 escala 48 `010906480601b080e7`.
- Seguro de 300 ms: si no llega una orden nueva en 300 ms, sale quieto (un ciclo de 20 Hz lo vigila).
- DETENER: enganchado, nada mueve hasta Reanudar. Al quedar listo el protocolo se manda una trama quieta.

## Telemetría FFE2

Los paquetes llegan continuamente. Se observó una trama de estado con prefijo `02 08 0B 84 0B 01 …`. La app guarda paquetes recibidos con fecha, bytes HEX y longitud; la sección avanzada permite exportarlos a CSV/TXT.

## Evidencia y límites

- La forma `01 09 06 48 06 01 X Y CS` está anotada en el código como comparada con 49 tramas BLE de Gimbal Show.
- El codec toma como referencia el proyecto público [OpenGimbal](https://github.com/ItzDFPlayer/OpenGimbal) (licencia MIT indicada por el repositorio) y fue adaptado a Swift.
- Los controles PAN/TILT de esta app se probaron físicamente en `M0X-020D03`; ver el registro de pruebas.
- FFE1 es Write Without Response: el callback local de CoreBluetooth confirma que se pasó el buffer a la pila BLE, pero el protocolo no devuelve confirmación por comando.
- No se encontró en los archivos del proyecto una captura cruda `.pklg`, `.pcap` ni exportación completa de PacketLogger. El resumen de captura y las confirmaciones de movimiento se documentan por separado; no se presenta una transcripción sintética como captura original.
