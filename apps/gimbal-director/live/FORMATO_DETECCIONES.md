# Formato de las detecciones para la vista (v1)

Lo publica `publicar.mjs` desde `main.mjs` (un solo detector para todas las camaras) o desde `prueba_gimbal.mjs` si se usa solo:
- `GET /detecciones` -> ultimo paquete (JSON) o `null`.
- `GET /detecciones/stream` -> Server-Sent Events, un `data: {...}` por deteccion y por orden del gimbal (20 Hz).
  Usar `new EventSource('/detecciones/stream')`; las ordenes repiten `n` y las cajas de la ultima deteccion.
- Para una camara: `GET /detecciones?camara=central` y `/detecciones/stream?camara=central` (usar el `id` de config.json).
  Sin filtro entrega el ultimo paquete de cualquier camara; con filtro devuelve `null` hasta que esa camara detecte.
  SSE entrega tambien el ultimo paquete al conectar. Extension compatible: el paquete sigue siendo v1.

```json
{"v":1,"camara":"8090","n":1234,"t_cuadro":1793581234567,"edad_ms":48,"ms_inferencia":31,
 "balones":[[0.512,0.431,0.521,0.447,0.87]],
 "personas":[[0.30,0.40,0.34,0.62,0.93]],
 "objetivo":{"x":0.55,"y":0.47,"tipo":"pelota"},
 "gimbal":{"pan":0.21,"tilt":-0.03,"estado":"siguiendo","objetivo":{"x":0.55,"y":0.47},
 "prediccion":{"x":0.55,"y":0.47},"zoom":2,"zoom_objetivo":2,"fase":"SIGUIENDO"}}
```
- Coordenadas: fraccion 0-1 de la imagen ORIGINAL de esa camara (x1,y1,x2,y2), 3 decimales; ultimo valor = confianza.
- `balones`: todos los candidatos >= 0.45 (el seguidor elige uno). `objetivo`: hacia donde apunta el gimbal (posicion
  predicha), `tipo` = `pelota` | `prediccion` | `mezcla` | `jugadores` | `camara_fija`.
- `n`: numero de cuadro del MJPEG del receptor; `t_cuadro`: hora (ms epoch, reloj del Mac) en que llego el cuadro;
  `edad_ms`: cuanto atrasada esta la deteccion respecto de ese cuadro al publicarse. La vista dibuja el ultimo paquete
  sobre el video en vivo; si `Date.now() - t_cuadro` > ~500 ms, no dibujar (deteccion vencida).
- `gimbal`: orden enviada al puente TOKQI, `pan`, `tilt` en [-1,1] (0 sin conexion), signo = direccion.
  `estado` = `siguiendo` | `perdida` | `buscando` | `quieto` | `camara_fija` (el gimbal no ve la pelota hace > 0,5 s
  y apunta donde la ve la camara fija; fase `CAMARA_FIJA`) | `calibrando` (barrido de calibracion automatica). La fase interna agrega `REENCONTRADA`,
  expuesta como `siguiendo` mientras centra antes de cerrar la lente. La antigua etiqueta `jugadores`
  de Claude se normaliza a `buscando` en el bloque gimbal; `objetivo.tipo` conserva `jugadores`.
  `objetivo` y `prediccion` son puntos x,y o null. Prediccion puede salir de 0..1 para indicar hacia donde
  se perdio la pelota; objetivo se limita a la imagen. `zoom` es el factor real recibido del iPhone
  (dual-wide 1 = 0.5x, 2 = 1x; wide de respaldo 1 = 1x); `zoom_objetivo` es la orden deseada.
  Sin metadatos de un receptor anterior, zoom normal supuesto = 2; no es una medicion de ese iPhone.
  `modo` = `preciso` | `suave` (modo del seguimiento; se cambia con `POST /seguimiento/modo?m=...` y `X-Cerritos: 1`).
  `gimbal:null` en camaras fijas. `/estado` conserva `orden`, `habilitado`, `conectado`, `camara`.
- En eventos de orden se agrega `t_orden` (epoch ms). `t_cuadro`, `n`, cajas y `ms_inferencia` conservan
  la ultima deteccion; `edad_ms` se actualiza. Antes de detectar, `n`, `t_cuadro` y `edad_ms` son null,
  cajas vacias. La vista debe dibujar flechas aunque las cajas esten vencidas, sin tratarlas como deteccion nueva.
- Cambios incompatibles: subir `v`.

El panel del gimbal puede leer `/estado`: `gimbal.{habilitado,conectado,camara,orden,objetivo}` y
`latencia_cuadro_a_orden_ms` (mediana cada 2 s; `null` sin puente conectado). `latencia_orden` agrega `n` y `p90_ms`.
`detecciones_por_camara` informa el ritmo de cada camara. No lanzar `prueba_gimbal.mjs` junto al director: duplicaria el modelo.
En el respaldo OBS, `n` es un contador local de capturas y `t_cuadro` se toma antes de pedir la imagen.
`/estado` agrega `camara_fija` (conectada, edad_ms, visible, x_m, y_m, deriva) y `calibracion_gimbal` (modelo, puntos,
barrido). Rutas y calibracion: ver `rutas_camara_fija.mjs` y `tareas/ENTREGA_GIMBAL_FIJA.md`.
