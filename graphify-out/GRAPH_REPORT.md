# Graph Report - futbol-bot  (2026-10-31)

## Corpus Check
- 310 files · ~1,348,521 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 60 file(s) not represented in the graph (top: .csv 59, (none) 1)

## Summary
- 1367 nodes · 3274 edges · 93 communities (74 shown, 19 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 75 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- pandas
- eventos.py
- refinar.py
- roles.py
- os
- anotar_noche/buscar.py
- comun.py
- calibrar.py
- identidad.py
- argparse
- _trabajo_noche/armar.py
- ajuste.py
- _trabajo_dia/armar.py
- marcador.py
- time
- pelota/dibujar.py
- anotar_noche/base.py
- puntos/entrenar.py
- numpy
- preetiquetar.py
- anotar_auto/buscar.py
- anotar.py
- proyectar
- busqueda_inicial
- cv2
- tracklets.py
- glob
- comun_tracking.py
- anotar_auto/base.py
- ajustar
- shutil
- anotar_noche/armar.py
- calibrar_modelo.py
- .h
- proyectar
- Frente F: eventos y estadisticas
- util.py
- _trabajo_dia/comun_noche.py
- _trabajo_noche/comun_noche.py
- leer_cuadros
- anotar_auto/armar.py
- Bitacora de trabajo (lo mas nuevo arriba)
- mascaras
- anotar_noche/lineas.py
- anotar_auto/lineas.py
- preparar_ls.py
- Etapas y archivos (por video, en `cache/<nombre>/`)
- crear_plantillas.py
- Lote 02 NOCHE: imagenes pre-etiquetadas de partidos con luz artificial
- Guia para anotar puntos de la cancha en Roboflow
- Frente G - Evaluacion: NOTAS
- _trabajo_noche/predecir.py
- cancha_01: puntos clave de la cancha (anotacion semiautomatica)
- Lote 01 - imagenes pre-etiquetadas para revisar en Roboflow
- dorsales.py
- .H
- Guia de anotacion manual (frente G - evaluacion)
- anotar_auto/coco.py
- anotar_auto/revisar.py
- anotar_noche/revisar.py
- futbol-bot: estado del proyecto (30-10-2026)
- Etiquetado de NOCHE (lote_02_noche) - notas y estado para retomar
- sintetico.py
- Frente E: pelota
- Frente D: tracking de jugadores e identidad (etapa 3)
- _trabajo_dia/explorar.py
- _trabajo_noche/elegir.py
- _trabajo_dia/elegir.py
- _trabajo_noche/explorar.py
- ajustar_puntos
- _visibles
- mascara_blanca
- anotar_noche/NOTAS.md
- Frente B: equipos y roles
- analizar
- apariencia.py
- anotar_noche/etiquetar.py
- anotar_auto/etiquetar.py
- futbol-bot (proyecto madre)
- Revision local de etiquetas (sin Roboflow)
- _trabajo_dia/mosaico_revision.py
- _trabajo_noche/mosaico_revision.py
- Frente C2: anotacion semiautomatica de puntos de la cancha
- sin_miopen_en_bn
- tracking/dibujar.py
- eventos/comparar.py
- Tarea para GPT (Codex): app para subir videos y ver los analisis — Liga Cerritos
- superficie.py
- cruzo_linea_de_gol
- AGENTS.md
- cancha_02_noche/LEEME.md
- lote_02_noche_revisado/LEEME.md

## God Nodes (most connected - your core abstractions)
1. `leer_cuadros()` - 33 edges
2. `leer_meta()` - 22 edges
3. `salir()` - 21 edges
4. `trabajo()` - 21 edges
5. `main()` - 19 edges
6. `procesar()` - 18 edges
7. `armar()` - 16 edges
8. `main()` - 16 edges
9. `Frente F: eventos y estadisticas` - 15 edges
10. `armar()` - 14 edges

## Surprising Connections (you probably didn't know these)
- `Detalles tecnicos importantes` --references--> `leer_cuadros()`  [INFERRED]
  etiquetado/_trabajo_noche/NOTAS.md → pipeline/comun.py
- `Equipo y trampas (importante)` --references--> `leer_cuadros()`  [INFERRED]
  ESTADO.md → pipeline/comun.py
- `Equipo y trampas (importante)` --references--> `salir()`  [INFERRED]
  ESTADO.md → pipeline/comun.py
- `API publica (para la app; JSON salvo la subida)` --references--> `video()`  [INFERRED]
  tareas/TAREA_VPS_INTEGRACION.md → pipeline/pelota/dibujar.py
- `Como funciona el prototipo (sin modelo entrenado)` --references--> `sano()`  [INFERRED]
  pipeline/cancha/NOTAS.md → pipeline/cancha/ajuste.py

## Import Cycles
- None detected.

## Communities (93 total, 19 thin omitted)

### Community 0 - "pandas"
Cohesion: 0.05
Nodes (40): main(), resumen(), tiempos(), emparejar(), emparejar_tiempos(), guardar_reporte(), iou_matriz(), _json() (+32 more)

### Community 1 - "eventos.py"
Cohesion: 0.06
Nodes (27): a_metros(), arqueros_por_arco(), candidatos(), cargar(), con_la_mano(), cruzar_por_caja(), detectar_eventos(), agregar() (+19 more)

### Community 2 - "refinar.py"
Cohesion: 0.07
Nodes (22): vaciar(), predecir(), correr(), juntar(), mascara_amarilla(), Movimiento, pasada(), rasgos_caja() (+14 more)

### Community 3 - "roles.py"
Cohesion: 0.07
Nodes (23): Como correrlo (lote nuevo), Etiquetado - notas, Problemas abiertos, Que hice, Reglas que aplica, Resultados medidos (revision visual de ~44 imagenes con cajas dibujadas), revisar(), clasificar() (+15 more)

### Community 4 - "os"
Cohesion: 0.12
Nodes (9): aplicar(), cargar(), main(), particion(), carpeta_lote(), main(), orden_lote(), main() (+1 more)

### Community 5 - "anotar_noche/buscar.py"
Cohesion: 0.10
Nodes (11): buscar(), calce_zona(), grilla(), H_lote(), puntaje_lote(), main(), busqueda_local(), Banco (+3 more)

### Community 6 - "comun.py"
Cohesion: 0.10
Nodes (9): main(), main(), correr(), main(), cargar_modelo(), carpeta(), _error_y_salir(), nombre_corto() (+1 more)

### Community 7 - "calibrar.py"
Cohesion: 0.11
Nodes (11): cajas_personas(), cuadros_adelante(), CuadrosEnMemoria, dibujar(), leer_referencias(), procesar(), video_debug(), cargar() (+3 more)

### Community 8 - "identidad.py"
Cohesion: 0.09
Nodes (16): a_mundo(), acumulado(), cortar_cambios(), cos(), grupos_fuera_de_cancha(), lecturas_coherentes(), main(), par() (+8 more)

### Community 9 - "argparse"
Cohesion: 0.09
Nodes (8): a_seg(), main(), tipo_de(), construir(), clave(), quien_txt(), dorsal_por_quien(), main()

### Community 10 - "_trabajo_noche/armar.py"
Cohesion: 0.12
Nodes (17): aceptar_balon(), aceptar_persona(), aplicar_correcciones(), buscar(), armar(), cargar_json(), clasificar(), colores() (+9 more)

### Community 11 - "ajuste.py"
Cohesion: 0.11
Nodes (15): calce(), cobertura(), _direccion(), movimiento(), _muestras_color(), orientar(), proyectar(), refinar() (+7 more)

### Community 12 - "_trabajo_dia/armar.py"
Cohesion: 0.12
Nodes (16): aceptar_balon(), aceptar_persona(), aplicar_correcciones(), armar(), cargar_json(), clasificar(), colores(), config_partido() (+8 more)

### Community 13 - "marcador.py"
Cohesion: 0.12
Nodes (15): buscar_ffmpeg(), caja_amarilla(), cargar_plantillas(), celdas_reloj(), clasificar_marcador(), clasificar_reloj(), digitos_marcador(), info_video() (+7 more)

### Community 14 - "time"
Cohesion: 0.09
Nodes (5): buscar(), Detector, main(), cajas(), correr()

### Community 15 - "pelota/dibujar.py"
Cohesion: 0.11
Nodes (19): API publica que el VPS expone para la APP (la usa la app de GPT; la implementa Claude del VPS), API que el VPS expone para el worker (propuesta: HTTPS + token secreto del worker), Arquitectura propuesta (sin abrir puertos en la casa), Estado, Integracion: app de subida de videos + pagina Liga Cerritos (cerritospro) + futbol-bot, Lo que el bot entrega (por partido), Lo que hay que saber del analisis (restricciones reales), listo() (+11 more)

### Community 16 - "anotar_noche/base.py"
Cohesion: 0.12
Nodes (15): cargar_modelo_ajustado(), carpeta_trabajo(), carpeta_videos(), cuadros_chicos(), _direcciones(), escalar(), info_trabajo(), leer_chico() (+7 more)

### Community 17 - "puntos/entrenar.py"
Cohesion: 0.16
Nodes (15): crear_red(), entrenar(), homografia(), inferir(), leer_coco(), leer_datos(), main(), mapa_espejo() (+7 more)

### Community 18 - "numpy"
Cohesion: 0.10
Nodes (8): pintar(), calidad_de(), parecido(), conduccion(), lado_que_defiende(), pelota_metros(), remate(), tipo_saque()

### Community 19 - "preetiquetar.py"
Cohesion: 0.18
Nodes (16): armar(), candidatos(), carpeta_videos(), color_camiseta(), dibujar(), dist(), en_cancha(), etiquetar_imagen() (+8 more)

### Community 20 - "anotar_auto/buscar.py"
Cohesion: 0.14
Nodes (9): buscar(), calce_zona(), grilla(), H_lote(), puntaje_lote(), main(), bueno(), main() (+1 more)

### Community 21 - "anotar.py"
Cohesion: 0.19
Nodes (5): Anotador, escribir_csv(), leer_csv(), posesion_por_segundo(), prueba_anotar()

### Community 22 - "proyectar"
Cohesion: 0.11
Nodes (12): ajustar_puntos(), camara(), camara_de_H(), camara_de_puntos(), res(), desplazamiento(), dibujar(), _lineas_de_puntos() (+4 more)

### Community 23 - "busqueda_inicial"
Cohesion: 0.11
Nodes (13): busqueda_inicial(), camara_a_H(), _fuera(), puntaje_lote(), puntaje_total(), _simplex(), Como correr, Como funciona el prototipo (sin modelo entrenado) (+5 more)

### Community 24 - "cv2"
Cohesion: 0.14
Nodes (6): main(), mosaico(), main(), mosaico(), fila(), recorte()

### Community 25 - "tracklets.py"
Cohesion: 0.14
Nodes (6): leer_cortes(), leer_movimiento(), nms(), correr(), crear_tracker(), MovimientoFijo

### Community 26 - "glob"
Cohesion: 0.15
Nodes (6): anotadores(), color_camiseta(), detectar(), grupo_por_color(), carpeta_videos(), carpeta_videos()

### Community 27 - "comun_tracking.py"
Cohesion: 0.21
Nodes (7): leer_detecciones(), personas(), trabajo(), histograma(), main(), iou_max(), main()

### Community 28 - "anotar_auto/base.py"
Cohesion: 0.17
Nodes (12): cargar_modelo_ajustado(), carpeta_trabajo(), carpeta_videos(), cuadros_chicos(), escalar(), info_trabajo(), leer_chico(), leer_grande() (+4 more)

### Community 29 - "ajustar"
Cohesion: 0.14
Nodes (10): ajustar(), ajustar_camara(), f(), f(), _anclas(), evaluar(), guardar_json(), puntaje_suave() (+2 more)

### Community 30 - "shutil"
Cohesion: 0.18
Nodes (6): leer_espaciados(), leer_espaciados(), caja(), main(), particion(), chicos()

### Community 31 - "anotar_noche/armar.py"
Cohesion: 0.19
Nodes (6): aceptable(), anotar(), _anotar(), lado(), main(), vista_previa()

### Community 32 - "calibrar_modelo.py"
Cohesion: 0.19
Nodes (7): usar_modelo(), main(), f(), modelo_de(), total(), _arco(), construir()

### Community 33 - ".h"
Cohesion: 0.18
Nodes (8): ajustar(), ajustar_camara(), f(), f(), _anclas(), guardar_json(), puntaje_suave(), Cancha

### Community 34 - "proyectar"
Cohesion: 0.16
Nodes (9): camara(), camara_de_H(), camara_de_puntos(), res(), desplazamiento(), dibujar(), proyectar(), puntos_clave() (+1 more)

### Community 35 - "Frente F: eventos y estadisticas"
Cohesion: 0.13
Nodes (14): Cambios 29-10-2026 (tarde), Como correrlo (solo CPU, segundos), Frente F: eventos y estadisticas, Metodo, Pase con la mano (columna `parte` = pie/mano en los pases), Remates con la cancha (con_cancha.py, 30-10-2026), Resultados img_1679 (41 s, primera version, 29-10-2026), Resultados Whisky 600-720 s (29-10-2026) (+6 more)

### Community 36 - "util.py"
Cohesion: 0.21
Nodes (7): Resultados y problemas, Archivos, cancha_a_imagen(), dentro_cancha(), en_area(), imagen_a_cancha(), lado_banca()

### Community 37 - "_trabajo_dia/comun_noche.py"
Cohesion: 0.17
Nodes (6): color_torso(), dist(), frac_cancha_pies(), iou(), mascara_cancha(), pixeles_torso()

### Community 38 - "_trabajo_noche/comun_noche.py"
Cohesion: 0.17
Nodes (6): color_torso(), dist(), frac_cancha_pies(), iou(), mascara_cancha(), pixeles_torso()

### Community 39 - "leer_cuadros"
Cohesion: 0.18
Nodes (4): info_video(), leer_cuadros(), colores_escudos(), decidir()

### Community 40 - "anotar_auto/armar.py"
Cohesion: 0.26
Nodes (6): aceptable(), anotar(), _anotar(), lado(), main(), vista_previa()

### Community 41 - "Bitacora de trabajo (lo mas nuevo arriba)"
Cohesion: 0.17
Nodes (11): 2026-10-29, 2026-10-30, 2026-10-30 (noche, 23:00-), 2026-10-31 05:20 - COMPARACION SOLO PRIMER TIEMPO (pedido del usuario), 0-1315 s (mitad del video; sin marcador), 2026-10-31 05:30 - DATASET DE DETECCION COMPLETO REVISADO POR CLAUDE, 2026-10-31 14:20 - ENTRENANDO DETECTOR v2 (local), 2026-10-31 16:20, 2026-10-31 (madrugada) (+3 more)

### Community 42 - "mascaras"
Cohesion: 0.17
Nodes (6): Escena, mascaras(), _solo_alargados(), zona_cancha(), mascara_blanca_c2(), zona_cancha()

### Community 43 - "anotar_noche/lineas.py"
Cohesion: 0.29
Nodes (6): candidatos(), cruces(), dibujar_cand(), _dist_segs(), hojas(), rectas()

### Community 44 - "anotar_auto/lineas.py"
Cohesion: 0.29
Nodes (6): candidatos(), cruces(), dibujar_cand(), _dist_segs(), hojas(), rectas()

### Community 45 - "preparar_ls.py"
Cohesion: 0.35
Nodes (3): main(), token(), main()

### Community 46 - "Etapas y archivos (por video, en `cache/<nombre>/`)"
Cohesion: 0.18
Nodes (10): cancha.parquet (etapa 2), Contrato del pipeline (futbol-bot), detecciones.parquet, Etapas y archivos (por video, en `cache/<nombre>/`), eventos.parquet (etapa 6), pelota.parquet (etapa 5), Reglas para trabajar en paralelo, roles.parquet (etapa 4) (+2 more)

### Community 47 - "crear_plantillas.py"
Cohesion: 0.27
Nodes (6): main(), plantillas_marcador(), plantillas_reloj(), zona_en(), carpeta_liga(), ruta_partido()

### Community 48 - "Lote 02 NOCHE: imagenes pre-etiquetadas de partidos con luz artificial"
Cohesion: 0.22
Nodes (8): Como hacer otro lote, Como subirlo a Roboflow, Cuantas imagenes y cajas hay, Errores tipicos del modelo de noche (lo que corregi a mano), Lote 02 NOCHE: imagenes pre-etiquetadas de partidos con luz artificial, Que color es a y b en cada partido, Que hay en esta carpeta, Que revisar primero

### Community 49 - "Guia para anotar puntos de la cancha en Roboflow"
Cohesion: 0.22
Nodes (8): 1. Crear el proyecto, 2. Como se mira la cancha, 3. Los 36 puntos, 4. Puntos que no se ven, 5. Cuantas imagenes y cuales, 6. Exportar, 7. Preguntas para la liga (importante), Guia para anotar puntos de la cancha en Roboflow

### Community 50 - "Frente G - Evaluacion: NOTAS"
Cohesion: 0.22
Nodes (8): 1. Verdad de goles y tiempo (marcador.py), 2. Anotacion manual, 3. Puntajes, Archivos, Frente G - Evaluacion: NOTAS, Pedidos a otros frentes / supuestos, Problemas abiertos, Resultados (validados a ojo: un cuadro 2 s antes y 2 s despues de CADA gol, los 49 cambios calzan)

### Community 52 - "cancha_01: puntos clave de la cancha (anotacion semiautomatica)"
Cohesion: 0.25
Nodes (7): Cancha, cancha_01: puntos clave de la cancha (anotacion semiautomatica), Como se genero, Como se ven las vistas previas, Lo que no salio, Que hay (version 2, ampliada), Que revisar primero

### Community 53 - "Lote 01 - imagenes pre-etiquetadas para revisar en Roboflow"
Cohesion: 0.25
Nodes (7): Clases que suelen estar mal (lo que vi al revisar 40 imagenes), Como hacer otro lote, Como subirlo a Roboflow, Lote 01 - imagenes pre-etiquetadas para revisar en Roboflow, Que hay en esta carpeta, Que revisar primero, Si se decide agregar la clase nueva "arco"

### Community 56 - "Guia de anotacion manual (frente G - evaluacion)"
Cohesion: 0.25
Nodes (7): Como abrirla, Despues de anotar, Guia de anotacion manual (frente G - evaluacion), Modo eventos (por defecto): posesion, pases, remates, goles, Modo pelota, Modo roles, Teclas comunes (todos los modos)

### Community 57 - "anotar_auto/coco.py"
Cohesion: 0.38
Nodes (3): caja(), main(), particion()

### Community 60 - "futbol-bot: estado del proyecto (30-10-2026)"
Cohesion: 0.29
Nodes (6): Datos etiquetados (para Roboflow, los sube el usuario), Equipo y trampas (importante), Etapas y estado, futbol-bot: estado del proyecto (30-10-2026), Pendientes, Primero leer

### Community 61 - "Etiquetado de NOCHE (lote_02_noche) - notas y estado para retomar"
Cohesion: 0.29
Nodes (6): Detalles tecnicos importantes, Estado (2026-10-30): TERMINADO, Etiquetado de NOCHE (lote_02_noche) - notas y estado para retomar, Pasos y scripts (todo en esta carpeta, solo CPU), Problemas abiertos / ideas, Que NO se uso

### Community 62 - "sintetico.py"
Cohesion: 0.48
Nodes (3): camara_al_azar(), dibujar(), main()

### Community 63 - "Frente E: pelota"
Cohesion: 0.29
Nodes (6): Como correrlo, Frente E: pelota, Imagenes que conviene agregar al dataset (clase balon), Metodo, Problemas abiertos, Resultados medidos

### Community 64 - "Frente D: tracking de jugadores e identidad (etapa 3)"
Cohesion: 0.29
Nodes (6): Como correrlo, Frente D: tracking de jugadores e identidad (etapa 3), Metodo, Problemas abiertos / ideas, Resultados IMG_1679 (41 s, 2460 cuadros, camara en mano), Resultados Whisky vs Union la Villa 600-720 s (2880 cuadros, 24 fps, editado con marcador)

### Community 66 - "_trabajo_noche/elegir.py"
Cohesion: 0.47
Nodes (3): es_noche(), main(), nitidez()

### Community 67 - "_trabajo_dia/elegir.py"
Cohesion: 0.47
Nodes (3): es_noche(), main(), nitidez()

### Community 69 - "ajustar_puntos"
Cohesion: 0.33
Nodes (3): ajustar_puntos(), _lineas_de_puntos(), _recta_local()

### Community 70 - "_visibles"
Cohesion: 0.33
Nodes (3): evaluar(), refinar(), _visibles()

### Community 71 - "mascara_blanca"
Cohesion: 0.33
Nodes (3): lineas(), mascara_blanca(), zona_cancha()

### Community 72 - "anotar_noche/NOTAS.md"
Cohesion: 0.33
Nodes (5): Cancha, Como correrlo (un partido), ESTADO / AVANCE (actualizar en cada paso; para que otro pueda seguir), Que cambio respecto de C2 (para la noche), TERMINADO (31-10-2026): 939 imagenes en etiquetado/cancha_02_noche (ver su LEEME.md).

### Community 73 - "Frente B: equipos y roles"
Cohesion: 0.33
Nodes (5): Como correrlo, Errores que quedan / problemas abiertos, Frente B: equipos y roles, Precision medida (conteo a mano en los cuadros de control, metodo color), Que hace

### Community 74 - "analizar"
Cohesion: 0.40
Nodes (4): analizar(), estable(), fmt_reloj(), prueba_marcador()

### Community 78 - "futbol-bot (proyecto madre)"
Cohesion: 0.40
Nodes (4): Datos (fuera de git), futbol-bot (proyecto madre), Reglas para varios agentes, Subproyectos

### Community 79 - "Revision local de etiquetas (sin Roboflow)"
Cohesion: 0.40
Nodes (4): Abrir, Proyecto "Revisar lote_02_noche" (proyecto 2), Revision local de etiquetas (sin Roboflow), Scripts

### Community 82 - "Frente C2: anotacion semiautomatica de puntos de la cancha"
Cohesion: 0.40
Nodes (4): Como correrlo (un partido), Como funciona, Frente C2: anotacion semiautomatica de puntos de la cancha, Version 2 (ampliacion, 709 train)

### Community 83 - "sin_miopen_en_bn"
Cohesion: 0.40
Nodes (3): __init__(), sin_miopen_en_bn(), __init__()

### Community 84 - "tracking/dibujar.py"
Cohesion: 0.60
Nodes (3): color(), main(), pintar()

### Community 86 - "Tarea para GPT (Codex): app para subir videos y ver los analisis — Liga Cerritos"
Cohesion: 0.50
Nodes (3): Que construir (todo en la carpeta `app/`, rama `app`), Reglas, Tarea para GPT (Codex): app para subir videos y ver los analisis — Liga Cerritos

## Knowledge Gaps
- **19 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `leer_cuadros()` connect `leer_cuadros` to `Frente D: tracking de jugadores e identidad (etapa 3)`, `eventos.py`, `refinar.py`, `roles.py`, `comun.py`, `Frente B: equipos y roles`, `futbol-bot: estado del proyecto (30-10-2026)`, `Etapas y archivos (por video, en `cache/<nombre>/`)`, `anotar_noche/base.py`, `puntos/entrenar.py`, `time`, `pelota/dibujar.py`, `tracking/dibujar.py`, `superficie.py`, `comun_tracking.py`, `anotar_auto/base.py`, `Etiquetado de NOCHE (lote_02_noche) - notas y estado para retomar`, `Frente E: pelota`?**
  _High betweenness centrality (0.040) - this node is a cross-community bridge._
- **Should `pandas` be split into smaller, more focused modules?**
  _Cohesion score 0.051893408134642355 - nodes in this community are weakly interconnected._
- **Why does `salir()` connect `comun.py` to `Frente D: tracking de jugadores e identidad (etapa 3)`, `refinar.py`, `roles.py`, `os`, `Frente B: equipos y roles`, `Etapas y archivos (por video, en `cache/<nombre>/`)`, `time`, `puntos/entrenar.py`, `busqueda_inicial`, `comun_tracking.py`, `futbol-bot: estado del proyecto (30-10-2026)`, `Frente E: pelota`?**
  _High betweenness centrality (0.031) - this node is a cross-community bridge._
- **Should `eventos.py` be split into smaller, more focused modules?**
  _Cohesion score 0.06334841628959276 - nodes in this community are weakly interconnected._
- **Why does `cruzo_linea_de_gol()` connect `cruzo_linea_de_gol` to `numpy`, `util.py`?**
  _High betweenness centrality (0.021) - this node is a cross-community bridge._
- **Should `refinar.py` be split into smaller, more focused modules?**
  _Cohesion score 0.07123034227567067 - nodes in this community are weakly interconnected._
- **Should `roles.py` be split into smaller, more focused modules?**
  _Cohesion score 0.06707317073170732 - nodes in this community are weakly interconnected._