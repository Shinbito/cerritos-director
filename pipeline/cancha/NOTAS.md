# Frente C: cancha y homografia

## Archivos

| Archivo | Que es |
|---|---|
| `modelo.py` | Modelo de la cancha (medidas en `PARAMS`, lineas, 36 puntos clave). `python modelo.py` regenera el json |
| `modelo_cancha.json` | Medidas, lineas (polilineas en metros, color blanco/amarillo) y puntos clave numerados |
| `modelo_cancha.png` / `dibujar_modelo.py` | Esquema con los puntos numerados (para anotar) |
| `GUIA_ANOTACION.md` | Guia para el usuario: como anotar ~100 imagenes en Roboflow |
| `ajuste.py` | Deteccion de lineas (mascaras), ajuste ICP de la homografia, flujo optico, chequeos |
| `calibrar.py` | Escribe `cache/<nombre>/cancha.parquet` (+ `cancha_debug.mp4` con `--debug`) |
| `referencia.py` | Herramienta de clicks para marcar un cuadro de referencia (4+ puntos) |
| `referencias/<nombre>.json` | Cuadros de referencia por video. `referencias/vistas.json`: vistas tipicas para re-ubicarse |
| `util.py` | `imagen_a_cancha`, `dentro_cancha`, `en_area`, `lado_banca`, `cruzo_linea_de_gol`, clase `Cancha` |

## Sistema de coordenadas
Metros. `x` a lo largo: 0 = fondo IZQUIERDO visto desde la camara, 28 = fondo derecho.
`y` a lo ancho: 0 = lateral LEJANO, 15 = lateral CERCANO (lado camara). Asi un mapa de calor con y hacia
abajo se ve como el video. `cancha.parquet`: `h0..h8` = H imagen(pixeles del video ORIGINAL, 1920x1080) -> metros,
`calidad` 0..1, `estado` (ref / ajuste / prediccion / reubicado / perdido). Filas sin calibracion tienen NaN.

## Modelo de cancha (lo que se midio)
La cancha es una **multicancha de basquetbol** pintada (rosado), con arcos de baby futbol en los fondos y un
rectangulo amarillo de voleibol. Medidas verificadas rectificando cuadros del video (vista cenital con
la homografia de una llave): llave 4.9 x 5.8 m, semicirculo r=1.8, arco de triple r=6.75 con centro a 1.575 m
del fondo, linea blanca recta a ~4 m del fondo (ancho completo), circulo central r~1.8, arco ~3 m entre postes.
Todo calza con **FIBA 28 x 15 m**, por eso se uso esa medida (las proyecciones del modelo completo calzan con
los laterales y el circulo central en IMG_1679 y en el partido de Whisky, ver abajo).
SUPUESTOS no verificados (parametrizables en `modelo.PARAMS`): largo 28 y ancho 15 exactos, alto del arco 2 m,
voleibol 18 x 9 centrado (las lineas amarillas calzan regular: hay lineas amarillas extra que no estan en el modelo).
**Pregunta abierta para la liga: que linea usan como "area"** (triple, llave o linea de 4 m). `util.en_area` acepta las tres.

## Como correr
```
python pipeline/cancha/referencia.py IMG_1679.MOV 0          # marcar 4+ puntos en un cuadro (opcional)
python pipeline/cancha/calibrar.py IMG_1679.MOV --paso 2 --debug
python pipeline/cancha/calibrar.py "<ruta>\Whisky vs Unión la Villa.mp4" --inicio 1475 --fin 1500 --debug
```
Sin referencia el video queda "perdido" salvo que alguna vista de `vistas.json` calce (o con `--auto`, experimental).
Tiempo: ~0.1-0.15 s por cuadro por pasada (solo CPU, media resolucion, 2 pasadas). IMG_1679 con `--paso 2`: ~5 min.
No usa GPU (por eso no necesita `salir()`). El video se lee UNA vez avanzando con `grab()` (nunca `cap.set`,
regla del CONTRATO) y los cuadros quedan en memoria como JPG (~170 KB c/u a 960x540: 120 s a 12 cuadros/s = 240 MB).
Para tramos largos usar `--paso 2` o mas y cortar en tramos de pocos minutos.
Usa `detecciones.parquet` (si existe) para tapar personas.

## Como funciona el prototipo (sin modelo entrenado)
1. Mascaras: lineas blancas = top-hat de luminosidad + baja saturacion, dentro del casco del cemento rosado,
   solo manchas alargadas. Amarillas = top-hat del canal b (Lab) con tono rojo/naranjo (el amarillo gastado sobre
   rosado sale casi naranjo).
2. Referencia: H de un cuadro marcado a mano + ICP (cada punto del modelo -> pixel de linea mas cercano, RANSAC).
3. Seguimiento: flujo optico (LK) en toda la imagen menos el marcador -> homografia entre cuadros -> H predicha;
   se corrige con ICP solo si mejora el "calce" (fraccion del modelo a < 3 px de una linea) y la H es fisicamente
   posible (`ajuste.sano`: camara no espejada, escala razonable, abajo-centro de la imagen cae cerca de la cancha).
4. Dos pasadas (hacia adelante y hacia atras desde las referencias); por cuadro se queda la de mayor calidad.
5. Si se pierde (corte de edicion), prueba re-ubicarse con vistas conocidas + ICP (acepta solo calce >= 0.6).

## Resultados medidos (revision visual de las proyecciones)
- **Cuadro de referencia + ICP**: bueno. Error residual de lineas 1.5-2.5 px (1920 px de ancho). En metros:
  ~0.1-0.3 m cerca de la camara y hasta ~0.5 m en el lateral lejano (IMG_1679 cuadro 0: los puntos marcados a mano
  quedan a 0.3-0.6 m de su posicion del modelo; parte es error del click). Probado en IMG_1679 cuadro 0 y en
  Whisky s 100, 600, 696 y 1478 (llave + triple + circulo calzan).
- **Seguimiento**: se mantiene bien unos **5-10 s** alrededor de cada referencia (Whisky 1475-1500 s: alineado
  de 1475 a ~1482 s, hacia atras tambien). Con paneos rapidos el flujo optico (cemento con poca textura + desenfoque)
  acumula error y el ICP no alcanza a corregirlo: despues de ~10 s el error llega a **1-3 m** (la llave dibujada
  queda corrida). La "calidad" baja de a poco pero NO detecta bien todos los desvios: no confiar en calidad<0.5.
- **Cortes de edicion / re-ubicacion automatica**: casi no funciona. Con vistas genericas el ICP calza lineas
  equivocadas (la cancha es casi simetrica y tiene muchas lineas paralelas). La busqueda automatica de camara
  (`busqueda_inicial`, `--auto`) encuentra a veces una pose con mejor puntaje que la correcta: NO es confiable.
- **IMG_1679** (1 referencia en el cuadro 0, `--paso 2`, 306 s): `{prediccion 2314, ajuste 134, reubicado 10, ref 2}`,
  calidad media 0.43. Revisado en `cache/img_1679/cancha_debug.mp4`: bien solo los primeros ~2 s; despues se
  desalinea (camara baja y de costado: las lineas se ven muy aplastadas, paneos rapidos de iPhone a 60 fps) y los
  "reubicado" calzan lineas equivocadas. **Hay cuadros malos con calidad 0.6-0.8**, asi que hoy el
  `cancha.parquet` de IMG_1679 NO sirve para estadisticas; para usarlo hay que marcar una referencia cada
  ~2-5 s con `referencia.py` (o esperar el modelo de keypoints).
- **Whisky 1475-1500 s** (1 referencia en 1478 s): `{prediccion 508, ajuste 90}`, bien aprox. 1475-1482 s, despues
  error de 1-3 m.
- **Whisky 600-720 s** (tramo del CONTRATO, referencias en 600 s y 696 s, `--paso 2`, 257 s + 23 s de lectura):
  `{prediccion 1794, perdido 882, ajuste 192, reubicado 8, ref 4}`, H en 69% de los cuadros, pero revisando el video
  debug solo estan bien ~3-5 s alrededor de cada referencia. Fuera de eso muchas H estan colapsadas o corridas.
- Por eso `cancha.parquet` trae la columna **`dist_ref_s`** (segundos a la referencia mas cercana) y
  `util.Cancha(nombre)` por defecto solo entrega H con `dist_ref_s <= 4` (img_1679: 241 de 2460 cuadros;
  whisky 600-720: 290 de 2880). Es una regla conservadora, no una garantia.
- Noche: no probado (no hubo tiempo de buscar un tramo nocturno). Las mascaras dependen del rosado del cemento;
  con luz artificial hay que revisar los umbrales de `zona_cancha`.

Conclusion honesta: el metodo clasico sirve para **tramos cortos con referencia manual** (o para generar
pre-anotaciones), no para un partido completo sin intervencion. Para goles/area hace falta el modelo de keypoints.

## Plan: modelo de keypoints entrenado
1. Usuario anota ~100 imagenes con `GUIA_ANOTACION.md` (36 puntos, 1 clase `cancha`). Export COCO keypoints a
   `dataset/cancha/`.
2. Entrenar un modelo de pose/keypoints (ej. YOLOv8/11-pose de ultralytics, imgsz 960-1280, con ROCm; o un
   HRNet/heatmap simple). Aumentos: brillo/contraste (noche), desenfoque de movimiento, recortes/zoom.
   **Ojo con el volteo horizontal**: si se usa hay que intercambiar izq<->der (flip_idx: 5-20 <-> 21-36, 1-4 se quedan).
3. Por cuadro: puntos con confianza > umbral -> `cv2.findHomography` RANSAC (>= 4 puntos, no colineales) ->
   refinar con `ajuste.refinar` (ICP con las lineas) -> chequeo `ajuste.sano` -> suavizado temporal (filtro sobre
   H o sobre los puntos, y flujo optico para cuadros con < 4 puntos).
4. Ciclo: usar el modelo para pre-anotar 200-300 imagenes mas, el usuario solo corrige.
5. Validacion: 20 imagenes anotadas que no se entrenan; medir error de reproyeccion en metros.

## Problemas abiertos / pedidos a otros frentes
- Confirmar con la liga: linea del area, ancho/alto del arco, medidas reales (huincha).
- Pelota en el aire: la homografia solo vale para puntos del piso; para goles usar la pelota cuando toca el piso
  o combinar con la deteccion del arco (eventos).
- `detecciones.parquet` del partido editado no existia: sin cajas de personas las camisetas blancas/rayadas
  ensucian la mascara de lineas blancas.
