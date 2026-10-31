# Contrato del pipeline (futbol-bot)

Todo vive en `D:\futbol-bot`. Python: `D:\futbol-bot\venv\Scripts\python.exe` (GPU AMD RX 9060 XT 16 GB con ROCm, compartida).

## Etapas y archivos (por video, en `cache/<nombre>/`)

| Etapa | Script / carpeta | Escribe | Lee |
|---|---|---|---|
| 1 Deteccion | `pipeline/detectar.py` | `meta.json`, `detecciones.parquet` | video |
| 2 Cancha | `pipeline/cancha/` | `cancha.parquet` (homografia por cuadro) | video, meta |
| 3 Tracking + identidad | `pipeline/tracking/` | `tracks.parquet` | detecciones |
| 4 Equipos y roles | `pipeline/equipos/` | `roles.parquet` | video, detecciones, tracks (si existe) |
| 5 Pelota | `pipeline/pelota/` | `pelota.parquet` | video, detecciones |
| 6 Eventos y estadisticas | `pipeline/eventos/` | `eventos.parquet`, `estadisticas.json` | todo lo anterior |
| Evaluacion | `pipeline/evaluacion/` | `evaluacion/` reportes | todo |
| Etiquetado | `etiquetado/` | lotes COCO para Roboflow | videos |

### detecciones.parquet
`frame` (indice absoluto en el video), `x1,y1,x2,y2` (pixeles), `conf`, `class_id`, `clase`.
Umbral 0.1: hay mucho ruido bajo 0.5, cada etapa filtra.

### tracks.parquet (etapa 3)
Columnas minimas: `frame, x1, y1, x2, y2, conf, clase, track_id` (ID local del tracker) y
`jugador_id` (identidad global estable en todo el video, puede ser NaN si no se resolvio).
Opcional: `numero` (dorsal leido), `num_conf`.

### roles.parquet (etapa 4)
Una fila por `track_id` (y si se puede por `jugador_id`): `rol` en {equipo1, equipo2, arquero1, arquero2,
arbitro, banca, espectador}, `conf_rol`. Si no hay tracks aun, una fila por deteccion con `frame` + caja.

### pelota.parquet (etapa 5)
Una fila por cuadro: `frame, x, y, visible (bool), interpolada (bool), conf`.

Si se puede, `roles.parquet` indica tambien que equipo es el LOCAL (el de la izquierda del marcador
en los partidos editados): columna `es_local` (bool) en las filas de equipo1/equipo2.

### eventos.parquet (etapa 6)
Una fila por evento: `frame`, `tipo` en {posesion_inicio, pase, remate, gol, recuperacion, salida},
`equipo` (equipo1/equipo2), y opcionales `resultado` (completo/fallido; atajado/desviado/gol en remates),
`de` y `a` (jugador_id de quien da y quien recibe), `x`, `y` (posicion en metros si hay cancha).
Los puntajes de `pipeline/evaluacion/` usan este formato.

### cancha.parquet (etapa 2)
Una fila por cuadro: `frame, H` (homografia 3x3 imagen->cancha en metros, aplanada a 9 columnas `h0..h8`), `calidad`.
Modelo de cancha (medidas, puntos clave) en `pipeline/cancha/modelo_cancha.json`.

## Reglas para trabajar en paralelo
- Cada frente escribe SOLO en su carpeta (`pipeline/<frente>/`, `etiquetado/`) y en sus archivos de `cache/`.
- No modificar `equipos.py`, `video.py`, `pipeline/comun.py`, `pipeline/detectar.py` ni los demas frentes. Si necesitas un cambio ahi, anotalo en tu `NOTAS.md`.
  (31-10-2026, con acuerdo del usuario: detectar.py gano --fp16/--lote/--compilar y comun.PESOS lee DETECTOR_PESOS;
  sin esas opciones todo funciona igual que antes. Ver BITACORA.)
- La GPU es compartida: correr trabajos largos de GPU de a uno, en segundo plano.
- Paquetes nuevos: instalar solo dentro del venv y anotarlos en `pipeline/<frente>/requisitos.txt`.
- **Terminar todo script que use la GPU con `salir()` de `pipeline/comun.py`** (no `os._exit` ni `sys.exit`): con ROCm en Windows el proceso se queda zombi al cerrar, ocupando RAM y GPU, y ya provoco que el sistema matara tareas por falta de memoria.
- **El modelo a veces entrega `class_id` 9, que no es ninguna clase** (hay 9 clases: 0-8). Filtrar `det.class_id < len(nombres)` antes de buscar nombres; si no, el script se cae con KeyError/IndexError y (por lo de ROCm) parece colgado.
- `pipeline/comun.py` instala un manejador que, ante cualquier error no atrapado, muestra el error y cierra el proceso. No ocultar stderr (`2>$null`) al probar: ahi esta el error.
- Aun asi, con el driver actual de AMD en Windows, **cada proceso que uso la GPU queda retenido al terminar** (~1,3 GB de RAM y un nucleo al 100%) hasta reiniciar el PC. Preferir pocos procesos de GPU largos (procesar varios videos en una sola corrida) en vez de muchos cortos.
- Para leer video usar `leer_cuadros()` de `comun.py` (ffmpeg, exacto aunque el indice este danado).
- **No saltar con `cap.set(cv2.CAP_PROP_POS_FRAMES, n)`** en los mp4 editados: el indice esta danado y el cuadro que sale deja al modelo colgado. Avanzar con `cap.grab()` en un bucle (ver `detectar.py`), o usar `cache/<video>/` en vez de releer el video.
- RAM total del PC: 16 GB, compartida con el usuario. Maximo dos procesos pesados a la vez.
- Cada frente deja un `NOTAS.md` con: que hizo, como correrlo, resultados medidos, problemas abiertos.
- Comentarios y mensajes en espanol, estilo simple como `equipos.py`.

## Videos de prueba
- `IMG_1679.MOV` (41 s, dia, blanco vs negro, camara en mano) -> `cache/img_1679/`
- Partido editado "Whisky vs Union la Villa" tramo 600-720 s (dia, rojo vs franjas verde/blanco, marcador en pantalla) -> `cache/whisky_vs_union_la_villa_600s-720s/`
- Mas videos: `D:\User\Shinbo\` + `\escritorio nuevo\cerritosleague\` (la ruta tiene una doble barra rara: buscar la carpeta con Get-ChildItem en vez de escribirla).
  Partidos completos editados (24 fps, con marcador y reloj en pantalla) en `edicion 9\fecha 2`, `edicion 9\fecha 1`, `edicion 8\final`. Clips crudos del iPhone (IMG_*.MOV, 60 fps) en las mismas carpetas.
