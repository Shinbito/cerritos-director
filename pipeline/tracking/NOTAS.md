# Frente D: tracking de jugadores e identidad (etapa 3)

Salida: `cache/<video>/tracks.parquet` con `frame, x1, y1, x2, y2, conf, clase, track_id, jugador_id, numero, num_conf, nombre_camiseta`.
- `track_id`: tramo corto del tracker (un tramo cortado por cambio de camiseta recibe un id nuevo).
- `jugador_id`: identidad global en todo el video (1 = el que mas tiempo aparece). NaN = grupo de menos de 1 s sin dorsal (no resuelto).
- `numero`/`num_conf`: dorsal votado del grupo (num_conf relativo 0-1). `nombre_camiseta`: nombre leido (ERICHM, REY, MODRIC, JONATAN, VIDAL...).
- Solo se escriben personas: los tramos que SigLIP dice que no son persona (palmeras, postes, autos, carteles) se descartan.
- Incluye banca y espectadores (el rol lo decide la etapa 4). `contar.py` cruza con roles.parquet.

Hecho: `cache/img_1679/tracks.parquet` y `cache/whisky_vs_union_la_villa_600s-720s/tracks.parquet`.

## Como correrlo
```
cd D:\futbol-bot
venv\Scripts\python.exe pipeline\tracking\tracking.py NOMBRE            # todo (img_1679 ~8 min; Whisky 120 s ~35 min, casi todo OCR)
venv\Scripts\python.exe pipeline\tracking\tracking.py NOMBRE --desde 5  # solo la union (segundos, para ajustar)
venv\Scripts\python.exe pipeline\tracking\evaluar.py img_1679           # contra verdad.json hecha a mano (solo img_1679)
venv\Scripts\python.exe pipeline\tracking\contar.py NOMBRE              # jugador_id por rol (usa roles.parquet de la etapa 4)
venv\Scripts\python.exe pipeline\tracking\mosaico.py NOMBRE SALIDA [filas] [--grupos]   # hojas de revision
venv\Scripts\python.exe pipeline\tracking\dibujar.py NOMBRE cache\NOMBRE\tracks.parquet jugador_id SALIDA 400 1300   (o "video")
venv\Scripts\python.exe pipeline\tracking\comparar.py NOMBRE           # compara trackers (tras tracklets.py --metodo todos)
```
Reglas del contrato que se cumplen: video leido solo con `leer_cuadros()` (sin cap.set), class_id 9 filtrado,
la GPU se usa en UN solo proceso (`gpu.py` = OCR + SigLIP + DINOv2, acepta varios videos) que termina con `salir()`.
Los intermedios (movimiento, cortes, tramos, recortes jpg, lecturas, embeddings, revision) quedan en `pipeline/tracking/trabajo/<video>/`; se pueden borrar.
Paquetes nuevos en `requisitos.txt` (easyocr, timm, sentencepiece; torchreid quedo instalado pero NO se usa). Modelos: SigLIP base, DINOv2 small (HF_HOME=cache/huggingface), EasyOCR.

## Metodo
1. `movimiento.py`: movimiento de la camara cuadro a cuadro (flujo optico sobre el fondo, tapando a las personas) -> afin 2x3. Tambien detecta cambios de plano (histograma de color) para los partidos editados: en un corte el tracker empieza de nuevo y no se usa la posicion para unir.
2. `tracklets.py`: BoT-SORT (paquete `trackers`) con ese movimiento inyectado como compensacion de camara. Detecciones >= 0.3 crean tramos, 0.1-0.3 solo los continuan. Espera de 1 s: se prefieren tramos cortos y puros.
3. `recortes.py`: ~10 recortes/s por tramo, marcando si otra persona lo tapa o si toca el borde.
4. `gpu.py` (= `dorsales.py` + `apariencia.py` en un proceso): EasyOCR (digitos + letras) sobre el torso agrandado; SigLIP (embedding + "es persona?" + color de camiseta por texto) y DINOv2 (embedding fino) + color Lab mediano.
5. `identidad.py` (solo CPU, segundos):
   - limpieza previa:
     - partidos editados: se descartan las cajas enteras dentro del marcador en pantalla (x2 <= 760, y2 <= 160 en 1080p, zona de `pipeline/evaluacion/marcador.py`) y sus lecturas OCR;
     - corta tramos mezclados SIEMPRE que el color a,b (Lab) de la camiseta cambie > 40 (rojo vs rayas ~55), o la distribucion SigLIP cambie mucho; se repite hasta que no haya mas cambios;
     - saca del tramo los recortes sueltos de otro color (a,b a > 30 de la mediana del tramo: el tracker se paso un instante a otra persona) con sus filas y lecturas;
     - lecturas de dorsal: no cuentan si el recorte esta tapado > 15% por otra persona, si su color no es el del tramo, o si estan a <= 15 cuadros de un corte de tramo. Un dorsal se cree con >= 3 cuadros a conf >= 0.6 (o 2 a >= 0.85).
   - union con clustering aglomerativo (enlace simple + promedio minimo); las restricciones se revisan entre TODOS los pares de tramos de los dos grupos (asi valen para el grupo final):
   - nunca juntos dos tramos que aparecen en el mismo cuadro (control al final: 0 filas con un jugador_id repetido en un cuadro);
   - nunca juntos si la camiseta es distinta: distribucion SigLIP (parecido < 0.45) o color a,b de Lab (distancia > 30; separa rojo de rayas verde/blanco aunque SigLIP los confunda);
   - nunca juntos si la etapa 4 (roles.parquet) les da grupos distintos (equipo1 / equipo2 / arquero1 / arquero2 / arbitro / banca-espectador) con >= 60% de las filas;
   - nunca juntos dos dorsales distintos bien leidos, salvo confusiones tipicas (15/75, 4/14, 1/7). El mismo dorsal solo ayuda si la camiseta tambien se parece (hay #23 en los dos equipos de Whisky);
   - hueco corto (<= 2.5 s, sin corte de plano): la posicion (con camara compensada) tiene que ser alcanzable corriendo; si esta cerca basta parecido 0.80-0.86;
   - hueco largo: parecido >= 0.93 (o >= 0.75 con mismo dorsal / dorsal parecido + nombre).
   - si existe `cache/<video>/en_cancha.parquet` (coordinador), los grupos con < 30% de filas con los pies en la cancha quedan sin jugador_id.

## Resultados IMG_1679 (41 s, 2460 cuadros, camara en mano)
Comparacion de trackers (sin verdad etiquetada; "saltos" = el tramo salta > media altura de persona en 1 cuadro con la camara compensada, casi siempre cambio de ID):

| tracker | IDs | IDs >= 1 s | saltos | cobertura det >= 0.3 |
|---|---|---|---|---|
| ByteTrack (sin compensar camara) | 101 | 56 | 139 | 0.99 |
| OC-SORT | 65 | 38 | 16 | 0.92 |
| BoT-SORT + movimiento de camara | 83 | 50 | 18 | 0.96 |

Identidad final: **24 jugador_id** (antes: ~62 con ByteTrack en equipos.py). Personas reales que aparecen: ~6 blancos, ~6 negros, arbitro, 2 arqueros, 2-3 de banca = ~17.
Contra `trabajo/img_1679/verdad.json` (12 personas, 33 tramos etiquetados a mano): 28/35 pares de la misma persona unidos (80%), **0 fusiones incorrectas**, esas 12 personas quedan en 14 jugador_id. (Version anterior: 30/35 y 13 ids; la diferencia es MODRIC 14: el tramo t56 solo tiene 2 lecturas del 14 y una con la caja tapada 17%, que ahora no cuenta.) (Los umbrales se ajustaron con esta misma verdad.)
Errores: tramos mezclados chicos (t54, t67, t34), un jugador negro dudoso unido al 9, ERICH 10 al final queda aparte, el 15 se lee "75" y el 77 de REY casi no se lee.

## Resultados Whisky vs Union la Villa 600-720 s (2880 cuadros, 24 fps, editado con marcador)
- Movimiento: paneos de hasta 64 px/cuadro; 0 cortes de plano en este tramo. BoT-SORT: 274 tramos (206 >= 1 s).
- Version 2 (correccion de fusiones, solo CPU con `--desde 5`): 8 cajas del marcador descartadas, 83 cortes de tramos mezclados,
  338 recortes sueltos de otro color sacados (660 filas), 165 lecturas OCR descartadas (tapadas / otro color), 3 grupos fuera de la cancha (en_cancha.parquet) sin id.
- **78 jugador_id** en total. Cruzando con roles.parquet (etapa 4): 54 en cancha (equipo1 21, equipo2 17, arquero2 9, arbitro 4, arquero1 3), 34 de ellos con >= 5 s; el resto banca/espectador/sin rol.
  (version 1: 75 ids, 51 en cancha). Mas ids porque ahora se corta mas: se prefirio fragmentar antes que fusionar mal.
- Personas reales en cancha: 13 (10 jugadores + 2 arqueros + arbitro). Hay suplentes con la camiseta a rayas parados al costado (medias rojas o short azul), que la etapa 4 marca como equipo1; no son errores de identidad.
- Revision a mano de los 28 grupos mas largos (`trabajo/whisky.../revision/grupos_*.jpg`):
  - Arreglado: J1 (rayas) ya no tiene el #23 ni tramos rojos; el #6 rojo ya no aparece en grupos a rayas; el recorte del marcador ("ON LA") ya no esta.
  - Bien: J4 #23 VIDAL (53 s, junta los tramos rojos con camiseta tipo Bayern y el #23), J5 #07 (49 s), J6 #6 JONATAN (43 s), J3 rojo (55 s), arquero amarillo J14 #25 (27 s), el 10 a rayas J2 (65 s, se lee "0").
  - **Errores que quedan (3, menores):** J11 junta a un rojo parado al costado (t30, t93, t130) con el tramo t67 que parece JONATAN #6 (mismo equipo, sin dorsal usable: no se puede separar por color); J3 (#5) incluye t34 que empieza sobre el #6; recortes sueltos de 1 cuadro que no superan el umbral (un rojo #23 al inicio de t354 en J1, un rojo #6 en t329 de J13, un logo en t288 de J8): son 1-2 cuadros cada uno.
  - Fragmentado: arbitro en 4 ids, arquero amarillo en 2 (J14 #25 y J26 "#3", el OCR lee 3 en vez de 25), VIDAL en 3 (J4, J23, J36), rayas en muchos ids.
- Dorsales: 571 lecturas de numero en 52 tramos (165 descartadas por tapadas u otro color). 9 grupos con dorsal: #0 (el 10 a rayas), #07, #23 (x3, VIDAL partido), #6 JONATAN, #25, #3 (arquero, mal leido), #2 (banca de negro). Ningun dorsal queda en un grupo de otro color.

## Problemas abiertos / ideas
- Tramos mezclados entre dos jugadores del MISMO equipo (mismo color): no se detectan. Probar cortar por salto de apariencia DINOv2 o por cambio de dorsal leido. Entre equipos distintos ya se cortan por color Lab.
- Las lecturas OCR no guardan la posicion del texto en el recorte; con eso se podria descartar un numero que asoma en el borde de la caja (otra persona) sin perder lecturas buenas. Requiere rehacer `dorsales.py` (GPU).
- ReID dedicado (OSNet): el usuario NO autorizo cargar los pesos pickle de terceros (`LibreYOLO/LibreReID-osnet`). SigLIP+DINOv2 separan equipos pero poco a los jugadores del mismo equipo (sobre todo camisetas a rayas).
- OCR: solo EasyOCR. Un VLM chico o PARSeq leeria mejor numeros estilizados (15/75, 10 -> "0").
- Usar `cancha.parquet` (homografia, frente B) para posiciones en metros: haria util la restriccion de posicion tambien para huecos largos y permitiria descartar a los suplentes fuera de la cancha.
- Limite de jugadores por equipo (5 en cancha) como restriccion global.
- Si se regenera `detecciones.parquet` hay que volver a correr `tracking.py` completo (los track_id cambian y verdad.json de img_1679 queda obsoleta).
