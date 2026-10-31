# Etiquetado de NOCHE (lote_02_noche) - notas y estado para retomar

## Estado (2026-10-30): TERMINADO
- `etiquetado/lote_02_noche/` listo para subir a Roboflow (lo sube el usuario; no se subio nada).
  440 imagenes, 4670 cajas, 7 partidos de noche. Ver `lote_02_noche/LEEME.md` (tabla por partido y clase,
  colores a/b, como subir, que revisar).
- Revision a mano: 126 imagenes (18 por partido: las 10 con mas dudas + 8 repartidas) mirando mosaicos
  con cajas numeradas; todas sus correcciones estan en `correcciones_lote.txt` -> `correcciones.json`.
- Quedan 1528 cajas marcadas dudosas (casi todas en las 314 imagenes que no revise a mano).

## Que NO se uso
- IMG_1679.MOV y Whisky vs Union la Villa (evaluacion). Tampoco clips IMG_1689-1698 (podrian ser Whisky).
- Partidos de dia/atardecer (explorados y descartados): Volachos vs Don Hector, TresLeches vs Beibilacticos,
  Beibilactivos vs Union la Villa, Cuervos vs 3 Leches, Pulmone Sucio vs Deportivo Volachos, fecha 1 (Img 16xx).
- Clips crudos de noche (VID_2026*, IMG_1650/1651, IMG_17xx): explorados (`explorar/`), pero no se usaron
  porque son tomas de los mismos partidos editados que si se usaron.
- Paltas vs Pulmone: solo desde 1300 s (2do tiempo, luz artificial). Don Hector vs Pulpos: desde 300 s.
- Cuadros a menos de 4 s de una imagen de lote_01 se saltaron.

## Pasos y scripts (todo en esta carpeta, solo CPU)
1. `explorar.py`: recorre cada video con ffmpeg (1 cuadro cada 2 s, 960x540 en `mini/<video>/`) y mide luz
   del cielo (`explorar/<video>.csv`). Con eso + mosaicos se decidieron los tramos de noche.
2. `elegir.py` + `videos_noche.json`: elige cuadros (>= 8 s entre si, reparto parejo en el tiempo, sin
   borrosos ni casi-iguales, sin repeticiones = sin marcador) -> `seleccion.csv`.
3. `extraer.py`: saca los cuadros elegidos a 1920x1080 -> `cuadros/`.
4. `predecir.py`: detector en CPU con onnxruntime (1.5 s por imagen, 3 pasadas: entera + 2 mitades
   1080x1080) -> `detecciones/<imagen>.csv` (umbral 0.1, sin class_id 9).
5. `armar.py colores`: agrupa colores de camiseta (KMeans 10 grupos) por partido -> `colores/<partido>.jpg/.json`.
   A mano se nombran los grupos en `partidos.json` (jugador_a/b, arbitro, arquero, otro, o "x|y" si mezclado).
6. `armar.py armar`: junta detecciones, clasifica (color + pies en la cancha), filtra balones, aplica
   `correcciones.json` y escribe `lote_02_noche/` + `revision/` (vistas con numeros fijos de
   `numeracion_fija.json`; NO borrar ese archivo o los numeros de las correcciones dejan de calzar).
7. Revision a mano: `mosaico_revision.py mosaicos/r <imagenes>` arma mosaicos; las correcciones se escriben
   en `correcciones_lote.txt` (formato en `corregir.py`: `n=clase`, `n=x`, `n=?motivo`, `+clase:x1,y1,x2,y2`, `ok`)
   y se aplican con `python corregir.py correcciones_lote.txt` y luego `python armar.py armar`.

## Detalles tecnicos importantes
- Lectura de video: `comun_noche.leer_espaciados()` = ffmpeg desde el inicio como `leer_cuadros()` (exacto
  con indice danado, sin cap.set) pero con filtro `select`, ~20x mas rapido. Verificado: mismo cuadro exacto.
- El torch del venv es ROCm y en CPU no tiene MKL: RF-DETR tardaba 35-55 s por imagen. Se exporto el modelo a
  ONNX (`exportar_onnx.py`, en CPU, con CUDA/HIP_VISIBLE_DEVICES=-1) -> `modelo/rfdetr-medium.onnx` y se corre
  con onnxruntime. onnx/onnxruntime/flatbuffers/ml_dtypes se instalaron SOLO en `_trabajo_noche/paquetes`
  (pip --target --no-deps), el venv compartido no se toco. Nunca se uso la GPU.
- La cancha se reconoce por tono (a,b de Lab, rango hacia rosado) con `mascara_cancha()`; el tono de cada
  partido esta en `colores/<partido>_cancha.json`.

## Problemas abiertos / ideas
- Las 314 imagenes no revisadas tienen errores parecidos a los que corregi (arqueros de mas, banca/espectador,
  arbitro celeste). Lo aprendido en la revision que se podria pasar a reglas:
  - Pulpos vs Cuervos: el arquero de Cuervos viste buzo negro (en reglas queda "otro").
  - Muchos suplentes parados en la orilla del fondo (Pulpos vs Cuervos, Don Hector vs Pulpos) quedan como jugador.
  - "el modelo dijo arquero" cerca del arco suele ser un jugador o el arbitro.
- Equipo de varios arqueros sin confirmar (marcados en dudosas.csv).
