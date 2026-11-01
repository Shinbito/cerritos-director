# Registro de pruebas de hardware disponibles

Este registro resume observaciones confirmadas durante el desarrollo. No es una captura binaria de BLE.

## Unidad y enlace

- Gimbal probado: `M0X-020D03`.
- macOS descubrió el servicio `FFE0`; FFE1 se enumeró como `Write Without Response` y FFE2 como `Read` + `Notify`.
- FFE2 entregó paquetes de estado continuamente, incluso con el gimbal quieto.
- La app completó la detección de telemetría y habilitó el control.

## Órdenes con movimiento físico confirmado por el usuario

| Prueba | Orden reportada | Resultado confirmado |
|---|---|---|
| PAN | `PAN 153 · TILT 128` durante una prueba breve | El usuario confirmó movimiento físico del gimbal. |
| TILT | `PAN 128 · TILT 138` durante la prueba TILT-only | El usuario confirmó que TILT se movió. |

El código actual ofrece también pruebas breves a 138/128 y 128/138 en `BLEController.testPan()` y `testTilt()`, repitiendo la velocidad y luego centrando. La trama y checksum que el source genera se documentan en `PROTOCOLO-BLE.md`.

## Límites de los registros

- No se halló un archivo crudo de PacketLogger guardado junto al proyecto fuente.
- La app exporta registros **recibidos** de FFE2 en CSV/TXT. No mantiene un archivo histórico de escrituras FFE1 ni un log completo de timestamps de TX.
- `Write Without Response` no da un acuse por orden, así que el movimiento físico observado por el usuario es la evidencia de aceptación disponible para esas pruebas.
- El movimiento suave y la inversión rápida de dirección han tenido iteraciones. La compatibilidad del formato PAN/TILT sí se comprobó físicamente; la fluidez de cada versión posterior no está certificada por una medición instrumental.
