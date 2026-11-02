# Tercera pasada: mediciones CPU y calibracion

02-11-2026. Ryzen 5 3600X, Windows, Node 22.17.0, ORT CPU, 2 hilos, sharp=1, inferencia en hilo. Sin GPU.
Un proceso por modelo/resolucion/precision/luz; 3 calentamientos, 20 repeticiones de velocidad y 20 ciclos canalizados.
Recall con 24 imagenes de dia (18 balones) y 45 de noche (34), umbral 0.45; el JSON incluye tambien 0.3.
RSS es el proceso despues de calentar/medir, no el pico de CoreML. La CPU y otros trabajos del PC agregan variacion; no extrapolar al M1.

| Modelo | Entrada | Formato | Inferencia ms dia / noche | RSS MB dia / noche | Balon recall dia / noche | Precision dia / noche |
| --- | ---: | --- | ---: | ---: | --- | --- |
| v3 | 448 | fp32 | 243 / 244.8 | 365 / 356 | 16/18 / 22/34 | 84.2% / 71.0% |
| v3 | 448 | fp16 | 275.2 / 273.6 | 426 / 433 | 16/18 / 22/34 | 84.2% / 71.0% |
| v4_small | 384 | fp32 | 177.2 / 176.1 | 299 / 280 | 14/18 / 12/34 | 93.3% / 63.2% |
| v4_small | 384 | fp16 | 192.3 / 190.8 | 335 / 340 | 14/18 / 12/34 | 93.3% / 63.2% |
| v4_small | 448 | fp32 | 239 / 244.5 | 353 / 357 | 17/18 / 15/34 | 94.4% / 71.4% |
| v4_small | 448 | fp16 | 269.8 / 266.3 | 391 / 430 | 17/18 / 15/34 | 89.5% / 71.4% |
| v4_small | 512 | fp32 | 319.7 / 336 | 387 / 388 | 15/18 / 20/34 | 93.8% / 76.9% |
| v4_small | 512 | fp16 | 361.6 / 362.3 | 497 / 491 | 15/18 / 20/34 | 93.8% / 76.9% |
| v4_nano | 384 | fp32 | 169.2 / 168.7 | 288 / 292 | 14/18 / 12/34 | 93.3% / 66.7% |
| v4_nano | 384 | fp16 | 183.7 / 189.4 | 343 / 329 | 14/18 / 12/34 | 93.3% / 66.7% |
| v4_nano | 448 | fp32 | 235.3 / 243 | 350 / 334 | 16/18 / 14/34 | 94.1% / 66.7% |
| v4_nano | 448 | fp16 | 258.3 / 259.3 | 419 / 419 | 16/18 / 14/34 | 94.1% / 66.7% |
| v4_nano | 512 | fp32 | 308.6 / 313.9 | 396 / 391 | 15/18 / 18/34 | 93.8% / 69.2% |
| v4_nano | 512 | fp16 | 353 / 357.5 | 498 / 490 | 15/18 / 18/34 | 93.8% / 69.2% |

Los 28 JSON `liviano-*.json` conservan p90, preparacion, ciclo, img/s, RSS de sesion y evaluacion completa.
Los 12 ONNX Small/Nano pasan checker, carga e inferencia CPU con entrada/salida fp32 y valores finitos.
`exportaciones-livianos.json` conserva formas, clases, bytes y SHA256 del ONNX y del checkpoint final.

## Recomendacion

Nano 448 fp32 es un candidato inicial para el gimbal DE DIA: igual recall que v3 448 (16/18), menos falsas (1 frente a 3), y algo menos de RSS.
En esta CPU la mejora de velocidad a igual resolucion es pequena, no 2-3 veces. Small 448 acierta una pelota mas de dia: compararlo en el M1 antes de decidir.
384 es mas rapido, pero ambos livianos bajan a 14/18 de dia y 12/34 de noche. 512 cuesta mas y no mejora el recall de dia.
No recomendar Nano 448 de noche: baja respecto a v3 448. Mantener Medium como referencia y comparar v2 en la cancha.
fp16 ocupa menos en disco, pero aqui aumenta tiempo/RSS; usar fp32 en CPU. Medir fp16 con CoreML antes de elegirlo en Mac.
La config general conserva v3; main y el lanzador permiten elegir v4_nano/v4_small. La recomendacion no certifica 20-30 detecciones/s en M1.

## Calibracion separada por partido

Barrido de 54 candidatos SOLO en cuervos_vs_3_leches_0s-1315s__v3; seis finalistas contrastados a 20/25/30 det/s en el mismo partido. Ganador: filtro45.
Se congelaron parametros antes de abrir los datos de validacion de esta corrida. Whisky/IMG ya eran conocidos de la pasada anterior: resultados de regresion, no validacion ciega.
No hay dos partidos completos con pelota refinada en el cache: Cuervos aporta un tiempo (1315 s), Whisky un clip (490 s), IMG otro (41 s).
Pulpos solo tiene 5400 cuadros detectados y no pelota.parquet; Cuervos completo tiene detecciones pero no trayectoria. El inventario queda en el JSON.
Referencia del bot, sin revision humana. Se puntuan solo cuadros con referencia valida dentro de imagen; no se cuenta lo desconocido como acierto.
Zoom simula cobertura geometrica; no mide la perdida de recall del balon chico en angular. Motor: 0.9 anchos/s, rampa 0.12 s, imagen 0.06 s; control 20 Hz.
La fuente es 24 c/s (IMG ~60); los 30 det/s son remuestreo simulado, no 30 observaciones originales independientes.

| Partido | Uso | Duracion s | Cobertura con referencia |
| --- | --- | ---: | ---: |
| cuervos_vs_3_leches_0s-1315s__v3 | calibracion | 1315.0 | 83.1% |
| whisky_vs_union_la_villa_400s-890s | validacion | 490.0 | 70.6% |
| img_1679 | validacion | 41.0 | 74.1% |

Cada celda de la tabla siguiente es el porcentaje de posiciones de referencia fuera de cuadro.
Config es el ajuste conservado en la app; segunda es el ajuste anterior; tercera es el ganador de este barrido.

| Partido | det/s | Latencia motor s | Config | Segunda | Tercera |
| --- | ---: | ---: | ---: | ---: | ---: |
| cuervos (cal.) | 20 | 0.1 | 5.5% | 2.4% | 1.8% |
| cuervos (cal.) | 25 | 0.1 | 5.7% | 2.4% | 2.0% |
| cuervos (cal.) | 30 | 0.1 | 6.0% | 2.3% | 2.1% |
| cuervos (cal.) | 20 | 0.2 | 5.8% | 2.3% | 2.2% |
| cuervos (cal.) | 25 | 0.2 | 6.3% | 2.6% | 1.8% |
| cuervos (cal.) | 30 | 0.2 | 6.6% | 2.4% | 1.9% |
| whisky (val.) | 20 | 0.1 | 12.4% | 7.3% | 7.8% |
| whisky (val.) | 25 | 0.1 | 14.7% | 8.7% | 8.6% |
| whisky (val.) | 30 | 0.1 | 14.8% | 8.0% | 7.6% |
| whisky (val.) | 20 | 0.2 | 13.9% | 8.5% | 8.0% |
| whisky (val.) | 25 | 0.2 | 14.2% | 8.5% | 8.3% |
| whisky (val.) | 30 | 0.2 | 14.6% | 8.3% | 7.2% |
| img_1679 (val.) | 20 | 0.1 | 4.6% | 11.0% | 2.0% |
| img_1679 (val.) | 25 | 0.1 | 12.5% | 19.4% | 19.9% |
| img_1679 (val.) | 30 | 0.1 | 13.0% | 22.1% | 22.3% |
| img_1679 (val.) | 20 | 0.2 | 5.6% | 9.9% | 6.6% |
| img_1679 (val.) | 25 | 0.2 | 12.1% | 10.5% | 4.6% |
| img_1679 (val.) | 30 | 0.2 | 4.9% | 21.6% | 21.6% |

**Meta geometrica <3% en todas las filas de validacion: NO. No se certifica el objetivo en partidos completos ni en hardware.**
No se aplica el ganador a config.json: las regresiones no justifican cambiar el ajuste del usuario. Parametros, candidatos, finalistas y muestras en `calibracion-tercera.json`.

## Pruebas y entrega

94 comprobaciones Node; 4 casos Python (incluido cambio 30/60 junto a ACK/ZOOM); 18 vectores CCAM y 10 pruebas del cronometro del lanzador.
La prueba de integracion con OBS/puente/receptor simulados queda en `tercera-latencia-nano.json`: comprueba elegir modelo, guardar y conservar una sola sesion activa y v1.
Punto 4 agregado: grabacion local 1080p60 HEVC a 18 Mbit/s; 4K opcional apagado, ajuste en la app y formato real visible. USB conserva su limite independiente de 30/60.
Swift modificado y proyecto Xcode corregido (faltaba LocalRecorder en Sources). Chequeo estructural de cinco fuentes pasa; nueve pruebas Swift preparadas para crear_ipa.sh, sin ejecutar aqui (no hay Swift/Xcode).
Sintaxis de seis Swift y del shell revisada con Tree-sitter, sin errores. No comprueba tipos ni APIs del SDK.
Copia al repo iOS pendiente por permiso de escritura fuera del worktree. `apps/iphone-obs/ios/Scripts/sincronizar_ios.ps1` copia ocho archivos y verifica SHA256; diferencias en `ios-sincronizacion.json`. Compilacion GitHub/IPA y pruebas fisicas pendientes.
Guia: `../../PRUEBA_IPHONE.md` (GitHub, zoom, reconexion, 30/60, OBS/termica y grabacion).
ONNX en el worktree `apps/gimbal-director/models/v4_small` y `v4_nano`, fuera de git. La escritura en D:/futbol-bot esta fuera del permiso de esta sesion.
Para copiarlos al destino pedido, ejecutar fuera de esta sesion `apps/gimbal-director/Scripts/entregar_modelos.ps1`; verifica SHA256 despues de copiar.
