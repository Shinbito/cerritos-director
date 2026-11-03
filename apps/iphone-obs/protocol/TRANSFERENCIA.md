# Propuesta de transferencia v1 — Director / iPhone

02-11-2026, GPT, rama `director-app`. **Propuesta para el agente de `vivo-mac`**: el receptor del Director ya implementa este contrato. No se modificaron Swift ni el receptor Python del otro agente. Falta implementarlo y confirmar compatibilidad allí. El protocolo CCAM de video en vivo no cambia.

El receptor existente conserva el túnel USB/usbmux. Expone los archivos locales del iPhone por HTTP sólo en 127.0.0.1, puerto 8090..8098, uno por cámara. La app Cerritos consulta ese puente; no abre puertos de red en el teléfono ni en el Mac.

## Archivos cerrados y contexto

Al iniciar cada grabación el iPhone/receptor debe conocer fixture, periodo y cámara estable. El Director envía el contexto con `POST /contexto {fixture, periodo, camara, cerrar_periodo:false}` antes de `/grabar`. Antes de `/detener` vuelve a enviar el contexto original y `cerrar_periodo:true` s?lo en entretiempo/finalizado/cambio de fixture; durante VAR o pausa manual vale false. El receptor conserva esa marca al cerrar el archivo. No anunciar archivos abiertos. Pausar cierra el archivo; cada cierre por VAR o pausa manual incrementa `segmento`, comenzando en 1 dentro de cada periodo. El 2T reinicia segmento en 1. Una desconexión no cambia identidad, SHA ni número de segmento.

`GET /grabaciones` devuelve anuncios pendientes:

```json
[{"id":"archivo-estable-123", "nombre":"1T.mov", "bytes":12345678,
  "sha256":"64 caracteres hexadecimales", "fixture":824, "periodo":1,
  "camara":"iPhone 1", "segmento":1, "ultimo_del_periodo":true}]
```

`id`: 1..150 letras ASCII, números, guión o guión bajo. `bytes`: entero exacto, 1..64 GiB. `periodo`: 1 o 2. `segmento`: entero positivo. Si se env?a segmento, el ?ltimo anuncio de cada tiempo debe llevar `ultimo_del_periodo:true`. Los anteriores llevan false; el Director espera esa marca y todos los segmentos consecutivos antes de unir. Sin segmento se acepta el contrato original de un solo archivo por tiempo. Un anuncio ya existente puede repetirse para marcarlo como ?ltimo. Cámara: identificador estable como `iPhone 1`. El nombre es informativo; el Mac crea sus propias rutas bajo la carpeta del partido.

`GET /grabaciones/{id}` con `Range: bytes=offset-fin` devuelve **206** y `Content-Range: bytes offset-fin/bytes`. Bloques de hasta **4 MiB**, siempre del archivo inmutable. El receptor no debe cargar el archivo completo en RAM. Una desconexión se reintenta con el offset persistido del Mac.

## ACK y verificación

El Mac sincroniza cada bloque a disco antes de avanzar el offset. Tras recibir todos los bytes calcula SHA-256 leyendo el archivo en flujo. Sólo cuando coinciden tamaño y hash mueve `.parcial` a `.mp4` y llama:

`POST /grabaciones/{id}/copiado`, `X-Cerritos: 1`, JSON:

```json
{"id":"id-local-del-director", "offset":12345678, "bytes":12345678,
 "completo":true, "verificado":true, "sha256":"hash del anuncio"}
```

El `{id}` de la URL identifica el archivo del teléfono; `id` en el cuerpo identifica la transferencia del Mac. El receptor confirma `200 {ok:true}` de manera idempotente. El teléfono puede **marcar como copiado**, sin borrarlo automáticamente. Si se pierde esta confirmación, la siguiente consulta repite sólo la confirmación. SHA distinto reinicia desde 0 y no confirma copiado.

También existe entrada push de loopback en el Director: `POST /partido-completo/anuncio` (anuncio → ACK con id/offset), `POST /partido-completo/bloque?id=...&offset=...` (octetos → ACK), `POST /partido-completo/confirmar {id}` (verificación → ACK final). Todas exigen `X-Cerritos: 1`. Repetir un bloque idéntico ya escrito devuelve el mismo ACK; uno diferente o solapado se rechaza. No se envían tokens de YouTube al receptor.

La transferencia espera si hay otro fixture al aire y continúa cuando termina. Mientras se recibe el partido actual, las consultas de cámaras y órdenes siguen funcionando. Para reconstruir un partido se elige una sola cámara, segmentos consecutivos de 1T y 2T. No se mezclan ángulos sin decisión del operador.

## Director 8: nombres oficiales y vínculo con originales

El Director agrega a `POST /contexto` los campos `equipo_local`, `equipo_visitante`, `edicion`, `etapa` y `fecha` (AAAA-MM-DD), tomados del fixture. El receptor debe conservarlos con cada grabación y usarlos al nombrar el archivo: `<fecha> <equipo_local> vs <equipo_visitante> - 1T.mp4`, ` - 1T (2).mp4`, etc. No necesita reconocer equipos ni inferir nombres del video. El Director también aplica ese nombre a su copia al recibirla; conserva el nombre original en el índice. Estos campos son adicionales al contrato previo.

El anuncio puede incluir `inicio_unix_ms` y `fin_unix_ms`, en milisegundos Unix, correspondientes a la línea de tiempo del archivo original, sincronizados con el reloj del Mac. `inicio_unix_ms` representa el instante del cuadro de tiempo cero de ese archivo, no la orden de comenzar a grabar ni el instante de transferencia. El Director usa `capturaHasta` del clip y esas marcas para buscar el intervalo original de cada ángulo, sin depender del reloj del partido (que se pausa con VAR). Si el puente no puede garantizar esa sincronización, debe omitir los campos; el operador vincula manualmente archivo/segundo en Highlight. No inventar un inicio usando el momento de la copia.

Los videos importados manualmente no necesitan esas marcas. El índice del Director guarda `origenes` por cámara en cada clip: `{id: <transferencia>, inicio: <segundo del clip completo en el original>}`. Los recortes posteriores se suman a ese origen. Las exportaciones abren la grabación de `partido/`; el búfer se conserva para reproducción al aire. La implementación Swift/Python de estos campos corresponde al agente del receptor y no se cambió en esta pasada.
