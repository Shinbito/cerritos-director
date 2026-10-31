# futbol-bot: estado del proyecto (30-10-2026)

Bot que analiza videos de futbol 5x5 amateur (Liga Cerritos, Chile): equipos, arqueros, arbitro, pelota,
seguimiento de jugadores, pases, posesion, recuperaciones, remates y mapas de calor.
Este archivo sirve para retomar en un chat nuevo sin perder contexto. El detalle de cada parte esta en el
NOTAS.md de su carpeta.

## Primero leer
- `pipeline/CONTRATO.md`: etapas, archivos de cache/ y REGLAS para trabajar (GPU, RAM, lectura de video).
- Este archivo.

## Equipo y trampas (importante)
- PC Windows, GPU AMD RX 9060 XT 16 GB con ROCm 7.2.1, 16 GB RAM. Python: `venv\Scripts\python.exe`.
- **ROCm en Windows:** cada proceso que usa la GPU queda retenido al terminar (~1,3 GB RAM + un nucleo) hasta
  reiniciar el PC. Hacer pocas corridas de GPU largas. Terminar los scripts con `salir()` de `pipeline/comun.py`.
- **MIOpen no compila BatchNorm para entrenar** (falta <type_traits> en hiprtc): `pipeline/cancha/puntos/entrenar.py`
  lo esquiva (BatchNorm sin MIOpen + reintento sin MIOpen).
- El detector RF-DETR a veces entrega `class_id` 9 (no existe): filtrar siempre.
- Videos editados (.mp4) con indice danado: leer con `leer_cuadros()` (ffmpeg), nunca `cap.set`.
- Videos en `D:\User\Shinbo\` + `\escritorio nuevo\cerritosleague\` (ruta con doble barra: buscar con Get-ChildItem).
- Reservados para evaluar (no entrenar): `IMG_1679.MOV` y Whisky vs Union la Villa 600-720 s.

## Etapas y estado
| Etapa | Carpeta | Estado |
|---|---|---|
| Deteccion | `pipeline/detectar.py` | OK. Modelo RF-DETR en `resultados/checkpoint_best_total.pth`. De noche rinde peor. |
| Equipos/roles | `pipeline/equipos/` | ~84% en Whisky. Falla: arquero con polera parecida a su equipo, gente de negro al costado. `locales.json`: color del local por partido (Whisky = rayas). |
| Tracking | `pipeline/tracking/` | Sin fusiones entre equipos; jugadores a rayas fragmentados. OCR de dorsales. |
| Pelota | `pipeline/pelota/` | Vista ~97% correcta; 67-75% de cuadros con pelota. |
| Cancha | `pipeline/cancha/puntos/` | Modelo de 36 puntos (960x544): **~0,3 m de error** (`error_metros.py`). `suavizar.py` -> `cancha_suave.parquet`. Medidas reales (no FIBA) en `pipeline/cancha/anotar_auto/modelo_ajustado*.json`. |
| Gente en cancha | `pipeline/cancha/superficie.py` | Por color de la superficie -> `en_cancha.parquet`. |
| Eventos | `pipeline/eventos/` | **22 de 27 pases** del usuario (81%). Remates 1 de 4 (pelota en el aire se proyecta mal). Ver NOTAS.md: reglas que dio el usuario (solo el arquero usa las manos, pelota que sale de camara y vuelve = pase bueno, etc.). |
| Evaluacion | `pipeline/evaluacion/` | Lector de marcador, goles verdad de 5 partidos. Anotacion del usuario de Whisky 10:17-12:16 en `anotaciones/whisky_vs_union_la_villa_600s-720s_eventos.csv`. |

Analizar un partido entero y sacar el reporte (`cache/NOMBRE/reporte.txt`):
```
venv\Scripts\python.exe pipeline\analizar.py "RUTA\partido.mp4" [--inicio SEG --fin SEG]
```
Correr todo sobre un video ya detectado (solo CPU, salvo cancha):
```
venv\Scripts\python.exe pipeline\eventos\eventos.py NOMBRE
venv\Scripts\python.exe pipeline\eventos\comparar.py NOMBRE --tol 3      # contra la anotacion del usuario
venv\Scripts\python.exe pipeline\eventos\video_eventos.py NOMBRE         # video con equipos, pelota y eventos
```

## Datos etiquetados (para Roboflow, los sube el usuario)
- `etiquetado/lote_01/`: 155 imagenes mezcla dia/noche, ~20% errores de clase. REVISAR antes de subir.
- `etiquetado/lote_02_noche/`: 440 imagenes de 7 partidos de noche, 4670 cajas; 126 revisadas a mano. Ver su LEEME.md.
- `etiquetado/cancha_01/`: 709+80+15 imagenes de puntos de la cancha (dia).
- `etiquetado/cancha_02_noche/`: puntos de la cancha de noche (en curso al escribir esto).

## Pendientes
1. Usuario: revisar y subir lote_01 y lote_02_noche a Roboflow; reentrenar el detector (el entrenamiento se hacia fuera de este PC).
2. Entrenar la cancha con dia + noche cuando termine cancha_02_noche (`pipeline/cancha/puntos/entrenar.py --desde pesos/mejor.pth --entrada 960x544`).
3. Remates/goles: necesitan la altura de la pelota; goles confirmar con el marcador.
4. Plan de grabacion nuevo: iPhone 12 sigue la pelota (1080p60, YouTube) + camara fija alta (iPhone SE 4K30 con lente gran angular, o Nikon D3500 por capturadora HDMI + OBS con bateria dummy). Aplauso al inicio para sincronizar. Falta: fusion de dos camaras.
5. 7 vs 7: detector/eventos sirven casi igual; la cancha necesita su propio modelo de puntos.
