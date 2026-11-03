# Prueba del gimbal automático con un video pregrabado

Pregunta: si la app automática del gimbal hubiera grabado el mismo partido, ¿se habría movido como el camarógrafo?
Se probó con dos partidos de la liga (Cuervos vs 3 Leches, 0–1315 s; Whisky vs Unión la Villa, 400–890 s).
Todo corre en CPU. No hace falta GPU, gimbal ni iPhone.

## Cómo correrlo (un comando)

```
cd apps/gimbal-director/live
node prueba_video/correr.mjs --cache D:/futbol-bot/cache/cuervos_vs_3_leches_0s-1315s__v3
```

- Necesita un cache del pipeline (`meta.json` con la ruta del video, `detecciones.parquet`, `pelota.parquet`), el video
  original, Python con opencv/pandas/pyarrow (por defecto `D:/futbol-bot/venv/Scripts/python.exe`; se cambia con
  `--python` o con `PYTHON`) y `ffmpeg` en el PATH.
- Opciones: `--video ruta` (si el video se movió), `--fov 65` (campo de visión horizontal supuesto del video, en grados),
  `--ventana 1` (ancho del gimbal virtual / ancho del video), `--fps 20` (detecciones/s), `--latencia 0.15` y `--tau 0.12`
  (motor), `--ventana-s 10`, `--clips 4` (clips por lista), `--mascara x1,y1,x2,y2` (zona fija a ignorar en el flujo, p.ej.
  un marcador quemado; se puede repetir), `--config otro.json`, `--rehacer-movimiento`, `--sin-clips`.
- Tiempo: el paso 1 tarda unos 4,5 min por cada 20 min de video (después se reutiliza). Los pasos 2 y 3 tardan unos 20 s.
- Salida en `resultados_prueba_video/<partido>/`. Esa carpeta está en `.gitignore`. Contiene `reporte.html`,
  `clips/*.mp4`, `metricas.json`, `ventanas.json`, `senales.json` (20 Hz), `movimiento_humano.parquet` y `.json`.
- Barrido de parámetros (no cambia config.json): `node prueba_video/barrido.mjs --cache ...`, que escribe `barrido.json`.
- Pruebas: `npm test`. Pasan 123 comprobaciones, de las cuales 29 son de esta prueba (`prueba_video/tests_prueba_video.mjs`).

Archivos (en `live/prueba_video/`):

| archivo | qué hace |
|---|---|
| `movimiento_camara.py` | 1. Calcula el movimiento del camarógrafo en cada cuadro. |
| `gimbal_en_video.mjs` | 2. Pone a correr el seguidor real de la app en lazo cerrado y calcula las métricas. |
| `metricas.mjs` | Funciones de cálculo (correlación, retardo, RMS, sentido, jerk, ventanas). |
| `clips_reporte.py` | 3. Genera los clips MP4 y el reporte HTML. |
| `correr.mjs`, `barrido.mjs` | El comando único y el barrido. |

Cambio fuera de esta carpeta: en `simulacion_gimbal.mjs`, `limites` ahora puede ser también una función `(t, zoom)`. Es compatible con el uso anterior.
`main.mjs` y `prediccion.mjs` no se tocaron.

## Qué se mide y con qué referencia

**1. Movimiento del camarógrafo.** El video se analiza a 640x360. Entre cada par de cuadros se siguen hasta 400 puntos
del fondo con flujo óptico Lucas-Kanade y verificación ida y vuelta. Las cajas de *todas* las detecciones (jugadores,
pelota, público, banca), agrandadas un 15 %, se tapan. Con RANSAC se ajusta una similitud (traslación + escala + giro).
El ajuste se hace en **coordenadas angulares de los rayos** (`atan(u/f)`), no en píxeles. En píxeles, un pan puro de un
gran angular parece zoom en los bordes. Con esa versión, el zoom acumulado de Cuervos variaba x2, cuando en el video casi
no hay zoom; en ángulos varía ±6 %.

Con el FOV supuesto (65° de ancho, un iPhone a 1x) salen tres cosas:
- pan y tilt en °/s, con signo: + = derecha / abajo, igual que el seguidor;
- el zoom en log2/s;
- la pose acumulada (hacia dónde mira la cámara).

Más del 99,7 % de los cuadros tienen una estimación válida.

**2. Gimbal virtual.** Con la pose del humano se arma un **mundo estabilizado en ángulos**: una detección del cuadro k
queda en `pose(k) + atan(pixel/f)`. Dentro de ese mundo hay una cámara virtual (el gimbal) manejada por **el mismo seguidor
que usa la app en vivo**: `crearSeguidor(config.json)` (`SeguidorPredictivo`, con búsqueda y zoom). Corre dentro del
simulador de lazo cerrado de siempre (`simular`):
- detector a 20 det/s con 45 ms de demora;
- motor con 0,15 s de retraso y rampa de 0,12 s;
- la velocidad es la que dice `config.json` (`campoPan` 0,9 anchos/s), es decir, se supone un gimbal bien calibrado;
- control a 20 Hz.

El gimbal solo ve lo que el camarógrafo grabó: las detecciones que caen dentro de su recorte *y* dentro del cuadro del
video. El centro de su recorte no puede salir del cuadro del humano. Con `--ventana 1` el gimbal tiene el mismo campo
(65°) que el video, igual que el montaje real (iPhone a 1x en el gimbal). Así su velocidad máxima es 58 °/s en pan.
Con `--ventana 0,45`, como en las simulaciones anteriores, la máxima baja a 29 °/s.

**Por qué esta referencia.** En el video la cámara ya se mueve. Si al gimbal se le dieran las detecciones en coordenadas
del cuadro, estaría corrigiendo sobre una imagen que mueve otro. Al pasar todo a un mundo fijo, humano y gimbal son dos
cámaras que intentan tener la pelota al centro en la misma escena. Por eso se comparan sus velocidades angulares en el
mismo instante y en las mismas unidades (°/s). Se comparan dos señales del gimbal:
- la **orden**: `pan × campoPan × campo`, que es lo que la app mandaría por Bluetooth;
- el **movimiento simulado**: la orden ya con retraso y rampa.

**3. Métricas.** Las dos señales se pasan a 20 Hz con el mismo suavizado de 0,25 s.

| métrica | qué significa |
|---|---|
| correlación | Pearson de las velocidades. 1 = misma forma; 0 = nada que ver. |
| retardo | Desfase que maximiza la correlación cruzada (±1,5 s). **> 0: el gimbal va detrás del humano.** |
| RMS | Error cuadrático medio entre las velocidades, en °/s. |
| mismo sentido | De los instantes en que el humano gira a más de 3 °/s (1,5 en tilt), en qué fracción el gimbal gira hacia el mismo lado. |
| rapidez | Media de \|velocidad\|. Dice cuánto se mueve cada uno. |
| jerk | RMS de la 2.ª derivada de la velocidad, tras 0,45 s de media móvil en ambos. Más alto = movimiento más a tirones. |
| error pelota-centro | Distancia de la pelota al centro del recorte, en fracción del ancho del recorte. Para el humano se usa el ancho de su cuadro. |
| fuera | Pelota fuera del recorte del gimbal. |
| sin pelota | Fase del seguidor PERDIDA/BUSCANDO. |
| dif. de apuntado | Diferencia de hacia dónde miran, en grados. |

Por ventanas de 10 s se calcula todo lo anterior y un **puntaje = error + fuera + 0,5·sin pelota**. Solo entran ventanas
con referencia de pelota al menos el 60 % del tiempo.
- Los **mejores** tramos son los de menor puntaje entre las ventanas con juego: el humano gira por lo menos la mediana.
  Si no se filtra así, ganan los saques con la pelota quieta.
- Los **peores** son los de mayor puntaje.

## Resultados

| | Cuervos (1315 s) | Whisky (490 s) |
|---|---|---|
| correlación pan, orden / movimiento | **0,49** / 0,58 | **0,40** / 0,47 |
| retardo, orden / movimiento | −0,25 s / +0,05 s | −0,10 s / +0,15 s |
| mismo sentido de pan (orden) | **78 %** | 70 % |
| RMS pan (orden) | 20 °/s | 24 °/s |
| rapidez media de pan, humano / gimbal | 8,1 / **15,7 °/s** | 8,1 / **17,1 °/s** |
| jerk de pan, humano / gimbal | 79 / **248** | 56 / **284** |
| correlación tilt (orden) | 0,10 | 0,11 |
| rapidez de tilt, humano / gimbal | 1,0 / 4,7 °/s | 1,3 / 6,8 °/s |
| diferencia de apuntado, media / p90 | 11,6° / 25,5° | 14,0° / 27,3° |
| error pelota-centro, gimbal / humano | **8,7 %** / 18,9 % | **14,5 %** / 22,3 % |
| pelota fuera del recorte | 0,6 % | 4,4 % |
| sin pelota (PERDIDA + BUSCANDO) | 27 % | 33 % |
| correlación por ventana, p25 / mediana / p75 | 0,20 / 0,50 / 0,64 | 0,14 / 0,35 / 0,55 |

Cómo leer los retardos: el retardo negativo de la orden significa que la orden del gimbal *se adelanta* al humano (por la
predicción). El movimiento real, ya con el retraso del motor, queda prácticamente sincronizado con el humano.

Barrido en Cuervos (Whisky va en la misma dirección; detalle en `barrido.json`):

| variante | corr. pan | rapidez gimbal | jerk gimbal | error | fuera |
|---|---|---|---|---|---|
| config.json actual | 0,49 | 15,7 | 248 | 8,7 % | 0,6 % |
| respuesta 1,5, maxAccel 3 | 0,56 | 13,9 | 175 | 10,0 % | 0,7 % |
| zona muerta 8 %, respuesta 2, maxAccel 3 | 0,56 | 12,8 | 172 | 11,3 % | 0,6 % |
| feedforward 0,5, respuesta 2, maxAccel 3 | 0,56 | 12,6 | 168 | 9,9 % | 0,6 % |
| zona muerta 12 %, respuesta 1,5, maxAccel 2, ff 0,5 | **0,58** | **8,7** (humano 8,1) | **114** | 14,4 % | 0,7 % |
| sin búsqueda (zoom fijo) | 0,47 | 15,2 | 245 | 11,8 % | 3,6 % |
| seguidor viejo (`prediccion:false`) | 0,50 | 16,2 | 212 | 14,7 % | 4,1 % |

Sensibilidad al campo del gimbal (Cuervos):

| campo | correlación pan | error | fuera |
|---|---|---|---|
| ventana 1 (65°) | 0,49 | 8,7 % | 0,6 % |
| ventana 0,7 | 0,51 | 12 % | 2,8 % |
| ventana 0,45 (29°, máx. 29 °/s) | 0,49 | 20 % | 11 % |

## Conclusiones (honestas)

1. **En la dirección general sí se parece; en el estilo, no.** El pan del gimbal va hacia el mismo lado que el humano
   el 70–78 % del tiempo. El movimiento queda sincronizado con el humano (retardo de +0,05/+0,15 s) y la correlación
   global es moderada (0,4–0,6). Pero el gimbal **se mueve el doble** (16–17 vs 8 °/s) y **es 3 a 5 veces más brusco**
   (jerk). En los clips se ve claro: el humano hace paneos largos y suaves y deja la pelota descentrada (19–22 % del
   ancho). El gimbal persigue cada toque, llega al tope de 58 °/s en los pases y a veces oscila de un lado a otro
   cuando la pelota está casi quieta (por ejemplo, el clip peor_01 de Cuervos, en el segundo 360).
2. **El gimbal centra la pelota mejor que el humano**: 8,7 % contra 19 % de error. Eso no lo hace "mejor cámara": el
   humano encuadra la jugada (jugadores y arco), no solo la pelota.
3. **El tilt no se parece** (correlación 0,1). El humano casi no inclina la cámara (1 °/s). El gimbal corrige la altura
   de forma continua (5–7 °/s) para dejar la pelota a la mitad de la imagen (`tiltTarget` 0,5).
4. **Zoom.** El humano prácticamente no hace zoom en estos videos. El gimbal abre el gran angular (fase de búsqueda) el
   17 % del tiempo. Sin esa búsqueda, la pelota queda fuera del recorte bastante más seguido: 3,6 % contra 0,6 %. Es una
   diferencia de comportamiento, pero útil.
5. **Dónde falla.**
   - Cuando el detector no ve la pelota. El 27–33 % del tiempo el seguidor queda en PERDIDA/BUSCANDO, lo que coincide con
     el recall del cache: solo el 68 % de los cuadros tiene una pelota con confianza ≥ 0,5. Es un límite del detector
     más que del control.
   - Con **falsos positivos fuera de la cancha**. En Whisky, en el segundo 800, el gimbal se queda pegado a un objeto rojo
     detrás de la reja mientras la pelota está en el arco, y deja la pelota fuera del recorte el 71 % de esa ventana. El
     humano no se confunde.
   - En las pelotas muertas, saques y cambios de lado (gimbal oscilando).
6. **Parámetros que convendría ajustar** (en `config.json` → `"prediccion"`). Son candidatos para probar en cancha, no
   un ajuste validado:
   - Para que se mueva "más humano": `respuesta` 1,5–2 (hoy 3), `maxAccel` 2–3 (hoy 6), `deadzone` 0,08–0,12 (hoy 0,03)
     y `feedforward` 0,5 (hoy 1). Con la combinación más suave, la rapidez queda igual a la del humano y el jerk baja a
     la mitad. La correlación sube de 0,49 a 0,58 (de 0,40 a 0,48 en Whisky), a cambio de más error de centrado:
     14 % en vez de 9 %, todavía mejor que el humano. Un punto intermedio razonable es `respuesta 2, maxAccel 3,
     feedforward 0,5`.
   - Antes que tocar el control, conviene ignorar las detecciones de pelota fuera de la cancha (máscara de cancha) para
     evitar el caso de Whisky.
   - Mantener la búsqueda con zoom: sin ella empeora todo.
   - Tilt: un `tiltTarget` con zona muerta vertical más grande imitaría al humano, que casi no inclina.

## Limitaciones

- **El FOV es un supuesto** (65°). Las velocidades en °/s escalan con él, aunque la correlación, el sentido y el retardo
  no cambian. El zoom acumulado tiene una fuga de 30 s hacia el zoom inicial para que la deriva no se acumule; un zoom
  real sostenido más de 30 s se subestimaría (aquí casi no hay zoom).
- El camarógrafo también camina. La traslación y la paralaje pasan como pan; RANSAC sobre el fondo lo atenúa, pero no
  lo elimina. La velocidad del humano por flujo trae un rizado de cuadro a cuadro, que el suavizado de 0,25 s y el de
  0,45 s del jerk reducen.
- **La referencia de pelota es la trayectoria refinada del pipeline, no una anotación humana.** Fuera del cuadro del
  humano no hay video: el gimbal no puede ver lo que el camarógrafo no grabó, y eso favorece al humano.
- El "humano" no intenta centrar la pelota sino la jugada, así que la similitud perfecta no es la meta.
- Las detecciones son las del cache offline (modelo v3 a resolución completa), no las del modelo en vivo a 448. El motor
  se supone bien calibrado (la misma `campoPan` en el controlador y en el simulador). Hay retraso físico real (0,15 s),
  pero ningún tope mecánico.
- `sin pelota` del seguidor viejo vale 100 % porque no tiene fases; esa columna no aplica en su caso.
- Hay dos partidos. Paltas (`paltas_vs_pulmone_1230s-1850s__v3full`) no se corrió por tiempo: basta un comando.

## Modo "Suave" (03-11-2026)

Lo pidió el usuario: "no tiene que ser perfecto la pelota en el centro, puede estar en un cuadro grande en el centro".

### Qué hace
- **Zona central grande.** Por defecto es el 50 % del ancho por el 45 % del alto de la imagen, centrada en `tiltTarget`.
  Mientras la pelota predicha esté dentro, no se corrige; solo se acompaña su movimiento con un adelanto chico
  (`feedforwardZona` 0,3, con una zona muerta de velocidad `velZona` 0,1 para que el ruido de una pelota quieta no mueva
  la cámara).
- **Al salir de la zona** se corrige suave (`respuestaSuave` 1,5, `feedforwardSuave` 0,5, `maxAccelSuave` 1,2) hasta que
  la pelota vuelva a la línea de **retorno** (`retorno` 0,5, o sea a la mitad del camino entre el borde de la zona y el
  centro), no al centro exacto. Esa histéresis evita la oscilación en el borde.
- **Urgencia.** Entre el borde de la zona y `bordeUrgente` (0,4 = a un 10 % del borde de la imagen), la ganancia, el
  adelanto y la aceleración suben de forma continua hacia `respuestaUrgente` 3, `feedforward` 1 y `maxAccelUrgente` 3.
  Así una jugada rápida no se pierde.
- **Tilt** con un 60 % de la ganancia de pan (`tiltSuave`).
- **Filtros de candidatos** (`filtro_pelota.mjs`; en Suave vienen activados, en Preciso son opcionales con `filtroCancha`
  / `filtroEstaticos`):
  - *Fuera de la cancha*: se pasa el candidato a metros con la calibración del gimbal (`calibracion_gimbal.json`, inversa
    de `aMundo`) y se descarta si cae a más de `camaraFija.margenCancha` (3 m) de la cancha. Si no hay calibración, o si
    el punto está sobre el horizonte (un globo), no se filtra.
  - *Estáticos*: un candidato que no se mueve en 2 s y está a más de 0,25 anchos del centro de los jugadores se ignora
    mientras siga ahí. Sin jugadores a la vista no se descarta nada.
- **Selector.** En `config.json` va `"prediccion": {"modo": "preciso"}` (por defecto, sin cambios) o `"suave"`; cada
  modo se puede ajustar con `"prediccion": {"modos": {"suave": {...}}}`. En vivo hay botones **◎ Preciso / ≈ Suave** en
  la cabecera de Cerritos, junto al modelo. El cambio llega con `POST /seguimiento/modo?m=...` al director (`main.mjs`,
  8096) y al gimbal (`prueba_gimbal.mjs`, 8095) sin reiniciar, y conserva la pista de la pelota. Se guarda en
  `apps/lanzador/.local/seguimiento.json` (el director lo recibe en su config). El paquete de detecciones publica
  `gimbal.modo`.

### Medición (prueba de video, gimbal virtual con el mismo campo que el video)
`node prueba_video/comparar_modos.mjs --cache ...` deja `comparacion_modos.json`. Reporte y clips del Suave:
`node prueba_video/correr.mjs --cache ... --modo suave`, que escribe en `resultados_prueba_video/<partido>/suave/`.

| | humano | Preciso | Suave | Suave sin filtros |
|---|---|---|---|---|
| **Cuervos** rapidez pan (°/s) | 8,1 | 15,7 | **7,8** | 8,6 |
| brusquedad: jerk pan / tilt | 79 / 24 | 248 / 112 | **113 / 33** | 120 / 35 |
| rapidez tilt (°/s) | 1,0 | 4,7 | **1,0** | 1,1 |
| correlación pan con el humano | – | 0,49 | **0,54** | 0,54 |
| mismo sentido de pan | – | 78 % | 66 % | 69 % |
| pelota en la zona central | 67 % | 93 % | 85 % | 84 % |
| pelota fuera del recorte | – | 0,6 % | **0,7 %** | 1,0 % |
| sin pelota (PERDIDA/BUSCANDO) | – | 27 % | 34 % | 27 % |
| **Whisky** rapidez pan (°/s) | 8,1 | 17,1 | **9,2** | 9,5 |
| brusquedad: jerk pan / tilt | 56 / 18 | 284 / 149 | **137 / 60** | 140 / 58 |
| rapidez tilt (°/s) | 1,3 | 6,8 | 2,2 | 2,2 |
| correlación pan con el humano | – | 0,40 | **0,48** | 0,47 |
| mismo sentido de pan | – | 70 % | 60 % | 59 % |
| pelota en la zona central | 57 % | 79 % | 80 % | 77 % |
| pelota fuera del recorte | – | 4,4 % | **1,8 %** | 2,5 % |
| sin pelota (PERDIDA/BUSCANDO) | – | 34 % | 41 % | 33 % |

Preciso con los filtros: en Whisky la pelota fuera del recorte baja de 4,4 % a 1,5 %. El tramo del objeto rojo
detrás de la reja (cerca del segundo 800) pasa de 71 % de pelota fuera a 0 % con el filtro de estáticos. En Cuervos no
cambia.

### Conclusiones
- **Velocidad: meta cumplida.** El Suave se mueve como el humano: 7,8–9,2 °/s contra 8,1 °/s; Preciso va a 16–17 °/s. En
  tilt queda igual que el humano en Cuervos (1,0 °/s) y a menos de la mitad que Preciso en Whisky.
- **Brusquedad: baja a la mitad, pero sigue siendo 1,4 a 2,4 veces la del humano.** El jerk de pan va de 248–284 a
  113–137 (humano 56–79). Lo que queda viene de las correcciones al salir de la zona y de la urgencia. Bajar más
  `maxAccelSuave` o `maxAccelUrgente` lo reduce, pero la pelota se escapa más.
- **Correlación con el humano: sube un poco** (0,49→0,54 en Cuervos, 0,40→0,48 en Whisky). En cambio, "mismo sentido"
  baja (78→66 %), porque dentro de la zona el gimbal se queda quieto mientras el humano sigue paneando.
- **Pelota fuera del recorte: no empeora.** Cuervos queda en 0,7 % (Preciso 0,6 %) y Whisky mejora de 4,4 % a 1,8 %:
  al no perseguir cada toque, no se va detrás de un falso positivo. La pelota queda dentro de la zona central el 80–85 %
  del tiempo; el humano, el 57–67 %.
- **Costo de los filtros en esta prueba.** "Sin pelota" sube 7–8 puntos. En la prueba, el filtro de cancha usa la
  homografía del pipeline, que es ruidosa: el 13 % de la pelota real cae a más de 3 m afuera, y por eso aquí el margen
  es de 10 m. En vivo se usa la calibración del gimbal, que no se pudo probar con video. Si en cancha se pierde la
  pelota de más, poner `"modos": {"suave": {"filtroCancha": false}}`.
- **Ojo con el ajuste.** Los parámetros del Suave se eligieron mirando Cuervos y Whisky a la vez (unas 20 variantes), así
  que no hay un partido de validación independiente. Paltas sería el siguiente: un comando.
