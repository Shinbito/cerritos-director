# Optimizacion del seguimiento para el Mac (M1, 8 GB): estado y traspaso

Escrito por Claude el 01-11-2026 (noche) en el worktree `D:\futbol-bot-vivo` (rama `vivo-mac`), sin commits. Lo continua
otro agente (Codex). Mac de la cancha: **Apple Silicon M1 (2020), GPU de 8 nucleos, Neural Engine de 16, 8 GB de RAM**
compartidos con OBS, 3 receptores de camara, ffmpeg del VAR y la app. `onnxruntime-node 1.31.1` solo trae binario
**darwin/arm64** (en un Mac Intel no cargaria): el M1 sirve.

## 1. Causa probable de las ~10 detecciones/s en el Mac
`main.mjs` y `prueba_gimbal.mjs` creaban la sesion con `executionProviders:['coreml','cpu']`, o sea `coreMlFlags = 0`
= formato **NeuralNetwork** de CoreML. Ese formato NO soporta `LayerNormalization` (52 nodos en el modelo) ni `Erf`
(12): en cada bloque del ViT el grafo salta CoreML -> CPU -> CoreML. Con **MLProgram** (`coreMlFlags` 0x010) esos
operadores si van a CoreML. En onnxruntime-node las opciones de CoreML SOLO se pasan por `coreMlFlags`
(no hay `ModelFormat`/`MLComputeUnits` por texto): ver `COREML` y `VARIANTES` en `live/detector.mjs`.
- `coreml` = MLProgram | forma fija (0x018), unidades = todas (GPU + Neural Engine). **Por defecto en Mac.**
- `coreml-gpu` = + CPU_Y_GPU (sin ANE), `coreml-ane` = solo equipos con ANE, `coreml-nn` = como estaba (para comparar).

Ademas, el exportador nuevo deja el grafo a medida de CoreML (ver 3). Quedan fuera de CoreML solo `TopK`,
2 `Expand` y 2 `GatherElements` (seleccion de las 300 consultas): una isla chica en CPU entre dos trozos de CoreML.
**Falta confirmarlo en el M1** (punto 6).

## 2. Hecho y probado (en Windows)
| Archivo | Que hace | Probado |
|---|---|---|
| `Scripts/exportar_onnx.py` | Exporta RF-DETR Medium a ONNX con forma fija 1x3xHxW (multiplos de 32: 320/384/416/448/512/576 o `352x640`), plegado de constantes de ORT nivel basico (1654 -> ~950 nodos, sin ops com.microsoft), `Gather` de indice fijo -> `Slice+Squeeze`, version `-fp16` (entrada/salida fp32) y `clases.json`. Exporta en CPU (~30 s por tamano). | Si: v3 (320, 384, 448, 512, 576, 352x640) y v2 (384, 448, 512, 576) en `D:\futbol-bot\apps\gimbal-director\models\<v>\`. v4 quedo a medias (solo `clases.json`): volver a correr. |
| `live/detector.mjs` | Detector compartido: sesion (CoreML MLProgram / DirectML / CPU con respaldo), resolucion leida del ONNX, clases **por nombre** desde `clases.json`, preprocesado en un paso de sharp (bordes negros si la imagen es vertical, sin recomprimir JPEG) + LUT sobre buffers reutilizados, `cicloCanalizado` (captura/prepara la siguiente imagen mientras infiere). | Si (bench). |
| `live/bench.mjs` | `node bench.mjs --modelo v3 --resolucion 384,448,512 [--fp16] [--proveedor todos] [--imagenes carpeta_coco] [--log] [--json f]`: ms de preparacion, inferencia (mediana/p90), ciclo canalizado, img/s, proveedor usado, **RSS** del proceso y de la sesion, y si la carpeta trae `_annotations.coco.json`: recall/precision de balon a 0.3 y 0.45 y recall de personas. Sin `--imagenes` usa una imagen sintetica (para el Mac basta). | Si |
| `live/prediccion.mjs` | `SeguidorPredictivo` (misma interfaz que `Seguidor`: `observe/step/target/c`, mas `registrar(pan,tilt,t)`): Kalman pos+vel por eje en coordenadas "mundo" = imagen + giro del gimbal simulado con las ordenes **realmente enviadas** (retraso `latencia`, rampa `tauGimbal`, velocidad `campoPan/campoTilt`); apunta a la posicion en `ahora + latencia` + feedforward de la velocidad; gating de Mahalanobis; re-enganche tras `robarTras`; sigue prediciendo (con friccion) hasta `perdidaMax`; mezcla suave pelota <-> centro (mediana de pies) de jugadores; limites `maxSpeed` y `maxAccel`. `crearSeguidor(cfg)`: `"prediccion": false` vuelve al viejo. | Si (10 pruebas nuevas) |
| `live/simulacion_gimbal.mjs` | Simulador del lazo (gimbal con retraso/rampa, detector a N/s con retraso) + `node simulacion_gimbal.mjs [cache] --fps 5,10,15,25 --latencia 0.1,0.2` con detecciones reales de `cache/img_1679`. | Si |
| `live/fuente_mjpeg.mjs` | Lee `http://127.0.0.1:8090/stream.mjpg` continuo y guarda solo el ultimo cuadro (`{jpeg,t,epoch,n}`), descarta los intermedios sin copiarlos, reconecta; `siguiente(n)` espera un cuadro nuevo. | Si, con receptor falso (43/43 cuadros validos) |
| `live/publicar.mjs` | `/detecciones` (ultimo JSON) y `/detecciones/stream` (SSE) para que la vista dibuje encima del video. | Sintaxis; falta probar con la vista |
| `live/prueba_gimbal.mjs` | Ya usa `detector.mjs` + `cicloCanalizado` + `FuenteMJPEG` (respaldo `/foto.jpg`) + `SeguidorPredictivo` + `registrar` de la orden real (0 si el puente esta apagado) + publica detecciones + imprime cada 5 s `latencia_cuadro_a_orden_ms`. HTML sin tocar. Nuevos argumentos `--resolucion`, `--fp16`, `--proveedor`. | `node --check`; **no se corrio contra un receptor real** |
| `live/tests.mjs` | 31 pruebas (`npm test`), 10 nuevas: recta, rebote, oclusion 0,5 s, detecciones falsas, paso suave a jugadores, limite de aceleracion, descuento del giro propio, sin puente, zona muerta. | Pasan |

**Bug encontrado (importante):** en v2/v3 las salidas del modelo son `arbitro 0, arquero_a 1, arquero_b 2, balon 3,
banca 4, espectador 5, jugador_a 6, jugador_b 7` (comprobado: los indices 6 y 7 son los que se activan en jugadores).
El codigo viejo usaba personas `[1,2,7,8]`: **ignoraba a jugador_a**. `detector.mjs` lee `clases.json` y lo corrige;
`main.mjs` todavia tiene los indices fijos (ver 4.2). En v4 el balon es el indice 2.

## 3. Numeros medidos (este PC: Ryzen 5 3600X + GPU AMD con DirectML)
OJO: medido con la GPU ocupada por `analizar.py __v3_rapido` (PID 35164, hasta ~02:30 del 02-11) y la CPU ocupada por
las exportaciones: los ms son pesimistas y ruidosos. Repetir con el PC libre (comandos en 5).

| Modelo | Proveedor | ms inferencia (med) | ms preparar | img/s canalizado | RSS sesion | Balon dia @0.45 recall / precision | Balon noche @0.45 |
|---|---|---|---|---|---|---|---|
| v3 576 original (`rfdetr-medium.onnx`) | DML | 55 | 19 | 13.5 | - | 0.94 (17/18) / 0.85 | - |
| v3 320 | DML | 13-25 | 16-36 | 18-26 | ~280 MB | 0.72 / 0.93 | 0.47 / 0.67 |
| v3 576 original | CPU | 300-400 (medicion del 01-11) | | | | | |

- 320 pierde mucho balon (dia 0.94 -> 0.72; noche 0.47): **no usar 320**. Faltan 384/416/448/512 (corrida cortada, ver 5).
- Conjunto de evaluacion chico: `dataset_eval_v4/dia/test` 24 imagenes (18 balones) y `noche/test` 45 (34 balones).
- **Preparar la imagen cuesta tanto como inferir** con la CPU ocupada: sharp con `concurrency` por defecto (12 hilos)
  tardo 35 ms; con `sharp.concurrency(1)` 13 ms (decodificar 1920x1080 ya son ~13 ms). Ver 4.4.
- Memoria: una sesion Medium fp32 ~280 MB de RSS en Windows (archivo de 120 MB; fp16 60 MB). En el M1 CoreML ademas
  compila el modelo; medir con el bench. **Dos procesos (gimbal + director) = dos sesiones: evitarlo** (4.1).

**Prediccion** (simulador, gimbal real 0.9 anchos/s, retraso 0.1-0.2 s, detecciones reales de IMG_1679, camara del
gimbal = ventana de 45 % del cuadro; error = distancia pelota-centro en fraccion del ancho):

| det/s | latencia | viejo: error medio / fuera de cuadro | prediccion: error medio / fuera de cuadro |
|---|---|---|---|
| 5 | 0.1 s | 29.6 % / 15.9 % | 27.5 % / 14.8 % |
| 10 | 0.1 s | 39.8 % / 28.8 % | **25.2 % / 9.8 %** |
| 10 | 0.2 s | 35.0 % / 20.9 % | **26.5 % / 9.8 %** |
| 15 | 0.2 s | 30.6 % / 26.1 % | **22.9 % / 6.6 %** |
| 25 | 0.2 s | 28.7 % / 19.6 % | **24.6 % / 9.8 %** |

Con detecciones perfectas el piso es ~21 % (la pelota sale de la ventana y pasa a jugadores). Sinteticos (10 det/s,
150 ms): pelota recta 0.6 anchos/s 24.5 % -> 5.9 %; oclusion 0,5 s 21.7 % -> 5.4 %; con 60 % de imagenes con balon falso
20 % -> 3.3 %; en un rebote invierte el giro 0,2 s antes. Parametros ajustados con un barrido en el clip (un solo clip
de 41 s: tomar como orientacion). Con calibracion equivocada (campo 0.6 en vez de 0.9, latencia -0.1 s) sigue mejor que
el viejo a 10 det/s.

## 4. Falta, en orden de prioridad (instrucciones para el siguiente agente)
1. **Una sola sesion ONNX en el Mac (8 GB).** Correr solo un proceso con modelo: `main.mjs` ya tiene la camara del
   gimbal (`"gimbal": true`) y el `Seguidor`; no correr `prueba_gimbal.mjs` a la vez (si la UI fusionada de la otra
   rama sigue usando ambos, hacer que el panel del gimbal lea `/detecciones` y `/estado` del director en vez de cargar
   otro modelo). El director usa las detecciones de la camara del gimbal para su puntaje (ya pasa en `procesar`).
2. **Migrar `main.mjs` a `detector.mjs`** (quitar `a169`, `detect`, `PROVEEDORES`, `CLASES` fijos): 
   `const det=await crearDetector({ruta:rutaModelo(here,{modelo,resolucion:cfg.resolucion,fp16:cfg.fp16,porDefecto:cfg.model}),proveedor:cfg.proveedor,clases:cfg.clases})`
   y en `procesar` usar `await det.detectar(f.image)` (devuelve `balls`/`players` con `x,y,conf,box`, igual que antes).
   `seguidor=crearSeguidor(cfg)`; en `procesar`: `seguidor.observe(ball,detections.players,f.time,detections.balls)`;
   en `gimbalLoop`: despues de `sendTarget` llamar `seguidor.registrar?.(bridgeReady?r.pan:0,bridgeReady?r.tilt:0,now())`.
3. **Entrada MJPEG en `main.mjs`** (el retraso/trabado viene de `GetSourceScreenshot`): para camaras con `"url"` crear
   `new FuenteMJPEG(c.url)` una vez y en `captura(c)` usar `const f=await c.fuente.siguiente(c.visto,1500);c.visto=f.n;`
   (`image:f.jpeg, time:f.t`); dejar `GetSourceScreenshot` solo si no hay `url`. Quitar el sha256 por cuadro (con MJPEG
   `n` dice si es nuevo). Prioridad al gimbal: en `inferenceLoop` procesar una camara fija solo si su ultima deteccion
   tiene mas de `0.6*maxAge` s; si no, gimbal (objetivo: gimbal 25-30 det/s, fijas ~2-3 det/s c/u). Prefetch: lanzar la
   captura+`det.preparar` del siguiente cuadro del gimbal mientras infiere (como `cicloCanalizado`). Publicar con
   `Publicador` (`publicar.mjs`) por camara y atender `/detecciones` en el servidor del director.
4. **Preparacion mas barata:** `sharp.concurrency(2)` al crear el detector (medir 1/2/4 en el M1); pedirle al receptor
   cuadros de 960x540 para deteccion o decodificar con reduccion (JPEG shrink-on-load): 1080p cuesta ~13 ms solo en
   decodificar. Medir `ms_prep` con el bench.
5. **Terminar los bench** (cuando la GPU este libre): 
   `bash` de `C:\Users\Shinbo\AppData\Local\Temp\bench\run_v3.sh` (resultados en `...\Temp\bench\v3.log` y `*.json`) o a mano:
   `node bench.mjs --modelo v3 --resolucion 384,416,448,512,576 [--fp16] --proveedor dml --imagenes D:/futbol-bot/dataset_eval_v4/dia/test`
   y lo mismo con `noche/test` y `--modelo v2`. Exportar 416 (`exportar_onnx.py v3 416`) y v4 (`exportar_onnx.py v4 384 448 512 576`;
   comprobar que `clases.json` de v4 sea `arbitro, arquero, balon, banca, espectador, jugador`). Elegir la resolucion
   mas chica con recall de balon >= ~0.9 de dia (esperable 448 o 512). 432 no se puede (no es multiplo de 32).
6. **Probar en el M1** (seccion 5). Si MLProgram no llega a ~30-40 ms, mirar el reparto con `--log`.
7. **Calibrar el gimbal** (`config.json` -> `"prediccion": {"campoPan":..,"campoTilt":..,"latencia":..}`): con la
   pelota quieta, mantener la flecha a 50 % 1 s y ver cuanto se movio en la imagen: `campoPan = desplazamiento / 0.5`
   (fraccion del ancho por segundo a pan=1). `latencia`: tiempo desde apretar hasta que la imagen empieza a moverse.
   Si oscila: bajar `respuesta` (3) o `maxAccel` (6). Si llega tarde: subir `latencia`.
8. **Modelo mas chico** (sin entrenar todavia; GPU ocupada): RF-DETR **Nano** (~30 M param., 384) o **Small** (512)
   afinados con `dataset_v4` (`entrenar.py` con `RFDETRNano/RFDETRSmall`). Segun las tablas de Roboflow, Nano corre
   ~2-3 veces mas rapido que Medium y Small ~1.5-2 veces, con 3-6 puntos menos de mAP en COCO; en memoria Nano ~1/3.
   Exportarlo con el mismo script (cambiar `RFDETRMedium` por la variante). Recomendado si en el M1 el Medium a 448 no
   baja de ~35 ms o si la memoria no alcanza.
9. `live/FORMATO_DETECCIONES.md`: escrito (v1); acordarlo con la vista de la otra rama. La vista (otra rama)
   dibuja el ultimo paquete sobre el MJPEG; `edad_ms` dice cuanto atrasado va.
10. Formato que publica `publicar.mjs` (v1): `{v:1, camara, n, t_cuadro (ms epoch al llegar el cuadro), edad_ms,
    ms_inferencia, balones:[[x1,y1,x2,y2,conf]...], personas:[[...]], objetivo:{x,y,tipo}|null, gimbal:{pan,tilt}|null}`,
    coordenadas en fraccion 0-1 de la imagen original (3 decimales).
11. Latencia punta a punta antes/despues: `prueba_gimbal.mjs` imprime `latencia_cuadro_a_orden_ms` (cuadro recibido ->
    primera orden con esa deteccion). Medir con `/foto.jpg` (antes: cambiar `capturar` a solo fetch) y con MJPEG
    (ahora), y en `main.mjs` con `GetSourceScreenshot` vs MJPEG. No se alcanzo a medir.

## 5. Probar en el Mac (M1), paso a paso
1. Copiar los modelos (fuera de git) a `apps/gimbal-director/models/v3/` y `v2/`: `rfdetr-medium-448.onnx`,
   `-448-fp16.onnx`, `-512*.onnx`, `-384*.onnx` y **`clases.json`** (o definir `CERRITOS_MODELOS=/ruta/models`).
2. `cd apps/gimbal-director/live && npm install && npm test` (31 correctas).
3. Velocidad y proveedor: `node bench.mjs --modelo v3 --resolucion 384,448,512 --proveedor todos --rep 30`
   y `node bench.mjs --modelo v3 --resolucion 448 --fp16 --proveedor coreml,coreml-gpu`.
   Una fila por modelo/proveedor: `ms_inferencia`, `imagenes_por_s`, `rss_mb`, `rss_sesion_mb`. La primera carga con
   CoreML puede tardar 10-60 s (compila).
4. Reparto de nodos: `node bench.mjs --modelo v3 --resolucion 448 --proveedor coreml --rep 5 --log 2>&1 | grep -i -E "partitions|supported"`
   (esperado: casi todos los nodos en CoreML y 2-3 particiones; con `coreml-nn` muchas mas).
5. Que esperar (estimacion, no medido): `coreml-nn` (lo de antes) ~80-100 ms; `coreml` MLProgram a 448 ~25-45 ms en el
   M1; fp16 parecido en ANE (ya calcula en fp16). Si `coreml` < `coreml-gpu`, el Neural Engine esta ayudando.
6. En vivo: `node prueba_gimbal.mjs --modelo v3 --resolucion 448 --fp16` y mirar la linea cada 5 s:
   `detecciones_por_s` (meta 25-30), `latencia_cuadro_a_orden_ms`, `fps_receptor`. Con el gimbal: calibrar (4.7).
7. Memoria: Monitor de Actividad con OBS + 3 receptores + VAR + un solo proceso con modelo; si hay presion de memoria
   (amarillo/rojo), pasar a fp16 y/o 384, o al modelo Nano (4.8).

## 6. Pendiente / dudas
- `main.mjs` sin migrar (4.2, 4.3): hoy sigue con el detector viejo (indices fijos con el bug de jugador_a).
- `config.json` no tiene `resolucion/fp16/proveedor/prediccion`: agregar p. ej. `"resolucion": 448, "fp16": true`.
- `node_modules` del worktree es un enlace (junction) a `D:\futbol-bot\apps\gimbal-director\live\node_modules`
  (ignorado por git).
- Los finales de linea de los archivos existentes se dejaron en CRLF; los nuevos en LF.


## 7. Hecho por GPT (02-11-2026, rama vivo-mac, sin commits)

Esta seccion actualiza los pendientes del traspaso. Implementacion y mediciones en Windows terminadas; la validacion
fisica en el M1 y la calibracion del gimbal siguen requiriendo ese equipo. No se entreno Nano/Small: primero hay que
medir Medium en el M1. No se uso la GPU ni se modificaron `pipeline/` o `apps/lanzador/`.

### Director con un solo modelo
- `live/main.mjs`: usa `crearDetector` y `await crearSeguidor`. Una sola sesion para todas las camaras, con la del
  gimbal prioritaria. Las fijas se actualizan cuando su deteccion tiene al menos `0.6 * director.maxAge` segundos;
  se intercala el gimbal entre fijas atrasadas. No hace falta ejecutar `prueba_gimbal.mjs`.
- `live/flujo_live.mjs`: seleccion de camara, descarte de cuadros repetidos/vencidos, preparacion del siguiente cuadro
  durante la inferencia, y latencia de la primera orden que usa cada deteccion. Cada receptor captura por separado:
  si uno se desconecta, los demas siguen funcionando.
- `live/detector.mjs`, `sesion_hilo.mjs`, `inferencia_worker.mjs`: la unica sesion ONNX vive en un hilo de trabajo.
  Hallazgo: el binding nativo de `onnxruntime-node` llama `run()` de forma bloqueante dentro de `setImmediate`;
  una promesa sola NO libera el control del gimbal. El hilo evita bloquear captura, SSE y ordenes a 20 Hz.
  No hay segunda sesion en el hilo principal. Se copia un tensor por mensaje (~2.3 MB a 448); se reutilizan dos
  buffers de preparacion. No se usa SharedArrayBuffer, que el binding no acepta en este entorno.
- Clases por nombre: v2/v3 `personas=[1,2,6,7]`, v4 `balon=[2]`, `personas=[1,5]`. Sin `clases.json` se exige un
  override explicito; se elimino el respaldo incorrecto `[1,2,7,8]`.
- `live/fuente_mjpeg.mjs`: `/stream.mjpg`, ultimo cuadro solamente, contador y hora de llegada; reconexion y cierre
  de esperas pendientes. Sin hash por cuadro MJPEG. OBS solo para camaras sin `url`; el hash queda en ese respaldo.
- `live/publicar.mjs`: JSON y SSE v1, con filtro opcional `?camara=central`, ultimo paquete al conectar y limite
  de cola para clientes lentos. Ver `FORMATO_DETECCIONES.md`. `/estado` agrega gimbal, latencia y ritmo por camara.
- `live/config.json`: central en 8090, izquierda en 8091, derecha en 8092; entrada OBS de respaldo a 960 de ancho;
  v3 a 448 fp32, `concurrenciaSharp=1`, prediccion activa. Los puertos son configurables. `proveedor` omitido usa
  CoreML MLProgram en Mac y DirectML en Windows; para pruebas CPU usar `--proveedor cpu`.
- Sharp usa un hilo por defecto; `bench.mjs --sharp 1|2|4` permite medir otras opciones en el Mac. El receptor actual
  no ofrece reduccion por parametro HTTP: no se agrego una URL ficticia para pedir 960x540. MJPEG conserva su resolucion.
- `prueba_gimbal.mjs`: corregido el `await` al crear/reiniciar el seguidor; sigue disponible como prueba aislada.

### Exportaciones y evaluacion
`Scripts/exportar_onnx.py` escribe en `apps/gimbal-director/models` del worktree (o `CERRITOS_MODELOS`), usa CPU y
2 hilos. Exportados v2/v3 416 y v4 384/416/448/512/576, todos fp32 y fp16. Cada fp32 tiene 950 nodos, 4 Gather
cambiados a Slice, sin dominios extra; fuera de CoreML quedan TopK (1), Expand (2) y GatherElements (2).
El conversor fp16 dejaba Cast de entrada fuera de orden: ahora se ordena el grafo y se valida con `onnx.checker`.
Se copiaron tambien los v2/v3 384/448/512 existentes al worktree para llevar un paquete completo al Mac, reparando
el orden de sus fp16. Los ONNX estan ignorados por git; `clases.json` va junto a cada version. Detalle en
`live/bench-resultados/exportaciones.json`. v4 448 fp16 cargo e infirio en CPU (smoke de 3 repeticiones).

Evaluacion completa de las 24 imagenes de dia (18 balones) y 45 de noche (34 balones), a umbral 0.45. Acierto:
centro a distancia <= max(un tamano de balon, 1 % del ancho), mismo criterio del bench del traspaso. Los JSON incluyen
ademas umbral 0.3, falsos positivos y recall de personas. Son conjuntos chicos; estos resultados no son mAP.

| Modelo / lado | Dia recall / precision | Noche recall / precision |
|---|---|---|
| v2 384 | 0.778 / 0.875 | 0.382 / 0.650 |
| v2 416 | 0.778 / 0.778 | 0.471 / 0.615 |
| v2 448 | 0.778 / 0.778 | 0.588 / 0.690 |
| v2 512 | 0.889 / 0.842 | 0.647 / 0.759 |
| v3 384 | 0.778 / 0.875 | 0.529 / 0.621 |
| v3 416 | 0.833 / 0.833 | 0.588 / 0.625 |
| v3 448 | 0.889 / 0.842 | 0.647 / 0.710 |
| v3 512 | 0.889 / 0.842 | 0.706 / 0.706 |
| v4 384 | 0.778 / 0.933 | 0.353 / 0.571 |
| v4 416 | 0.833 / 0.833 | 0.441 / 0.652 |
| v4 448 | 0.889 / 0.889 | 0.441 / 0.625 |
| v4 512 | 0.778 / 0.933 | 0.500 / 0.654 |

448 queda como compromiso provisional: v3 acierta 16/18 de dia, igual que 512, y 22/34 de noche (512: 24/34).
**Ninguna resolucion 384-512 medida llega a recall >= 0.90 de dia a umbral 0.45.** No se afirma cumplir ese limite.
A umbral 0.3, v3 416/448 llega a 17/18, pero el contrato de la vista sigue en 0.45; no se bajo el umbral a escondidas.
v4 448 mejora precision de dia, pero empeora el recall nocturno (15/34); no se cambia el modelo predeterminado a v4.
La evaluacion especifica de balon no respalda elegir v2 por ser de noche: aqui v3 obtiene mas recall.

Velocidad en Ryzen 5 3600X, proveedor CPU, 2 hilos, sharp=1, fp32, 5 repeticiones tras 3 calentamientos:

| v3 / lado | Inferencia dia / noche (ms) | Preparacion dia / noche (ms) | Ciclo dia (ms) | RSS total / sesion dia (MB) |
|---|---|---|---|---|
| 384 | 218.8 / 205.2 | 14.2 / 13.7 | 213 | 310 / 230 |
| 416 | 231.2 / 231.4 | 14.2 / 17.3 | 243.9 | 332 / 226 |
| 448 | 263.3 / 280.8 | 12.5 / 12.2 | 279.9 | 364 / 250 |
| 512 | 345.5 / 420.4 | 13.9 / 14.7 | 362 | 406 / 307 |

Son ms de CPU Windows, no de DirectML ni del M1. Habia procesos Python de Claude activos y parte de las corridas
coincidio con exportaciones: medidas pesimistas/ruidosas. No se ocupo la GPU para no interferir. RSS de varias sesiones
secuenciales puede retener memoria; para comparar memoria limpia correr una resolucion por proceso.
Datos completos: `v3-*-hilo-cpu.json`, `v4-*-hilo-cpu.json`, `v2-*-cpu.json` y `v2-416-*-cpu.json` en `live/bench-resultados/`.

### Latencia y pruebas
`bench_latencia.mjs` ejecuta el director completo con ONNX real CPU y tres camaras, OBS y puente TCP simulados,
en puertos libres. Usa imagen sintetica 960x540, MJPEG a 30 cuadros/s, sin retraso artificial en OBS y ordenes cero
(no hay pelota). Mide cuadro recibido -> primera orden recibida en el puente despues de la deteccion SSE; incluye
transporte local del ensayo. El director mide ademas internamente el momento de escribir la orden (puede diferir
algunos ms). No mide sensor, USB/Bluetooth ni movimiento fisico, y no es una comparacion con el main antiguo completo.

| Entrada / inferencia | Mediana cuadro -> orden (ms) | p90 (ms) | Muestras | Ordenes/s |
|---|---|---|---|---|
| obs / sin hilo | 606 | 707 | 24 | 8.8 |
| mjpeg / sin hilo | 449 | 505 | 22 | 8.4 |
| obs / hilo | 362 | 489 | 25 | 20 |
| mjpeg / hilo | 299 | 394 | 21 | 20 |

v3 384, CPU con 2 hilos, corridas de 10 s por entrada. La comparacion final de transporte con hilo baja de 362 a
299 ms (OBS -> MJPEG); el cambio completo del ensayo pasa de 606 ms / 8.8 ordenes/s (OBS sin hilo) a 299 ms /
20 ordenes/s (MJPEG con hilo). Son corridas separadas con carga variable, no una garantia para el M1. Archivos:
`latencia-final-sin-hilo.json` y `latencia-final-hilo.json`. Los JSON anteriores se conservan como corridas exploratorias.

Comandos para reproducir el ensayo sin dispositivos (desde live):
```sh
node bench_latencia.mjs --modelo v3 --resolucion 384 --duracion 10 --sin-hilo --json bench-resultados/antes.json
node bench_latencia.mjs --modelo v3 --resolucion 384 --duracion 10 --json bench-resultados/despues.json
```
`--imagen /ruta/cuadro.jpg` permite usar una imagen real y `--retardo-obs 100` agregar un retraso simulado conocido.
El ensayo no se conecta al OBS ni al puente reales y libera sus servidores y la sesion al terminar.

Verificacion final: `cd apps/gimbal-director/live && npm test`: **59 comprobaciones correctas** (31 previas + 28
nuevas). Cubren clases v3/v4, inferencia ONNX real minima en CPU dentro del hilo, preparado de imagen vertical,
lectura de jugador_a y pies, prioridad y frescura, una sola inferencia activa con preparacion solapada, latencia,
MJPEG fragmentado/reconexion/cierre, JSON/SSE por camara y contrato v1. `node --check` en los modulos modificados y
`git -c core.whitespace=cr-at-eol diff --check -- apps/gimbal-director` sin errores.

### Probar en el M1, paso a paso (pendiente fisico)
1. Copiar esta carpeta `apps/gimbal-director/` con `models/v2`, `models/v3` y `models/v4` (los ONNX no viajan por git).
   En el worktree hay 26 modelos validados con `onnx.checker`: v2/v3 384/416/448/512 y v4 ademas 576, fp32/fp16.
   Alternativa: copiar `models` aparte y definir `export CERRITOS_MODELOS=/ruta/models`. No copiar node_modules de Windows.
2. Instalar Node 22 o superior ARM64; comprobar `node -p process.arch` -> `arm64`. Desde `live`: `npm ci && npm test`.
   Revisar los nombres de escenas/fuentes en `config.json` contra OBS y los puertos de los receptores. Central/gimbal
   queda en 8090 en este ejemplo. Con una sola camara, dejar solo su entrada; con dos, quitar la que no existe.
3. Medir proveedor, resolucion y memoria, sin el director ejecutandose:
   ```sh
   node bench.mjs --modelo v3 --resolucion 384,416,448,512 --proveedor todos --rep 30
   node bench.mjs --modelo v3 --resolucion 448 --fp16 --proveedor coreml,coreml-gpu --rep 30
   for h in 1 2 4; do node bench.mjs --modelo v3 --resolucion 448 --proveedor coreml --sharp "$h" --rep 30; done
   node bench.mjs --modelo v3 --resolucion 448 --proveedor coreml --log --rep 5
   ```
   Guardar `ms_prep`, `ms_inferencia`, `ms_ciclo_canalizado`, `rss_mb` y `rss_sesion_mb`. CoreML puede compilar al primer
   uso; comprobar en el log el reparto real. El estado del ANE y el rendimiento de MLProgram en el M1 no se midieron aqui.
4. Iniciar receptores MJPEG y OBS. Ejecutar solo el director, primero sin enviar ordenes:
   ```sh
   node main.mjs --modelo v3 --resolucion 448 --proveedor coreml
   ```
   Abrir `http://127.0.0.1:8096/estado`, `/detecciones?camara=central` y `/detecciones/stream?camara=central`.
   Comprobar cajas sobre el MJPEG en la vista de la otra rama. No ejecutar `prueba_gimbal.mjs` junto a este proceso.
   La vista puede leer aqui el gimbal y las detecciones sin cargar otro modelo.
5. Cerrar ese proceso y arrancar con el puente TOKQI listo:
   ```sh
   node main.mjs --modelo v3 --resolucion 448 --proveedor coreml --gimbal
   ```
   Mantiene solo observacion de cortes; `--auto` activa los cortes de OBS. Mirar cada 2 s
   `detecciones_por_camara`, `latencia_cuadro_a_orden_ms`, `latencia_orden.n/p90_ms`. Sin puente, latencia queda `null`
   y se registran ordenes cero en el predictor. Desconectar una fija: el gimbal debe seguir y esa fija recuperar al volver.
6. Comparar entrada real OBS/MJPEG: copiar config a `config.obs.json` y quitar `url` de las camaras; ejecutar primero
   `node main.mjs --config config.obs.json --modelo v3 --resolucion 448 --proveedor coreml --gimbal` y despues la
   configuracion MJPEG, nunca juntas. Registrar mediana/p90 durante al menos 30 s por entrada con el mismo movimiento.
   Esto completa la medicion fisica pendiente; las cifras de Windows de arriba no la reemplazan.
7. Calibrar `prediccion.campoPan/campoTilt/latencia` con una referencia quieta y los mandos de TOKQI: giro al 50 %
   por 1 s; `campoPan = desplazamiento_horizontal_en_fraccion / 0.5` (lo mismo en vertical). Medir cuanto tarda en
   empezar a moverse la imagen para `latencia`. Si oscila, bajar `respuesta` o `maxAccel`. No hay valores fisicos nuevos medidos.
8. Con OBS, tres receptores y VAR activos, revisar presion de memoria y giro a 20 Hz. Si Medium a 448 no baja de
   ~35 ms o la memoria no alcanza, comparar fp16/384 y luego evaluar entrenar Nano/Small con Claude local. 384 pierde
   recall de balon: decidir con las tablas, no solo con imagenes/s. No se entreno un modelo nuevo en esta tarea.

### Archivos y limites de la entrega
Cambios nuevos sobre el traspaso: `main.mjs`, `config.json`, `detector.mjs`, `fuente_mjpeg.mjs`, `publicar.mjs`,
`bench.mjs`, `prueba_gimbal.mjs` (await), `run-tests.mjs`, `FORMATO_DETECCIONES.md`, `Scripts/exportar_onnx.py`;
nuevos `flujo_live.mjs`, `sesion_hilo.mjs`, `inferencia_worker.mjs`, `tests_vivo.mjs`, `bench_latencia.mjs` y resultados JSON.
Se actualizan ademas `NOTAS.md`, `BITACORA.md`, `tareas/ENTREGA_GPT_VIVO.md` y el mapa Graphify (2787 nodos en la primera
actualizacion; sin gasto de API). Graphify advierte extraccion parcial en dos archivos previos de vendor/C++, ajenos a esta tarea.

El entorno nego borrar la carpeta temporal vacia `models/v3/exp_onnx_9cac9xgd` creada por un intento fallido con
`tempfile.mkdtemp` (ACL restringida). La revision automatica bloqueo su eliminacion por politica; se deja identificada,
sin contenido util y sin uso en la ejecucion. El exportador ya usa mkdir normal y las exportaciones finales estan validadas.
No se hicieron commits. Faltan mediciones reales de CoreML/ANE, memoria completa en el M1, vista de la otra rama y
calibracion del gimbal fisico; requieren el hardware que no esta accesible desde este Windows.
