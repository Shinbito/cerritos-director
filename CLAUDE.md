# futbol-bot (proyecto madre)

> **¿Estás en el Mac del usuario?** Para compilar las apps (cámara del iPhone, app DT y el Director para Mac) sigue
> `mac/LEEME_MAC.md` y corre `bash mac/compilar_apps_mac.sh`.

Bot que analiza videos de futbol 5x5 amateur (Liga Cerritos, Chile) y entrega un reporte: posesion (total y por
tiempo), pases, remates, robos, conducciones, mapas de calor y estadisticas por jugador (reporte.html interactivo).

**Antes de trabajar leer:** `pipeline/CONTRATO.md` (reglas de GPU/RAM/video), `ESTADO.md` (foto general) y la parte
de arriba de `BITACORA.md` (en curso y siguiente paso). Cada subproyecto tiene su `NOTAS.md`.

## Subproyectos

| Subproyecto | Carpeta | Que hace | Usa GPU | Estado (31-10-2026) |
|---|---|---|---|---|
| Deteccion | `pipeline/detectar.py`, `pipeline/entrenar_detector.py` | RF-DETR: personas por clase + balon | si | v1 `resultados/`; v2 noche `resultados_v2/` (sin medir) |
| Etiquetado | `etiquetado/` (`_revision_local/`, `_trabajo_noche/`, `_trabajo_dia/`) | lotes COCO revisados por Claude | no (ONNX en CPU) | lotes 01, 02 noche y dataset/ revisados; lote_03_dia por revisar |
| Cancha | `pipeline/cancha/` | 36 puntos -> homografia (metros) | si (entrenar/inferir) | dia ~0.3 m; falta entrenar dia+noche |
| Tracking | `pipeline/tracking/` | seguimiento + dorsales (OCR) | si (gpu.py) | lento: cuello de botella (horas) |
| Equipos | `pipeline/equipos/` | color de camiseta -> equipo/rol | no | arqueros se corrigen por arco en eventos |
| Pelota | `pipeline/pelota/` | trayectoria del balon | opcional | ~68% de cuadros con pelota |
| Eventos y reportes | `pipeline/eventos/` | pases, remates (regla del area), robos, conducciones, reporte.txt/html | no | ver NOTAS.md |
| Evaluacion | `pipeline/evaluacion/` | verdad anotada, marcador, comparar variantes | no | remates Whisky 1T 07-15 anotados por el usuario |
| Orquestador | `pipeline/analizar.py` | corre todo un partido (`--variante --rapido --detector`) | si | ok |

## Reglas para varios agentes
- **Una sola GPU (AMD RX 9060 XT, ROCm en Windows): solo UN agente a la vez corre algo de GPU.** Cada proceso de GPU
  deja ~1.3 GB de RAM retenidos hasta reiniciar. Antes de lanzar GPU, revisar `Get-Process python`.
- Cada agente trabaja en SU subproyecto (su carpeta) y en su rama de git; no tocar carpetas de otro.
- Al terminar algo: anotar en el `NOTAS.md` del subproyecto y una linea en `BITACORA.md` (que se hizo, numero medido,
  siguiente paso).
- Datos pesados fuera de git: videos, `cache/`, imagenes de datasets, pesos (`*.pth`). Ver `.gitignore`.
- Reglas del futbol que dio el usuario (no inventar otras): ver `pipeline/eventos/NOTAS.md`
  (solo el arquero usa las manos, pelota que sale de camara y vuelve = pase bueno, gol solo desde el area
  (franja de 4.04 m), el marcador cambia 5-27 s despues del gol, arqueros pueden vestir parecido).
- Comentarios y mensajes en espanol simple.

## Datos (fuera de git)
- Videos: `D:\User\Shinbo\` + `\escritorio nuevo\cerritosleague\` (buscar con Get-ChildItem: ruta rara).
- Python: `venv\Scripts\python.exe` (bot) y `venv_etiquetar\Scripts\python.exe` (Label Studio, openpyxl).
- Reservados para evaluar (no entrenar): IMG_1679, Whisky vs Union la Villa (1T), Cuervos vs 3 Leches,
  Paltas vs Pulmone 2o tiempo (test de noche).

## Mapa del codigo (Graphify)
- `graphify-out/GRAPH_REPORT.md` (resumen) y `graph.html` (mapa clickeable). Para preguntas de arquitectura usar el skill /graphify.
- Despues de cambiar codigo: `venv_graphify\Scripts\graphify.exe update .` (local, sin gastar tokens).

