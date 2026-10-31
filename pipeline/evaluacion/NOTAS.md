# Frente G - Evaluacion: NOTAS

Objetivo: medir con numeros si un cambio mejora o empeora, en vez de mirar videos.
Todo vive en `D:\futbol-bot\pipeline\evaluacion\`. Correr desde esa carpeta con
`D:\futbol-bot\venv\Scripts\python.exe <script>`. No se instalaron paquetes nuevos (ver `requisitos.txt`).
Si numpy reclama memoria (OpenBLAS), poner antes `$env:OPENBLAS_NUM_THREADS='1'`.

## Archivos

| Archivo | Que hace |
|---|---|
| `rutas.py` | rutas comunes; encuentra la carpeta de videos de nombre raro (caracteres DEL) |
| `marcador.py` | lector del marcador en pantalla -> verdad de goles y tiempo |
| `crear_plantillas.py` | crea `plantillas/*.png` (digitos del reloj y del resultado) desde cuadros revisados a ojo |
| `resumen_verdad.py` | tabla con todos los `verdad/*_goles.json` |
| `anotar.py` + `GUIA_ANOTACION.md` | anotacion manual de un clip: eventos (posesion/pases/remates/goles), pelota, roles |
| `metricas.py` | IoU, emparejamiento hungaro, precision/recall, guardar reportes |
| `puntaje_deteccion.py` | mAP del detector contra COCO (`dataset/test`) |
| `puntaje_roles.py` | exactitud por rol contra `anotaciones/<clip>_roles.csv` |
| `puntaje_tracking.py` | IDs vs personas reales, fragmentacion; HOTA/IDF1/MOTA/IDsw si hay verdad MOT |
| `puntaje_pelota.py` | % de cuadros con pelota correcta contra `anotaciones/<clip>_pelota.csv` |
| `puntaje_eventos.py` | goles vs marcador; pases/remates/posesion vs anotacion manual |
| `prueba_sintetica.py` | prueba todos los puntajes con datos chicos inventados (debe decir `TODO OK`) |

Reportes de puntajes: `reportes/<tipo>_<video>.json`.

## 1. Verdad de goles y tiempo (marcador.py)

```
python crear_plantillas.py            # solo si se borran las plantillas (ya estan hechas)
python marcador.py todos              # 8 partidos, ~3-4 min c/u (CPU, sin GPU)
python marcador.py whisky_vs_union_la_villa
python marcador.py paltas --reanalizar  # rehace goles desde el CSV sin leer el video (segundos)
```

Como funciona: ffmpeg lee 1 cuadro por segundo recortando solo el marcador (760x170 arriba a la izq).
- Resultado: se busca la caja amarilla (su x cambia segun el largo del nombre local), se separan los
  digitos negros y se comparan con plantillas (0-8; **falta el 9**, nunca aparecio).
- Reloj: celdas fijas de la letra monoespaciada "1T 14:08"; plantillas 0-9 sacadas solas del reloj
  corriendo (en Whisky, segundo 30 = 00:47).
- Un marcador cuenta solo si se repite 3 lecturas seguidas. El momento del gol = primera lectura con
  el nuevo marcador. Los huecos (animacion "GOL" a pantalla completa en la caja) se saltan.
- Si la caja aparece en otra x, es el marcador de OTRO partido (error real de edicion) y se ignora.

Salidas en `verdad/`:
- `<partido>_goles.json`: `equipos` (izq/der desde el nombre del archivo), `goles` (s de video, frame,
  lado, equipo, marcador despues, periodo, reloj), `marcador_final`, `periodos` (segundo de video de
  inicio/fin de 1T y 2T), `avisos`, `calidad`.
- `<partido>_marcador.csv`: lectura por segundo (s, frame, visible, izq, der, conf, caja_x0, periodo,
  reloj_s, conf_reloj, ajeno). Sirve para pasar de segundo de video a tiempo de juego.

Ojo con el tiempo: `s` es cuando CAMBIA EL MARCADOR (y aparece el cartel "GOL"); el gol en la cancha
pasa unos segundos antes. Por eso `puntaje_eventos.py` acepta un gol predicho hasta 40 s antes y 5 s
despues del cambio (ajustable con `--antes/--despues`).

### Resultados (validados a ojo: un cuadro 2 s antes y 2 s despues de CADA gol, los 49 cambios calzan)

| Partido | Final (izq - der) | Goles | Periodos (s de video) | Avisos |
|---|---|---|---|---|
| Deportivo Volachos vs Don Hector | 2 - 8 | 10 | 1T 4-1509, 2T 1514-2897 | marcador de Tres Leches en pantalla 1829-1861 s (ignorado) |
| Paltas vs Pulmone | 8 - 5 | 13 | 1T 4-1238, 2T 1242-2640 | - |
| Pulpos vs Cuervos | 2 - 6 | 8 | 1T 4-1359, 2T 1360-2703 | - |
| TresLeches vs Beibilacticos | 3 - 4 | 7 | 1T 0-1277, 2T 1289-2636 | 1 salto de reloj (sin efecto) |
| Whisky vs Union la Villa | 6 - 5 | 11 | 1T 4-1356, 2T 1360-2768 | marcador de Tres Leches en pantalla 1829-1861 s (ignorado) |
| Edicion 8 final (3 partidos) | - | - | - | **no tienen marcador en pantalla**: sin verdad automatica |

Goles de Whisky vs Union la Villa (segundo de video): 466, 523, 811, 1143, 1275, 1652, 1731, 2188,
2313, 2377, 2607. El tramo de prueba 600-720 s **no tiene goles** (2-0 todo el tramo).
Lista completa de goles: `python resumen_verdad.py`.

`edicion 9\fecha 1` solo tiene clips crudos (`Img *.mp4`), no partidos editados con marcador.

## 2. Anotacion manual

Ver `GUIA_ANOTACION.md`. Clip sugerido: Whisky vs Union la Villa 600-660 s (mismo tramo del cache).
Los CSV quedan en `anotaciones/`. **Aun no hay anotaciones** (las tiene que hacer el usuario).

## 3. Puntajes

Todos leen `cache/<video>/` segun CONTRATO.md y escriben `reportes/`.

| Script | Necesita | Mide |
|---|---|---|
| `puntaje_deteccion.py --correr` (o `--pred preds.json`) | dataset/test COCO | mAP, mAP50, AR100, AP por clase. Clases cruzadas por nombre |
| `puntaje_roles.py <video>` | roles.parquet (+tracks) y anotacion roles | exactitud, precision/recall por rol, confusion; prueba equipos cambiados |
| `puntaje_tracking.py <video>` | tracks.parquet; opcional `verdad/<video>_personas.json`, `verdad/<video>_mot.csv` | IDs, largo de tracks, IDs < 1 s, tracks por jugador; HOTA/DetA/AssA, IDF1, MOTA, IDsw |
| `puntaje_pelota.py <video> [--radio 20]` | pelota.parquet y anotacion pelota | % correcta, recall, precision (detectada vs interpolada), error px |
| `puntaje_eventos.py <video>` | eventos.parquet; goles json; anotacion eventos | goles P/R y equipo; pases/remates P/R (+-1 s), equipo y resultado; acuerdo de posesion por segundo |

Estado: todos probados con `prueba_sintetica.py` (TODO OK). Con datos reales:
- deteccion: la evaluacion se probo con predicciones falsas (75 % de las cajas reales -> mAP 0.75, como
  debe). `--correr` con el modelo no termino: el proceso quedo usando CPU por >1 h (probablemente la
  GPU ocupada por otro frente); correrlo cuando la GPU este libre.
- tracking, primer numero real (img_1679, 41 s, sin verdad): 62 track_id (14 duran < 1 s),
  25 jugador_id, 2.24 tracks por jugador, 31 cambios de track. En cancha hay ~10-12 personas, asi que
  25 identidades globales todavia es el doble de lo real. Para tener IDF1/HOTA falta `verdad/img_1679_mot.csv`.
- roles/pelota de img_1679 ya existen en cache, pero falta su anotacion (anotar.py --modo roles/pelota).
  eventos.parquet aun no existe en ningun video.
  HOTA esta implementado igual que TrackEval (sin instalar trackeval).

## Pedidos a otros frentes / supuestos

- `eventos.parquet` (etapa 6) no esta definido en CONTRATO.md. Supuse columnas: `frame`, `tipo`
  (gol, pase, remate, posesion...), `equipo` (equipo1/equipo2), opcional `resultado`, `de`, `a`.
  Posesion por segundo opcional en `cache/<video>/posesion.parquet` (`segundo` o `frame`, `equipo`).
  Conviene agregar esto al contrato.
- Equipo1/equipo2 de la prediccion no tiene por que ser el izq/der del marcador: los puntajes prueban
  ambas asignaciones. Ayudaria que la etapa 4 diga cual equipo es el local (izq del marcador).
- Los mp4 editados tienen el indice danado: saltar con `ffmpeg -ss` es lentisimo. OpenCV `set(POS_FRAMES)`
  si salta rapido. Para lecturas largas conviene una sola pasada secuencial.

## Problemas abiertos

- Falta la plantilla del 9 (agregar una fila en `ETIQUETAS_EXTRA` de `crear_plantillas.py` cuando aparezca).
  Si aparece un digito sin plantilla, sube `calidad.marcador_dudosas` en el json: revisar.
- Tiempo exacto del gol en la cancha (no el del cartel): requiere anotacion manual o mirar el clip.
- Verdad MOT para tracking no existe; anotarla a mano es caro. Alternativa barata: `verdad/<video>_personas.json`
  con el numero de personas reales para comparar contra el numero de IDs.
