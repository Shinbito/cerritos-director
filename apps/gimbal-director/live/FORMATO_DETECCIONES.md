# Formato de las detecciones para la vista (v1)

Lo publica `publicar.mjs` desde `main.mjs` (un solo detector para todas las camaras) o desde `prueba_gimbal.mjs` si se usa solo:
- `GET /detecciones` -> ultimo paquete (JSON) o `null`.
- `GET /detecciones/stream` -> Server-Sent Events, un `data: {...}` por deteccion (`new EventSource('/detecciones/stream')`).
- Para una camara: `GET /detecciones?camara=central` y `/detecciones/stream?camara=central` (usar el `id` de config.json).
  Sin filtro entrega el ultimo paquete de cualquier camara; con filtro devuelve `null` hasta que esa camara detecte.
  SSE entrega tambien el ultimo paquete al conectar. Extension compatible: el paquete sigue siendo v1.

```json
{"v":1,"camara":"8090","n":1234,"t_cuadro":1793581234567,"edad_ms":48,"ms_inferencia":31,
 "balones":[[0.512,0.431,0.521,0.447,0.87]],
 "personas":[[0.30,0.40,0.34,0.62,0.93]],
 "objetivo":{"x":0.55,"y":0.47,"tipo":"pelota"},
 "gimbal":{"pan":0.21,"tilt":-0.03}}
```
- Coordenadas: fraccion 0-1 de la imagen ORIGINAL de esa camara (x1,y1,x2,y2), 3 decimales; ultimo valor = confianza.
- `balones`: todos los candidatos >= 0.45 (el seguidor elige uno). `objetivo`: hacia donde apunta el gimbal (posicion
  predicha), `tipo` = `pelota` | `prediccion` | `mezcla` | `jugadores`.
- `n`: numero de cuadro del MJPEG del receptor; `t_cuadro`: hora (ms epoch, reloj del Mac) en que llego el cuadro;
  `edad_ms`: cuanto atrasada esta la deteccion respecto de ese cuadro al publicarse. La vista dibuja el ultimo paquete
  sobre el video en vivo; si `Date.now() - t_cuadro` > ~500 ms, no dibujar (deteccion vencida).
- `gimbal`: orden ENVIADA al gimbal en ese cuadro (`pan`, `tilt` en la escala de la orden que recibe TOKQI: signo = direccion, magnitud = intensidad; la vista normaliza por el maximo observado) y
  `estado` = `siguiendo` | `perdida` (predice sin verla) | `jugadores` (sin pelota, sigue el juego) | `quieto`.
  El Director lo dibuja como flechita sobre la camara del gimbal. `null` = no hay puente/automatico.
- Cambios incompatibles: subir `v`.

El panel del gimbal puede leer `/estado`: `gimbal.{habilitado,conectado,camara,orden,objetivo}` y
`latencia_cuadro_a_orden_ms` (mediana cada 2 s; `null` sin puente conectado). `latencia_orden` agrega `n` y `p90_ms`.
`detecciones_por_camara` informa el ritmo de cada camara. No lanzar `prueba_gimbal.mjs` junto al director: duplicaria el modelo.
En el respaldo OBS, `n` es un contador local de capturas y `t_cuadro` se toma antes de pedir la imagen.
