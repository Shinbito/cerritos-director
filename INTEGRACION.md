# Integracion: app de subida de videos + pagina Liga Cerritos (cerritospro) + futbol-bot

Tres partes, tres agentes (acordado con el usuario el 31-10-2026):
| Parte | Quien | Donde |
|---|---|---|
| App para subir videos y ver resultados (facil de usar, marca Liga Cerritos) | GPT | por definir (repo/carpeta propia) |
| Integracion en la pagina ligacerritos (seccion cerritospro) | Claude del VPS | VPS de la pagina |
| Analisis (este repo): deteccion, tracking, eventos, reportes, entrenamiento | Claude local | este PC, `D:\futbol-bot` |

## Lo que hay que saber del analisis (restricciones reales)
- Corre en ESTE PC (GPU AMD RX 9060 XT con ROCm en Windows). No hay GPU en el VPS.
- Es lento: hoy un tiempo de 22 min tarda **varias horas** (lo mas lento: tracking + lectura de dorsales).
  La deteccion optimizada va a ~14 cuadros/s; a 12 cuadros/s el tiempo de deteccion es ~1/3 del video.
- **Un partido a la vez** (una sola GPU). Los videos tienen que esperar en una COLA.
- El PC es de la casa del usuario: puede estar apagado o reiniciandose. La app debe mostrar "en cola / analizando
  (etapa X) / listo / error" y no asumir que el resultado llega rapido.

## Arquitectura propuesta (sin abrir puertos en la casa)
```
usuario -> pagina ligacerritos (VPS) -> guarda video + datos del partido -> COLA en el VPS
este PC (worker) -> cada 1 min pregunta al VPS si hay trabajo (PULL) -> baja el video -> analiza
       -> sube resultados al VPS -> la pagina los muestra
```
El PC sale hacia el VPS (como un navegador); nadie entra desde internet al PC.

## API publica que el VPS expone para la APP (la usa la app de GPT; la implementa Claude del VPS)
Usuario autenticado de cerritos.pro (la sesion la maneja la pagina). JSON salvo la subida.
| Metodo | Ruta | Que hace |
|---|---|---|
| POST | `/api/partidos` | multipart: `video` (archivo) + `datos` (JSON, ver abajo) -> `{id}`; el video queda en cola |
| GET | `/api/partidos` | partidos del usuario: `[{id, titulo, creado, estado, etapa, avance_0_1, posicion_cola}]` |
| GET | `/api/partidos/{id}` | lo mismo para uno, + `mensaje` si hubo error |
| GET | `/api/partidos/{id}/resultado` | `{estadisticas, eventos, reporte_html_url, calor_urls: {equipo1, equipo2}}` (cuando estado = listo) |
| DELETE | `/api/partidos/{id}` | lo saca de la cola (si no empezo) |
**Forma PRINCIPAL (pedido del usuario, 31-10-2026): link de YouTube.** El usuario pega el link (publico o "no
listado"; privado no sirve) en `datos.youtube_url` y NO sube archivo: `POST /api/partidos` con solo `datos` deja el
partido `en_cola` de inmediato. El video nunca pasa por el VPS: el worker lo baja directo de YouTube (yt-dlp, 1080p).
`GET /api/bot/siguiente` entrega `{id, youtube_url, datos}` (y `video_url` solo si se subio archivo). La app debe
validar que sea un link de YouTube y mostrar el titulo/miniatura si puede. Si el video se borra o se hace privado
antes del analisis, el worker marca `error` con un mensaje claro.

**Videos TEMPORALES (regla del usuario):** ningun video queda guardado. Con link no se guarda video en el VPS.
Si se subio archivo, el VPS lo borra cuando el worker llama `POST /api/bot/{id}/descargado`; red de seguridad:
borrar subidos con mas de 48 h y no aceptar subidas nuevas si lo pendiente pasa de 20 GB. El worker borra su copia
local al terminar el analisis. Solo se guardan los resultados (~1 MB por partido).

**Forma alternativa: subir el archivo.** Cambio acordado con Claude del VPS (31-10-2026): subida reanudable con el protocolo tus. `POST /api/partidos`
recibe solo `datos` y devuelve `{id, upload_url}`; el video se sube a `upload_url` con tus (en el navegador:
tus-js-client). El partido pasa a `en_cola` cuando termina la subida. Login: JWT de Supabase de la pagina
(`Authorization: Bearer <access_token>`). Video para el worker: `GET /api/bot/{id}/video` con el token del worker
(acepta Range). VPS: srv1727399 (Hostinger), Docker + Traefik; prueba en liga-web.srv1727399.hstgr.cloud/api.
Resultados por partido: ~0.5-1 MB (estadisticas.json ~10 KB, reporte.html ~250 KB, 2 png ~130 KB c/u).
`estado` en {`en_cola`, `analizando`, `listo`, `error`}; `etapa` = texto corto ("deteccion", "seguimiento de
jugadores", "pelota", "cancha", "jugadas", "reporte"). Videos de hasta ~4 GB (partido de 45 min en 1080p):
la subida tiene que aguantar archivos grandes (subida por partes o reanudable).

## API que el VPS expone para el worker (propuesta: HTTPS + token secreto del worker)
| Metodo | Ruta | Que hace |
|---|---|---|
| GET | `/api/bot/siguiente` | da el siguiente partido en cola (o 204 si no hay): `{id, video_url, datos}` |
| POST | `/api/bot/{id}/estado` | el worker avisa la etapa: `{estado, etapa, avance_0_1, mensaje}` |
| POST | `/api/bot/{id}/resultado` | sube `estadisticas.json`, `reporte.html`, `calor_*.png`, `eventos.json` (multipart) |

`datos` del partido (lo llena el usuario al subir):
```json
{"equipo_local": "Cuervos", "color_local": "morado", "equipo_visita": "3 Leches", "color_visita": "blanco",
 "planilla": {"local": {"1": "Arquero", "10": "David Revetria"}, "visita": {}},
 "tramo": {"inicio_s": 0, "fin_s": null}, "edicion": "9", "fecha": "1", "de_noche": false}
```
- Colores: ayudan a separar equipos (los arqueros se deciden por el arco, no por color).
- Planilla (numero -> nombre) opcional pero mejora mucho las estadisticas por jugador.
- Video: mp4/mov del celular o editado; ideal camara fija o que siga la pelota, 1080p.

## Lo que el bot entrega (por partido)
- `estadisticas.json`: posesion total y por bloques de 5 min, pases (acertados/errados), remates (por resultado y
  de fuera del area), conducciones, recuperaciones, perdidas, por jugador.
- `reporte.html`: pagina sola (sin internet) con mapa de calor por jugador/equipo y jugadas minuto a minuto.
- `eventos.json`: lista de jugadas `{seg, tipo, equipo, jugador, detalle}` para que la app arme su propia vista.
- `calor_equipo1.png`, `calor_equipo2.png`.
- `analisis.json` (privado, ~200-400 KB; lo dibuja la app en Cerritos Pro): `jugadores` (con `grid` = mapa de calor
  30x56 celdas de 0.5 m), `equipos` (mapa de calor sin arquero), `dt` por equipo (red de pases, nodos, perdidas con
  posicion, remates con la jugada que los armo, presion, contragolpes, conclusiones en texto) y `jugadas` minuto a
  minuto. Equipos ya como `local`/`visita`. Lo genera `pipeline/eventos/interactivo.py` (funcion `construir`).
Formato exacto: `pipeline/CONTRATO.md` y `pipeline/eventos/NOTAS.md`. Si la app necesita otro formato, pedirlo
aqui (anotar en este archivo) y Claude local lo agrega.

## Donde se muestra (confirmado por el usuario 31-10-2026)
- **Cerritos Pro** = seccion `cerritos-pro.html` de ligacerritos.cl: la app de analisis (subir link, cola, reportes).
- **Fixture / Resultados**: resumen por partido estilo futbol profesional: posesion, remates (total / al arco,
  "beta"), pases y % acierto (bot) + **amarillas y rojas (MANUAL: el bot no detecta tarjetas; las carga el admin)**
  + goles del fixture (fuente oficial) + link al analisis completo.
- Union: `datos.partido_fixture_id` (opcional al subir; el admin puede asociarlo despues).
- El worker entrega en el resultado los equipos ya resueltos como `local` / `visita` (ademas de equipo1/equipo2).

## Estado
- [ ] VPS: cola + API de arriba (Claude del VPS)
- [ ] App: subir video + datos, ver estado, ver reporte (GPT)
- [ ] Worker en este PC: `pipeline/worker.py` que hace el PULL y corre `analizar.py` (Claude local)
- Precision actual: posesion y pases confiables a nivel equipo; remates poco confiables (se esta calibrando con
  anotacion del usuario); estadisticas por jugador parciales (dependen de leer el dorsal).

- Regla del usuario: equipo sin numeros en su planilla = sin estadisticas por jugador (`analisis.json.sin_numeros`); solo las de equipo.

