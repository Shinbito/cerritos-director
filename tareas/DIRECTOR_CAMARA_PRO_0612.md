# Director compatible con la Cámara pro (06-12-2026)

Pedido del dueño: «esto tiene que tener perfecta compatibilidad con la aplicacion cerritos director y quer tambien
comilarla para mac la ultima version, para usar el var». Rama `director-camara-pro-0612` (sale de `arreglos-2211`,
83eaed1). **Sin push.** La cámara (rama `camara-pro-marcador`, repo `cerritos-camera-ios`) no se tocó: lo que le toca
está en `D:\_cerritos\AVISOS.md`, «Para la cámara».

## 1. Qué se llevó (d146109, trabajo del 11-11)

Cherry-pick de d146109 (16 archivos, +543) sobre arreglos-2211. Entró tal cual:

- `clips-camara.mjs` (nuevo): cada 1 s pide la lista al receptor, toma los clips del partido en vivo, los baja en bloques
  de 4 MiB con SHA, los mete a la Biblioteca **antes** del ACK y manda `/copiado` con `clip_revision`. Huella estable
  (id + SHA + cámara) para no duplicar si se pierde el ACK o se reinicia el Director.
- `transferencias.mjs`: `copiarAnuncioDeReceptor` (una grabación) separado de `recibirDeReceptor` (la lista); la copia
  del partido completo ya no toma clips.
- `biblioteca.mjs`: nombre de los clips de la cámara y `reclasificarCamara` (revisión 2, 3… actualiza el mismo clip).
- `clips-api.mjs`, `obs-repeticion.mjs`, `produccion.mjs`: «Repetir al aire» con velocidad 0,5× o 1× (`speed_percent`
  50/100 en OBS, sin recomprimir); el gol de la cámara usa rótulo simple (no espera el MP4 de gráficas).
- `clips-vista.mjs`: tarjeta «Clip del iPhone» con el botón grande; un VAR no se puede incluir en el highlight.
- `partido-completo.mjs`: la copia del partido cede entre bloques mientras hay un clip prioritario.
- `cerritos.mjs`: arranca `ClipsCamara`.
- `puente_archivos.py`, `test_puente_archivos.py`, `camara-pro.test.mjs`, `AVANCE_CAMARA_PRO.md`, `QA_CAMARA_PRO/`.

## 2. Conflictos resueltos (gana arreglos-2211, se conserva lo nuevo)

| Archivo | Se quedó (arreglos-2211) | Se sumó de d146109 |
|---|---|---|
| `iphones.mjs` | `partidoContexto`, reintentos, estado del contexto en la cabina, renovación cada **30 min** (el iPhone lo guarda 4 h), 404 = no enviado | `{"limpiar":true}` cuando no hay partido (una vez por iPhone; también desde `sincronizarContexto`, solo a los iPhones que tenían un contexto de este Director); `ahora` inyectable. App vieja que contesta 404/400 a «limpiar»: aviso y no se insiste |
| `cerritos.mjs` | contexto con `partidoContexto` (sin sesión no hay contexto; en modo real nunca el demo) | `ClipsCamara` |
| `recibir_iphone.py` | su integración del puente (`crear_servidor(..., abrir_archivos)`, `abrir_archivos_usb`, sin `SO_REUSEADDR` en Windows) | `X-Cerritos: 1` obligatorio en POST de `/contexto` y `/copiado` (403 sin él), 503 sin túnel, `Ultimo.abrir_archivos` para pruebas, `--archivos-directo` |
| `puente_archivos.py` | — | la versión endurecida entera (sin chunked, cuerpo completo con timeout, cabecera acotada) |

Pruebas que cambiaron a propósito: `camara-pro.test.mjs` (renovación a 30 min, no 60 s) y la «revisión 6» de
`nombres-grabacion.test.mjs` (sin sesión ahora se manda exactamente un `{"limpiar":true}` y ningún contexto con partido).

## 3. Arreglos nuevos de esta revisión

1. **`GET /grabaciones?clips=1`** (`clips-camara.mjs`). Hallazgo importante: la Cámara pro pone los clips **primero** en la
   misma lista. Un Director viejo (arreglos-2211 o anterior, el .dmg que hay hoy) los toma como «1T parte 1» de esa
   cámara, y su ACK sin `clip_revision` recibe 409 en cada vuelta: la copia del partido se traba ahí. El Director nuevo
   pide los clips con `?clips=1` (la cámara de hoy ignora el `?`, así que no rompe nada); la cámara debe mostrar clips
   solo a quien los pide (aviso para la cámara, n.º 1). La copia del partido sigue pidiendo `/grabaciones` a secas.
2. **Un clip malo no frena a los demás**: un anuncio con metadatos inválidos (p. ej. `duracion` 0 o NaN si falla la
   exportación en el iPhone) cortaba el recorrido de ese iPhone y los clips de detrás no llegaban nunca. Ahora se salta
   con un aviso (una sola vez por clip).
3. El 404 de un receptor viejo vuelve a decir «falta implementar el contrato TRANSFERENCIA.md».

## 4. Contrato, campo por campo

Fuente: `CAMARA_PRO_PROTOCOLO.md`, `Transferencia.swift`, `TransferenciaServidor.swift`, `ClipsModelo.swift`,
`ClipsBuffer.swift`, `LigaServicio.swift`, `PlanillaCola.swift` (rama `camara-pro-marcador`, 5409215).

### Transporte
| Qué | Cámara | Director | ¿OK? |
|---|---|---|---|
| Puertos | CCAM/video 2345, archivos HTTP 2346, loopback por usbmux | receptor publica 8090–8098; un túnel por pedido de archivos | sí, sin puertos nuevos |
| Rutas de archivos | `/contexto`, `/grabaciones`, `/grabaciones/{id}`, `/grabaciones/{id}/copiado`, `/transferencia/estado`; corta en `?` | `es_ruta_de_archivos` corta en `?`; reenvía Range, X-Cerritos, Content-Type | sí (también con `?clips=1`) |
| Cuerpo | ≤ 16 KiB, sin chunked | el puente rechaza > 16 KiB y chunked antes de abrir el túnel | sí |
| X-Cerritos | exigido en POST | el Director lo manda; el receptor ahora también lo exige | sí |
| Bloques | ≤ 4 MiB, 206 + `Content-Range` | pide `bytes=a-b` de ≤ 4 MiB y verifica `Content-Range` exacto | sí |
| Conexiones | máximo 4 a la vez, corte a los 30 s | a la vez: clips (1), copia del partido (1), contexto (1) | justo; un 5.º pedido se corta y se reintenta (no se ha visto) |

### `GET /grabaciones` (clip)
| Campo | Cámara (Swift) | Director | ¿OK? |
|---|---|---|---|
| `id` | `clip-<uuid>` (minúsculas) = `clip.id` | `/^[A-Za-z0-9_-]{1,150}$/` y `clip.id === id` | sí |
| `fixture` | número si `fixtureNumerico`, si no texto | compara como texto con el partido en vivo | sí |
| `periodo` | 1 o 2 = `clip.contexto.periodo` | exige igualdad | sí |
| `camara` | validada como el Director | `/^\w[\w .()-]{0,160}$/` | sí |
| `segmento`, `ultimo_del_periodo` | 1, false | se usan solo en el índice de staging | sí |
| `bytes`, `sha256` | tamaño y SHA en minúsculas | ≤ 64 GiB; SHA de 64 hex (mayúsculas también) | sí |
| `nombre` | nombre del iPhone | **no se usa como ruta** (el Director arma el suyo) | sí |
| `prioridad` | 1 | no se lee (la prioridad la da que tenga `clip`) | sí |
| `clip.tipo` | `gol`, `jugada`, `var` | los mismos tres | sí |
| `clip.contexto` | Codable completo (`fixture` texto, `fixtureNumerico`, `recibido` número…) | solo `fixture` y `periodo` | sí |
| `clip.minuto` / `segundo` | entero 0–180 (recortado) / 0–59 | 0–180 / 0–59 | sí |
| `clip.duracion` | segundos reales del MP4 exportado (≤ ~80) | > 0 y ≤ 90 | sí; si sale NaN/0 ahora se salta solo ese clip |
| `clip.fps` | `nominalFrameRate` (29,97…) | 1–120, decimal permitido | sí |
| `clip.revision` | Optional: **se omite** cuando es nil | `revision ?? 1` | sí |
| `clip.jugador` | texto o se omite | texto ≤ 120 o nada | sí |
| `creado`, `nombre` del clip | se mandan | se ignoran | sí |

### `POST /grabaciones/{id}/copiado`
La cámara (`marcarCopiado`) exige: `completo` y `verificado` booleanos `true`, `bytes` y `offset` = tamaño, `sha256` igual
(minúsculas) y, si es clip, `clip_revision` = su revisión (nil = 1); si no, 409. El Director manda `{id, offset, bytes,
completo, verificado, sha256}` y `clip_revision` solo en clips. Prueba nueva con el anuncio tal cual lo arma Swift.

### `POST /contexto`
| Campo | Director | Cámara | ¿OK? |
|---|---|---|---|
| `fixture` | número (real) o texto (simulación) | acepta entero o texto ≤ 100 | sí |
| `periodo` | 1/2 | 1/2 | sí |
| `camara` | «iPhone n» | validada | sí |
| `equipo_local`, `equipo_visitante`, `edicion`, `etapa`, `fecha` | texto | texto o número, ≤ 200 | sí |
| `cerrar_periodo` | booleano | booleano o null | sí |
| `{"limpiar":true}` | sin partido, una vez | `retirarContexto()` (no toca el archivo abierto) | sí |
| Vigencia | renueva cada 30 min | 4 h; y solo vale si el Director pidió algo al 2346 en los últimos 15 s | sí: el Director consulta clips cada 1 s |

### Compatibilidad entre versiones
- **Cámara vieja (sin clips) + Director nuevo**: la lista no trae `clip` → `ClipsCamara` no hace nada; la copia del
  partido igual que antes. Si la app vieja contesta 400/404 a `limpiar`: un aviso y no se insiste. Receptor viejo (sin
  puente): 404 → los clips se saltan sin error. Probado en `camara-pro.test.mjs`.
- **Cámara pro + Director nuevo**: todo lo de arriba.
- **Cámara pro + Director viejo** (arreglos-2211, el .dmg actual): **no es seguro** hasta que la cámara oculte los clips
  sin `?clips=1` (aviso n.º 1). Mientras tanto, instalar el Director nuevo antes de usar la Cámara pro.

### VAR
- El clip `var` de la cámara entra a la Biblioteca con `incluir:false`; `planHighlight` lo saca aunque alguien lo marque.
- No inicia un VAR del Director ni toca el cronómetro de la liga: es solo un clip para revisar o repetir.
- «Revisar último VAR» sin un VAR en curso abre el último clip `var` de la Biblioteca, que puede ser el de la cámara (se
  ve con su cámara y fps). **Con un VAR del Director en curso** abre siempre el clip de ese VAR (`bibliotecaId`): el de la
  cámara no lo reemplaza.
- «Repetir al aire» usa la cola de repetición existente, que ya espera al VAR del Director; si OBS falla, el clip queda
  y la cola vuelve a la escena anterior.
- «Repetir goles automáticamente» solo actúa con los goles que detecta el Director, no con los clips del iPhone.
- Mientras el VAR del Director tiene pausados los iPhones, el búfer de clips de la cámara no graba (solo funciona con REC).

### Planilla (cámara y Director escriben en la misma liga)
Mismas rutas y campos: `POST gol` `{fixture_id, jugador | lado, asistencia?, minuto, segundo, periodo, en_contra}`,
`PATCH gol/{id}` `{jugador, asistencia}` (completar) o `{fixture_id, minuto, segundo, periodo}` (tiempo, como
`tiempoGol`), `DELETE gol/{id}`, `POST cronometro`.

Lo que **sí** se cuida: la cámara guarda cada operación antes de enviarla, lee la planilla oficial antes de cada
escritura, no repite un POST sin respuesta (adopta un gol idéntico o pide revisar), pregunta si hay un gol parecido del
mismo equipo a ±90 s, y no pisa un autor ya puesto ni un gol que el Director cambió desde su base.

Lo que **no se puede garantizar sin el VPS** (ver `PENDIENTES_VPS_CAMARA_PRO.md` del repo de la cámara):
1. **Duplicados cuando anota el Director después de la cámara**: el Director manda el POST al apretar el botón, sin
   mirar la planilla. Si el planillero del iPhone y el del Director anotan el mismo gol, el segundo en llegar desde el
   Director queda duplicado (la cámara sí pregunta; el Director no). Regla para el partido: **uno solo anota goles**; el
   otro completa autor o corrige tiempo.
2. Carrera GET→PATCH/DELETE: entre la lectura y la escritura el otro puede cambiar el gol. Hace falta revisión/CAS en el
   servidor.
3. Idempotencia del POST: sin clave de operación en el servidor, un POST perdido no se puede repetir a ciegas.
4. Goles pendientes del Director (`d.golesPendientes`, editor de línea): si la liga rechazó un cambio de minuto y la
   cámara después cambia ese mismo gol, al reenviar el Director pone su tiempo encima. Lo que no está anotado como
   pendiente sí respeta a la liga.
5. Cronómetro: la cámara puede cambiarlo (con red y confirmación); el Director graba/pausa según ese mismo cronómetro, así
   que un cambio desde el iPhone mueve la grabación del Director. Es el comportamiento esperado, pero hay que saberlo.
6. Permiso: escribir exige `admin && puede_planillar` (no hay rol planillero aparte).

## 5. Pruebas (Windows, 06-12-2026)

| Prueba | Resultado |
|---|---|
| `node --test --experimental-test-isolation=none apps/lanzador/*.test.mjs` | **355 de 355** (351 al llevar d146109, más 4 nuevas) |
| `camara-pro.test.mjs` sola | 19 de 19 |
| `test_puente_archivos.py` | 5 de 5 |
| `node apps/lanzador/probar-var.mjs` (VAR de punta a punta, iPhones y OBS falsos) | **115 de 115** (11 escenarios por defecto; bucle del Director: mediana 18 ms, 0 de 35 ventanas sobre 100 ms). En el registro solo aparece «Clips iPhone 809x: fetch failed» una vez por arranque, mientras el receptor todavía no escucha: inofensivo |

Pruebas nuevas (`camara-pro.test.mjs`, «cámara pro 06-12»): anuncio real de Swift aceptado y ACK que cumple
`marcarCopiado`; clip malo que no frena el siguiente; la copia del partido no toma clips; `limpiar` una sola vez y solo
donde hubo contexto, y app vieja (400) sin insistir.

## 6. Compilación para Mac (preparada, no lanzada)

- `mac/compilar_apps_mac.sh`: por defecto `RAMA_DIRECTOR=director-camara-pro-0612` y `RAMA_CAMARA=camara-pro-marcador`.
- `mac/LEEME_MAC.md`: sección del 06-12 con las ramas, qué comprobar en el Mac y la secuencia de GitHub.
- GitHub: `escritorio.yml` (Director, .dmg/.zip arm64 + x64) y `ios-ipa.yml` (cámara) tienen `workflow_dispatch` en
  `main`; siguen apagados a propósito. Secuencia: subir las dos ramas → `gh workflow enable` → `gh workflow run --ref` →
  `gh workflow disable`. El `package.json` de la app de escritorio ya incluye `clips-camara.mjs` y los `.py` del receptor.
- No se hizo push ni se lanzó nada.

## 7. Falta probar con el equipo real

1. iPhone con la Cámara pro + receptor + Director nuevo: botón Jugada/Gol/VAR → el clip aparece en «Clip del iPhone» en
   menos de ~10 s después de cerrarse (VAR: cola posterior 0 s) y sale al aire a 1× y 0,5×.
2. Reclasificar un clip en el iPhone (VAR → Gol): el Director cambia el mismo clip, sin duplicar.
3. Copia del partido completo mientras llegan clips: los clips pasan primero y la copia sigue sin errores.
4. Cerrar sesión en el Director: el iPhone deja de mostrar «fixture …» (llegó `limpiar`) y una grabación libre no sale
   con el nombre del partido anterior.
5. VAR del Director (pausa de los iPhones) con un VAR de la cámara justo antes: los dos quedan en la Biblioteca, el visor
   abre el del Director mientras dura.
6. Planilla real: gol desde el iPhone y luego desde el Director (debe salir duplicado: confirma la regla de «uno solo
   anota»); completar autor desde el otro lado.
7. Dos iPhones + copia + clips a la vez: que no aparezcan cortes por el máximo de 4 conexiones de la cámara.
8. En el Mac: pruebas del Director y del puente, y el .dmg con un iPhone real.
