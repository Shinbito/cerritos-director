# CCAM-GIMBAL: el gimbal TOKQI por el cable USB del iPhone (03-11-2026)

Extension **compatible** de CCAM v1/v2 (no hay version 3 de cabecera de video). Mismo TCP USB/usbmux, puerto 2345,
mismo canal de ACK. Nombres visibles: **Cerritos Cámara** = la app del celular/tablet (camara + modelo Nano) y la parte de
escritorio que recibe al iPhone y saca las ordenes del gimbal (recibir_iphone.py); **Cerritos Director** = el programa
del PC (lanzador/Director).

Por que: el PC de transmision no tiene Bluetooth que funcione. Antes el PC/Mac hablaba con el gimbal por Bluetooth
(`apps/gimbal-director/windows/gimbal_ble.py`, app TOKQI del Mac). Ahora el Director **sigue calculando** el
seguimiento (main.mjs / prediccion.mjs: Preciso, Suave, camara fija) y manda las velocidades por el cable USB que ya
trae el video; Cerritos Cámara solo las **reenvia** al gimbal por su Bluetooth (modo PUENTE: no calcula, no se calienta).

```
main.mjs / prueba_gimbal.mjs --JSON {"pan","tilt"}--> 127.0.0.1:8766 (recibir_iphone.py --gimbal)
   --USB (canal de ACK, 25 Hz)--> Cerritos Cámara --BLE FFE1, 20 Hz--> TOKQI M0X
   <--USB gimbal_estado CCGM (5 Hz, eco del seq)--                     estado en 127.0.0.1:8767/estado
```

El Director conserva los puertos: escribe en 8766 y lee 8767 igual que con `gimbal_ble.py`. La "salida del gimbal" se elige en
el lanzador: `ble` (como hoy) o `iphone` (este documento).

## Autenticación local (13-11-2026)

Antes de las velocidades, la conexión TCP 8766 debe enviar `{"auth":"<token>"}\n`.
HTTP, un token incorrecto o una línea demasiado grande cierran la conexión. Solo se admite un controlador;
rechazar otro cliente no frena al controlador válido. Los clientes actualizados envían el saludo automáticamente.
Los pedidos HTTP a 8767 usan `Authorization: Bearer <token>` y un Host/Origin local válido.
Las escrituras del receptor HTTP de imágenes también exigen la credencial; OBS puede seguir leyendo imagen/estado
sin encabezados nuevos desde loopback. `X-Cerritos: 1` solo ya no autoriza las escrituras.

Node, Python y TOKQI comparten `~/.cerritos/control-token`. Se puede cambiar con CERRITOS_CONTROL_TOKEN_FILE
o CERRITOS_CONTROL_TOKEN, configurado igual para todos. El secreto es local al PC/Mac: el protocolo binario CCAM
por USB y su negociación con el iPhone siguen iguales. Configuración completa: `../../../ENTREGA_SEGURIDAD_DIRECTOR.md`.

## Negociacion (sin romper apps ni receptores antiguos)

1. La app nueva agrega `"gimbal": 1` al JSON del APP15 `CCAM2` (CCAM-v2.md, va en los JPEG del arranque).
2. El receptor manda ordenes de gimbal **solo** si vio ese anuncio en esta conexion y lo lanzaron con `--gimbal`.
   Una app antigua nunca recibe `0xC0DE0008..A` (las tomaria como ACK incorrecto y cortaria el enlace).
3. La app manda `gimbal_estado` **solo** despues de recibir la primera orden de gimbal de esta conexion. Un receptor
   antiguo nunca ve `CCGM`.
4. Secuencias de cuadro reservadas: ahora `0xC0DE0001..0xC0DE000F` (antes ..07). La app nueva las salta en
   `nextSequence()`; el receptor nuevo las rechaza.

## Director -> iPhone (canal de ACK, uint32 BE orden + cuerpo, todo BE)

| Orden | Cuerpo | Nombre |
|---|---|---|
| `0xC0DE0008` | 16 bytes: `seq u32`, `t_ms u32`, `pan i16`, `tilt i16`, `modo u8`, `flags u8`=0, `reservado u16`=0 | **gimbal_cmd** |
| `0xC0DE0009` | 8 bytes: `seq u32`, `motivo u32` (0 = quieto ya, 1 = DETENER enganchado) | **gimbal_stop** |
| `0xC0DE000A` | `largo u32` (1..1024) + JSON UTF-8 | **gimbal_config** (conectar / estado) |

- `seq`: contador propio del gimbal (no es la secuencia de cuadros), +1 por cada CMD/STOP, admite wrap. El iPhone
  descarta CMD con seq no posterior al ultimo (o a un STOP): una orden vieja nunca pisa un DETENER.
- `t_ms`: reloj del PC en ms (mod 2^32). Informativo; la latencia se mide con el eco (abajo), no restando relojes.
- `pan`, `tilt`: milesimas en **-1000..1000**, mismo significado y escala que hoy: el JSON de 8766 `{"pan":-1..1,
  "tilt":-1..1}` x 1000. En el gimbal: `X = 128 + Int(pan/1000 * 24)`, `Y = 128 + Int(tilt/1000 * 18)` (truncado
  como `AutomationBridge.swift` y `gimbal_ble.py`), trama `GimbalProtocol.stickFrame(x:y:)`.
- `modo`: 0 sin dato, 1 preciso, 2 suave, 3 camara_fija, 4 calibrando, 5 manual (solo para mostrar/registrar).
- Zoom: **no** va aqui; la camara ya tiene `0xC0DE0003` (CCAM-v1.md) y el Director lo usa por `POST /zoom`.
- gimbal_config JSON: `{"accion":"conectar","nombre":"M0X"}` (busca y conecta por BLE el gimbal cuyo nombre
  empieza asi; lo manda el receptor al adjuntar), `{"accion":"desconectar"}`, `{"accion":"reanudar"}` (suelta un
  DETENER enganchado), `{"accion":"estado"}` (pide un gimbal_estado ya). Acciones desconocidas: se ignoran.
- Mismo escritor: ACK, ordenes de camara y de gimbal pasan por **un candado** en el receptor (el gimbal sale de otro
  hilo a 25 Hz, pero nunca se intercalan bytes). Cada mensaje puede llegar fragmentado. No cuentan como ACK ni
  liberan la ventana de 3.
- Frecuencia: el receptor manda CMD a **25 Hz** fijo (objetivo 20-30) con la ultima orden del Director. Si el
  Director calla mas de 0,65 s (como `gimbal_ble.py`) manda CMD con 0,0. Si el receptor se cae, el seguro del iPhone
  frena a los 300 ms.

Vectores (los verifica `windows-python/test_gimbal.py`; el iPhone debe leer/producir exactamente esto):

```
gimbal_cmd seq 7, t_ms 1234, pan 0.5, tilt -0.25, suave: c0de0008 00000007 000004d2 01f4 ff06 02 00 0000
gimbal_stop seq 8 DETENER:                               c0de0009 00000008 00000001
gimbal_config {"accion":"reanudar"}:                    c0de000a 00000015 7b2261636369...7d
trama BLE quieto:            01 09 06 48 06 01 80 80 87
trama BLE pan 1000, tilt 0:  01 09 06 48 06 01 98 80 b7
trama BLE pan 500, tilt -250: 01 09 06 48 06 01 8c 7c 83
```

## iPhone -> Director: gimbal_estado (CCGM)

Misma forma de cabecera de 24 bytes que CCAM v1, otra magia; NO es cuadro: sin ACK, no usa la secuencia de cuadros
ni ocupa la ventana.

| Offset | Bytes | Valor |
|---|---:|---|
|0|4|ASCII `CCGM`|
|4|1|version 1|
|5|1|tipo: 1 = gimbal_estado (otros: el receptor lee el cuerpo y lo ignora)|
|6|2|24|
|8|4|largo del JSON, 1..4096|
|12|4|`ultimo_seq` (el ultimo CMD/STOP recibido)|
|16|8|uptime del iPhone, ns|

JSON: `{"conectado":true,"estado":"conectado","nombre":"M0X-1234","bateria":null,"ultimo_seq":812,
"retenido_ms":3.2,"frenado":false,"detenido":false,"ble_hz":20,"rtt_ms":null,"error":null,
"modo_app":"puente","autonomo_activo":false}`

- `estado`: `apagado | buscando | conectando | conectado | bluetooth_apagado | sin_permiso | error`.
- `bateria`: 0..100 o null (el M0X no la informa por FFE2 en lo que sabemos; dejar null si no se decodifica).
- `retenido_ms`: tiempo desde que llego `ultimo_seq` hasta que se envia este mensaje (reloj del iPhone).
- `frenado`: el seguro de 300 ms esta actuando. `detenido`: DETENER enganchado (del PC o del boton del iPhone).
- `rtt_ms`: opcional, ida y vuelta BLE si la app la mide; si no, null.
- `modo_app` / `autonomo_activo`: modo elegido en la app (abajo) y si el autonomo esta moviendo el gimbal ahora.
- Frecuencia: 5 Hz y al instante cuando cambia `conectado`, `estado`, `detenido` o `frenado`.

**Latencia (eco de seq)**: el receptor guarda la hora de envio de cada seq; al llegar un estado con
`ultimo_seq` = s, `rtt = ahora - enviado[s] - retenido_ms` (un solo reloj, el del PC). Se publica la mediana de las
ultimas 50 en `8767/estado` como `latencia_ms` (y `latencia_p95_ms`). Es PC -> iPhone -> PC por USB; el tramo
Bluetooth al gimbal no esta incluido (`rtt_ms` del iPhone, si lo mide).

## Seguridad (obligatorio en la app)

1. **Seguro de 300 ms**: si no llega gimbal_cmd en 300 ms, el iPhone escribe quieto (128,128) y `frenado=true`.
   Tambien quieto al cortarse el USB, al irse la app a segundo plano y al perder el Bluetooth.
2. **Limite de velocidad**: |pan|,|tilt| <= 1000 siempre (= X 104..152, Y 110..146, el maximo probado en el gimbal
   real). La app puede tener un limite menor en Ajustes (`max_pan`, `max_tilt`, 0..1); nunca mayor.
3. **DETENER tiene prioridad**: gimbal_stop se ejecuta al recibirlo (escribe quieto en ese momento, sin esperar el
   tick de 20 Hz) y descarta CMD anteriores. Motivo 1 queda enganchado hasta `{"accion":"reanudar"}` o hasta que se
   pulse Reanudar en el iPhone. El boton **Detener gimbal** de la pantalla del iPhone hace lo mismo localmente y lo
   informa (`detenido:true`). En el PC: boton "Detener gimbal" del Director -> lanzador `POST /gimbal/detener` ->
   `8767/detener` -> STOP inmediato y repetido cada 0,5 s; mientras tanto no se mandan CMD.
4. El iPhone escribe al gimbal a su propio ritmo (20 Hz, `writeWithoutResponse`, solo si
   `canSendWriteWithoutResponse`) con la **ultima** orden: nunca encola tramas viejas.

## Modos de la app: PUENTE y AUTONOMO

- **PUENTE** (normal): exactamente lo de arriba. El celular no detecta nada para el gimbal.
- **AUTONOMO**: sin PC (o en un iPad), el propio dispositivo detecta la pelota con RF-DETR Nano en CoreML (el que ya
  trae la app para "Cerritos Vivo") y mueve el gimbal con la logica del modo Suave portada a Swift.
- Regla de mando: **si llegan gimbal_cmd, manda el Director** (el autonomo se pausa al instante). Con la opcion
  "Pasar a autonomo si el Director calla" activada, tras **2 s** sin gimbal_cmd (y sin DETENER enganchado) entra el
  autonomo; entre 0,3 y 2 s el gimbal queda quieto por el seguro. Sin esa opcion, PUENTE nunca se mueve solo.
- DETENER (PC o boton) detiene tambien al autonomo.

## Lado PC (implementado en esta rama)

- `windows-python/ccam_gimbal.py`: codificacion, `PuenteGimbal` (8766 ordenes, 8767 `GET /estado`,
  `POST /detener`, `/reanudar`), ticker 25 Hz, eco/latencia.
- `windows-python/recibir_iphone.py --gimbal [--gimbal-nombre M0X] [--gimbal-puertos 8766,8767]`: lee CCGM en el
  mismo bucle, candado de escritura, `GET /gimbal/estado` y `POST /gimbal/detener|reanudar` en su `--puerto`.
  En el Mac es el mismo programa (usbmuxd); cerrar la app TOKQI (usa 8766).
- `windows-python/iphone_gimbal_falso.py`: iPhone + gimbal simulados (referencia del lado iPhone).
- Lanzador: `gimbal-salida.mjs`, `POST /gimbal/salida?s=ble|iphone` (se guarda en `.local/gimbal-salida.json`;
  `CERRITOS_GIMBAL_SALIDA` lo fuerza), con `iphone` no arranca `gimbal_ble.py` y el receptor del iPhone marcado
  "gimbal" lleva `--gimbal`. El Director muestra "Gimbal vía iPhone: conectado · latencia X ms".
- `gimbal_ble.py` acepta tambien `POST /detener|/reanudar` para que el boton funcione en las dos salidas.

Prueba sin hardware:

```
python iphone_gimbal_falso.py --puerto 23460
python recibir_iphone.py --directo 127.0.0.1:23460 --gimbal --puerto 8090
node apps/gimbal-director/live/prueba_gimbal.mjs ...   (o main.mjs --gimbal): mira http://127.0.0.1:8767/estado
```
